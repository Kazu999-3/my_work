"use client";

import PageGuide from '@/components/PageGuide';
import React, { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { RefreshCw, X, Undo2 } from "lucide-react";
import LibraryControls from "./_library/LibraryControls";
import DailyDigestCard from "./DailyDigestCard";
import ArticleCard from "./_library/ArticleCard";
import ArticleDetailModal from "./_library/ArticleDetailModal";
import type { ArticleDetail, ArticleItem, LibraryCategory, LibrarySort, LibraryLane } from "./_library/types";

// 攻略メモの保管庫。状態と通信だけをここに置き、表示は _library/ の部品が持つ。
// 2026-10-07: 796行から分割（表示・動作は分割前と同じ）。使われていなかった KnowledgeIngestModal の重複
// （開くボタンが無く、取り込みは共通ナビ GlobalNavbar から開く）を削除。
function LibraryApp() {
  const searchParams = useSearchParams();
  const initialQ = searchParams?.get("q") || "";
  const initialId = searchParams?.get("id") || searchParams?.get("article") || null;
  // ?src=<元動画URL> … その動画から作られた記事の詳細を直接開く
  const initialSrc = searchParams?.get("src") || null;
  // SPEC 53: 初期レーンをJG、初期表示件数を20件＋もっと見るへ
  const initialLane = (searchParams?.get("lane")?.toUpperCase() as LibraryLane) || "JG";
  const initialChannel = searchParams?.get("channel") || "";
  const initialMatchup = searchParams?.get("matchup") === "1" || searchParams?.get("matchup") === "true";

  const [articles, setArticles] = useState<ArticleItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [search, setSearch] = useState(initialQ);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // 🧭 カテゴリ切り替え ('lol' | 'general')
  const [activeCategory, setActiveCategory] = useState<LibraryCategory>('lol');
  const [counts, setCounts] = useState({ lol: 0, general: 0, all: 0 });

  // 🗺️ レーン絞り込み ＆ ⚔️ 対面記事絞り込み
  const [selectedLane, setSelectedLane] = useState<LibraryLane>(initialLane);
  const [matchupOnly, setMatchupOnly] = useState<boolean>(initialMatchup);
  const [laneCounts, setLaneCounts] = useState<Record<string, number>>({
    ALL: 0, TOP: 0, JG: 0, MID: 0, ADC: 0, SUP: 0, COMMON: 0, MATCHUP: 0
  });

  // 📺 チャンネル絞り込み ＆ ⇅ ソート
  const [channels, setChannels] = useState<{ name: string; count: number }[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<string>(initialChannel);
  const [selectedSort, setSelectedSort] = useState<LibrarySort>('date_desc');

  // 選択中記事の詳細モーダル
  const [selectedId, setSelectedId] = useState<number | string | null>(initialId);
  const [detailArticle, setDetailArticle] = useState<ArticleDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // 記事の削除（論理削除）と取り消し（2026-10-06）
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string; undoId?: number | string } | null>(null);

  // 記事一覧フェッチ
  const fetchArticles = async (
    query = search,
    cat: LibraryCategory = activeCategory,
    chan = selectedChannel,
    sort: LibrarySort = selectedSort,
    append = false,
    offset = 0,
    lane: LibraryLane = selectedLane,
    matchup: boolean = matchupOnly
  ) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setFetchError(null);
    const url = `/api/library?q=${encodeURIComponent(query)}&category=${cat}&channel=${encodeURIComponent(chan)}&sort=${sort}&limit=20&offset=${offset}&lane=${lane}&matchupOnly=${matchup}`;
    const maxAttempts = append ? 1 : 3;
    try {
      let lastErrMsg = "";
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const res = await fetch(url);
          const data = await res.json();
          if (res.ok && data.articles) {
            if (append) setArticles((prev) => [...prev, ...data.articles]);
            else setArticles(data.articles);
            setTotalCount(data.total || data.articles.length);
            if (data.counts) setCounts(data.counts);
            if (data.channels) setChannels(data.channels);
            if (data.laneCounts) setLaneCounts(data.laneCounts);
            lastErrMsg = "";
            break;
          }
          // 生の例外文・サーバー応答文は画面に出さない（SPEC 73共通条件）
          lastErrMsg = '攻略メモを取得できませんでした。時間をおいて再試行してください。';
        } catch {
          lastErrMsg = '通信エラーにより攻略メモの保管庫を取得できませんでした。通信状態を確認して再試行してください。';
        }
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 800 * attempt));
        }
      }
      if (lastErrMsg) {
        setFetchError(lastErrMsg);
      }
    } finally {
      if (append) setLoadingMore(false); else setLoading(false);
    }
  };

  const handleLoadMore = () => {
    if (loadingMore || loading || articles.length >= totalCount) return;
    fetchArticles(search, activeCategory, selectedChannel, selectedSort, true, articles.length, selectedLane, matchupOnly);
  };

  const handleCategoryChange = (cat: LibraryCategory) => {
    setActiveCategory(cat);
    setSelectedChannel(""); // カテゴリ変更時はチャンネルリセット
    setSelectedLane("ALL");
    setMatchupOnly(false);
    fetchArticles(search, cat, "", selectedSort, false, 0, "ALL", false);
  };

  const handleLaneChange = (lane: LibraryLane) => {
    setSelectedLane(lane);
    fetchArticles(search, activeCategory, selectedChannel, selectedSort, false, 0, lane, matchupOnly);
  };

  const handleMatchupToggle = (v: boolean) => {
    setMatchupOnly(v);
    fetchArticles(search, activeCategory, selectedChannel, selectedSort, false, 0, selectedLane, v);
  };

  const handleChannelChange = (chan: string) => {
    setSelectedChannel(chan);
    fetchArticles(search, activeCategory, chan, selectedSort, false, 0, selectedLane, matchupOnly);
  };

  const handleSortChange = (sort: LibrarySort) => {
    setSelectedSort(sort);
    fetchArticles(search, activeCategory, selectedChannel, sort, false, 0, selectedLane, matchupOnly);
  };

  useEffect(() => {
    if (initialQ) {
      setSearch(initialQ);
      fetchArticles(initialQ, "lol", initialChannel, "date_desc", false, 0, initialLane, initialMatchup);
    } else {
      fetchArticles("", "lol", initialChannel, "date_desc", false, 0, initialLane, initialMatchup);
    }

    if (initialId) {
      openDetail(initialId);
    } else if (initialSrc) {
      fetch(`/api/library?source=${encodeURIComponent(initialSrc)}&category=all&limit=1`)
        .then((r) => r.json())
        .then((d) => {
          const id = d?.articles?.[0]?.id;
          if (id) openDetail(id);
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQ, initialId, initialSrc]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchArticles(search);
  };

  // 単一記事詳細取得
  const openDetail = async (id: number | string) => {
    setSelectedId(id);
    setDetailArticle(null);
    setDetailError(null);
    setDetailLoading(true);
    setCopied(false);
    try {
      const res = await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = await res.json();
      if (res.ok && data.article) {
        setDetailArticle(data.article);
      } else {
        setDetailError('記事を取得できませんでした。時間をおいて再試行してください。');
      }
    } catch {
      setDetailError("通信エラーにより記事を取得できませんでした。通信状態を確認して再試行してください。");
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => { setSelectedId(null); setDetailArticle(null); setDetailError(null); };

  const handleDelete = async () => {
    if (!detailArticle || deleting) return;
    if (!window.confirm(`「${detailArticle.title}」を保管庫から削除しますか？
（辞典・レーンガイドに統合済みの内容は消えません。直後なら元に戻せます）`)) return;
    setDeleting(true);
    try {
      const res = await fetch("/api/library", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: detailArticle.id }),
      });
      const d = await res.json();
      if (!res.ok || !d.success) throw new Error("削除に失敗しました。時間をおいて再試行してください。");
      const removedId = detailArticle.id;
      setArticles((prev) => prev.filter((a) => a.id !== removedId));
      setTotalCount((n) => Math.max(0, n - 1));
      closeDetail();
      setNotice({ ok: true, text: d.message, undoId: removedId });
    } catch {
      setNotice({ ok: false, text: "削除に失敗しました。時間をおいて再試行してください。" });
    } finally {
      setDeleting(false);
    }
  };

  const handleUndoDelete = async (id: number | string) => {
    try {
      const res = await fetch("/api/library", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, restore: true }),
      });
      const d = await res.json();
      if (!res.ok || !d.success) throw new Error("元に戻せませんでした。時間をおいて再試行してください。");
      setNotice({ ok: true, text: d.message });
      fetchArticles(search);
    } catch {
      setNotice({ ok: false, text: "元に戻せませんでした。時間をおいて再試行してください。" });
    }
  };

  const handleCopyContent = () => {
    if (!detailArticle) return;
    const body = detailArticle.content || detailArticle.raw_content || "";
    navigator.clipboard.writeText(`# ${detailArticle.title}\n\n${body}`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="min-h-screen bg-[#101012] text-zinc-100 flex flex-col font-sans">
      {/* 📖 メインコンテンツ */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-5 space-y-4">
        <div className="border-b border-zinc-800 pb-3">
          <h1 className="text-lg sm:text-xl font-black text-white">📚 攻略メモの保管庫</h1>
          <p className="text-xs text-zinc-400 mt-1">
            YouTube・X・コーチングノートから集めた攻略メモの保管庫です。レーンやチャンネル、言葉で検索できます。
          </p>
        </div>

        <PageGuide
          purpose="動画や記事から集めた攻略メモを探して読む画面です。"
          items={[
            { label: '朝のまとめ', desc: '直近で増えた攻略メモの要点（下のカード）' },
            { label: '絞り込みと検索', desc: 'レーン・チャンネル・言葉で探します' },
            { label: '記事の一覧', desc: '押すと本文が開きます' },
          ]}
          terms={[
            { term: 'レーン', meaning: '担当する道。トップ／ジャングル／ミッド／ボット／サポート' },
            { term: 'チャンネル', meaning: '動画の投稿元（YouTubeチャンネルなど）' },
          ]}
        />

        <DailyDigestCard />

        <LibraryControls
          activeCategory={activeCategory}
          counts={counts}
          search={search}
          setSearch={setSearch}
          totalCount={totalCount}
          loading={loading}
          channels={channels}
          selectedChannel={selectedChannel}
          selectedSort={selectedSort}
          selectedLane={selectedLane}
          matchupOnly={matchupOnly}
          laneCounts={laneCounts}
          onCategoryChange={handleCategoryChange}
          onSearchSubmit={handleSearchSubmit}
          onChannelChange={handleChannelChange}
          onSortChange={handleSortChange}
          onLaneChange={handleLaneChange}
          onMatchupToggle={handleMatchupToggle}
        />

        {/* 記事一覧グリッド / エラー・空状態 */}
        {loading ? (
          <div className="py-24 text-center text-amber-400 flex items-center justify-center gap-2">
            <RefreshCw size={20} className="animate-spin" />
            <span className="text-sm font-bold">攻略メモを検索中...</span>
          </div>
        ) : fetchError ? (
          <div className="py-16 px-4 text-center bg-rose-950/20 rounded-2xl border border-rose-800/50 space-y-3">
            <p className="text-sm font-black text-rose-300">⚠️ 攻略メモの取得に失敗しました</p>
            <p className="text-xs text-zinc-400">{fetchError}</p>
            <button
              type="button"
              onClick={() => fetchArticles()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer transition"
            >
              <RefreshCw size={13} />
              <span>再試行</span>
            </button>
          </div>
        ) : articles.length === 0 ? (
          <div className="py-16 px-4 text-center bg-zinc-900 rounded-2xl border border-zinc-800 space-y-3">
            <p className="text-sm font-black text-zinc-200">条件に一致する攻略メモが見つかりませんでした（絞り込み後の表示対象 0件）</p>
            <p className="text-xs text-zinc-400 leading-relaxed">
              絞り込みは重ねて効くため、条件が多いほど0件になりやすくなります。次の一手：検索語を短くする／レーンを「全レーン」にする（通常の初期表示はJGのみです）／チャンネルを「全チャンネル」にする／対面(VS)を外す／カテゴリを切り替える、の順に緩めてみてください。検索対象はタイトルと本文のみで、タグやチャンネル名では当たらない点にも注意してください。
            </p>
            <p className="text-xs text-zinc-400">
              下のボタンで検索語・レーン・チャンネル・対面(VS)をまとめて解除し、LoL戦術保管の全レーン・全チャンネルを表示できます。
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setActiveCategory("lol");
                setSelectedChannel("");
                setSelectedLane("ALL");
                setMatchupOnly(false);
                fetchArticles("", "lol", "", selectedSort, false, 0, "ALL", false);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black cursor-pointer transition"
            >
              絞り込み条件をリセット
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {articles.map((a) => (
                <ArticleCard key={a.id} article={a} onOpen={() => openDetail(a.id)} />
              ))}
            </div>

            {/* さらに読み込む（Load More）ボタン */}
            {articles.length < totalCount && (
              <div className="pt-4 pb-8 flex flex-col items-center justify-center gap-2">
                <button
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="px-6 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-amber-400 font-bold border border-zinc-700/80 hover:border-amber-500/50 transition cursor-pointer flex items-center gap-2 shadow-sm text-xs disabled:opacity-50"
                >
                  {loadingMore ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" />
                      <span>読み込み中...</span>
                    </>
                  ) : (
                    <>
                      <span>⬇️ さらに読み込む（次の{Math.min(20, totalCount - articles.length)}件）</span>
                      <span className="text-[11px] text-zinc-400 font-mono">
                        （残り{(totalCount - articles.length).toLocaleString('ja-JP')}件）
                      </span>
                    </>
                  )}
                </button>
                <div className="text-[11px] text-zinc-500 font-mono">
                  絞り込み後の表示対象 {totalCount.toLocaleString('ja-JP')}件中 {articles.length.toLocaleString('ja-JP')}件を表示中
                </div>
              </div>
            )}

            {articles.length >= totalCount && articles.length > 0 && (
              <div className="py-6 text-center text-xs text-zinc-500">
                ✅ 絞り込み後の表示対象 {totalCount.toLocaleString('ja-JP')}件をすべて表示しました
              </div>
            )}
          </div>
        )}
      </main>

      {/* 削除・取り消しの通知 */}
      {notice && (
        <div className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] max-w-[calc(100%-2rem)] px-4 py-2.5 rounded-xl border text-xs font-bold shadow-lg flex items-center gap-3 ${
          notice.ok ? "bg-emerald-950/90 border-emerald-800/60 text-emerald-400" : "bg-rose-950/90 border-rose-800/60 text-rose-400"
        }`}>
          <span className="min-w-0 break-words">{notice.text}</span>
          {notice.undoId != null && (
            <button
              onClick={() => handleUndoDelete(notice.undoId!)}
              className="shrink-0 px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 flex items-center gap-1 cursor-pointer"
            >
              <Undo2 size={12} /> 元に戻す
            </button>
          )}
          <button onClick={() => setNotice(null)} className="shrink-0 text-zinc-400 hover:text-zinc-200 cursor-pointer" title="閉じる">
            <X size={14} />
          </button>
        </div>
      )}

      {/* 記事詳細モーダル */}
      {selectedId && (
        <ArticleDetailModal
          detailArticle={detailArticle}
          detailLoading={detailLoading}
          detailError={detailError}
          copied={copied}
          deleting={deleting}
          onCopy={handleCopyContent}
          onDelete={handleDelete}
          onRetry={() => openDetail(selectedId)}
          onClose={closeDetail}
        />
      )}
    </div>
  );
}

export default function LibraryPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#101012] flex items-center justify-center text-amber-400">
        <div className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div>
      </div>
    }>
      <LibraryApp />
    </Suspense>
  );
}
