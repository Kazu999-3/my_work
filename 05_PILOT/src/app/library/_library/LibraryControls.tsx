"use client";

import type React from "react";
import type { LibraryCategory, LibrarySort, LibraryLane } from "./types";
import { Search, Swords } from "lucide-react";

// 件数はすべて3桁区切りで統一表示する（例: 4,841）
const fmtCount = (n: number, loading = false) => (loading && n === 0 ? '—' : n.toLocaleString('ja-JP'));

const LANES: { key: LibraryLane; label: string; icon: string }[] = [
  { key: 'ALL', label: '全レーン', icon: '🌐' },
  { key: 'TOP', label: 'TOP', icon: '⚔️' },
  { key: 'JG', label: 'JG', icon: '🌲' },
  { key: 'MID', label: 'MID', icon: '⚡' },
  { key: 'ADC', label: 'ADC', icon: '🏹' },
  { key: 'SUP', label: 'SUP', icon: '🛡️' },
  { key: 'COMMON', label: '共通マクロ', icon: '🧭' },
];

// カテゴリ切り替え（LoL戦術 / 一般攻略メモ）・レーン切り替え・対面フィルター・検索・チャンネル絞り込み・並び替え
export default function LibraryControls({
  activeCategory,
  counts,
  search,
  setSearch,
  totalCount,
  loading,
  channels,
  selectedChannel,
  selectedSort,
  selectedLane,
  matchupOnly,
  laneCounts,
  onCategoryChange,
  onSearchSubmit,
  onChannelChange,
  onSortChange,
  onLaneChange,
  onMatchupToggle,
}: {
  activeCategory: LibraryCategory;
  counts: { lol: number; general: number; all: number };
  search: string;
  setSearch: (v: string) => void;
  totalCount: number;
  loading?: boolean;
  channels: { name: string; count: number }[];
  selectedChannel: string;
  selectedSort: LibrarySort;
  selectedLane: LibraryLane;
  matchupOnly: boolean;
  laneCounts: Record<string, number>;
  onCategoryChange: (c: LibraryCategory) => void;
  onSearchSubmit: (e: React.FormEvent) => void;
  onChannelChange: (c: string) => void;
  onSortChange: (s: LibrarySort) => void;
  onLaneChange: (l: LibraryLane) => void;
  onMatchupToggle: (v: boolean) => void;
}) {
  return (
    <>
        {/* 🧭 カテゴリ切り替えタブ (LoL戦術 vs 一般・AI攻略メモ) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-zinc-800/80 pb-3">
          <div className="flex items-center gap-1.5 p-1 bg-zinc-900 rounded-xl border border-zinc-800 w-fit">
            <button
              onClick={() => onCategoryChange('lol')}
              className={`flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-xs font-black transition cursor-pointer whitespace-nowrap ${
                activeCategory === 'lol'
                  ? 'bg-amber-500 text-zinc-950 shadow-md scale-102'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              <span>🎮 LoL戦術保管</span>
              {counts.lol > 0 && (
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  activeCategory === 'lol' ? 'bg-zinc-950/20 text-zinc-950' : 'bg-zinc-800 text-amber-300'
                }`}>
                  {fmtCount(counts.lol, loading)}
                </span>
              )}
            </button>

            <button
              onClick={() => onCategoryChange('general')}
              className={`flex items-center gap-2 px-3 sm:px-4 py-2 rounded-lg text-xs font-black transition cursor-pointer whitespace-nowrap ${
                activeCategory === 'general'
                  ? 'bg-amber-600 text-white shadow-md scale-102'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              <span>💡 AI・一般攻略メモ</span>
              {counts.general > 0 && (
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  activeCategory === 'general' ? 'bg-amber-950 text-amber-200' : 'bg-zinc-800 text-zinc-300'
                }`}>
                  {fmtCount(counts.general, loading)}
                </span>
              )}
            </button>
          </div>

          <div className="text-xs text-zinc-400 font-bold px-1">
            {activeCategory === 'lol' ? (
              <span className="text-emerald-400 flex items-center gap-1">
                ✓ 全てチャンピオン辞典またはレーンガイドに直結済み
              </span>
            ) : (
              <span className="text-amber-300">
                過去のAI開発・ChatGPT・note制作メモ（独立退避エリア）
              </span>
            )}
          </div>
        </div>

        {/* 検索バー ＆ カウンター */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-zinc-900/90 p-2.5 rounded-2xl border border-zinc-800 shadow-sm">
          <form onSubmit={onSearchSubmit} className="relative w-full sm:w-96 flex gap-2">
            <div className="relative flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                aria-label="攻略メモ検索（タイトル・本文）"
                placeholder="記事検索（タイトル・本文）"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-amber-500/60"
              />
            </div>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs transition cursor-pointer"
            >
              検索
            </button>
          </form>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="text-xs text-zinc-400 font-bold px-1">
              {loading ? (
                <span className="text-zinc-400">検索中...</span>
              ) : (
                <>絞り込み後の表示対象 <strong className="text-amber-400">{fmtCount(totalCount, loading)}</strong> 件</>
              )}
            </div>
          </div>
        </div>

        {/* 🗺️ レーン別割り振り ＆ ⚔️ 対面記事フィルター（LoL戦術時のみ表示） */}
        {activeCategory === 'lol' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-zinc-900/60 p-2 rounded-2xl border border-zinc-800/80">
            {/* レーンピルタブ */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {LANES.map((lane) => {
                const count = laneCounts[lane.key] ?? 0;
                const isSelected = selectedLane === lane.key;
                return (
                  <button
                    key={lane.key}
                    type="button"
                    onClick={() => onLaneChange(lane.key)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500 text-zinc-950 font-black shadow-sm'
                        : 'bg-zinc-950 text-zinc-300 hover:text-white hover:bg-zinc-800 border border-zinc-800'
                    }`}
                  >
                    <span>{lane.icon}</span>
                    <span>{lane.label}</span>
                    {count > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                          isSelected ? 'bg-zinc-950/20 text-zinc-950' : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {fmtCount(count, loading)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* ⚔️ 対面記事（VS）のみトグル */}
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
              <button
                type="button"
                onClick={() => onMatchupToggle(!matchupOnly)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
                  matchupOnly
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/50 shadow-sm'
                    : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                }`}
              >
                <Swords size={13} className={matchupOnly ? 'text-rose-400' : 'text-zinc-500'} />
                <span>対面(VS)記事のみ</span>
                {laneCounts.MATCHUP > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                      matchupOnly ? 'bg-rose-500/30 text-rose-200' : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {fmtCount(laneCounts.MATCHUP, loading)}
                  </span>
                )}
              </button>
            </div>
          </div>
        )}

        {/* 📺 チャンネル絞り込み ＆ ⇅ ソートバー */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 bg-zinc-950/80 p-2.5 rounded-2xl border border-zinc-800/80 shadow-xs">
          {/* 📺 チャンネルセレクター */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
            <span className="text-xs font-bold text-zinc-400 shrink-0 flex items-center gap-1">
              <span>📺</span>
              <span>チャンネル:</span>
            </span>
            <select
              value={selectedChannel}
              onChange={(e) => onChannelChange(e.target.value)}
              className="bg-zinc-900 text-zinc-200 border border-zinc-700/80 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none focus:border-amber-500/80 max-w-64 cursor-pointer"
            >
              <option value="">全チャンネル ({fmtCount(laneCounts.ALL ?? totalCount, loading)}件)</option>
              {channels.map((ch) => (
                <option key={ch.name} value={ch.name}>
                  {ch.name} ({fmtCount(ch.count, loading)}件)
                </option>
              ))}
            </select>
            {selectedChannel && (
              <button
                onClick={() => onChannelChange("")}
                className="text-[11px] text-zinc-400 hover:text-rose-400 px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-800 transition cursor-pointer"
                title="チャンネル絞り込み解除"
              >
                ✕ 解除
              </button>
            )}
          </div>

          {/* ⇅ ソートセレクター */}
          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
            <span className="text-xs font-bold text-zinc-400 flex items-center gap-1">
              <span>⇅</span>
              <span>並び替え:</span>
            </span>
            <select
              value={selectedSort}
              onChange={(e) => onSortChange(e.target.value as LibrarySort)}
              className="bg-zinc-900 text-zinc-200 border border-zinc-700/80 rounded-xl px-3 py-1.5 text-xs font-bold focus:outline-none focus:border-amber-500/80 cursor-pointer"
            >
              <option value="date_desc">📅 取り込み順 (最新)</option>
              <option value="published_desc">📺 動画公開順 (最新)</option>
              <option value="volume_desc">📚 ボリューム順 (文字数)</option>
              <option value="date_asc">⏳ 古い順 (時系列)</option>
              <option value="title_asc">🔤 タイトル順 (五十音)</option>
            </select>
          </div>
        </div>

        {/* 検索・絞り込み・タグの効き方（実コードの検索対象と一致させる） */}
        <div className="text-[10px] text-zinc-500 leading-relaxed px-1 space-y-1">
          <p>
            検索の対象は記事のタイトルと本文で、入力した言葉を含む記事を探します（部分一致）。タグ・チャンネル名・チャンピオン名そのものは検索対象ではないため、チャンピオン名で探す場合はタイトルや本文にその名前が入っている記事だけが当たります。検索は入力中には自動で走らず、「検索」ボタンかEnterキーで実行します。
          </p>
          <p>
            絞り込みは重ねて効きます（カテゴリ＋レーン＋対面(VS)＋チャンネル＋検索語のすべてに当てはまる記事だけ表示）。カテゴリを切り替えると、レーン・チャンネル・対面(VS)の絞り込みはリセットされます（検索語と並び替えは残ります）。通常の初期表示はJGレーンのみのため、他のレーンの記事は「全レーン」に切り替えてください。
          </p>
          <p>
            カード下部の「タグ」は記事に付いた分類ラベル（チャンピオン名やテーマなど）です。タグ自体を押して絞り込む操作はなく、検索対象にも入りませんが、カテゴリ・レーン・対面(VS)の自動判定には使われます。詳細を開くと全タグを確認できます。
          </p>
        </div>

        {/* 件数の定義（数字ごとに母集団が違うため明記） */}
        <p className="text-[10px] text-zinc-500 leading-relaxed px-1">
          件数の見方：カテゴリの数字＝検索キーワードに一致した記事のカテゴリ別件数。レーン・対面(VS)・チャンネルの数字＝選択中カテゴリ内で、レーン／チャンネル／対面の絞り込みを適用する前の件数です（対面(VS)はレーン件数と重複して数えます。「全レーン」「全チャンネル」は選択中カテゴリ内の総数で、全カテゴリの総数ではありません）。
          「絞り込み後の表示対象」＝カテゴリ・レーン・チャンネル・対面・検索のすべてを適用した後の件数で、一覧は20件ずつ読み込みます。
        </p>
    </>
  );
}
