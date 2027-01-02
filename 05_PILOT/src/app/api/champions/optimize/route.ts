import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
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

// 週次自動最適化の対象一覧を返す（文字数が長い教本や直近7日以内に更新された教本を優先）
export async function GET(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }
    const { searchParams } = new URL(req.url);
    const minChars = Math.max(4000, parseInt(searchParams.get('minChars') || '12000', 10) || 12000);
    const limit = Math.min(20, Math.max(1, parseInt(searchParams.get('limit') || '5', 10) || 5));

    const { data, error } = await supabase
      .from('matchup_sentinel')
      .select('champion, strategy, created_at')
      .eq('enemy', 'GLOBAL');

    if (error) throw error;

    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const targets = (data || [])
      .filter((r: any) => {
        const len = (r.strategy || '').trim().length;
        const isRecent = r.created_at ? new Date(r.created_at).getTime() >= sevenDaysAgo : false;
        // 記事統合直後の長文教本、または十分に長い教本を対象にする
        return len >= minChars || (isRecent && len >= 7000 && (r.strategy || '').includes('## 【記事】'));
      })
      .map((r: any) => ({
        championId: r.champion,
        length: (r.strategy || '').length,
        created_at: r.created_at,
      }))
      .sort((a, b) => b.length - a.length)
      .slice(0, limit);

    return NextResponse.json({ success: true, total: targets.length, targets });
  } catch (e: any) {
    console.error('[champions/optimize] GET エラー:', e);
    return apiErrorResponse(e, '対象取得に失敗しました', 500, '[champions/optimize]', { allowSafeJapanese: true });
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }
    const db = supabase;
    const body = await req.json();
    const { action, championId, optimizedStrategy } = body;

    if (!championId || typeof championId !== 'string') {
      return NextResponse.json({ error: 'championId が必要です' }, { status: 400 });
    }

    // ──────────────────────────────────────────
    // 1. 反映（apply）アクション
    // ──────────────────────────────────────────
    if (action === 'apply') {
      if (!optimizedStrategy || typeof optimizedStrategy !== 'string' || !optimizedStrategy.trim()) {
        return NextResponse.json({ error: '最適化後の教本本文が空です' }, { status: 400 });
      }

      const { data: record, error: selErr } = await db
        .from('matchup_sentinel')
        .select('id, champion, strategy')
        .eq('champion', championId)
        .eq('enemy', 'GLOBAL')
        .maybeSingle();

      if (selErr) throw selErr;
      if (!record) {
        return NextResponse.json({ error: `該当する教本 (${championId} vs GLOBAL) が見つかりません` }, { status: 404 });
      }

      // 安全のため変更前の教本を knowledge_revisions に退避（1クリック復元用）
      const trimmed = optimizedStrategy.trim();
      if (record.strategy && body.force !== true) {
        const validation = validateOptimizationQuality(record.strategy, trimmed);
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
      if (record.strategy && record.strategy !== trimmed) {
        try {
          await db.from('knowledge_revisions').insert({
            target_type: 'matchup_sentinel',
            target_key: `champ_${championId}_global`,
            field: 'strategy',
            before_text: record.strategy,
            after_text: trimmed,
            source_title: body.sourceTitle || 'AI教本最適化',
            source_id: null,
          });
        } catch (revErr) {
          console.warn('[champions/optimize] 履歴保存スキップ:', revErr);
        }
      }

      const { error: upErr } = await db
        .from('matchup_sentinel')
        .update({
          strategy: trimmed,
        })
        .eq('id', record.id);

      if (upErr) throw upErr;

      return NextResponse.json({
        success: true,
        message: `${championId} の教本を最新の最適化版に更新しました`,
      });
    }

    // ──────────────────────────────────────────
    // 2. プレビュー生成（preview）アクション
    // ──────────────────────────────────────────
    const { data: record, error: selErr } = await db
      .from('matchup_sentinel')
      .select('id, champion, strategy')
      .eq('champion', championId)
      .eq('enemy', 'GLOBAL')
      .maybeSingle();

    if (selErr) throw selErr;
    if (!record || !record.strategy?.trim()) {
      return NextResponse.json({ error: `対象チャンピオン (${championId}) の教本データが存在しません` }, { status: 400 });
    }

    const currentStrategy = record.strategy;
    // 重複アーカイブ見出し・Harvestノイズを機械除去した上で、インデックスを切り離す
    const preCleaned = dedupeArchiveHeadings(currentStrategy);
    const split = splitVideoIndexSection(preCleaned);

    // 冗長なメタデータヘッダーや連続改行を整理（動画インデックスは分離して機械温存）
    const cleanedForPrompt = split.bodyForOptimize
      .replace(/>\s*📺\s*\*\*元動画情報\*\*[\s\S]*?---\n+/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    // 35,000字超（例: Belveth 9.6万字）の場合は、未統合記事チャンクを先に重複排除リストへ統合する2段パス
    let preparedBody = cleanedForPrompt;
    if (cleanedForPrompt.length > 35000) {
      const oversized = splitOversizedBodyForOptimize(cleanedForPrompt, 26000);
      if (oversized.articleChunks.length > 0) {
        const compressedChunks: string[] = [];
        for (let i = 0; i < oversized.articleChunks.length; i++) {
          const chunkPrompt = `あなたはLoLのトッププロアナリストです。以下は【${championId}】の未統合記事群（パート ${i + 1}/${oversized.articleChunks.length}）です。
重複する記述・前置き・Harvest・旧仕様（アタカン等）を除去し、固有の実戦判断ルール（Why & When・コンボ順・数値・時刻・対面対策・劣勢リカバリー・NG行動）だけを箇条書きで重複なく抽出してください。
文字数の下限・固定上限はありません。固有情報だけを落とさずに整理してください。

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
            ? `## 統合対象の固有知見リスト（記事チャンク重複排除済み）\n\n${compressedChunks.join('\n\n')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n');
      }
    }

    const prompt = `あなたはLeague of Legendsのトッププロアナリスト兼エグゼクティブコーチです。
以下は【${championId}】の現在の統合戦術マスター教本（GLOBAL戦略）の本文です（動画インデックス一覧はシステム側で自動温存するため除外済みです）。
蓄積された新規動画記事の知見（プロの判断基準 Why & When、スキル回し・コンボ、パワースパイク、序盤・中盤・集団戦、劣勢時の立て直し、苦手対面対策、NG行動）を、体系的な7章構成へ自然に統合・1本化してください。

【現在の教本本文】
${preparedBody}

【再構築・最適化の指針（絶対遵守・文字数固定なし）】:
1. **文字数は固定しない（下限なし・一律上限なし）**:
   - 情報が少ない場合は短くて構いません（一般論での水増し厳禁）。
   - 固有の判断ルール・数値・条件・コンボ順・時刻リンクが多い主力チャンピオンは、**固有の具体情報を一切削らず**自然な長さに保ってください。
   - 減らす対象は「同じ意味の重複記述」「挨拶・前置き」「Harvest節」「旧仕様ノイズ」だけです。
2. **現行2027年シーズン仕様（Season 17 / Patch 27.x）との整合性**:
   - 序盤オブジェクト: リフトスカトル（02:55）・第1ドラゴン（05:00）・ヴォイドグラブ（08:00〜14:45、1試合1回）。
   - 中盤以降オブジェクト: リフトヘラルド（15:00〜19:45）・バロン（20:00）。※アタカンは削除済み・Faelights廃止・リーシュ不要・14:00プレート消滅等の旧記述は修正・除去してください。
3. **章立ての統一（7章構成・Markdown形式）**:
   - 以下の7章構成で整理してください（動画インデックスはシステム側で自動結合するため出力不要です）：
     - ## 1. ⚡ 0秒チートシート（勝ち筋・初動・絶対NG）
     - ## 2. 🧭 チャンピオンの本質とピック判断
     - ## 3. ⌨️ スキル運用・コンボ・固有メカニクス
     - ## 4. ⏱️ 序盤の立ち回りとテンポ管理
     - ## 5. 🛠️ ビルドパスとパワースパイク分岐
     - ## 6. ⚔️ 中盤・オブジェクト・集団戦と劣勢リカバリー
     - ## 7. 🚨 絶対回避事項（NG行動リスト）
4. **出力形式**:
   - 最適化後の教本本文をMarkdown形式のみで出力してください（\`\`\`markdown などのコードブロック記法は不要です）。`;

    const rawOptimized = await callGeminiWithRetry(prompt, {
      temperature: 0.2,
      maxOutputTokens: 16384,
      timeoutMs: 120000,
    });
    const cleanedOptimized = (rawOptimized || '').trim().replace(/^```[a-z]*\n?/, '').replace(/```$/, '').trim();
    const finalOptimized = cleanedOptimized
      ? reattachVideoIndexSection(cleanedOptimized, split.preservedIndexSection, split.newArticleVideos)
      : currentStrategy;
    const validation = validateOptimizationQuality(currentStrategy, finalOptimized);

    return NextResponse.json({
      success: true,
      championId,
      currentStrategy,
      optimizedStrategy: finalOptimized,
      validation,
    });
  } catch (e: any) {
    console.error('[champions/optimize] エラー:', e);
    return apiErrorResponse(e, '最適化処理に失敗しました', 500, '[champions/optimize]', { allowSafeJapanese: true });
  }
}
