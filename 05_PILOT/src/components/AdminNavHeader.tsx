'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ClipboardCheck, Video, Activity, Edit3, Shield, ArrowLeft
} from 'lucide-react';
import PageGuide, { type PageGuideItem, type PageGuideTerm } from './PageGuide';

interface AdminTab {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  // SPEC 73-5/28: 項目名は平易なまま、何をする画面かを補足で示す
  desc: string;
}

const KNOWLEDGE_TABS: AdminTab[] = [
  { name: '記事の承認', href: '/admin/review', icon: ClipboardCheck, desc: '解析した攻略メモを確認して承認する' },
  { name: 'YouTube解析', href: '/admin/youtube', icon: Video, desc: '動画の解析待ちと進み具合を確認する' },
];

const DICT_TABS: AdminTab[] = [
  { name: '辞典の点検', href: '/admin/dict-health', icon: Activity, desc: '辞典の古い情報・足りない情報を点検する' },
  { name: '教本の編集', href: '/admin/dict-maintenance', icon: Edit3, desc: 'キャラごとの教本を直接書き換える' },
];

const SYSTEM_TABS: AdminTab[] = [
  { name: '運用の状態', href: '/admin/dashboard', icon: Shield, desc: '解析プログラムやBotが動いているか確認する' },
];

const ALL_ADMIN_TABS: AdminTab[] = [...KNOWLEDGE_TABS, ...DICT_TABS, ...SYSTEM_TABS];


// SPEC 64: 管理画面ごとの案内（目的・どこに何があるか・用語メモ）
const ADMIN_GUIDES: Record<string, { purpose: string; items: PageGuideItem[]; terms: PageGuideTerm[] }> = {
  '/admin/review': {
    purpose: '動画から作られた攻略メモを確認し、使えるものだけ辞典へ取り込む画面です。',
    items: [
      { label: '上のボタン列', desc: 'まとめて自動承認・自動分解・古い記事を保管へ移す操作（まず事前確認で内訳を見ます）' },
      { label: '記事の一覧', desc: '1件ずつ中身を見て、承認するか見送るか決めます' },
      { label: '結果パネル', desc: '実行した操作の結果が残ります。閉じるまで消えません' },
    ],
    terms: [
      { term: '事前確認', meaning: 'まだ実行せず、対象の件数と内訳だけ先に見ること（旧称 dryRun）' },
      { term: '自動承認', meaning: '条件を満たす記事をまとめて承認すること（旧称自動承認）' },
      { term: '保管へ移す', meaning: '古い記事を一覧から外して保管すること。消えず、戻せます（旧称保管）' },
      { term: '分解', meaning: '複数キャラを扱う記事を、キャラごとのメモに分けること' },
    ],
  },
  '/admin/youtube': {
    purpose: '解説動画を登録し、解析して攻略メモにするまでの進み具合を見る画面です。',
    items: [
      { label: '解析待ち', desc: '登録した動画と、解析の進み具合' },
      { label: '見守り中のチャンネル', desc: '新着動画を自動で見つける対象' },
      { label: '再生リスト', desc: 'まとめて登録するための一覧' },
    ],
    terms: [
      { term: '解析待ちリスト', meaning: '順番に解析される動画の待ち行列（旧称キュー）' },
      { term: '解析プログラム', meaning: 'PCで動いて動画を解析するプログラム。PCが止まると進みません' },
    ],
  },
  '/admin/dashboard': {
    purpose: '解析プログラムやBotがきちんと動いているか、対応が必要なものがないかを見る画面です。',
    items: [
      { label: '上の数字', desc: '今の状態のまとめ。赤いものがあれば対応が必要です' },
      { label: '要対応の一覧', desc: '失敗した処理など、手を入れる必要があるもの' },
      { label: '詳しい状態', desc: '折りたたみを開くと内訳が見られます' },
    ],
    terms: [
      { term: '解析プログラム', meaning: 'PCやクラウドで動く自動処理（旧称ワーカー）' },
    ],
  },
  '/admin/dict-health': {
    purpose: '辞典の情報が古くなっていないか、足りないものがないかを点検する画面です。',
    items: [
      { label: '色の意味', desc: '緑＝確認済み、黄＝AI生成で未確認、赤＝対応が必要' },
      { label: 'キャラ一覧', desc: '行を開くと、そのキャラの点検結果と直し方が出ます' },
    ],
    terms: [
      { term: '鮮度', meaning: '情報がどれくらい新しいか。古いと今のゲーム内容とずれることがあります' },
    ],
  },
  '/admin/dict-maintenance': {
    purpose: 'キャラごとの教本（対策のまとめ）を直接書き換える画面です。',
    items: [
      { label: 'キャラ一覧', desc: '直したいキャラを選びます（スマホでは上の「チャンピオンを変更」を開きます）' },
      { label: '編集欄', desc: '教本の本文や担当レーンを直して保存します' },
    ],
    terms: [
      { term: '教本', meaning: 'キャラごとの対策をまとめた文章。辞典の「実戦メモ」に表示されます' },
    ],
  },
};

