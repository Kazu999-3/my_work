"use client";

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { 
  Sparkles, 
  ArrowRight, 
  ArrowLeft,
  Search, 
  Bot, 
  Globe, 
  Zap,
  HelpCircle,
  BookOpen
} from 'lucide-react';
import GuideQuickStartTab from './tabs/GuideQuickStartTab';
import GuideBotTab from './tabs/GuideBotTab';
import GuidePortalTab from './tabs/GuidePortalTab';
import GuideRulesTab from './tabs/GuideRulesTab';
import ScrollToTopButton from '../../components/ScrollToTopButton';

function GuideContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab') || 'quickstart';

  const [activeTab, setActiveTab] = useState<string>(initialTab);
  const [searchName, setSearchName] = useState('');

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam && ['quickstart', 'rules', 'bot', 'portal'].includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId);
    router.replace(`/guide?tab=${tabId}`, { scroll: false });
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchName.trim()) {
      router.push(`/player/${encodeURIComponent(searchName.trim())}`);
    }
  };

  const tabs = [
    {
      id: 'quickstart',
      label: '⚡ クイックスタート',
      shortLabel: 'スタート',
      icon: Zap,
      color: 'text-primary-700',
      activeBg: 'bg-primary-500/15 border-primary-edge-strong/40 text-primary-900',
    },
    {
      id: 'rules',
      label: '📜 公式ルール ＆ 特殊マッチ',
      shortLabel: 'ルール',
      icon: BookOpen,
      color: 'text-danger-700',
      activeBg: 'bg-danger-500/15 border-danger-edge-strong/40 text-danger-900',
    },
    {
      id: 'bot',
      label: '🤖 Discord Bot 使い方',
      shortLabel: 'Bot',
      icon: Bot,
      color: 'text-primary-700',
      activeBg: 'bg-primary-500/15 border-primary-edge-strong/40 text-primary-900',
    },
    {
      id: 'portal',
      label: '🌐 ポータル機能ガイド',
      shortLabel: 'ポータル',
      icon: Globe,
      color: 'text-secondary-700',
      activeBg: 'bg-secondary-500/15 border-secondary-edge-strong/40 text-secondary-900',
    },
  ];

  return (
    <div className="min-h-screen pb-16 bg-background dark:bg-stone-950 text-foreground dark:text-stone-100 p-3 sm:p-5 md:p-6 space-y-5 max-w-[1300px] w-full mx-auto">
      {/* 上部戻り導線 */}
      <div className="flex items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-surface border border-border text-xs sm:text-sm font-bold text-foreground-soft hover:bg-surface-hover transition shadow-2xs"
        >
          <ArrowLeft size={14} />
          <span>ホームへ戻る</span>
        </Link>
        <Link
          href="/mypage"
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-primary-600 hover:bg-primary-500 text-white text-xs sm:text-sm font-black transition shadow-2xs"
        >
          <span>マイページで参加準備</span>
          <ArrowRight size={14} />
        </Link>
      </div>

      {/* 洗練されたコンパクトヘッダー */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 md:p-5 bg-surface dark:bg-stone-900 border border-border/90 dark:border-stone-800 rounded-2xl shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="text-2xl p-2.5 bg-primary-50 dark:bg-primary-950/40 rounded-xl border border-primary-edge-soft/80 dark:border-primary-edge-strong/60 shrink-0 text-primary-600">
            <BookOpen size={24} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-black tracking-tight text-foreground dark:text-stone-100">
                KTM 総合使い方ガイド
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-primary-100 dark:bg-primary-900/40 border border-primary-edge dark:border-primary-edge-strong text-primary-800 dark:text-primary-300 text-xs font-extrabold whitespace-nowrap">
                公式ガイド
              </span>
            </div>
            <p className="text-xs text-muted-strong font-medium mt-0.5">
              Botコマンド・ポータル機能・カスタム参加手順をまとめています
            </p>
          </div>
        </div>

        {/* クイックマイページ検索 */}
        <form onSubmit={handleSearch} className="flex items-center gap-2 w-full md:w-auto">
          <div className="relative flex-1 md:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-faint w-3.5 h-3.5" />
            <input
              type="text"
              placeholder="Riot ID（サモナー名#タグ）で戦績検索..."
              value={searchName}
              onChange={(e) => setSearchName(e.target.value)}
              className="w-full bg-background dark:bg-stone-800/80 border border-border dark:border-stone-700 text-foreground dark:text-stone-100 rounded-xl pl-9 pr-3 py-2 text-xs font-bold focus:outline-none focus:border-primary-edge-strong transition-colors placeholder-stone-400"
            />
          </div>
          <button
            type="submit"
            className="bg-primary-500 hover:bg-primary-400 text-stone-950 px-3.5 py-2 rounded-xl font-black text-xs transition-all shadow-xs flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <span>検索</span>
            <ArrowRight size={13} />
          </button>
        </form>
      </div>

      {/* 参加3ステップ表示 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { step: 'STEP 1', title: '希望レーン登録', desc: 'マイページで希望/NGレーンを設定', tab: 'quickstart' },
          { step: 'STEP 2', title: 'カスタム参加・ルール確認', desc: 'Discord募集に参加し、試合形式を確認', tab: 'rules' },
          { step: 'STEP 3', title: '戦績・MMR振り返り', desc: 'カルテや順位表で成長を確認', tab: 'portal' },
        ].map((s) => (
          <button
            key={s.step}
            type="button"
            onClick={() => handleTabChange(s.tab)}
            className={`text-left p-3.5 rounded-2xl border transition flex items-start gap-3 cursor-pointer ${
              activeTab === s.tab
                ? 'bg-primary-50/70 dark:bg-primary-950/30 border-primary-edge-strong shadow-2xs'
                : 'bg-surface border-border hover:bg-surface-hover/50'
            }`}
          >
            <span className="px-2.5 py-1 rounded-lg bg-primary-600 text-white text-xs font-black shrink-0 whitespace-nowrap">
              {s.step}
            </span>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black text-foreground">{s.title}</div>
              <div className="text-xs text-muted-strong mt-0.5">{s.desc}</div>
            </div>
          </button>
        ))}
      </div>

      {/* タブナビゲーション（セグメントコントロール） */}
      <div className="flex items-center gap-1.5 p-1 bg-surface-subtle dark:bg-stone-900 rounded-xl border border-border dark:border-stone-800 overflow-x-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`px-3.5 py-2 rounded-lg font-bold text-xs transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-surface dark:bg-stone-800 text-foreground dark:text-stone-100 shadow-xs font-black'
                  : 'text-muted hover:text-foreground dark:hover:text-stone-200 hover:bg-surface-hover/60 dark:hover:bg-stone-800/60'
              }`}
            >
              <Icon size={14} className={isActive ? tab.color : 'text-faint'} />
              <span className="hidden sm:inline">{tab.label}</span>
              <span className="sm:hidden">{tab.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* タブコンテンツ */}
      <div className="transition-all duration-200">
        {activeTab === 'quickstart' && <GuideQuickStartTab onSelectTab={handleTabChange} />}
        {activeTab === 'rules' && <GuideRulesTab />}
        {activeTab === 'bot' && <GuideBotTab />}
        {activeTab === 'portal' && <GuidePortalTab />}
      </div>

      <ScrollToTopButton />
    </div>
  );
}

export default function GuidePage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-background dark:bg-stone-950 flex items-center justify-center">
        <div className="text-muted text-xs font-bold animate-pulse">ガイドを読み込み中...</div>
      </div>
    }>
      <GuideContent />
    </Suspense>
  );
}
