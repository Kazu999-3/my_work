"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import { Search, User, Trophy, Activity, Sparkles, SlidersHorizontal } from "lucide-react";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { normalizeRole } from "../../lib/roleUtils";
import { rankScore } from "../../lib/mmr";
import { OfficialLaneIcon } from "../../components/OfficialLaneIcon";
import { LaneBadge } from "../balancer/_parts/helpers";

/**
 * 名簿「ランク順」用の数値化。ティア・ディビジョンの順序は既存の rankScore（lib/mmr）に任せ、
 * ここでは実データにあり得る表記ゆれ（"GOLD_IV" / "Platinum 4" / "GOLD 2" 等）だけを
 * rankScore が読める形（"GOLD IV"）へ寄せる。表示順のみで保存値は変えない。
 * 未ランク（空・UNRANKED・不明な表記）はすべて同値にして末尾へ置く
 * （rankScore は UNRANKED=-10、不明=-1 と値が割れるため、負値は一律 -1 に丸める。
 *  最下位ティア IRON IV は 0 なので、未ランクは必ずその後ろになる）。
 */
function rankSortScore(rank?: string | null): number {
  if (!rank) return -1;
  const parts = rank.trim().toUpperCase().split(/[\s_-]+/).filter(Boolean);
  const divisionByNumber: Record<string, string> = { "1": "I", "2": "II", "3": "III", "4": "IV" };
  if (parts[1] && divisionByNumber[parts[1]]) parts[1] = divisionByNumber[parts[1]];
  const score = rankScore(parts.join(" "));
  return score < 0 ? -1 : score;
}

