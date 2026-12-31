/**
 * Sovereign HUD 1秒粒度イベントログ ＆ 答え合わせエンジン（純粋ロジック・LLM不要）
 *
 * 1. デス直前15秒リングバッファから、デス瞬間の「HP%」と「未消費ゴールド（1,000G+抱え落ち）」を確定記録
 * 2. HUDが出した「オブジェクト前リコール通知」「オブジェクトギブ推奨」に対し、
 *    その後60秒以内の実測行動から「従えた / 無視してデス / 未実行」を自動判定
 * 3. 直近5試合のビフォーアフター効果測定（抱え落ちデス・ギブ無視の減少判定）を算出
 */

import { HUD_ACTION_THRESHOLDS } from './seasonConstants';

export type HudTrackedAdviceKind = 'obj_recall' | 'obj_give';
export type HudAdviceOutcomeStatus = 'followed' | 'ignored_and_died' | 'not_followed';

export interface HudDeathSnapshot {
  gameTimeSec: number;
  hpPercent: number | null;
  unspentGold: number;
  isGoldHoarding: boolean;
  activeAdviceKind: HudTrackedAdviceKind | null;
}

export interface HudAdviceOutcome {
  eventKey: string;
  kind: HudTrackedAdviceKind;
  triggeredAtSec: number;
  headline: string;
  outcome: HudAdviceOutcomeStatus;
  resolvedAtSec: number;
  detail: string;
}

export interface HudSessionLogEntry {
  id: string;
  recordedAt: string;
  championName: string;
  enemyChampion: string | null;
  role: string;
  durationSec: number;
  totalDeaths: number;
  goldHoardingDeaths: number;
  deathSnapshots: HudDeathSnapshot[];
  adviceOutcomes: HudAdviceOutcome[];
  summary: {
    recallTriggered: number;
    recallFollowed: number;
    recallIgnoredAndDied: number;
    giveTriggered: number;
    giveFollowed: number;
    giveIgnoredAndDied: number;
  };
}

export interface HudFiveMatchEffectSummary {
  sampleGames: number;
  recent5Games: number;
  recentHoardingDeathsPerGame: number;
  prevHoardingDeathsPerGame: number | null;
  recentGiveIgnoredCount: number;
  recentRecallFollowRate: number | null;
  /** 次戦HUDで特に強調すべき再発リスク */
  recurringFocusAlert: string | null;
}

export interface HudTickInput {
  gameTimeSec: number;
  championName: string;
  enemyChampion: string | null;
  role: string;
  isDead: boolean;
  currentGold: number;
  currentHealth: number | null;
  maxHealth: number | null;
  activeBanner: {
    id: string;
    eventKey: string;
    text: string;
  } | null;
}

interface PendingAdvice {
  eventKey: string;
  kind: HudTrackedAdviceKind;
  triggeredAtSec: number;
  goldAtTrigger: number;
  headline: string;
}

interface AliveFrame {
  gameTimeSec: number;
  hpPercent: number | null;
  currentGold: number;
}

const ADVICE_EVAL_WINDOW_SEC = 60;
const RECALL_SPEND_DROP_GOLD = 400;
export const HUD_SESSION_LOGS_STORAGE_KEY = 'pilot_hud_session_logs_v1';
const MAX_STORED_LOGS = 20;

function calcHpPercent(cur: number | null, max: number | null): number | null {
  if (
    typeof cur !== 'number' ||
    typeof max !== 'number' ||
    !Number.isFinite(cur) ||
    !Number.isFinite(max) ||
    max <= 0
  ) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round((cur / max) * 100)));
}

/**
 * 試合中の1秒ティックを軽量記録し、試合終了時に答え合わせサマリーを生成するレコーダー。
 */
export class HudSessionRecorder {
  private championName = '';
  private enemyChampion: string | null = null;
  private role = 'JUNGLE';
  private maxGameTimeSec = 0;
  private prevIsDead = false;
  private aliveFrames: AliveFrame[] = [];
  private deathSnapshots: HudDeathSnapshot[] = [];
  private pendingAdvices: PendingAdvice[] = [];
  private seenAdviceKeys = new Set<string>();
  private adviceOutcomes: HudAdviceOutcome[] = [];

