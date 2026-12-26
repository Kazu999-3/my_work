'use client';

import LiteMarkdown from "@/components/LiteMarkdown";
import PageGuide from "@/components/PageGuide";
import React, { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { 
  BookOpen, Sparkles, RefreshCw, Compass, ChevronRight, ChevronDown, ChevronUp,
  ExternalLink, Swords, Search, X
} from 'lucide-react';
import LaneGuideOptimizeModal from './_parts/LaneGuideOptimizeModal';

interface LaneGuide {
  lane: string;
  title: string;
  body: string;
  source_count: number;
  updated_at: string;
}

interface LaneOption {
  key: string;
  label: string;
  targetChampionsCount?: number;
}

function LaneGuidesApp() {
  const searchParams = useSearchParams();
  const initialLaneParam = (searchParams?.get('lane') || '').toUpperCase();
  const [guides, setGuides] = useState<LaneGuide[]>([]);
  const [lanes, setLanes] = useState<LaneOption[]>([]);
  const [totalCanonical, setTotalCanonical] = useState<number>(173);
  const [activeLane, setActiveLaneState] = useState<string>(initialLaneParam || 'JG');
  const setActiveLane = useCallback((nextLane: string) => {
    setActiveLaneState(nextLane);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('lane', nextLane);
      window.history.replaceState({}, '', url.toString());
    }
  }, []);
  const [activeSectionFilter, setActiveSectionFilter] = useState<string>('ALL');
  const [chapterQuery, setChapterQuery] = useState<string>('');
  const [openChapterIds, setOpenChapterIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isOptimizeModalOpen, setIsOptimizeModalOpen] = useState(false);

  const fetchGuides = useCallback(async (selectJgDefault = false) => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetch('/api/lane-guides');
      const data = await res.json();
      if (res.ok && data.success) {
        setGuides(data.guides || []);
        setLanes(data.lanes || []);
        if (data.totalCanonicalChampions) setTotalCanonical(data.totalCanonicalChampions);
        if (selectJgDefault && !initialLaneParam && data.guides && data.guides.length > 0) {
          const hasJg = data.guides.some((g: LaneGuide) => g.lane === 'JG');
          setActiveLaneState(hasJg ? 'JG' : data.guides[0].lane);
        }
      } else {
        // 生の例外文・サーバー応答文は画面に出さない（SPEC 73共通条件）
        setFetchError('レーン別の基本を取得できませんでした。時間をおいて再試行してください。');
      }
    } catch (e: any) {
      console.error('レーンガイド取得エラー:', e);
      setFetchError('通信エラーによりレーン別の基本を取得できませんでした。通信状態を確認して再試行してください。');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchGuides(true);
  }, [fetchGuides]);

  const currentGuide = useMemo(() => {
    return guides.find((g) => g.lane === activeLane) || null;
  }, [guides, activeLane]);

  // 章（セクション）ごとの構造化パース（同一章タイトルの重複は統合）
  const sections = useMemo(() => {
    if (!currentGuide?.body) return [];
    const raw = currentGuide.body;
    const parts = raw.split(/\n(?=##\s+)/);
    const merged: { title: string; content: string; id: string; raw: string; index: number }[] = [];
    const byChapterKey = new Map<string, number>();

    parts.forEach((part, index) => {
      const lines = part.split('\n');
      const firstLine = lines[0] || '';
      const isHeading = firstLine.startsWith('## ');
      const title = isHeading ? firstLine.replace(/^##\s+/, '').trim() : (index === 0 ? 'イントロダクション' : `セクション ${index + 1}`);
      const content = isHeading ? lines.slice(1).join('\n').trim() : part.trim();
      const chapterMatch = title.match(/^第\s*(\d+)\s*章/);
      const dedupeKey = chapterMatch ? `ch-${chapterMatch[1]}` : `title-${title}`;

      if (byChapterKey.has(dedupeKey)) {
        const existingIdx = byChapterKey.get(dedupeKey)!;
        if (content) {
          merged[existingIdx].content = merged[existingIdx].content
            ? `${merged[existingIdx].content}\n\n${content}`
            : content;
        }
        return;
      }

      const nextIndex = merged.length;
      const id = `section-${nextIndex}-${title.toLowerCase().replace(/[^a-z0-9\u3040-\u309f\u30a0-\u30ff\u4e00-\u9faf]/g, '-')}`;
      byChapterKey.set(dedupeKey, nextIndex);
      merged.push({ title, content, id, raw: part, index: nextIndex });
    });

    // 表示上の章番号は出現順に一意に振り直す（元データの章番号が重複・欠番でも表示は連番になる）。
    // 先頭のイントロダクションだけは番号を消費せず「序章」とし、後続の章番号がずれないようにする。
    // データ側の title / id は変えない。
    let nextChapterNumber = 1;
    return merged.map((sec) => {
      const isIntro = sec.index === 0 && sec.title === 'イントロダクション';
      if (isIntro) {
        return { ...sec, displayTitle: '序章：イントロダクション' };
      }
      const n = nextChapterNumber++;
      const rest = sec.title
        .replace(/^第\s*\d+\s*章\s*[:：・\-—]?\s*/, '')
        .replace(/^セクション\s*\d+$/, '')
        .trim();
      return { ...sec, displayTitle: rest ? `第${n}章：${rest}` : `第${n}章` };
    });
  }, [currentGuide?.body]);

  // 目次（TOC）抽出
  const headings = useMemo(() => {
    return sections.map((sec) => ({
      text: sec.displayTitle,
      id: sec.id,
      index: sec.index,
    }));
  }, [sections]);

  // レーン切替時は第1章のみ初期展開（SPEC 53: 30画面超の全章展開を解消）
  useEffect(() => {
    if (sections.length > 0) {
      setOpenChapterIds(new Set([sections[0].id]));
    } else {
      setOpenChapterIds(new Set());
    }
  }, [activeLane, sections.length]);

  // フィルタリングされたセクション（章内検索対応）
  const displayedSections = useMemo(() => {
    let list = activeSectionFilter === 'ALL' ? sections : sections.filter((s) => s.id === activeSectionFilter);
    const q = chapterQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((s) => s.title.toLowerCase().includes(q) || s.displayTitle.toLowerCase().includes(q) || s.content.toLowerCase().includes(q));
    }
    return list;
  }, [sections, activeSectionFilter, chapterQuery]);

  // 目次から章へ飛ぶ。章の絞り込み中は従来どおりその章だけの表示に切り替え、
  // 章内検索で隠れている場合に備えて検索語だけ解除してから開いて移動する。
  const jumpToChapter = (id: string) => {
    if (activeSectionFilter !== 'ALL') setActiveSectionFilter(id);
    setChapterQuery('');
    setOpenChapterIds((prev) => new Set(prev).add(id));
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  };

  return (
    <div className="min-h-screen bg-[#101012] text-zinc-100 flex flex-col font-sans">

      {/* 📖 メインコンテンツ */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-5 space-y-4">
        <div>
          <h1 className="text-lg sm:text-xl font-black text-white">📖 レーン別の基本</h1>
          <p className="text-xs text-zinc-400 mt-1">担当レーンごとの基本の考え方を、章ごとにまとめた読み物です。</p>
        </div>
        <PageGuide
          purpose="担当レーンの基本の考え方を、順番に読んで身につける画面です。"
          items={[
            { label: '上のレーン切り替え', desc: '自分の担当レーンを選びます' },
            { label: '章の一覧（PCは左）', desc: '読みたい章へ飛べます' },
            { label: '本文', desc: '章を開くと詳しい説明が出ます' },
          ]}
          terms={[
            { term: 'マクロ', meaning: '試合全体の動き方。どこへ行くか、何を取るかの判断' },
            { term: 'テンポ', meaning: '先に動けるかどうか。先手を取り続ける速さ' },
            { term: 'ウェーブ', meaning: 'レーンを進むミニオンの群れ' },
          ]}
        />

        {/* レーンセレクターバー */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-zinc-900/90 p-2.5 rounded-2xl border border-zinc-800 shadow-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              {lanes.map((l) => (
                <button
                  key={l.key}
                  onClick={() => {
                    setActiveLane(l.key);
                    setActiveSectionFilter('ALL');
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                    activeLane === l.key
                      ? 'bg-amber-500 text-zinc-950 shadow-sm scale-102'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                  }`}
                >
                  <span>{l.label}</span>
                  {typeof l.targetChampionsCount === 'number' && (
                    <span className={`text-[10px] px-1.5 py-0.2 rounded font-mono font-bold ${
                      activeLane === l.key ? 'bg-zinc-950/20 text-zinc-950' : 'bg-zinc-800 text-zinc-400'
                    }`}>
                      {l.targetChampionsCount}体
                    </span>
                  )}
                </button>
              ))}
            </div>

            {currentGuide && (
              <div className="text-[11px] text-zinc-400 font-bold shrink-0 hidden sm:block">
                全 <strong className="text-amber-400">{sections.length}</strong> 章構成 ｜ もとになった記事: <strong className="text-zinc-200">{currentGuide.source_count}</strong> 件
              </div>
            )}
          </div>
          <div className="text-[10px] text-zinc-500 px-1">
            ※各レーンの対象チャンピオン数は正本（全{totalCanonical}体）のうち適性を持つチャンピオン数です（複数レーン兼任を含むため合算値はユニーク総数と異なります）。
          </div>
          <div className="text-[10px] text-zinc-500 px-1">
            ※章番号は表示順に一意に振り直しています（序章は番号なし。本文中の「第○章」への参照は元の番号の場合があります）。
          </div>
        </div>

        {loading ? (
          <div className="py-24 text-center text-amber-400 flex items-center justify-center gap-2">
            <RefreshCw size={20} className="animate-spin" />
            <span className="text-sm font-bold">レーン別の基本を読み込み中...</span>
          </div>
        ) : currentGuide ? (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
            {/* 左カラム: 目次 (TOC) & 章フィルター */}
            <div className="lg:col-span-1 bg-zinc-900 border border-zinc-800 rounded-2xl p-4 shadow-sm sticky top-16 max-h-[85vh] overflow-y-auto hidden lg:block text-xs space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                <span className="text-xs font-black text-amber-400 flex items-center gap-1.5">
                  <Compass size={14} /> 章の一覧
                </span>
                {activeSectionFilter !== 'ALL' && (
                  <button
                    onClick={() => setActiveSectionFilter('ALL')}
                    className="text-[10px] text-zinc-400 hover:text-amber-400 font-bold transition"
                  >
                    全表示に戻す
                  </button>
                )}
              </div>

              <p className="text-[11px] text-zinc-400 leading-relaxed">
                読み方：初めてのレーンは序章・第1章から順に、特定のテーマだけ知りたいときは目次か章内検索から直接その章へ進んでください。章名を押すとその章が開いて移動します。
              </p>
              <ul className="space-y-1">
                {headings.map((h) => {
                  const isFiltered = activeSectionFilter === h.id;
                  return (
                    <li key={h.id}>
                      <a
                        href={`#${h.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          jumpToChapter(h.id);
                        }}
                        className={`block px-2 py-1.5 rounded-lg transition text-xs font-semibold truncate ${
                          isFiltered
                            ? 'bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30'
                            : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
                        }`}
                        title={h.text}
                      >
                        {h.text}
                      </a>
                    </li>
                  );
                })}
              </ul>

              {/* 🔗 関連知見へのスマートジャンプ */}
              <div className="pt-3 border-t border-zinc-800 space-y-2">
                <span className="text-[10px] font-black text-zinc-400 uppercase tracking-wider block">
                  関連リソース
                </span>
                <div className="space-y-1.5">
                  <Link
                    href={`/library?tab=all&lane=${activeLane}`}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-zinc-800/60 hover:bg-zinc-800 text-zinc-300 hover:text-white transition group border border-zinc-750"
                  >
                    <span className="flex items-center gap-1.5 text-[11px] font-bold">
                      <BookOpen size={12} className="text-amber-400" />
                      <span>{activeLane}の動画知見</span>
                    </span>
                    <ExternalLink size={10} className="text-zinc-500 group-hover:text-zinc-300" />
                  </Link>

                  <Link
                    href={`/coach?lane=${activeLane}`}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-cyan-950/30 hover:bg-cyan-950/50 text-cyan-200 hover:text-cyan-100 transition group border border-cyan-500/30"
                  >
                    <span className="flex items-center gap-1.5 text-[11px] font-bold">
                      <Swords size={12} className="text-cyan-400" />
                      <span>AIコーチに質問</span>
                    </span>
                    <ChevronRight size={11} className="text-cyan-400 group-hover:translate-x-0.5 transition-transform" />
                  </Link>
                </div>
              </div>
            </div>

            {/* 右カラム: ガイド本文 (章別構造化カード) */}
            <div className="lg:col-span-3 space-y-4">
              {/* ガイドタイトルヘッダー */}
              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-black border border-amber-500/30">
                      {activeLane} BIBLE
                    </span>
                    <span className="text-[10px] text-zinc-500">
                      最終更新: {currentGuide.updated_at ? currentGuide.updated_at.split('T')[0] : '2026'}
                    </span>
                  </div>
                  {activeSectionFilter !== 'ALL' && (
                    <button
                      onClick={() => setActiveSectionFilter('ALL')}
                      className="text-xs font-bold text-amber-400 hover:underline flex items-center gap-1"
                    >
                      <span>全章表示に切り替え</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center justify-between gap-3 mt-1 flex-wrap">
                  <h1 className="text-lg sm:text-xl font-black text-zinc-100">
                    {currentGuide.title}
                  </h1>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (openChapterIds.size >= displayedSections.length) {
                          setOpenChapterIds(displayedSections.length > 0 ? new Set([displayedSections[0].id]) : new Set());
                        } else {
                          setOpenChapterIds(new Set(displayedSections.map((s) => s.id)));
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-bold transition cursor-pointer"
                    >
                      {openChapterIds.size >= displayedSections.length ? '第1章のみに戻す' : '全章を展開'}
                    </button>
                  </div>
                </div>

                {/* 章内検索バー */}
                <div className="relative mt-3">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    value={chapterQuery}
                    onChange={(e) => setChapterQuery(e.target.value)}
                    placeholder="章内キーワード検索（例: スカトル、レベル3、ガンク、ドラゴン...）"
                    className="w-full pl-9 pr-8 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-500/60"
                  />
                  {chapterQuery && (
                    <button
                      type="button"
                      onClick={() => setChapterQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200 cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                {/* 読み進め案内＋目次（スマホ幅では左カラム目次が隠れるためここに出す） */}
                <p className="mt-3 text-[11px] text-zinc-400 leading-relaxed">
                  読み方：初めてのレーンは序章・第1章から順に読み進め、特定のテーマだけ知りたいときは目次か上の章内検索から直接その章へ進んでください。閉じている章はタイトルを押すと開きます（最初は先頭の章だけ開いています）。
                </p>
                {headings.length > 0 && (
                  <details className="mt-2 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2 lg:hidden">
                    <summary className="cursor-pointer text-xs font-black text-amber-300 select-none">
                      目次（全{headings.length}章）
                    </summary>
                    <ul className="mt-2 space-y-1">
                      {headings.map((h) => (
                        <li key={h.id}>
                          <a
                            href={`#${h.id}`}
                            onClick={(e) => {
                              e.preventDefault();
                              jumpToChapter(h.id);
                            }}
                            className="block px-2 py-1.5 rounded-lg text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-800/60 break-words"
                          >
                            {h.text}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>

              {/* 章ごとのアコーディオンカード一覧 */}
              {displayedSections.length === 0 ? (
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4 space-y-2 text-xs text-zinc-400">
                  {sections.length === 0 ? (
                    <>
                      <p className="font-bold text-zinc-200">このレーンの基本の文章はまだ登録されていません。</p>
                      <p>知見が蓄積・生成されるとここに章として表示されます。それまでは攻略メモの保管庫やコーチ画面で確認できます。</p>
                    </>
                  ) : (
                    <>
                      <p className="font-bold text-zinc-200">「{chapterQuery}」に一致する章が見つかりませんでした。</p>
                      <p>章タイトル・本文のどちらにもこのキーワードが含まれていないためです。キーワードを短くするか、検索と章の絞り込みを解除して全章を表示してください。</p>
                    </>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {sections.length > 0 && (
                      <button
                        type="button"
                        onClick={() => { setChapterQuery(''); setActiveSectionFilter('ALL'); }}
                        className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black cursor-pointer transition"
                      >
                        検索・絞り込みを解除して全章表示
                      </button>
                    )}
                    <Link
                      href={`/library?tab=all&lane=${activeLane}`}
                      className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold border border-zinc-700 transition"
                    >
                      攻略メモの保管庫で探す
                    </Link>
                    <Link
                      href={`/coach?lane=${activeLane}`}
                      className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold border border-zinc-700 transition"
                    >
                      AIコーチに相談
                    </Link>
                  </div>
                </div>
              ) : displayedSections.map((sec) => {
                const rawLines = sec.content.split('\n');
                const cleanedLines = rawLines.filter((l) => !/※該当言及なし|情報不足/.test(l));
                const emptyMentionCount = rawLines.length - cleanedLines.length;
                const cleanedContent = cleanedLines.join('\n').trim();
                const isMostlyEmpty = !cleanedContent;
                const isExpanded = Boolean(chapterQuery.trim()) || openChapterIds.has(sec.id);

                return (
                  <section
                    key={sec.id}
                    id={sec.id}
                    className="bg-zinc-900 border border-zinc-800 hover:border-zinc-700/80 rounded-2xl shadow-sm transition scroll-mt-20 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setOpenChapterIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(sec.id)) next.delete(sec.id);
                          else next.add(sec.id);
                          return next;
                        })
                      }
                      className="w-full flex items-center justify-between px-5 py-3.5 text-left gap-2 cursor-pointer hover:bg-zinc-850/60"
                    >
                      <h2 className="text-sm sm:text-base font-black text-amber-400 flex items-center gap-2 min-w-0">
                        <span className="w-1.5 h-4 bg-amber-500 rounded-full shrink-0" />
                        <span className="break-words">{sec.displayTitle}</span>
                      </h2>
                      <div className="flex items-center gap-2 shrink-0">
                        {emptyMentionCount > 0 && (
                          <span
                            className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 font-bold"
                            title="元資料に該当する言及がなかった項目（該当なし）を省略しています"
                          >
                            該当なし {emptyMentionCount}件省略
                          </span>
                        )}
                        {isExpanded ? <ChevronUp size={16} className="text-zinc-400" /> : <ChevronDown size={16} className="text-zinc-400" />}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="px-5 pb-5 pt-2 border-t border-zinc-800/80">
                        {isMostlyEmpty ? (
                          <div className="space-y-2 text-xs text-zinc-400">
                            <p>
                              現在この章には表示できる実戦知見が未蓄積です。元資料にこの章の項目へ該当する言及がなかったため（該当なし {emptyMentionCount}項目）、本文を省略しています。知見が蓄積されるとここに表示されます。
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <Link
                                href={`/library?tab=all&lane=${activeLane}`}
                                className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold border border-zinc-700 transition"
                              >
                                攻略メモの保管庫で探す
                              </Link>
                              <Link
                                href={`/coach?lane=${activeLane}`}
                                className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold border border-zinc-700 transition"
                              >
                                AIコーチに相談
                              </Link>
                            </div>
                          </div>
                        ) : (
                          <>
                            <LiteMarkdown
                              text={cleanedContent}
                              className="text-xs sm:text-sm text-zinc-200 leading-relaxed space-y-2"
                            />
                            {emptyMentionCount > 0 && (
                              <p className="mt-3 text-[11px] text-zinc-500">
                                ※該当なし {emptyMentionCount}項目は、元資料に該当する言及がなかったため省略しています。知見が蓄積されるとここに表示されます。
                              </p>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </section>
                );
              })}

              {/* 管理アクション（最下部折りたたみへ移管） */}
              <details className="rounded-2xl border border-zinc-800 bg-zinc-900/50 px-4 py-3 text-xs text-zinc-400">
                <summary className="cursor-pointer font-bold text-zinc-300 hover:text-white select-none">
                  管理操作（AIガイド最適化・再構築）
                </summary>
                <div className="pt-3 flex items-center justify-between gap-2 flex-wrap">
                  <span>第8章の蓄積知見を各章へ統合・再構築します。</span>
                  <button
                    onClick={() => setIsOptimizeModalOpen(true)}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-black transition cursor-pointer"
                  >
                    <Sparkles size={13} className="text-amber-400" />
                    <span>AIガイド最適化・再構築を開く</span>
                  </button>
                </div>
              </details>

              {/* 🧭 ガイド末尾の深掘り・AI相談フッター */}
              <div className="bg-gradient-to-r from-amber-500/10 via-zinc-900 to-cyan-500/10 border border-zinc-800 rounded-2xl p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h3 className="text-sm font-black text-zinc-100 flex items-center gap-2">
                    <Sparkles size={15} className="text-amber-400" />
                    <span>{activeLane} の実戦知見をさらに深掘りする</span>
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    YouTube動画から集めた攻略メモや、コーチ画面の相談で勝率を高めましょう。
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <Link
                    href={`/library?tab=all&lane=${activeLane}`}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-750 text-zinc-200 hover:text-white text-xs font-bold border border-zinc-700 transition cursor-pointer shadow-sm"
                  >
                    <BookOpen size={13} className="text-amber-400" />
                    <span>📚 攻略メモの保管庫</span>
                  </Link>
                  <Link
                    href={`/coach?lane=${activeLane}`}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-cyan-700 hover:from-cyan-500 hover:to-cyan-600 text-white text-xs font-black transition cursor-pointer shadow-sm"
                  >
                    <Swords size={13} />
                    <span>🤖 AIコーチに相談</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        ) : fetchError ? (
          <div className="py-16 px-4 text-center bg-rose-950/20 rounded-2xl border border-rose-800/50 space-y-3">
            <p className="text-sm font-black text-rose-300">⚠️ レーン別の基本の取得に失敗しました</p>
            <p className="text-xs text-zinc-400">{fetchError}</p>
            <button
              type="button"
              onClick={() => fetchGuides(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer transition"
            >
              <RefreshCw size={13} />
              <span>再試行</span>
            </button>
          </div>
        ) : (
          <div className="py-16 px-4 text-center bg-zinc-900 rounded-2xl border border-zinc-800 space-y-3">
            <p className="text-sm font-black text-zinc-200">このレーンの基本はまだ作成されていません</p>
            <p className="text-xs text-zinc-400">
              このレーン向けの知見がまだ蓄積・生成されていないためです。上のレーン切替で他のレーンを見るか、攻略メモの保管庫・コーチ画面で確認できます。
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Link
                href={`/library?tab=all&lane=${activeLane}`}
                className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold border border-zinc-700 transition"
              >
                攻略メモの保管庫で探す
              </Link>
              <Link
                href={`/coach?lane=${activeLane}`}
                className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold border border-zinc-700 transition"
              >
                AIコーチに相談
              </Link>
            </div>
          </div>
        )}
      </main>

      {/* 🧠 レーンガイドAI最適化・再構築モーダル */}
      <LaneGuideOptimizeModal
        lane={activeLane}
        laneLabel={currentGuide?.title || activeLane}
        isOpen={isOptimizeModalOpen}
        onClose={() => setIsOptimizeModalOpen(false)}
        onSuccess={() => fetchGuides(false)}
      />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#101012] flex items-center justify-center text-amber-400">
        <div className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div>
      </div>
    }>
      <LaneGuidesApp />
    </Suspense>
  );
}
