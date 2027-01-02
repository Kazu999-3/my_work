'use client';

import React, { useState, useEffect, useRef } from 'react';
import { 
  FileText, Copy, Check, BookOpen, Clock, Tag, ChevronDown, ChevronUp, Sparkles, ExternalLink, AlertCircle,
  Rocket, CheckSquare, Square, Share2, MessageSquare, ThumbsUp, Eye, Edit3, DollarSign, Layers, Compass
} from 'lucide-react';
import initialDraftsData from '@/data/note_drafts.json';
import PageGuide from '@/components/PageGuide';
import initialThreadsData from '@/data/note_threads.json';
import NoteEvidenceBoxPanel from './_note/NoteEvidenceBoxPanel';

interface NotePublishRecord {
  isPublished: boolean;
  publishedUrl?: string;
  publishedAt?: string;
  likes?: string;
  views?: string;
  notes?: string;
}

interface ThreadPost {
  index: number;
  text: string;
  charCount: number;
  isCta?: boolean;
  media?: {
    type: string;
    url: string;
    alt: string;
  };
}

interface ThreadData {
  title: string;
  updatedAt: string;
  posts: ThreadPost[];
}

interface NoteDraft {
  id: string;
  filename: string;
  title: string;
  meta: Record<string, string>;
  charCount: number;
  headings: Array<{ level: number; text: string }>;
  content: string;
  updatedAt: string;
}

