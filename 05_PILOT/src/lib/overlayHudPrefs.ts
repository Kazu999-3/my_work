import type { MinimalHudState } from './overlayNativeBridge';
import type { HudSoundMode } from './hudSoundNotifier';

export type OverlayDefaultMode = 'auto' | 'focus' | 'full';

export interface OverlayHudPrefs {
  /** 起動時の表示モード（auto: WebView2透過起動時はスッキリ表示、ブラウザ時はぜんぶ表示） */
  defaultMode: OverlayDefaultMode;
  /** 行動トリガー通知音モード（off: 消音 / se: 控えめチャイムのみ / voice: SE＋短文音声） */
  soundMode: HudSoundMode;
  /** 行動トリガー1行バナー（リコール通知・オブジェクトギブ推奨ブレーキ）の表示 */
  showActionAdvisor: boolean;

  // --- スッキリ表示（Focus）上端テレメトリ ---
  showFocusChampKda: boolean;
  showFocusGold: boolean;
  showFocusGoldDiff: boolean;

  // --- スッキリ表示（Focus）マイクロバー ---
  showBarCs: boolean;
  showBarGold: boolean;
  showBarKp: boolean;
  showBarVision: boolean;
  showBarDeaths: boolean;

  // --- スッキリ表示（Focus）条件発火短バッジ ---
  showBadgeBuy: boolean;
  showBadgePink: boolean;
  showBadgeTrinket: boolean;
  showBadgeVisionStale: boolean;
  showBadgeDragon: boolean;
  showBadgeBaron: boolean;
  showBadgeBuffTimers: boolean;

  // --- スッキリ表示（Focus）自動展開カード3種 ---
  showDrawerOpening: boolean;
  showDrawerShop: boolean;
  showDrawerObjective: boolean;

  // --- ぜんぶ表示（Full）主要パネル ---
  showFullNextRule: boolean;
  showFullTacticalInsight: boolean;
  showFullCoachMetrics: boolean;
  showFullLanePrio: boolean;
  showFullHabitRadar: boolean;
  showFullObjTimers: boolean;
  showFullEnemyJgTracker: boolean;
}

export type OverlayHudToggleKey = Exclude<keyof OverlayHudPrefs, 'defaultMode' | 'soundMode'>;

export interface OverlayHudPrefItemMeta {
  key: OverlayHudToggleKey;
  label: string;
  description: string;
}

export interface OverlayHudPrefGroupMeta {
  id: 'focus_top' | 'focus_bars' | 'focus_badges' | 'focus_drawers' | 'full_panels';
  title: string;
  subtitle: string;
  items: OverlayHudPrefItemMeta[];
}

export const OVERLAY_HUD_PREFS_STORAGE_KEY = 'pilot_overlay_hud_prefs_v1';

export const DEFAULT_OVERLAY_HUD_PREFS: OverlayHudPrefs = {
  defaultMode: 'auto',
  soundMode: 'se',
  showActionAdvisor: true,

  showFocusChampKda: true,
  showFocusGold: true,
  showFocusGoldDiff: true,

  showBarCs: true,
  showBarGold: true,
  showBarKp: true,
  showBarVision: true,
  showBarDeaths: true,

  showBadgeBuy: true,
  showBadgePink: true,
  showBadgeTrinket: true,
  showBadgeVisionStale: true,
  showBadgeDragon: true,
  showBadgeBaron: true,
  showBadgeBuffTimers: true,

  showDrawerOpening: true,
  showDrawerShop: true,
  showDrawerObjective: true,

  showFullNextRule: true,
  showFullTacticalInsight: true,
  showFullCoachMetrics: true,
  showFullLanePrio: true,
  showFullHabitRadar: true,
  showFullObjTimers: true,
  showFullEnemyJgTracker: true,
};

/** 戦闘中の視界ノイズを最小化するプリセット */
export const MINIMAL_COMBAT_OVERLAY_HUD_PREFS: OverlayHudPrefs = {
  ...DEFAULT_OVERLAY_HUD_PREFS,
  defaultMode: 'focus',
  showFocusChampKda: false,
  showFocusGold: true,
  showFocusGoldDiff: true,
  showBarCs: true,
  showBarGold: true,
  showBarKp: true,
  showBarVision: true,
  showBarDeaths: false,
  showBadgeBuy: true,
  showBadgePink: true,
  showBadgeTrinket: false,
  showBadgeVisionStale: false,
  showBadgeDragon: true,
  showBadgeBaron: true,
  showBadgeBuffTimers: true,
  showDrawerOpening: false,
  showDrawerShop: false,
  showDrawerObjective: true,
};

