"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpDown, RefreshCw, Shield, TrendingUp } from "lucide-react";
import { RankMedalIcon } from "../../../components/RankMedalIcon";
import { Spinner, SkeletonList } from "../../../components/Feedback";
import { LaneBadge } from "../../balancer/_parts/helpers";
import { getKtmRank } from "../../../lib/mmr";
import {
  sortWeeklyMemberStats,
  type WeeklyMemberStat,
  type WeeklySortKey,
} from "../../../lib/weeklyMemberStats";

interface WeeklyStatsResponse {
  periodDays: number;
  generatedAt: string;
  totalMembers: number;
  activeMembers: number;
  members: WeeklyMemberStat[];
}

const PERIOD_OPTIONS = [
  { days: 7, label: "1週間" },
  { days: 14, label: "2週間" },
  { days: 30, label: "1ヶ月" },
  { days: 90, label: "3ヶ月" },
] as const;

type PeriodDays = (typeof PERIOD_OPTIONS)[number]["days"];

export default function WeeklyStatsAdminPage() {
  const [authLoading, setAuthLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<WeeklyStatsResponse | null>(null);
  const [sortBy, setSortBy] = useState<WeeklySortKey>("mmr_delta_desc");
  const [periodDays, setPeriodDays] = useState<PeriodDays>(7);

  useEffect(() => {
    fetch("/api/auth/verify", { method: "POST", credentials: "include" })
      .then((res) => setIsAdmin(res.ok))
      .catch(() => setIsAdmin(false))
      .finally(() => setAuthLoading(false));
  }, []);

  const fetchWeeklyStats = async (targetDays: PeriodDays = periodDays) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/weekly-stats?days=${targetDays}`, {
        credentials: "include",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const json: WeeklyStatsResponse = await res.json();
      setData(json);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "データの取得に失敗しました");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading && isAdmin) {
      fetchWeeklyStats(periodDays);
    }
  }, [authLoading, isAdmin, periodDays]);

  const sortedMembers = useMemo(() => {
    if (!data?.members) return [];
    return sortWeeklyMemberStats(
      data.members.filter((m) => m.hasData),
      sortBy
    );
  }, [data, sortBy]);

  if (authLoading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-10 space-y-4">
        <Spinner label="管理者権限を確認中..." description="セッション情報を検証しています" className="py-8" />
        <SkeletonList rows={4} />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 gap-4 text-center">
        <Shield className="w-10 h-10 text-danger-500" />
        <h1 className="text-xl font-bold">管理者権限が必要です</h1>
        <p className="text-sm text-foreground-muted">
          このページを閲覧するには管理者としてログインしてください。
        </p>
        <Link
          href="/login"
          className="px-4 py-2 rounded-lg bg-primary-600 text-white text-sm font-medium hover:bg-primary-700"
        >
          ログインページへ
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/ktm-admin"
            className="inline-flex items-center gap-1.5 text-xs text-foreground-muted hover:text-foreground"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            管理ダッシュボードへ戻る
          </Link>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <TrendingUp className="w-6 h-6 text-primary-500" />
            直近{data?.periodDays ?? periodDays}日間のメンバー成績・MMR増減
          </h1>
          {data && (
            <p className="text-xs text-foreground-muted">
              対象メンバー: {sortedMembers.length}名（直近{data.periodDays}日間の出場あり）
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                onClick={() => setPeriodDays(opt.days)}
                disabled={loading}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors disabled:opacity-50 ${
                  periodDays === opt.days
                    ? "bg-primary-600 text-white"
                    : "text-foreground-muted hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="inline-flex rounded-lg border border-border bg-surface p-0.5">
            <button
              type="button"
              onClick={() => setSortBy("mmr_delta_desc")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1 transition-colors ${
                sortBy === "mmr_delta_desc"
                  ? "bg-primary-600 text-white"
                  : "text-foreground-muted hover:text-foreground"
              }`}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              MMR増減の大きい順
            </button>
            <button
              type="button"
              onClick={() => setSortBy("games_desc")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1 transition-colors ${
                sortBy === "games_desc"
                  ? "bg-primary-600 text-white"
                  : "text-foreground-muted hover:text-foreground"
              }`}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              試合数の多い順
            </button>
          </div>

          <button
            type="button"
            onClick={() => fetchWeeklyStats(periodDays)}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium hover:bg-surface-hover flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            更新
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-danger-500/40 bg-danger-500/10 text-danger-600 text-sm">
          {error}
        </div>
      )}

      {/* スマホ用カード表示 */}
      <div className="md:hidden space-y-3">
        {loading && !data ? (
          <div className="space-y-3">
            <Spinner label="週間成績を集計中..." description="直近の試合結果とMMR増減を取得しています" className="py-6" />
            <SkeletonList rows={5} />
          </div>
        ) : sortedMembers.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface py-8 text-center text-foreground-muted text-sm">
            メンバーが見つかりません
          </div>
        ) : (
          sortedMembers.map((m) => {
            const rankInfo = m.currentMmr !== null ? getKtmRank(m.currentMmr) : null;
            const tier = rankInfo?.name ?? "UNRANKED";
            const deltaClass =
              m.mmrDelta === null
                ? "text-foreground-muted"
                : m.mmrDelta > 0
                ? "text-success-600 font-bold"
                : m.mmrDelta < 0
                ? "text-danger-600 font-bold"
                : "text-foreground-muted";
            return (
              <div key={m.discordId || m.name} className="rounded-xl border border-border bg-surface p-4 space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-bold text-sm truncate">{m.name}</span>
                    {!m.isActive && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-black/10 text-foreground-muted border border-border whitespace-nowrap shrink-0">
                        非アクティブ
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <RankMedalIcon rank={tier} size={20} />
                    {m.mainLane && <LaneBadge role={m.mainLane} />}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs bg-surface-subtle rounded-lg p-2.5 border border-border/60">
                  <div>
                    <div className="text-foreground-muted">試合 / 勝敗</div>
                    <div className="font-mono font-bold mt-0.5">
                      {m.hasData ? `${m.games}戦 (${m.wins}勝${m.losses}敗)` : "-"}
                    </div>
                  </div>
                  <div>
                    <div className="text-foreground-muted">勝率</div>
                    <div className="font-mono font-bold mt-0.5">
                      {m.hasData && m.winRate !== null ? `${m.winRate}%` : "-"}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-foreground-muted">MMR増減</div>
                    <div className={`font-mono mt-0.5 ${deltaClass}`}>
                      {m.hasData && m.mmrDelta !== null ? (m.mmrDelta > 0 ? `+${m.mmrDelta}` : m.mmrDelta) : "-"}
                      {m.currentMmr !== null && <span className="text-[11px] text-foreground-muted ml-1">({m.currentMmr})</span>}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* デスクトップ用テーブル（見出し行固定） */}
      <div className="hidden md:block rounded-xl border border-border bg-surface overflow-auto max-h-[75vh]">
        <table className="w-full text-sm text-left">
          <thead className="border-b border-border bg-surface-subtle text-xs text-foreground-muted sticky top-0 z-10 shadow-2xs">
            <tr>
              <th className="py-3 px-4 font-medium">メンバー</th>
              <th className="py-3 px-3 font-medium">ランク / レーン</th>
              <th className="py-3 px-3 font-medium text-right">試合数</th>
              <th className="py-3 px-3 font-medium text-right">勝敗</th>
              <th className="py-3 px-3 font-medium text-right">勝率</th>
              <th className="py-3 px-4 font-medium text-right">MMR増減 / 現在MMR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {loading && !data ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-foreground-muted">
                  直近の試合結果とMMR増減を集計中...
                </td>
              </tr>
            ) : sortedMembers.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-foreground-muted">
                  メンバーが見つかりません
                </td>
              </tr>
            ) : (
              sortedMembers.map((m) => {
                const rankInfo = m.currentMmr !== null ? getKtmRank(m.currentMmr) : null;
                const tier = rankInfo?.name ?? "UNRANKED";
                const deltaClass =
                  m.mmrDelta === null
                    ? "text-foreground-muted"
                    : m.mmrDelta > 0
                    ? "text-success-600 font-bold"
                    : m.mmrDelta < 0
                    ? "text-danger-600 font-bold"
                    : "text-foreground-muted";

                return (
                  <tr key={m.discordId || m.name} className="hover:bg-black/[0.02]">
                    <td className="py-3 px-4 font-medium">
                      <div className="flex items-center gap-2">
                        <span>{m.name}</span>
                        {!m.isActive && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-black/10 text-foreground-muted border border-border">
                            非アクティブ
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2">
                        <RankMedalIcon rank={tier} size={20} />
                        {m.mainLane ? (
                          <LaneBadge role={m.mainLane} />
                        ) : (
                          <span className="text-xs text-foreground-muted">データなし</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono">
                      {m.hasData ? `${m.games}戦` : "データなし"}
                    </td>
                    <td className="py-3 px-3 text-right font-mono">
                      {m.hasData && m.wins !== null && m.losses !== null
                        ? `${m.wins}勝 ${m.losses}敗`
                        : "データなし"}
                    </td>
                    <td className="py-3 px-3 text-right font-mono">
                      {m.hasData && m.winRate !== null ? `${m.winRate}%` : "データなし"}
                    </td>
                    <td className="py-3 px-4 text-right font-mono">
                      {m.hasData && m.mmrDelta !== null ? (
                        <div className="inline-flex flex-col items-end">
                          <span className={deltaClass}>
                            {m.mmrDelta > 0 ? `+${m.mmrDelta}` : m.mmrDelta}
                          </span>
                          <span className="text-[11px] text-foreground-muted">
                            {m.currentMmr !== null ? `現在 ${m.currentMmr}` : "現在MMRなし"}
                          </span>
                        </div>
                      ) : (
                        <span className="text-foreground-muted">
                          {m.currentMmr !== null ? `現在 ${m.currentMmr}` : "データなし"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