interface AdminNavHeaderProps {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  // SPEC 70-279: 未保存変更がある画面が、ナビ移動の前に確認を挟むための任意コールバック。
  // false を返すと移動を止める。渡さない画面の挙動は従来どおり。
  onNavigate?: (href: string, name: string) => boolean;
}

export default function AdminNavHeader({ title, subtitle, action, onNavigate }: AdminNavHeaderProps) {
  const pathname = usePathname();
  const currentTab = ALL_ADMIN_TABS.find((tab) => pathname === tab.href);

  const handleNavClick = (href: string, name: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    // 新しいタブで開く操作（修飾キー付き・中クリック）は今の画面が残るので確認しない
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (onNavigate && !onNavigate(href, name)) {
      e.preventDefault();
    }
  };

  return (
    <div className="mb-6 space-y-4">
      {/* SPEC 73-28: 現在画面と管理メニューの使い方 */}
      <p className="text-[11px] leading-relaxed text-zinc-400 px-1">
        現在地：<span className="font-bold text-zinc-200">管理{currentTab ? ` ＞ ${currentTab.name}` : ''}</span>
        {currentTab && <span>（{currentTab.desc}画面です）</span>}
        <span className="block sm:inline"> 下の管理メニューで画面を切り替えられます。未保存の変更がある場合は、移動前に確認が出る画面もあります。</span>
      </p>

      {/* 🧭 管理エリア共通サブナビゲーションバー */}
      <nav aria-label="管理メニュー" className="bg-zinc-900/90 border border-zinc-800/90 rounded-2xl p-2 shadow-lg backdrop-blur-md flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {/* 左側：戻るボタン ＆ 各タブグループ */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          <Link
            href="/"
            onClick={handleNavClick('/', '辞典')}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-zinc-950/80 hover:bg-zinc-800 text-zinc-400 hover:text-white text-xs font-bold transition border border-zinc-800 shrink-0"
            title="チャンピオン辞典へ戻る"
            aria-label="チャンピオン辞典へ戻る"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">辞典へ</span>
          </Link>

          <div className="h-4 w-px bg-zinc-800 shrink-0" />

          {/* グループ1: 記事づくり */}
          <span className="text-[10px] font-bold text-zinc-500 shrink-0">記事づくり</span>
          <div className="flex items-center gap-1 bg-zinc-950/60 p-1 rounded-xl border border-zinc-800/60 shrink-0">
            {KNOWLEDGE_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = pathname === tab.href;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  onClick={handleNavClick(tab.href, tab.name)}
                  title={`${tab.name}：${tab.desc}`}
                  aria-label={`${tab.name}：${tab.desc}`}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                    isActive
                      ? 'bg-amber-500 text-zinc-950 font-black shadow-sm'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-zinc-950' : 'text-amber-400/80'}`} />
                  <span>{tab.name}</span>
                </Link>
              );
            })}
          </div>

          {/* グループ2: 辞典の手入れ */}
          <span className="text-[10px] font-bold text-zinc-500 shrink-0">辞典の手入れ</span>
          <div className="flex items-center gap-1 bg-zinc-950/60 p-1 rounded-xl border border-zinc-800/60 shrink-0">
            {DICT_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = pathname === tab.href;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  onClick={handleNavClick(tab.href, tab.name)}
                  title={`${tab.name}：${tab.desc}`}
                  aria-label={`${tab.name}：${tab.desc}`}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                    isActive
                      ? 'bg-amber-500 text-zinc-950 font-black shadow-sm'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-zinc-950' : 'text-amber-400/80'}`} />
                  <span>{tab.name}</span>
                </Link>
              );
            })}
          </div>

          {/* グループ3: 状態確認 */}
          <span className="text-[10px] font-bold text-zinc-500 shrink-0">状態確認</span>
          <div className="flex items-center gap-1 bg-zinc-950/60 p-1 rounded-xl border border-zinc-800/60 shrink-0">
            {SYSTEM_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = pathname === tab.href;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  onClick={handleNavClick(tab.href, tab.name)}
                  title={`${tab.name}：${tab.desc}`}
                  aria-label={`${tab.name}：${tab.desc}`}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                    isActive
                      ? 'bg-amber-500 text-zinc-950 font-black shadow-sm'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-zinc-950' : 'text-amber-400/80'}`} />
                  <span>{tab.name}</span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* 右側アクション（各画面固有の追加ボタン等があれば配置） */}
        {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
      </nav>

      {/* 画面タイトル ＆ 概要（指定がある場合） */}
      {(title || subtitle) && (
        <div className="border-b border-zinc-800/80 pb-3 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            {title && (
              <h1 className="text-xl md:text-2xl font-black tracking-tight text-white flex items-center gap-2">
                {title}
              </h1>
            )}
            {subtitle && (
              <p className="text-xs text-zinc-400 mt-1">
                {subtitle}
              </p>
            )}
          </div>
        </div>
      )}

      {ADMIN_GUIDES[pathname] && (
        <PageGuide
          purpose={ADMIN_GUIDES[pathname].purpose}
          items={ADMIN_GUIDES[pathname].items}
          terms={ADMIN_GUIDES[pathname].terms}
        />
      )}
    </div>
  );
}
