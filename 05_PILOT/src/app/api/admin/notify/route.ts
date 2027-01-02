import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';

export const dynamic = 'force-dynamic';

const MAX_BODY_CHARS = 3900;

function pickEmbedColor(worst?: string, customColor?: number): number {
  if (typeof customColor === 'number' && Number.isFinite(customColor)) return customColor;
  if (worst === 'FAIL') return 0xe74c3c;
  if (worst === 'WARN') return 0xe67e22;
  return 0x2ecc71;
}

function formatAppTitle(app?: string, title?: string): string {
  if (title && title.trim()) return title.trim().slice(0, 256);
  const map: Record<string, string> = {
    auto_approve: '🤖 Pilot 自動承認サマリー',
    weekly_optimize: '✨ Pilot 週次教本スリム化',
    youtube_scout: '🔭 Pilot 未開拓スカウト',
    soloq_coach: '🎓 Pilot ソロQコーチ',
    health_report: '🩺 Sovereign OS 健康診断',
  };
  return (app && map[app]) || '📣 KTM Pilot 通知';
}

/**
 * 05_PILOT 直結の Discord 通知エンドポイント（#エラーログ 1チャンネル集約）。
 * DISCORD_PILOT_WEBHOOK_URL が未設定の移行期間中は PORTAL_BOT_SECRET があれば旧 04 経由へフォールバックする。
 */
export async function POST(req: NextRequest) {
  try {
    const payload = await req.json().catch(() => ({}));
    const bodyText = String(payload?.body || payload?.message || '').trim();
    if (!bodyText) {
      return NextResponse.json({ ok: false, error: 'body が空です' }, { status: 400 });
    }

    const webhookUrl = (process.env.DISCORD_PILOT_WEBHOOK_URL || '').trim();
    if (webhookUrl) {
      const embed = {
        title: formatAppTitle(payload?.app, payload?.title),
        description: bodyText.slice(0, MAX_BODY_CHARS),
        color: pickEmbedColor(payload?.worst, payload?.color),
      };

      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'KTM-Pilot-Notifier/1.0',
        },
        body: JSON.stringify({
          allowed_mentions: { parse: [] },
          embeds: [embed],
        }),
        signal: AbortSignal.timeout(15_000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return NextResponse.json(
          { ok: false, error: `Discord Webhook HTTP ${res.status}: ${errText.slice(0, 200)}` },
          { status: 502 },
        );
      }
      return NextResponse.json({ ok: true, via: 'pilot_webhook' });
    }

    // 移行期間フォールバック（DISCORD_PILOT_WEBHOOK_URL 未設定時のみ）
    const portalSecret = (process.env.PORTAL_BOT_SECRET || '').trim();
    if (portalSecret) {
      const res = await fetch('https://my-work-8jbd.vercel.app/api/logs/error', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-bot-secret': portalSecret,
        },
        body: JSON.stringify({
          kind: 'health_report',
          app: payload?.app || '05',
          worst: payload?.worst || 'OK',
          counts: payload?.counts || { ok: 1, warn: 0, fail: 0 },
          body: bodyText.slice(0, MAX_BODY_CHARS),
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) {
        return NextResponse.json({ ok: true, via: 'portal_fallback' });
      }
    }

    return NextResponse.json({
      ok: false,
      skipped: true,
      reason: 'DISCORD_PILOT_WEBHOOK_URL が未設定のため送信をスキップしました',
    });
  } catch (e: any) {
    return apiErrorResponse(e, '通知送信に失敗しました', 500, '[admin/notify]', { includeSuccessFalse: false, extra: { ok: false }, allowSafeJapanese: true });
  }
}
