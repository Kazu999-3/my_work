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
