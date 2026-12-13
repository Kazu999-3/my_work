import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { callGeminiWithRetry } from '@/lib/geminiClient';
import {
  splitVideoIndexSection,
  reattachVideoIndexSection,
  validateOptimizationQuality,
} from '@/lib/bibleOptimizeGuard';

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
    return NextResponse.json({ error: e.message || '対象取得に失敗しました' }, { status: 500 });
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
    const split = splitVideoIndexSection(currentStrategy);

    // 冗長なメタデータヘッダーや連続改行を整理（動画インデックスは分離して機械温存）
    const cleanedForPrompt = split.bodyForOptimize
      .replace(/>\s*📺\s*\*\*元動画情報\*\*[\s\S]*?---\n+/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    const prompt = `あなたはLeague of Legendsのトッププロアナリスト兼エグゼクティブコーチです。
以下は【${championId}】の現在の統合戦術マスター教本（GLOBAL戦略）の本文です（動画インデックス一覧はシステム側で自動温存するため除外済みです）。
末尾に「## 【記事】...」として蓄積された新規動画記事の知見（プロの判断基準 Why & When、スキル回し・コンボ、パワースパイク、序盤・中盤・集団戦の立ち回り、苦手対面対策、NG行動）を、前半の体系的な戦術構造へ自然に統合・肉付けし、重複する表現を1本化して、実戦で即座に判断できる【最高峰のチャンピオン完全攻略バイブル（目安 8,000〜16,000文字程度）】へ再構築・最適化してください。

【現在の教本本文】
${cleanedForPrompt}

【再構築・最適化の指針（絶対遵守）】:
1. **本質情報の完全保持（情報の切り捨て厳禁・高密度化）**:
   - 動画知見に含まれる具体的な判断根拠（Why & When）、コンボ順（例: Q3温存、Eキャンセル）、時刻（MM:SS）、アイテム選択基準、実戦Tipsなどの重要な知見は**一切切り捨てず**、該当する各セクションに漏らさず組み込んでください。
2. **重複の整理と現行仕様の整合性**:
   - 似たような解説は統合・整理し、一目で判断できるように体系化してください。
   - 現行2026年シーズン仕様（ミニオン0:30・キャンプ0:55・リーシュ不要・スカトル2:55・タワープレート永続）と矛盾する旧仕様（「味方リーシュを受けて開始」「14:00タワープレート消滅」等）が残っている場合は修正・除去してください。
3. **章立ての統一（Markdown形式）**:
   - 以下の階層構造を尊重して視覚的に美しく整理してください（動画インデックスはシステム側で自動結合するため出力不要です）：
     - ## 1. チャンピオンの本質と勝利条件（コアコンセプト）
     - ## 2. スキル運用・コンボ・固有メカニクス（ミクロ極意）
     - ## 3. 序盤の立ち回りとテンポ管理（Lv1〜6・ファーム・ガンク）
     - ## 4. ビルドパス・パワースパイク・アイテム使い分け
     - ## 5. 中盤・オブジェクト・集団戦のポジショニング
     - ## 6. 🚨 絶対回避事項（NG行動リスト）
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
    return NextResponse.json({ error: e.message || '最適化処理に失敗しました' }, { status: 500 });
  }
}
