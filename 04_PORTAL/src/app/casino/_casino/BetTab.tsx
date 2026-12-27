"use client";

import { Coins, Trophy, Flame, CheckCircle2, Gift, Clock, AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import { BET_DEADLINE_MINUTES, type BetStats, type RankingPlayer } from './useCasinoData';

const formatTimeLeft = (sec: number) => {
  const mins = Math.floor(sec / 60);
  const secs = sec % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};

// タブ1: 勝敗予想（投票比率・締め切り・対戦カード・ベットフォーム・長者番付）
// 2026-10-07: app/casino/page.tsx（1,635行）から分割。表示内容・動作は分割前と同じ。
export default function BetTab({ user, betStats, setTipToPlayer, setIsTipModalOpen, loginWithDiscord, activeMatch, betTeam, setBetTeam, betAmount, setBetAmount, betMessage, isSubmitting, timeLeftSeconds, isBetLocked, calculatedOdds, isParticipant, handlePlaceBet, ranking, activePlayerName, myBet, setActiveTab }: {
  user: any;
  betStats: BetStats;
  setTipToPlayer: (v: string) => void;
  setIsTipModalOpen: (v: boolean) => void;
  loginWithDiscord: (redirect?: string) => void;
  activeMatch: any;
  betTeam: 'BLUE' | 'RED';
  setBetTeam: (t: 'BLUE' | 'RED') => void;
  betAmount: number;
  setBetAmount: (n: number) => void;
  betMessage: string | null;
  isSubmitting: boolean;
  timeLeftSeconds: number | null;
  isBetLocked: boolean;
  calculatedOdds: any;
  isParticipant: boolean;
  handlePlaceBet: (e: React.FormEvent) => void;
  ranking: RankingPlayer[];
  activePlayerName: string;
  myBet?: { team: 'BLUE' | 'RED'; amount: number } | null;
  setActiveTab?: (t: 'bet' | 'games' | 'shop' | 'profit') => void;
}) {
  // Discord発表前は isBetLocked も true になるため、発表待ちを先に分岐しないと
  // 上部バナー「発表待ち」と見出し・フォーム欄「締め切られました（試合進行中）」が真逆になる。
  const isWaitingAnnounce = Boolean(activeMatch && activeMatch.isAnnounced === false && !activeMatch.announcedAt);
  return (
    <>
          <div className="bg-surface rounded-3xl p-6 md:p-8 border border-black/10 shadow-sm space-y-6">
            <div className="flex items-center justify-between border-b border-surface-subtle pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-primary-50 text-primary-600 border border-primary-edge-soft flex items-center justify-center font-bold">
                  <Flame size={20} />
                </div>
                <div>
                  <h2 className="text-lg font-black text-foreground">カスタム勝敗予想</h2>
                  <p className="text-xs text-muted-strong">次のマッチの勝利チームを予想してコインを賭けよう！</p>
                </div>
              </div>
            </div>

            {betMessage && (
              <div className="p-4 rounded-2xl bg-success-50 border border-success-edge-soft text-success-800 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 size={16} className="shrink-0 text-success-600" />
                {betMessage}
              </div>
            )}

            {/* 試合受付状況に応じた表示切り替え */}
            {activeMatch ? (
              <div className="space-y-6">
                {/* 📊 リアルタイム投票比率バー */}
                <div className="p-4 sm:p-5 rounded-3xl bg-surface/95 dark:bg-stone-900/95 text-foreground space-y-3 border border-border shadow-md">
                  <div className="flex items-center justify-between text-xs font-black">
                    <span className="text-primary-600 dark:text-primary-400 flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-primary-500 animate-pulse"></span>
                      <span>BLUE:</span>
                      <span className="font-mono text-sm">{betStats.blueRatio}%</span>
                      <span className="text-[10px] text-muted-strong font-normal">({betStats.blueAmount.toLocaleString()}コイン / {betStats.blueCount}人)</span>
                    </span>

                    {/* 形勢バッジ */}
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-black border border-primary-edge bg-primary-100 dark:bg-primary-950/60 text-primary-800 dark:text-primary-300">
                      {betStats.blueRatio > betStats.redRatio + 15 
                        ? '🔥 BLUE 圧倒的人気' 
                        : betStats.redRatio > betStats.blueRatio + 15 
                        ? '🔥 RED 圧倒的人気' 
                        : '⚖️ 互角の白熱投票'}
                    </span>

                    <span className="text-danger-600 dark:text-danger-400 flex items-center gap-1.5">
                      <span className="text-[10px] text-muted-strong font-normal">({betStats.redAmount.toLocaleString()}コイン / {betStats.redCount}人)</span>
                      <span className="font-mono text-sm">{betStats.redRatio}%</span>
                      <span>:RED</span>
                      <span className="w-2.5 h-2.5 rounded-full bg-danger-500 animate-pulse"></span>
                    </span>
                  </div>

                  {/* ネオンプログレスバー */}
                  <div className="w-full h-3.5 bg-black/10 dark:bg-black/40 rounded-full overflow-hidden flex border border-border p-0.5 shadow-inner">
                    <div
                      style={{ width: `${betStats.blueRatio}%` }}
                      className="h-full rounded-l-full bg-gradient-to-r from-primary-600 via-primary-500 to-primary-400 transition-all duration-500 shadow-[0_0_12px_rgba(59,130,246,0.5)]"
                    ></div>
                    <div
                      style={{ width: `${betStats.redRatio}%` }}
                      className="h-full rounded-r-full bg-gradient-to-r from-danger-400 via-danger-500 to-danger-600 transition-all duration-500 shadow-[0_0_12px_rgba(244,63,94,0.5)]"
                    ></div>
                  </div>

                  <div className="text-center">
                    <span className="text-[11px] text-muted-strong font-mono font-bold">
                      総投票プール: <strong className="text-primary-700 dark:text-primary-400 font-black">{betStats.totalAmount.toLocaleString()} コイン</strong> ({betStats.blueCount + betStats.redCount} 名参加中)
                    </span>
                  </div>
                </div>

                {/* ⏱️ 受付カウントダウン・ステータスバナー */}
                {(() => {
                  return (
                    <div className={`p-4 rounded-3xl border-2 flex flex-wrap items-center justify-between gap-3 shadow-xs transition-all ${
                      isWaitingAnnounce
                        ? 'bg-amber-50 border-amber-300 text-amber-950 shadow-[0_0_15px_rgba(245,158,11,0.12)]'
                        : isBetLocked
                        ? 'bg-surface-subtle border-border text-foreground-subtle'
                        : (timeLeftSeconds !== null && timeLeftSeconds <= 180)
                        ? 'bg-danger-50 border-danger-edge text-danger-950 shadow-[0_0_15px_rgba(244,63,94,0.15)]'
                        : 'bg-gradient-to-r from-success-50 via-secondary-50 to-success-50 border-success-edge text-success-950 shadow-[0_0_15px_rgba(16,185,129,0.12)]'
                    }`}>
                      <div className="flex items-center gap-3">
                        <div className={`w-11 h-11 rounded-2xl flex items-center justify-center text-xl shrink-0 shadow-xs ${
                          isWaitingAnnounce
                            ? 'bg-amber-500 text-white animate-pulse'
                            : isBetLocked
                            ? 'bg-surface-hover text-muted'
                            : (timeLeftSeconds !== null && timeLeftSeconds <= 180)
                            ? 'bg-danger-500 text-white animate-bounce'
                            : 'bg-success-500 text-white'
                        }`}>
                          {isWaitingAnnounce ? '📢' : isBetLocked ? '🔒' : (timeLeftSeconds !== null && timeLeftSeconds <= 180) ? '🔥' : '⏳'}
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-[11px] font-black tracking-wider uppercase px-2 py-0.5 rounded-lg ${
                              isWaitingAnnounce
                                ? 'bg-amber-500 text-white'
                                : isBetLocked
                                ? 'bg-stone-300 text-foreground-soft'
                                : (timeLeftSeconds !== null && timeLeftSeconds <= 180)
                                ? 'bg-danger-600 text-white'
                                : 'bg-success-600 text-white'
                            }`}>
                              {isWaitingAnnounce ? '発表待ち' : isBetLocked ? '締切済み' : (timeLeftSeconds !== null && timeLeftSeconds <= 180) ? '締切直前' : '予想受付中'}
                            </span>
                            <span className="text-xs sm:text-sm font-black text-foreground">
                              {isWaitingAnnounce
                                ? '📢 Discordでのチーム発表をお待ちください'
                                : isBetLocked
                                ? '勝敗予想の受付は締め切られました（試合進行中）'
                                : (timeLeftSeconds !== null && timeLeftSeconds <= 180)
                                ? '🔥 まもなく投票締め切り！投票を急いでください！'
                                : 'LIVE MATCH 投票受付中'}
                            </span>
                          </div>
                          <div className="text-[11px] text-muted-strong font-medium mt-0.5">
                            {isWaitingAnnounce
                              ? `DiscordのKTMチャンネルへチーム発表が送信されると、そこから${BET_DEADLINE_MINUTES}分間の投票受付が自動でスタートします！`
                              : isBetLocked
                              ? '試合終了後に勝敗が記録されると自動で配当コインが精算されます。観戦をお楽しみください！'
                              : '試合開始と同時に受付終了となります。どちらが勝つか予想して投票しよう！'}
                          </div>
                        </div>
                      </div>

                  {/* カウントダウンタイマー表示 */}
                  {isWaitingAnnounce ? (
                    <div className="flex items-center gap-2 px-4 py-2 rounded-2xl border shadow-xs ml-auto bg-amber-100 border-amber-300 text-amber-900">
                      <Clock size={16} className="text-amber-600 animate-spin" />
                      <span className="text-xs font-black">締切:</span>
                      <span className="font-mono text-xs sm:text-sm font-black">発表から{BET_DEADLINE_MINUTES}分</span>
                    </div>
                  ) : (!isBetLocked && timeLeftSeconds !== null && (
                    <div className={`flex items-center gap-2 px-4 py-2 rounded-2xl border shadow-xs ml-auto ${
                      timeLeftSeconds <= 180
                        ? 'bg-danger-100 border-danger-edge text-danger-800 animate-pulse'
                        : 'bg-surface border-success-edge-soft text-success-900'
                    }`}>
                      <Clock size={16} className={timeLeftSeconds <= 180 ? 'text-danger-600' : 'text-success-600'} />
                      <span className="text-xs font-black text-muted">締切目安:</span>
                      <span className={`font-mono text-base sm:text-lg font-black tracking-wider ${
                        timeLeftSeconds <= 180 ? 'text-danger-600' : 'text-foreground'
                      }`}>
                        {formatTimeLeft(timeLeftSeconds)}
                      </span>
                    </div>
                  ))}
                </div>
                  );
                })()}

                {/* 対戦カード表示 */}
                <div className="p-5 rounded-3xl bg-surface/95 text-foreground space-y-4 border border-border shadow-sm">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="flex h-2.5 w-2.5 relative">
                        <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                          isWaitingAnnounce ? 'bg-amber-400' : isBetLocked ? 'bg-stone-400' : (timeLeftSeconds !== null && timeLeftSeconds <= 180) ? 'bg-danger-400' : 'bg-success-400'
                        }`}></span>
                        <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                          isWaitingAnnounce ? 'bg-amber-500' : isBetLocked ? 'bg-stone-500' : (timeLeftSeconds !== null && timeLeftSeconds <= 180) ? 'bg-danger-500' : 'bg-success-500'
                        }`}></span>
                      </span>
                      <span className={`text-xs font-black tracking-wider ${
                        isWaitingAnnounce ? 'text-amber-700' : isBetLocked ? 'text-muted-strong' : (timeLeftSeconds !== null && timeLeftSeconds <= 180) ? 'text-danger-600' : 'text-success-700'
                      }`}>
                        {isWaitingAnnounce ? '📢 Discordでのチーム発表待ち（発表後に受付開始）' : isBetLocked ? 'LOCK 試合進行中' : 'LIVE MATCH 受付中'}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-primary-700 font-mono">
                      勝率予想: 🟦 {activeMatch.blueWinRate ? `${Math.round(activeMatch.blueWinRate * 100)}%` : '50%'} vs 🟥 {activeMatch.blueWinRate ? `${Math.round((1 - activeMatch.blueWinRate) * 100)}%` : '50%'}
                    </div>
                  </div>

                  {/* 5v5 対戦メンバー */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    {/* BLUE TEAM */}
                    <div className="p-3.5 rounded-2xl bg-primary-50/80 border-2 border-primary-edge-soft space-y-2">
                      <div className="flex items-center justify-between border-b border-primary-edge-soft pb-1.5">
                        <span className="text-xs font-black text-primary-700">🟦 BLUE TEAM</span>
                        <span className="text-[10px] font-mono text-primary-600 font-bold">平均MMR（実力値）: {activeMatch.teamBlue ? Math.round(activeMatch.teamBlue.reduce((s: number, p: any) => s + (p.mmr || 1200), 0) / activeMatch.teamBlue.length) : '-'}</span>
                      </div>
                      <div className="space-y-1.5 text-xs">
                        {(activeMatch.teamBlue || []).map((p: any, i: number) => (
                          <div key={i} className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-foreground-soft truncate">{p.assignedRole || p.role || `P${i+1}`}: {p.name}</span>
                            <span className="text-[9px] text-muted-strong font-mono shrink-0">{p.rank || p.highestRank || ''}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* RED TEAM */}
                    <div className="p-3.5 rounded-2xl bg-danger-50/80 border-2 border-danger-edge-soft space-y-2">
                      <div className="flex items-center justify-between border-b border-danger-edge-soft pb-1.5">
                        <span className="text-xs font-black text-danger-700">🟥 RED TEAM</span>
                        <span className="text-[10px] font-mono text-danger-600 font-bold">平均MMR（実力値）: {activeMatch.teamRed ? Math.round(activeMatch.teamRed.reduce((s: number, p: any) => s + (p.mmr || 1200), 0) / activeMatch.teamRed.length) : '-'}</span>
                      </div>
                      <div className="space-y-1.5 text-xs">
                        {(activeMatch.teamRed || []).map((p: any, i: number) => (
                          <div key={i} className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-foreground-soft truncate">{p.assignedRole || p.role || `P${i+1}`}: {p.name}</span>
                            <span className="text-[9px] text-muted-strong font-mono shrink-0">{p.rank || p.highestRank || ''}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* ベットフォーム */}
                {user ? (
                  isParticipant ? (
                    <div className="p-5 md:p-6 rounded-3xl bg-gradient-to-br from-primary-50 via-white to-primary-50 text-foreground border-2 border-primary-edge-soft shadow-md space-y-4 text-center">
                      <div className="w-12 h-12 rounded-2xl bg-primary-100 text-primary-700 border border-primary-edge-soft flex items-center justify-center mx-auto text-2xl">
                        ⚔️
                      </div>
                      <div className="space-y-1">
                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-100 text-primary-800 text-xs font-black border border-primary-edge-soft">
                          🛡️ 出場選手（プレイヤー）として参加中
                        </div>
                        <h4 className="text-base font-black text-foreground pt-2">
                          あなたは現在このカスタム対戦の選手です
                        </h4>
                        <p className="text-xs text-muted leading-relaxed max-w-md mx-auto">
                          試合の公平性・八百長防止のため、<strong className="text-primary-700">出場選手本人は勝敗予想ベットを行うことができません。</strong><br />
                          勝敗予想は観戦者・コミュニティメンバー限定の機能となります。
                        </p>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-surface border border-border flex items-center justify-between text-left text-xs shadow-xs">
                        <div className="flex items-center gap-2.5">
                          <span className="text-xl">🏆</span>
                          <div>
                            <div className="font-black text-foreground">選手勝利ボーナス</div>
                            <div className="text-[10px] text-muted-strong">試合に勝利すると自動でコインが付与されます</div>
                          </div>
                        </div>
                        <span className="font-mono font-black text-primary-700 text-sm bg-primary-100 border border-primary-edge px-3 py-1 rounded-xl">
                          +250 コイン
                        </span>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handlePlaceBet} className="space-y-5">
                      {/* 🎯 投票中ステータス ＆ 両建て防止ガード案内 */}
                      {myBet && (
                        <div className={`p-4 rounded-2xl border-2 flex items-center justify-between gap-3 shadow-xs ${
                          myBet.team === 'BLUE'
                            ? 'bg-primary-50/90 border-primary-edge text-primary-950'
                            : 'bg-danger-50/90 border-danger-edge text-danger-950'
                        }`}>
                          <div className="flex items-center gap-2.5">
                            <span className="text-xl">{myBet.team === 'BLUE' ? '🟦' : '🟥'}</span>
                            <div>
                              <div className="text-xs font-black">
                                あなたは現在【{myBet.team} TEAM】に投票中です！
                              </div>
                              <div className="text-[11px] text-muted-strong font-medium">
                                同一試合で両方のチームに投票（両建て）することはできません。同じチームへの追加ベットが可能です。
                              </div>
                            </div>
                          </div>
                          <span className="font-mono font-black text-xs px-2.5 py-1 rounded-xl bg-surface border border-border shrink-0 shadow-xs">
                            投票済: {myBet.amount.toLocaleString()} コイン
                          </span>
                        </div>
                      )}
                      {isBetLocked ? (
                        <div className="p-4 rounded-2xl bg-primary-500/10 border-2 border-primary-edge-strong/30 text-primary-900 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="text-lg">{isWaitingAnnounce ? '📢' : '🔒'}</span>
                            <div>
                              <div className="font-extrabold text-xs">{isWaitingAnnounce ? '📢 Discordでのチーム発表待ち（発表後に受付開始）' : '勝敗予想は締め切られました（試合進行中）'}</div>
                              <div className="text-[11px] text-muted">{isWaitingAnnounce ? 'チーム発表後に勝敗予想の受付が始まります。' : '試合終了後のコイン精算をお待ちください！'}</div>
                            </div>
                          </div>
                          <span className="text-[10px] bg-primary-200 text-primary-900 font-bold px-2 py-0.5 rounded-full">{isWaitingAnnounce ? '発表待ち' : 'LOCK'}</span>
                        </div>
                      ) : (
                        <>
                          <div>
                            <label className="block text-xs font-black text-foreground-subtle mb-2">
                              👉 どちらのチームが勝つか選んでください:
                            </label>
                            <p className="text-[11px] text-muted-strong font-medium mb-2 leading-relaxed">
                              ボタン内の「x◯倍」はオッズ（的中したときに賭け金が何倍になって戻るか）です。
                              人気のない側ほど倍率が高くなるパリミュチュエル方式で、投票状況によって変わります。
                              適用される倍率はベットした時点で確定します。両方のチームに賭けること（両建て）はできません。
                            </p>
                            <div className="grid grid-cols-2 gap-2 md:gap-4">
                              <button
                                type="button"
                                onClick={() => (!myBet || myBet.team === 'BLUE') && setBetTeam('BLUE')}
                                disabled={Boolean(myBet && myBet.team === 'RED')}
                                className={`p-3 md:p-5 rounded-2xl md:rounded-3xl border-2 md:border-3 font-black text-xs md:text-sm transition-all flex flex-col items-center gap-1.5 md:gap-2 ${
                                  myBet && myBet.team === 'RED'
                                    ? 'opacity-40 cursor-not-allowed border-dashed border-border bg-black/5 text-muted'
                                    : betTeam === 'BLUE'
                                    ? 'border-primary-edge-strong bg-primary-50 text-primary-700 shadow-md scale-102 cursor-pointer'
                                    : 'border-border hover:border-primary-edge-soft text-muted cursor-pointer'
                                }`}
                              >
                                <span className="text-xl md:text-2xl">🟦</span>
                                <span className="truncate max-w-full">BLUE TEAM</span>
                                {myBet && myBet.team === 'RED' ? (
                                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-stone-200 text-stone-600 font-bold max-w-full whitespace-normal text-center leading-tight">
                                    🚫 両建て不可（反対側には賭けられません）
                                  </span>
                                ) : (
                                  <span className="text-[10px] md:text-xs px-2 md:px-2.5 py-0.5 rounded-full bg-primary-100 text-primary-800 font-mono font-black">
                                    x{calculatedOdds.blue}倍
                                  </span>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => (!myBet || myBet.team === 'RED') && setBetTeam('RED')}
                                disabled={Boolean(myBet && myBet.team === 'BLUE')}
                                className={`p-3 md:p-5 rounded-2xl md:rounded-3xl border-2 md:border-3 font-black text-xs md:text-sm transition-all flex flex-col items-center gap-1.5 md:gap-2 ${
                                  myBet && myBet.team === 'BLUE'
                                    ? 'opacity-40 cursor-not-allowed border-dashed border-border bg-black/5 text-muted'
                                    : betTeam === 'RED'
                                    ? 'border-danger-edge-strong bg-danger-50 text-danger-700 shadow-md scale-102 cursor-pointer'
                                    : 'border-border hover:border-danger-edge-soft text-muted cursor-pointer'
                                }`}
                              >
                                <span className="text-xl md:text-2xl">🟥</span>
                                <span className="truncate max-w-full">RED TEAM</span>
                                {myBet && myBet.team === 'BLUE' ? (
                                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-stone-200 text-stone-600 font-bold max-w-full whitespace-normal text-center leading-tight">
                                    🚫 両建て不可（反対側には賭けられません）
                                  </span>
                                ) : (
                                  <span className="text-[10px] md:text-xs px-2 md:px-2.5 py-0.5 rounded-full bg-danger-100 text-danger-800 font-mono font-black">
                                    x{calculatedOdds.red}倍
                                  </span>
                                )}
                              </button>
                            </div>
                          </div>

                          {/* 賭け金 & 残高・予想リターン直感シミュレーター（残高表示を予想ボタン直前に配置） */}
                          <div className="p-4 md:p-5 rounded-2xl md:rounded-3xl bg-primary-50/60 border border-primary-edge-soft/80 space-y-3">
                            <div className="flex items-center justify-between flex-wrap gap-2 bg-surface/90 px-3.5 py-2.5 rounded-xl border border-primary-edge/50">
                              <div className="flex items-center gap-1.5 text-xs font-bold text-foreground-soft">
                                <span>🪙 あなたの現在残高:</span>
                                <strong className="font-mono text-sm sm:text-base font-black text-primary-700">
                                  {user?.coins != null ? user.coins.toLocaleString() : '—'}
                                </strong>
                                <span>コイン</span>
                              </div>
                              <div className="text-right">
                                <span className="text-xs text-muted-strong font-bold">勝った場合: </span>
                                <strong className="text-xs sm:text-sm font-black text-primary-600 font-mono">
                                  🎯 +{Math.round(betAmount * (betTeam === 'BLUE' ? calculatedOdds.blue : calculatedOdds.red))} コイン
                                </strong>
                              </div>
                            </div>

                            <div className="flex items-center justify-between flex-wrap gap-1">
                              <label className="block text-xs font-black text-foreground-soft">
                                🪙 賭けるコイン数
                              </label>
                            </div>

                            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                              {[50, 100, 300, 500, 1000].map((amt) => (
                                <button
                                  key={amt}
                                  type="button"
                                  onClick={() => setBetAmount(amt)}
                                  className={`py-2 md:py-2.5 rounded-xl text-[11px] md:text-xs font-black border transition-all cursor-pointer ${
                                    betAmount === amt
                                      ? 'bg-primary-500 text-white border-primary-edge-strong shadow-sm scale-105'
                                      : 'bg-surface hover:bg-primary-100/50 text-foreground-subtle border-border'
                                  }`}
                                >
                                  {amt}
                                </button>
                              ))}
                            </div>
                            <input
                              type="number"
                              min="1"
                              max={user?.coins ?? 0}
                              value={betAmount}
                              onChange={(e) => setBetAmount(Number(e.target.value))}
                              className="w-full bg-surface border border-border rounded-xl px-4 py-2.5 text-sm font-black text-foreground focus:outline-none focus:border-primary-edge-strong font-mono"
                            />
                            {user?.coins != null && user.coins > 0 && (
                              <p className={`text-xs font-black ${betAmount > user.coins ? 'text-danger-600' : 'text-foreground-soft'}`}>
                                この賭け金は残高（{user.coins.toLocaleString()}コイン）の
                                <span className="font-mono text-sm"> 約{Math.round((betAmount / user.coins) * 1000) / 10}% </span>
                                です
                                {betAmount > user.coins
                                  ? '⚠️ 残高を超えているため、この金額ではベットできません'
                                  : `（残り約${Math.max(0, user.coins - betAmount).toLocaleString()}コイン）`}
                              </p>
                            )}
                          </div>

                          {(() => {
                            const isOpposite = Boolean(myBet && myBet.team !== betTeam);
                            return (
                              <button
                                type="submit"
                                disabled={isSubmitting || isOpposite}
                                className={`w-full text-white py-4 rounded-2xl font-black text-base transition-all shadow-lg flex items-center justify-center gap-2 transform active:scale-98 ${
                                  isOpposite
                                    ? 'bg-stone-400 cursor-not-allowed opacity-60'
                                    : 'bg-gradient-to-r from-primary-600 via-primary-500 to-primary-600 hover:from-primary-500 hover:to-primary-400 hover:shadow-xl cursor-pointer disabled:opacity-50'
                                }`}
                              >
                                <Coins size={20} />
                                {isSubmitting
                                  ? '処理中...'
                                  : isOpposite
                                  ? `🚫 すでに【${myBet?.team}】に投票済みです（両建て不可）`
                                  : myBet && myBet.team === betTeam
                                  ? `➕ ${betAmount}コイン を ${betTeam} に追加ベット！`
                                  : `🪙 ${betAmount}コイン を ${betTeam} の勝利にベット！`}
                              </button>
                            );
                          })()}
                          <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-danger-50 border-2 border-danger-edge text-danger-950">
                            <AlertTriangle size={18} className="text-danger-600 shrink-0 mt-0.5" />
                            <p className="text-xs font-black leading-relaxed">
                              確定後の取り消しはできません。
                              <span className="font-bold">予想が外れた場合、賭けたコインは戻りません。金額をもう一度確認してから確定してください。</span>
                            </p>
                          </div>
                        </>
                      )}
                    </form>
                  )
                ) : (
                  <div className="text-center p-6 bg-background rounded-2xl border border-border">
                    <p className="text-xs text-muted font-bold mb-3">
                      ベットするにはDiscordログインが必要です
                    </p>
                    <button
                      type="button"
                      onClick={() => loginWithDiscord('/casino')}
                      className="px-6 py-2.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white font-black text-xs transition-all shadow-sm"
                    >
                      Discordでログインしてベットする
                    </button>
                  </div>
                )}
              </div>
            ) : (
              /* 試合未決定時の待機パネル */
              <div className="p-8 md:p-12 rounded-3xl bg-background border border-black/5 text-center space-y-4 shadow-sm">
                <div className="w-16 h-16 rounded-3xl bg-primary-100/80 text-primary-700 flex items-center justify-center mx-auto text-3xl">
                  ☕
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-black text-foreground">
                    現在受付中のカスタム対戦はありません
                  </h3>
                  <p className="text-xs text-muted-strong max-w-md mx-auto leading-relaxed">
                    カスタムの開催とチーム分けは進行役が行います。チームが発表されると、ここに自動で5v5対戦カードが出現し、勝敗予想の受付が開始されます🔥
                    開催まではこのままお待ちください。
                  </p>
                  <p className="text-xs text-muted-strong max-w-md mx-auto leading-relaxed">
                    待っている間は、ミニゲームで遊んだり、過去の試合を振り返ったり、予想のルールを確認できます。
                  </p>
                </div>
                <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                  {setActiveTab && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('games')}
                      className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-stone-900 hover:bg-primary-600 text-white font-black text-xs transition-all shadow-md hover:shadow-lg cursor-pointer transform active:scale-95"
                    >
                      🎮 ミニゲームで遊ぶ
                    </button>
                  )}
                  <Link
                    href="/history"
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-surface border border-border hover:border-primary-edge text-foreground font-black text-xs transition-all shadow-xs cursor-pointer"
                  >
                    📜 過去の試合を見る
                  </Link>
                  <Link
                    href="/casino/rules"
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-surface border border-border hover:border-primary-edge text-foreground font-black text-xs transition-all shadow-xs cursor-pointer"
                  >
                    📖 勝敗予想のルールを確認
                  </Link>
                </div>
              </div>
            )}

            {/* 勝敗予想の下に常時表示される長者番付 */}
            <div className="pt-6 border-t border-surface-subtle space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-primary-50 text-primary-600 flex items-center justify-center font-bold">
                    <Trophy size={16} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-foreground">KTM コイン長者番付 TOP 10</h3>
                    <p className="text-[11px] text-muted-strong">現在のコイン所持額ランキング</p>
                  </div>
                </div>
                <span className="text-[10px] text-primary-700 bg-primary-100/70 font-bold px-2 py-0.5 rounded-full">
                  リアルタイム
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {ranking.map((p, idx) => (
                  <div
                    key={`bet-rank-${p.name}`}
                    className={`flex items-center justify-between p-3 rounded-2xl border transition-all ${
                      idx === 0
                        ? 'bg-primary-50/80 border-primary-edge font-bold shadow-xs'
                        : idx === 1
                        ? 'bg-background border-border font-bold'
                        : idx === 2
                        ? 'bg-primary-900/5 border-primary-edge-strong/20 font-bold'
                        : 'bg-surface border-black/5 hover:bg-background'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="w-5 text-center text-xs font-black font-mono">
                        {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}`}
                      </span>
                      <div>
                        <div className="text-xs font-black text-foreground flex items-center gap-1">
                          {p.name}
                          <span className="text-[8px] px-1 py-0.2 rounded bg-black/5 text-muted-strong font-mono">
                            {p.rank}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="text-right">
                        <span className="text-xs font-black text-primary-600 font-mono">
                          🪙 {p.coins != null ? p.coins.toLocaleString() : '—'}
                        </span>
                      </div>
                      {user && p.name !== activePlayerName && (
                        <button
                          type="button"
                          onClick={() => {
                            setTipToPlayer(p.name);
                            setIsTipModalOpen(true);
                          }}
                          className="px-2 py-1 rounded-lg bg-primary-50 hover:bg-primary-100 text-primary-700 border border-primary-edge-soft text-[10px] font-black transition flex items-center gap-1 cursor-pointer"
                          title={`${p.name} さんにコインを贈る`}
                        >
                          <Gift size={11} />
                          <span>贈る</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-muted-strong text-center pt-2">
            ※ コインはKTMコミュニティ内でのみ使える遊び用のコインです。現金や金銭的価値のあるものとは一切交換できません。
          </p>
    </>
  );
}
