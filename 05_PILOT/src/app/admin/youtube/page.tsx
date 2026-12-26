'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ListVideo, Tv, ListChecks, ChevronDown, Bookmark, Microscope, Radar } from 'lucide-react';
import AdminNavHeader from '@/components/AdminNavHeader';
import QueueTab from './QueueTab';
import WatchTab from './WatchTab';
import WorkerStatusPanel from './WorkerStatusPanel';
import ChampionScoutPanel from './ChampionScoutPanel';
import BookmarkletPanel from './BookmarkletPanel';
import DeepDivePanel from './DeepDivePanel';

type Tab = 'queue' | 'channel' | 'playlist';

const TABS: { key: Tab; label: string; icon: React.ReactNode }[] = [
  { key: 'queue', label: '解析待ち（キュー）', icon: <ListVideo className="w-4 h-4" /> },
  { key: 'channel', label: '監視チャンネル', icon: <Tv className="w-4 h-4" /> },
  { key: 'playlist', label: '監視プレイリスト', icon: <ListChecks className="w-4 h-4" /> },
];

// SPEC 69-223/224: 日常の主操作（解析待ちキュー）を先頭に置き、
// 動画探し・深掘り・ブックマークレット設定は既定で閉じた折りたたみにする。
// 見出しは入口の3分類（通常解析／深掘り／自動で集める）で統一する。
function FoldSection({
  icon,
  title,
  description,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <details className="group rounded-2xl border border-zinc-800 bg-zinc-900/40">
      <summary className="flex items-center gap-3 px-4 py-3 cursor-pointer list-none min-h-[44px] [&::-webkit-details-marker]:hidden">
        <span className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-black text-white">{title}</span>
          <span className="block text-xs text-zinc-400 mt-0.5">{description}</span>
        </span>
        <span className="shrink-0 flex items-center gap-1 text-xs font-bold text-zinc-400">
          <span className="group-open:hidden">開く</span>
          <span className="hidden group-open:inline">閉じる</span>
          <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="px-3 pb-3 sm:px-4 sm:pb-4 space-y-3">{children}</div>
    </details>
  );
}

function YoutubeAdminContent() {
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<Tab>('queue');

  useEffect(() => {
    const q = searchParams.get('tab');
    if (q === 'channel' || q === 'playlist' || q === 'queue') setTab(q);
  }, [searchParams]);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4 md:p-8">
      <div className="max-w-5xl mx-auto space-y-5">
        <AdminNavHeader
          title="YouTube動画解析"
          subtitle="解説動画を解析待ちリストに登録すると、PCで動く解析プログラムが字幕取得→要約→攻略メモの保管庫への保存まで自動で行います。動画の入れ方は「通常解析（1本ずつ入れる）」「深掘り（教本へ直接追記）」「自動で集める（監視登録）」の3つです。"
        />

        {/* 稼働状況は要約のみ先頭に置き、異常警告は常時表示する（詳細はパネル内で展開） */}
        <WorkerStatusPanel />

        <div className="flex gap-2 overflow-x-auto border-b border-zinc-800 pb-2">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold cursor-pointer ${
                tab === t.key ? 'bg-amber-600 text-white' : 'bg-zinc-900/60 border border-zinc-800 text-zinc-400 hover:text-white'
              } min-h-[44px]`}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {tab === 'queue' && (
          <div className="space-y-4">
            {/* 解析待ち一覧が先頭、通常解析（URL手入力＋ブックマークレット）は一覧の下（SPEC 69 §5.1） */}
            <QueueTab>
              <FoldSection
                icon={<Bookmark className="w-4 h-4" />}
                title="通常解析のもう一つの入口：ブックマークレット（PCから一発登録）"
                description="YouTubeを見ている画面から、そのまま動画を解析待ち（キュー）へ登録できます。設定は最初の一度だけです。"
              >
                <BookmarkletPanel />
              </FoldSection>
            </QueueTab>

            {/* 深掘り（教本へ直接追記） */}
            <FoldSection
              icon={<Microscope className="w-4 h-4" />}
              title="深掘り（教本へ直接追記）"
              description="1本の動画を3観点で解析し、通常の解析待ちを通らず対象チャンピオンの教本へ直接追記します。"
            >
              <DeepDivePanel />
            </FoldSection>

            {/* 自動で集める（監視登録・未開拓探し） */}
            <FoldSection
              icon={<Radar className="w-4 h-4" />}
              title="自動で集める（監視登録・未開拓チャンピオン探し）"
              description="監視チャンネル／プレイリストを登録すると新着が自動で解析待ちに入ります。未開拓チャンピオン探しは、その場でまとめて動画を探して解析待ちへ追加します。"
            >
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setTab('channel')}
                  className="px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm font-bold text-zinc-200 hover:text-white flex items-center gap-2 cursor-pointer min-h-[44px]"
                >
                  <Tv className="w-4 h-4 text-amber-400" /> 監視チャンネルを登録・確認する
                </button>
                <button
                  type="button"
                  onClick={() => setTab('playlist')}
                  className="px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm font-bold text-zinc-200 hover:text-white flex items-center gap-2 cursor-pointer min-h-[44px]"
                >
                  <ListChecks className="w-4 h-4 text-amber-400" /> 監視プレイリストを登録・確認する
                </button>
              </div>
              <ChampionScoutPanel />
            </FoldSection>
          </div>
        )}
        {(tab === 'channel' || tab === 'playlist') && (
          <div className="space-y-3">
            <div>
              <h2 className="text-sm font-black text-white flex items-center gap-2">
                <Radar className="w-4 h-4 text-amber-400" /> 自動で集める（監視登録）
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                登録した{tab === 'channel' ? 'チャンネル' : 'プレイリスト'}の新着動画を、1日3回（8時・14時・20時）の新着チェック（巡回）で見つけて解析待ち（キュー）へ自動で追加します。
              </p>
            </div>
            <WatchTab kind={tab} />
          </div>
        )}
      </div>
    </div>
  );
}

export default function YoutubeAdminPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-zinc-500 text-sm">読み込み中...</div>}>
      <YoutubeAdminContent />
    </Suspense>
  );
}
