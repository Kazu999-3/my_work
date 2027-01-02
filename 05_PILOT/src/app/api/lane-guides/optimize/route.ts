import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { LaneKey, LANE_CONFIG } from '@/lib/laneDetector';
import { callGeminiWithRetry } from '@/lib/geminiClient';
import {
  splitVideoIndexSection,
  reattachVideoIndexSection,
  validateOptimizationQuality,
  dedupeArchiveHeadings,
  splitOversizedBodyForOptimize,
} from '@/lib/bibleOptimizeGuard';
import { apiErrorResponse } from '@/lib/apiError';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

// 週次自動最適化の対象レーン一覧を返す
export async function GET(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }
    const { searchParams } = new URL(req.url);
    const minChars = Math.max(3000, parseInt(searchParams.get('minChars') || '10000', 10) || 10000);
    const limit = Math.min(10, Math.max(1, parseInt(searchParams.get('limit') || '2', 10) || 2));

    const { data, error } = await supabase
      .from('lane_guides')
      .select('lane, body, updated_at');

    if (error) throw error;

    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const targets = (data || [])
      .filter((r: any) => {
        const len = (r.body || '').trim().length;
        const isRecent = r.updated_at ? new Date(r.updated_at).getTime() >= sevenDaysAgo : false;
        return len >= minChars || (isRecent && len >= 6000 && /第8章|実戦動画・プロ(?:解説|解析)からの最新マクロ知見/.test(r.body || ''));
      })
      .map((r: any) => ({
        lane: r.lane,
        length: (r.body || '').length,
        updated_at: r.updated_at,
      }))
      .sort((a, b) => b.length - a.length)
      .slice(0, limit);

    return NextResponse.json({ success: true, total: targets.length, targets });
  } catch (e: any) {
    console.error('[lane-guides/optimize] GET エラー:', e);
    return apiErrorResponse(e, '対象取得に失敗しました', 500, '[lane-guides/optimize]', { allowSafeJapanese: true });
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }
    const db = supabase;
    const body = await req.json();
    const { action, lane, optimizedBody } = body;

    const targetLane = (lane || 'JG') as LaneKey;
    const laneInfo = LANE_CONFIG[targetLane] || LANE_CONFIG.COMMON;

    // ──────────────────────────────────────────
    // 1. 反映（apply）アクション
    // ──────────────────────────────────────────
    if (action === 'apply') {
      if (!optimizedBody || typeof optimizedBody !== 'string' || !optimizedBody.trim()) {
        return NextResponse.json({ error: '最適化後の本文が空です' }, { status: 400 });
      }

      const { data: record, error: selErr } = await db
        .from('lane_guides')
        .select('title, body, source_count')
        .eq('lane', targetLane)
        .maybeSingle();

      if (selErr) throw selErr;

      const trimmed = optimizedBody.trim();
      if (record?.body && body.force !== true) {
        const validation = validateOptimizationQuality(record.body, trimmed);
        if (!validation.ok) {
          return NextResponse.json(
            {
              error: `最適化結果の品質検証に失敗したため適用を中止しました: ${validation.reasons.join(' / ')}`,
              validation,
            },
            { status: 422 }
          );
        }
      }
      if (record?.body && record.body !== trimmed) {
        try {
          await db.from('knowledge_revisions').insert({
            target_type: 'lane_guide',
            target_key: targetLane,
            field: 'body',
            before_text: record.body,
            after_text: trimmed,
            source_title: body.sourceTitle || 'AIレーンガイド最適化',
            source_id: null,
          });
        } catch (revErr) {
          console.warn('[lane-guides/optimize] 履歴保存スキップ:', revErr);
        }
      }

      const { error: upErr } = await db
        .from('lane_guides')
        .upsert({
          lane: targetLane,
          title: record?.title || `${laneInfo.name} レーン攻略ガイド`,
          body: trimmed,
          source_count: record?.source_count || 1,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'lane' });

      if (upErr) throw upErr;

      return NextResponse.json({
        success: true,
        message: `${laneInfo.name} ガイドを最新の最適化版に更新しました`,
      });
    }

    // ──────────────────────────────────────────
    // 2. プレビュー生成（preview）アクション
    // ──────────────────────────────────────────
    const { data: record, error: selErr } = await db
      .from('lane_guides')
      .select('lane, title, body, source_count')
      .eq('lane', targetLane)
      .maybeSingle();

    if (selErr) throw selErr;

    const currentBody = record?.body || '';
    if (!currentBody.trim()) {
      return NextResponse.json({ error: '対象レーンのガイド本文が存在しません' }, { status: 400 });
    }

    // 重複アーカイブ見出し・Harvestノイズを機械除去した上で、インデックスを切り離す
    const preCleaned = dedupeArchiveHeadings(currentBody);
    const split = splitVideoIndexSection(preCleaned);

    // 冗長なメタデータヘッダーや連続改行を整理（動画インデックスは分離して機械温存）
    const cleanedForPrompt = split.bodyForOptimize
      .replace(/>\s*📺\s*\*\*元動画情報\*\*[\s\S]*?---\n+/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    // 35,000字超（例: JG 99,576字）の場合は、未統合記事チャンクを先に重複排除リストへ統合する2段パス
    let preparedBody = cleanedForPrompt;
    if (cleanedForPrompt.length > 35000) {
      const oversized = splitOversizedBodyForOptimize(cleanedForPrompt, 26000);
      if (oversized.articleChunks.length > 0) {
        const compressedChunks: string[] = [];
        for (let i = 0; i < oversized.articleChunks.length; i++) {
          const chunkPrompt = `あなたはLoLのトッププロアナリストです。以下は【${laneInfo.name}】の未統合マクロ知見群（パート ${i + 1}/${oversized.articleChunks.length}）です。
重複する記述・前置き・Harvest・旧仕様（アタカン等）を除去し、固有の実戦マクロ判断ルール（Why & When・時刻・数値・ウェーブ/オブジェクト/ローム基準）だけを箇条書きで重複なく抽出してください。
文字数の下限・固定上限はありません。

${oversized.articleChunks[i]}`;
          const compressed = await callGeminiWithRetry(chunkPrompt, {
            temperature: 0.15,
            maxOutputTokens: 8192,
            timeoutMs: 90000,
          });
          if (compressed?.trim()) {
            compressedChunks.push(compressed.trim());
          }
        }
        preparedBody = [
          oversized.baseBody,
          compressedChunks.length > 0
            ? `## 統合対象の固有マクロ知見リスト（記事チャンク重複排除済み）\n\n${compressedChunks.join('\n\n')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n');
      }
    }

    const prompt = `あなたはLeague of Legendsのトッププロアナリスト兼エグゼクティブコーチです。
以下は【${laneInfo.name}】レーンの現在の攻略ガイド本文です（末尾の動画インデックス一覧はシステム側で自動温存するため除外済みです）。
末尾に蓄積された最新動画知見を、ガイド全体の体系的な各章（基本思想・序盤・中盤・終盤/集団戦・マクロ原則等）へ自然に組み込み、重複するアーカイブ章と記述を1本化して、洗練された実戦バイブルへと再構築してください。

【現在のガイド本文】
${preparedBody}

【再構築・最適化の指針（絶対遵守・文字数固定なし）】:
1. **文字数は固定しない（下限なし・一律上限なし）**:
   - 情報が少ない箇所は水増しせず簡潔に保ち、固有の判断ルール・数値・時刻（MM:SS）は**一切切り捨てず**該当する各章へ組み込んでください。
   - 減らす対象は「同じ意味の重複記述」「重複したアーカイブ見出し（解説/解析の表記揺れ）」「Harvest節」「旧仕様ノイズ」だけです。
2. **現行2027年シーズン仕様（Season 17 / Patch 27.x）との整合性**:
   - 序盤オブジェクト: リフトスカトル（02:55）・第1ドラゴン（05:00）・ヴォイドグラブ（08:00〜14:45、1試合1回）。
   - 中盤以降オブジェクト: リフトヘラルド（15:00〜19:45）・バロン（20:00）。※アタカン削除済み・Faelights廃止・リーシュ不要・14:00プレート消滅等の旧仕様は修正・除去してください。
3. **章立ての統一（Markdown形式）**:
   - 既存の章立て（## 1. 〜、## 2. 〜）を尊重し、重複した末尾アーカイブ章は残さず各章へ統合してください（動画インデックスはシステム側で自動結合するため出力不要です）。
4. **出力形式**:
   - 最適化後のガイド本文をMarkdown形式のみで出力してください（\`\`\`markdown などのコードブロック記法は不要です）。`;

    const rawOptimized = await callGeminiWithRetry(prompt, {
      temperature: 0.2,
      maxOutputTokens: 16384,
      timeoutMs: 120000,
    });
    const cleanedOptimized = (rawOptimized || '').trim().replace(/^```[a-z]*\n?/, '').replace(/```$/, '').trim();
    const finalOptimized = cleanedOptimized
      ? reattachVideoIndexSection(cleanedOptimized, split.preservedIndexSection, split.newArticleVideos)
      : currentBody;
    const validation = validateOptimizationQuality(currentBody, finalOptimized);

    return NextResponse.json({
      success: true,
      lane: targetLane,
      laneName: laneInfo.name,
      currentBody,
      optimizedBody: finalOptimized,
      validation,
      sourceCount: record?.source_count || 0,
    });
  } catch (e: any) {
    console.error('[lane-guides/optimize] エラー:', e);
    return apiErrorResponse(e, '最適化処理に失敗しました', 500, '[lane-guides/optimize]', { allowSafeJapanese: true });
  }
}
