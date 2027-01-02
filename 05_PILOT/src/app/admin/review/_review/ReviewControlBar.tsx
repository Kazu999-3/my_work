'use client';

import React, { useState } from 'react';
import { RefreshCw, Tv, Search, ArrowUpDown, SlidersHorizontal, ChevronDown, ChevronUp, Zap, Archive, Scissors, Trash2, LayoutList, Layers } from 'lucide-react';
import { LANE_OPTIONS, type LaneKey } from './types';

// 種別タブ・チャンネル・並び替え・検索・レーン絞り込み・件数
export default function ReviewControlBar({ type, setType, channel, setChannel, channels, totalAll, total, displayedCount, sort, setSort, searchQuery, setSearchQuery, lane, setLane, laneCounts, loading, onReload, quality, setQuality, qualityCounts, onAutoPass, autoPassRunning, onAutoArchive, autoArchiveRunning, onAutoDecompose, autoDecomposeRunning, viewMode, setViewMode, onRejectAllSkip, rejectSkipRunning }: {
  type: '' | 'video' | 'atomic';
  setType: (v: '' | 'video' | 'atomic') => void;
  channel: string;
  setChannel: (v: string) => void;
  channels: { name: string; count: number }[];
  totalAll: number;
  /** 絞り込み該当件数（表示上限を適用する前の件数） */
  total: number;
  /** 実際に描画しているカード数（SPEC 68 #191: 「表示中」はこちらと一致させる） */
  displayedCount: number;
  sort: string;
  setSort: (v: string) => void;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  lane: LaneKey | 'ALL';
  setLane: (v: LaneKey | 'ALL') => void;
  laneCounts: Record<string, number>;
  loading: boolean;
  onReload: () => void;
  quality: string;
  setQuality: (v: string) => void;
  qualityCounts: { thin?: number; reanalyzed?: number; reanalyzing?: number; multi?: number; determined?: number; unknown?: number; coreFresh?: number; approve?: number; check?: number; skip?: number };
  onAutoPass?: () => void;
  autoPassRunning?: boolean;
  onAutoArchive?: () => void;
  autoArchiveRunning?: boolean;
  onAutoDecompose?: () => void;
  autoDecomposeRunning?: boolean;
  viewMode: 'list' | 'focus';
  setViewMode: (v: 'list' | 'focus') => void;
  onRejectAllSkip?: () => void;
  rejectSkipRunning?: boolean;
}) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showBulk, setShowBulk] = useState(false);
  // 初回読み込み中は件数0を「—」にして「何もない」と誤読させない
  const initialLoading = loading && totalAll === 0 && displayedCount === 0;
  const fmtCount = (n: number) => (initialLoading ? '—' : n);
  const hasAdvancedFilter = Boolean(type || quality === 'thin' || quality === 'reanalyzed' || quality === 'reanalyzing');

  return (
    <div className="p-3 rounded-2xl bg-zinc-900 border border-zinc-800 space-y-2.5">
      {/* 1段目: モード切替 ＋ おまかせ一括処理 */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-2.5 border-b border-zinc-800">
        {/* 左側: 表示モード切替（既定: 一覧モード） */}
        <div className="inline-flex items-center p-1 rounded-xl bg-zinc-950 border border-zinc-800 self-start" role="group" aria-label="表示モード切替">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            aria-pressed={viewMode === 'list'}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition min-h-[36px] ${
              viewMode === 'list'
                ? 'bg-amber-500 text-white font-black shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <LayoutList className="w-3.5 h-3.5" />
            <span>一覧モード</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('focus')}
            aria-pressed={viewMode === 'focus'}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition min-h-[36px] ${
              viewMode === 'focus'
                ? 'bg-amber-500 text-white font-black shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>1枚ずつ回す</span>
          </button>
        </div>

        {/* 右側: おまかせ一括処理（誤タップ防止のため既定で折り畳み。各操作は実行前に確認ダイアログあり） */}
        <div className="flex flex-col items-start lg:items-end gap-1.5">
          <button
            type="button"
            onClick={() => setShowBulk((v) => !v)}
            aria-expanded={showBulk}
            className="px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-950 text-zinc-300 hover:text-zinc-100 text-xs font-bold cursor-pointer transition min-h-[40px]"
          >
            {showBulk ? '一括操作を閉じる' : '一括操作を開く（自動承認・却下・保管）'}
          </button>
          {showBulk && (
        <div className="flex flex-wrap items-center gap-1.5">
          {onAutoPass && (
            <button
              onClick={onAutoPass}
              disabled={autoPassRunning || loading}
              className="px-3 py-1.5 rounded-lg border text-xs font-black cursor-pointer transition flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 border-emerald-500 text-white shadow-sm disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed min-h-[40px]"
              title="単一チャンプ特定の安全な良質記事を、事前確認で内訳を見てからまとめて自動承認します"
            >
              <Zap className={`w-3.5 h-3.5 ${autoPassRunning ? 'animate-bounce' : ''}`} />
              <span>{autoPassRunning ? '確認中...' : 'まとめて自動承認'}</span>
            </button>
          )}

          {onAutoDecompose && (
            <button
              onClick={onAutoDecompose}
              disabled={autoDecomposeRunning || loading}
              className="px-3 py-1.5 rounded-lg border text-xs font-black cursor-pointer transition flex items-center gap-1.5 bg-purple-600 hover:bg-purple-500 border-purple-500 text-white shadow-sm disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed min-h-[40px]"
              title="複数チャンプ記事の分解案を事前確認で見てからまとめて自動分解します"
            >
              <Scissors className={`w-3.5 h-3.5 ${autoDecomposeRunning ? 'animate-bounce' : ''}`} />
              <span>{autoDecomposeRunning ? '確認中...' : '自動分解の確認'}</span>
            </button>
          )}

          {onRejectAllSkip && (
            <button
              type="button"
              onClick={onRejectAllSkip}
              disabled={rejectSkipRunning || loading || (qualityCounts.skip ?? 0) === 0}
              className="px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition flex items-center gap-1.5 bg-rose-950/50 hover:bg-rose-600 hover:text-white border-rose-500/50 text-rose-300 disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed min-h-[40px]"
              title="AIが見送り候補と判定した記事を、件数とタイトルを確認してからまとめて却下します"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{rejectSkipRunning ? '取得中...' : `見送り候補を一括却下（${fmtCount(qualityCounts.skip ?? 0)}）`}</span>
            </button>
          )}

          {onAutoArchive && (
            <button
              onClick={onAutoArchive}
              disabled={autoArchiveRunning || loading}
              className="px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition flex items-center gap-1.5 bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-100 disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed min-h-[40px]"
              title="作成90日超かつ見送り候補または旧パッチの記事を、事前確認で件数・内訳を見てから保管へ移します（消えず、戻せます）"
            >
              <Archive className="w-3.5 h-3.5 text-amber-400" />
              <span>{autoArchiveRunning ? '確認中...' : '古い記事を保管'}</span>
            </button>
          )}
        </div>
          )}
        </div>
      </div>

      {/* 2段目: 絞り込みフィルター ＋ 詳細 ＋ 更新 */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setQuality('')}
            title="全審査対象記事"
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
              quality === '' && !hasAdvancedFilter
                ? 'bg-amber-500/15 border-amber-500/60 text-amber-300 shadow-sm'
                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            } min-h-[40px]`}
          >
            すべて（{fmtCount(totalAll)}）
          </button>

          <button
            onClick={() => {
              setLane('JG');
              setQuality('determined');
            }}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
              lane === 'JG' && quality === 'determined'
                ? 'bg-amber-500 text-white border-amber-400 shadow-sm'
                : 'bg-amber-950/40 border-amber-700/60 text-amber-300 hover:bg-amber-900/40'
            } min-h-[40px]`}
            title="JG（メインプール）かつチャンピオン確定済みの記事に一発絞り込み"
          >
            未承認×JG確定
          </button>

          <button
            onClick={() => {
              if (quality === 'core_fresh') {
                setQuality('');
              } else {
                setLane('ALL');
                setQuality('core_fresh');
                setSort('priority');
              }
            }}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
              quality === 'core_fresh'
                ? 'bg-rose-500 text-white border-rose-400 shadow-sm'
                : 'bg-rose-950/40 border-rose-700/60 text-rose-300 hover:bg-rose-900/40'
            } min-h-[40px]`}
            title="主力プール18体・現行パッチ鮮度OK・薄い記事除外の良質記事を優先度順に表示"
          >
            🔥 主力18体×高鮮度（{fmtCount(qualityCounts.coreFresh ?? 0)}）
          </button>

          <button
            onClick={() => setQuality(quality === 'determined' ? '' : 'determined')}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
              quality === 'determined'
                ? 'bg-emerald-500/20 border-emerald-500/70 text-emerald-300 shadow-sm'
                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            } min-h-[40px]`}
            title="チャンピオンが1体特定できており、教本へ即時統合できる記事"
          >
            🎯 確定（{fmtCount(qualityCounts.determined ?? 0)}）
          </button>

          <button
            onClick={() => setQuality(quality === 'multi' ? '' : 'multi')}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
              quality === 'multi'
                ? 'bg-purple-500/20 border-purple-500/70 text-purple-300 shadow-sm'
                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            } min-h-[40px]`}
            title="複数のチャンピオンを扱っている記事"
          >
            ✂️ 複数（{fmtCount(qualityCounts.multi ?? 0)}）
          </button>

          <button
            onClick={() => setQuality(quality === 'unknown' ? '' : 'unknown')}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
              quality === 'unknown'
                ? 'bg-amber-500/20 border-amber-500/70 text-amber-300 shadow-sm'
                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            } min-h-[40px]`}
            title="特定チャンピオン未確定"
          >
            ❓ 未定（{fmtCount(qualityCounts.unknown ?? 0)}）
          </button>

          <button
            onClick={() => setQuality(quality === 'skip' ? '' : 'skip')}
            className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
              quality === 'skip'
                ? 'bg-rose-500/20 border-rose-500/70 text-rose-300 shadow-sm'
                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            } min-h-[40px]`}
            title="AIが見送り候補と判定した記事"
          >
            ⚠️ 見送り候補（{fmtCount(qualityCounts.skip ?? 0)}）
          </button>
        </div>

        {/* 右側: 詳細フィルター開閉ボタン＋リロード */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={() => setShowAdvanced(!showAdvanced)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 cursor-pointer transition ${
              hasAdvancedFilter
                ? 'bg-amber-500/20 border-amber-500/70 text-amber-300'
                : showAdvanced
                ? 'bg-zinc-800 border-zinc-700 text-zinc-100'
                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            } min-h-[40px]`}
            title="詳細フィルター（種別・薄い記事・再解析版）"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>詳細</span>
            {hasAdvancedFilter && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
            {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {/* 更新ボタン */}
          <button
            onClick={onReload}
            disabled={loading}
            title="最新に更新"
            className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 hover:text-zinc-100 flex items-center cursor-pointer transition disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed min-h-[40px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* ⚙️ 格納された詳細フィルター（アコーディオン） */}
      {showAdvanced && (
        <div className="pt-2 pb-1 px-3 rounded-xl bg-zinc-950/70 border border-zinc-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            {/* 種別 */}
            <div className="flex items-center gap-1">
              <span className="text-zinc-500 font-bold mr-1">種別:</span>
              {([['', 'すべて'], ['video', '🎬 動画解析'], ['atomic', '✂️ 分割知見']] as const).map(([k, l]) => (
                <button
                  key={k}
                  onClick={() => setType(k)}
                  className={`px-2 py-0.5 rounded text-xs font-semibold border transition cursor-pointer ${
                    type === k ? 'bg-amber-500/20 border-amber-500/60 text-amber-200' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  } min-h-[44px]`}
                >
                  {l}
                </button>
              ))}
            </div>

            <span className="w-px h-4 bg-zinc-800" />

            {/* 品質・状態 */}
            <div className="flex items-center gap-1">
              <span className="text-zinc-500 font-bold mr-1">品質:</span>
              {([['thin', '⚠️ 薄い可能性', qualityCounts.thin], ['reanalyzed', '🔁 再解析版', qualityCounts.reanalyzed], ['reanalyzing', '🔄 再解析待ち', qualityCounts.reanalyzing]] as const).map(([k, l, n]) => (
                <button
                  key={k}
                  onClick={() => setQuality(quality === k ? '' : k)}
                  className={`px-2 py-0.5 rounded text-xs font-semibold border transition cursor-pointer ${
                    quality === k ? 'bg-amber-500/20 border-amber-500/60 text-amber-200' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  } min-h-[44px]`}
                >
                  {l}（{n ?? 0}）
                </button>
              ))}
            </div>
          </div>

          {hasAdvancedFilter && (
            <button
              onClick={() => {
                setType('');
                if (quality === 'thin' || quality === 'reanalyzed' || quality === 'reanalyzing') setQuality('');
              }}
              className="text-zinc-400 hover:text-zinc-200 text-xs underline cursor-pointer min-h-[44px]"
            >
              詳細条件をリセット
            </button>
          )}
        </div>
      )}

      {/* 下段: 件数サマリー（レーン・主力抽出は詳細フィルタ展開時のみ表示してファーストビューを圧縮） */}
      <div className="pt-2 border-t border-zinc-800/60 flex flex-wrap items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="text-xs font-bold text-zinc-300 hover:text-amber-300 flex items-center gap-1 cursor-pointer min-h-[44px]"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
          <span>{showAdvanced ? 'レーン・主力チャンプ絞り込みを閉じる' : 'レーン・主力チャンプでさらに絞り込む'}</span>
          {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {/* 件数サマリー & フィルターリセット */}
        <div className="flex items-center gap-2 text-xs">
          {(channel || lane !== 'ALL' || searchQuery || type || quality) && (
            <button
              onClick={() => {
                setChannel('');
                setLane('ALL');
                setSearchQuery('');
                setType('');
                setQuality('');
              }}
              className="text-amber-400/80 hover:text-amber-300 text-xs underline cursor-pointer min-h-[44px]"
            >
              すべて解除
            </button>
          )}
          {/* SPEC 68 #191: total は表示上限適用前の絞り込み該当数なので「表示中」に使わない。
              実際に描画しているカード数（displayedCount）を表示中とし、該当・全体は別に明示する */}
          <span className="text-zinc-400 text-xs">
            表示中: <b className="text-amber-300 font-mono">{fmtCount(displayedCount)}</b>件
            （絞り込み該当: <span className="font-mono">{fmtCount(total)}</span>件 / 全体: <span className="font-mono">{fmtCount(totalAll)}</span>件
            {displayedCount < total ? '・表示上限のため一部のみ表示' : ''}）
          </span>
        </div>
      </div>

      {showAdvanced && (
      <div className="pt-2 border-t border-zinc-800/60 space-y-2.5">
        {/* チャンネル・並び順・検索（折りたたみ内へ収容） */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Tv className="w-3.5 h-3.5 text-red-400 absolute left-2.5 pointer-events-none" />
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              className={`pl-8 pr-3 py-1.5 rounded-lg text-xs font-bold border transition appearance-none cursor-pointer ${
                channel ? 'bg-amber-500/15 border-amber-500/60 text-amber-200 shadow-sm' : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700'
              } min-h-[44px]`}
              aria-label="チャンネル絞り込み"
            >
              <option value="">全チャンネル</option>
              {channels.map((ch) => (
                <option key={ch.name} value={ch.name}>
                  {ch.name} ({ch.count})
                </option>
              ))}
            </select>
          </div>
          <div className="relative flex items-center">
            <ArrowUpDown className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 pointer-events-none" />
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-300 font-medium hover:border-zinc-700 transition appearance-none cursor-pointer min-h-[44px]"
              aria-label="並び替え"
            >
              <option value="priority">優先度順（承認候補・鮮度・古さ）</option>
              <option value="facts_desc">事実・知見数順（高密度優先）</option>
              <option value="created_asc">登録古い順</option>
              <option value="created_desc">登録新しい順</option>
              <option value="channel_asc">チャンネル順</option>
              <option value="volume_desc">ボリューム順</option>
              <option value="title_asc">タイトル順</option>
            </select>
          </div>
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              placeholder="検索..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500/60 w-40 sm:w-52 transition"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button
            onClick={() => setLane('ALL')}
            className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer transition ${
              lane === 'ALL' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50' : 'bg-zinc-950/40 text-zinc-400 hover:text-zinc-200'
            } min-h-[44px]`}
          >
            全レーン ({laneCounts.ALL || 0})
          </button>
          {LANE_OPTIONS.map((opt) => {
            const count = laneCounts[opt.key] || 0;
            const isSelected = lane === opt.key;
            return (
              <button
                key={opt.key}
                onClick={() => setLane(isSelected ? 'ALL' : opt.key)}
                className={`px-2 py-1 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer transition ${
                  isSelected
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                    : 'bg-zinc-950/40 text-zinc-400 hover:text-zinc-200'
                } min-h-[44px]`}
              >
                <span>{opt.icon}</span>
                <span>{opt.label.replace(/^.+?\s/, '')}</span>
                <span className="text-xs opacity-70">({count})</span>
              </button>
            );
          })}
        </div>

      {/* 主力チャンプ即時抽出チップバー */}
      <div className="pt-2 border-t border-zinc-800/40 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-xs text-zinc-500 font-bold flex items-center gap-1 mr-1">
          <span>🎯</span> 主力抽出:
        </span>
        {[
          { key: 'Shyvana', nameJa: 'シヴァーナ', icon: '🐉' },
          { key: 'Lillia', nameJa: 'リリア', icon: '🦌' },
          { key: 'Wukong', nameJa: 'ウーコン', icon: '🐒' },
          { key: 'Graves', nameJa: 'グレイブス', icon: '🔫' },
          { key: 'MasterYi', nameJa: 'マスター・イー', icon: '⚔️' },
          { key: 'Belveth', nameJa: 'ベル＝ヴェス', icon: '🪸' },
          { key: 'Khazix', nameJa: 'カ＝ジックス', icon: '🦗' },
          { key: 'Elise', nameJa: 'エリス', icon: '🕷️' },
          { key: 'Zyra', nameJa: 'ザイラ', icon: '🥀' },
        ].map((c) => {
          const isSelected = searchQuery.toLowerCase() === c.key.toLowerCase() || searchQuery === c.nameJa;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => setSearchQuery(isSelected ? '' : c.key)}
              className={`px-2 py-0.5 rounded-lg border text-xs font-bold cursor-pointer transition flex items-center gap-1 ${
                isSelected
                  ? 'bg-amber-500/25 border-amber-500/80 text-amber-200 shadow-sm'
                  : 'bg-zinc-950/60 border-zinc-800/80 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
              } min-h-[44px]`}
            >
              <span>{c.icon}</span>
              <span>{c.nameJa}</span>
            </button>
          );
        })}
        {['Shyvana', 'Lillia', 'Wukong', 'Graves', 'MasterYi', 'Belveth', 'Khazix', 'Elise', 'Zyra'].some(
          (k) => searchQuery.toLowerCase() === k.toLowerCase()
        ) && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="text-xs text-zinc-500 hover:text-zinc-300 underline ml-1 cursor-pointer min-h-[44px]"
          >
            解除
          </button>
        )}
      </div>
      </div>
      )}
    </div>
  );
}
