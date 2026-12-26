import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { callGemini } from '@/lib/geminiClient';
import { normalizeChampionName } from '@/lib/championNames';
import { searchReferenceItems } from '@/lib/referenceSearch';
import { searchPersonalKnowledgeFromDb } from '@/lib/personalKnowledgeSearch';
import { getCalendarPatch } from '@/lib/ddragonClient';
import { summarizeRecurringHabits } from '@/lib/coachTimelineAudit';

/**
 * SPEC 10: AIコーチ回答のバリデーションとサニタイズ
 * - 未記入プレースホルダー（「約何秒」「○○」「XX」等）の自動補正・除去
 * - 中国語誤訳スキル名の Riot 公式日本語名への自動補正（例: 「突っ向勝負」➔「真っ向勝負」）
 * - 意味不明語（「信長値」➔「射程」等）のサニタイズ
 */
function validateAndSanitizeCoachAnswer(text: string): string {
  if (!text) return text;
  let s = text;

  const TERM_FIXES: [RegExp, string][] = [
    [/突っ?向勝負/g, '真っ向勝負'],
    [/突進パンチ/g, '真っ向勝負(Q)'],
    [/通常攻撃の信長値/g, '通常攻撃の射程・リーチ'],
    [/信長値/g, '射程・リーチ'],
    [/闪く/g, '光る'],
    [/チーク/g, 'トレード'],
  ];
  for (const [pattern, replacement] of TERM_FIXES) {
    s = s.replace(pattern, replacement);
  }

  s = s.replace(/【約何秒】/g, '【数秒間】');
  s = s.replace(/約何秒/g, '状況に応じた秒数');
  s = s.replace(/[○◯]{2,}/g, '主要スキル');
  s = s.replace(/X{2,}/g, '敵スキル');
  s = s.replace(/△{2,}/g, '状況');
  s = s.replace(/\[未定\]/g, '適宜判断');

  return s.trim();
}

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      myChampion = 'Darius',
      enemyChampion = 'Aatrox',
      lane = 'TOP',
      question = '',
      history = [],
      matchContext = '',
    } = body;
    const trimmedMatchContext = String(matchContext || '').trim().slice(0, 1500);

    const normMyChampion = normalizeChampionName(String(myChampion || '')) || String(myChampion || 'Darius');
    const normEnemyChampion = normalizeChampionName(String(enemyChampion || '')) || String(enemyChampion || 'Aatrox');

    const trimmedQuestion = String(question || '').trim();
    if (!trimmedQuestion) {
      return NextResponse.json({ error: '質問を入力してください' }, { status: 400 });
    }

    const currentPatch = await getCalendarPatch().catch(() => '26.24');

    // 1. データベースから自チャンプ＆対面＆GLOBAL教本＆レーンガイド＆直近同チャンプ戦績を並列取得
    const sources: string[] = [];
    let myFactsText = '';
    let enemyFactsText = '';
    let matchupMemoText = '';
    let globalGuideText = '';
    let laneGuideText = '';
    let personalTrendText = '';

    const normalizedLaneKey = (() => {
      const l = String(lane || '').toUpperCase();
      if (l === 'JUNGLE' || l === 'JG') return 'JG';
      if (l === 'MIDDLE' || l === 'MID') return 'MID';
      if (l === 'BOTTOM' || l === 'ADC' || l === 'BOT') return 'ADC';
      if (l === 'UTILITY' || l === 'SUP' || l === 'SUPPORT') return 'SUP';
      return 'TOP';
    })();

    if (supabase) {
      try {
        const [{ data: myData }, { data: enemyData }, { data: sentinel }, { data: globalSentinel }, { data: laneGuide }, { data: recentSelfMatches }] = await Promise.all([
          supabase
            .from('champion_facts')
            .select('weaknesses, counter_champions, powerspikes, builds, patch')
            .eq('champion', normMyChampion)
            .maybeSingle(),
          supabase
            .from('champion_facts')
            .select('weaknesses, counter_champions, patch')
            .eq('champion', normEnemyChampion)
            .maybeSingle(),
          supabase
            .from('matchup_sentinel')
            .select('strategy')
            .eq('champion', normMyChampion)
            .eq('enemy', normEnemyChampion)
            .not('strategy', 'is', null)
            .maybeSingle(),
          supabase
            .from('matchup_sentinel')
            .select('strategy')
            .eq('champion', normMyChampion)
            .eq('enemy', 'GLOBAL')
            .not('strategy', 'is', null)
            .maybeSingle(),
          supabase
            .from('lane_guides')
            .select('title, body')
            .eq('lane', normalizedLaneKey)
            .maybeSingle(),
          // SPEC 65: 直近傾向はランク向け集計としてソロQ（420／null）のみに絞る
          supabase
            .from('coach_analyses')
            .select('win, weaknesses, champion, death_timeline')
            .ilike('champion', normMyChampion)
            .or('queue_id.is.null,queue_id.eq.420')
            .order('created_at', { ascending: false })
            .limit(5),
        ]);

        if (myData) {
          sources.push(`${normMyChampion} 辞典データ (辞典更新: Patch ${myData.patch || '不明'})`);
          const parts = [];
          if (myData.weaknesses) parts.push(`【弱み・隙】\n${myData.weaknesses}`);
          if (myData.counter_champions) parts.push(`【苦手な相手】\n${myData.counter_champions}`);
          if (myData.powerspikes) parts.push(`【パワースパイク】\n${myData.powerspikes}`);
          myFactsText = parts.join('\n\n');
        }

        if (enemyData) {
          sources.push(`${normEnemyChampion} 辞典データ`);
          if (enemyData.weaknesses) {
            enemyFactsText = `【敵の弱み・隙】\n${enemyData.weaknesses}`;
          }
        }

        if (sentinel?.strategy) {
          sources.push(`vs ${normEnemyChampion} 特化戦術メモ`);
          matchupMemoText = `【実戦対面メモ】\n${sentinel.strategy}`;
        }

        if (globalSentinel?.strategy) {
          sources.push(`${normMyChampion} 統合教本`);
          globalGuideText = `【${normMyChampion} 全体方針・教本抜粋】\n${String(globalSentinel.strategy).slice(0, 800)}`;
        }

        if (laneGuide?.body) {
          sources.push(`レーンガイド(${normalizedLaneKey})`);
          laneGuideText = `【${laneGuide.title || `${normalizedLaneKey} レーンガイド`} 要旨】\n${String(laneGuide.body).slice(0, 600)}`;
        }

        const habitSummary = summarizeRecurringHabits(recentSelfMatches || []);
        if (habitSummary) {
          sources.push(`${normMyChampion} 直近戦績傾向`);
          personalTrendText = `【質問者自身の直近 ${normMyChampion} 戦績傾向】\n${habitSummary.summaryText}`;
        }
      } catch (dbErr) {
        console.warn('[Coach Ask] DBデータ取得失敗（LLM単体で回答します）:', dbErr);
      }
    }

    // 1.5 動的RAG: 質問・レーン・対面に基づいてLoL戦術ライブラリから関連知見を検索抽出
    const relevantTactics = searchReferenceItems(trimmedQuestion, lane, myChampion, enemyChampion, 4);
    let dynamicTacticsText = '';
    if (relevantTactics.length > 0) {
      dynamicTacticsText = relevantTactics
        .map((t) => `- [${t.code} ${t.author}] ${t.title}:\n  要約: ${t.summary || t.content.slice(0, 150)}`)
        .join('\n');

      relevantTactics.forEach((t) => {
        sources.push(`戦術正本: ${t.title}`);
      });
    }

    // 1.6 攻略ライブラリ（動画知見 ＆ ゆにか記事 personal_knowledge）を検索し上位3件を注入
    const matchedLibraryItems = await searchPersonalKnowledgeFromDb(supabase, {
      query: trimmedQuestion,
      lane,
      myChampion: normMyChampion,
      enemyChampion: normEnemyChampion,
      limit: 3,
      maxExcerptChars: 320,
    });
    const libraryKnowledgeText = matchedLibraryItems.length > 0
      ? matchedLibraryItems
          .map((item, idx) => {
            const kindLabel = item.sourceKind === 'yunika' ? 'ゆにか記事' : '動画知見';
            const periodTag = item.publishedLabel ? `・${item.publishedLabel}頃` : '';
            return `- [${kindLabel}${idx + 1}${periodTag}] ${item.title}${item.champion ? ` (対象: ${item.champion})` : ''}:\n  抜粋: ${item.excerpt}`;
          })
          .join('\n')
      : '';
    const librarySources = matchedLibraryItems.map((item) => ({
      id: item.id,
      title: item.title,
      libraryUrl: item.libraryUrl,
      sourceUrl: item.sourceUrl,
      champion: item.champion,
      author: item.author,
      sourceKind: item.sourceKind,
      createdAt: item.createdAt,
      publishedLabel: item.publishedLabel,
    }));

    if (sources.length === 0 && librarySources.length === 0) {
      sources.push('LoL一般戦術理論 ＆ スキル仕様データ');
    }
    sources.push('LoL体系化戦術基準(ターン同期・ウェーブ制御・損益計算)');

    // 2. システムプロンプトの構築（対象チャンプ・ロールに関係ない固有記述を排除し純化）
    const contextInfo = [
      `【コンテキスト】`,
      `- 現行パッチ (Riot公式DataDragon自動取得): ${currentPatch}`,
      `- 自チャンピオン: ${normMyChampion}`,
      `- 対面相手: ${normEnemyChampion}`,
      `- レーン: ${lane}`,
      trimmedMatchContext ? `\n【この試合の実測データ・発生した課題】\n${trimmedMatchContext}` : '',
      personalTrendText ? `\n${personalTrendText}` : '',
      myFactsText ? `\n【自チャンプ(${normMyChampion})の正本データ】\n${myFactsText}` : '',
      enemyFactsText ? `\n【敵チャンプ(${normEnemyChampion})の正本データ】\n${enemyFactsText}` : '',
      matchupMemoText ? `\n【実戦対面メモ(vs ${normEnemyChampion})】\n${matchupMemoText}` : '',
      globalGuideText ? `\n${globalGuideText}` : '',
      laneGuideText ? `\n${laneGuideText}` : '',
      dynamicTacticsText ? `\n【動的参照：LoL公式戦術ライブラリ】\n${dynamicTacticsText}` : '',
      libraryKnowledgeText ? `\n【動的参照：攻略ライブラリ（ゆにか記事・動画知見の上位最大3件）】\n${libraryKnowledgeText}` : '',
    ].filter(Boolean).join('\n');

    const prompt = `
あなたはLeague of Legendsの超一流AI戦術コーチです。
プレイヤーからの対面や戦術に関する質問に対して、論理的で具体的、かつ即座に実戦で試せるアドバイスを日本語で返してください。

${contextInfo}

【過去のチャット文脈】
${Array.isArray(history) && history.length > 0
  ? history.slice(-4).map((h: any) => `${h.role === 'user' ? 'プレイヤー' : 'コーチ'}: ${h.content}`).join('\n')
  : '（過去のやりとりなし）'}

【プレイヤーからの質問】
${trimmedQuestion}

【回答のルール】
1. 曖昧な抽象論（「頑張ってCSを取りましょう」等）ではなく、スキルの当て方、CDの隙、ウェーブ管理、初動3分やLv6のキルラインなど、具体的なアクションを提示すること。
2. 上記の【動的参照：LoL公式戦術ライブラリ】【動的参照：攻略ライブラリ】や正本データがある場合は、内部コード番号（D39, Y1等）は出さずに分かりやすい戦術名・記事タイトルと具体的な実戦知見・数値（秒数・体数等）を根拠として反映すること。
3. 文体は親しみやすく頼れるコーチ口調（「〜しよう」「〜がポイントだ」等）にすること。
4. 長すぎず、試合前に30秒で読める簡潔な構成（箇条書き2〜3点＋要約）にすること。
5. 【厳格】スキル名はRiot公式の正式日本語名（例: ViのQは「真っ向勝負」、Rは「強行突入」）を用い、中国語や不正確な訳語を使用しないこと。
6. 【厳格】「約何秒」「○○」などの未記入プレースホルダーは絶対に出力せず、具体的な秒数または具体的な状況を明記すること。
7. 【論理検証】QとRなど異なるスキルの効果や仕様を混同・混線させないこと。
8. 【時期とパッチの扱い】現行パッチ番号は「${currentPatch}」を正とすること。辞典データの最終更新パッチを現行パッチと混同しないこと。
9. 【定量的思考原則（2026年最新メタ共通基準）】:
   - 先出しとターン同期: レーンや川の主導権を得た後は居座らず、味方とリコールテンポ（ターン）を同期させる。
   - リコール・アイテム管理: 1500G以上の抱え落ちを防ぎ、オブジェクト出現60〜90秒前にリコールして装備と体力を整える。
   - デスの30秒前視点: デスの瞬間ではなく「30秒前のウェーブ状況・敵JG位置・味方との距離」から原因を特定する。
   - オブジェクト基準: 2026年最新環境（スカトル02:55・ドラゴン05:00・グラブ08:00・ヘラルド15:00・バロン20:00）を前提に、不利サイドでは逆サイド交換（クロストレード）を優先する。
   - ウィーク/ストロングサイド: 味方JGが遠いウィークサイドではウェーブを引いて耐え、育っているストロングサイドと連動して人数有利を作る。
`.trim();

    // 3. Gemini 安定モデル優先（失敗時は geminiClient 内の Ollama フォールバック）で回答生成
    const rawAnswer = await callGemini(prompt, {
      model: 'gemini-3.5-flash',
      temperature: 0.25,
      maxOutputTokens: 2048,
      timeoutMs: 25000,
    });

    // 4. SPEC 10: 回答文のノイズ除去・サニタイズ検証
    const answer = validateAndSanitizeCoachAnswer(rawAnswer);

    return NextResponse.json({
      success: true,
      answer,
      sources,
      librarySources,
      myChampion,
      enemyChampion,
      lane,
    });
  } catch (error: any) {
    console.error('[Coach Ask Error]:', error);
    return NextResponse.json(
      { error: error.message || 'コーチへの質問回答中にエラーが発生しました' },
      { status: 500 }
    );
  }
}
