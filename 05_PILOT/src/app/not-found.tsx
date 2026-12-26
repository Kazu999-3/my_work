import Link from 'next/link';
import { Crown, Zap, Bot, Star } from 'lucide-react';

// 存在しないURLへの受け皿。デザインは error.tsx に合わせ、日常の4画面へ戻れる導線を置く。
const RETURN_LINKS = [
  { href: '/', label: 'チャンピオン辞典（トップ）', desc: 'キャラの性能・装備・苦手な相手を調べる', icon: Crown },
  { href: '/pregame', label: '試合前の要点', desc: '試合直前に30秒で要点を確認', icon: Zap },
  { href: '/coach', label: '試合の対策と振り返り（コーチ）', desc: '詳しい対策・試合後の振り返り・成績の分析', icon: Bot },
  { href: '/mypool', label: 'よく使うキャラ', desc: 'よく使うキャラの苦手な相手と対策', icon: Star },
];

export default function NotFound() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-4">
      <div className="max-w-md w-full p-6 rounded-2xl bg-zinc-900/80 border border-zinc-800 text-center space-y-3">
        <p className="text-3xl font-black text-amber-400">404</p>
        <h2 className="text-base font-black text-white">お探しのページが見つかりません</h2>
        <p className="text-xs leading-relaxed text-zinc-400">
          入力したURLに対応する画面がありません。URLの打ち間違い、古いブックマーク、または画面の移動・削除が考えられます。
          設定や保存済みのデータが消えたわけではありません。下の日常の画面から戻るか、ヘッダーの「検索」でチャンピオンを探してください。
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
                  <span className="block text-[10px] leading-relaxed text-zinc-400">{link.desc}</span>
                </span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
