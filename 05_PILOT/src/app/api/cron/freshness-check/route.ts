import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import { checkKnowledgeFreshness } from '@/lib/knowledgeFreshness';
import { createPilotAdminNotification } from '@/lib/adminNotify';
import { apiErrorResponse } from '@/lib/apiError';

// ============================================================
// ナレッジ関連テーブルの鮮度監視・自動アラート（04_PORTAL から 05_PILOT へ移設完了）
// 認証は src/proxy.ts の BEARER_ALLOWED_PATHS（PILOT_SECRET_TOKEN / CRON_SECRET / SERVICE_ROLE_KEY）で保護。
// ============================================================

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET() {
  if (!supabase) {
    return NextResponse.json({ error: 'データベースに接続できません。' }, { status: 500 });
  }

  try {
    const sources = await checkKnowledgeFreshness(supabase);
    const stale = sources.filter((s) => s.isStale);

    if (stale.length > 0) {
      await createPilotAdminNotification({
        type: 'dict_review',
        title: `🚨 データ鮮度アラート: ${stale.length}件が停滞中`,
        body: stale
          .map((s) => {
            const ageLabel =
              s.ageHours === null
                ? 'データなし'
                : s.ageHours < 24
                  ? `${Math.round(s.ageHours)}時間前`
                  : `${Math.round(s.ageHours / 24)}日前`;
            return `・${s.label}: 最終更新 ${ageLabel}（想定 ${s.expectedIntervalHours}時間以内）`;
          })
          .join('\n'),
        url: '/admin/dict-health',
        data: { staleCount: stale.length },
      });
    }

    const PENDING_ALERT_THRESHOLD = 15;
    const { count: pendingFactCheckCount } = await supabase
      .from('dict_fact_check_queue')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending');

    if ((pendingFactCheckCount || 0) >= PENDING_ALERT_THRESHOLD) {
      await createPilotAdminNotification({
        type: 'dict_review',
        title: `📋 辞典ファクトチェックキューが${pendingFactCheckCount}件滞留中`,
        body: `dict_fact_check_queue の未対応件数がしきい値（${PENDING_ALERT_THRESHOLD}件）を超えました。辞典の点検画面で確認してください。`,
        url: '/admin/dict-health',
        data: { pendingFactCheckCount },
      });
    }

    return NextResponse.json({
      success: true,
      checked: sources.length,
      stale: stale.length,
      pendingFactCheckCount: pendingFactCheckCount || 0,
    });
  } catch (err: unknown) {
    return apiErrorResponse(err, 'データ鮮度チェック中にエラーが発生しました。', 500, '[cron/freshness-check]');
  }
}