export default function NoteDraftsPage() {
  const staticDrafts: NoteDraft[] = (initialDraftsData as any)?.drafts || [];
  const threadsMap: Record<string, ThreadData> = (initialThreadsData as any) || {};
  const [drafts, setDrafts] = useState<NoteDraft[]>(staticDrafts);
  const [loading, setLoading] = useState(staticDrafts.length === 0);
  const [selectedId, setSelectedId] = useState<string>(staticDrafts[0]?.id || '');
  const [copied, setCopied] = useState(false);
  const [showToc, setShowToc] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('all'); // 'all' | 'profile' | 'free_guide' | 'paid_master'

  // 🚀 X (Twitter) スレッド表示・コピー用ステート
  const [viewTab, setViewTab] = useState<'article' | 'thread'>('article');
  const [copiedPostIndex, setCopiedPostIndex] = useState<number | null>(null);
  const [copiedAllThread, setCopiedAllThread] = useState(false);

  // SPEC 68 #166: コピーは成功・失敗どちらも画面に表示する。
  // 失敗時は手動コピー用に本文を選択できるテキストエリアを出す。
  const [copyFeedback, setCopyFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
    manualText?: string;
  } | null>(null);
  const copyFeedbackTimerRef = useRef<number | null>(null);
  const clearCopyFeedbackTimer = () => {
    if (copyFeedbackTimerRef.current !== null) {
      window.clearTimeout(copyFeedbackTimerRef.current);
      copyFeedbackTimerRef.current = null;
    }
  };
  const copyText = async (
    text: string,
    successMessage: string,
    onSuccess?: () => void,
  ): Promise<boolean> => {
    clearCopyFeedbackTimer();
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('clipboard unavailable');
      }
      await navigator.clipboard.writeText(text);
      onSuccess?.();
      setCopyFeedback({ kind: 'success', message: successMessage });
      copyFeedbackTimerRef.current = window.setTimeout(() => {
        setCopyFeedback(null);
        copyFeedbackTimerRef.current = null;
      }, 3000);
      return true;
    } catch {
      // 失敗表示は手動コピーが終わるまで消さない（自動で閉じない）
      setCopyFeedback({
        kind: 'error',
        message:
          'コピーに失敗しました。下のテキストをタップ（クリック）して全選択し、手動でコピーしてください。',
        manualText: text,
      });
      return false;
    }
  };
  // 別の下書きへ切り替えたら、前の下書きに対するコピー結果表示は残さない
  useEffect(() => {
    clearCopyFeedbackTimer();
    setCopyFeedback(null);
    setCopied(false);
    setCopiedPostIndex(null);
    setCopiedAllThread(false);
  }, [selectedId]);

  // 🚀 公開ステータス＆メモのローカル永続化
  const [publishMap, setPublishMap] = useState<Record<string, NotePublishRecord>>({});
  const [showChecklist, setShowChecklist] = useState(false);
  const [showPublishPanel, setShowPublishPanel] = useState(false);
  const [tagsCopied, setTagsCopied] = useState(false);
  const [copiedSingleTag, setCopiedSingleTag] = useState<string | null>(null);
  const [checklistChecks, setChecklistChecks] = useState<Record<string, boolean>>({});

  // LocalStorageから公開ステータスを読み込み（ファイル側で published の場合は自動補完）
  useEffect(() => {
    try {
      const saved = localStorage.getItem('sovereign_note_publish_status');
      let parsed: Record<string, NotePublishRecord> = saved ? JSON.parse(saved) : {};

      // SPEC 20/21: 旧バージョンの固定ダミー既定値が localStorage に残っている場合は自動クリアする
      for (const k of Object.keys(parsed)) {
        const rec = parsed[k];
        if (
          rec &&
          rec.publishedAt === '2026-10-28' &&
          rec.views === '25' &&
          rec.likes === '13' &&
          (!rec.notes || rec.notes.includes('スキ率: 52% (25PV中13スキ)'))
        ) {
          parsed[k] = { ...rec, publishedAt: '', views: '', likes: '', notes: '' };
        }
      }
      
      // ドラフトのフロントマターから published 情報を取り込み（未実測の固定ダミー値は出さない）
      drafts.forEach((d) => {
        if (d.meta?.status === 'published' && !parsed[d.id]?.isPublished) {
          parsed[d.id] = {
            isPublished: true,
            publishedAt: d.meta.published_at || '',
            views: d.meta.page_views || '',
            likes: d.meta.likes || '',
            notes: d.meta.impressions ? `インプレッション: ${d.meta.impressions}回` : '',
          };
        }
      });
      setPublishMap(parsed);
      localStorage.setItem('sovereign_note_publish_status', JSON.stringify(parsed));
    } catch (e) {
      console.warn('Failed to load note publish status:', e);
    }
  }, [drafts]);

  // 公開ステータス保存ヘルパー
  const updatePublishRecord = (draftId: string, updates: Partial<NotePublishRecord>) => {
    setPublishMap((prev) => {
      const current = prev[draftId] || { isPublished: false };
      const updated = {
        ...prev,
        [draftId]: { ...current, ...updates }
      };
      try {
        localStorage.setItem('sovereign_note_publish_status', JSON.stringify(updated));
      } catch (e) {
        console.warn('Failed to save note publish status:', e);
      }
      return updated;
    });
  };

  // クライアント側での差分リフレッシュ（SWR・フェッチ失敗しても静的データで確実に表示）
  useEffect(() => {
    fetch('/api/note')
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.drafts) && data.drafts.length > 0) {
          setDrafts(data.drafts);
          // SPEC 68 #167: 空カテゴリで選択が空のときに先頭下書きを再選択しない
          if (!selectedId && selectedCategory === 'all') {
            setSelectedId(data.drafts[0].id);
          }
        }
      })
      .catch((err) => {
        console.warn('API fetch warning (using static fallback):', err);
      })
      .finally(() => setLoading(false));
  }, [selectedId, selectedCategory]);

  // SPEC 68 #167: 空カテゴリ選択時は selectedId が空になり、前の下書きを残さない。
  // 先頭へのフォールバックは「すべて」表示のときだけ（初期表示・データ差し替え用）。
  const currentDraft =
    drafts.find((d) => d.id === selectedId) ||
    (selectedCategory === 'all' ? drafts[0] : undefined);
  const currentThread: ThreadData | undefined = currentDraft ? threadsMap[currentDraft.id] : undefined;

  // 🚀 スレッドが存在するドラフト一覧を動的生成（新記事追加時も自動反映）
  const availableThreads = Object.keys(threadsMap).map((id) => {
    const draft = drafts.find((d) => d.id === id);
    const thread = threadsMap[id];
    let label = thread?.title || draft?.title || id;
    if (label.length > 20) label = label.slice(0, 18) + '…';
    return { id, label };
  });

  const handleCopy = () => {
    if (!currentDraft) return;
    setCopied(false);
    void copyText(currentDraft.content, '本文をコピーしました', () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  };

  const handleCopyPost = (index: number, text: string) => {
    setCopiedPostIndex(null);
    void copyText(text, `ポスト${index}をコピーしました`, () => {
      setCopiedPostIndex(index);
      setTimeout(() => setCopiedPostIndex(null), 2500);
    });
  };

  const handleCopyAllThread = () => {
    if (!currentThread || !currentThread.posts) return;
    const fullText = currentThread.posts.map(p => `【ポスト${p.index}】\n${p.text}`).join('\n\n---\n\n');
    setCopiedAllThread(false);
    void copyText(fullText, '全ポストをコピーしました', () => {
      setCopiedAllThread(true);
      setTimeout(() => setCopiedAllThread(false), 2500);
    });
  };

  // 簡易 Markdown レンダラー（スマホでの読みやすさ特化）
  const renderMarkdown = (text: string) => {
    const lines = text.split('\n');
    const elements: React.ReactNode[] = [];
    let inList = false;
    let listItems: string[] = [];

    const flushList = (key: string) => {
      if (listItems.length > 0) {
        elements.push(
          <ul key={key} className="space-y-2 my-3 pl-4 list-disc list-outside text-zinc-300 text-sm leading-relaxed">
            {listItems.map((item, idx) => (
              <li key={idx}>{parseInline(item)}</li>
            ))}
          </ul>
        );
        listItems = [];
      }
    };

    const parseInline = (str: string) => {
      // **太字** と *斜体/注釈* の変換
      const parts = str.split(/(\*\*.*?\*\*|\*[^*]+?\*)/g);
      return parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={i} className="text-amber-300 font-bold">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('*') && part.endsWith('*') && !part.startsWith('**')) {
          return (
            <span key={i} className="text-zinc-400 text-xs italic block text-center mt-1">
              {part.slice(1, -1)}
            </span>
          );
        }
        return part;
      });
    };

    lines.forEach((rawLine, index) => {
      const line = rawLine.replace(/\r$/, '');
      const trimmed = line.trim();

      // リスト項目の判定
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        inList = true;
        listItems.push(trimmed.slice(2));
        return;
      } else {
        if (inList) {
          flushList(`list-${index}`);
          inList = false;
        }
      }

      // H1 見出し
      if (line.startsWith('# ')) {
        elements.push(
          <h1 key={index} className="text-xl sm:text-2xl font-black text-amber-400 mt-6 mb-4 pb-2 border-b border-amber-500/30">
            {line.slice(2)}
          </h1>
        );
        return;
      }

      // H2 見出し
      if (line.startsWith('## ')) {
        const text = line.slice(3);
        const anchor = text.replace(/[^a-zA-Z0-9\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/g, '-');
        elements.push(
          <h2 id={anchor} key={index} className="text-lg sm:text-xl font-black text-zinc-100 mt-8 mb-3 pt-2 flex items-center gap-2 border-b border-zinc-800 pb-1.5">
            <span className="w-1.5 h-4 bg-amber-500 rounded-full inline-block"></span>
            {text}
          </h2>
        );
        return;
      }

      // H3 見出し
      if (line.startsWith('### ')) {
        elements.push(
          <h3 key={index} className="text-base sm:text-lg font-bold text-amber-200/90 mt-5 mb-2">
            {line.slice(4)}
          </h3>
        );
        return;
      }

      // 画像記法 ![alt](src)
      const imgMatch = line.match(/^!\[(.*?)\]\((.*?)\)$/);
      if (imgMatch) {
        const alt = imgMatch[1];
        const src = imgMatch[2];
        elements.push(
          <div key={index} className="my-4 rounded-xl overflow-hidden border border-zinc-800 bg-zinc-950 p-1.5 shadow-lg">
            <img 
              src={src} 
              alt={alt} 
              className="w-full h-auto object-contain rounded-lg max-h-96 mx-auto" 
              loading="lazy" 
            />
            {alt && (
              <p className="text-center text-xs text-zinc-400 mt-1.5 font-medium">
                {alt}
              </p>
            )}
          </div>
        );
        return;
      }

      // 引用
      if (line.startsWith('> ')) {
        elements.push(
          <blockquote key={index} className="border-l-4 border-amber-500/60 bg-amber-950/20 px-4 py-2.5 rounded-r-lg my-3 text-zinc-300 text-sm italic">
            {parseInline(line.slice(2))}
          </blockquote>
        );
        return;
      }

      // 有料境界線マーカー
      if (line.includes('<!-- PAID_BOUNDARY_HERE -->')) {
        elements.push(
          <div key={index} className="my-8 p-4 rounded-xl bg-gradient-to-r from-amber-500/20 via-yellow-500/10 to-amber-500/20 border-2 border-dashed border-amber-500/60 text-center shadow-lg">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500 text-black font-black text-xs uppercase tracking-wider mb-2">
              <DollarSign className="w-3.5 h-3.5" />
              <span>ここから有料エリア</span>
            </span>
            <p className="text-zinc-200 text-xs sm:text-sm font-bold">
              noteではここから先が購入者限定ゾーンになります
            </p>
          </div>
        );
        return;
      }

      // 区切り線
      if (trimmed === '---') {
        elements.push(<hr key={index} className="border-zinc-800 my-6" />);
        return;
      }

      // 空行
      if (!trimmed) {
        elements.push(<div key={index} className="h-3" />);
        return;
      }

      // 通常段落
      elements.push(
        <p key={index} className="text-zinc-200 text-sm sm:text-base leading-relaxed my-2.5">
          {parseInline(line)}
        </p>
      );
    });

    if (inList) {
      flushList('list-end');
    }

    return elements;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-300 flex items-center justify-center p-4">
        <div className="flex items-center gap-2 text-amber-400 font-bold">
          <Sparkles className="w-5 h-5 animate-spin" />
          <span>note下書きを読み込み中...</span>
        </div>
      </div>
    );
  }

  // フィルタリング後のドラフト一覧
  const filteredDrafts = drafts.filter((d) => {
    if (selectedCategory === 'all') return true;
    const cat = d.meta?.category || (d.id === 'profile_intro' ? 'profile' : 'free_guide');
    return cat === selectedCategory;
  });

  const hasDrafts = drafts.length > 0;

  // カテゴリを切り替えたら、表示中の下書きもそのカテゴリの先頭に合わせる。
  // SPEC 68 #167: 空カテゴリでは選択を空にし、前のカテゴリの下書きを表示し続けない。
  const selectCategory = (catId: string) => {
    setSelectedCategory(catId);
    const first = drafts.find((d) => {
      if (catId === 'all') return true;
      const c = d.meta?.category || (d.id === 'profile_intro' ? 'profile' : 'free_guide');
      return c === catId;
    });
    setSelectedId(first ? first.id : '');
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 pb-20">
      {/* 📱 スマホ用コントロールバー (lg未満で表示: 横スクロール廃止しドロップダウンに集約) */}
      <div className="lg:hidden sticky top-0 z-40 bg-zinc-950/95 backdrop-blur-md border-b border-zinc-800 px-3 py-2.5 space-y-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {[
            { id: 'all', label: 'すべて', icon: Layers },
            { id: 'profile', label: '自己紹介', icon: Sparkles },
            { id: 'free_guide', label: '無料攻略', icon: BookOpen },
            { id: 'paid_master', label: '有料マクロ', icon: DollarSign },
          ].map((cat) => {
            const Icon = cat.icon;
            const count = drafts.filter(d => {
              if (cat.id === 'all') return true;
              const c = d.meta?.category || (d.id === 'profile_intro' ? 'profile' : 'free_guide');
              return c === cat.id;
            }).length;
            return (
              <button
                key={cat.id}
                disabled={!hasDrafts}
                onClick={() => selectCategory(cat.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer flex items-center gap-1 border disabled:opacity-40 disabled:cursor-not-allowed ${
                  selectedCategory === cat.id
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/60 shadow-sm'
                    : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-200 border-zinc-800'
                } min-h-[44px]`}
              >
                <Icon className="w-3 h-3 text-amber-400" />
                <span>{cat.label}</span>
                <span className="text-xs opacity-70">({count})</span>
              </button>
            );
          })}
        </div>

        {/* 🚀 Xスレッド切り替え用クイックピル（スマホで即座に切り替え可能） */}
        {viewTab === 'thread' && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 border-t border-zinc-800 pt-2">
            <span className="text-xs font-bold text-sky-400 uppercase tracking-wider shrink-0 flex items-center gap-1">
              <Share2 className="w-3 h-3" />
              <span>スレッド切替:</span>
            </span>
            {availableThreads.map((t) => {
              const isSelected = selectedId === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setSelectedId(t.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer shrink-0 border ${
                    isSelected
                      ? 'bg-sky-500 text-black border-sky-400 font-black shadow-md'
                      : 'bg-zinc-900 text-zinc-300 hover:text-white border-zinc-700'
                  } min-h-[44px]`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-2">
          {/* ドロップダウン式記事セレクター */}
          <select
            value={selectedId}
            disabled={filteredDrafts.length === 0}
            onChange={(e) => setSelectedId(e.target.value)}
            className="flex-1 bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-200 rounded-xl px-3 py-2 focus:outline-none focus:border-amber-500 cursor-pointer truncate disabled:opacity-40 disabled:cursor-not-allowed min-h-[44px]"
          >
            {filteredDrafts.length === 0 && (
              <option value="">{hasDrafts ? 'このカテゴリの下書きはありません' : '下書きがまだありません'}</option>
            )}
            {filteredDrafts.map((d) => {
              const hasThread = !!threadsMap[d.id];
              return (
                <option key={d.id} value={d.id}>
                  {hasThread ? '📱 ' : ''}{publishMap[d.id]?.isPublished ? '✓ ' : ''}{d.title} ({d.charCount.toLocaleString()}字)
                </option>
              );
            })}
          </select>

          {/* 全文コピーボタン */}
          <button
            onClick={handleCopy}
            disabled={!currentDraft}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition shrink-0 cursor-pointer shadow-md disabled:opacity-40 disabled:cursor-not-allowed ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-amber-500 hover:bg-amber-400 text-black font-black shadow-amber-500/20'
            } min-h-[44px]`}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>コピー済</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>コピー</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ページ見出し・目的説明 */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-4 pb-1">
        <div className="border-b border-zinc-800 pb-3">
          <h1 className="text-lg sm:text-xl font-black text-white">📝 note下書き</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            試合の記録や攻略メモをもとに作ったnote記事・X投稿の下書きを確認・コピーし、公開したかどうかを管理できます。
          </p>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-3">
        <PageGuide
          purpose="note記事とX投稿の下書きを確認し、コピーして公開する準備をする画面です。"
          items={[
            { label: '下書きの一覧', desc: 'PCは左、スマホは上の切り替えから選びます' },
            { label: '本文', desc: '選んだ下書きの中身。コピーボタンでそのまま貼れます' },
            { label: '公開の記録', desc: '公開したかどうかとURLを残せます' },
          ]}
          terms={[
            { term: 'スレッド', meaning: 'Xで連なった投稿のこと' },
          ]}
        />
      </div>

      {/* 🖥️ 2カラムメインコンテナ (PC: 左に記事一覧 / 右に本文プレビュー) */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 flex gap-6 items-start">
        {/* 📚 左サイドバー: 記事一覧リスト (PCのみ常時表示) */}
        <aside className="hidden lg:flex flex-col w-80 shrink-0 bg-zinc-950/80 border border-zinc-800 rounded-2xl p-3.5 shadow-xl sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto space-y-3">
          {/* カテゴリ切り替えボタン群 */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-zinc-900 rounded-xl border border-zinc-800">
            {[
              { id: 'all', label: 'すべて', icon: Layers },
              { id: 'profile', label: '自己紹介', icon: Sparkles },
              { id: 'free_guide', label: '無料攻略', icon: BookOpen },
              { id: 'paid_master', label: '有料マクロ', icon: DollarSign },
            ].map((cat) => {
              const Icon = cat.icon;
              const count = drafts.filter(d => {
                if (cat.id === 'all') return true;
                const c = d.meta?.category || (d.id === 'profile_intro' ? 'profile' : 'free_guide');
                return c === cat.id;
              }).length;
              return (
                <button
                  key={cat.id}
                  disabled={!hasDrafts}
                  onClick={() => selectCategory(cat.id)}
                  className={`px-2 py-1.5 rounded-lg text-xs font-bold transition flex items-center justify-between cursor-pointer border disabled:opacity-40 disabled:cursor-not-allowed ${
                    selectedCategory === cat.id
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/60 shadow-sm'
                      : 'bg-transparent text-zinc-400 hover:text-zinc-200 border-transparent hover:bg-zinc-800'
                  } min-h-[44px]`}
                >
                  <span className="flex items-center gap-1.5">
                    <Icon className="w-3 h-3 text-amber-400" />
                    <span>{cat.label}</span>
                  </span>
                  <span className="text-xs opacity-75 font-mono">({count})</span>
                </button>
              );
            })}
          </div>

          <div className="border-t border-zinc-800/80 pt-2 pb-1 flex items-center justify-between text-xs text-zinc-400 font-bold px-1">
            <span>下書き記事 ({filteredDrafts.length}件)</span>
            <span>クリックで切替</span>
          </div>

          {/* 縦スクロール記事カードリスト */}
          {filteredDrafts.length === 0 && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 text-xs text-zinc-400 space-y-2">
              <p>{hasDrafts ? 'このカテゴリの下書きはありません' : '下書きがまだ登録されていません。'}</p>
              {hasDrafts && (
                <button
                  type="button"
                  onClick={() => selectCategory('all')}
                  className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-black cursor-pointer transition min-h-[44px]"
                >
                  「すべて」で全下書きを見る
                </button>
              )}
            </div>
          )}
          <div className="space-y-1.5 overflow-y-auto pr-0.5">
            {filteredDrafts.map((d) => {
              const isSelected = d.id === selectedId;
              const isPub = publishMap[d.id]?.isPublished;
              const isPaid = d.meta?.category === 'paid_master' || d.meta?.pricing === '500';

              return (
                <button
                  key={d.id}
                  onClick={() => setSelectedId(d.id)}
                  className={`w-full text-left p-3 rounded-xl transition cursor-pointer border flex flex-col gap-1.5 ${
                    isSelected
                      ? 'bg-amber-500/15 border-amber-500/60 text-white shadow-md'
                      : 'bg-zinc-900/50 border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-900 hover:border-zinc-700'
                  } min-h-[44px]`}
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <span className="font-bold text-xs leading-snug line-clamp-2">
                      {d.title}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap text-xs">
                    <span className="text-zinc-400 font-mono">
                      {d.charCount.toLocaleString()}字
                    </span>
                    {isPaid && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold">
                        有料
                      </span>
                    )}
                    {isPub && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 font-bold">
                        公開済
                      </span>
                    )}
                    {threadsMap[d.id] && (
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-400 border border-sky-500/40 font-bold flex items-center gap-0.5">
                        <Share2 className="w-2.5 h-2.5" />
                        <span>Xスレッド</span>
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* 📖 右メインエリア: 選択中記事プレビュー＆アクション */}
        {currentDraft ? (
          <main className="flex-1 min-w-0 space-y-4">
            {/* PC向け上部固定アクションバー */}
            <div className="hidden lg:flex items-center justify-between gap-4 bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 shadow-md sticky top-20 z-30 backdrop-blur-md">
              <div className="min-w-0 flex-1">
                <div className="text-xs text-amber-400 font-bold uppercase tracking-wider">
                  選択中の下書き
                </div>
                <h2 className="text-sm font-black text-white truncate mt-0.5">
                  {currentDraft.title}
                </h2>
              </div>
              <button
                onClick={handleCopy}
                className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition shrink-0 cursor-pointer shadow-lg ${
                  copied
                    ? 'bg-emerald-600 text-white'
                    : 'bg-amber-500 hover:bg-amber-400 text-black font-black shadow-amber-500/20'
                } min-h-[44px]`}
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>コピー完了！</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>note用に全文コピー</span>
                  </>
                )}
              </button>
            </div>

            {/* 📖 本文プレビュー / 📱 Xスレッド 切替タブ */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 bg-zinc-900/60 border border-zinc-800 rounded-2xl p-2">
                <div className="flex items-center gap-1.5 p-1 bg-zinc-950 rounded-xl border border-zinc-800">
                  <button
                    onClick={() => setViewTab('article')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      viewTab === 'article'
                        ? 'bg-amber-500 text-black shadow font-black'
                        : 'text-zinc-400 hover:text-zinc-200'
                    } min-h-[44px]`}
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>note本文</span>
                  </button>
                  <button
                    onClick={() => setViewTab('thread')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer relative ${
                      viewTab === 'thread'
                        ? 'bg-sky-500 text-white shadow font-black'
                        : 'text-zinc-400 hover:text-zinc-200'
                    } min-h-[44px]`}
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>X拡散スレッド{currentThread ? '' : '（未作成）'}</span>
                    {currentThread && (
                      <span className="px-1.5 py-0.5 rounded-full bg-sky-400/30 text-sky-200 text-xs font-mono font-bold">
                        {currentThread.posts.length}
                      </span>
                    )}
                  </button>
                </div>

                {viewTab === 'thread' && currentThread && (
                  <button
                    onClick={handleCopyAllThread}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer border ${
                      copiedAllThread
                        ? 'bg-emerald-600 border-emerald-500 text-white'
                        : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200'
                    } min-h-[44px]`}
                  >
                    {copiedAllThread ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-white" />
                        <span>全ポストコピー済！</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-zinc-400" />
                        <span>全ポスト一括コピー</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* 🚀 Xスレッド一覧ナビゲーションバー（どの画面サイズでも常時即時切り替え可能） */}
              {viewTab === 'thread' && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar p-2 bg-sky-950/20 border border-sky-900/40 rounded-xl">
                  <span className="text-xs font-bold text-sky-400 uppercase tracking-wider shrink-0 flex items-center gap-1 px-1">
                    <Share2 className="w-3.5 h-3.5" />
                    <span>スレッド選択:</span>
                  </span>
                  {availableThreads.map((t) => {
                    const isSelected = selectedId === t.id;
                    return (
                      <button
                        key={t.id}
                        onClick={() => setSelectedId(t.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer shrink-0 border shadow-sm ${
                          isSelected
                            ? 'bg-sky-500 text-black border-sky-400 font-black scale-105'
                            : 'bg-zinc-900/90 text-zinc-300 hover:text-white border-zinc-700 hover:bg-zinc-800'
                        } min-h-[44px]`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {viewTab === 'article' ? (
              <>
                <div className="mb-4">
                  <NoteEvidenceBoxPanel
                    draftTitle={currentDraft.title}
                    draftMeta={currentDraft.meta}
                    onCopyText={copyText}
                  />
                </div>
                {/* 記事メタ情報カード */}
                <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 sm:p-5 mb-4 shadow-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
              <div className="flex items-center gap-2 flex-wrap">
                {publishMap[currentDraft.id]?.isPublished ? (
                  <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-400 font-mono text-xs font-black border border-emerald-500/40 flex items-center gap-1">
                    <Rocket className="w-3 h-3" />
                    <span>公開済み</span>
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-mono text-xs font-bold border border-amber-500/40">
                    📝 下書き推敲中
                  </span>
                )}
                
                <span className="px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300 text-xs font-mono flex items-center gap-1">
                  <Clock className="w-3 h-3 text-zinc-400" />
                  {currentDraft.charCount.toLocaleString()} 文字
                </span>

                <span className={`px-2 py-0.5 rounded-md text-xs font-mono font-bold flex items-center gap-1 ${
                  currentDraft.title.length <= 32 
                    ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/60' 
                    : 'bg-rose-950/60 text-rose-300 border border-rose-800/60'
                }`}>
                  タイトル {currentDraft.title.length}/32文字 {currentDraft.title.length <= 32 ? '✓' : '⚠️'}
                </span>

                {currentDraft.meta?.patch && (
                  <span className="px-2 py-0.5 rounded-md bg-purple-950/60 text-purple-300 border border-purple-800/60 text-xs font-bold">
                    🛡️ パッチ {String(currentDraft.meta.patch).replace(/^1(\d)\./, '2$1.')}
                  </span>
                )}

                {currentDraft.meta?.target_rank && (
                  <span className="px-2 py-0.5 rounded-md bg-blue-950/60 text-blue-300 border border-blue-800/60 text-xs font-bold">
                    🎯 {currentDraft.meta.target_rank}
                  </span>
                )}

                {currentDraft.meta?.pricing && currentDraft.meta.pricing !== 'free' && (
                  <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/50 text-xs font-black">
                    💰 有料（{currentDraft.meta.pricing}円）
                  </span>
                )}
              </div>

              {/* note直リンク（公開URLがある場合） */}
              {publishMap[currentDraft.id]?.publishedUrl && (
                <a
                  href={publishMap[currentDraft.id].publishedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 transition shadow-sm min-h-[44px]"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>noteを開く</span>
                </a>
              )}
            </div>

            <h1 className="text-base sm:text-xl font-black text-white leading-snug mb-3">
              {currentDraft.title}
            </h1>

            {/* クイックツールバー（チェックリスト ＆ 公開ステータス管理） */}
            <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-zinc-800">
              <button
                onClick={() => {
                  setShowChecklist(!showChecklist);
                  setShowPublishPanel(false);
                }}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer border ${
                  showChecklist 
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/50' 
                    : 'bg-zinc-950 text-zinc-300 hover:text-white border-zinc-800'
                } min-h-[44px]`}
              >
                <CheckSquare className="w-3.5 h-3.5 text-amber-400" />
                <span>公開前チェックリスト</span>
                {showChecklist ? <ChevronUp className="w-3 h-3 ml-auto" /> : <ChevronDown className="w-3 h-3 ml-auto" />}
              </button>

              <button
                onClick={() => {
                  setShowPublishPanel(!showPublishPanel);
                  setShowChecklist(false);
                }}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer border ${
                  showPublishPanel 
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50' 
                    : publishMap[currentDraft.id]?.isPublished
                      ? 'bg-emerald-950/30 text-emerald-300 border-emerald-800/40'
                      : 'bg-zinc-950 text-zinc-300 hover:text-white border-zinc-800'
                } min-h-[44px]`}
              >
                <Rocket className="w-3.5 h-3.5 text-emerald-400" />
                <span>{publishMap[currentDraft.id]?.isPublished ? '公開データ・メモ' : '投稿完了・ステータス'}</span>
                {showPublishPanel ? <ChevronUp className="w-3 h-3 ml-auto" /> : <ChevronDown className="w-3 h-3 ml-auto" />}
              </button>
            </div>

            {/* 📋 ① 公開前チェックリストパネル */}
            {showChecklist && (
              <div className="mt-4 p-4 rounded-xl bg-zinc-950/90 border border-amber-500/30 space-y-3 animate-in fade-in duration-200">
                <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
                  <h3 className="text-xs font-black text-amber-400 flex items-center gap-1.5">
                    <CheckSquare className="w-4 h-4" />
                    <span>note投稿前の4大セルフチェック</span>
                  </h3>
                  <span className="text-xs text-zinc-400">公開直前の最終確認</span>
                </div>

                <div className="space-y-2.5 text-xs text-zinc-300">
                  {/* チェック1: タイトル32文字 */}
                  <div className="flex items-start gap-2.5 p-2 rounded-lg bg-zinc-900/60 border border-zinc-800/80">
                    <div className="mt-0.5 text-amber-400">
                      {currentDraft.title.length <= 32 ? <Check className="w-4 h-4 text-emerald-400" /> : <AlertCircle className="w-4 h-4 text-rose-400" />}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-zinc-200">タイトル32文字以内（一覧視認性）</span>
                        <span className={`font-mono text-xs font-bold ${currentDraft.title.length <= 32 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {currentDraft.title.length} / 32文字
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        {currentDraft.title.length <= 32 ? 'スマホ・一覧で途切れず綺麗に表示されます！' : '32文字を超えているためスマホ一覧で末尾が「…」と途切れる可能性があります。'}
                      </p>
                    </div>
                  </div>

                  {/* チェック2: 推奨タグの候補リスト ＆ ワンタップコピー */}
                  {(() => {
                    const isProfile = currentDraft.id === 'profile_intro' || currentDraft.title.includes('自己紹介');
                    let detectedChamp = '';
                    if (currentDraft.title.includes('ザイラ') || currentDraft.content.includes('ザイラ')) detectedChamp = '#ザイラ';
                    else if (currentDraft.title.includes('ウーコン') || currentDraft.content.includes('ウーコン')) detectedChamp = '#ウーコン';
                    else if (currentDraft.title.includes('リリア') || currentDraft.content.includes('リリア')) detectedChamp = '#リリア';
                    else if (currentDraft.title.includes('オラフ') || currentDraft.content.includes('オラフ')) detectedChamp = '#オラフ';
                    else if (currentDraft.meta?.champion) detectedChamp = `#${currentDraft.meta.champion}`;

                    const coreTags = isProfile
                      ? ['#自己紹介', '#はじめてのnote', '#LeagueofLegends', '#LoL', '#ジャングル', '#コミュニティ運営']
                      : ['#LeagueofLegends', '#LoL', '#ジャングル', ...(detectedChamp ? [detectedChamp] : []), '#低ランク脱出'];
                    
                    const audienceTags = isProfile
                      ? [
                          { tag: '#社会人ゲーマー', desc: '昼は会社員・夜はリフトの同世代に刺さる' },
                          { tag: '#個人開発', desc: 'Bot開発や自動化に関心あるIT層向け' },
                          { tag: '#LoL初心者', desc: '治安の良い温かいKTMを探す初心者向け' },
                          { tag: '#ランク戦', desc: 'ブロンズ〜プラチナ奮闘記を読みたい層向け' }
                        ]
                      : [
                          { tag: '#初心者向け攻略', desc: 'アイアン〜ゴールドで伸び悩む読者向け' },
                          { tag: '#ゲーム攻略', desc: 'note全体のゲーム読者向け' },
                          { tag: '#シルバー脱出', desc: 'シルバー帯で勝てない読者の検索対策' },
                          { tag: '#プラチナ昇格', desc: '勝率6割でプラチナ到達の実績に惹かれる層向け' },
                          { tag: '#ソロキュー', desc: '味方に依存せず一人で勝ちたい層向け' }
                        ];

                    const handleCopySingle = (tag: string) => {
                      setCopiedSingleTag(null);
                      void copyText(tag, `${tag} をコピーしました`, () => {
                        setCopiedSingleTag(tag);
                        setTimeout(() => setCopiedSingleTag(null), 1800);
                      });
                    };

                    const handleCopyAll = () => {
                      setTagsCopied(false);
                      void copyText(coreTags.join(' '), '王道タグセットをコピーしました', () => {
                        setTagsCopied(true);
                        setTimeout(() => setTagsCopied(false), 2000);
                      });
                    };

                    return (
                      <div className="p-3 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-3">
                        {/* ヘッダー＆一括コピーボタン */}
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-bold text-zinc-100 flex items-center gap-1.5 text-xs">
                            <Tag className="w-3.5 h-3.5 text-amber-400" />
                            <span>タグ候補リスト（タップで即時コピー）</span>
                          </span>
                          <button
                            onClick={handleCopyAll}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 shadow-sm ${
                              tagsCopied ? 'bg-emerald-600 text-white' : 'bg-amber-500 hover:bg-amber-400 text-black font-black'
                            } min-h-[44px]`}
                          >
                            {tagsCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{tagsCopied ? '王道セットをコピー完了！' : '👑 王道セットを一括コピー'}</span>
                          </button>
                        </div>

                        {/* 王道必須セット */}
                        <div className="space-y-1">
                          <span className="text-xs font-bold text-amber-300/90 uppercase tracking-wider block">
                            【👑 王道・必須セット】（note公式・検索対策）
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {coreTags.map((t) => (
                              <button
                                key={t}
                                onClick={() => handleCopySingle(t)}
                                className={`px-2 py-0.5 rounded-md text-xs font-mono font-bold transition cursor-pointer flex items-center gap-1 border ${
                                  copiedSingleTag === t
                                    ? 'bg-emerald-600 text-white border-emerald-500 scale-105'
                                    : 'bg-zinc-800/80 hover:bg-zinc-700 text-amber-300 border-amber-500/30'
                                } min-h-[44px]`}
                              >
                                <span>{t}</span>
                                {copiedSingleTag === t && <Check className="w-2.5 h-2.5 text-white" />}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* 読者層拡大・追加候補 */}
                        <div className="space-y-1.5 pt-1 border-t border-zinc-800/60">
                          <span className="text-xs font-bold text-zinc-400 uppercase tracking-wider block">
                            【🎯 追加候補】（読者層に合わせて自由にチョイス）
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {audienceTags.map(({ tag, desc }) => (
                              <button
                                key={tag}
                                onClick={() => handleCopySingle(tag)}
                                className={`p-1.5 rounded-lg text-left transition cursor-pointer border flex items-center justify-between gap-1.5 ${
                                  copiedSingleTag === tag
                                    ? 'bg-emerald-950/60 border-emerald-500/60 text-emerald-200'
                                    : 'bg-black/40 hover:bg-zinc-800/60 border-zinc-800/80 text-zinc-300'
                                } min-h-[44px]`}
                              >
                                <div className="truncate">
                                  <span className="font-mono font-bold text-xs text-zinc-200 block truncate">{tag}</span>
                                  <span className="text-xs text-zinc-400 block truncate">{desc}</span>
                                </div>
                                <span className="text-xs font-bold shrink-0 text-amber-400/80">
                                  {copiedSingleTag === tag ? '✓ コピー済' : 'コピー'}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* チェック3: 見出し画像・目次・コピー確認 */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <label className="flex items-center gap-2 p-2 rounded-lg bg-zinc-900/40 border border-zinc-800/60 cursor-pointer">
                      <input 
                        type="checkbox"
                        checked={!!checklistChecks[`${currentDraft.id}_cover`]}
                        onChange={(e) => setChecklistChecks({...checklistChecks, [`${currentDraft.id}_cover`]: e.target.checked})}
                        className="rounded border-zinc-700 text-amber-500 focus:ring-0" 
                      />
                      <span className="text-xs text-zinc-300">見出し画像（サムネ）設定済み</span>
                    </label>

                    <label className="flex items-center gap-2 p-2 rounded-lg bg-zinc-900/40 border border-zinc-800/60 cursor-pointer">
                      <input 
                        type="checkbox"
                        checked={!!checklistChecks[`${currentDraft.id}_copy`]}
                        onChange={(e) => setChecklistChecks({...checklistChecks, [`${currentDraft.id}_copy`]: e.target.checked})}
                        className="rounded border-zinc-700 text-amber-500 focus:ring-0" 
                      />
                      <span className="text-xs text-zinc-300">noteエディタに全文ペースト完了</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* 🚀 ② 公開ステータス設定 ＆ URL・メモ記録パネル */}
            {showPublishPanel && (
              <div className="mt-4 p-4 rounded-xl bg-zinc-950/90 border border-emerald-500/30 space-y-3.5 animate-in fade-in duration-200">
                <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
                  <h3 className="text-xs font-black text-emerald-400 flex items-center gap-1.5">
                    <Rocket className="w-4 h-4" />
                    <span>投稿ステータス ＆ 公開後データ記録</span>
                  </h3>
                  <span className="text-xs text-zinc-400">端末に自動保存</span>
                </div>

                {/* 公開トグルスイッチ */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-zinc-900/70 border border-zinc-800">
                  <div>
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                      <span>この記事のステータス:</span>
                      {publishMap[currentDraft.id]?.isPublished ? (
                        <span className="text-emerald-400 font-black">【🚀 公開済み】</span>
                      ) : (
                        <span className="text-amber-400 font-bold">【📝 下書き作成中】</span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {publishMap[currentDraft.id]?.isPublished 
                        ? 'タブや一覧で「公開済」バッジが表示されています。' 
                        : 'noteに投稿完了したらオンにしてください。'}
                    </p>
                  </div>

                  <button
                    onClick={() => {
                      const current = publishMap[currentDraft.id] || { isPublished: false };
                      updatePublishRecord(currentDraft.id, {
                        isPublished: !current.isPublished,
                        publishedAt: !current.isPublished ? new Date().toISOString().split('T')[0] : current.publishedAt
                      });
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer shadow-sm ${
                      publishMap[currentDraft.id]?.isPublished
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700'
                    } min-h-[44px]`}
                  >
                    {publishMap[currentDraft.id]?.isPublished ? '公開中（解除する）' : '🚀 投稿完了にする'}
                  </button>
                </div>

                {/* note公開URL入力 */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-zinc-300 flex items-center gap-1">
                    <Share2 className="w-3 h-3 text-emerald-400" />
                    <span>公開したnote記事のURL</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="url"
                      placeholder="https://note.com/kazu311/n/..."
                      value={publishMap[currentDraft.id]?.publishedUrl || ''}
                      onChange={(e) => updatePublishRecord(currentDraft.id, { publishedUrl: e.target.value })}
                      className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                    />
                    {publishMap[currentDraft.id]?.publishedUrl && (
                      <a
                        href={publishMap[currentDraft.id].publishedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-emerald-400 text-xs font-bold flex items-center gap-1 border border-zinc-700 shrink-0 min-h-[44px]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>開く</span>
                      </a>
                    )}
                  </div>
                </div>

                {/* スキ数 ＆ PV数 ＆ 所感メモ */}
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-zinc-400 flex items-center gap-1">
                        <ThumbsUp className="w-3 h-3 text-rose-400" />
                        <span>スキ数</span>
                      </label>
                      <input
                        type="text"
                        placeholder="例: 15"
                        value={publishMap[currentDraft.id]?.likes || ''}
                        onChange={(e) => updatePublishRecord(currentDraft.id, { likes: e.target.value })}
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-zinc-400 flex items-center gap-1">
                        <Eye className="w-3 h-3 text-cyan-400" />
                        <span>PV数</span>
                      </label>
                      <input
                        type="text"
                        placeholder="例: 350"
                        value={publishMap[currentDraft.id]?.views || ''}
                        onChange={(e) => updatePublishRecord(currentDraft.id, { views: e.target.value })}
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-zinc-400 flex items-center gap-1">
                      <MessageSquare className="w-3 h-3 text-amber-400" />
                      <span>読者の反応・所感メモ</span>
                    </label>
                    <textarea
                      placeholder="例: 投稿初日にザイラ使いの方から参考になったとコメントあり。次回はルーン解説を深掘り予定。"
                      rows={2}
                      value={publishMap[currentDraft.id]?.notes || ''}
                      onChange={(e) => updatePublishRecord(currentDraft.id, { notes: e.target.value })}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 resize-none"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* 目次トグルボタン */}
            {currentDraft.headings.length > 0 && (
              <div className="mt-3 pt-3 border-t border-zinc-800/80">
                <button
                  onClick={() => setShowToc(!showToc)}
                  className="flex items-center justify-between w-full text-xs font-bold text-zinc-400 hover:text-zinc-200 cursor-pointer min-h-[44px]"
                >
                  <span className="flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-amber-400" />
                    <span>目次（全 {currentDraft.headings.length} 項目）</span>
                  </span>
                  {showToc ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>

                {showToc && (
                  <div className="mt-3 bg-zinc-950/70 rounded-xl p-3 border border-zinc-800/60 space-y-1.5">
                    {currentDraft.headings.map((h, i) => (
                      <a
                        key={i}
                        href={`#${h.text.replace(/[^a-zA-Z0-9\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/g, '-')}`}
                        onClick={() => setShowToc(false)}
                        className={`block text-xs text-zinc-300 hover:text-amber-300 transition truncate ${
                          h.level === 3 ? 'pl-4 text-zinc-400' : 'font-bold'
                        } min-h-[44px]`}
                      >
                        {h.text}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 本文リーダー */}
          <article className="bg-zinc-950/60 border border-zinc-800/70 rounded-2xl p-4 sm:p-7 shadow-2xl">
            {renderMarkdown(currentDraft.content)}
          </article>

          {/* フッターアクションバー */}
          <div className="mt-8 p-4 bg-zinc-900/60 border border-zinc-800 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
            <div>
              <p className="text-xs font-bold text-zinc-300">
                読み終わったらそのままコピー！
              </p>
              <p className="text-xs text-zinc-500">
                スマホの note アプリの新規投稿画面に直接ペーストできます。
              </p>
            </div>
            <button
              onClick={handleCopy}
              className={`w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-lg ${
                copied
                  ? 'bg-emerald-600 text-white'
                  : 'bg-amber-500 hover:bg-amber-400 text-black shadow-amber-500/20'
              } min-h-[44px]`}
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>クリップボードにコピーしました！</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>note用に全文コピー</span>
                </>
              )}
            </button>
          </div>
        </>
      ) : (
        /* 📱 X (Twitter) スレッド専用ビュー */
        <div className="space-y-4">
          {currentThread ? (
            <>
              {/* スレッド案内カード */}
              <div className="bg-sky-950/30 border border-sky-800/50 rounded-2xl p-4 sm:p-5 shadow-xl">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300 font-mono text-xs font-black border border-sky-500/40 flex items-center gap-1">
                        <Share2 className="w-3 h-3" />
                        <span>X拡散スレッド</span>
                      </span>
                      <span className="text-xs text-zinc-400 font-bold">
                        全 {currentThread.posts.length} ポスト構成
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-zinc-200">
                      {currentThread.title}
                    </h3>
                  </div>
                </div>

                <div className="mt-3 p-3 bg-zinc-950/70 border border-zinc-800/80 rounded-xl text-xs text-zinc-400 leading-relaxed flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="text-zinc-200 font-bold">💡 X運用の重要ポイント: </span>
                    1ポスト目（親ツイート）にnoteのURLを直貼りすると、Xのアルゴリズムで表示回数が激減します。URLは必ずスレッドの最後である
                    <span className="text-sky-300 font-bold">「4ポスト目の本文」</span>
                    に貼って投稿してください。
                  </div>
                </div>
              </div>

              {/* タイムライン風ポスト一覧 */}
              <div className="space-y-4">
                {currentThread.posts.map((post) => {
                  const isCopiedThis = copiedPostIndex === post.index;
                  const isOverLimit = post.charCount > 140;

                  return (
                    <div
                      key={post.index}
                      className={`bg-zinc-950/80 border rounded-2xl p-4 sm:p-6 shadow-xl transition relative ${
                        post.isCta
                          ? 'border-amber-500/50 bg-amber-950/10'
                          : 'border-zinc-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2">
                          <span className={`px-2.5 py-1 rounded-lg text-xs font-black font-mono flex items-center gap-1.5 ${
                            post.isCta
                              ? 'bg-amber-500 text-black'
                              : 'bg-zinc-800 text-zinc-200 border border-zinc-700'
                          }`}>
                            <span>ポスト {post.index}/{currentThread.posts.length}</span>
                          </span>

                          <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded-md border ${
                            isOverLimit
                              ? 'bg-rose-950/60 text-rose-300 border-rose-800'
                              : 'bg-zinc-900 text-zinc-400 border-zinc-800'
                          }`}>
                            {post.charCount}/140文字 {isOverLimit ? '⚠️超過' : '✓'}
                          </span>

                          {post.isCta && (
                            <span className="text-xs font-bold text-amber-400 hidden sm:inline">
                              🎯 note誘導（リプ欄にURL）
                            </span>
                          )}
                        </div>

                        <button
                          onClick={() => handleCopyPost(post.index, post.text)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-md ${
                            isCopiedThis
                              ? 'bg-emerald-600 text-white'
                              : 'bg-sky-500 hover:bg-sky-400 text-black font-black'
                          } min-h-[44px]`}
                        >
                          {isCopiedThis ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>コピー完了！</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>このポストをコピー</span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* ポスト本文 */}
                      <div className="text-zinc-200 text-sm leading-relaxed whitespace-pre-wrap font-sans bg-zinc-900/40 p-4 rounded-xl border border-zinc-800">
                        {post.text}
                      </div>

                      {/* 添付メディアプレビュー */}
                      {post.media && (
                        <div className="mt-3 p-3 bg-zinc-900/60 rounded-xl border border-zinc-800">
                          <div className="text-xs font-bold text-amber-300 mb-2 flex items-center gap-1.5">
                            <span>🖼️ 添付推奨画像:</span>
                            {post.media.alt && <span className="text-zinc-400 text-xs">{post.media.alt}</span>}
                          </div>
                          <div className="rounded-lg overflow-hidden border border-zinc-800 max-w-md">
                            <img
                              src={post.media.url}
                              alt={post.media.alt || '添付画像'}
                              className="w-full h-auto object-cover"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="bg-zinc-950/60 border border-zinc-800 rounded-2xl p-8 sm:p-12 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mx-auto text-zinc-500">
                <Share2 className="w-6 h-6 text-sky-400/60" />
              </div>
              <h3 className="text-base font-bold text-zinc-200">
                この下書きのXスレッドはまだ作成されていません
              </h3>
              <p className="text-sm text-zinc-400 max-w-md mx-auto leading-relaxed">
                {availableThreads.length > 0
                  ? '以下のボタンを押すと、作成済みのX拡散スレッドを確認・コピーできます。'
                  : '作成済みのX拡散スレッドもまだありません。まずは「note本文」タブで下書きを確認してください。'}
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {availableThreads.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSelectedId(t.id)}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/50 transition cursor-pointer shadow-sm min-h-[44px]"
                  >
                    {t.label} を開く
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

    </main>
      ) : hasDrafts ? (
        /* SPEC 68 #167: 空カテゴリでは前の下書きを残さず、無いことを明示する */
        <div className="flex-1 min-w-0 px-4 py-16 text-center">
          <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mx-auto mb-4 text-zinc-500">
            <FileText className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-zinc-200 mb-1">
            このカテゴリの下書きはありません
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed mb-4">
            別のカテゴリを選ぶか、「すべて」で全下書きを確認してください。
          </p>
          <button
            type="button"
            onClick={() => selectCategory('all')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-black transition cursor-pointer min-h-[44px]"
          >
            「すべて」で全下書きを見る
          </button>
        </div>
      ) : (
        <div className="max-w-md mx-auto px-4 py-16 text-center">
          <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mx-auto mb-4 text-zinc-500">
            <FileText className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-zinc-200 mb-1">
            note下書きがまだありません
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            下書きが登録されると、ここで本文の確認・コピー・公開状況の管理ができるようになります。
            まずは攻略メモの保管庫で記事の素材を集めてから、下書きを作成してください。
          </p>
          <a
            href="/library"
            className="inline-flex items-center gap-1.5 mt-4 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-black transition min-h-[44px]"
          >
            攻略メモの保管庫で素材を探す →
          </a>
        </div>
      )}
      </div>

      {/* SPEC 68 #166: コピー結果（成功・失敗とも画面表示。失敗時は手動コピーの代替を案内） */}
      {copyFeedback && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 left-3 right-3 sm:left-auto sm:right-6 sm:max-w-md z-50 rounded-2xl border p-3.5 shadow-2xl ${
            copyFeedback.kind === 'success'
              ? 'bg-emerald-950/95 border-emerald-500/60 text-emerald-100'
              : 'bg-rose-950/95 border-rose-500/60 text-rose-100'
          }`}
        >
          <div className="flex items-start gap-2">
            {copyFeedback.kind === 'success' ? (
              <Check className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
            )}
            <p className="flex-1 text-xs font-bold leading-relaxed">{copyFeedback.message}</p>
            <button
              type="button"
              aria-label="コピー結果の表示を閉じる"
              onClick={() => {
                clearCopyFeedbackTimer();
                setCopyFeedback(null);
              }}
              className="shrink-0 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer min-h-[44px]"
            >
              閉じる
            </button>
          </div>
          {copyFeedback.kind === 'error' && copyFeedback.manualText !== undefined && (
            <textarea
              readOnly
              value={copyFeedback.manualText}
              rows={4}
              aria-label="手動コピー用テキスト（タップで全選択）"
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.currentTarget.select()}
              className="mt-2.5 w-full rounded-xl bg-black/60 border border-rose-500/40 p-2.5 text-xs text-zinc-100 leading-relaxed focus:outline-none focus:border-rose-300"
            />
          )}
        </div>
      )}
    </div>
  );
}
