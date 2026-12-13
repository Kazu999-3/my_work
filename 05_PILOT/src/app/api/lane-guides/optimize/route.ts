import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { LaneKey, LANE_CONFIG } from '@/lib/laneDetector';
import { callGeminiWithRetry } from '@/lib/geminiClient';
import {
  splitVideoIndexSection,
  reattachVideoIndexSection,
  validateOptimizationQuality,
} from '@/lib/bibleOptimizeGuard';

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
        return len >= minChars || (isRecent && len >= 6000 && (r.body || '').includes('第8章'));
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

    const split = splitVideoIndexSection(currentBody);

    // 冗長なメタデータヘッダーや連続改行を整理（動画インデックスは分離して機械温存）
    const cleanedForPrompt = split.bodyForOptimize
      .replace(/>\s*📺\s*\*\*元動画情報\*\*[\s\S]*?---\n+/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    const prompt = `あなたはLeague of Legendsのトッププロアナリスト兼エグゼクティブコーチです。
以下は【${laneInfo.name}】レーンの現在の攻略ガイド本文です（末尾の動画インデックス一覧はシステム側で自動温存するため除外済みです）。
末尾などに蓄積された最新動画知見を、ガイド全体の体系的な各章（序盤・ウェーブ管理、中盤・オブジェクト判断、集団戦、時間帯別の立ち回り等）へ**自然に組み込み、重複を排除して、1本の洗練された完全版バイブルへと再構築・最適化**してください。

【現在のガイド本文】
${cleanedForPrompt}

【再構築・最適化の指針（絶対遵守）】:
1. **本質情報の完全保持（情報の切り捨て厳禁）**:
   - 動画知見に含まれる具体的な判断根拠（Why & When）、ウェーブコントロール、寄りの基準、時刻（MM:SS）、具体的数値・実戦Tipsなどの重要な知見は**一切切り捨てず**、該当する各章に漏らさず組み込んでください。
2. **重複の整理と現行仕様の整合性**:
   - 似たような解説や重複したTipsは統合・整理し、プレイヤーが通読して即座に実戦で判断できるように体系化してください。
   - 現行2026年シーズン仕様（ミニオン0:30・キャンプ0:55・リーシュ不要・スカトル2:55・タワープレート永続）と矛盾する旧仕様（「味方リーシュを受けて開始」「14:00タワープレート陥落」等）が残っている場合は修正・除去してください。
3. **章立ての統一（Markdown形式）**:
   - 既存の章立て（## 1. 〜、## 2. 〜）を尊重し、各章の中で「### 🌊 〜」「- **〜**: 〜」のように視覚的に読みやすく階層化してください。
   - 動画インデックスはシステム側で自動結合するため、出力に含めないでください。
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
    return NextResponse.json({ error: e.message || '最適化処理に失敗しました' }, { status: 500 });
  }
}