  reset(): void {
    this.championName = '';
    this.enemyChampion = null;
    this.role = 'JUNGLE';
    this.maxGameTimeSec = 0;
    this.prevIsDead = false;
    this.aliveFrames = [];
    this.deathSnapshots = [];
    this.pendingAdvices = [];
    this.seenAdviceKeys.clear();
    this.adviceOutcomes = [];
  }

  recordTick(tick: HudTickInput): void {
    if (!Number.isFinite(tick.gameTimeSec) || tick.gameTimeSec < 0) return;

    // 新試合開始（時刻が大きく巻き戻った）なら自動リセット
    if (this.maxGameTimeSec > 60 && tick.gameTimeSec < this.maxGameTimeSec - 30) {
      this.reset();
    }

    if (tick.championName) this.championName = tick.championName;
    if (tick.enemyChampion) this.enemyChampion = tick.enemyChampion;
    if (tick.role) this.role = tick.role;
    this.maxGameTimeSec = Math.max(this.maxGameTimeSec, Math.floor(tick.gameTimeSec));

    const hpPct = calcHpPercent(tick.currentHealth, tick.maxHealth);
    const activeTrackedKind: HudTrackedAdviceKind | null =
      tick.activeBanner?.id === 'obj_recall'
        ? 'obj_recall'
        : tick.activeBanner?.id === 'obj_give'
          ? 'obj_give'
          : null;

    // 新規トリガー登録（同一 eventKey は1回のみ追跡）
    if (
      activeTrackedKind &&
      tick.activeBanner &&
      !this.seenAdviceKeys.has(tick.activeBanner.eventKey)
    ) {
      this.seenAdviceKeys.add(tick.activeBanner.eventKey);
      this.pendingAdvices.push({
        eventKey: tick.activeBanner.eventKey,
        kind: activeTrackedKind,
        triggeredAtSec: Math.floor(tick.gameTimeSec),
        goldAtTrigger: Math.floor(tick.currentGold),
        headline: tick.activeBanner.text.slice(0, 100),
      });
    }

    const diedThisTick = !this.prevIsDead && tick.isDead;

    // デス瞬間: 直前15秒リングバッファの最新生存フレームから HP%・未消費G を記録
    if (diedThisTick) {
      const latestAlive = this.aliveFrames[this.aliveFrames.length - 1] ?? null;
      // 戦闘開始前のHP推移を見るため、直前5〜15秒のうち最大HPではなく直前2〜5秒の値を優先
      const preDeathFrame =
        this.aliveFrames.length >= 3
          ? this.aliveFrames[this.aliveFrames.length - 3]
          : latestAlive;
      const unspentGold = Math.floor(latestAlive ? latestAlive.currentGold : tick.currentGold);

      this.deathSnapshots.push({
        gameTimeSec: Math.floor(tick.gameTimeSec),
        hpPercent: preDeathFrame?.hpPercent ?? hpPct,
        unspentGold,
        isGoldHoarding: unspentGold >= HUD_ACTION_THRESHOLDS.GIVE_UNSPENT_GOLD,
        activeAdviceKind: activeTrackedKind ?? this.pendingAdvices[0]?.kind ?? null,
      });
    }

    // 生存中フレームを直近15秒ぶん保持
    if (!tick.isDead) {
      this.aliveFrames.push({
        gameTimeSec: Math.floor(tick.gameTimeSec),
        hpPercent: hpPct,
        currentGold: Math.floor(tick.currentGold),
      });
      if (this.aliveFrames.length > 15) {
        this.aliveFrames = this.aliveFrames.slice(-15);
      }
    }

    // 追跡中アドバイスの答え合わせ判定
    const remaining: PendingAdvice[] = [];
    for (const p of this.pendingAdvices) {
      const elapsed = tick.gameTimeSec - p.triggeredAtSec;
      if (p.kind === 'obj_recall') {
        const spentGold = p.goldAtTrigger - tick.currentGold;
        if (spentGold >= RECALL_SPEND_DROP_GOLD && !tick.isDead) {
          this.adviceOutcomes.push({
            eventKey: p.eventKey,
            kind: 'obj_recall',
            triggeredAtSec: p.triggeredAtSec,
            headline: p.headline,
            outcome: 'followed',
            resolvedAtSec: Math.floor(tick.gameTimeSec),
            detail: `通知から${Math.max(1, Math.round(elapsed))}秒後に買い物完了（-${Math.round(spentGold)}G）`,
          });
          continue;
        }
        if (diedThisTick) {
          this.adviceOutcomes.push({
            eventKey: p.eventKey,
            kind: 'obj_recall',
            triggeredAtSec: p.triggeredAtSec,
            headline: p.headline,
            outcome: 'ignored_and_died',
            resolvedAtSec: Math.floor(tick.gameTimeSec),
            detail: `リコール通知後に未買い物のままデス（所持${Math.floor(tick.currentGold)}G）`,
          });
          continue;
        }
        if (elapsed >= ADVICE_EVAL_WINDOW_SEC) {
          this.adviceOutcomes.push({
            eventKey: p.eventKey,
            kind: 'obj_recall',
            triggeredAtSec: p.triggeredAtSec,
            headline: p.headline,
            outcome: 'not_followed',
            resolvedAtSec: Math.floor(tick.gameTimeSec),
            detail: '60秒以内に買い物せず続行',
          });
          continue;
        }
        remaining.push(p);
      } else {
        // obj_give
        if (diedThisTick) {
          this.adviceOutcomes.push({
            eventKey: p.eventKey,
            kind: 'obj_give',
            triggeredAtSec: p.triggeredAtSec,
            headline: p.headline,
            outcome: 'ignored_and_died',
            resolvedAtSec: Math.floor(tick.gameTimeSec),
            detail: `ギブ推奨の${Math.max(1, Math.round(elapsed))}秒後にデス（未消費${Math.floor(tick.currentGold)}G）`,
          });
          continue;
        }
        if (elapsed >= ADVICE_EVAL_WINDOW_SEC) {
          this.adviceOutcomes.push({
            eventKey: p.eventKey,
            kind: 'obj_give',
            triggeredAtSec: p.triggeredAtSec,
            headline: p.headline,
            outcome: 'followed',
            resolvedAtSec: Math.floor(tick.gameTimeSec),
            detail: 'ギブ推奨後に無理なデスを回避',
          });
          continue;
        }
        remaining.push(p);
      }
    }
    this.pendingAdvices = remaining;
    this.prevIsDead = tick.isDead;
  }

