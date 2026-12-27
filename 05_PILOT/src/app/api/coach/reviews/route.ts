import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { fetchPuuidByRiotId, fetchMatchDetails, RiotRateLimitError } from '@/lib/riot';
import { callGemini } from '@/lib/geminiClient';
import {
  computeTrendAggregates,
  formatMainRoleLine,
  formatDeathContextBlock,
  formatMatchClassificationBlock,
} from '@/lib/coachTrends';
import { auditPlayerHabits, DeathEvent } from '@/lib/coachHabitBreaker';
import { runPostGameReview } from '@/lib/coachPostGame';
import { parseRegenerateMatchId, formatRegeneratedAnalysis } from '@/lib/coachReviewRegenerate';
import {
  classificationLabel,
  resolveClassificationForAnalysisRow,
} from '@/lib/matchClassification';
import { detectAlliesTroll, detectEnemyTroll } from '@/lib/trollDetector';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const COACH_HISTORY_COLUMNS =
  'match_id, queue_id, win, champion, enemy_champion, role, kills, deaths, assists, kda_ratio, cs_per_min, vision_per_min, weaknesses, advice, focus, focus_achieved, death_timeline, match_classification, notes, created_at';

const COACH_TRENDS_COLUMNS =
  'queue_id, win, role, cs_per_min, vision_per_min, weaknesses, death_timeline, match_classification, timing_comparison';

