"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import { Search, Sparkles, RefreshCw, Flame, Minus, Snowflake, Layers } from 'lucide-react';
import ConfirmDialog from '../../../components/ConfirmDialog';
import { toast } from '../../../components/Toaster';
import {
  CARD_FUSION_COST,
  CARD_FUSION_REQUIRED_COUNT,
  CARD_PACK_COST,
  CARD_PACK_SIZE,
  CARD_RARITIES,
  NEXT_RARITY,
  RARITY_ORDER,
  type CardRarity,
  type PlayerCardCatalogItem,
  type UserCardRow,
} from '../../../lib/tradingCards';

interface DrawnCardWithStats {
  playerId: number;
  playerName: string;
  rarity: CardRarity;
  isFoil: boolean;
  stats: PlayerCardCatalogItem | null;
}

interface CardsApiPayload {
  ok: boolean;
  adminOnlyPreview: boolean;
  summary: {
    totalCatalogPlayers: number;
    ownedUniquePlayers: number;
    totalOwnedQuantity: number;
  };
  catalog: PlayerCardCatalogItem[];
  userCards: UserCardRow[];
  error?: string;
}

const RARITY_STYLES: Record<CardRarity, { border: string; badge: string; bg: string }> = {
  N: {
    border: 'border-stone-300 dark:border-stone-700',
    badge: 'bg-stone-200 text-stone-800 dark:bg-stone-700 dark:text-stone-100',
    bg: 'bg-surface',
  },
  R: {
    border: 'border-sky-400 dark:border-sky-600',
    badge: 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200',
    bg: 'bg-sky-50/40 dark:bg-sky-950/20',
  },
  SR: {
    border: 'border-violet-400 dark:border-violet-500',
    badge: 'bg-violet-100 text-violet-800 dark:bg-violet-900/60 dark:text-violet-200',
    bg: 'bg-violet-50/40 dark:bg-violet-950/20',
  },
  SSR: {
    border: 'border-amber-400 dark:border-amber-500',
    badge: 'bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200',
    bg: 'bg-amber-50/50 dark:bg-amber-950/25',
  },
  UR: {
    border: 'border-rose-400 dark:border-rose-400',
    badge: 'bg-gradient-to-r from-amber-400 via-rose-500 to-violet-500 text-white',
    bg: 'bg-gradient-to-br from-amber-50/70 via-rose-50/50 to-violet-50/70 dark:from-amber-950/30 dark:via-rose-950/30 dark:to-violet-950/30',
  },
};

function ConditionChip({ condition }: { condition: PlayerCardCatalogItem['condition'] }) {
  if (condition === 'hot') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-black text-rose-600 dark:text-rose-400 whitespace-nowrap">
        <Flame className="w-3 h-3" /> 絶好調
      </span>
    );
  }
  if (condition === 'cold') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-sky-600 dark:text-sky-400 whitespace-nowrap">
        <Snowflake className="w-3 h-3" /> スランプ
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-muted whitespace-nowrap">
      <Minus className="w-3 h-3" /> 通常
    </span>
  );
}

