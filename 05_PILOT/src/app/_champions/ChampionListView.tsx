"use client";

import React from "react";
import Link from "next/link";
import { getChampIcon } from "@/lib/ddragonClient";
import { Search, Star, Target, X } from "lucide-react";
import type { ChampionSummary, ChampSort } from "./types";
import { formatChampionEnglishName, lookupLaneMetaEntry } from "./champDisplayHelper";
import { getWinRateTextClass, formatWinRate, TIER_COLOR_LEGEND } from "@/lib/winRateStyle";
import { lookupMyChampionWinRate, type MyChampionWinRate } from "@/lib/myChampionStats";

// 👑 チャンピオン一覧（検索・フィルター・カードグリッド）
// 2026-10-07: app/page.tsx（2,840行）から分割。表示内容・動作は分割前と同じ。状態は page.tsx が持ち、ここは props で受け取って描画するだけ。
export default function ChampionListView({ search, setSearch, roleFilter, setRoleFilter, showFavoritesOnly, setShowFavoritesOnly, favorites, champSort, setChampSort, showMatchupPicker, setShowMatchupPicker, setIsLaneModalOpen, setFocusedLaneChampId, laneMeta, myWinRates, toggleFavorite, filteredChampions, selectChampion }: {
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
  myWinRates?: Record<string, MyChampionWinRate>;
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
              <h1 className="text-lg sm:text-xl font-black text-zinc-100">👑 チャンピオン辞典</h1>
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
              {/* SPEC 72-65: 1段目=検索＋対面チェッカー入口、2段目=レーン絞り込み＋表示オプション。
                  検索とレーン絞り込みは常時表示し、段数を3段から2段に減らす */}
              <div className="flex items-center gap-2">
                {/* 探す: 名前検索 */}
                <div className="relative flex-1 min-w-0">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    aria-label="チャンピオン検索"
                    placeholder="チャンピオン検索（日本語・英語・略称）"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full min-h-[40px] pl-8 pr-8 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-amber-500/60 transition"
                  />
                  {search && (
                    <button
                      onClick={() => setSearch("")}
                      aria-label="検索ワードをクリア"
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center text-zinc-500 hover:text-zinc-300"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {/* SPEC 71-39: 対面チェッカーの入口を一覧側にも置く（閉じるボタンはチェッカー内にもある）。
                    SPEC 72-65: 検索と同じ行に置き、ラベルは短くして検索欄の幅を確保する */}
                <button
                  type="button"
                  onClick={() => setShowMatchupPicker(!showMatchupPicker)}
                  aria-expanded={showMatchupPicker}
                  aria-label={showMatchupPicker ? "対面チェッカーを閉じる" : "対面チェッカーを開く"}
                  className={`flex items-center gap-1 px-2.5 min-h-[40px] rounded-xl text-xs font-black border transition cursor-pointer shrink-0 whitespace-nowrap ${
                    showMatchupPicker
                      ? "bg-rose-500 text-white border-rose-400"
                      : "bg-rose-950/40 text-rose-300 border-rose-800/60 hover:bg-rose-900/50"
                  }`}
                  title="相手JGを選択してカウンター候補を逆引き"
                >
                  <Target size={13} />
                  <span>🎯 {showMatchupPicker ? "閉じる" : "対面チェック"}</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                {/* レーンで絞る: ロールチップ（SPEC 72-67: 表示はADCに統一し、絞り込み値BOTは変えない） */}
                <div className="flex flex-1 min-w-0 items-center gap-1 p-1 bg-zinc-950 rounded-xl border border-zinc-800" role="group" aria-label="レーンで絞り込み">
                  {["ALL", "TOP", "JG", "MID", "BOT", "SUP"].map((r) => (
                    <button
                      key={r}
                      onClick={() => setRoleFilter(r)}
                      aria-pressed={roleFilter === r}
                      className={`${r === "ALL" ? "flex-[1.6]" : "flex-1"} min-w-0 px-1 sm:px-3 min-h-[32px] rounded-lg text-[11px] sm:text-xs font-black transition cursor-pointer whitespace-nowrap ${
                        roleFilter === r
                          ? "bg-amber-500 text-zinc-950 shadow-sm font-black"
                          : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/80"
                      }`}
                    >
                      {r === "ALL" ? "すべて" : r === "BOT" ? "ADC" : r}
                    </button>
                  ))}
                </div>

                {/* 表示オプションの開閉（有効設定の要約は下の行に常時表示） */}
                <button
                  type="button"
                  onClick={() => setShowDisplayOptions(!showDisplayOptions)}
                  aria-expanded={showDisplayOptions}
                  className="px-2.5 min-h-[40px] rounded-xl text-xs font-bold border border-zinc-700 bg-zinc-950 text-zinc-300 hover:text-white transition cursor-pointer whitespace-nowrap shrink-0"
                  title="お気に入りのみ表示・並び替えの設定を開閉"
                >
                  表示オプション {showDisplayOptions ? "▲" : "▼"}
                </button>
              </div>

              {/* SPEC 72-65: 折りたたんでいても有効な表示設定が見えるよう要約を維持する
                  （開いている間は設定自体が見えるため要約行は出さない） */}
              {activeDisplaySummary && !showDisplayOptions && (
                <p className="text-[11px] font-bold text-amber-300 px-1">
                  有効な表示設定: {activeDisplaySummary}（「表示オプション」で変更できます）
                </p>
              )}

              {/* 表示オプション（折りたたみ）: お気に入りのみ ＋ 並び替え */}
              {showDisplayOptions && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/80">
                  <button
                    onClick={() => setShowFavoritesOnly(!showFavoritesOnly)}
                    aria-pressed={showFavoritesOnly}
                    className={`flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl text-xs font-bold border transition cursor-pointer shrink-0 ${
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
                      className="bg-zinc-900 text-amber-300 border border-zinc-700 rounded-lg px-2.5 min-h-[32px] text-xs font-black focus:outline-none focus:border-amber-500 cursor-pointer"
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
                  勝率: <strong className="text-emerald-400">50.0%以上=緑</strong> / <strong className="text-rose-400">50.0%未満=赤</strong> / <strong className="text-zinc-400">データなし=灰</strong>
                </span>
                <span className="text-zinc-600">|</span>
                <details className="inline-block">
                  <summary className="cursor-pointer font-bold text-zinc-400 select-none">記号の凡例を開く</summary>
                  <span className="block pt-1">★ お気に入り＝よく使うキャラ（押すと追加／もう一度押すと解除。「よく使うキャラの対策」と「お気に入りのみ」表示に連動） / レーン札＝所属レーン（先頭が主レーン・押すと編集） / 🤖 AIコーチへ直行 / <span className="text-amber-400">●</span> 実戦メモあり</span>
                </details>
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
                <p>ティアの意味: 出典統計でのそのレーン内順位をもとにした強さの目安で、自分の得意度ではありません。カードの表示はT1が最上位でT5が最下位、OPはT1より上の最上位扱いです。凡例との対応は T1=S+とSをまとめた最上位 / T2=A / T3=B / T4=C / T5=D。「試合数不足」は統計の試合数が基準未満のためティア未算出という意味です</p>
                <p>勝率の色分け: 50.0%以上が緑、50.0%未満が赤、データなしが灰色です。色は勝率の数値だけで決まり、母数（試合数）の大きさは色に反映されません</p>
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
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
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

                // SPEC 72-67: レーン表示は統計の有無によらず同じ出し方にする。
                // 主レーン（先頭）を太字、サブロールを薄字でレーン札に常時並べ、
                // BOTは表示だけADCに統一する（保存値・照合は従来どおり）。
                const displayRoles = (c.roles.length > 0 ? c.roles : ["TOP"]).map((r) =>
                  r === "BOT" ? "ADC" : r
                );
                const myStats = lookupMyChampionWinRate(myWinRates, c.id);

                return (
                  <div
                    key={c.id}
                    onClick={() => selectChampion(c.id)}
                    className="group relative rounded-xl bg-zinc-900 border border-zinc-800 hover:border-amber-500/60 p-2.5 transition cursor-pointer hover:shadow-md"
                  >
                    {/* SPEC 72-66: 上段=アイコン＋名前（英語名は薄字で添える）＋★、
                        下段=統計／レーン札／🤖 の2段構成にして、情報は落とさず密度を下げる。
                        ★36px・レーン札28px・🤖40×32pxのタップ領域（SPEC 71-42）は縮めない */}
                    <div className="flex items-center gap-2">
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
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-[13px] leading-tight text-zinc-100 truncate group-hover:text-amber-400 transition">
                          {c.jpName}
                        </div>
                        {c.jpName.toLowerCase() !== c.id.toLowerCase() && (
                          <div className="text-[10px] leading-tight text-zinc-500 font-mono truncate">
                            {formatChampionEnglishName(c.id)}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(c.id, e);
                        }}
                        aria-label={isFav ? `${c.jpName}のお気に入りを解除` : `${c.jpName}をお気に入りに追加`}
                        aria-pressed={isFav}
                        title={isFav ? "★お気に入り（よく使うキャラ）を解除" : "★お気に入り（よく使うキャラ）に追加。「よく使うキャラの対策」画面に連動します"}
                        className={`relative z-10 min-w-[36px] min-h-[36px] -my-1 -mr-1 flex items-center justify-center rounded-lg hover:bg-zinc-800 transition shrink-0 cursor-pointer ${
                          isFav ? "text-amber-400" : "text-zinc-500 hover:text-zinc-300"
                        }`}
                      >
                        <Star size={16} fill={isFav ? "currentColor" : "none"} />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 mt-1.5 pt-1.5 border-t border-zinc-800/40">
                      {cardMeta ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className={`px-1 py-0.5 rounded font-black text-[9px] ${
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
                        <span
                          className="text-[9px] px-1 py-0.5 rounded bg-zinc-900 text-zinc-500 border border-zinc-800 whitespace-nowrap shrink-0"
                          title="統計の試合数が基準未満のためティア未算出"
                        >
                          試合数不足
                        </span>
                      )}

                      {myStats && (
                        <span
                          className={`text-[9px] px-1 py-0.5 rounded border font-mono font-bold whitespace-nowrap shrink-0 ${
                            myStats.winRate >= 50
                              ? "bg-emerald-950/60 text-emerald-300 border-emerald-700/60"
                              : "bg-rose-950/60 text-rose-300 border-rose-700/60"
                          }`}
                          title={`自分のソロQ実測勝率: ${myStats.winRate.toFixed(1)}% (${myStats.wins}勝${myStats.losses}敗 / 直近${myStats.games}戦)`}
                        >
                          自分 {Math.round(myStats.winRate)}%({myStats.wins}/{myStats.games})
                        </span>
                      )}

                      {/* レーン札（主レーン太字＋サブロール薄字、押すと所属を編集） */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFocusedLaneChampId(c.id);
                          setIsLaneModalOpen(true);
                        }}
                        aria-label={`${c.jpName}のレーン所属を編集（現在: ${displayRoles.join("・")}、先頭が主レーン）`}
                        className="relative z-10 text-[10px] px-2 min-h-[28px] rounded-lg bg-zinc-950 border border-zinc-800 hover:border-amber-500/50 transition shrink-0 cursor-pointer flex items-center font-bold whitespace-nowrap"
                        title={`${c.jpName}の所属レーン: ${displayRoles.join("・")}（先頭が主レーン。押すと編集）`}
                      >
                        <span className="text-zinc-100">{displayRoles[0]}</span>
                        {displayRoles.slice(1).map((r) => (
                          <span key={r} className="text-zinc-500 font-normal">/{r}</span>
                        ))}
                      </button>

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
                );
              })}
            </div>
            )}
          </div>
  );
}
