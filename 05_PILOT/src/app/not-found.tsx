import Link from 'next/link';
import { Crown, Zap, Bot } from 'lucide-react';

// 存在しないURLへの受け皿。デザインは error.tsx に合わせ、日常の3画面へ戻れる導線を置く。
const RETURN_LINKS = [
  { href: '/', label: 'チャンピオン辞典', desc: '全チャンピオンの基本データ・対面対策', icon: Crown },
  { href: '/pregame', label: '試合前ブリーフ', desc: '試合直前に30秒で要点を確認', icon: Zap },
  { href: '/coach', label: 'コーチ', desc: '試合前の詳細対策・試合後振り返り', icon: Bot },
];

export default function NotFound() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-4">
      <div className="max-w-md w-full p-6 rounded-2xl bg-zinc-900/80 border border-zinc-800 text-center space-y-3">
        <p className="text-3xl font-black text-amber-400">404</p>
        <h2 className="text-base font-black text-white">お探しのページが見つかりません</h2>
        <p className="text-xs text-zinc-400">
          URLが変わったか、削除された画面の可能性があります。下の画面から戻ってください。
        </p>
        <nav aria-label="戻り先" className="space-y-2 pt-1 text-left">
          {RETURN_LINKS.map((link) => {
            const Icon = link.icon;
            return (
              <Link
                key={link.href}
                href={link.href}
                className="flex items-center gap-3 px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-amber-500/50 hover:bg-zinc-900 transition-colors"
              >
                <Icon className="w-4 h-4 shrink-0 text-amber-400" />
                <span className="min-w-0">
                  <span className="block text-xs font-black text-white">{link.label}</span>
                  <span className="block text-[10px] text-zinc-400 truncate">{link.desc}</span>
                </span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