function PlayerCardVisual({
  rarity,
  isFoil,
  quantity,
  stats,
  playerName,
  unowned = false,
}: {
  rarity?: CardRarity;
  isFoil?: boolean;
  quantity?: number;
  stats: PlayerCardCatalogItem | null;
  playerName: string;
  unowned?: boolean;
}) {
  const style = rarity ? RARITY_STYLES[rarity] : RARITY_STYLES.N;
  return (
    <div
      className={`rounded-2xl border p-3.5 transition-all shadow-xs flex flex-col justify-between gap-2.5 ${
        unowned
          ? 'border-dashed border-border bg-surface-subtle/60 opacity-65'
          : `${style.border} ${style.bg} ${isFoil ? 'ring-1 ring-amber-400/70' : ''}`
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            {rarity && !unowned && (
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full tracking-wider ${style.badge}`}>
                {rarity}
              </span>
            )}
            {isFoil && !unowned && (
              <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-amber-400/20 text-amber-700 dark:text-amber-300 border border-amber-400/40 whitespace-nowrap">
                ✨ FOIL
              </span>
            )}
            {unowned && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-surface border border-border text-muted">
                未所持
              </span>
            )}
          </div>
          <div className="font-black text-sm text-foreground mt-1 truncate">
            {unowned ? `??? (${stats?.mainRole || 'ALL'})` : playerName}
          </div>
          <div className="text-[11px] font-bold text-muted-strong flex items-center gap-2 mt-0.5">
            <span>{stats?.mainRole || 'ALL'}</span>
            {stats && !unowned && <ConditionChip condition={stats.condition} />}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-[10px] font-bold text-muted tracking-wider">OVR</div>
          <div className="text-xl font-black text-foreground leading-none">
            {unowned ? '--' : (stats?.overall ?? 60)}
          </div>
          {typeof quantity === 'number' && quantity > 1 && !unowned && (
            <div className="text-[10px] font-black text-primary-700 dark:text-primary-300 mt-1 whitespace-nowrap">
              ×{quantity}枚
            </div>
          )}
        </div>
      </div>

      {stats && !unowned ? (
        <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-border/60 text-center">
          <div className="rounded-lg bg-surface/80 border border-border/60 py-1">
            <div className="text-[10px] font-bold text-muted tracking-wider">ATK</div>
            <div className="text-xs font-black text-foreground">{stats.atk}</div>
          </div>
          <div className="rounded-lg bg-surface/80 border border-border/60 py-1">
            <div className="text-[10px] font-bold text-muted tracking-wider">DEF</div>
            <div className="text-xs font-black text-foreground">{stats.def}</div>
          </div>
          <div className="rounded-lg bg-surface/80 border border-border/60 py-1">
            <div className="text-[10px] font-bold text-muted tracking-wider">SPD</div>
            <div className="text-xs font-black text-foreground">{stats.spd}</div>
          </div>
        </div>
      ) : (
        <div className="pt-2 border-t border-border/40 text-[11px] font-bold text-muted text-center">
          パック開封で解放
        </div>
      )}
    </div>
  );
}

