'use client';

import { useEffect, useState } from 'react';
import { Flame, PauseCircle, Timer } from 'lucide-react';
import {
  evaluateSessionBrake,
  type PlayerReadiness,
} from '@/lib/sessionBrake';

const READINESS_STORAGE_KEY = 'pilot_postgame_readiness_v1';
const SESSION_VALID_MS = 3 * 60 * 60 * 1000;

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}分${String(s).padStart(2, '0')}秒`;
}

export default function PostGameReadyCheckCard({ riotId }: { riotId: string }) {
  const [readiness, setReadiness] = useState<PlayerReadiness | null>(null);
  const [lossStreak, setLossStreak] = useState<number>(0);
  const [after2WinRate, setAfter2WinRate] = useState<number | null>(null);
  const [cooldownSec, setCooldownSec] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(READINESS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { readiness?: PlayerReadiness; savedAt?: number };
      if (
        parsed.savedAt &&
        Date.now() - parsed.savedAt <= SESSION_VALID_MS &&
        (parsed.readiness === 'focused' || parsed.readiness === 'normal' || parsed.readiness === 'tired')
      ) {
        setReadiness(parsed.readiness);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!riotId || !riotId.includes('#') || riotId === 'SampleSummoner#JP1') return;
    let cancelled = false;
    Promise.all([
      fetch(`/api/soloq/loss-streak?riotId=${encodeURIComponent(riotId)}`, {
        credentials: 'include',
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch('/api/soloq/recent-matches', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ign: riotId, count: 10 }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([streakData, recentData]) => {
      if (cancelled) return;
      if (typeof streakData?.after2Losses?.winRate === 'number') {
        setAfter2WinRate(streakData.after2Losses.winRate);
      }
      if (Array.isArray(recentData?.matches)) {
        const matches: Array<{ win: boolean }> = recentData.matches;
        const firstWin = matches.findIndex((m) => m.win);
        setLossStreak(firstWin === -1 ? matches.length : firstWin);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [riotId]);

  useEffect(() => {
    if (cooldownSec === null || cooldownSec <= 0) return;
    const t = setInterval(() => {
      setCooldownSec((prev) => (prev === null || prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownSec]);

  const handleSelect = (next: PlayerReadiness) => {
    setReadiness(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          READINESS_STORAGE_KEY,
          JSON.stringify({ readiness: next, savedAt: Date.now() }),
        );
      } catch {
        // ignore
      }
    }
  };

  const decision = readiness
    ? evaluateSessionBrake({
        readiness,
        lossStreak,
        after2LossesWinRate: after2WinRate,
      })
    : null;

  return (
    <section className="rounded-2xl border border-stone-800 bg-stone-900/75 px-4 py-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <PauseCircle className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="font-black text-stone-100">連戦ブレーキ（次の試合いく？）</span>
          {lossStreak >= 2 && (
            <span className="rounded-md border border-rose-500/60 bg-rose-950/60 px-1.5 py-0.5 text-[10px] font-black text-rose-200">
              現在 {lossStreak}連敗中
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'focused', label: '🔥 集中OK', activeCls: 'border-emerald-400 bg-emerald-950/70 text-emerald-100' },
              { id: 'normal', label: '😐 普通', activeCls: 'border-amber-400 bg-amber-950/70 text-amber-100' },
              { id: 'tired', label: '🛑 休憩・疲れ', activeCls: 'border-rose-400 bg-rose-950/70 text-rose-100' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSelect(opt.id)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-black transition cursor-pointer ${
                readiness === opt.id
                  ? opt.activeCls
                  : 'border-stone-700 bg-stone-950 text-stone-300 hover:border-stone-500'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {decision && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
            decision.status === 'stop'
              ? 'border-rose-500/60 bg-rose-950/45 text-rose-100'
              : decision.status === 'caution'
                ? 'border-amber-500/50 bg-amber-950/35 text-amber-100'
                : 'border-emerald-500/50 bg-emerald-950/35 text-emerald-100'
          }`}
        >
          <div className="space-y-0.5 min-w-0 flex-1">
            <div className="font-black flex items-center gap-1.5">
              {decision.status === 'go' && <Flame className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
              <span>{decision.headline}</span>
            </div>
            <p className="text-[11px] opacity-90">{decision.reason}</p>
          </div>
          {decision.cooldownMinutes > 0 && (
            <div className="shrink-0">
              {cooldownSec !== null && cooldownSec > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-lg border border-rose-400/60 bg-rose-950 px-2.5 py-1 text-[11px] font-mono font-black text-rose-200">
                  <Timer className="w-3.5 h-3.5" />
                  休憩中 {formatTimer(cooldownSec)}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setCooldownSec(decision.cooldownMinutes * 60)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-400/70 bg-rose-600/80 hover:bg-rose-500 px-2.5 py-1 text-[11px] font-black text-white cursor-pointer"
                >
                  <Timer className="w-3.5 h-3.5" />
                  {decision.cooldownMinutes}分タイマー開始
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
