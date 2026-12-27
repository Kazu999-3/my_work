"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw, Search, Shield, TrendingUp, X } from "lucide-react";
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
  const [nameQuery, setNameQuery] = useState("");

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

  const periodLabel =
    PERIOD_OPTIONS.find((opt) => opt.days === periodDays)?.label ?? `${periodDays}日間`;
  const trimmedQuery = nameQuery.trim().toLowerCase();

  // 期間内の出場者（名前検索の分母）と、検索・並び替え後の表示対象を分ける
  const periodMembers = useMemo(
    () => (data?.members ?? []).filter((m) => m.hasData),
    [data]
  );
  const sortedMembers = useMemo(() => {
    const filtered = trimmedQuery
      ? periodMembers.filter((m) => m.name.toLowerCase().includes(trimmedQuery))
      : periodMembers;
    return sortWeeklyMemberStats(filtered, sortBy);
  }, [periodMembers, sortBy, trimmedQuery]);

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
            直近{periodLabel}（{periodDays}日間）のメンバー成績・MMR増減
          </h1>
          {data && (
            <p className="text-xs text-foreground-muted">
              {trimmedQuery
                ? `「${nameQuery.trim()}」の検索結果: ${sortedMembers.length}名（直近${periodLabel}の出場者${periodMembers.length}名中）`
                : `対象メンバー: ${sortedMembers.length}名（直近${periodLabel}の出場あり）`}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          {/* 期間切替: 下線タブ */}
          <div>
            <span className="block text-[11px] font-medium text-foreground-muted mb-1">集計期間</span>
            <div role="tablist" aria-label="集計期間" className="flex border-b border-border">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  role="tab"
                  aria-selected={periodDays === opt.days}
                  onClick={() => setPeriodDays(opt.days)}
                  disabled={loading}
                  className={`px-3 py-1.5 -mb-px text-xs font-medium border-b-2 transition-colors disabled:opacity-50 ${
                    periodDays === opt.days
                      ? "border-primary-600 text-primary-600 font-bold"
                      : "border-transparent text-foreground-muted hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 並び替え: プルダウン（期間タブとデザインを分離） */}
          <label className="block">
            <span className="block text-[11px] font-medium text-foreground-muted mb-1">並び替え</span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as WeeklySortKey)}
              className="px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-foreground focus:outline-none focus:border-primary-500 cursor-pointer"
            >
              <option value="mmr_delta_desc">MMR増減の大きい順</option>
              <option value="games_desc">試合数の多い順</option>
            </select>
          </label>

          {/* 名前検索 */}
          <label className="block">
            <span className="block text-[11px] font-medium text-foreground-muted mb-1">名前検索</span>
            <span className="relative block">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-foreground-muted pointer-events-none" />
              <input
                type="search"
                value={nameQuery}
                onChange={(e) => setNameQuery(e.target.value)}
                placeholder="メンバー名で絞り込み"
                aria-label="メンバー名で検索"
                className="w-44 pl-8 pr-7 py-1.5 rounded-lg border border-border bg-surface text-xs text-foreground placeholder:text-foreground-muted focus:outline-none focus:border-primary-500"
              />
              {nameQuery && (
                <button
                  type="button"
                  onClick={() => setNameQuery("")}
                  aria-label="名前検索をクリア"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-foreground-muted hover:text-foreground"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </span>
          </label>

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

      {/* 用語・並び順の凡例（titleツールチップはスマホで読めないため画面内に明記） */}
      <div className="rounded-xl border border-border bg-surface-subtle px-4 py-3 text-xs leading-relaxed text-foreground-muted space-y-1">
        <p>
          <span className="font-bold text-foreground">読み方：</span>
          メンバー名を押すと選手カルテへ移動します。
        </p>
        <ul className="list-disc pl-5 space-y-0.5">
          <li>
            <span className="font-bold text-foreground">「非アクティブ」バッジ</span>
            ＝名簿のActive（参加中）チェック（is_active）が外れているメンバーです。期間内に出場があればこの一覧にも表示されます。
          </li>
          <li>
            <span className="font-bold text-foreground">「現在MMR」</span>
            ＝名簿に登録されている現在のMMR値（ktm_players.mmr）です。期間内の増減とは別に、いまの値を表示しています。
          </li>
          <li>
            <span className="font-bold text-foreground">並び替え「MMR増減の大きい順」</span>
            ＝プラスの大きい順です。絶対値の順ではないため、マイナス幅が大きいメンバーは下の方に並びます。
          </li>
        </ul>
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
            <Spinner label="期間別成績を集計中..." description="選択した期間の試合結果とMMR増減を取得しています" className="py-6" />
            <SkeletonList rows={5} />
          </div>
        ) : sortedMembers.length === 0 ? (
          <div className="rounded-xl border border-border bg-surface py-8 text-center text-foreground-muted text-sm">
            {trimmedQuery
              ? `「${nameQuery.trim()}」に一致するメンバーが見つかりません`
              : "メンバーが見つかりません"}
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
                    <Link
                      href={`/player/${encodeURIComponent(m.name)}`}
                      title={`${m.name} の選手カルテを見る`}
                      className="font-bold text-sm truncate min-w-0 hover:underline hover:text-primary-600"
                    >
                      {m.name}
                    </Link>
                    {!m.isActive && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-black/10 text-foreground-muted border border-border whitespace-nowrap shrink-0" title="名簿のActive（参加中）チェックが外れているメンバー">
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
                      {m.currentMmr !== null && <span className="text-[11px] text-foreground-muted ml-1">(現在{m.currentMmr})</span>}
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
                  選択した期間の試合結果とMMR増減を集計中...
                </td>
              </tr>
            ) : sortedMembers.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-foreground-muted">
                  {trimmedQuery
                    ? `「${nameQuery.trim()}」に一致するメンバーが見つかりません`
                    : "メンバーが見つかりません"}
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
                        <Link
                          href={`/player/${encodeURIComponent(m.name)}`}
                          title={`${m.name} の選手カルテを見る`}
                          className="hover:underline hover:text-primary-600"
                        >
                          {m.name}
                        </Link>
                        {!m.isActive && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-black/10 text-foreground-muted border border-border" title="名簿のActive（参加中）チェックが外れているメンバー">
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
