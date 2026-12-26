"use client";

import React from "react";
import Link from "next/link";
import { getChampIcon } from "@/lib/ddragonClient";
import { Search, Star, Target, X } from "lucide-react";
import type { ChampionSummary, ChampSort } from "./types";
import { formatChampionEnglishName, lookupLaneMetaEntry } from "./champDisplayHelper";
import { getWinRateTextClass, formatWinRate, TIER_COLOR_LEGEND } from "@/lib/winRateStyle";

// 👑 チャンピオン一覧（検索・フィルター・カードグリッド）
// 2026-10-07: app/page.tsx（2,840行）から分割。表示内容・動作は分割前と同じ。状態は page.tsx が持ち、ここは props で受け取って描画するだけ。
export default function ChampionListView({ search, setSearch, roleFilter, setRoleFilter, showFavoritesOnly, setShowFavoritesOnly, favorites, champSort, setChampSort, showMatchupPicker, setShowMatchupPicker, setIsLaneModalOpen, setFocusedLaneChampId, laneMeta, toggleFavorite, filteredChampions, selectChampion }: {
  search: string;
  setSearch: (v: string) => void;
  roleFilter: string;
  setRoleFilter: (v: string) => void;
  showFavoritesOnly: boolean;
  setShowFavoritesOnly: (v: boolean) => void;
  favorites: string[];
  champSort: ChampSort;
  setChampSort: (v: ChampSort) => void;
  showMatchupPicker: boolean;
  setShowMatchupPicker: (v: boolean) => void;
  setIsLaneModalOpen: (v: boolean) => void;
  setFocusedLaneChampId: (v: string | undefined) => void;
  laneMeta: any;
  toggleFavorite: (champId: string, e?: React.MouseEvent) => void;
  filteredChampions: ChampionSummary[];
  selectChampion: (id: string) => void;
}) {
  // 絞り込みチップは用途別に整理する: 常時表示は「探す（検索）＋レーンで絞る」だけにし、
  // 「表示オプション（お気に入りのみ・並び替え）」は折りたたむ。隠れている有効設定は
  // トグルのラベル側に要約表示して、絞り込み中であることが見えなくならないようにする。
  const [showDisplayOptions, setShowDisplayOptions] = React.useState(false);
  const sortLabel: Record<string, string> = {
    tier: "ティア順",
    win_rate: "勝率順",
    name_ja: "名前順",
    name_en: "英語名順",
    knowledge: "知見数順",
  };
  const activeDisplaySummary = [
    showFavoritesOnly ? "お気に入りのみ" : null,
    champSort !== "tier" ? sortLabel[champSort] || champSort : null,
  ].filter(Boolean).join("・");

  // 統計（ティア・勝率）の出典・対象期間・母数。laneMeta（Lolalytics由来データ）の
  // メタ情報からそのまま表示し、コードから確認できない項目は推測せず「未確認」と書く。
  const statsSource = laneMeta?.source ? String(laneMeta.source) : "出典未確認";
  const statsPeriodRaw = laneMeta?.period ? String(laneMeta.period) : "";
  const statsPeriod =
    statsPeriodRaw === "Past 30 Days (Emerald+ Global Ranked)"
      ? "過去30日・Emerald+（エメラルド以上）・全世界ランク戦"
      : statsPeriodRaw || "期間未確認";
  const statsFetchedAt = laneMeta?.fetchedAt ? String(laneMeta.fetchedAt).slice(0, 10) : "";
  const statsTotalEntries =
    typeof laneMeta?.totalEntries === "number" ? laneMeta.totalEntries : null;

  return (
          <div className="space-y-3">
            {/* 一覧ヘッダー（SPEC 71-40: 説明文は上のページ案内に一本化し、ここは見出しと
                パッチ表示だけにする。ティア対応・鮮度注記は下の出典折りたたみへ集約） */}
            <div className="px-1 flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-lg sm:text-xl font-black text-white">👑 チャンピオン辞典</h1>
              {laneMeta?.patch && (
                <span className="text-[11px] font-mono font-bold text-amber-300 bg-zinc-900/80 border border-zinc-800 rounded-xl px-2.5 py-1">
                  {/^\d+$/.test(String(laneMeta.patch).trim())
                    ? `過去${String(laneMeta.patch).trim()}日集計`
                    : `現行パッチ ${String(laneMeta.patch).replace(/^1(\d)\./, "2$1.")}`}
                </span>
              )}
            </div>

            {/* 検索 ＆ フィルターバー（用途別: 探す／レーンで絞る は常時表示、
                表示オプション（お気に入りのみ・並び替え）は折りたたみ） */}
            <div className="bg-zinc-900/90 p-2.5 rounded-2xl border border-zinc-800 shadow-sm space-y-2">
              <div className="flex flex-col xl:flex-row xl:items-center gap-2.5">
                {/* 探す: 名前検索 */}
                <div className="relative w-full xl:w-80 shrink-0">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    aria-label="チャンピオン検索"
                    placeholder="チャンピオン検索 (日本語 / 英語 / 略称: tf, mf, ww...)"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-amber-500/60 transition"
                  />
                  {search && (
                    <button
                      onClick={() => setSearch("")}
                      aria-label="検索ワードをクリア"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {/* レーンで絞る: ロールチップ */}
                <div className="flex items-center gap-2 overflow-x-auto">
                  <span className="text-[11px] font-bold text-zinc-400 whitespace-nowrap shrink-0">レーン:</span>
                  <div className="flex items-center gap-1 p-1 bg-zinc-950 rounded-xl border border-zinc-800" role="group" aria-label="レーンで絞り込み">
                    {["ALL", "TOP", "JG", "MID", "BOT", "SUP"].map((r) => (
                      <button
                        key={r}
                        onClick={() => setRoleFilter(r)}
                        aria-pressed={roleFilter === r}
                        className={`px-3 py-1 rounded-lg text-xs font-black transition cursor-pointer whitespace-nowrap ${
                          roleFilter === r
                            ? "bg-amber-500 text-zinc-950 shadow-sm font-black"
                            : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/80"
                        }`}
                      >
                        {r === "ALL" ? "すべて" : r}
                      </button>
                    ))}
                  </div>

                  {/* 表示オプションの開閉（有効設定はラベルに要約表示） */}
                  <button
                    type="button"
                    onClick={() => setShowDisplayOptions(!showDisplayOptions)}
                    aria-expanded={showDisplayOptions}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold border border-zinc-700 bg-zinc-950 text-zinc-300 hover:text-white transition cursor-pointer whitespace-nowrap shrink-0"
                    title="お気に入りのみ表示・並び替えの設定を開閉"
                  >
                    表示オプション{activeDisplaySummary ? `（${activeDisplaySummary}）` : ""} {showDisplayOptions ? "▲" : "▼"}
                  </button>
                </div>

                {/* SPEC 71-39: 対面チェッカーの入口を一覧側にも置く（閉じるボタンはチェッカー内にもある） */}
                <button
                  type="button"
                  onClick={() => setShowMatchupPicker(!showMatchupPicker)}
                  aria-expanded={showMatchupPicker}
                  className={`flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl text-xs font-black border transition cursor-pointer shrink-0 self-start xl:self-auto xl:ml-auto ${
                    showMatchupPicker
                      ? "bg-rose-500 text-white border-rose-400"
                      : "bg-rose-950/40 text-rose-300 border-rose-800/60 hover:bg-rose-900/50"
                  }`}
                  title="相手JGを選択してカウンター候補を逆引き"
                >
                  <Target size={13} />
                  <span>🎯 対面チェッカー{showMatchupPicker ? "を閉じる" : "を開く"}</span>
                </button>
              </div>

              {/* 表示オプション（折りたたみ）: お気に入りのみ ＋ 並び替え */}
              {showDisplayOptions && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/80">
                  <button
                    onClick={() => setShowFavoritesOnly(!showFavoritesOnly)}
                    aria-pressed={showFavoritesOnly}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer shrink-0 ${
                      showFavoritesOnly
                        ? "bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-sm"
                        : "bg-zinc-950 text-zinc-300 border-zinc-800 hover:text-white"
                    }`}
                    title="お気に入りのみ表示"
                  >
                    <Star size={14} fill={showFavoritesOnly ? "currentColor" : "none"} className={showFavoritesOnly ? "text-amber-400" : ""} />
                    <span>お気に入りのみ</span>
                    {favorites.length > 0 && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 font-mono text-zinc-200">
                        {favorites.length}
                      </span>
                    )}
                  </button>

                  <div className="flex items-center gap-1.5 px-2 py-1 bg-zinc-950 rounded-xl border border-zinc-700/80 shrink-0">
                    <span className="text-[11px] font-bold text-zinc-300 whitespace-nowrap">並び替え:</span>
                    <select
                      aria-label="並び替え"
                      value={champSort}
                      onChange={(e) => setChampSort(e.target.value as any)}
                      className="bg-zinc-900 text-amber-300 border border-zinc-700 rounded-lg px-2.5 py-1 text-xs font-black focus:outline-none focus:border-amber-500 cursor-pointer"
                    >
                      <option value="tier">ティア順（お気に入り優先）</option>
                      <option value="win_rate">勝率順</option>
                      <option value="name_ja">名前順（五十音）</option>
                      <option value="name_en">英語名（A-Z）</option>
                      <option value="knowledge">知見数順</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* 一覧カウンター ＆ 色・アイコン凡例（SPEC 71-42: スマホ幅でも凡例を隠さない） */}
            <div className="flex items-center justify-between text-[11px] text-zinc-400 px-1 flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span>
                  表示 <strong className="text-zinc-100">{filteredChampions.length}</strong> 体
                </span>
                <span className="text-zinc-600">|</span>
                <span>
                  勝率: <strong className="text-emerald-400">50%以上=緑</strong> / <strong className="text-rose-400">未満=赤</strong>
                </span>
                <span className="text-zinc-600">|</span>
                <span>★ お気に入り / レーン札＝所属レーン（押すと編集） / 🤖 AIコーチへ直行 / <span className="text-amber-400">●</span> 実戦メモあり</span>
              </div>
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-[10px] text-zinc-500">ティア凡例:</span>
                {TIER_COLOR_LEGEND.map((t) => (
                  <span key={t.tier} className={`text-[10px] px-1.5 py-0.5 rounded border font-black ${t.badgeCls}`} title={t.label}>
                    {t.tier} <span className="font-normal opacity-80">{t.label}</span>
                  </span>
                ))}
              </div>
            </div>

            {/* 統計（ティア・勝率）の出典・対象期間・母数・ティア対応・鮮度注記。
                SPEC 71-40: 補足情報は落とさず折りたたみに集約する。確認できない項目は「未確認」と明記する */}
            <details className="group px-1">
              <summary className="flex items-center gap-1.5 min-h-[32px] py-1 text-[11px] font-bold text-zinc-500 hover:text-zinc-300 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                <span>統計の出典・対象期間・母数／ティア対応</span>
                <span className="group-open:hidden">▼</span>
                <span className="hidden group-open:inline">▲</span>
              </summary>
              <div className="pb-1 space-y-0.5 text-[11px] text-zinc-500">
                <p>
                  ティア・勝率の出典: {statsSource} ／ 対象: {statsPeriod}
                  {statsTotalEntries !== null && <> ／ 母数: 全レーン合計{statsTotalEntries.toLocaleString()}件（チャンピオン×レーン）</>}
                  {statsFetchedAt && <> ／ データ取得日: {statsFetchedAt}</>}
                  <span className="text-zinc-600">（各カードの勝率にマウスを合わせると、そのチャンピオンの試合数＝母数が表示されます）</span>
                </p>
                <p>ティア対応: T1=S+・S / T2=A / T3=B / T4=C / T5=D。「試合数不足」は統計の試合数が基準未満のためティア未算出という意味です</p>
                <p>※各詳細画面で辞典の更新パッチ鮮度を確認できます</p>
              </div>
            </details>

            {/* コンパクトなチャンピオンカードグリッド / 0件時 */}
            {filteredChampions.length === 0 ? (
              <div className="py-14 px-4 text-center bg-zinc-900 rounded-2xl border border-zinc-800 space-y-3">
                <p className="text-sm font-black text-zinc-200">
                  条件に一致するチャンピオンが見つかりませんでした（0件）
                </p>
                <p className="text-xs text-zinc-400">
                  検索ワードやロール・お気に入り絞り込みを解除すると全チャンピオンを表示できます。
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setRoleFilter("ALL");
                    setShowFavoritesOnly(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black cursor-pointer transition"
                >
                  絞り込み条件をリセット
                </button>
              </div>
            ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2">
              {filteredChampions.map((c) => {
                const isFav = favorites.includes(c.id);
                const cardRole = roleFilter !== "ALL" ? (roleFilter === "BOT" ? "ADC" : roleFilter) : (c.roles[0] === "BOT" ? "ADC" : c.roles[0] || "TOP");
                let cardMeta = lookupLaneMetaEntry(laneMeta, cardRole, c.id);
                if (!cardMeta && roleFilter === "ALL") {
                  for (const lane of ["TOP", "JG", "MID", "ADC", "SUP"]) {
                    const hit = lookupLaneMetaEntry(laneMeta, lane, c.id);
                    if (hit) {
                      cardMeta = hit;
                      break;
                    }
                  }
                }

                return (
                  <div
                    key={c.id}
                    onClick={() => selectChampion(c.id)}
                    className="group relative rounded-xl bg-zinc-900 border border-zinc-800/80 hover:border-amber-500/50 p-2 flex items-center gap-2.5 transition cursor-pointer hover:shadow-md hover:bg-zinc-850"
                  >
                    {/* コンパクトなアイコン画像 (w-9 h-9) */}
                    <div className="relative w-9 h-9 rounded-lg overflow-hidden border border-zinc-700/80 shrink-0">
                      <img
                        src={getChampIcon(c.id)}
                        alt={c.jpName}
                        className="w-full h-full object-cover group-hover:scale-110 transition duration-200"
                        loading="lazy"
                      />
                      {c.hasBible && (
                        <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-amber-400 ring-1 ring-zinc-950" title="実戦メモあり" />
                      )}
                    </div>

                    {/* チャンピオン情報 */}
                    <div className="min-w-0 flex-1">
                      {/* SPEC 71-42: ★・レーン札・🤖はタップ領域を確保し、押した操作だけが
                          効くようカード選択への伝播を止める（重なりで取り合わない配置にする） */}
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-xs text-zinc-100 truncate group-hover:text-amber-400 transition">
                          {c.jpName}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavorite(c.id, e);
                          }}
                          aria-label={isFav ? `${c.jpName}のお気に入りを解除` : `${c.jpName}をお気に入りに追加`}
                          aria-pressed={isFav}
                          title={isFav ? "お気に入りを解除" : "お気に入りに追加"}
                          className={`relative z-10 min-w-[36px] min-h-[36px] -my-1 -mr-1 flex items-center justify-center rounded-lg hover:bg-zinc-800 transition shrink-0 cursor-pointer ${
                            isFav ? "text-amber-400" : "text-zinc-500 hover:text-zinc-300"
                          }`}
                        >
                          <Star size={16} fill={isFav ? "currentColor" : "none"} />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-1 mt-0.5">
                        {c.jpName.toLowerCase() !== c.id.toLowerCase() ? (
                          <span className="text-[10px] text-zinc-500 font-mono truncate">
                            {formatChampionEnglishName(c.id)}
                          </span>
                        ) : (
                          <span />
                        )}
                        {/* レーン札（SPEC 71-42: タップ領域を確保） */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFocusedLaneChampId(c.id);
                            setIsLaneModalOpen(true);
                          }}
                          aria-label={`${c.jpName}のレーン所属を編集（現在: ${c.roles.join("・") || "TOP"}）`}
                          className="relative z-10 text-[10px] px-2.5 min-h-[28px] rounded-lg bg-zinc-950 text-zinc-300 border border-zinc-800 hover:border-amber-500/50 hover:text-amber-400 transition shrink-0 cursor-pointer flex items-center gap-0.5 font-bold"
                          title={`${c.jpName}のレーン所属を編集`}
                        >
                          <span>{c.roles[0] || "TOP"}</span>
                          {c.roles.length > 1 && (
                            <span className="text-[8px] text-zinc-500">+{c.roles.length - 1}</span>
                          )}
                        </button>
                      </div>

                      {/* Lolalyticsメタ指標 ＆ サブロール ＆ AIコーチ */}
                      <div className="flex items-center justify-between mt-1 pt-1 border-t border-zinc-800/40 text-[9px] gap-1">
                        {cardMeta ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <span
                              className={`px-1 py-0.2 rounded font-black text-[9px] ${
                                cardMeta.tierNum === 0 || cardMeta.tierNum === 1
                                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                                  : cardMeta.tierNum === 2
                                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                  : "bg-zinc-800 text-zinc-400 border border-zinc-700/60"
                              }`}
                              title={`ティア（出典: ${statsSource}／対象: ${statsPeriod}）`}
                            >
                              {cardMeta.tier === "OP" ? "OP" : `T${cardMeta.tierNum}`}
                            </span>
                            <span
                              className={`text-[10px] font-mono font-black ${getWinRateTextClass(cardMeta.winRate)}`}
                              title={`勝率（出典: ${statsSource}／対象: ${statsPeriod}${typeof cardMeta.games === "number" ? `／母数: ${cardMeta.games.toLocaleString()}戦` : "／母数: 未確認"}）`}
                            >
                              {formatWinRate(cardMeta.winRate, 1)}
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 overflow-hidden">
                            <span
                              className="text-[9px] px-1 py-0.5 rounded bg-zinc-900 text-zinc-500 border border-zinc-800 whitespace-nowrap"
                              title="統計の試合数が基準未満のためティア未算出"
                            >
                              試合数不足
                            </span>
                            {c.roles.slice(1).map((r) => (
                              <span key={r} className="text-[8px] px-1 rounded bg-zinc-800/80 text-zinc-400 font-mono">
                                {r}
                              </span>
                            ))}
                          </div>
                        )}
                        <Link
                          href={`/coach?my=${c.id}`}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`${c.jpName}のAI戦術コーチを開く`}
                          className="relative z-10 min-w-[40px] min-h-[32px] px-2 rounded-lg bg-amber-950/70 hover:bg-amber-900 text-amber-300 border border-amber-800/60 font-sans font-bold transition text-[13px] ml-auto flex items-center justify-center shrink-0"
                          title={`${c.jpName}のAI戦術コーチを開く`}
                        >
                          <span>🤖</span>
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            )}
          </div>
  );
}
