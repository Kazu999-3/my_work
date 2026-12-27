"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import { Trophy, CheckCircle2, Coins, Save } from 'lucide-react';
import { toast } from '../../../components/Toaster';
import type { UserCardRow } from '../../../lib/tradingCards';
import {
  FANTASY_MAX_PICKS,
  type FantasySettlementBreakdown,
} from '../../../lib/tradingCardsBattle';

export default function CardsFantasyPanel({
  userCards,
  onCoinsChanged,
}: {
  userCards: UserCardRow[];
  onCoinsChanged: () => void;
}) {
  const [pickedPlayers, setPickedPlayers] = useState<string[]>([]);
  const [latestMatch, setLatestMatch] = useState<{ id: string; createdAt: string; winner: string } | null>(null);
  const [canSettle, setCanSettle] = useState(false);
  const [totalEarned, setTotalEarned] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settling, setSettling] = useState(false);
  const [lastSettlement, setLastSettlement] = useState<{
    totalCoins: number;
    breakdown: FantasySettlementBreakdown[];
  } | null>(null);

  const ownedPlayerNames = useMemo(() => {
    const names = new Set<string>();
    for (const c of userCards) {
      if ((c.quantity || 0) > 0 && c.player_name) names.add(c.player_name);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'ja'));
  }, [userCards]);

  const fetchFantasy = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/cards/fantasy', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json.ok) {
        setPickedPlayers(json.entry?.pickedPlayers || []);
        setTotalEarned(json.entry?.totalEarnedCoins || 0);
        setLatestMatch(json.latestMatch || null);
        setCanSettle(Boolean(json.canSettle));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFantasy();
  }, [fetchFantasy]);

  const togglePick = (name: string) => {
    setPickedPlayers((prev) => {
      if (prev.includes(name)) return prev.filter((n) => n !== name);
      if (prev.length >= FANTASY_MAX_PICKS) {
        toast.info(`エントリーできるのは最大${FANTASY_MAX_PICKS}名までです。`);
        return prev;
      }
      return [...prev, name];
    });
  };

  const handleSave = async () => {
    if (pickedPlayers.length === 0) {
      toast.error('イチオシ選手を1〜3名選んでください。');
      return;
    }
    try {
      setSaving(true);
      const res = await fetch('/api/cards/fantasy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save', pickedPlayers }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error(json.error || 'エントリー保存に失敗しました。');
        return;
      }
      toast.success(`📌 ファンタジーKTMに ${pickedPlayers.join(' / ')} をエントリーしました！`);
      await fetchFantasy();
    } catch {
      toast.error('保存中に通信エラーが発生しました。');
    } finally {
      setSaving(false);
    }
  };

  const handleSettle = async () => {
    try {
      setSettling(true);
      const res = await fetch('/api/cards/fantasy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'settle' }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error(json.error || '報酬の精算に失敗しました。');
        return;
      }
      setLastSettlement(json.settlement);
      setTotalEarned(json.totalEarnedCoins || 0);
      setCanSettle(false);
      if (json.settlement?.totalCoins > 0) {
        try {
          confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
        } catch {}
        toast.success(`🪙 ファンタジー報酬 +${json.settlement.totalCoins}コインを獲得しました！`);
        onCoinsChanged();
      } else {
        toast.info('最新試合の精算が完了しました（該当ボーナスなし）。');
      }
    } catch {
      toast.error('精算中に通信エラーが発生しました。');
    } finally {
      setSettling(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl bg-surface border border-border p-8 text-center text-sm font-bold text-muted">
        ファンタジーKTMを読み込み中...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-surface border border-border p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-foreground">🏆 ファンタジーKTM（リアルカスタム連動）</h2>
            <p className="text-xs font-bold text-muted-strong mt-0.5">
              所持カードから次のカスタムで活躍する選手を最大{FANTASY_MAX_PICKS}名エントリー（累計獲得: {totalEarned.toLocaleString()}🪙）
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={saving || pickedPlayers.length === 0}
              onClick={handleSave}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-500 disabled:opacity-45 text-white text-xs font-black cursor-pointer inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? '保存中...' : 'エントリーを保存'}
            </button>
            <button
              type="button"
              disabled={!canSettle || settling}
              onClick={handleSettle}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-black cursor-pointer inline-flex items-center gap-1.5"
            >
              <Coins className="w-3.5 h-3.5" />
              {settling ? '精算中...' : canSettle ? '最新カスタム結果で精算' : '最新試合は精算済み'}
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-surface-subtle border border-border p-3 text-xs font-bold text-muted-strong flex flex-wrap gap-x-4 gap-y-1">
          <span>🏅 試合勝利: +100🪙</span>
          <span>⚡ KDA 4.0以上: +80🪙</span>
          <span>🔥 試合内トップダメージ: +120🪙</span>
          {latestMatch && (
            <span className="ml-auto text-foreground">
              最新カスタム: {new Date(latestMatch.createdAt).toLocaleDateString('ja-JP')}
            </span>
          )}
        </div>

        {ownedPlayerNames.length === 0 ? (
          <div className="py-8 text-center text-xs font-bold text-muted-strong">
            所持カードがありません。先に「ガチャ・図鑑」で選手カードを獲得してください。
          </div>
        ) : (
          <div className="space-y-2">
            <div className="text-xs font-black text-foreground">
              選択中（{pickedPlayers.length} / {FANTASY_MAX_PICKS}名）: {pickedPlayers.length > 0 ? pickedPlayers.join(' / ') : '未選択'}
            </div>
            <div className="flex flex-wrap gap-2">
              {ownedPlayerNames.map((name) => {
                const selected = pickedPlayers.includes(name);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => togglePick(name)}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-black transition cursor-pointer inline-flex items-center gap-1 ${
                      selected
                        ? 'bg-primary-600 text-white border-primary-600'
                        : 'bg-surface-subtle text-foreground border-border hover:bg-surface-hover'
                    }`}
                  >
                    {selected && <CheckCircle2 className="w-3.5 h-3.5" />}
                    {name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {lastSettlement && (
          <div className="pt-4 border-t border-border space-y-2.5">
            <div className="flex items-center justify-between text-sm font-black text-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-500" /> 精算結果
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">+{lastSettlement.totalCoins}コイン獲得</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {lastSettlement.breakdown.map((b) => (
                <div key={b.playerName} className="rounded-xl border border-border bg-surface-subtle p-3 text-xs space-y-1">
                  <div className="font-black text-foreground flex items-center justify-between">
                    <span>{b.playerName}</span>
                    <span className="text-primary-700 dark:text-primary-300">+{b.coins}🪙</span>
                  </div>
                  {!b.played ? (
                    <div className="text-[11px] font-bold text-muted">最新カスタム未出場</div>
                  ) : (
                    <div className="text-[11px] font-bold text-muted-strong flex flex-wrap gap-1.5">
                      {b.won && <span>🏅勝利</span>}
                      {b.highKda && <span>⚡高KDA</span>}
                      {b.topDamage && <span>🔥最多ダメ</span>}
                      {!b.won && !b.highKda && !b.topDamage && <span>出場のみ</span>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
