'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

// SPEC 73-12: サイト共通フッターが無かったため新設。行き先が分かるよう、
// 日常／学ぶ・見る／管理に分け、各リンクに短い説明と現在画面表示を付ける。
// リンク先は既存ナビ（GlobalNavbar）と同じ画面のみ。透過HUDとログイン画面では出さない。
interface FooterLink {
  name: string;
  href: string;
  desc: string;
}

const FOOTER_GROUPS: { heading: string; links: FooterLink[] }[] = [
  {
    heading: '日常の4画面',
    links: [
      { name: 'チャンピオン辞典（トップ）', href: '/', desc: 'キャラの性能・装備・苦手な相手を調べる' },
      { name: '試合前の要点', href: '/pregame', desc: '試合直前に30秒で要点を確認' },
      { name: '試合の対策と振り返り（コーチ）', href: '/coach', desc: '詳しい対策・試合後の振り返り・成績の分析' },
      { name: 'よく使うキャラ', href: '/mypool', desc: 'よく使うキャラの苦手な相手と対策' },
    ],
  },
  {
    heading: '学ぶ・見る',
    links: [
      { name: '攻略メモの保管庫', href: '/library', desc: '動画・記事から集めた攻略メモを検索' },
      { name: 'レーン別の基本', href: '/lane-guides', desc: '担当レーンごとの基本の考え方' },
      { name: '試合中の小窓', href: '/overlay', desc: '試合中に画面へ重ねて出す小さな表示（HUD）の設定' },
      { name: 'note下書き', href: '/note', desc: 'note記事の構成と下書きを作る' },
    ],
  },
  {
    heading: '管理（運用・編集）',
    links: [
      { name: '記事の承認', href: '/admin/review', desc: '解析した攻略メモを確認して承認する' },
      { name: 'YouTube解析', href: '/admin/youtube', desc: '動画の解析待ちと進み具合を確認' },
      { name: '運用の状態', href: '/admin/dashboard', desc: '解析プログラムやBotが動いているか確認' },
      { name: '辞典の点検', href: '/admin/dict-health', desc: '辞典の古い情報・足りない情報を点検' },
      { name: '教本の編集', href: '/admin/dict-maintenance', desc: 'キャラごとの教本を直接書き換える' },
    ],
  },
];

function isPathActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function SiteFooter() {
  const pathname = usePathname();

  // 透過HUD・未認証ログイン・共有受け取り（小窓で開く単独画面）では出さない
  if (pathname === '/overlay' || pathname === '/login' || pathname === '/share-target') {
    return null;
  }

  return (
    <footer className="border-t border-zinc-800/80 bg-zinc-950/60 px-4 py-6 mt-8">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="space-y-1">
          <p className="text-xs font-black text-zinc-200">KTM PILOT</p>
          <p className="text-[11px] leading-relaxed text-zinc-500">
            チャンピオン辞典・試合の対策と振り返り・成績の分析をまとめた個人向けツールです。
            ログインは合言葉によるもので、ヘッダーに出るRiot IDは表示用プロフィールです（初期設定から変更できます）。
          </p>
        </div>

        <nav aria-label="フッターリンク" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FOOTER_GROUPS.map((group) => (
            <div key={group.heading} className="min-w-0 space-y-1.5">
              <h2 className="text-[11px] font-extrabold tracking-wider text-zinc-400">{group.heading}</h2>
              <ul className="space-y-1">
                {group.links.map((link) => {
                  const isActive = isPathActive(pathname, link.href);
                  return (
                    <li key={link.href} className="min-w-0">
                      <Link
                        href={link.href}
                        aria-current={isActive ? 'page' : undefined}
                        className={`block rounded-lg px-2 py-1.5 transition-colors ${
                          isActive ? 'bg-amber-500/15 text-amber-200' : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 text-xs font-bold">
                          <span className="min-w-0 break-words">{link.name}</span>
                          {isActive && (
                            <span className="shrink-0 rounded bg-amber-500/25 px-1 py-px text-[9px] font-black text-amber-200">
                              現在
                            </span>
                          )}
                        </span>
                        <span className="block text-[10px] leading-relaxed text-zinc-500">{link.desc}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </div>
    </footer>
  );
}
