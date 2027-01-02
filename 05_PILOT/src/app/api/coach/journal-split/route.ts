import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { supabase } from '@/lib/supabaseClient';
import { callGemini } from '@/lib/geminiClient';
import { resolveRosterChampion } from '@/lib/championRoster';
import { appendMatchupMemo } from '@/lib/matchupMemo';
import {
  buildJournalSplitPrompt,
  parseJournalSplitResponse,
  type SplitJournalItem,
} from '@/lib/postgameJournalSplit';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/coach/journal-split
 * - action: 'preview' -> 試合後の感想メモをAIで4カテゴリ（対面/自チャンプ/マクロ/次戦ルール）へ分割
 * - action: 'save'    -> 承認した項目を matchup_sentinel / personal_knowledge / pilot_next_match_rule へ保存
 */
export async function POST(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ ok: false, error: 'Supabaseクライアント未初期化' }, { status: 500 });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || 'preview');

    if (action === 'preview') {
      const memo = String(body?.memo || '').trim();
      if (memo.length < 10) {
        return NextResponse.json(
          { ok: false, error: '感想メモは10文字以上入力してください。' },
          { status: 400 }
        );
      }

      const myChampion = String(body?.myChampion || '').trim();
      const enemyChampion = String(body?.enemyChampion || '').trim();
      const lane = String(body?.lane || '').trim();

      const prompt = buildJournalSplitPrompt({ memo, myChampion, enemyChampion, lane });
      const rawText = await callGemini(prompt, {
        temperature: 0.2,
        maxOutputTokens: 2048,
        responseMimeType: 'application/json',
      });

      const parsed = parseJournalSplitResponse(rawText, { myChampion, enemyChampion, lane });
      if (parsed.length === 0) {
        return NextResponse.json(
          { ok: false, error: '感想からノウハウを分割できませんでした。もう少し具体的に書いて再試行してください。' },
          { status: 422 }
        );
      }

      // チャンピオン名を公式英語IDへ可能な範囲で正規化
      const normalized = await Promise.all(
        parsed.map(async (item) => {
          const resolvedMy = item.champion ? (await resolveRosterChampion(item.champion)) || item.champion : '';
          const resolvedEnemy = item.enemyChampion
            ? (await resolveRosterChampion(item.enemyChampion)) || item.enemyChampion
            : '';
          return {
            ...item,
            champion: resolvedMy,
            enemyChampion: resolvedEnemy,
          };
        })
      );

      return NextResponse.json({ ok: true, items: normalized });
    }

    if (action === 'save') {
      const items: SplitJournalItem[] = Array.isArray(body?.items) ? body.items : [];
      const selectedItems = items.filter((it) => it && it.selected !== false && String(it.content || '').trim());
      if (selectedItems.length === 0) {
        return NextResponse.json({ ok: false, error: '保存する項目を1つ以上選択してください。' }, { status: 400 });
      }

      const results: Array<{ id: string; ok: boolean; destination: string; message: string }> = [];

      for (const item of selectedItems) {
        const content = String(item.content || '').trim();
        const title = String(item.title || '').trim() || content.slice(0, 24);

        if (item.category === 'matchup' && item.champion && item.enemyChampion) {
          const res = await appendMatchupMemo({
            myChampion: item.champion,
            enemyChampion: item.enemyChampion,
            text: `${title}\n${content}`,
            label: '試合後感想メモ',
            source: 'postgame_journal_split',
          });
          results.push({
            id: item.id,
            ok: res.ok,
            destination: 'matchup_sentinel',
            message: res.ok
              ? `対面DB（${res.matchupId}）へ追記しました`
              : `対面DB追記に失敗: ${res.error}`,
          });
          continue;
        }

        if (item.category === 'next_rule') {
          const { error: ruleErr } = await supabase.from('ktm_settings').upsert(
            {
              key: 'pilot_next_match_rule',
              value: {
                title,
                actionRule: content.slice(0, 120),
                savedAt: new Date().toISOString(),
                source: 'postgame_journal_split',
              },
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'key' }
          );
          results.push({
            id: item.id,
            ok: !ruleErr,
            destination: 'pilot_next_match_rule',
            message: ruleErr
              ? `次戦ルール保存に失敗: ${ruleErr.message}`
              : '次戦HUD（開幕90秒カード）の意識ルールへ設定しました',
          });
          continue;
        }

        // champion / macro（または相手不明のmatchupフォールバック）は personal_knowledge へ即承認で蓄積
        const resolvedChamp = item.champion ? (await resolveRosterChampion(item.champion)) || item.champion : 'Unknown';
        const tags = Array.from(
          new Set([
            '実戦感想',
            item.category === 'champion' ? '自チャンプ知見' : 'マクロ論',
            item.lane !== 'COMMON' ? item.lane : '',
            ...(Array.isArray(item.tags) ? item.tags : []),
          ].filter(Boolean))
        );

        const { error: insErr } = await supabase.from('personal_knowledge').insert({
          title: `【実戦感想】${title}`,
          content,
          champion: item.category === 'macro' ? 'Unknown' : resolvedChamp,
          tags,
          review_status: 'approved',
          source_url: null,
        });
        results.push({
          id: item.id,
          ok: !insErr,
          destination: 'personal_knowledge',
          message: insErr
            ? `攻略ライブラリ保存に失敗: ${insErr.message}`
            : `攻略ライブラリ（${item.category === 'macro' ? '共通/マクロ' : resolvedChamp}）へ保存しました`,
        });
      }

      const savedCount = results.filter((r) => r.ok).length;
      return NextResponse.json({
        ok: savedCount > 0,
        savedCount,
        totalRequested: selectedItems.length,
        results,
      });
    }

    return NextResponse.json({ ok: false, error: `未対応のactionです: ${action}` }, { status: 400 });
  } catch (err: any) {
    return apiErrorResponse(err, '感想のAI分割処理に失敗しました。', 500, '[POST /api/coach/journal-split]', { extra: { ok: false }, allowSafeJapanese: true });
  }
}
