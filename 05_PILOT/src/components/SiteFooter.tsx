'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const QUICK_LINKS = [
  { name: '辞典', href: '/' },
  { name: 'YouTube解析', href: '/admin/youtube' },
  { name: '記事の承認', href: '/admin/review' },
  { name: 'コーチ', href: '/coach' },
];

export default function SiteFooter() {
  const pathname = usePathname();

  // 透過HUD・ログイン・共有受け取りでは非表示
  if (pathname === '/overlay' || pathname === '/login' || pathname === '/share-target') {
    return null;
  }

  return (
    <footer className="border-t border-zinc-800 bg-zinc-900/60 px-4 py-3 mt-6">
      <div className="mx-auto max-w-6xl flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
        <span className="font-bold text-zinc-300">KTM PILOT</span>
        <nav aria-label="フッターリンク" className="flex flex-wrap items-center gap-3">
          {QUICK_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="hover:text-amber-400 transition-colors font-semibold"
            >
              {link.name}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