export default function CardsTab({
  userCoins,
  onCoinsChanged,
}: {
  userCoins: number;
  onCoinsChanged: () => void;
}) {
  const [data, setData] = useState<CardsApiPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isOpening, setIsOpening] = useState(false);
  const [confirmPackOpen, setConfirmPackOpen] = useState(false);
  const [lastDrawn, setLastDrawn] = useState<DrawnCardWithStats[] | null>(null);

  const [fuseTarget, setFuseTarget] = useState<CardRarity | null>(null);
  const [isFusing, setIsFusing] = useState(false);
  const [lastFused, setLastFused] = useState<DrawnCardWithStats | null>(null);

  const [viewMode, setViewMode] = useState<'owned' | 'catalog'>('owned');
  const [rarityFilter, setRarityFilter] = useState<'ALL' | CardRarity>('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'rarity' | 'overall' | 'name'>('rarity');

  const fetchCards = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const res = await fetch('/api/cards', { cache: 'no-store' });
      const json: CardsApiPayload = await res.json();
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error || 'トレカデータの取得に失敗しました。');
        return;
      }
      setData(json);
    } catch {
      setErrorMsg('通信エラーが発生しました。再読み込みをお試しください。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCards();
  }, [fetchCards]);

  const catalogMap = useMemo(() => {
    const map = new Map<number, PlayerCardCatalogItem>();
    for (const item of data?.catalog || []) {
      map.set(item.playerId, item);
    }
    return map;
  }, [data?.catalog]);

  const rarityTotals = useMemo(() => {
    const totals: Record<CardRarity, number> = { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 };
    for (const c of data?.userCards || []) {
      if (totals[c.rarity] !== undefined) totals[c.rarity] += c.quantity || 0;
    }
    return totals;
  }, [data?.userCards]);

  const ownedPlayerHighestRarity = useMemo(() => {
    const map = new Map<number, UserCardRow>();
    for (const c of data?.userCards || []) {
      const prev = map.get(Number(c.player_id));
      if (!prev || RARITY_ORDER[c.rarity] > RARITY_ORDER[prev.rarity]) {
        map.set(Number(c.player_id), c);
      }
    }
    return map;
  }, [data?.userCards]);

  const fireCelebration = () => {
    try {
      confetti({
        particleCount: 90,
        spread: 75,
        origin: { y: 0.6 },
        colors: ['#f59e0b', '#ec4899', '#8b5cf6', '#38bdf8'],
      });
    } catch {}
  };

  const executeOpenPack = async () => {
    setConfirmPackOpen(false);
    try {
      setIsOpening(true);
      setLastFused(null);
      const res = await fetch('/api/cards/open-pack', { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error(json.error || 'パック開封に失敗しました。');
        return;
      }
      const drawn: DrawnCardWithStats[] = json.drawn || [];
      setLastDrawn(drawn);
      if (drawn.some((d) => d.rarity === 'SSR' || d.rarity === 'UR' || d.isFoil)) {
        fireCelebration();
      }
      toast.success(`パックを開封しました！（${drawn.length}枚獲得）`);
      await fetchCards();
      onCoinsChanged();
    } catch {
      toast.error('パック開封中に通信エラーが発生しました。');
    } finally {
      setIsOpening(false);
    }
  };

  const executeFuse = async () => {
    if (!fuseTarget) return;
    const rarity = fuseTarget;
    setFuseTarget(null);
    try {
      setIsFusing(true);
      setLastDrawn(null);
      const res = await fetch('/api/cards/fuse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rarity }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error(json.error || '錬金フュージョンに失敗しました。');
        return;
      }
      const result: DrawnCardWithStats | null = json.result || null;
      setLastFused(result);
      if (result && (result.rarity === 'SSR' || result.rarity === 'UR' || result.isFoil)) {
        fireCelebration();
      }
      toast.success(`錬金成功！${result?.playerName}（${result?.rarity}）を獲得しました！`);
      await fetchCards();
      onCoinsChanged();
    } catch {
      toast.error('錬金フュージョン中に通信エラーが発生しました。');
    } finally {
      setIsFusing(false);
    }
  };

  const filteredOwnedCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = (data?.userCards || []).filter((c) => {
      if (rarityFilter !== 'ALL' && c.rarity !== rarityFilter) return false;
      const stats = catalogMap.get(Number(c.player_id));
      if (roleFilter !== 'ALL' && (stats?.mainRole || 'ALL') !== roleFilter) return false;
      if (q && !c.player_name.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'rarity') {
        const diff = RARITY_ORDER[b.rarity] - RARITY_ORDER[a.rarity];
        if (diff !== 0) return diff;
        if (a.is_foil !== b.is_foil) return a.is_foil ? -1 : 1;
      } else if (sortBy === 'overall') {
        const oa = catalogMap.get(Number(a.player_id))?.overall ?? 0;
        const ob = catalogMap.get(Number(b.player_id))?.overall ?? 0;
        if (ob !== oa) return ob - oa;
      }
      return a.player_name.localeCompare(b.player_name, 'ja');
    });
  }, [data?.userCards, rarityFilter, roleFilter, searchQuery, sortBy, catalogMap]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = (data?.catalog || []).filter((item) => {
      if (roleFilter !== 'ALL' && item.mainRole !== roleFilter) return false;
      if (q && !item.playerName.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.playerName.localeCompare(b.playerName, 'ja');
      return b.overall - a.overall;
    });
  }, [data?.catalog, roleFilter, searchQuery, sortBy]);

  if (loading && !data) {
    return (
      <div className="rounded-2xl bg-surface border border-border p-8 text-center text-sm font-bold text-muted">
        トレカデータを読み込み中...
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div
        role="alert"
        className="rounded-2xl bg-danger-500/10 border border-danger-edge p-6 text-center space-y-3"
      >
        <p className="text-sm font-bold text-danger-700 dark:text-danger-300">{errorMsg}</p>
        <button
          type="button"
          onClick={fetchCards}
          className="px-4 py-2 rounded-xl bg-surface border border-border text-xs font-black text-foreground hover:bg-surface-hover cursor-pointer inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" /> 再読み込み
        </button>
      </div>
    );
  }

  const totalCatalog = data?.summary.totalCatalogPlayers || 0;
  const ownedUnique = data?.summary.ownedUniquePlayers || 0;
  const compRate = totalCatalog > 0 ? Math.round((ownedUnique / totalCatalog) * 100) : 0;

  return (
    <div className="space-y-6">
      {data?.adminOnlyPreview && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/40 px-4 py-3 text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2 flex-wrap">
          <span>🔒 管理者限定プレビュー中（一般メンバーにはタブ非表示・APIも403保護）</span>
          <span className="whitespace-nowrap">
            図鑑コンプ率: {ownedUnique} / {totalCatalog}名（{compRate}%）
          </span>
        </div>
      )}

      {/* 🎁 パック開封 ＆ ⚗️ 錬金フュージョン */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* パック開封 */}
        <section className="rounded-2xl bg-surface border border-border p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-black text-foreground">🎁 KTM 選手パック開封</h2>
              <p className="text-xs font-bold text-muted-strong mt-0.5">
                1パック {CARD_PACK_SIZE}枚入り ／ {CARD_PACK_COST}コイン（Foil確率 10%）
              </p>
            </div>
            <button
              type="button"
              disabled={isOpening || userCoins < CARD_PACK_COST}
              onClick={() => setConfirmPackOpen(true)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-black transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4" />
              {isOpening ? '開封中...' : `パックを引く (${CARD_PACK_COST}🪙)`}
            </button>
          </div>
          <div className="text-[11px] font-bold text-muted flex flex-wrap gap-x-3 gap-y-1">
            <span>排出率: N 55%</span>
            <span>R 27%</span>
            <span>SR 12%</span>
            <span>SSR 5%</span>
            <span>UR 1%</span>
          </div>

          {lastDrawn && (
            <div className="pt-3 border-t border-border space-y-2.5">
              <div className="text-xs font-black text-foreground">✨ 開封結果（{lastDrawn.length}枚）</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {lastDrawn.map((card, idx) => (
                  <PlayerCardVisual
                    key={`${card.playerId}-${card.rarity}-${idx}`}
                    rarity={card.rarity}
                    isFoil={card.isFoil}
                    playerName={card.playerName}
                    stats={card.stats}
                  />
                ))}
              </div>
            </div>
          )}
        </section>

        {/* ⚗️ 錬金フュージョン */}
        <section className="rounded-2xl bg-surface border border-border p-5 shadow-xs space-y-4">
          <div>
            <h2 className="text-base font-black text-foreground">⚗️ 錬金フュージョン</h2>
            <p className="text-xs font-bold text-muted-strong mt-0.5">
              同じレアリティ {CARD_FUSION_REQUIRED_COUNT}枚 ＋ {CARD_FUSION_COST}コイン → 1ランク上を確定錬成
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(['N', 'R', 'SR', 'SSR'] as CardRarity[]).map((r) => {
              const count = rarityTotals[r];
              const nextR = NEXT_RARITY[r];
              const canFuse = count >= CARD_FUSION_REQUIRED_COUNT && userCoins >= CARD_FUSION_COST && !isFusing;
              return (
                <button
                  key={r}
                  type="button"
                  disabled={!canFuse}
                  onClick={() => setFuseTarget(r)}
                  className="min-h-[44px] p-2.5 rounded-xl border border-border bg-surface-subtle hover:bg-surface-hover disabled:opacity-45 disabled:cursor-not-allowed transition text-left cursor-pointer space-y-1"
                >
                  <div className="text-xs font-black text-foreground whitespace-nowrap">
                    {r} → {nextR}
                  </div>
                  <div className="text-[11px] font-bold text-muted-strong whitespace-nowrap">
                    所持: {count} / {CARD_FUSION_REQUIRED_COUNT}枚
                  </div>
                </button>
              );
            })}
          </div>

          {lastFused && (
            <div className="pt-3 border-t border-border space-y-2">
              <div className="text-xs font-black text-foreground">⚗️ 錬金結果</div>
              <div className="max-w-xs">
                <PlayerCardVisual
                  rarity={lastFused.rarity}
                  isFoil={lastFused.isFoil}
                  playerName={lastFused.playerName}
                  stats={lastFused.stats}
                />
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 📚 マイコレクション ＆ 図鑑 */}
      <section className="rounded-2xl bg-surface border border-border p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode('owned')}
              className={`px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer transition ${
                viewMode === 'owned'
                  ? 'bg-primary-600 text-white'
                  : 'bg-surface-subtle text-muted-strong hover:text-foreground border border-border'
              }`}
            >
              所持カード（{data?.summary.totalOwnedQuantity || 0}枚）
            </button>
            <button
              type="button"
              onClick={() => setViewMode('catalog')}
              className={`px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer transition inline-flex items-center gap-1 ${
                viewMode === 'catalog'
                  ? 'bg-primary-600 text-white'
                  : 'bg-surface-subtle text-muted-strong hover:text-foreground border border-border'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              選手図鑑（{ownedUnique}/{totalCatalog}）
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="選手名で検索"
                className="pl-8 pr-3 py-1.5 rounded-xl bg-surface-subtle border border-border text-xs font-bold text-foreground w-40"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              aria-label="ロール絞り込み"
              className="px-2.5 py-1.5 rounded-xl bg-surface-subtle border border-border text-xs font-bold text-foreground"
            >
              <option value="ALL">全ロール</option>
              <option value="TOP">TOP</option>
              <option value="JG">JG</option>
              <option value="MID">MID</option>
              <option value="ADC">ADC</option>
              <option value="SUP">SUP</option>
            </select>
            {viewMode === 'owned' && (
              <select
                value={rarityFilter}
                onChange={(e) => setRarityFilter(e.target.value as 'ALL' | CardRarity)}
                aria-label="レアリティ絞り込み"
                className="px-2.5 py-1.5 rounded-xl bg-surface-subtle border border-border text-xs font-bold text-foreground"
              >
                <option value="ALL">全レア</option>
                {CARD_RARITIES.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            )}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'rarity' | 'overall' | 'name')}
              aria-label="並び替え"
              className="px-2.5 py-1.5 rounded-xl bg-surface-subtle border border-border text-xs font-bold text-foreground"
            >
              {viewMode === 'owned' && <option value="rarity">レアリティ順</option>}
              <option value="overall">総合力(OVR)順</option>
              <option value="name">名前順</option>
            </select>
          </div>
        </div>

        {viewMode === 'owned' ? (
          filteredOwnedCards.length === 0 ? (
            <div className="py-10 text-center text-xs font-bold text-muted-strong">
              該当する所持カードがありません。上の「パックを引く」から最初の選手カードを獲得しましょう！
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {filteredOwnedCards.map((c) => (
                <PlayerCardVisual
                  key={`${c.player_id}-${c.rarity}-${c.is_foil ? 1 : 0}`}
                  rarity={c.rarity}
                  isFoil={c.is_foil}
                  quantity={c.quantity}
                  playerName={c.player_name}
                  stats={catalogMap.get(Number(c.player_id)) || null}
                />
              ))}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {filteredCatalog.map((item) => {
              const best = ownedPlayerHighestRarity.get(item.playerId);
              return (
                <PlayerCardVisual
                  key={item.playerId}
                  rarity={best?.rarity}
                  isFoil={best?.is_foil}
                  quantity={best?.quantity}
                  playerName={item.playerName}
                  stats={item}
                  unowned={!best}
                />
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmPackOpen}
        title="🎁 KTM選手パックを開封しますか？"
        message={`${CARD_PACK_COST}コインを消費して、KTM選手カード${CARD_PACK_SIZE}枚を抽選します。\n現在の残高: ${userCoins.toLocaleString()}コイン`}
        confirmLabel={`開封する (${CARD_PACK_COST}🪙)`}
        onConfirm={executeOpenPack}
        onCancel={() => setConfirmPackOpen(false)}
      />

      <ConfirmDialog
        open={fuseTarget !== null}
        title="⚗️ 錬金フュージョンを実行しますか？"
        message={
          fuseTarget
            ? `${fuseTarget}カード${CARD_FUSION_REQUIRED_COUNT}枚（余剰・非Foil優先）と${CARD_FUSION_COST}コインを消費して、${NEXT_RARITY[fuseTarget]}カード1枚を確定錬成します。`
            : ''
        }
        confirmLabel={`錬成する (${CARD_FUSION_COST}🪙)`}
        onConfirm={executeFuse}
        onCancel={() => setFuseTarget(null)}
      />
    </div>
  );
}
