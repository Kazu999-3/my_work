import { supabaseAdmin as supabase } from './supabaseAdmin';
import { syncMentorshipDashboard } from './discordMentorship';
import { sendToMemberChannel } from './onboardingChannels';

export const PUPIL_LISTING_EXPIRY_DAYS = 30;
export const PUPIL_LISTING_REMINDER_DAYS = 23; // 30日 - 7日前
export const PUPIL_LISTING_MIGRATION_GRACE_DAYS = 14;
export const PUPIL_LISTING_MIGRATION_START = new Date('2026-12-23T00:00:00+09:00');
const DAY_MS = 24 * 60 * 60 * 1000;

let lastExpiryCheckTime = 0;
const THROTTLE_MS = 60 * 1000; // 1分間に1回以上の重複チェックを抑止

export interface PupilExpiryTarget {
  id?: string;
  role_type: string;
  status: string;
  created_at?: string | null;
  updated_at?: string | null;
  last_confirmed_at?: string | null;
  migration_grace_until?: string | null;
}

export interface PupilExpiryStatus {
  isTarget: boolean;
  isExpired: boolean;
  needsReminder: boolean;
  elapsedDays: number;
  remainingDays: number;
  confirmedAt: string | null;
  expiresAt: string | null;
}

/**
 * 弟子カードの掲載期限ステータスを判定する純粋関数。
 * 期限の起点は last_confirmed_at（未導入時は各経路で明示更新される updated_at）を使用する。
 * 師匠側（MENTOR）および OPEN 以外は対象外。
 */
export function getPupilListingExpiryStatus(
  profile: PupilExpiryTarget,
  now: Date = new Date()
): PupilExpiryStatus {
  if (profile.role_type !== 'PUPIL' || profile.status !== 'OPEN') {
    return {
      isTarget: false,
      isExpired: false,
      needsReminder: false,
      elapsedDays: 0,
      remainingDays: PUPIL_LISTING_EXPIRY_DAYS,
      confirmedAt: null,
      expiresAt: null,
    };
  }

  const baseIso = profile.last_confirmed_at || profile.updated_at || profile.created_at;
  const confirmedDate = baseIso ? new Date(baseIso) : now;
  const elapsedMs = Math.max(0, now.getTime() - confirmedDate.getTime());
  const elapsedDays = Math.floor(elapsedMs / DAY_MS);

  const expiresDate = new Date(confirmedDate.getTime() + PUPIL_LISTING_EXPIRY_DAYS * DAY_MS);
  const remainingDays = Math.max(0, Math.ceil((expiresDate.getTime() - now.getTime()) / DAY_MS));

  let isExpired = elapsedMs > PUPIL_LISTING_EXPIRY_DAYS * DAY_MS;

  // 移行措置: 実装日より前に確認された既存カードは実装日から14日猶予
  if (isExpired && confirmedDate.getTime() < PUPIL_LISTING_MIGRATION_START.getTime()
      && now.getTime() <= PUPIL_LISTING_MIGRATION_START.getTime() + PUPIL_LISTING_MIGRATION_GRACE_DAYS * DAY_MS) {
    isExpired = false;
  }
  if (isExpired && profile.migration_grace_until) {
    const graceEnd = new Date(profile.migration_grace_until);
    if (now.getTime() <= graceEnd.getTime()) {
      isExpired = false;
    }
  }

  const needsReminder = !isExpired && elapsedMs >= PUPIL_LISTING_REMINDER_DAYS * DAY_MS;

  return {
    isTarget: true,
    isExpired,
    needsReminder,
    elapsedDays,
    remainingDays,
    confirmedAt: confirmedDate.toISOString(),
    expiresAt: expiresDate.toISOString(),
  };
}

/**
 * カードに表示する鮮度ラベルを返す。対象外（師匠・OPEN以外）は null。
 */
export function formatPupilFreshnessLabel(
  profile: PupilExpiryTarget,
  now: Date = new Date()
): string | null {
  const status = getPupilListingExpiryStatus(profile, now);
  if (!status.isTarget) return null;

  const graceEnd = PUPIL_LISTING_MIGRATION_START.getTime() + PUPIL_LISTING_MIGRATION_GRACE_DAYS * DAY_MS;
  if (status.remainingDays === 0 && status.confirmedAt && new Date(status.confirmedAt).getTime() < PUPIL_LISTING_MIGRATION_START.getTime() && now.getTime() <= graceEnd) {
    return `あと${Math.ceil((graceEnd - now.getTime()) / DAY_MS)}日で掲載終了`;
  }
  if (status.remainingDays <= 7) {
    return `あと${status.remainingDays}日で掲載終了`;
  }
  if (status.elapsedDays === 0) {
    return '今日確認';
  }
  return `${status.elapsedDays}日前に確認`;
}