export const OVERLAY_HUD_PREF_GROUPS: OverlayHudPrefGroupMeta[] = [
  {
    id: 'focus_top',
    title: 'スッキリ表示：上端テレメトリ',
    subtitle: '試合時計は常に表示されます。必要な補助情報だけを残せます。',
    items: [
      {
        key: 'showFocusChampKda',
        label: 'チャンピオン名・Lv・KDA',
        description: '試合時計の横に自チャンピオン名、現在レベル、K/D/Aを表示します。',
      },
      {
        key: 'showFocusGold',
        label: '所持ゴールド',
        description: '手元の所持ゴールド量を等幅数字で常時表示します。',
      },
      {
        key: 'showFocusGoldDiff',
        label: 'チームゴールド差（スコアボード）',
        description: 'アイテム総額ベースの味方vs敵の総ゴールド差を常時表示します。',
      },
    ],
  },
  {
    id: 'focus_bars',
    title: 'スッキリ表示：マイクロバー（F1式）',
    subtitle: 'CS・ゴールド/分・キル関与率・視界/分・デスの現在ペースを色付き極細バーで表示します。',
    items: [
      {
        key: 'showBarCs',
        label: 'CS/分バー',
        description: '1分あたりのCSペースを緑・黄・赤の進捗バーで表示します。',
      },
      {
        key: 'showBarGold',
        label: 'ゴールド/分（GPM）バー',
        description: 'アイテム総額＋所持ゴールドから実効ゴールド/分を表示します。',
      },
      {
        key: 'showBarKp',
        label: 'キル関与率（KP%）バー',
        description: '味方総キルに対する自分のキル＋アシスト関与率（%）を表示します。',
      },
      {
        key: 'showBarVision',
        label: '視界/分バー',
        description: '1分あたりの視界スコアペースを目標基準と比較表示します。',
      },
      {
        key: 'showBarDeaths',
        label: 'デス許容バー',
        description: '現在のデス数が目標上限に収まっているかを安全度バーで示します。',
      },
    ],
  },
  {
    id: 'focus_badges',
    title: 'スッキリ表示：条件発火短バッジ',
    subtitle: '通常戦闘中は隠れ、条件を満たした瞬間だけ光る極短アラートです。',
    items: [
      {
        key: 'showBadgeBuy',
        label: 'BUY（買い物目安）',
        description: 'デス中または所持1,300G以上でリコール買い物目安を表示します。',
      },
      {
        key: 'showBadgePink',
        label: 'PINK 0/1（ピンク買い忘れ）',
        description: '3分以降にコントロールワード未所持かつ75G以上ある時に警告します。',
      },
      {
        key: 'showBadgeTrinket',
        label: '黄→赤/青（トリンケット切替）',
        description: 'JGは4分以降、レーナーはLv9以降に黄色ワードのままなら切替を促します。',
      },
      {
        key: 'showBadgeVisionStale',
        label: '視界停滞アラート',
        description: '3分以上視界スコアが増えていない時にワード置き忘れを通知します。',
      },
      {
        key: 'showBadgeDragon',
        label: '🐉 ドラゴン60秒前',
        description: 'ドラゴン出現まで残り60秒を切った時だけカウントダウンを表示します。',
      },
      {
        key: 'showBadgeBaron',
        label: '👾 バロン60秒前',
        description: 'バロン出現まで残り60秒を切った時だけカウントダウンを表示します。',
      },
      {
        key: 'showBadgeBuffTimers',
        label: '🟣 バロン／🔥 エルダーバフ残り時間',
        description: 'バロンバフ(3:00)・エルダーバフ(2:30)発動中のみ残り時間をカウントダウン表示します。',
      },
    ],
  },
  {
    id: 'focus_drawers',
    title: 'スッキリ表示：自動展開カード',
    subtitle: '特定タイミングだけ上端バーの下に1枚開き、戦闘中は自動格納されます。',
    items: [
      {
        key: 'showDrawerOpening',
        label: '開幕90秒ブリーフ',
        description: '試合開始〜90秒の間だけミッション・スカウター・悪癖Top3・対面メモを表示します。',
      },
      {
        key: 'showDrawerShop',
        label: 'リコール買い物カード',
        description: 'デス中や1,300G以上の時にピンク購入・トリンケット切替の要点を表示します。',
      },
      {
        key: 'showActionAdvisor',
        label: 'リコール通知 ＆ オブジェクトギブ推奨',
        description: 'ドラ/バロン60〜75秒前のリコール合図と、不利条件時のギブ推奨ブレーキを1行で表示します。',
      },
      {
        key: 'showDrawerObjective',
        label: 'オブジェクト60秒前カード',
        description: 'ドラゴン/バロン湧き60秒前にカウントダウンと各レーン優劣を展開します。',
      },
    ],
  },
  {
    id: 'full_panels',
    title: 'ぜんぶ表示（Fullモード）：主要パネル',
    subtitle: 'F10で「ぜんぶ表示」にした時に表示する詳細パネルを個別に選べます。',
    items: [
      {
        key: 'showFullNextRule',
        label: '次戦ルール帯',
        description: '試合前・前回振り返りから引き継いだ次戦ルールを上部に常時表示します。',
      },
      {
        key: 'showFullTacticalInsight',
        label: '戦況ヒント帯',
        description: '時間帯・所持ゴールド・対面に応じたリアルタイム戦術ヒントを表示します。',
      },
      {
        key: 'showFullCoachMetrics',
        label: '目標比・悪癖Top3・買い物/視界・開幕スカウター',
        description: '上部バー下に並ぶ目標ランク比、悪癖Top3、対面メモ、買い物/視界帯を表示します。',
      },
      {
        key: 'showFullLanePrio',
        label: 'レーン主導権パネル（左）',
        description: '全レーンのCS差・主導権・パワースパイクとJG方針を左側に表示します。',
      },
      {
        key: 'showFullHabitRadar',
        label: '対面の傾向・定石タイマー（右）',
        description: '対面の初手ワード・1stリコール実測（または定石タイマー）を表示します。',
      },
      {
        key: 'showFullObjTimers',
        label: 'オブジェクト・手動F/ワード・ミッション進捗（右）',
        description: 'ドラゴン/バロン残時間、自分フラッシュ/ワード手動タイマー、ミッション達成率を表示します。',
      },
      {
        key: 'showFullEnemyJgTracker',
        label: '敵5人フラッシュタイマー（右）',
        description: '敵5人分のフラッシュ手動カウントダウン(300秒)カードを表示します（F9でクリック操作）。',
      },
    ],
  },
];

