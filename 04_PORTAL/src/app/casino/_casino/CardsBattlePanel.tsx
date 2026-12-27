"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import { Swords, Sparkles, Save, Wand2, Trophy } from 'lucide-react';
import { toast } from '../../../components/Toaster';
import {
  RARITY_ORDER,
  type PlayerCardCatalogItem,
  type UserCardRow,
} from '../../../lib/tradingCards';
import {
  BATTLE_REWARDS,
  DECK_ROLES,
  evaluateDeckMember,
  type BattleDifficulty,
  type BattleSimulationResult,
  type DeckRole,
  type DeckSlotsMap,
} from '../../../lib/tradingCardsBattle';

export default function CardsBattlePanel({
  catalogMap,
  userCards,
  onCoinsChanged,
}: {
  catalogMap: Map<number, PlayerCardCatalogItem>;
  userCards: UserCardRow[];
  onCoinsChanged: () => void;
}) {
  const [slots, setSlots] = useState<DeckSlotsMap>({});
  const [dailyUsed, setDailyUsed] = useState(0);
  const [dailyLimit, setDailyLimit] = useState(3);
  const [totalWins, setTotalWins] = useState(0);
  const [totalLosses, setTotalLosses] = useState(0);
  const [difficulty, setDifficulty] = useState<BattleDifficulty>('normal');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [battling, setBattling] = useState(false);
  const [lastBattle, setLastBattle] = useState<BattleSimulationResult | null>(null);

  // 選手ごとに最も強い所持カード1枚を候補リスト化
  const bestOwnedPerPlayer = useMemo(() => {
    const map = new Map<number, UserCardRow>();
    for (const c of userCards) {
      if ((c.quantity || 0) <= 0) continue;
      const prev = map.get(Number(c.player_id));
      if (
        !prev ||
        RARITY_ORDER[c.rarity] > RARITY_ORDER[prev.rarity] ||
        (RARITY_ORDER[c.rarity] === RARITY_ORDER[prev.rarity] && c.is_foil && !prev.is_foil)
      ) {
        map.set(Number(c.player_id), c);
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const ra = RARITY_ORDER[b.rarity] - RARITY_ORDER[a.rarity];
      if (ra !== 0) return ra;
      const oa = catalogMap.get(Number(a.player_id))?.overall ?? 0;
      const ob = catalogMap.get(Number(b.player_id))?.overall ?? 0;
      return ob - oa;
    });
  }, [userCards, catalogMap]);

  const fetchDeck = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/cards/deck', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json.ok && json.deck) {
        setSlots(json.deck.slots || {});
        setDailyUsed(json.deck.dailyBattlesUsed || 0);
        setDailyLimit(json.deck.dailyBattlesLimit || 3);
        setTotalWins(json.deck.totalWins || 0);
        setTotalLosses(json.deck.totalLosses || 0);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDeck();
  }, [fetchDeck]);

  const handleAutoBuild = () => {
    if (bestOwnedPerPlayer.length < 5) {
      toast.error('5v5編成には異なる選手のカードを5枚以上所持している必要があります。');
      return;
    }
    const next: DeckSlotsMap = {};
    const used = new Set<number>();
    // 各ロール一致を優先して最強戦力を自動割り当て
    for (const role of DECK_ROLES) {
      let bestChoice: UserCardRow | null = null;
      let bestPower = -1;
      for (const c of bestOwnedPerPlayer) {
        const pid = Number(c.player_id);
        if (used.has(pid)) continue;
        const evalRes = evaluateDeckMember(
          role,
          { playerId: pid, playerName: c.player_name, rarity: c.rarity, isFoil: c.is_foil },
          catalogMap.get(pid) || null
        );
        if (evalRes.power > bestPower) {
          bestPower = evalRes.power;
          bestChoice = c;
        }
      }
      if (bestChoice) {
        const pid = Number(bestChoice.player_id);
        used.add(pid);
        next[role] = {
          playerId: pid,
          playerName: bestChoice.player_name,
          rarity: bestChoice.rarity,
          isFoil: bestChoice.is_foil,
        };
      }
    }
    setSlots(next);
    toast.success('⚡ レーン適性を考慮した最強5v5を自動編成しました！「デッキを保存」を押して確定してください。');
  };

  const handleSelectSlot = (role: DeckRole, playerIdStr: string) => {
    if (!playerIdStr) {
      setSlots((prev) => {
        const next = { ...prev };
        delete next[role];
        return next;
      });
      return;
    }
    const pid = Number(playerIdStr);
    const card = bestOwnedPerPlayer.find((c) => Number(c.player_id) === pid);
    if (!card) return;
    setSlots((prev) => {
      const next = { ...prev };
      // 他レーンに同じ選手がいれば外す
      for (const r of DECK_ROLES) {
        if (r !== role && next[r]?.playerId === pid) delete next[r];
      }
      next[role] = {
        playerId: pid,
        playerName: card.player_name,
        rarity: card.rarity,
        isFoil: card.is_foil,
      };
      return next;
    });
  };

  const handleSaveDeck = async () => {
    try {
      setSaving(true);
      const res = await fetch('/api/cards/deck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slots }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error(json.error || 'デッキの保存に失敗しました。');
        return;
      }
      toast.success('💾 ドリームチームを保存しました！');
    } catch {
      toast.error('デッキ保存中に通信エラーが発生しました。');
    } finally {
      setSaving(false);
    }
  };

  const handleStartBattle = async () => {
    try {
      setBattling(true);
      // まず未保存変更があれば自動保存してから対戦
      const saveRes = await fetch('/api/cards/deck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slots }),
      });
      const saveJson = await saveRes.json();
      if (!saveRes.ok || !saveJson.ok) {
        toast.error(saveJson.error || 'デッキの保存に失敗しました。');
        return;
      }

      const res = await fetch('/api/cards/battle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ difficulty }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error(json.error || 'オートバトルの実行に失敗しました。');
        return;
      }
      setLastBattle(json.result);
      setDailyUsed(json.dailyBattlesUsed);
      setTotalWins(json.totalWins);
      setTotalLosses(json.totalLosses);
      if (json.result?.winner === 'MY') {
        try {
          confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
        } catch {}
        toast.success(`🏆 VICTORY！ +${json.result.rewardCoins}コイン獲得！`);
      } else {
        toast.info(`惜敗… 参加賞 +${json.result.rewardCoins}コインを獲得しました。`);
      }
      onCoinsChanged();
    } catch {
      toast.error('対戦中に通信エラーが発生しました。');
    } finally {
      setBattling(false);
    }
  };

  const evaluatedTeam = DECK_ROLES.map((role) => {
    const s = slots[role];
    return s ? evaluateDeckMember(role, s, catalogMap.get(s.playerId) || null) : null;
  });
  const totalPower = evaluatedTeam.reduce((sum, m) => sum + (m?.power || 0), 0);
  const isFullDeck = evaluatedTeam.every(Boolean);
  const remainingBattles = Math.max(0, dailyLimit - dailyUsed);

  if (loading) {
    return (
      <div className="rounded-2xl bg-surface border border-border p-8 text-center text-sm font-bold text-muted">
        ドリームチームを読み込み中...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* 編成パネル */}
      <section className="rounded-2xl bg-surface border border-border p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-foreground">⚔️ マイドリームチーム編成（5v5）</h2>
            <p className="text-xs font-bold text-muted-strong mt-0.5">
              得意ロール一致で戦力 +10% ／ 合計戦力: <span className="text-primary-700 dark:text-primary-300 font-black">{totalPower}</span>（通算 {totalWins}勝 {totalLosses}敗）
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleAutoBuild}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-surface-subtle hover:bg-surface-hover border border-border text-xs font-black text-foreground cursor-pointer inline-flex items-center gap-1.5"
            >
              <Wand2 className="w-3.5 h-3.5 text-amber-500" /> 自動最強編成
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveDeck}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-primary-600 hover:bg-primary-500 disabled:opacity-45 text-white text-xs font-black cursor-pointer inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" /> {saving ? '保存中...' : 'デッキを保存'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
          {DECK_ROLES.map((role, idx) => {
            const evalMember = evaluatedTeam[idx];
            return (
              <div key={role} className="rounded-xl border border-border bg-surface-subtle p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-foreground">{role}</span>
                  {evalMember && (
                    <span className="text-[11px] font-black text-primary-700 dark:text-primary-300">
                      戦力 {evalMember.power}
                    </span>
                  )}
                </div>
                <select
                  value={slots[role]?.playerId ?? ''}
                  onChange={(e) => handleSelectSlot(role, e.target.value)}
                  aria-label={`${role}担当カード`}
                  className="w-full px-2 py-1.5 rounded-lg bg-surface border border-border text-xs font-bold text-foreground"
                >
                  <option value="">-- 未選択 --</option>
                  {bestOwnedPerPlayer.map((c) => {
                    const st = catalogMap.get(Number(c.player_id));
                    return (
                      <option key={c.player_id} value={c.player_id}>
                        [{c.rarity}{c.is_foil ? '✨' : ''}] {c.player_name} ({st?.mainRole || 'ALL'})
                      </option>
                    );
                  })}
                </select>
                {evalMember && (
                  <div className="text-[10px] font-bold flex items-center justify-between text-muted-strong">
                    <span>{evalMember.roleMatched ? '✅ 適性+10%' : 'オフロール'}</span>
                    <span>{evalMember.rarity}{evalMember.isFoil ? '✨' : ''}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 対戦実行パネル */}
      <section className="rounded-2xl bg-surface border border-border p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-foreground">🏟️ 5v5 オートバトル</h2>
            <p className="text-xs font-bold text-muted-strong mt-0.5">
              本日の残り挑戦回数: <span className="font-black text-foreground">{remainingBattles} / {dailyLimit}回</span>（勝利でコイン獲得）
            </p>
          </div>
          <button
            type="button"
            disabled={!isFullDeck || remainingBattles <= 0 || battling}
            onClick={handleStartBattle}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-danger-600 hover:bg-danger-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-black transition cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Swords className="w-4 h-4" />
            {battling ? '試合シミュレーション中...' : '5v5 バトル開始！'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {(['easy', 'normal', 'boss'] as BattleDifficulty[]).map((d) => {
            const cfg = BATTLE_REWARDS[d];
            const selected = difficulty === d;
            return (
              <button
                key={d}
                type="button"
                onClick={() => setDifficulty(d)}
                className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                  selected
                    ? 'border-primary-500 bg-primary-500/10 ring-1 ring-primary-500/40'
                    : 'border-border bg-surface-subtle hover:bg-surface-hover'
                }`}
              >
                <div className="text-xs font-black text-foreground">{cfg.label}</div>
                <div className="text-[11px] font-bold text-muted-strong mt-1">
                  勝利: +{cfg.win}🪙 ／ 敗北: +{cfg.lose}🪙
                </div>
              </button>
            );
          })}
        </div>

        {/* 試合結果ハイライト */}
        {lastBattle && (
          <div className="pt-4 border-t border-border space-y-4">
            <div
              className={`rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                lastBattle.winner === 'MY'
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-500/10 border-rose-500/40 text-rose-800 dark:text-rose-200'
              }`}
            >
              <div className="flex items-center gap-2 font-black text-base">
                <Trophy className="w-5 h-5" />
                <span>
                  {lastBattle.winner === 'MY' ? 'VICTORY!' : 'DEFEAT'}（{lastBattle.myScore} - {lastBattle.enemyScore}）
                </span>
              </div>
              <div className="text-xs font-black flex items-center gap-3 flex-wrap">
                <span>MVP: {lastBattle.mvpName}</span>
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" /> +{lastBattle.rewardCoins}コイン獲得
                </span>
              </div>
            </div>

            {/* 3フェーズ実況ログ */}
            <div className="space-y-2">
              <div className="text-xs font-black text-foreground">🎙️ 試合ハイライト</div>
              {lastBattle.phases.map((p) => (
                <div key={p.phase} className="rounded-xl bg-surface-subtle border border-border p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between font-black">
                    <span className="text-foreground">{p.phase}</span>
                    <span className={p.winner === 'MY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                      {p.winner === 'MY' ? '自チーム優勢' : '敵チーム優勢'}
                    </span>
                  </div>
                  <p className="text-muted-strong font-medium">{p.summary}</p>
                </div>
              ))}
            </div>

            {/* 5レーン勝敗 */}
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              {lastBattle.lanes.map((l) => (
                <div key={l.role} className="rounded-xl border border-border bg-surface-subtle p-2.5 text-center text-[11px] space-y-1">
                  <div className="font-black text-foreground">{l.role}</div>
                  <div className="font-bold text-primary-700 dark:text-primary-300 truncate">{l.myPlayer} ({l.myPower})</div>
                  <div className="text-[10px] font-black text-muted">
                    {l.winner === 'MY' ? '🟢 WIN' : l.winner === 'ENEMY' ? '🔴 LOSE' : '⚪ EVEN'}
                  </div>
                  <div className="font-bold text-muted-strong truncate">{l.enemyPlayer} ({l.enemyPower})</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
