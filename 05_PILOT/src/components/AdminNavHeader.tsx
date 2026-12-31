'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Activity, Edit3, Shield } from 'lucide-react';

interface MaintTab {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

const MAINT_TABS: MaintTab[] = [
  { name: '運用の状態', href: '/admin/dashboard', icon: Shield },
  { name: '辞典の点検', href: '/admin/dict-health', icon: Activity },
  { name: '教本の編集', href: '/admin/dict-maintenance', icon: Edit3 },
];

// 上段メインナビへ昇格した画面は二重ナビ・長い説明・PageGuideをすべて外し、タイトル1行にする
const PROMOTED_PATHS = new Set(['/admin/youtube', '/admin/review']);

interface AdminNavHeaderProps {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  onNavigate?: (href: string, name: string) => boolean;
}

export default function AdminNavHeader({ title, action, onNavigate }: AdminNavHeaderProps) {
  const pathname = usePathname();
  const isPromoted = PROMOTED_PATHS.has(pathname);

  const handleNavClick = (href: string, name: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    if (onNavigate && !onNavigate(href, name)) {
      e.preventDefault();
    }
  };

  if (isPromoted) {
    return (
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-3">
        {title && (
          <h1 className="text-xl md:text-2xl font-black tracking-tight text-zinc-100 flex items-center gap-2">
            {title}
          </h1>
        )}
        {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
      </div>
    );
  }

  return (
    <div className="mb-4 space-y-3">
      <nav aria-label="メンテナンスメニュー" className="bg-zinc-900 border border-zinc-800 rounded-2xl p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {MAINT_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                onClick={handleNavClick(tab.href, tab.name)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                  isActive
                    ? 'bg-amber-500 text-white font-black shadow-sm'
                    : 'text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-amber-500'}`} />
                <span>{tab.name}</span>
              </Link>
            );
          })}
        </div>
        {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
      </nav>

      {title && (
        <div className="border-b border-zinc-800 pb-2.5">
          <h1 className="text-xl md:text-2xl font-black tracking-tight text-zinc-100">
            {title}
          </h1>
        </div>
      )}
    </div>
  );
}