const TOGGLE_KEYS: OverlayHudToggleKey[] = OVERLAY_HUD_PREF_GROUPS.flatMap((g) =>
  g.items.map((item) => item.key),
);

export function normalizeOverlayHudPrefs(raw: unknown): OverlayHudPrefs {
  const base: OverlayHudPrefs = { ...DEFAULT_OVERLAY_HUD_PREFS };
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  if (obj.defaultMode === 'auto' || obj.defaultMode === 'focus' || obj.defaultMode === 'full') {
    base.defaultMode = obj.defaultMode;
  }
  if (obj.soundMode === 'off' || obj.soundMode === 'se' || obj.soundMode === 'voice') {
    base.soundMode = obj.soundMode;
  }

  for (const key of TOGGLE_KEYS) {
    if (typeof obj[key] === 'boolean') {
      base[key] = obj[key] as boolean;
    }
  }
  return base;
}

export function loadOverlayHudPrefs(): OverlayHudPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_OVERLAY_HUD_PREFS };
  try {
    const raw = window.localStorage.getItem(OVERLAY_HUD_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_OVERLAY_HUD_PREFS };
    return normalizeOverlayHudPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_OVERLAY_HUD_PREFS };
  }
}

export function saveOverlayHudPrefs(prefs: OverlayHudPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OVERLAY_HUD_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ストレージ制限時は無視
  }
}

export function resetOverlayHudPrefs(): OverlayHudPrefs {
  const next = { ...DEFAULT_OVERLAY_HUD_PREFS };
  saveOverlayHudPrefs(next);
  return next;
}

/** 起動時の初期モード（focusMode: true=スッキリ表示 / false=ぜんぶ表示）を解決する純粋関数 */
export function resolveInitialFocusMode(
  prefs: Pick<OverlayHudPrefs, 'defaultMode'>,
  isNativeMode: boolean,
): boolean {
  if (prefs.defaultMode === 'focus') return true;
  if (prefs.defaultMode === 'full') return false;
  return isNativeMode;
}

/** スッキリ表示（MinimalFocusHud）の算出結果へユーザーON/OFF設定を適用する純粋関数 */
export function filterMinimalHudByPrefs(
  state: MinimalHudState,
  prefs: OverlayHudPrefs,
): MinimalHudState {
  const microBars = state.microBars.filter((bar) => {
    if (bar.id === 'cs') return prefs.showBarCs;
    if (bar.id === 'gold') return prefs.showBarGold;
    if (bar.id === 'kp') return prefs.showBarKp;
    if (bar.id === 'vision') return prefs.showBarVision;
    if (bar.id === 'deaths') return prefs.showBarDeaths;
    return true;
  });

  const badges = state.badges.filter((badge) => {
    if (badge.id === 'buy') return prefs.showBadgeBuy;
    if (badge.id === 'pink') return prefs.showBadgePink;
    if (badge.id === 'trinket') return prefs.showBadgeTrinket;
    if (badge.id === 'vision') return prefs.showBadgeVisionStale;
    if (badge.id === 'dragon') return prefs.showBadgeDragon;
    if (badge.id === 'baron') return prefs.showBadgeBaron;
    if (badge.id === 'baron_buff' || badge.id === 'elder_buff') return prefs.showBadgeBuffTimers;
    return true;
  });

  let activeDrawer = state.activeDrawer;
  if (activeDrawer === 'opening' && !prefs.showDrawerOpening) activeDrawer = 'none';
  if (activeDrawer === 'shop' && !prefs.showDrawerShop) activeDrawer = 'none';
  if (activeDrawer === 'objective' && !prefs.showDrawerObjective) activeDrawer = 'none';

  return {
    ...state,
    microBars,
    badges,
    activeDrawer,
  };
}

export function countEnabledHudToggles(prefs: OverlayHudPrefs): { enabled: number; total: number } {
  const enabled = TOGGLE_KEYS.reduce((acc, k) => acc + (prefs[k] ? 1 : 0), 0);
  return { enabled, total: TOGGLE_KEYS.length };
}
