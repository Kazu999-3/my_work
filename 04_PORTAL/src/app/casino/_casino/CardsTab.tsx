"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import { Search, Sparkles, RefreshCw, Flame, Minus, Snowflake, Layers } from 'lucide-react';
import ConfirmDialog from '../../../components/ConfirmDialog';
import { toast } from '../../../components/Toaster';
import { ALL_METADATA_CHAMPIONS } from '../../../lib/championMetadata';
import { getChampLoadingArt } from '../../../lib/ddragonClient';
import CardsBattlePanel from './CardsBattlePanel';
import CardsFantasyPanel from './CardsFantasyPanel';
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

// 日本語チャンピオン名 → DDragon英語ID 逆引きマップ（得意チャンプ縦長アート解決用）
const JP_TO_CHAMP_ID: Record<string, string> = Object.fromEntries(
  ALL_METADATA_CHAMPIONS.flatMap((c) => [
    [c.name.toLowerCase(), c.id],
    [c.id.toLowerCase(), c.id],
  ])
);

function resolveSignatureArtUrl(signatureChamp?: string | null): string {
  if (!signatureChamp) return '';
  const clean = signatureChamp.trim();
  const mapped = JP_TO_CHAMP_ID[clean.toLowerCase()] || clean;
  return getChampLoadingArt(mapped);
}

const ROLE_CREST_FALLBACK: Record<string, { icon: string; gradient: string }> = {
  TOP: { icon: '🛡️', gradient: 'from-[#10233b] via-[#1b3556] to-[#0a1428]' },
  JG: { icon: '🌿', gradient: 'from-[#0d2824] via-[#13463d] to-[#08161a]' },
  MID: { icon: '⚡', gradient: 'from-[#22143a] via-[#3b2063] to-[#0c1024]' },
  ADC: { icon: '🏹', gradient: 'from-[#33141e] via-[#591e2e] to-[#0f1020]' },
  SUP: { icon: '✨', gradient: 'from-[#0e2636] via-[#17465c] to-[#091424]' },
  ALL: { icon: '👑', gradient: 'from-[#1a2236] via-[#2b344d] to-[#0b101d]' },
};

const RARITY_STYLES: Record<
  CardRarity,
  { outer: string; innerBorder: string; badge: string; glow: string; ovrColor: string }
> = {
  N: {
    outer: 'bg-gradient-to-b from-stone-400 via-stone-500 to-stone-700',
    innerBorder: 'border-stone-300/40',
    badge: 'bg-stone-800/90 text-stone-100 border border-stone-400/60',
    glow: 'shadow-sm',
    ovrColor: 'text-stone-100',
  },
  R: {
    outer: 'bg-gradient-to-b from-sky-300 via-blue-500 to-indigo-700',
    innerBorder: 'border-sky-300/60',
    badge: 'bg-sky-950/90 text-sky-200 border border-sky-400/80',
    glow: 'shadow-md shadow-sky-500/20',
    ovrColor: 'text-sky-200',
  },
  SR: {
    outer: 'bg-gradient-to-b from-fuchsia-300 via-violet-500 to-purple-800',
    innerBorder: 'border-violet-300/70',
    badge: 'bg-violet-950/90 text-violet-200 border border-violet-400/80',
    glow: 'shadow-md shadow-violet-500/30',
    ovrColor: 'text-violet-200',
  },
  SSR: {
    outer: 'bg-gradient-to-br from-[#F0E6D2] via-[#C89B3C] to-[#785A28]',
    innerBorder: 'border-[#F0E6D2]/80',
    badge: 'bg-gradient-to-r from-[#785A28] via-[#C89B3C] to-[#785A28] text-[#0A1428] border border-[#F0E6D2]',
    glow: 'shadow-lg shadow-amber-500/35',
    ovrColor: 'text-[#F0E6D2]',
  },
  UR: {
    outer: 'bg-gradient-to-br from-amber-300 via-rose-400 via-50% to-cyan-300',
    innerBorder: 'border-white/90',
    badge: 'bg-gradient-to-r from-amber-300 via-rose-400 to-cyan-300 text-stone-950 border border-white',
    glow: 'shadow-xl shadow-rose-500/40',
    ovrColor: 'text-amber-200',
  },
};

