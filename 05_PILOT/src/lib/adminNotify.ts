import { supabase } from '@/lib/supabaseClient';

export interface PilotAdminNotificationInput {
  type: string;
  title: string;
  body?: string | null;
  url?: string | null;
  data?: Record<string, any> | null;
  /** 'error' のときのみ Discord (#エラーログ / DISCORD_PILOT_WEBHOOK_URL) へも転送する */
  level?: 'error';
}

const MAX_WEBHOOK_DESC = 3900;

/**
 * 05_PILOT 完結の管理者通知ヘルパー（2026-12-24 04_PORTAL から移設）。
 * - admin_notifications テーブルへ通知履歴（ベルアイコン用）を保存する。
 * - level === 'error' の場合、DISCORD_PILOT_WEBHOOK_URL へ直接エラー通知を転送する。
 */
export async function createPilotAdminNotification(input: PilotAdminNotificationInput) {
  let row: any = null;
  if (supabase) {
    const { data, error } = await supabase
      .from('admin_notifications')
      .insert({
        type: input.type,
        title: input.title,
        body: input.body || null,
        url: input.url || null,
        data: input.data || null,
        read: false,
      })
      .select()
      .maybeSingle();

    if (error) {
      console.error('[pilot/adminNotify] admin_notifications への保存に失敗:', error);
    } else {
      row = data;
    }
  }

  let webhookDelivered = false;
  if (input.level === 'error') {
    const webhookUrl = (process.env.DISCORD_PILOT_WEBHOOK_URL || '').trim();
    if (webhookUrl) {
      try {
        const descParts = [input.body || '', input.url ? `画面: ${input.url}` : ''].filter(Boolean);
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'KTM-Pilot-Notifier/1.0',
          },
          body: JSON.stringify({
            allowed_mentions: { parse: [] },
            embeds: [
              {
                title: String(input.title).slice(0, 256),
                description: (descParts.join('\n\n') || input.type).slice(0, MAX_WEBHOOK_DESC),
                color: 0xe74c3c,
              },
            ],
          }),
          signal: AbortSignal.timeout(15_000),
        });
        webhookDelivered = res.ok;
        if (!res.ok) {
          console.warn(`[pilot/adminNotify] Discord Webhook HTTP ${res.status}`);
        }
      } catch (e) {
        console.warn('[pilot/adminNotify] Discord Webhook 送信失敗（履歴には記録済み）:', e);
      }
    }
  }

  return { ...(row || {}), _webhookDelivered: webhookDelivered };
}
