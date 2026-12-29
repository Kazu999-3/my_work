/**
 * Sovereign HUD v3.0 - WebView2 ネイティブ連携 ＆ Zar.gg/Blitz 式インゲーム判定ヘルパー
 *
 * WebView2 透過シェル (run_webview_hud.py) から注入される Live Client Data と
 * /api/overlay/live-client-data の両方を共通形式で扱い、
 * 1) デス/リコール時のスマート買い物＆ピンクワード買い忘れ判定 (Zar.gg式)
 * 2) ワード置き忘れ＆トリンケット切替アラート (Blitz式)
 * を純粋関数で算出する。
 */

export const CONTROL_WARD_ID = 2055;
export const YELLOW_TRINKET_ID = 3340;
export const VISION_STALE_THRESHOLD_SEC = 180;

export interface OverlayShopAndVisionAlert {
  showShopGuide: boolean;
  controlWardMissing: boolean;
  trinketSwapHint: string | null;
  visionStaleAlert: string | null;
}

export function evaluateOverlayShopAndVision(params: {
  gameTimeSec: number;
  level: number;
  currentGold: number;
  isDead: boolean;
  isJungle: boolean;
  items: number[];
  lastVisionChangeSec: number;
}): OverlayShopAndVisionAlert {
  const {
    gameTimeSec,
    level,
    currentGold,
    isDead,
    isJungle,
    items,
    lastVisionChangeSec,
  } = params;

  const itemSet = new Set(items || []);
  const hasControlWard = itemSet.has(CONTROL_WARD_ID);
  const hasYellowTrinket = itemSet.has(YELLOW_TRINKET_ID);

  const controlWardMissing = gameTimeSec >= 180 && !hasControlWard && currentGold >= 75;

  let trinketSwapHint: string | null = null;
  if (hasYellowTrinket) {
    if (isJungle && gameTimeSec >= 240) {
      trinketSwapHint = '赤レンズ（オラクル）への切替を検討';
    } else if (!isJungle && level >= 9) {
      trinketSwapHint = '青／赤トリンケットへの切替を検討';
    }
  }

  const staleSec = Math.max(0, gameTimeSec - lastVisionChangeSec);
  const visionStaleAlert =
    gameTimeSec >= 210 && staleSec >= VISION_STALE_THRESHOLD_SEC
      ? `${Math.floor(staleSec / 60)}分間視界スコア増加なし — トリンケット置き忘れ注意`
      : null;

  // Zar.gg式: 戦闘中は隠して視界を邪魔せず、デス中・開幕60秒・高額所持(1300G+)のリコール検討時のみ展開
  const showShopGuide =
    (isDead || gameTimeSec <= 60 || currentGold >= 1300) &&
    (controlWardMissing || Boolean(trinketSwapHint) || currentGold >= 1300);

  return {
    showShopGuide,
    controlWardMissing,
    trinketSwapHint,
    visionStaleAlert,
  };
}

/**
 * URLクエリに ?native=1 が含まれるか判定する（WebView2 透過シェル起動モード）
 */
export function isNativeOverlayQuery(search: string): boolean {
  try {
    const sp = new URLSearchParams(search);
    return sp.get('native') === '1';
  } catch {
    return false;
  }
}

export type MinimalHudTone = 'emerald' | 'amber' | 'rose' | 'cyan' | 'purple';

export interface MinimalMicroBar {
  id: 'cs' | 'gold' | 'kp' | 'vision' | 'deaths';
  label: string;
  valueText: string;
  percent: number;
  tone: MinimalHudTone;
}

export interface MinimalWeakAuraBadge {
  id: 'buy' | 'pink' | 'trinket' | 'vision' | 'dragon' | 'baron' | 'baron_buff' | 'elder_buff';
  label: string;
  tone: MinimalHudTone;
}

export type MinimalContextDrawer = 'none' | 'opening' | 'shop' | 'objective';

export interface MinimalHudState {
  microBars: MinimalMicroBar[];
  badges: MinimalWeakAuraBadge[];
  activeDrawer: MinimalContextDrawer;
  shopAndVision: OverlayShopAndVisionAlert;
}

