/**
 * Sovereign HUD 控えめSE ＆ 短文音声通知ヘルパー
 *
 * - OFF / SEのみ / 音声あり の3モードに対応
 * - 同一 eventKey の連続発火をクールダウン（既定45秒）で抑制し、試合中の騒音を防ぐ
 * - 外部音声ファイル不要（Web Audio API サイン波チャイム ＋ Web Speech API）
 */

import { HUD_ACTION_THRESHOLDS } from './seasonConstants';

export type HudSoundMode = 'off' | 'se' | 'voice';

export class HudSoundCooldownTracker {
  private readonly lastPlayedAt = new Map<string, number>();
  private readonly cooldownMs: number;

  constructor(cooldownSec: number = HUD_ACTION_THRESHOLDS.SOUND_COOLDOWN_SEC) {
    this.cooldownMs = Math.max(1, cooldownSec) * 1000;
  }

  /** クールダウン経過済みなら記録して true、抑制中なら false */
  shouldTrigger(eventKey: string, nowMs: number = Date.now()): boolean {
    if (!eventKey) return false;
    const prev = this.lastPlayedAt.get(eventKey);
    if (prev !== undefined && nowMs - prev < this.cooldownMs) {
      return false;
    }
    this.lastPlayedAt.set(eventKey, nowMs);
    return true;
  }

  reset(): void {
    this.lastPlayedAt.clear();
  }
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/** 控えめな2音チャイム（外部ファイル不要） */
export function playSoftHudChime(tone: 'cyan' | 'amber' | 'rose'): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const freqs =
      tone === 'rose'
        ? [523.25, 392.0] // 警告：下降2音（C5 -> G4）
        : tone === 'cyan'
          ? [587.33, 880.0] // リコール合図：軽やかな上昇2音（D5 -> A5）
          : [523.25, 659.25]; // 注意：穏やかな2音（C5 -> E5）

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.07, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.2);
    });
  } catch {
    // 自動再生制約や音声デバイス未接続時は無音で安全継続
  }
}

/** 短い日本語音声読み上げ（Web Speech API） */
export function speakShortHudAlert(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ja-JP';
    utter.rate = 1.15;
    utter.pitch = 1.0;
    utter.volume = 0.65;
    window.speechSynthesis.speak(utter);
  } catch {
    // 音声合成非対応環境は無視
  }
}

/** モード設定とクールダウンに従ってSE/音声を発火する */
export function triggerHudNotificationSound(params: {
  mode: HudSoundMode;
  eventKey: string;
  tone: 'cyan' | 'amber' | 'rose';
  voiceText: string | null;
  tracker: HudSoundCooldownTracker;
  nowMs?: number;
}): boolean {
  const { mode, eventKey, tone, voiceText, tracker, nowMs } = params;
  if (mode === 'off') return false;
  if (!tracker.shouldTrigger(eventKey, nowMs)) return false;

  playSoftHudChime(tone);
  if (mode === 'voice' && voiceText) {
    speakShortHudAlert(voiceText);
  }
  return true;
}