// 自動振り返りの履歴・傾向分析（旧ポータル /api/coach/analyze の history / trends モードの移植）。2026-10-04
// coach_analyses は旧ポータルのcron(/api/cron/soloq-coach)が試合ごとに貯めている。
//   { mode: 'history', summoner, limit } … DB読みだけ（LLMなし）
//   { mode: 'trends', summoner }          … Geminiを1回呼ぶ（画面ではボタンで明示的に実行させる）
export async function POST(req: NextRequest) {
  try {
    if (!supabase) return NextResponse.json({ error: 'サーバー設定の問題で処理できません。時間をおいて再試行してください。' }, { status: 500 });
    const body = await req.json().catch(() => ({}));
    const mode = body.mode;
    const summoner = String(body.summoner || '').trim();
    if (!summoner.includes('#')) return NextResponse.json({ error: 'Riot ID（名前#タグ）を入力してください。' }, { status: 400 });
    const apiKey = process.env.RIOT_API_KEY;
    if (!apiKey) return NextResponse.json({ error: 'サーバー設定の問題で処理できません。時間をおいて再試行してください。' }, { status: 500 });

    const [gameName, tagLine] = summoner.split('#');
    const puuid = await fetchPuuidByRiotId(gameName.trim(), tagLine.trim(), apiKey);

    if (mode === 'history') {
      const limit = Math.min(50, Math.max(1, Number(body.limit) || 20));
      const { data: rows, error } = await supabase
        .from('coach_analyses').select(COACH_HISTORY_COLUMNS).eq('puuid', puuid)
        .order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;

      // SPEC 56 (高2): 試合日時（game_start_timestamp: ISO文字列/数値両対応）と生成時刻（created_at）を分離し、
      // soloq_match_history に存在する試合はソロキュー(420)としてキュー種別の矛盾も解消する
      const matchIds = (rows || []).map((r: any) => r.match_id).filter(Boolean);
      const playedAtByMatchId = new Map<string, string>();
      const soloHistoryMatchIds = new Set<string>();
      if (matchIds.length > 0) {
        const { data: histRows } = await supabase
          .from('soloq_match_history')
          .select('match_id, game_start_timestamp')
          .in('match_id', matchIds);
        for (const h of histRows || []) {
          if (!h.match_id) continue;
          const mid = String(h.match_id);
          soloHistoryMatchIds.add(mid);
          if (h.game_start_timestamp) {
            const dt = new Date(h.game_start_timestamp);
            if (!Number.isNaN(dt.getTime())) {
              playedAtByMatchId.set(mid, dt.toISOString());
            }
          }
        }
      }

      // SPEC 56 (△2): soloq_match_history 外の試合（フレックス／ノーマル）も最新最大15件まで Riot API から試合日時・キューを安全補完
      const resolvedQueueByMatchId = new Map<string, number>();
      const matchDetailsByMatchId = new Map<string, Awaited<ReturnType<typeof fetchMatchDetails>>>();
      const missingTimeIds = matchIds.filter((id: string) => !playedAtByMatchId.has(String(id))).slice(0, 15);
      if (missingTimeIds.length > 0) {
        const fetched = await Promise.all(
          missingTimeIds.map((id: string) => fetchMatchDetails(String(id), apiKey).catch(() => null)),
        );
        for (const d of fetched) {
          if (!d?.matchId) continue;
          const mid = String(d.matchId);
          matchDetailsByMatchId.set(mid, d);
          if (typeof d.gameStartTimestamp === 'number' && d.gameStartTimestamp > 0) {
            playedAtByMatchId.set(mid, new Date(d.gameStartTimestamp).toISOString());
          }
          if (typeof (d as any).queueId === 'number') {
            resolvedQueueByMatchId.set(mid, (d as any).queueId);
          }
        }
      }

      const mappedAnalyses = (rows || []).map((row: any) => {
        const mid = String(row.match_id || '');
        // soloq_match_history に実在する試合はソロキュー(420)、次にRiot実測queueId、最後にDB値を正とする
        const resolvedQueueId = soloHistoryMatchIds.has(mid)
          ? 420
          : resolvedQueueByMatchId.has(mid)
            ? resolvedQueueByMatchId.get(mid)!
            : typeof row.queue_id === 'number'
              ? row.queue_id
              : null;
        const detail = matchDetailsByMatchId.get(mid);
        const resolvedCls = resolveClassificationForAnalysisRow({
          win: row.win,
          death_timeline: row.death_timeline,
          matchClassification: row.match_classification ?? null,
          alliesTroll: detail ? detectAlliesTroll(detail.participants, puuid, detail.gameDuration) : null,
          enemyTroll: detail ? detectEnemyTroll(detail.participants, puuid, detail.gameDuration) : null,
        });
        const clsLabels = classificationLabel(resolvedCls.category, row.win);
        return {
          matchId: row.match_id,
          queueId: resolvedQueueId,
          win: row.win,
          champion: row.champion,
          enemyChampion: row.enemy_champion,
          role: row.role,
          kda: `${row.kills}/${row.deaths}/${row.assists}`,
          kdaRatio: row.kda_ratio === null ? 'Perfect' : String(row.kda_ratio),
          csPerMin: String(row.cs_per_min),
          visionPerMin: String(row.vision_per_min),
          weaknesses: row.weaknesses || [],
          advice: row.advice || '',
          focus: row.focus,
          focusAchieved: row.focus_achieved,
          matchClassification: {
            category: resolvedCls.category,
            label: clsLabels.label,
            shortLabel: clsLabels.shortLabel,
            weaknessWeight: resolvedCls.weaknessWeight,
          },
          notes: row.notes || '',
          playedAt: playedAtByMatchId.get(mid) || null,
          createdAt: row.created_at,
        };
      });

      // SPEC 56: 並び順を「試合日時降順（未取得時は生成日時）」に統一し、「最新1件」を実際の最新試合に一致させる
      mappedAnalyses.sort((a: any, b: any) => {
        const ta = new Date(a.playedAt || a.createdAt || 0).getTime();
        const tb = new Date(b.playedAt || b.createdAt || 0).getTime();
        return tb - ta;
      });

      return NextResponse.json({
        mode: 'history',
        analyses: mappedAnalyses,
      });
    }

    if (mode === 'trends') {
      const limit = Math.min(50, Math.max(5, Number(body.limit) || 20));
      // Pilot 指示文29: ソロQの傾向集計にフレックス(440)・ノーマルを混ぜないよう queue_id で厳密に分離する。
      // SPEC 65: queueScope 指定時はその枠だけで集計する（ノーマルをランクとは別枠で見るため）。
      // 未指定時は従来動作: ソロQ優先で、ランク未到達アカウント（例: Kazu#4036）のように
      // ソロQが3件未満の場合はノーマル（400/430/480/490）へフォールバックする。
      const requestedScope: 'solo' | 'normal' | null =
        body.queueScope === 'solo' || body.queueScope === 'normal' ? body.queueScope : null;

      const fetchNormalRows = async () => {
        const { data: normalRows, error: normalErr } = await supabase!
          .from('coach_analyses').select(COACH_TRENDS_COLUMNS).eq('puuid', puuid)
          .in('queue_id', [400, 430, 480, 490])
          .order('created_at', { ascending: false }).limit(limit);
        if (normalErr) throw normalErr;
        return normalRows || [];
      };

      let analyses: any[] = [];
      let queueScope: 'solo' | 'normal' = requestedScope ?? 'solo';

      if (requestedScope === 'normal') {
        analyses = await fetchNormalRows();
      } else {
        const { data: soloRows, error } = await supabase
          .from('coach_analyses').select(COACH_TRENDS_COLUMNS).eq('puuid', puuid)
          .or('queue_id.is.null,queue_id.eq.420')
          .order('created_at', { ascending: false }).limit(limit);
        if (error) throw error;
        analyses = (soloRows || []).filter((r: any) => r.queue_id !== 440);
        queueScope = 'solo';
      }

      if (requestedScope === null && analyses.length < 3) {
        const normalRows = await fetchNormalRows();
        if (normalRows.length >= 3) {
          analyses = normalRows;
          queueScope = 'normal';
        }
      }

      if (analyses.length < 3) {
        return NextResponse.json({
          mode: 'trends', enough: false, count: analyses.length, queueScope,
          message: queueScope === 'normal'
            ? 'ノーマルの傾向分析には、ノーマル戦の自動振り返りが3件以上必要です。'
            : '傾向分析には自動振り返りの蓄積が3件以上必要です。',
        });
      }

      const agg = computeTrendAggregates(analyses);
      const { deathPhases: phaseCount, topKillers, topWeaknesses, csTrend, visionTrend, winRate, totalDeaths } = agg;

      // 2026年オブジェクト直前スローデス等の悪癖診断を実行（不可抗力負けは重み 0.35 で軽減）
      const allDeaths: DeathEvent[] = [];
      for (const a of analyses) {
        const { weaknessWeight } = resolveClassificationForAnalysisRow(a);
        for (const ev of (a.death_timeline || []) as any[]) {
          const sec = typeof ev.timestampSec === 'number'
            ? ev.timestampSec
            : typeof ev.timestamp === 'number'
            ? Math.floor(ev.timestamp / 1000)
            : 0;
          allDeaths.push({
            timestampSec: sec,
            phase: ev.phase,
            killer: ev.killer,
            teamGoldDiffAtDeath: ev.teamGoldDiffAtDeath,
            weight: weaknessWeight,
          });
        }
      }
      const habitAudit = auditPlayerHabits(allDeaths, agg.mainRole);

      const prompt = `あなたはLoL 2026年最新シーズン（Season 16 / パッチ26.x）の超一流辛口・即効性重視のAIコーチ（Veigar v2スタイル）です。
プレイヤーの直近${analyses.length}試合の客観的データと「悪癖診断エンジン」の結果から、勝率を劇的に引き上げるための【たった1つの致命的悪癖の破壊】と【次戦の絶対行動ルール】を断定してください。

【対象の枠】
${queueScope === 'normal'
  ? 'ノーマル戦のみの集計です（ランク戦とは別枠）。ランク・LPの文脈で語らず、ノーマル戦での課題として述べてください。'
  : 'ソロキュー（ランク戦）のみの集計です。'}

【プレイヤー情報】
${formatMainRoleLine(agg)}
${formatMatchClassificationBlock(agg)}
・勝率: ${winRate}% (総デス数: ${totalDeaths})
・デス時間帯: 序盤${phaseCount.序盤} / 中盤${phaseCount.中盤} / 終盤${phaseCount.終盤}
${formatDeathContextBlock(agg)}
・CS/min推移: 直近${csTrend.recent} ← 以前${csTrend.older}
・Vision/min推移: 直近${visionTrend.recent} ← 以前${visionTrend.older}
・狩られた敵: ${topKillers.map((k) => `${k.champion}(${k.count})`).join(', ') || 'なし'}
・頻出課題（不可抗力負けは重み×${agg.classificationBreakdown.unavoidableLossWeight}で軽減済み）: ${topWeaknesses.map((w) => `${w.label}(重み${w.weightedScore}/${w.rawCount}回)`).join(', ') || 'なし'}

【2026年悪癖診断エンジン判定結果】
・主要悪癖コード: ${habitAudit.primaryHabitTrap.code} (${habitAudit.primaryHabitTrap.severity})
・タイトル: ${habitAudit.primaryHabitTrap.title}
・診断要約: ${habitAudit.primaryHabitTrap.description}
・オブジェクト直前45秒以内のスローデス: 計${habitAudit.objectiveThrowDeaths.length}回
${habitAudit.objectiveThrowDeaths.slice(0, 3).map((d) => `  - ${d.deathFormatted} (${d.objective} 湧き${d.secondsBeforeSpawn}秒前)`).join('\n')}
・推奨アクションルール: ${habitAudit.primaryHabitTrap.nextGameActionRule}

【回答フォーマット（厳格な制約）】
※「意識しましょう」「状況に応じて」等の曖昧な逃げ言葉は絶対禁止。
※神話アイテムや旧シーズン・旧仕様（旧3:30カニ、旧5分/10分幼虫、旧アタカン等）の概念は一切出さず、2026年公式最新基準（スカトル初湧き02:55、ドラゴン05:00、ヴォイドグラブ08:00単発湧き、ヘラルド15:00、バロン20:00）で語ること。
※日本語300〜400字程度で、以下の構成で出力してください：

1. 【断定：あなたの首を絞めているたった1つの悪癖】
データに基づき、なぜ負けに直結しているかを容赦なく言語化。
2. 【2026年メカニズム解説】
なぜその行動が2026年のメタ（02:55スカトル前倒し、08:00幼虫1回限定など）で致命傷になるのかの論理的根拠。
3. 【次戦の絶対合言葉（アクションルール）】
次の試合のロード画面で唱える「具体的トリガー＋行動」を1行で提示。`;

      const summary = await callGemini(prompt, { temperature: 0.7, maxOutputTokens: 2048 });

      return NextResponse.json({
        mode: 'trends',
        enough: true,
        queueScope,
        count: analyses.length,
        winRate,
        totalDeaths,
        deathPhases: phaseCount,
        topKillers,
        topWeaknesses,
        classificationBreakdown: agg.classificationBreakdown,
        csTrend,
        visionTrend,
        habitAudit,
        summary,
      });
    }

    if (mode === 'regenerate') {
      const parsed = parseRegenerateMatchId(body);
      if (!parsed.ok) {
        return NextResponse.json({ error: parsed.error }, { status: 400 });
      }
      const review = await runPostGameReview({
        matchId: parsed.matchId,
        puuid,
        gameName: gameName.trim(),
        tagLine: tagLine.trim(),
      });
      return NextResponse.json({
        mode: 'regenerate',
        analysis: formatRegeneratedAnalysis(review),
      });
    }

    return NextResponse.json({ error: 'mode は history / trends / regenerate を指定してください' }, { status: 400 });
  } catch (e: any) {
    // SPEC 67-6.1: 生の例外文（英語のDB・APIエラー等）は画面に出さず、ログにだけ残す
    console.error('[coach/reviews] Error:', e);
    if (e instanceof RiotRateLimitError) {
      return NextResponse.json(
        { error: 'Riot APIの利用上限に達しています。少し時間をおいて再試行してください。' },
        { status: 429 },
      );
    }
    return NextResponse.json(
      { error: '処理に失敗しました。時間をおいて再試行してください。' },
      { status: 500 },
    );
  }
}