  hasMeaningfulSession(): boolean {
    return Boolean(this.championName) && this.maxGameTimeSec >= 300;
  }

  finalize(recordedAt: string = new Date().toISOString()): HudSessionLogEntry | null {
    if (!this.hasMeaningfulSession()) return null;

    // 試合終了時に未解決のギブ推奨は回避成功、未解決リコールは未実行として締める
    for (const p of this.pendingAdvices) {
      this.adviceOutcomes.push({
        eventKey: p.eventKey,
        kind: p.kind,
        triggeredAtSec: p.triggeredAtSec,
        headline: p.headline,
        outcome: p.kind === 'obj_give' ? 'followed' : 'not_followed',
        resolvedAtSec: this.maxGameTimeSec,
        detail: p.kind === 'obj_give' ? '試合終了までデス回避' : '買い物前に試合終了',
      });
    }
    this.pendingAdvices = [];

    const recallItems = this.adviceOutcomes.filter((a) => a.kind === 'obj_recall');
    const giveItems = this.adviceOutcomes.filter((a) => a.kind === 'obj_give');
    const goldHoardingDeaths = this.deathSnapshots.filter((d) => d.isGoldHoarding).length;

    return {
      id: `hud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      recordedAt,
      championName: this.championName,
      enemyChampion: this.enemyChampion,
      role: this.role,
      durationSec: this.maxGameTimeSec,
      totalDeaths: this.deathSnapshots.length,
      goldHoardingDeaths,
      deathSnapshots: this.deathSnapshots.slice(0, 25),
      adviceOutcomes: this.adviceOutcomes.slice(0, 25),
      summary: {
        recallTriggered: recallItems.length,
        recallFollowed: recallItems.filter((a) => a.outcome === 'followed').length,
        recallIgnoredAndDied: recallItems.filter((a) => a.outcome === 'ignored_and_died').length,
        giveTriggered: giveItems.length,
        giveFollowed: giveItems.filter((a) => a.outcome === 'followed').length,
        giveIgnoredAndDied: giveItems.filter((a) => a.outcome === 'ignored_and_died').length,
      },
    };
  }
}

/** サーバー・クライアント双方で使う型バリデータ（不正データ混入を防止） */
export function sanitizeHudSessionLog(raw: unknown): HudSessionLogEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const championName = typeof o.championName === 'string' ? o.championName.trim().slice(0, 60) : '';
  const durationSec = typeof o.durationSec === 'number' && Number.isFinite(o.durationSec) ? Math.floor(o.durationSec) : 0;
  if (!championName || durationSec < 300) return null;

  const deathSnapshots: HudDeathSnapshot[] = Array.isArray(o.deathSnapshots)
    ? o.deathSnapshots
        .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === 'object'))
        .slice(0, 25)
        .map((d) => {
          const unspentGold = typeof d.unspentGold === 'number' && Number.isFinite(d.unspentGold) ? Math.max(0, Math.floor(d.unspentGold)) : 0;
          return {
            gameTimeSec: typeof d.gameTimeSec === 'number' && Number.isFinite(d.gameTimeSec) ? Math.max(0, Math.floor(d.gameTimeSec)) : 0,
            hpPercent: typeof d.hpPercent === 'number' && Number.isFinite(d.hpPercent) ? Math.max(0, Math.min(100, Math.round(d.hpPercent))) : null,
            unspentGold,
            isGoldHoarding: unspentGold >= HUD_ACTION_THRESHOLDS.GIVE_UNSPENT_GOLD,
            activeAdviceKind: d.activeAdviceKind === 'obj_recall' || d.activeAdviceKind === 'obj_give' ? d.activeAdviceKind : null,
          };
        })
    : [];

  const adviceOutcomes: HudAdviceOutcome[] = Array.isArray(o.adviceOutcomes)
    ? o.adviceOutcomes
        .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
        .slice(0, 25)
        .map((a) => ({
          eventKey: String(a.eventKey || '').slice(0, 80),
          kind: a.kind === 'obj_give' ? 'obj_give' : 'obj_recall',
          triggeredAtSec: typeof a.triggeredAtSec === 'number' && Number.isFinite(a.triggeredAtSec) ? Math.max(0, Math.floor(a.triggeredAtSec)) : 0,
          headline: String(a.headline || '').slice(0, 120),
          outcome:
            a.outcome === 'followed' || a.outcome === 'ignored_and_died' || a.outcome === 'not_followed'
              ? a.outcome
              : 'not_followed',
          resolvedAtSec: typeof a.resolvedAtSec === 'number' && Number.isFinite(a.resolvedAtSec) ? Math.max(0, Math.floor(a.resolvedAtSec)) : 0,
          detail: String(a.detail || '').slice(0, 160),
        }))
    : [];

  const recallItems = adviceOutcomes.filter((a) => a.kind === 'obj_recall');
  const giveItems = adviceOutcomes.filter((a) => a.kind === 'obj_give');
  const goldHoardingDeaths = deathSnapshots.filter((d) => d.isGoldHoarding).length;

  return {
    id: typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 64) : `hud_${Date.now()}`,
    recordedAt: typeof o.recordedAt === 'string' && o.recordedAt.trim() ? o.recordedAt.trim().slice(0, 40) : new Date().toISOString(),
    championName,
    enemyChampion: typeof o.enemyChampion === 'string' && o.enemyChampion.trim() ? o.enemyChampion.trim().slice(0, 60) : null,
    role: typeof o.role === 'string' && o.role.trim() ? o.role.trim().slice(0, 20) : 'JUNGLE',
    durationSec,
    totalDeaths: deathSnapshots.length,
    goldHoardingDeaths,
    deathSnapshots,
    adviceOutcomes,
    summary: {
      recallTriggered: recallItems.length,
      recallFollowed: recallItems.filter((a) => a.outcome === 'followed').length,
      recallIgnoredAndDied: recallItems.filter((a) => a.outcome === 'ignored_and_died').length,
      giveTriggered: giveItems.length,
      giveFollowed: giveItems.filter((a) => a.outcome === 'followed').length,
      giveIgnoredAndDied: giveItems.filter((a) => a.outcome === 'ignored_and_died').length,
    },
  };
}

/** 直近5試合のビフォーアフター効果測定 ＆ 次戦HUD強調アラート算出 */
export function computeHudFiveMatchEffect(logs: HudSessionLogEntry[]): HudFiveMatchEffectSummary {
  const valid = Array.isArray(logs) ? logs : [];
  const recent5 = valid.slice(0, 5);
  const prev5 = valid.slice(5, 10);

  if (recent5.length === 0) {
    return {
      sampleGames: 0,
      recent5Games: 0,
      recentHoardingDeathsPerGame: 0,
      prevHoardingDeathsPerGame: null,
      recentGiveIgnoredCount: 0,
      recentRecallFollowRate: null,
      recurringFocusAlert: null,
    };
  }

  const recentHoardingTotal = recent5.reduce((acc, l) => acc + l.goldHoardingDeaths, 0);
  const recentHoardingDeathsPerGame = Number((recentHoardingTotal / recent5.length).toFixed(1));
  const prevHoardingDeathsPerGame =
    prev5.length > 0
      ? Number((prev5.reduce((acc, l) => acc + l.goldHoardingDeaths, 0) / prev5.length).toFixed(1))
      : null;

  const recentGiveIgnoredCount = recent5.reduce(
    (acc, l) => acc + l.summary.giveIgnoredAndDied,
    0,
  );
  const recallTriggered = recent5.reduce((acc, l) => acc + l.summary.recallTriggered, 0);
  const recallFollowed = recent5.reduce((acc, l) => acc + l.summary.recallFollowed, 0);
  const recentRecallFollowRate =
    recallTriggered > 0 ? Math.round((recallFollowed / recallTriggered) * 100) : null;

  let recurringFocusAlert: string | null = null;
  if (recentGiveIgnoredCount >= 2) {
    recurringFocusAlert = `直近${recent5.length}戦でギブ無視デスが${recentGiveIgnoredCount}回再発中 → 🛑表示時は即逆サイドへ`;
  } else if (recentHoardingDeathsPerGame >= 1.5) {
    recurringFocusAlert = `直近${recent5.length}戦でお金抱え落ちが平均${recentHoardingDeathsPerGame}回/試合 → 1,000G超えの居座り厳禁`;
  }

  return {
    sampleGames: valid.length,
    recent5Games: recent5.length,
    recentHoardingDeathsPerGame,
    prevHoardingDeathsPerGame,
    recentGiveIgnoredCount,
    recentRecallFollowRate,
    recurringFocusAlert,
  };
}

export function loadHudSessionLogsFromStorage(): HudSessionLogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HUD_SESSION_LOGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeHudSessionLog).filter((x): x is HudSessionLogEntry => Boolean(x));
  } catch {
    return [];
  }
}

export function saveHudSessionLogToStorage(entry: HudSessionLogEntry): HudSessionLogEntry[] {
  const current = loadHudSessionLogsFromStorage();
  const next = [entry, ...current.filter((x) => x.id !== entry.id)].slice(0, MAX_STORED_LOGS);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(HUD_SESSION_LOGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}
