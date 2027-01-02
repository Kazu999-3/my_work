/**
 * 試合後 If-Then 処方箋 ➔ 攻略ライブラリ（ゆにか記事）復習リンク ＆ 次戦ミッション引き継ぎヘルパー
 *
 * 試合後タブ（PostGameTempoSections）で「次戦の課題に設定」したルールを
 * 試合前ブリーフ（/pregame）およびコーチ画面で自動表示し、PDCA ループを閉じる。
 */

export type PrescriptionId = 'low_gold_recall' | 'counter_jungle' | 'late_cw_gap' | 'ally_collapse_vision';

export interface NextMatchRule {
  id: PrescriptionId | string;
  title: string;
  actionRule: string;
  triggerEvidence: string;
  savedAt: string;
  studyUrl?: string;
  studyLabel?: string;
}

export interface PrescriptionStudyLink {
  label: string;
  href: string;
}

const STORAGE_KEY = 'pilot_next_match_rule_v1';

/** 処方箋 ID ごとのゆにか記事（攻略ライブラリ）復習直通リンク */
export const PRESCRIPTION_STUDY_LINKS: Record<PrescriptionId, PrescriptionStudyLink> = {
  low_gold_recall: {
    label: 'ゆにか記事で復習（リコールタイミング）',
    href: `/library?channel=${encodeURIComponent('ゆにか/Yunika')}&q=${encodeURIComponent('リコール')}`,
  },
  counter_jungle: {
    label: 'ゆにか記事で復習（縦割り・相手JG侵入）',
    href: `/library?channel=${encodeURIComponent('ゆにか/Yunika')}&q=${encodeURIComponent('縦割り')}`,
  },
  late_cw_gap: {
    label: 'ゆにか記事で復習（理想のワード位置・視界）',
    href: `/library?channel=${encodeURIComponent('ゆにか/Yunika')}&q=${encodeURIComponent('ワード')}`,
  },
  ally_collapse_vision: {
    label: 'ゆにか記事で復習（負け展開でのJG立ち回り）',
    href: `/library?channel=${encodeURIComponent('ゆにか/Yunika')}&q=${encodeURIComponent('負けてる')}`,
  },
};

export function getPrescriptionStudyLink(id: string): PrescriptionStudyLink | null {
  return (PRESCRIPTION_STUDY_LINKS as Record<string, PrescriptionStudyLink>)[id] || null;
}

export function loadNextMatchRule(): NextMatchRule | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.actionRule !== 'string') return null;
    return parsed as NextMatchRule;
  } catch {
    return null;
  }
}

export function saveNextMatchRule(rule: Omit<NextMatchRule, 'savedAt'>): NextMatchRule {
  const full: NextMatchRule = {
    ...rule,
    savedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(full));
    } catch {}
    // クラウド(ktm_settings)へも非同期で同期（PC・スマホ・/overlay間共有）
    fetch('/api/pilot/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'pilot_next_match_rule', value: full }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }
  return full;
}

export function clearNextMatchRule(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {}
  fetch('/api/pilot/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: 'pilot_next_match_rule', value: null }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {});
}

/** クラウド保存された次戦ルールを取得し、ローカルより新しければ同期して返す */
export async function syncNextMatchRuleFromCloud(): Promise<NextMatchRule | null> {
  const local = loadNextMatchRule();
  if (typeof window === 'undefined') return local;
  try {
    const res = await fetch('/api/pilot/settings', {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return local;
    const data = await res.json();
    const remote = data?.nextMatchRule as NextMatchRule | null | undefined;
    if (!remote || typeof remote.actionRule !== 'string') return local;

    const localTs = local?.savedAt ? new Date(local.savedAt).getTime() : 0;
    const remoteTs = remote.savedAt ? new Date(remote.savedAt).getTime() : 0;
    if (remoteTs >= localTs) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(remote));
      } catch {}
      return remote;
    }
    return local;
  } catch {
    return local;
  }
}
