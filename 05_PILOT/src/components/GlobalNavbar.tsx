'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Crown,
  Bot,
  BookOpen,
  Library,
  Activity,
  Video,
  Plus,
  Menu,
  X,
  ChevronRight,
  ChevronDown,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Gauge,
  Zap,
  Star,
  MoreHorizontal,
  Search,
  Settings,
  Edit3,
  UserCheck,
} from 'lucide-react';
import { usePilotProfile } from '@/lib/usePilotProfile';
import KnowledgeIngestModal from './KnowledgeIngestModal';
import NotificationBell from './NotificationBell';
import SystemStatusBadge from './SystemStatusBadge';
import QuickJumpPalette from './QuickJumpPalette';
import OnboardingWizardModal from './OnboardingWizardModal';

interface NavItem {
  name: string;
  shortName: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  desc?: string;
}

// SPEC 53 / 54: 日常4画面を固定ナビ（PC上部 / スマホ下部）に常時表示（名称・役割を統一）
const CORE_NAV_ITEMS: NavItem[] = [
  { name: 'チャンピオン辞典', shortName: '辞典', href: '/', icon: Crown, desc: 'キャラの性能・装備・苦手な相手を調べる' },
  { name: '試合前の要点', shortName: '試合前', href: '/pregame', icon: Zap, desc: '試合直前に30秒で要点を確認（ジャングル向け）' },
  { name: '試合の対策と振り返り', shortName: 'コーチ', href: '/coach', icon: Bot, desc: '試合前の詳しい対策・試合後の振り返り・成績の分析' },
  { name: 'よく使うキャラ', shortName: 'よく使う', href: '/mypool', icon: Star, desc: 'よく使うキャラ（マイプール）の苦手な相手と対策' },
];

// SPEC 53: ライブラリ・レーンガイド・ノート・承認・管理系は「その他」配下へ集約
// 「その他」は日常グループ（ライブラリ・実戦メモ・HUD・初期設定）と管理グループを見出しで分ける
const CONTENT_OTHER_ITEMS: NavItem[] = [
  { name: '攻略メモの保管庫', shortName: '攻略メモ', href: '/library', icon: Library, desc: '動画・記事から集めた攻略メモを検索' },
  { name: 'レーン別の基本', shortName: 'レーン基本', href: '/lane-guides', icon: BookOpen, desc: '担当レーンごとの基本の考え方' },
  { name: '試合中の小窓', shortName: '小窓', href: '/overlay', icon: Gauge, desc: '試合中に画面へ重ねて出す小さな表示（HUD）の設定' },
];

const ADMIN_OTHER_ITEMS: NavItem[] = [
  { name: '記事の承認', shortName: '承認', href: '/admin/review', icon: ClipboardCheck, desc: '解析した攻略メモを確認して承認する' },
  { name: 'note下書き', shortName: 'note', href: '/note', icon: FileText, desc: 'note記事の構成と下書きを作る' },
  { name: '運用の状態', shortName: '状態', href: '/admin/dashboard', icon: LayoutDashboard, desc: '解析プログラムやBotが動いているか確認' },
  { name: 'YouTube解析', shortName: 'YouTube', href: '/admin/youtube', icon: Video, desc: '動画の解析待ちと進み具合を確認' },
  { name: '辞典の点検', shortName: '点検', href: '/admin/dict-health', icon: Activity, desc: '辞典の古い情報・足りない情報を点検' },
  { name: '教本の編集', shortName: '教本', href: '/admin/dict-maintenance', icon: Edit3, desc: 'キャラごとの教本を直接書き換える' },
];

const ALL_OTHER_ITEMS = [...CONTENT_OTHER_ITEMS, ...ADMIN_OTHER_ITEMS];

function isPathActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function GlobalNavbar() {
  const pathname = usePathname();
  const [isOtherDrawerOpen, setIsOtherDrawerOpen] = useState(false);
  const [isIngestModalOpen, setIsIngestModalOpen] = useState(false);
  const [isOtherDropdownOpen, setIsOtherDropdownOpen] = useState(false);
  const [isQuickJumpOpen, setIsQuickJumpOpen] = useState(false);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const otherDropdownRef = useRef<HTMLDivElement>(null);
  const hideNavbar = pathname === '/overlay' || pathname === '/login';
  // ログイン状態表示用。認証自体は proxy.ts の pilot_session（合言葉セッション）が担い、
  // セッションに個人名は含まれないため、「誰として見ているか」はプロフィールの Riot ID で示す。
  // このナビが出る画面は proxy 通過済み（/login・/overlay では非表示）なので、非表示時はfetchを抑止して401ノイズを防ぐ。
  const { profile, loaded: profileLoaded } = usePilotProfile({ enabled: !hideNavbar });
  const riotId = profile.riotId;
  const riotName = riotId ? riotId.split('#')[0] : '';
  const loginStatusTitle = riotId
    ? `合言葉でログイン中／表示プロフィール: ${riotId}（メインロール ${profile.mainRole}）。クリックで初期設定を開く`
    : '合言葉でログイン中／表示プロフィールの Riot ID は未設定です。クリックで初期設定を開く';

  const activeOtherItem = ALL_OTHER_ITEMS.find((it) => isPathActive(pathname, it.href));
  const isAdminPath = ADMIN_OTHER_ITEMS.some((it) => isPathActive(pathname, it.href));

  // Ctrl+K / Cmd+K でどこからでも0msジャンプを開く
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsQuickJumpOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 外側クリックで「その他」ドロップダウンを閉じる
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (otherDropdownRef.current && !otherDropdownRef.current.contains(event.target as Node)) {
        setIsOtherDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 透過HUDおよび未認証ログイン画面ではナビゲーションバーを非表示にする
  if (pathname === '/overlay' || pathname === '/login') {
    return null;
  }

  return (
    <>
      {/* 👑 トップ固定グローバルメニューバー */}
      <header className="sticky top-0 z-50 bg-zinc-950/95 backdrop-blur-md border-b border-zinc-800/80 px-3 xl:px-4 py-2">
        {/* SPEC 70-20/§5: lg未満は1段に収める（上部ナビ・状態バッジ・取り込みは下部ナビ／「その他」ドロワーへ）。
            lg〜xl未満は短縮表記＋余白を詰めて1段にし、lg以上は折り返さない。
            極端に狭い幅では横スクロールを出さないようlg未満の折り返し自体は残す */}
        <div className="mx-auto flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 xl:gap-x-4">
          {/* ロゴ */}
          <Link href="/" className="flex items-center gap-2 shrink-0 group">
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400 group-hover:scale-105 transition-transform shadow-inner">
              <Crown className="w-4 h-4 text-amber-400" />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-black text-sm tracking-wide text-white">KTM PILOT</span>
              {activeOtherItem && (
                // スマホ幅では1段に収めるため現在画面チップは出さない（下部ナビの「その他」点灯で示す）
                <span className="hidden sm:inline-block lg:hidden px-1.5 py-0.5 rounded bg-zinc-800 text-amber-300 text-[10px] font-bold border border-zinc-700 truncate max-w-[110px]">
                  {activeOtherItem.shortName}
                </span>
              )}
            </div>
          </Link>

          {/* PC/タブレット固定ナビ（SPEC 56 高7: HUD接続時も「その他」が重ならず押せる幅配分） */}
          <nav aria-label="メインナビゲーション" className="hidden lg:flex items-center gap-1 text-xs font-bold min-w-0 shrink">
            {CORE_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = isPathActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={item.desc}
                  aria-label={`${item.name}：${item.desc ?? ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-1.5 px-1.5 xl:px-2.5 py-1.5 rounded-xl transition-all whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-amber-500 text-zinc-950 shadow-md shadow-amber-950/40 font-black'
                      : 'text-zinc-300 hover:text-white hover:bg-zinc-900 border border-transparent hover:border-zinc-800'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-zinc-950' : 'text-zinc-400'}`} />
                  <span className="hidden xl:inline">{item.name}</span>
                  <span className="xl:hidden">{item.shortName}</span>
                </Link>
              );
            })}

            {/* その他ドロップダウン（ライブラリ・レーンガイド・ノート・承認・管理系） */}
            <div className="relative shrink-0" ref={otherDropdownRef}>
              <button
                type="button"
                onClick={() => setIsOtherDropdownOpen((v) => !v)}
                aria-expanded={isOtherDropdownOpen}
                aria-label={activeOtherItem ? `その他メニュー（現在の画面：${activeOtherItem.name}）` : 'その他メニュー'}
                title={activeOtherItem ? `現在の画面：${activeOtherItem.name}（${activeOtherItem.desc ?? ''}）` : 'その他の画面を開く'}
                className={`flex items-center gap-1.5 px-2 xl:px-3 py-1.5 rounded-xl transition-all whitespace-nowrap border cursor-pointer ${
                  activeOtherItem
                    ? 'bg-amber-500/15 border-amber-500/50 text-amber-300 font-black shadow-sm'
                    : 'text-zinc-300 hover:text-white hover:bg-zinc-900 border-transparent hover:border-zinc-800'
                }`}
              >
                <MoreHorizontal className={`w-3.5 h-3.5 ${activeOtherItem ? 'text-amber-400' : 'text-zinc-400'}`} />
                <span className="xl:hidden">{activeOtherItem ? activeOtherItem.shortName : 'その他'}</span>
                <span className="hidden xl:inline">{activeOtherItem ? `その他: ${activeOtherItem.shortName}` : 'その他'}</span>
                <ChevronDown className={`w-3 h-3 transition-transform ${isOtherDropdownOpen ? 'rotate-180' : ''}`} />
              </button>

              {isOtherDropdownOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-2xl bg-zinc-900/95 border border-zinc-800 p-2 shadow-2xl backdrop-blur-xl z-50 space-y-2">
                  {/* ログイン状態（合言葉セッション＋表示プロフィール） */}
                  <div className="px-2.5 py-1.5 rounded-xl bg-zinc-950/70 border border-zinc-800 text-[11px]">
                    <span className="flex items-center gap-1.5 font-bold text-emerald-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                      ログイン中
                      <span className="text-zinc-500 font-normal">（合言葉セッション）</span>
                    </span>
                    <span className="block mt-0.5 text-zinc-400 truncate" title={loginStatusTitle}>
                      {profileLoaded
                        ? riotId
                          ? `表示プロフィール: ${riotId}（${profile.mainRole}）`
                          : '表示プロフィール: Riot ID 未設定'
                        : '表示プロフィールを確認中…'}
                    </span>
                    <span className="block mt-1 text-[10px] leading-relaxed text-zinc-500">
                      緑の丸は合言葉でログイン中という意味です。Riot IDはログイン名ではなく、成績やよく使うキャラを表示するためのプロフィールで、下の初期設定から変えられます。
                    </span>
                  </div>
                  <div className="rounded-xl border-l-2 border-amber-500/60 pl-1">
                    <div className="px-2.5 py-1 text-[10px] font-extrabold text-amber-400/90 tracking-wider">
                      日常
                    </div>
                    <div className="space-y-0.5 mt-0.5">
                      {CONTENT_OTHER_ITEMS.map((item) => {
                        const Icon = item.icon;
                        const isActive = isPathActive(pathname, item.href);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => setIsOtherDropdownOpen(false)}
                            aria-current={isActive ? 'page' : undefined}
                            className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs transition-colors ${
                              isActive
                                ? 'bg-amber-500 text-zinc-950 font-black'
                                : 'text-zinc-200 hover:text-white hover:bg-zinc-800/80'
                            }`}
                          >
                            <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-zinc-950' : 'text-amber-400/80'}`} />
                            <div className="min-w-0">
                              <div className="font-bold leading-tight flex items-center gap-1.5">
                                <span className="truncate">{item.name}</span>
                                {isActive && (
                                  <span className="shrink-0 px-1 py-px rounded bg-zinc-950/20 text-[9px] font-black">現在</span>
                                )}
                              </div>
                              {item.desc && (
                                <div className={`text-[10px] truncate ${isActive ? 'text-zinc-800' : 'text-zinc-400'}`}>
                                  {item.desc}
                                </div>
                              )}
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsOtherDropdownOpen(false);
                        setIsOnboardingOpen(true);
                      }}
                      className="w-full mt-1 flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs text-amber-300 hover:bg-zinc-800/80 transition-colors cursor-pointer text-left"
                    >
                      <Settings className="w-4 h-4 shrink-0 text-amber-400" />
                      <div className="min-w-0">
                        <div className="font-bold leading-tight">初期設定・Riot ID設定</div>
                        <div className="text-[10px] text-zinc-400 truncate">1分の初期設定・担当レーン・よく使うキャラの変更</div>
                      </div>
                    </button>
                  </div>

                  <details className="border-t border-zinc-800 pt-2 group rounded-xl border-l-2 border-l-zinc-600 pl-1" open={isAdminPath}>
                    <summary className="px-2.5 py-1 text-[10px] font-extrabold text-zinc-400 tracking-wider cursor-pointer list-none flex items-center justify-between hover:text-zinc-200">
                      <span>🔧 管理（運用・編集）</span>
                      <ChevronDown className="w-3 h-3 transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="space-y-0.5 mt-1">
                      {ADMIN_OTHER_ITEMS.map((item) => {
                        const Icon = item.icon;
                        const isActive = isPathActive(pathname, item.href);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => setIsOtherDropdownOpen(false)}
                            aria-current={isActive ? 'page' : undefined}
                            className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs transition-colors ${
                              isActive
                                ? 'bg-amber-500 text-zinc-950 font-black'
                                : 'text-zinc-200 hover:text-white hover:bg-zinc-800/80'
                            }`}
                          >
                            <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-zinc-950' : 'text-zinc-400'}`} />
                            <div className="min-w-0">
                              <div className="font-bold leading-tight flex items-center gap-1.5">
                                <span className="truncate">{item.name}</span>
                                {isActive && (
                                  <span className="shrink-0 px-1 py-px rounded bg-zinc-950/20 text-[9px] font-black">現在</span>
                                )}
                              </div>
                              {item.desc && (
                                <div className={`text-[10px] truncate ${isActive ? 'text-zinc-800' : 'text-zinc-400'}`}>
                                  {item.desc}
                                </div>
                              )}
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  </details>
                </div>
              )}
            </div>
          </nav>

          {/* 右端アクション（ログイン状態 ＋ 検索 ＋ システム稼働バッジ ＋ 通知ベル ＋ 戦術取込） */}
          {/* SPEC 70-20/§5: lg未満では稼働バッジ・取り込みを「その他」ドロワーへ移し、
              検索の文字ラベルは残したままヘッダーを1段に収める。lg〜xl未満は短縮表記、xl以上は従来どおり */}
          <div className="flex flex-wrap lg:flex-nowrap lg:shrink-0 items-center justify-end gap-1.5 sm:gap-2 lg:gap-1.5 xl:gap-2 min-w-0 max-w-full ml-auto">
            {/* ログイン状態: 緑ドット＋Riot ID。クリックで初期設定（プロフィール変更） */}
            <button
              type="button"
              onClick={() => setIsOnboardingOpen(true)}
              className="flex items-center gap-1.5 px-2 xl:px-2.5 py-1.5 rounded-xl bg-emerald-950/40 hover:bg-emerald-900/40 text-emerald-200 text-xs font-bold border border-emerald-500/40 cursor-pointer transition whitespace-nowrap"
              title={loginStatusTitle}
              aria-label={loginStatusTitle}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
              <UserCheck className="hidden sm:block w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">ログイン中</span>
              <span className="max-w-[56px] sm:max-w-[72px] xl:max-w-[110px] truncate text-emerald-100">
                {profileLoaded ? (riotId ? <><span className="xl:hidden">{riotName}</span><span className="hidden xl:inline">{riotId}</span></> : 'Riot ID未設定') : '確認中…'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setIsQuickJumpOpen(true)}
              className="flex items-center gap-1.5 px-2 xl:px-2.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-bold border border-zinc-800 cursor-pointer transition whitespace-nowrap"
              title="チャンピオン・対面へ0msジャンプ (Ctrl+K)"
              aria-label="検索（チャンピオン・対面へジャンプ）"
            >
              <Search className="w-3.5 h-3.5 text-amber-400" />
              <span>検索</span>
              <span className="hidden xl:inline text-[11px] text-zinc-400 font-mono">Ctrl+K</span>
            </button>
            {/* 稼働バッジはlg未満では「その他」ドロワー内に出す */}
            <div className="hidden lg:block">
              <SystemStatusBadge />
            </div>
            <NotificationBell />
            {/* 取り込みはlg未満では「その他」ドロワー内に出す */}
            <button
              type="button"
              onClick={() => setIsIngestModalOpen(true)}
              className="hidden lg:flex items-center gap-1 px-2 xl:px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-bold transition border border-amber-500/40 cursor-pointer whitespace-nowrap"
              title="取り込み画面を開く：URL・メモ・DiscordログをAIで整理し、確認後に辞典の対面メモへ保存します。YouTube動画は解析待ちリストにも登録できます"
              aria-label="記事・動画を取り込む（取り込み画面を開く）"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">記事・動画を取り込む</span>
              <span className="xl:hidden">取り込む</span>
            </button>
          </div>
        </div>
      </header>

      {/* 📱 スマホ用「その他」ドロワーメニュー */}
      {isOtherDrawerOpen && (
        <div className="lg:hidden fixed inset-0 z-40 bg-zinc-950/95 backdrop-blur-xl pt-20 px-4 pb-24 space-y-4 overflow-y-auto">
          <div className="flex items-center justify-between px-1">
            <span className="text-sm font-black text-white">メニュー（画面一覧と説明）</span>
            <button
              type="button"
              onClick={() => setIsOtherDrawerOpen(false)}
              className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 text-xs font-bold"
              aria-label="閉じる"
            >
              <X className="w-4 h-4" />
              <span>閉じる</span>
            </button>
          </div>

          {/* ログイン状態（合言葉セッション＋表示プロフィール） */}
          <div className="px-3 py-2.5 rounded-2xl bg-zinc-900/80 border border-emerald-500/30 text-xs">
            <span className="flex items-center gap-1.5 font-bold text-emerald-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
              ログイン中
              <span className="text-zinc-500 font-normal">（合言葉セッション）</span>
            </span>
            <span className="block mt-0.5 text-zinc-400">
              {profileLoaded
                ? riotId
                  ? `表示プロフィール: ${riotId}（メインロール ${profile.mainRole}）`
                  : '表示プロフィール: Riot ID 未設定（下の初期設定から登録）'
                : '表示プロフィールを確認中…'}
            </span>
            <span className="block mt-1 text-[10px] leading-relaxed text-zinc-500">
              緑の丸は合言葉でログイン中という意味です。Riot IDはログイン名ではなく表示用プロフィールで、下の初期設定から変えられます。
            </span>
          </div>

          {/* SPEC 70-20: スマホ幅でヘッダーから移した稼働状態と取り込み */}
          <div className="space-y-2">
            <div className="text-[11px] font-extrabold text-zinc-400 px-2 tracking-wider">稼働状態と取り込み</div>
            <SystemStatusBadge showLabels />
            <button
              type="button"
              onClick={() => {
                setIsOtherDrawerOpen(false);
                setIsIngestModalOpen(true);
              }}
              className="w-full flex items-center justify-between p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Plus className="w-4 h-4 shrink-0" />
                <div className="text-left min-w-0">
                  <div className="text-xs font-bold">記事・動画を取り込む</div>
                  <div className="text-[10px] text-zinc-400">URL・メモ・DiscordログをAIで整理し、確認後に辞典の対面メモへ保存（動画は解析待ち登録も可）</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 opacity-50 shrink-0" />
            </button>
          </div>

          {/* SPEC 73-3/4: 下部ナビの短い名前だけでは役割が分からないため、ドロワーで日常4画面の説明を見せる */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-2">
            <div className="text-[11px] font-extrabold text-zinc-300 px-2 mb-2 tracking-wider">日常の4画面（下のボタン）</div>
            <div className="space-y-1.5">
              {CORE_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = isPathActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setIsOtherDrawerOpen(false)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex items-center justify-between p-3 rounded-2xl transition-all ${
                      isActive
                        ? 'bg-amber-500 text-zinc-950 font-black'
                        : 'bg-zinc-900/80 border border-zinc-800 text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold flex items-center gap-1.5">
                          <span className="truncate">{item.name}</span>
                          {isActive && <span className="shrink-0 px-1 py-px rounded bg-zinc-950/20 text-[9px] font-black">現在</span>}
                        </div>
                        {item.desc && (
                          <div className={`text-[10px] ${isActive ? 'text-zinc-800' : 'text-zinc-400'}`}>{item.desc}</div>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 opacity-50 shrink-0" />
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border-l-2 border-amber-500/60 pl-2">
            <div className="text-[11px] font-extrabold text-amber-400/90 px-2 mb-2 tracking-wider">日常</div>
            <div className="space-y-1.5">
              {CONTENT_OTHER_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = isPathActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setIsOtherDrawerOpen(false)}
                    className={`flex items-center justify-between p-3 rounded-2xl transition-all ${
                      isActive
                        ? 'bg-amber-500 text-zinc-950 font-black'
                        : 'bg-zinc-900/80 border border-zinc-800 text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold flex items-center gap-1.5">
                          <span className="truncate">{item.name}</span>
                          {isActive && <span className="shrink-0 px-1 py-px rounded bg-zinc-950/20 text-[9px] font-black">現在</span>}
                        </div>
                        {item.desc && (
                          <div className={`text-[10px] truncate ${isActive ? 'text-zinc-800' : 'text-zinc-400'}`}>
                            {item.desc}
                          </div>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 opacity-50 shrink-0" />
                  </Link>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                setIsOtherDrawerOpen(false);
                setIsOnboardingOpen(true);
              }}
              className="w-full mt-2 flex items-center justify-between p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <Settings className="w-4 h-4 shrink-0" />
                <div className="text-left">
                  <div className="text-xs font-bold">初期設定・Riot ID設定</div>
                  <div className="text-[10px] text-zinc-400">1分の初期設定・担当レーン・よく使うキャラの変更</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 opacity-50 shrink-0" />
            </button>
          </div>

          <details open={isAdminPath} className="group rounded-2xl border-l-2 border-zinc-600 pl-2">
            <summary className="text-[11px] font-extrabold text-zinc-400 px-2 mb-2 cursor-pointer list-none flex items-center justify-between tracking-wider">
              <span>🔧 管理（運用・編集）</span>
              <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-1.5">
              {ADMIN_OTHER_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = isPathActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setIsOtherDrawerOpen(false)}
                    className={`flex items-center justify-between p-3 rounded-2xl transition-all ${
                      isActive
                        ? 'bg-amber-500 text-zinc-950 font-black'
                        : 'bg-zinc-900/80 border border-zinc-800 text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold flex items-center gap-1.5">
                          <span className="truncate">{item.name}</span>
                          {isActive && <span className="shrink-0 px-1 py-px rounded bg-zinc-950/20 text-[9px] font-black">現在</span>}
                        </div>
                        {item.desc && (
                          <div className={`text-[10px] truncate ${isActive ? 'text-zinc-800' : 'text-zinc-400'}`}>
                            {item.desc}
                          </div>
                        )}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 opacity-50 shrink-0" />
                  </Link>
                );
              })}
            </div>
          </details>
        </div>
      )}

      {/* 📱 スマホ下部固定ボトムナビ（日常4画面 ＋ その他） */}
      <nav
        aria-label="下部固定ナビゲーション"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-zinc-950/95 backdrop-blur-md border-t border-zinc-800/80 px-1.5 py-1.5 grid grid-cols-5 gap-1 shadow-2xl"
      >
        {CORE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = isPathActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setIsOtherDrawerOpen(false)}
              title={`${item.name}：${item.desc ?? ''}`}
              aria-label={`${item.name}：${item.desc ?? ''}`}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl text-[10px] font-bold transition-colors ${
                isActive
                  ? 'bg-amber-500/15 text-amber-300 font-black border border-amber-500/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.shortName}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setIsOtherDrawerOpen((v) => !v)}
          aria-expanded={isOtherDrawerOpen}
          aria-label={activeOtherItem ? `その他メニュー（現在の画面：${activeOtherItem.name}）` : 'その他メニュー'}
          title={activeOtherItem ? `現在の画面：${activeOtherItem.name}。押すとその他の画面一覧を開きます` : 'その他の画面一覧を開く'}
          className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl text-[10px] font-bold transition-colors ${
            isOtherDrawerOpen || activeOtherItem
              ? 'bg-amber-500/15 text-amber-300 font-black border border-amber-500/40'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Menu className="w-4 h-4" />
          <span className="max-w-full truncate">{activeOtherItem ? activeOtherItem.shortName : 'その他'}</span>
        </button>
      </nav>

      {/* 📥 戦術取込モーダル */}
      {isIngestModalOpen && (
        <KnowledgeIngestModal
          isOpen={isIngestModalOpen}
          onClose={() => setIsIngestModalOpen(false)}
          onSaved={() => {
            setIsIngestModalOpen(false);
          }}
        />
      )}

      {/* ⚡ 0ms クイックジャンプパレット (Ctrl+K) */}
      <QuickJumpPalette isOpen={isQuickJumpOpen} onClose={() => setIsQuickJumpOpen(false)} />

      {/* 👑 初回1分オンボーディング / 初期設定ウィザード */}
      <OnboardingWizardModal
        forceOpen={isOnboardingOpen}
        onCloseForce={() => setIsOnboardingOpen(false)}
      />
    </>
  );
}