function ConditionChip({ condition }: { condition: PlayerCardCatalogItem['condition'] }) {
  if (condition === 'hot') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[10px] font-black text-rose-300 bg-rose-950/80 border border-rose-400/50 px-1.5 py-0.5 rounded-md whitespace-nowrap">
        <Flame className="w-2.5 h-2.5 text-rose-400" /> 絶好調
      </span>
    );
  }
  if (condition === 'cold') {
    return (
      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-sky-300 bg-sky-950/80 border border-sky-400/40 px-1.5 py-0.5 rounded-md whitespace-nowrap">
        <Snowflake className="w-2.5 h-2.5 text-sky-300" /> スランプ
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-stone-300 bg-stone-900/70 border border-stone-500/40 px-1.5 py-0.5 rounded-md whitespace-nowrap">
      <Minus className="w-2.5 h-2.5" /> 通常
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
  revealDelayMs = 0,
}: {
  rarity?: CardRarity;
  isFoil?: boolean;
  quantity?: number;
  stats: PlayerCardCatalogItem | null;
  playerName: string;
  unowned?: boolean;
  revealDelayMs?: number;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const style = rarity ? RARITY_STYLES[rarity] : RARITY_STYLES.N;
  const roleKey = (stats?.mainRole || 'ALL').toUpperCase();
  const crest = ROLE_CREST_FALLBACK[roleKey] || ROLE_CREST_FALLBACK.ALL;
  const artUrl = !unowned && !imgFailed ? resolveSignatureArtUrl(stats?.signatureChamp) : '';

  if (unowned) {
    return (
      <div className="aspect-[2/3] rounded-2xl p-[2px] bg-gradient-to-b from-stone-400/40 to-stone-700/40">
        <div className="relative w-full h-full rounded-[14px] overflow-hidden bg-gradient-to-b from-[#091428] via-[#0A1E36] to-[#060D1A] border border-[#C89B3C]/25 flex flex-col items-center justify-between p-4 text-center">
          <div className="w-full flex items-center justify-between text-[10px] font-bold text-stone-400 tracking-widest">
            <span>{roleKey}</span>
            <span>LOCKED</span>
          </div>
          <div className="space-y-2">
            <div className="w-16 h-16 mx-auto rounded-full border border-[#C89B3C]/40 bg-[#091428]/80 flex items-center justify-center text-2xl text-[#C89B3C]/60">
              ?
            </div>
            <div className="text-xs font-black text-stone-300 tracking-wider">未解放メンバー</div>
          </div>
          <div className="text-[10px] font-bold text-[#C89B3C]/70 tracking-wider">
            パック開封で解放
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={revealDelayMs > 0 ? { animationDelay: `${revealDelayMs}ms` } : undefined}
      className={`group relative aspect-[2/3] rounded-2xl p-[2.5px] transition-transform duration-200 hover:-translate-y-1 ${style.outer} ${style.glow} animate-in fade-in zoom-in-95 duration-300`}
    >
      <div
        className={`relative w-full h-full rounded-[13.5px] overflow-hidden bg-[#091428] border ${style.innerBorder} flex flex-col justify-between`}
      >
        {/* LoL 公式縦長アート or Hextech ロール背景 */}
        {artUrl ? (
          <img
            src={artUrl}
            alt={stats?.signatureChamp || playerName}
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-top transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className={`absolute inset-0 bg-gradient-to-b ${crest.gradient} flex items-center justify-center`}>
            <div
              className="absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 50% 35%, rgba(200,155,60,0.45), transparent 60%), linear-gradient(135deg, rgba(200,155,60,0.12) 25%, transparent 25%, transparent 50%, rgba(200,155,60,0.12) 50%, rgba(200,155,60,0.12) 75%, transparent 75%)',
                backgroundSize: '100% 100%, 24px 24px',
              }}
            />
            <div className="w-20 h-20 rounded-full border-2 border-[#C89B3C]/50 bg-[#091428]/60 flex items-center justify-center text-4xl -mt-10 shadow-inner">
              {crest.icon}
            </div>
          </div>
        )}

        {/* 下部視認性確保用 LoL ダークネイビー・グラデーション */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#050B16] via-[#091428]/60 via-40% to-[#091428]/35 pointer-events-none" />

        {/* ✨ FOIL / UR ホログラム光沢オーバーレイ */}
        {(isFoil || rarity === 'UR') && (
          <div
            className="absolute inset-0 pointer-events-none opacity-35 mix-blend-screen"
            style={{
              background:
                'linear-gradient(125deg, transparent 15%, rgba(255,255,255,0.65) 35%, rgba(245,158,11,0.45) 48%, rgba(56,189,248,0.45) 60%, transparent 80%)',
            }}
          />
        )}

        {/* 上部ヘッダー: 左（OVR + ロール + レアリティ） / 右（FOIL + 枚数） */}
        <div className="relative z-10 p-2.5 flex items-start justify-between gap-1.5">
          <div className="flex flex-col items-start gap-1 bg-[#091428]/75 backdrop-blur-xs rounded-xl px-2 py-1.5 border border-[#C89B3C]/40">
            <div className="flex items-baseline gap-1 leading-none">
              <span className={`text-2xl font-black tracking-tight ${style.ovrColor}`}>
                {stats?.overall ?? 60}
              </span>
              <span className="text-[9px] font-black text-[#C89B3C] tracking-widest">OVR</span>
            </div>
            <div className="flex items-center gap-1">
              {rarity && (
                <span className={`text-[9px] font-black px-1.5 py-0.5 rounded-md tracking-wider leading-none ${style.badge}`}>
                  {rarity}
                </span>
              )}
              <span className="text-[10px] font-black text-stone-200 tracking-wider">{roleKey}</span>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1">
            {isFoil && (
              <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-400 text-stone-950 shadow-xs tracking-wider whitespace-nowrap">
                ✨ FOIL
              </span>
            )}
            {typeof quantity === 'number' && quantity > 1 && (
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-[#091428]/85 text-[#F0E6D2] border border-[#C89B3C]/60 whitespace-nowrap">
                ×{quantity}枚
              </span>
            )}
          </div>
        </div>

        {/* 下部プレート: 選手名・得意チャンプ・コンディション・3ステータス */}
        <div className="relative z-10 p-2.5 pt-4 space-y-2">
          <div className="space-y-0.5">
            <div className="flex items-center justify-between gap-1.5">
              <div className="font-black text-base text-[#F0E6D2] leading-tight truncate drop-shadow">
                {playerName}
              </div>
              {stats && <ConditionChip condition={stats.condition} />}
            </div>
            <div className="text-[10px] font-bold text-[#C89B3C] truncate tracking-wide">
              {stats?.signatureChamp ? `得意: ${stats.signatureChamp}` : `${stats?.highestRank || 'KTM MEMBER'}`}
            </div>
          </div>

          {stats && (
            <div className="grid grid-cols-3 gap-1 pt-1.5 border-t border-[#C89B3C]/35 text-center">
              <div className="rounded-lg bg-[#091428]/80 border border-[#C89B3C]/30 py-1">
                <div className="text-[9px] font-bold text-[#C89B3C] tracking-widest leading-none">ATK</div>
                <div className="text-xs font-black text-white mt-0.5 leading-none">{stats.atk}</div>
              </div>
              <div className="rounded-lg bg-[#091428]/80 border border-[#C89B3C]/30 py-1">
                <div className="text-[9px] font-bold text-[#C89B3C] tracking-widest leading-none">DEF</div>
                <div className="text-xs font-black text-white mt-0.5 leading-none">{stats.def}</div>
              </div>
              <div className="rounded-lg bg-[#091428]/80 border border-[#C89B3C]/30 py-1">
                <div className="text-[9px] font-bold text-[#C89B3C] tracking-widest leading-none">SPD</div>
                <div className="text-xs font-black text-white mt-0.5 leading-none">{stats.spd}</div>
              </div>
            </div>
          )}
        </div>
      </div>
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

  const [subMode, setSubMode] = useState<'gacha' | 'battle' | 'fantasy'>('gacha');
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

      {/* 3モード切替（ガチャ・図鑑 / 5v5対戦 / ファンタジーKTM） */}
      <div className="flex items-center gap-2 flex-wrap">
        {[
          { id: 'gacha' as const, label: '🎁 ガチャ・図鑑・錬金' },
          { id: 'battle' as const, label: '⚔️ 5v5ドリームチーム対戦' },
          { id: 'fantasy' as const, label: '🏆 ファンタジーKTM' },
        ].map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setSubMode(m.id)}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer whitespace-nowrap ${
              subMode === m.id
                ? 'bg-primary-600 text-white shadow-xs'
                : 'bg-surface border border-border text-muted-strong hover:text-foreground hover:bg-surface-hover'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {subMode === 'battle' && (
        <CardsBattlePanel
          catalogMap={catalogMap}
          userCards={data?.userCards || []}
          onCoinsChanged={onCoinsChanged}
        />
      )}

      {subMode === 'fantasy' && (
        <CardsFantasyPanel
          userCards={data?.userCards || []}
          onCoinsChanged={onCoinsChanged}
        />
      )}

      {subMode === 'gacha' && (
      <>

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
                    revealDelayMs={idx * 160}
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
              <div className="w-48">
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
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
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
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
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
      </>
      )}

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