/**
 * 「まだ探してます」延長時の更新ペイロードを生成する。
 */
export function buildConfirmExtensionPayload(now: Date = new Date()) {
  return {
    status: 'OPEN' as const,
    updated_at: now.toISOString(),
  };
}

/**
 * PAUSED からの再掲載時の更新ペイロードを生成する（OPEN復帰＋期限リセット）。
 */
export function buildRepublishPayload(now: Date = new Date()) {
  return {
    status: 'OPEN' as const,
    updated_at: now.toISOString(),
  };
}

/**
 * ペア解散・卒業で OPEN に復帰する際の更新ペイロードを生成する（復帰直後の即期限切れ防止）。
 */
export function buildReopenFromMatchPayload(now: Date = new Date()) {
  return {
    status: 'OPEN' as const,
    updated_at: now.toISOString(),
  };
}

/**
 * 期限切れ（最終確認から30日超）の弟子カードを PAUSED（休止中）へ移行する。
 */
export async function processExpiredPupilListings(force = false): Promise<{
  checked: boolean;
  pausedCount: number;
  pausedIds: string[];
}> {
  const nowMs = Date.now();
  if (!force && nowMs - lastExpiryCheckTime < THROTTLE_MS) {
    return { checked: false, pausedCount: 0, pausedIds: [] };
  }
  lastExpiryCheckTime = nowMs;

  try {
    const { data: openPupils, error } = await supabase
      .from('mentorship_profiles')
      .select('id, discord_id, player_name, tags, role_type, status, created_at, updated_at')
      .eq('role_type', 'PUPIL')
      .eq('status', 'OPEN');

    if (error || !openPupils || openPupils.length === 0) {
      return { checked: true, pausedCount: 0, pausedIds: [] };
    }

    const nowDate = new Date(nowMs);
    // 期限7日前（移行猶予中は猶予終了7日前）に個別案内チャンネルへ確認通知
    for (const p of openPupils as any[]) {
      const st = getPupilListingExpiryStatus(p, nowDate);
      const graceEnd = PUPIL_LISTING_MIGRATION_START.getTime() + PUPIL_LISTING_MIGRATION_GRACE_DAYS * DAY_MS;
      const inGrace = st.confirmedAt && new Date(st.confirmedAt).getTime() < PUPIL_LISTING_MIGRATION_START.getTime() && nowMs <= graceEnd;
      const remind = !st.isExpired && (st.needsReminder || (inGrace && graceEnd - nowMs <= 7 * DAY_MS));
      const tag = `expiry_reminded:${(st.confirmedAt || '').slice(0, 10)}`;
      if (!remind || (p.tags || []).includes(tag)) continue;
      const sent = await sendToMemberChannel(p.discord_id, {
        content: '師弟掲示板の弟子カードの掲載期限が近づいています。まだ師匠を探している場合は、ポータルの師弟掲示板でカードを更新してください。期限を過ぎると休止中になります（削除はされません）。',
      });
      if (sent) {
        await supabase.from('mentorship_profiles')
          .update({ tags: [...(p.tags || []).filter((t: string) => !t.startsWith('expiry_reminded:')), tag] })
          .eq('id', p.id);
      }
    }
    const expiredIds = openPupils
      .filter((p: PupilExpiryTarget) => getPupilListingExpiryStatus(p, nowDate).isExpired)
      .map((p: PupilExpiryTarget) => p.id);

    if (expiredIds.length === 0) {
      return { checked: true, pausedCount: 0, pausedIds: [] };
    }

    const { error: updateErr } = await supabase
      .from('mentorship_profiles')
      .update({ status: 'PAUSED' })
      .in('id', expiredIds)
      .eq('status', 'OPEN');

    if (updateErr) {
      console.warn('[mentorshipListingExpiry] PAUSED update error:', updateErr);
      return { checked: true, pausedCount: 0, pausedIds: [] };
    }

    syncMentorshipDashboard().catch((err) => {
      console.warn('[mentorshipListingExpiry] Dashboard sync warning:', err);
    });

    return {
      checked: true,
      pausedCount: expiredIds.length,
      pausedIds: expiredIds,
    };
  } catch (err) {
    console.error('[mentorshipListingExpiry] processExpiredPupilListings error:', err);
    return { checked: false, pausedCount: 0, pausedIds: [] };
  }
}
