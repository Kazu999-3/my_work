import Link from 'next/link';
import { MENTORSHIP_FIRST_PROFILE_BONUS_COINS, COIN_UNIT } from '../lib/constants/rewards';
import { loadActiveRecruitments } from '../lib/activeRecruitments';
import { 
  Swords, 
  Users, 
  BookOpen, 
  Trophy, 
  ChevronRight, 
  Coins, 
  HeartHandshake, 
  Sparkles,
  ShieldAlert,
  History,
  Dices
} from 'lucide-react';

// 「いま募集中」リストを毎回最新で出すため動的レンダリング（2026-12-27）
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'KTM カスタムポータル',
  description: 'KTM LoL週末定期カスタム公式Web。マイカルテ（希望レーン登録）、チーム分けバランサー、教えて先輩掲示板。',
};

export default async function HomePage() {
  const activeRecruitments = await loadActiveRecruitments();
  return (
    <div className="min-h-screen bg-background text-foreground font-sans p-4 sm:p-6 md:p-8 flex flex-col justify-between selection:bg-primary-300/40">
      <div className="max-w-5xl mx-auto w-full space-y-8">
        
        {/* トップヘッダー */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-surface/90 backdrop-blur-md border border-border/90 dark:border-border rounded-3xl p-6 shadow-xs">
          <div className="flex items-center gap-4">
            <div className="text-3xl sm:text-4xl p-3 bg-gradient-to-br from-primary-50 to-primary-100/80 dark:from-primary-500/20 dark:to-primary-500/10 rounded-2xl border border-primary-edge/80 dark:border-primary-edge-strong/30 shadow-xs shrink-0">
              👑
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-black tracking-tight text-foreground dark:text-white">
                  KTM カスタムポータル
                </h1>
                <span className="text-[10px] bg-gradient-to-r from-primary-500 to-primary-600 text-white font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider shadow-2xs">
                  Official
                </span>
              </div>
              <p className="text-xs sm:text-sm text-muted font-bold mt-1">
                League of Legends の週末定期カスタム対戦コミュニティ「KTM」の公式ポータルです。公平なチーム分け・戦績確認・先輩後輩マッチングを行えます。
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Link
              href="/guide"
              className="px-3.5 py-2 bg-surface-subtle hover:bg-surface-hover dark:bg-background text-foreground-subtle dark:text-stone-200 border border-border rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5 text-success-600 dark:text-success-400" />
              <span className="whitespace-nowrap">利用ガイド</span>
            </Link>
          </div>
        </header>

        {/* 2026-10-16: 「月刊KTMスポーツ速報」(MatchNewsTicker) はユーザー判断で非表示。AI記事は Discord の試合結果投稿で引き続き使う */}

        {/* 📅 週末カスタムの固定案内（人数・受付状況のライブ表示ではない）＆ 最初の主CTA（導線一本化：まずは希望レーン登録へ） */}
        <section className="bg-surface/95 backdrop-blur-md border-2 border-primary-edge rounded-3xl p-6 shadow-md space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-primary-500/20 border border-primary-edge flex items-center justify-center text-2xl shrink-0">
                📅
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-base sm:text-lg font-black text-foreground">週末カスタムの開催案内</span>
                  <span className="text-xs font-black px-2.5 py-0.5 rounded-full bg-success-500/15 text-success-700 dark:text-success-300 border border-success-edge whitespace-nowrap">
                    毎週末 21:00〜開催
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-muted-strong font-medium mt-1">
                  参加受付はDiscordの募集カードで行います（毎週水曜12:00に土日分を投稿）。まずはマイページで希望・NGレーンを登録して参加準備をしましょう。
                </p>
              </div>
            </div>
            <Link
              href="/mypage"
              className="px-6 py-3 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-black text-sm sm:text-base transition shrink-0 text-center shadow-md flex items-center justify-center gap-2 min-h-[44px]"
            >
              <span>希望レーン登録・参加準備</span>
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            <div className="p-3 rounded-2xl bg-surface-subtle border border-border">
              <div className="text-xs font-bold text-muted-strong">開催日時</div>
              <div className="text-sm font-black text-foreground mt-0.5">毎週末 21:00〜</div>
            </div>
            <div className="p-3 rounded-2xl bg-surface-subtle border border-border">
              <div className="text-xs font-bold text-muted-strong">開催条件</div>
              <div className="text-sm font-black text-success-700 dark:text-success-400 mt-0.5">10名以上で確定</div>
            </div>
            <div className="p-3 rounded-2xl bg-surface-subtle border border-border">
              <div className="text-xs font-bold text-muted-strong">帯内訳（MMR1450基準）</div>
              <div className="text-sm font-black text-foreground mt-0.5">上位帯 / 中初級帯</div>
            </div>
            <div className="p-3 rounded-2xl bg-surface-subtle border border-border">
              <div className="text-xs font-bold text-muted-strong">参加受付</div>
              <div className="text-sm font-black text-primary-700 dark:text-primary-300 mt-0.5">Discord募集カード</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <Link
              href="/guide?tab=bot"
              className="inline-flex items-center gap-1 text-xs font-black text-primary-700 dark:text-primary-300 hover:underline"
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              参加方法・募集の流れをガイドで確認
              <ChevronRight className="w-3.5 h-3.5 shrink-0" />
            </Link>
            <span className="text-[11px] font-bold text-muted-strong">
              現在の参加人数・開催可否はDiscordの募集カードで確認できます
            </span>
          </div>
        </section>

        {/* 📣 いま募集中（Discord随時募集のライブ一覧。参加はDiscordカードから。2026-12-27） */}
        {activeRecruitments !== null && (
          <section className="bg-surface/95 backdrop-blur-md border border-border rounded-3xl p-6 shadow-md space-y-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-base sm:text-lg font-black text-foreground">📣 いま募集中</span>
              <span className="text-xs font-black px-2.5 py-0.5 rounded-full bg-success-500/15 text-success-700 dark:text-success-300 border border-success-edge whitespace-nowrap">
                {activeRecruitments.length}件
              </span>
            </div>
            {activeRecruitments.length === 0 ? (
              <p className="text-xs sm:text-sm text-muted-strong font-medium">
                いま募集中の募集はありません。Discordの #募集 チャンネルの「募集を立てる」ボタンから、ノーマル・フレックス・ARAM・5vs5・カスタムを立てられます。
              </p>
            ) : (
              <ul className="space-y-2">
                {activeRecruitments.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 rounded-2xl bg-surface-subtle border border-border">
                    <span className="text-sm font-black text-foreground">{r.mode}</span>
                    <span className="text-xs font-bold text-muted-strong">{r.startLabel}</span>
                    <span className="text-xs font-black text-primary-700 dark:text-primary-300">
                      {r.joinedCount}/{r.maxCount}人{r.spectatorCount > 0 ? `（見学${r.spectatorCount}）` : ''}
                    </span>
                    <span className="text-xs font-bold text-muted-strong">募集主: {r.ownerName}</span>
                    {r.messageUrl && (
                      <a
                        href={r.messageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ml-auto text-xs font-black text-primary-700 dark:text-primary-300 hover:underline whitespace-nowrap"
                      >
                        Discordで参加する →
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* その他の主要機能（主CTAより視覚的重みを下げたセカンダリ導線） */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-black text-foreground dark:text-white">🎮 その他の主要機能</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* チーム分けバランサー */}
            <Link
              href="/balancer"
              className="group bg-surface/90 backdrop-blur-md border border-border/90 hover:border-danger-edge dark:border-border dark:hover:border-danger-edge-strong p-5 rounded-2xl transition-all duration-200 shadow-2xs hover:shadow-md flex flex-col justify-between space-y-3 cursor-pointer"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-10 h-10 rounded-xl bg-danger-500/15 border border-danger-edge-strong/30 flex items-center justify-center text-xl">
                    ⚔️
                  </div>
                  <span className="text-xs font-black text-danger-800 dark:text-danger-300 bg-danger-100 dark:bg-danger-500/20 border border-danger-edge px-2.5 py-0.5 rounded-full whitespace-nowrap">
                    公平チーム分け
                  </span>
                </div>
                <h2 className="text-base font-black text-foreground dark:text-white group-hover:text-danger-600 transition-colors">
                  チーム分けバランサー
                </h2>
                <p className="text-xs text-muted leading-relaxed font-medium">
                  参加メンバーのMMRと希望レーンから均等な5v5編成を作成します。
                </p>
              </div>
              <div className="flex items-center justify-between text-xs font-bold text-danger-700 dark:text-danger-400 border-t border-border/70 pt-2.5">
                <span>バランサーを開く</span>
                <ChevronRight className="w-4 h-4" />
              </div>
            </Link>

            {/* 教えて先輩！掲示板 */}
            <Link
              href="/mentorship"
              className="group bg-surface/90 backdrop-blur-md border border-border/90 hover:border-success-edge dark:border-border dark:hover:border-success-edge-strong p-5 rounded-2xl transition-all duration-200 shadow-2xs hover:shadow-md flex flex-col justify-between space-y-3 cursor-pointer"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-10 h-10 rounded-xl bg-success-500/15 border border-success-edge-strong/30 flex items-center justify-center text-xl">
                    🎒
                  </div>
                  <span className="text-xs font-black text-success-800 dark:text-success-300 bg-success-100 dark:bg-success-500/20 border border-success-edge px-2.5 py-0.5 rounded-full whitespace-nowrap">
                    先輩登録 +{MENTORSHIP_FIRST_PROFILE_BONUS_COINS}{COIN_UNIT}
                  </span>
                </div>
                <h2 className="text-base font-black text-foreground dark:text-white group-hover:text-success-600 transition-colors">
                  教えて先輩！ 掲示板
                </h2>
                <p className="text-xs text-muted leading-relaxed font-medium">
                  後輩の相談カード登録や先輩とのマッチングを行えます。
                </p>
              </div>
              <div className="flex items-center justify-between text-xs font-bold text-success-700 dark:text-success-400 border-t border-border/70 pt-2.5">
                <span>掲示板を見る</span>
                <ChevronRight className="w-4 h-4" />
              </div>
            </Link>

            {/* 勝敗予想 (カジノ) */}
            <Link
              href="/casino"
              className="group bg-surface/90 backdrop-blur-md border border-border/90 hover:border-primary-edge dark:border-border dark:hover:border-primary-edge-strong p-5 rounded-2xl transition-all duration-200 shadow-2xs hover:shadow-md flex flex-col justify-between space-y-3 cursor-pointer"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-10 h-10 rounded-xl bg-primary-500/15 border border-primary-edge-strong/30 flex items-center justify-center text-xl">
                    🪙
                  </div>
                  <span className="text-xs font-black text-primary-800 dark:text-primary-300 bg-primary-100 dark:bg-primary-500/20 border border-primary-edge px-2.5 py-0.5 rounded-full whitespace-nowrap">
                    コイン＆予想
                  </span>
                </div>
                <h2 className="text-base font-black text-foreground dark:text-white group-hover:text-primary-600 transition-colors">
                  カジノ（勝敗予想）
                </h2>
                <p className="text-xs text-muted leading-relaxed font-medium">
                  カスタム対戦の勝敗予想ベットやミニゲーム・ショップを利用できます。コイン長者番付は勝敗予想タブの下部にあります。
                </p>
              </div>
              <div className="flex items-center justify-between text-xs font-bold text-primary-700 dark:text-primary-400 border-t border-border/70 pt-2.5">
                <span>勝敗予想へ行く</span>
                <ChevronRight className="w-4 h-4" />
              </div>
            </Link>
          </div>
        </div>

        {/* サブ機能クイックグリッド */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-black text-foreground dark:text-white">⚡ コミュニティ ＆ 統計情報</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              {
                title: '順位表 ＆ 名簿',
                sub: 'ロール別MMR・メンバー名簿',
                href: '/leaderboard',
                icon: <Trophy className="w-5 h-5 text-primary-600 dark:text-primary-400" />,
                borderHover: 'hover:border-primary-edge',
              },
              {
                title: 'デュオ・チーム相性',
                sub: '勝率マトリクス・シナジー',
                href: '/leaderboard?tab=synergy',
                icon: <HeartHandshake className="w-5 h-5 text-primary-600 dark:text-primary-400" />,
                borderHover: 'hover:border-primary-edge',
              },
              {
                title: '過去の試合履歴',
                sub: '直近の対戦結果・詳細スタッツ',
                href: '/history',
                icon: <History className="w-5 h-5 text-secondary-600 dark:text-secondary-400" />,
                borderHover: 'hover:border-secondary-edge',
              },
              {
                title: 'お祭りピック',
                sub: '全19種特殊縛り・抽選',
                href: '/festival/pick',
                icon: <Dices className="w-5 h-5 text-amber-500" />,
                borderHover: 'hover:border-amber-500',
              },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`bg-surface/80 dark:bg-surface/80 backdrop-blur-sm border border-border/90 dark:border-border rounded-2xl p-4 transition-all duration-200 shadow-2xs hover:shadow-md hover:-translate-y-0.5 flex flex-col justify-between space-y-2 group cursor-pointer ${item.borderHover}`}
              >
                <div className="p-2 rounded-xl bg-surface-subtle dark:bg-background group-hover:scale-110 transition-transform w-fit">
                  {item.icon}
                </div>
                <div>
                  <div className="font-extrabold text-sm text-foreground dark:text-white group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors">
                    {item.title}
                  </div>
                  <div className="text-xs text-muted-strong font-bold mt-0.5">
                    {item.sub}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>

        {/* フッター */}
        <footer className="text-center text-xs text-muted-strong font-bold border-t border-border/80 dark:border-border pt-6 space-y-1.5">
          <p>
            <Link href="/guide#portal-mmr" className="text-primary-700 hover:underline">
              📖 用語解説・MMRの見方ガイドはこちら
            </Link>
          </p>
          <p>© 2026 KTM カスタムポータル. All Rights Reserved.</p>
        </footer>

      </div>
    </div>
  );
}

