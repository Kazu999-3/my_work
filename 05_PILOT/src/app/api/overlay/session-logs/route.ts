import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabaseClient';
import {
  computeHudFiveMatchEffect,
  sanitizeHudSessionLog,
  type HudSessionLogEntry,
} from '@/lib/hudSessionLog';

export const dynamic = 'force-dynamic';

const SETTINGS_KEY = 'pilot_hud_session_logs_v1';
const MAX_SERVER_LOGS = 20;

async function readServerHudLogs(): Promise<HudSessionLogEntry[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from('ktm_settings')
    .select('value')
    .eq('key', SETTINGS_KEY)
    .maybeSingle();
  const rawList = Array.isArray(data?.value) ? data.value : [];
  return rawList
    .map(sanitizeHudSessionLog)
    .filter((x): x is HudSessionLogEntry => Boolean(x));
}

async function writeServerHudLogs(logs: HudSessionLogEntry[]): Promise<void> {
  if (!supabase) return;
  await supabase.from('ktm_settings').upsert(
    {
      key: SETTINGS_KEY,
      value: logs.slice(0, MAX_SERVER_LOGS),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key' },
  );
}

/**
 * GET /api/overlay/session-logs
 * HUD 1秒粒度イベントログの直近履歴と、直近5試合ビフォーアフター効果測定を返す。
 */
export async function GET() {
  try {
    if (!supabase) {
      return NextResponse.json({ ok: true, logs: [], effect: computeHudFiveMatchEffect([]) });
    }
    const logs = await readServerHudLogs();
    const effect = computeHudFiveMatchEffect(logs);
    return NextResponse.json({ ok: true, logs, effect });
  } catch (e) {
    console.error('[overlay/session-logs GET]', e);
    return NextResponse.json(
      { ok: false, error: 'HUDログの取得に失敗しました' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/overlay/session-logs
 * 試合終了時に HUD が収集した1秒粒度サマリーを型検証して保存する。
 */
export async function POST(req: NextRequest) {
  try {
    if (!supabase) {
      return NextResponse.json({ ok: false, error: 'Supabaseクライアント未初期化' }, { status: 500 });
    }
    const body = await req.json().catch(() => null);
    const entry = sanitizeHudSessionLog(body?.log ?? body);
    if (!entry) {
      return NextResponse.json(
        { ok: false, error: '有効なHUDセッションログ（5分以上）ではありません' },
        { status: 400 },
      );
    }

    const current = await readServerHudLogs();
    const next = [entry, ...current.filter((x) => x.id !== entry.id)].slice(0, MAX_SERVER_LOGS);
    await writeServerHudLogs(next);

    return NextResponse.json({
      ok: true,
      savedId: entry.id,
      totalCount: next.length,
      effect: computeHudFiveMatchEffect(next),
    });
  } catch (e) {
    console.error('[overlay/session-logs POST]', e);
    return NextResponse.json(
      { ok: false, error: 'HUDログの保存に失敗しました' },
      { status: 500 },
    );
  }
}