function clampPercent(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

function formatShortCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

/**
 * Sovereign HUD v3.0 引き算UI（F1周辺視野 / WeakAuras条件発火 / LCKコンテクスト展開）の純粋判定関数。
 *
 * - 普段（通常レーン戦・集団戦）は activeDrawer='none' にし、極細テレメトリ＋マイクロバー3本＋発火バッジのみに絞る。
 * - 開幕90秒・デス/リコール検討（1300G+）・オブジェクト湧き60秒前のみ対応カードを1枚だけ展開する。
 */
export function evaluateMinimalHudState(params: {
  gameTimeSec: number;
  level: number;
  currentGold: number;
  cs: number;
  wardScore: number;
  deaths: number;
  isDead: boolean;
  isJungle: boolean;
  items: number[];
  lastVisionChangeSec: number;
  goldPerMin?: number | null;
  killParticipation?: number | null;
  baronBuff?: { remainingSec: number; owner: 'ally' | 'enemy' | 'unknown' } | null;
  elderBuff?: { remainingSec: number; owner: 'ally' | 'enemy' | 'unknown' } | null;
  benchmark?: {
    csPerMin?: number | null;
    visionPerMin?: number | null;
    deaths?: number | null;
  } | null;
  dragonRemainingSec?: number | null;
  dragonIsElder?: boolean;
  baronRemainingSec?: number | null;
}): MinimalHudState {
  const {
    gameTimeSec,
    level,
    currentGold,
    cs,
    wardScore,
    deaths,
    isDead,
    isJungle,
    items,
    lastVisionChangeSec,
    goldPerMin,
    killParticipation,
    baronBuff,
    elderBuff,
    benchmark,
    dragonRemainingSec,
    dragonIsElder,
    baronRemainingSec,
  } = params;

  const mins = Math.max(1, gameTimeSec / 60);
  const curCsPerMin = cs / mins;
  const curVisPerMin = wardScore / mins;
  const curGpm = typeof goldPerMin === 'number' && Number.isFinite(goldPerMin) ? goldPerMin : Math.round(currentGold / mins);
  const curKp = typeof killParticipation === 'number' && Number.isFinite(killParticipation) ? Math.max(0, Math.min(100, Math.round(killParticipation))) : 0;

  const targetCs = benchmark?.csPerMin ?? 6.5;
  const targetGpm = 400;
  const targetKp = 55;
  const targetVis = benchmark?.visionPerMin ?? 0.8;
  const targetDeaths = benchmark?.deaths ?? 4.0;

  const csDiff = curCsPerMin - targetCs;
  const csTone: MinimalHudTone = csDiff >= 0 ? 'emerald' : csDiff >= -0.6 ? 'amber' : 'rose';

  const gpmTone: MinimalHudTone = curGpm >= targetGpm ? 'emerald' : curGpm >= 330 ? 'amber' : 'rose';
  const kpTone: MinimalHudTone = curKp >= targetKp ? 'emerald' : curKp >= 40 ? 'amber' : 'rose';

  const visDiff = curVisPerMin - targetVis;
  const visTone: MinimalHudTone = visDiff >= 0 ? 'emerald' : visDiff >= -0.15 ? 'amber' : 'rose';

  const deathTone: MinimalHudTone =
    deaths <= targetDeaths ? 'emerald' : deaths <= targetDeaths + 1 ? 'amber' : 'rose';
  const deathSafetyPercent = clampPercent(
    targetDeaths > 0 ? Math.max(0, (1 - deaths / Math.max(1, targetDeaths * 1.5)) * 100) : 100,
  );

  const microBars: MinimalMicroBar[] = [
    {
      id: 'cs',
      label: 'CS',
      valueText: curCsPerMin.toFixed(1),
      percent: clampPercent(targetCs > 0 ? (curCsPerMin / targetCs) * 100 : 0),
      tone: csTone,
    },
    {
      id: 'gold',
      label: 'G/分',
      valueText: `${curGpm}`,
      percent: clampPercent((curGpm / targetGpm) * 100),
      tone: gpmTone,
    },
    {
      id: 'kp',
      label: 'KP',
      valueText: `${curKp}%`,
      percent: clampPercent(curKp),
      tone: kpTone,
    },
    {
      id: 'vision',
      label: '視界',
      valueText: curVisPerMin.toFixed(2),
      percent: clampPercent(targetVis > 0 ? (curVisPerMin / targetVis) * 100 : 0),
      tone: visTone,
    },
    {
      id: 'deaths',
      label: 'デス',
      valueText: `${deaths}`,
      percent: deathSafetyPercent,
      tone: deathTone,
    },
  ];

  const shopAndVision = evaluateOverlayShopAndVision({
    gameTimeSec,
    level,
    currentGold,
    isDead,
    isJungle,
    items,
    lastVisionChangeSec,
  });

  // WeakAuras式: 条件発火時のみ光る極短バッジ
  const badges: MinimalWeakAuraBadge[] = [];
  if (isDead || currentGold >= 1300) {
    badges.push({ id: 'buy', label: `BUY ${currentGold}G`, tone: 'emerald' });
  }
  if (shopAndVision.controlWardMissing) {
    badges.push({ id: 'pink', label: 'PINK 0/1', tone: 'rose' });
  }
  if (shopAndVision.trinketSwapHint) {
    badges.push({
      id: 'trinket',
      label: isJungle ? '黄→赤' : '黄→青/赤',
      tone: 'cyan',
    });
  }
  if (shopAndVision.visionStaleAlert) {
    const staleMin = Math.max(3, Math.floor(Math.max(0, gameTimeSec - lastVisionChangeSec) / 60));
    badges.push({ id: 'vision', label: `視界${staleMin}m停滞`, tone: 'amber' });
  }

  const dragonSoon =
    typeof dragonRemainingSec === 'number' && dragonRemainingSec > 0 && dragonRemainingSec <= 60;
  const baronSoon =
    typeof baronRemainingSec === 'number' && baronRemainingSec > 0 && baronRemainingSec <= 60;

  if (dragonSoon) {
    badges.push({
      id: 'dragon',
      label: `${dragonIsElder ? '🔥エルダー' : '🐉'} ${formatShortCountdown(dragonRemainingSec as number)}`,
      tone: 'amber',
    });
  }
  if (baronSoon) {
    badges.push({
      id: 'baron',
      label: `👾 ${formatShortCountdown(baronRemainingSec as number)}`,
      tone: 'purple',
    });
  }
  if (baronBuff && baronBuff.remainingSec > 0) {
    const side = baronBuff.owner === 'ally' ? '味方' : baronBuff.owner === 'enemy' ? '敵' : '';
    badges.push({
      id: 'baron_buff',
      label: `🟣${side}バロン ${formatShortCountdown(baronBuff.remainingSec)}`,
      tone: baronBuff.owner === 'enemy' ? 'rose' : 'purple',
    });
  }
  if (elderBuff && elderBuff.remainingSec > 0) {
    const side = elderBuff.owner === 'ally' ? '味方' : elderBuff.owner === 'enemy' ? '敵' : '';
    badges.push({
      id: 'elder_buff',
      label: `🔥${side}エルダー ${formatShortCountdown(elderBuff.remainingSec)}`,
      tone: elderBuff.owner === 'enemy' ? 'rose' : 'amber',
    });
  }

  // LCK式コンテクスト・モジュラリティ: 特定タイミングのみ1枚展開、通常戦闘中は格納('none')
  let activeDrawer: MinimalContextDrawer = 'none';
  if (shopAndVision.showShopGuide && (isDead || currentGold >= 1300)) {
    activeDrawer = 'shop';
  } else if (dragonSoon || baronSoon) {
    activeDrawer = 'objective';
  } else if (gameTimeSec > 0 && gameTimeSec <= 90) {
    activeDrawer = 'opening';
  }

  return {
    microBars,
    badges,
    activeDrawer,
    shopAndVision,
  };
}