export default function RosterPanel() {
  const { user: currentUser } = useCurrentUser();
  const [players, setPlayers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // 取得失敗を「0件」と誤表示しないためのエラー状態（第8弾10）
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [sortKey, setSortKey] = useState<"lastPlayed" | "games" | "name" | "rank">("lastPlayed");

  const fetchPlayers = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/players/list');
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.players)) {
        throw new Error(data.error || '名簿データの取得に失敗しました');
      }
      setPlayers(data.players);
    } catch (err: any) {
      console.error(err);
      setLoadError(err?.message || '名簿データの取得に失敗しました');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPlayers();
  }, [fetchPlayers]);

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players.filter((p) => {
      const matchSearch =
        !q ||
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.ign && p.ign.toLowerCase().includes(q)) ||
        (p.highest_rank && p.highest_rank.toLowerCase().includes(q));

      const isActive = p.is_active !== false;
      const matchStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE" && isActive) ||
        (statusFilter === "INACTIVE" && !isActive);

      const prefs = p.role_preferences || {};
      const primaryNorm = normalizeRole(prefs.primary);
      const secondaryNorm = normalizeRole(prefs.secondary);
      const primary = (primaryNorm || prefs.primary || "").toUpperCase();
      const secondary = (secondaryNorm || prefs.secondary || "").toUpperCase();
      
      const matchRole =
        roleFilter === "ALL" ||
        primary === roleFilter ||
        secondary === roleFilter;

      return matchSearch && matchStatus && matchRole;
    }).sort((a, b) => {
      if (sortKey === "lastPlayed") {
        const timeA = a.last_played_at ? new Date(a.last_played_at).getTime() : 0;
        const timeB = b.last_played_at ? new Date(b.last_played_at).getTime() : 0;
        return timeB - timeA || (b.total_games || 0) - (a.total_games || 0);
      }
      if (sortKey === "games") {
        return (b.total_games || 0) - (a.total_games || 0) || String(a.name).localeCompare(String(b.name), 'ja');
      }
      if (sortKey === "rank") {
        // 文字列順だと SILVER > PLATINUM 等になるため、ティア・ディビジョンを数値化して比較（未ランクは末尾）
        return rankSortScore(b.highest_rank) - rankSortScore(a.highest_rank) || String(a.name).localeCompare(String(b.name), 'ja');
      }
      return String(a.name || "").localeCompare(String(b.name || ""), 'ja');
    });
  }, [players, search, roleFilter, statusFilter, sortKey]);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <div className="text-muted-strong font-bold text-xs animate-pulse flex items-center gap-2">
          <span>👥</span> 名簿データを読み込み中...
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 取得失敗は「0件」と分け、再読み込みできるようにする（第8弾10・他タブと同じパターン） */}
      {loadError && (
        <div role="alert" className="py-8 px-4 text-center bg-danger-100 dark:bg-danger-950/40 rounded-2xl border border-danger-edge space-y-3">
          <p className="text-sm font-black text-danger-700 dark:text-danger-300">⚠️ 名簿データの取得に失敗しました</p>
          <p className="text-xs font-bold text-danger-700/80 dark:text-danger-300/80 break-words">{loadError}</p>
          {players.length > 0 && (
            <p className="text-[11px] text-muted">下の一覧は前回取得できた内容を表示しています。</p>
          )}
          <button
            type="button"
            onClick={fetchPlayers}
            className="px-4 py-2 min-h-[44px] rounded-xl bg-danger-600 hover:bg-danger-500 text-white text-xs font-black transition cursor-pointer"
          >
            再読み込み
          </button>
        </div>
      )}

      {/* 検索 ＆ フィルターバー */}
      <div className="bg-surface/90 backdrop-blur-md rounded-2xl p-4 md:p-5 border border-border/90 shadow-xs flex flex-col md:flex-row items-center justify-between gap-4">
        {/* 検索窓 */}
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint w-4 h-4" />
          <input
            type="text"
            placeholder="プレイヤー名・Riot ID・ランクで検索..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-background border border-border rounded-xl pl-10 pr-4 py-2 text-xs font-bold text-foreground focus:outline-none focus:border-primary-edge-strong transition-colors"
          />
        </div>

        {/* ロール ＆ ステータスフィルター */}
        <div className="flex items-center gap-2 overflow-x-auto w-full md:w-auto pb-1 md:pb-0 scrollbar-none">
          {["ALL", "TOP", "JG", "MID", "ADC", "SUP"].map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => setRoleFilter(role)}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer shrink-0 ${
                roleFilter === role
                  ? "bg-primary-600 text-white shadow-xs"
                  : "bg-surface-subtle hover:bg-surface-hover text-muted"
              }`}
            >
              {role === "ALL" ? "全ロール" : role}
            </button>
          ))}

          <div className="h-4 w-px bg-surface-hover mx-1 shrink-0" />

          <select
            value={statusFilter}
            onChange={(e: any) => setStatusFilter(e.target.value)}
            className="bg-surface-subtle border border-border text-foreground-subtle text-xs font-bold rounded-xl px-3 py-1.5 focus:outline-none shrink-0"
          >
            <option value="ALL">全ステータス</option>
            <option value="ACTIVE">アクティブのみ</option>
            <option value="INACTIVE">休止中のみ</option>
          </select>

          <select
            value={sortKey}
            onChange={(e: any) => setSortKey(e.target.value)}
            className="bg-surface-subtle border border-border text-primary-700 dark:text-primary-400 text-xs font-bold rounded-xl px-3 py-1.5 focus:outline-none shrink-0"
          >
            <option value="lastPlayed">⚡ 最近出場した順</option>
            <option value="games">🎮 試合数が多い順</option>
            <option value="name">🔤 名前順</option>
            <option value="rank">🏆 ランク順</option>
          </select>
        </div>
      </div>

      {/* プレイヤーグリッド */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {filteredPlayers.map((player) => {
          const prefs = player.role_preferences || {};
          const primaryRole = normalizeRole(prefs.primary) || prefs.primary || "FILL";
          const secondaryRole = normalizeRole(prefs.secondary) || prefs.secondary || "FILL";
          const hasLaneIcon = ["TOP", "JG", "MID", "ADC", "SUP"].includes(primaryRole);
          const isActive = player.is_active !== false;

          return (
            <Link
              key={player.id || player.name}
              href={`/player/${encodeURIComponent(player.name || player.discord_id)}`}
              className={`bg-surface rounded-2xl p-5 border border-border/90 hover:border-primary-edge transition-all shadow-xs hover:shadow-md flex flex-col justify-between group ${
                !isActive ? "opacity-60 bg-background" : ""
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-primary-50 border border-primary-edge-soft flex items-center justify-center text-primary-700 font-bold text-sm shrink-0 group-hover:scale-105 transition">
                      {hasLaneIcon ? <OfficialLaneIcon role={primaryRole} className="w-[18px] h-[18px]" /> : <User size={18} />}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-black text-foreground truncate group-hover:text-primary-800 transition">
                        {player.name}
                      </h4>
                      <p className="text-[11px] font-mono text-muted-strong truncate">
                        {player.ign || "Riot ID未連携"}
                      </p>
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1 text-[10px] font-black text-primary-800 bg-primary-100/70 border border-primary-edge-soft/80 px-2 py-0.5 rounded-lg shrink-0" title={player.highest_rank && player.highest_rank !== "UNRANKED" ? `Riot公式最高ランク: ${player.highest_rank}` : "ランクなし"}>
                    {player.highest_rank && player.highest_rank !== "UNRANKED" ? player.highest_rank : "ランクなし"}
                  </span>
                </div>

                {/* レーン希望バッジ */}
                <div className="flex items-center justify-between gap-1.5 text-[11px] font-bold">
                  <div className="flex items-center gap-1 flex-wrap">
                    <span className="text-muted-strong">希望:</span>
                    <LaneBadge
                      role={primaryRole}
                      className="px-2 py-0.5 rounded-md bg-surface-subtle text-foreground-soft font-mono"
                      iconClassName="w-3 h-3"
                    />
                    {secondaryRole !== "FILL" && (
                      <LaneBadge
                        role={secondaryRole}
                        prefix="/ "
                        className="px-2 py-0.5 rounded-md bg-background text-muted font-mono"
                        iconClassName="w-3 h-3"
                      />
                    )}
                  </div>
                  <span className="text-[10px] font-mono font-bold text-muted-strong">
                    {player.total_games > 0 ? `${player.total_games}戦` : '未出場'}
                  </span>
                </div>

                {/* 最終出場日 */}
                <div className="flex items-center justify-between text-[10px] text-muted border-t border-border/40 pt-1.5">
                  <span className="text-faint">最終出場:</span>
                  <span className="font-medium">
                    {player.days_since_last_match === 0
                      ? '🔥 今日'
                      : player.days_since_last_match !== null
                        ? `${player.days_since_last_match}日前`
                        : '未記録'}
                  </span>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-surface-subtle flex items-center justify-between text-[11px] text-muted-strong font-medium">
                <span>選手カルテを見る</span>
                <span className="text-primary-600 font-black group-hover:translate-x-1 transition">→</span>
              </div>
            </Link>
          );
        })}
      </div>

      {filteredPlayers.length === 0 && !loadError && (
        <div className="text-center py-12 bg-surface rounded-2xl border border-border text-muted-strong text-xs font-bold">
          該当するプレイヤーが見つかりませんでした。
        </div>
      )}
    </div>
  );
}
