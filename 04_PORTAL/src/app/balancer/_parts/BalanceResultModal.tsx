"use client";

import React, { useState, useEffect, useMemo } from "react";
import { toast } from '../../../components/Toaster';
import { RefreshCw, X, Activity, Globe, MessageSquare, Trophy, AlertTriangle, ArrowLeftRight, Dices, Copy, Check, RotateCcw } from "lucide-react";
import { detectUnallowedHigherMatchups, assignFestivalRestrictions } from "../../../lib/balancer/teams";
import { BalancerBo3Manager } from "../components/BalancerBo3Manager";
import { WinRatePredictorCard } from "./WinRatePredictorCard";
import NemesisClashCard from "./NemesisClashCard";
import { LaneMatchupRow } from "./LaneMatchupRow";
import { NgLaneBadge } from "./helpers";
import { KTM_RULE_CONSTANTS } from "../../../lib/ktm_rules_copy.mjs";
import type { BalanceResultModalProps, ClashResponseData, BalanceTeamMember, FestivalRestriction, BalanceResult } from "./types";

// ★ チーム分け結果モーダル
// 2026-10-07: app/balancer/page.tsx から分割
// 2026-11-15: 06_code_smells_and_dod.md に基づき any 排除・型安全化＆コンポーネント解体（WinRatePredictorCard, NemesisClashCard, LaneMatchupRow）
export default function BalanceResultModal({
  players,
  savingPending,
  copiedResult,
  setMessage,
  balanceResult,
  setBalanceResult,
  proposals,
  selectedProposalIdx,
  setSelectedProposalIdx,
  analysis,
  swapSource,
  sendingDiscord,
  message,
  discordSent,
  setShowResultModal,
  selectedTable,
  effectiveTable,
  dragOverSlot,
  bo3State,
  handleStartBo3,
  handleRecordBo3Win,
  handleNextBo3Game,
  handleResetBo3,
  handleRecordNavigate,
  handleSendDiscord,
  handleCopyResultText,
  handleDragStart,
  handleDragOver,
  handleDragLeave,
  handleDropPlayer,
  handleSelectSwapPlayer,
  renderSwapSelect,
  handicapNames,
  handleSwapWholeTeams,
  canResetSwaps,
  handleResetSwaps,
  handleReroll,
  balancing,
}: BalanceResultModalProps) {
  const [clashData, setClashData] = useState<ClashResponseData | null>(null);
  const [loadingClash, setLoadingClash] = useState(false);
  // モーダルを重ねずにDiscord送信を2ステップ確認するインライン状態
  const [confirmingDiscordSend, setConfirmingDiscordSend] = useState(false);

  useEffect(() => {
    setConfirmingDiscordSend(false);
  }, [balanceResult]);

  const teamBlue = useMemo(() => balanceResult?.teamBlue || balanceResult?.blueTeam || [], [balanceResult]);
  const teamRed = useMemo(() => balanceResult?.teamRed || balanceResult?.redTeam || [], [balanceResult]);

  // 🛡️ チームメンバーやレーン入れ替え時にもリアルタイムに格上対面警告を再計算
  const unallowedHigherMatchups = detectUnallowedHigherMatchups(
    teamBlue,
    teamRed,
    players
  );

  useEffect(() => {
    if (!teamBlue.length || !teamRed.length) return;
    setLoadingClash(true);
    fetch('/api/balancer/clash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teamBlue,
        teamRed,
      }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          setClashData(data);
        }
      })
      .catch((err) => console.error('[NemesisClash] fetch error:', err))
      .finally(() => setLoadingClash(false));
  }, [balanceResult, teamBlue, teamRed]);

  if (!balanceResult) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 backdrop-blur-sm p-2 md:p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) setShowResultModal(false);
      }}
    >
      <div className="bg-surface border border-border rounded-2xl w-full max-w-4xl shadow-2xl my-4">
        {/* モーダルヘッダー（成否バナーを含め常時見える位置に固定） */}
        <div className="sticky top-0 z-10 bg-surface/95 backdrop-blur-sm border-b border-border rounded-t-2xl">
        <div className="px-4 md:px-6 py-3 flex flex-wrap md:flex-nowrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <h2 className="text-lg md:text-xl font-black text-foreground flex items-center gap-2">
              <Globe className="h-5 w-5 text-primary-700" />
              マッチング結果
              <span className="hidden md:inline text-xs font-mono text-muted-strong ml-2">
                MMR差: <span className="text-foreground font-bold">{balanceResult.mmrDiff ?? 0}</span>
              </span>
            </h2>

            {/* ピック形式バッジ */}
            {(() => {
              if (balanceResult.isFestivalMode) {
                return (
                  <span className="text-[10px] font-black px-2.5 py-1 rounded-full bg-primary-100 text-primary-900 border border-primary-edge flex items-center gap-1 shadow-xs">
                    🎪 ピック形式: <strong>日曜お祭り (完全ランダム / MMRなし)</strong>
                  </span>
                );
              }
              const avgMMR = ((balanceResult.teamBlueMMR || 0) + (balanceResult.teamRedMMR || 0)) / 10;
              const targetBand = (effectiveTable ?? selectedTable)?.band;
              const isLowerBand = targetBand ? targetBand === 'LOWER' : avgMMR < 1350;
              return isLowerBand ? (
                <span className="text-[10px] font-black px-2.5 py-1 rounded-full bg-secondary-100 text-secondary-900 border border-secondary-edge flex items-center gap-1 shadow-xs">
                  🔲 ピック形式: <strong>ブラインドピック (MMRあり)</strong>
                </span>
              ) : (
                <span className="text-[10px] font-black px-2.5 py-1 rounded-full bg-primary-100 text-primary-900 border border-primary-edge flex items-center gap-1 shadow-xs">
                  ⚔️ ピック形式: <strong>ドラフトピック (MMRあり)</strong>
                </span>
              );
            })()}

            {/* ★ A-10: 希望満足度バッジ */}
            {(() => {
              const allPlayers = [...teamBlue, ...teamRed];
              if (allPlayers.length === 0) return null;
              let mainCount = 0;
              let subCount = 0;
              let offCount = 0;
              allPlayers.forEach((p: BalanceTeamMember) => {
                const role = p.currentRole || p.role;
                const main = p.mainLane || (p as { pref1?: string }).pref1;
                const sub = p.subLane || (p as { pref2?: string }).pref2;
                if (p.isFixed || main === 'ALL' || main === role) {
                  mainCount++;
                } else if (sub === role) {
                  subCount++;
                } else {
                  offCount++;
                }
              });
              const satisfactionRate = Math.round(((mainCount * 1.0 + subCount * 0.5) / allPlayers.length) * 100);
              return (
                <span
                  className={`text-[10px] font-black px-2.5 py-1 rounded-full border flex items-center gap-1 shadow-xs ${
                    offCount === 0
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-700/50'
                      : 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700/50'
                  }`}
                >
                  <span>🎉 希望満足度: <strong>{satisfactionRate}%</strong></span>
                  <span className="opacity-75">
                    （第1希望:{mainCount} / 第2希望:{subCount}{offCount > 0 ? ` / オフ:${offCount}` : ''}）
                  </span>
                </span>
              );
            })()}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap md:flex-nowrap shrink-0">
            {canResetSwaps && handleResetSwaps && (
              <button
                type="button"
                onClick={() => {
                  handleResetSwaps();
                  setMessage({ type: 'success', text: '↩️ 手動入れ替えを元の案に戻しました。' });
                }}
                className="flex items-center gap-1 bg-surface-subtle hover:bg-surface-hover text-foreground-soft px-2.5 py-1.5 min-h-[40px] rounded-xl font-bold transition text-xs border border-border cursor-pointer whitespace-nowrap shrink-0"
                title="手動入れ替え前の元の編成に戻します"
              >
                <RotateCcw className="h-3.5 w-3.5 text-primary-600 shrink-0" />
                <span>入替リセット</span>
              </button>
            )}
            {handleReroll && (
              <button
                type="button"
                disabled={balancing}
                onClick={handleReroll}
                className="flex items-center gap-1 bg-surface-subtle hover:bg-surface-hover disabled:opacity-50 text-foreground-soft px-2.5 py-1.5 min-h-[40px] rounded-xl font-bold transition text-xs border border-border cursor-pointer whitespace-nowrap shrink-0"
                title="同じ参加メンバーでもう一度別案を再抽選します"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-primary-600 shrink-0 ${balancing ? 'animate-spin' : ''}`} />
                <span>{balancing ? '再抽選中...' : '再抽選'}</span>
              </button>
            )}
            {handleSwapWholeTeams && (
              <button
                type="button"
                onClick={() => {
                  handleSwapWholeTeams();
                  setMessage({ type: 'success', text: '🔄 BLUE ⇄ RED の陣営を入れ替えました！' });
                }}
                className="flex items-center gap-1 bg-surface-subtle hover:bg-surface-hover text-foreground-soft px-2.5 py-1.5 min-h-[40px] rounded-xl font-bold transition text-xs border border-border cursor-pointer whitespace-nowrap shrink-0"
                title="BlueチームとRedチームの陣営を丸ごと反転入れ替えします"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-primary-600 shrink-0" />
                <span>陣営入替</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowResultModal(false)}
              className="px-2.5 min-h-[40px] rounded-xl bg-surface-subtle hover:bg-surface-hover text-faint hover:text-foreground transition cursor-pointer inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap shrink-0"
              title="閉じる (ESC)"
            >
              <X className="h-4 w-4 shrink-0" />閉じる
            </button>
          </div>
        </div>
        {/* 送信・コピー・陣営入替の成否（ページ側バナーはモーダル背後に隠れるためモーダル内に表示） */}
        {message?.text && (
          <div
            role={message.type === 'error' ? 'alert' : 'status'}
            className={`mx-4 md:mx-6 mb-3 p-3 rounded-lg font-bold border text-sm flex items-start justify-between gap-3 ${message.type === 'error' ? 'bg-danger-100 border-danger-edge text-danger-700 dark:bg-danger-950/40 dark:text-danger-300' : 'bg-success-100 border-success-edge-strong text-success-700'}`}
          >
            <span className="min-w-0 break-words">{message.text}</span>
            <button
              type="button"
              onClick={() => setMessage({ type: '', text: '' })}
              className="flex-shrink-0 opacity-60 hover:opacity-100 transition px-2 min-h-[44px] inline-flex items-center gap-1 text-xs font-bold cursor-pointer"
              title="メッセージを閉じる"
            >
              <X className="h-4 w-4" />閉じる
            </button>
          </div>
        )}
        </div>

        {/* 🏁 進行ナビゲーションバー（1➔2で迷わないガイド） */}
        <div className="bg-surface-subtle/80 border-b border-border px-4 md:px-6 py-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black text-foreground flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-primary-500 animate-pulse"></span>
                🏁 カスタム進行の流れ:
              </span>
              <span className="text-[11px] text-muted hidden md:inline">
                ①結果送信（VC自動更新） ➔ ②試合後に勝敗記録
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Step 1: Discord通知（モーダルを重ねないインライン2ステップ確認） */}
              {confirmingDiscordSend ? (
                <div className="flex items-center gap-1.5 flex-wrap bg-surface border border-[#5865F2]/50 rounded-xl px-2.5 py-1">
                  <span className="text-[11px] font-bold text-foreground">
                    {discordSent ? '同じ編成を再送信しますか？' : 'Discordへ送信しますか？'}
                  </span>
                  <button
                    type="button"
                    disabled={sendingDiscord}
                    onClick={() => {
                      setConfirmingDiscordSend(false);
                      handleSendDiscord();
                    }}
                    className="px-2.5 py-1 min-h-[34px] rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-white font-black text-xs cursor-pointer transition"
                  >
                    送信確定
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingDiscordSend(false)}
                    className="px-2 py-1 min-h-[34px] rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border text-foreground-soft font-bold text-xs cursor-pointer transition"
                  >
                    キャンセル
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingDiscordSend(true)}
                  disabled={sendingDiscord}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-[#5865F2] hover:bg-[#4752C4] text-white px-3 py-1.5 min-h-[38px] rounded-xl font-bold transition text-xs shadow-xs cursor-pointer"
                  title={discordSent
                    ? 'この編成はDiscord送信済みです。再送信の確認を開きます'
                    : 'チーム分け結果をDiscordの#定期カスタムへ送信してメンバーに周知します（VCも自動更新）'}
                >
                  {sendingDiscord ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <MessageSquare className="h-3.5 w-3.5" />}
                  <span>{discordSent ? '① Discord送信済み（再送信）' : '① Discordに結果送信'}</span>
                </button>
              )}
              {discordSent && !confirmingDiscordSend && (
                <span className="text-[10px] font-black px-2.5 py-1 rounded-full bg-success-100 text-success-700 border border-success-edge-strong flex items-center gap-1 shadow-xs shrink-0">
                  <Check className="h-3 w-3" />
                  送信済み
                </span>
              )}

              {/* Step 2: 結果記録への誘導 */}
              <button
                type="button"
                onClick={handleRecordNavigate}
                disabled={savingPending}
                className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-success-600 hover:bg-success-500 disabled:bg-success-800 text-white px-3.5 py-1.5 rounded-xl font-black transition text-xs shadow-xs cursor-pointer"
                title="試合終了後、勝敗やスコアを記録してMMRを更新する画面へ進みます"
              >
                <Trophy className="h-3.5 w-3.5" />
                <span>② 試合後に結果記録</span>
              </button>

              {/* コピーボタン */}
              <button
                type="button"
                onClick={handleCopyResultText}
                className="p-1.5 bg-surface hover:bg-surface-hover border border-border text-foreground-soft rounded-xl font-bold transition text-xs cursor-pointer shrink-0"
                title="結果テキストをクリップボードにコピー"
              >
                {copiedResult ? <Check className="h-3.5 w-3.5 text-success-600" /> : <Copy className="h-3.5 w-3.5 text-muted" />}
              </button>
            </div>
          </div>
        </div>

        <div className="p-4 md:p-6 space-y-4">
          {/* ⚠️ 未許可の格上対面警告 */}
          {unallowedHigherMatchups && unallowedHigherMatchups.length > 0 && (
            <div className="p-3.5 rounded-xl border border-danger-500 bg-danger-50 dark:bg-danger-950/30 text-danger-900 dark:text-danger-200 shadow-sm space-y-2">
              <div className="flex items-center gap-2 font-bold text-sm text-danger-800 dark:text-danger-300">
                <AlertTriangle className="h-5 w-5 text-danger-600 shrink-0 animate-pulse" />
                <span>⚠️ 【管理者確認】格上対面が許可されていないプレイヤーが含まれています</span>
              </div>
              <p className="text-xs text-danger-800/90 dark:text-danger-300/90 leading-relaxed">
                以下の対面はMMR差が{KTM_RULE_CONSTANTS.LANE_PROTECT_MMR_DIFF}以上（シルバーvsプラチナ等）ありますが、下位側プレイヤーの「格上対面」が「🛡️守ってほしい」になっています。10人構成の都合上やむを得ずマッチングされた可能性があります。
              </p>
              <div className="space-y-1 bg-white/80 dark:bg-black/40 p-2.5 rounded-lg border border-danger-200 dark:border-danger-800 text-xs">
                {unallowedHigherMatchups.map((m: { role: string; weakerName: string; weakerMmr: number; strongerName: string; strongerMmr: number; diff: number }, idx: number) => (
                  <div key={idx} className="flex items-center justify-between flex-wrap gap-1">
                    <span className="font-bold text-danger-700 dark:text-danger-400">[{m.role}]</span>
                    <span>
                      <strong className="text-danger-900 dark:text-danger-200">{m.weakerName}</strong> ({m.weakerMmr})
                      <span className="text-faint mx-1 font-mono">VS</span>
                      <strong className="text-foreground">{m.strongerName}</strong> ({m.strongerMmr})
                    </span>
                    <span className="font-mono font-bold text-danger-600 bg-danger-100 dark:bg-danger-900/40 px-1.5 py-0.5 rounded text-[11px]">
                      MMR差: +{m.diff}
                    </span>
                  </div>
                ))}
              </div>
              <div className="text-[11px] text-danger-700 dark:text-danger-400 flex items-center justify-between pt-1">
                <span>※ このまま対戦を実施するか、下部のレーン入れ替え（⇄）やハンデ設定で調整してください。</span>
              </div>
            </div>
          )}

          {/* 案タブ ＆ カスタム環境サマリー */}
          {proposals.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {proposals.map((prop: BalanceResult, idx: number): React.ReactElement => {
                  const pBlue = prop.teamBlue || prop.blueTeam || [];
                  const pRed = prop.teamRed || prop.redTeam || [];
                  const diff = Number(prop.mmrDiff ?? Math.abs((prop.teamBlueMMR || 0) - (prop.teamRedMMR || 0)));
                  const allP = [...pBlue, ...pRed];
                  let mainC = 0;
                  let subC = 0;
                  allP.forEach((p: BalanceTeamMember) => {
                    const r = p.currentRole || p.role;
                    const m = p.mainLane || (p as { pref1?: string }).pref1;
                    const s = p.subLane || (p as { pref2?: string }).pref2;
                    if (p.isFixed || m === 'ALL' || m === r) mainC++;
                    else if (s === r) subC++;
                  });
                  const satRate = allP.length > 0 ? Math.round(((mainC + subC * 0.5) / allP.length) * 100) : 0;

                  return (
                    <button
                      key={(prop as { id?: string | number }).id || idx}
                      type="button"
                      onClick={() => {
                        setBalanceResult(prop);
                        setSelectedProposalIdx(idx);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border shrink-0 ${
                        selectedProposalIdx === idx
                          ? 'bg-primary-600 text-white border-primary-500 shadow-xs'
                          : 'bg-surface-subtle hover:bg-surface-hover text-foreground-soft border-border'
                      }`}
                    >
                      <span>{String(prop.title || `案${(prop as { id?: string | number }).id || idx + 1}`)}</span>
                      <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded-md ${
                        selectedProposalIdx === idx ? 'bg-black/20 text-white' : 'bg-surface text-muted'
                      }`}>
                        差:{diff}
                      </span>
                      <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-md ${
                        selectedProposalIdx === idx ? 'bg-black/20 text-white' : 'bg-surface text-success-600'
                      }`}>
                        {satRate}%
                      </span>
                    </button>
                  );
                })}
              </div>

              {analysis && (
                <div className="flex items-center gap-2 text-xs font-mono text-muted bg-surface-subtle px-2.5 py-1 rounded-lg border border-border shrink-0">
                  <span className="font-bold text-foreground flex items-center gap-1">
                    <Globe className="w-3.5 h-3.5 text-primary-600" />
                    <span>環境: {analysis.level === 'HIGH_DIFFERENCE' ? '格差大' : analysis.level === 'CLOSE' ? '実力拮抗' : '標準的'}</span>
                  </span>
                  <span className="text-border">|</span>
                  <span>平均:<strong>{String(analysis.averageMMR)}</strong></span>
                  <span>差:<strong>{String(analysis.mmrRange)}</strong></span>
                </div>
              )}
            </div>
          )}

          {/* 🔮 実力予測 (Elo) ＆ 接戦度診断（90点以上で接戦目安） */}
          <WinRatePredictorCard balanceResult={balanceResult} />

          {/* 🎪 お祭りモード時: 対面レート差解消縛りルーレット */}
          {balanceResult.isFestivalMode && (
            <div className="p-4 rounded-2xl bg-gradient-to-br from-purple-500/10 via-purple-500/5 to-pink-500/10 border-2 border-purple-500/30 shadow-xs space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="text-2xl p-1.5 bg-purple-500/20 rounded-xl border border-purple-500/30 shrink-0">🎲</span>
                  <div>
                    <h3 className="text-xs sm:text-sm font-black text-purple-950 dark:text-purple-200 flex items-center gap-2">
                      案F：対面レート格差解消 ＆ ランダム縛りルーレット
                      <span className="text-[10px] bg-purple-500/20 text-purple-700 dark:text-purple-300 font-bold px-2 py-0.5 rounded-full border border-purple-500/30">
                        格差自動アシスト
                      </span>
                    </h3>
                    <p className="text-[11px] text-purple-800 dark:text-purple-300 mt-0.5">
                      完全ランダムによる対面の実力差（MMR差）を自動監査！格上プレイヤーに「重度・中度・軽度」の縛りをランダム抽選し、格差を打ち消して白熱した接戦にします。
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const updated = assignFestivalRestrictions(teamBlue, teamRed);
                      setBalanceResult({
                        ...balanceResult,
                        teamBlue: updated.teamBlue,
                        teamRed: updated.teamRed,
                      });
                      toast.success("🎲 対面のMMR格差に応じてランダム縛りルーレットを一括抽選しました！");
                    }}
                    className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white font-black text-xs transition shadow-sm cursor-pointer flex items-center gap-1.5 animate-pulse hover:animate-none"
                    title="格差に応じて格上プレイヤーにランダム縛りを割り当てます"
                  >
                    <Dices size={14} />
                    <span>全レーンの縛りを一括抽選！ 🎲</span>
                  </button>
                </div>
              </div>

              {/* 縛りランクの早見表 */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1 text-xs">
                <div className="p-2.5 rounded-xl bg-surface/80 border border-emerald-500/30 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-emerald-600 dark:text-emerald-400 text-xs">🟢 軽度縛り (MMR差 50〜120)</span>
                  </div>
                  <p className="text-[10px] text-muted leading-tight">フラッシュ禁止 / 序盤5分リコール禁止 / ピンクワード義務 / 初期ポーション禁止</p>
                </div>
                <div className="p-2.5 rounded-xl bg-surface/80 border border-amber-500/30 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-amber-600 dark:text-amber-400 text-xs">🟡 中度縛り (MMR差 120〜250)</span>
                  </div>
                  <p className="text-[10px] text-muted leading-tight">裸足の戦士（靴禁止） / サモスペ1枠制限 / キル譲渡マン / 逆張り1stアイテム</p>
                </div>
                <div className="p-2.5 rounded-xl bg-surface/80 border border-rose-500/30 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-black text-rose-600 dark:text-rose-400 text-xs">🔴 重度縛り (MMR差 250以上・大幅格上)</span>
                  </div>
                  <p className="text-[10px] text-muted leading-tight">完成品アイテム禁止令 / サモスペ完全封印 / 6Lvまでスキル1つ封印 / 視界ワード禁止</p>
                </div>
              </div>
            </div>
          )}

          {/* 選手入れ替え: 発火は各選手の ⇄ ボタンだけ（選手枠クリックでは待機に入らない） */}
          {swapSource ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-primary-edge-strong bg-primary-100 px-3 py-2" role="status">
              <span className="text-xs font-black text-primary-900 min-w-0 break-words">
                ⇄ {swapSource.name} さんを選択中 — 入れ替えたい選手の ⇄ ボタンを押してください
              </span>
              <button
                type="button"
                onClick={() => handleSelectSwapPlayer(swapSource.team, swapSource.role, swapSource.name)}
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-surface border border-primary-edge text-primary-900 text-xs font-black cursor-pointer shrink-0"
              >
                選択を解除
              </button>
            </div>
          ) : (
            <p className="text-[11px] font-bold text-muted-strong">
              選手を入れ替える場合は、選手名の横の ⇄ ボタンを押してから、入れ替えたい相手の ⇄ ボタンを押してください。
            </p>
          )}

          {/* チーム表示ヘッダー ＆ 各レーンの対面行 */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-11 gap-3 items-center border-b border-border pb-3">
              <div className="md:col-span-5 bg-gradient-to-r from-secondary-100 dark:from-secondary-950/40 to-transparent p-3 rounded-xl border-l-4 border-secondary-edge-strong flex justify-between items-center">
                <span className="text-base font-black text-secondary-700 dark:text-secondary-400">BLUE TEAM</span>
                <span className="text-xs font-mono font-bold text-secondary-600 dark:text-secondary-300">
                  合計MMR: {balanceResult.teamBlueMMR ?? 0}
                </span>
              </div>
              <div className="md:col-span-1 flex justify-center text-muted-strong font-black">VS</div>
              <div className="md:col-span-5 bg-gradient-to-l from-danger-100 dark:from-danger-950/40 to-transparent p-3 rounded-xl border-r-4 border-danger-edge-strong flex justify-between items-center">
                <span className="text-xs font-mono font-bold text-danger-600 dark:text-danger-300">
                  合計MMR: {balanceResult.teamRedMMR ?? 0}
                </span>
                <span className="text-base font-black text-danger-700 dark:text-danger-400">RED TEAM</span>
              </div>
            </div>

            {/* 各レーンの対面行 */}
            {['TOP', 'JG', 'MID', 'ADC', 'SUP'].map((role) => {
              const pB = teamBlue.find((x) => x.currentRole === role);
              const pR = teamRed.find((x) => x.currentRole === role);
              const pBData = players.find((p) => p.name === pB?.name);
              const pRData = players.find((p) => p.name === pR?.name);

              return (
                <LaneMatchupRow
                  key={role}
                  role={role}
                  pB={pB}
                  pR={pR}
                  pBData={pBData}
                  pRData={pRData}
                  dragOverSlot={dragOverSlot}
                  swapSource={swapSource}
                  handicapNames={handicapNames}
                  clashData={clashData}
                  handleDragStart={handleDragStart}
                  handleDragOver={handleDragOver}
                  handleDragLeave={handleDragLeave}
                  handleDropPlayer={handleDropPlayer}
                  handleSelectSwapPlayer={handleSelectSwapPlayer}
                  renderSwapSelect={renderSwapSelect}
                />
              );
            })}
          </div>

          {/* 📊 対戦データ ＆ 因縁ハイライト (チーム対面表の直下に解説として配置) */}
          <div className="pt-3 border-t border-border space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-foreground flex items-center gap-1.5 uppercase tracking-wider">
                <Activity className="h-4 w-4 text-primary-600" />
                <span>対戦データ ＆ 因縁ハイライト</span>
              </span>
              <span className="text-[10px] text-muted font-bold">ライバル対決 ＆ マッチアップ相性</span>
            </div>

            {/* ⚔️ 因縁マッチアップ ＆ 黄金デュオ速報（Nemesis Clash） */}
            <NemesisClashCard clashData={clashData} loadingClash={loadingClash} />

            {/* 環境分析の詳細解説 */}
            {analysis && (
              <div className="p-3 rounded-xl border bg-surface-subtle border-border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-primary-600 shrink-0" />
                  <span className="font-bold text-foreground">本日のカスタム環境:</span>
                  <span className="text-foreground-soft leading-relaxed">{String(analysis.message)}</span>
                </div>
                <div className="flex items-center gap-3 text-faint font-mono text-[11px] shrink-0">
                  <span>平均: <strong>{String(analysis.averageMMR)}</strong></span>
                  <span>最低: {String(analysis.minMMR)}</span>
                  <span>最高: {String(analysis.maxMMR)}</span>
                  <span>差: <strong>{String(analysis.mmrRange)}</strong></span>
                </div>
              </div>
            )}
          </div>

          {/* AIレポート */}
          {Boolean(balanceResult.balanceReport) && (
            <div className="p-4 bg-gradient-to-br from-primary-50 to-primary-50/60 dark:from-primary-950/30 dark:to-primary-900/10 border border-primary-edge/80 rounded-2xl shadow-2xs space-y-2">
              <h3 className="text-sm font-extrabold text-primary-950 dark:text-primary-200 flex items-center gap-2">
                <Activity className="h-4 w-4 text-primary-600" />
                <span>AIバランス分析 ＆ 勝敗予想レポート</span>
              </h3>
              <div className="text-xs text-foreground-soft leading-relaxed font-sans space-y-1.5 bg-surface/80 p-3.5 rounded-xl border border-primary-edge-soft/60">
                {(Array.isArray(balanceResult.balanceReport)
                  ? balanceResult.balanceReport
                  : [balanceResult.balanceReport]
                ).map((line: string | undefined, i: number) => {
                  if (!line) return <div key={i} className="h-1" />;
                  const escaped = String(line)
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;')
                    .replace(/"/g, '&quot;')
                    .replace(/'/g, '&#39;');
                  const formatted = escaped
                    .replace(/\*\*(.*?)\*\*/g, '<strong class="font-black text-primary-950 dark:text-primary-200">$1</strong>')
                    .replace(/`(.*?)`/g, '<code class="bg-primary-100 dark:bg-primary-900/50 text-primary-900 dark:text-primary-200 font-mono px-1 py-0.5 rounded text-[11px] font-bold border border-primary-edge-soft">$1</code>');
                  return (
                    <div
                      key={i}
                      dangerouslySetInnerHTML={{ __html: formatted }}
                      className="leading-relaxed"
                    />
                  );
                })}
              </div>
            </div>
          )}

          {/* 見学・待機メンバー（見学固定と、出場希望で枠外の待機が混ざるため個別に表示） */}
          {balanceResult.spectators && balanceResult.spectators.length > 0 && (
            <div className="pt-3 border-t border-border">
              <h3 className="text-xs font-bold text-muted-strong mb-2 flex flex-wrap items-center gap-1">
                <Activity className="h-3.5 w-3.5 shrink-0" /> 見学・待機メンバー
                <span className="text-[10px] font-medium text-muted">見学＝出場しない固定／待機＝出場希望で10人枠の外</span>
              </h3>
              <div className="flex flex-wrap gap-2">
                {balanceResult.spectators.map((specItem, index) => {
                  const name = typeof specItem === 'string' ? specItem : (specItem as { name: string })?.name || '';
                  const slotKey = `spectators-${index}`;
                  const specP = players.find((p) => p.name === name);
                  const specMmr = specP?.mmr || 1200;
                  return (
                    <div
                      key={`spec-${index}`}
                      draggable
                      onDragStart={(e) => handleDragStart(e, 'spectators', index.toString(), name)}
                      onDragOver={(e) => handleDragOver(e, slotKey)}
                      onDragLeave={handleDragLeave}
                      onDrop={(e) => handleDropPlayer(e, 'spectators', index.toString())}
                      className={`border rounded px-2.5 py-1.5 min-w-[140px] max-w-full flex flex-wrap items-center justify-between gap-1.5 transition cursor-grab ${
                        dragOverSlot === slotKey
                          ? 'border-primary-edge bg-primary-100 border-dashed'
                          : 'bg-surface-subtle border-border hover:bg-surface-subtle'
                      } ${swapSource?.name === name ? 'border-primary-edge-strong bg-primary-100 animate-pulse' : ''}`}
                    >
                      <div className="flex-1 min-w-0">{renderSwapSelect('spectators', index.toString(), name)}</div>
                      <NgLaneBadge player={specP} />
                      <span className="text-[10px] font-black px-1.5 py-0.5 rounded border border-border bg-surface text-muted-strong shrink-0">
                        {specP?.is_spectator_fixed ? '見学' : '待機'}
                      </span>
                      <span className="font-mono text-[10px] font-bold text-primary-800 dark:text-primary-300 bg-primary-100 dark:bg-primary-950/40 px-1.5 py-0.5 rounded shrink-0" title="KTM代表MMR">
                        {specMmr}
                      </span>
                      {name && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectSwapPlayer('spectators', index.toString(), name);
                          }}
                          className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg transition-colors text-sm font-black shrink-0 cursor-pointer ${
                            swapSource?.name === name
                              ? 'bg-primary-500 text-black'
                              : 'text-primary-700 hover:text-foreground hover:bg-surface-subtle'
                          }`}
                          title={swapSource?.name === name ? '入れ替えの選択を解除' : swapSource ? `${swapSource.name} さんと入れ替える` : '入れ替え相手を選ぶ'}
                          aria-label={swapSource?.name === name ? `${name} さんの入れ替え選択を解除` : swapSource ? `${swapSource.name} さんと ${name} さんを入れ替える` : `${name} さんを入れ替え相手に選ぶ`}
                        >
                          ⇄
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 🏆 BO3 シリーズスコアボード (アクティブ時) */}
          <BalancerBo3Manager
            bo3State={bo3State ?? null}
            onStartBo3={handleStartBo3}
            onRecordBo3Win={handleRecordBo3Win}
            onNextBo3Game={handleNextBo3Game}
            onResetBo3={handleResetBo3}
          />

          {/* 試合結果記録 & サイド交代 */}
          <div className="pt-3 border-t border-border space-y-2">
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                onClick={handleRecordNavigate}
                disabled={savingPending}
                type="button"
                className="flex-1 min-w-[200px] bg-success-600 hover:bg-success-500 disabled:bg-success-800 text-white px-5 py-3 rounded-xl font-black transition flex items-center justify-center gap-2 shadow-lg cursor-pointer text-xs sm:text-sm"
              >
                <Trophy className="h-4 w-4" />
                {savingPending ? '一時保存中...' : 'この編成で試合結果を記録 🏆'}
              </button>

              {!bo3State && (
                <button
                  type="button"
                  onClick={handleStartBo3}
                  className="bg-primary-100 hover:bg-primary-200 dark:bg-primary-950/40 dark:hover:bg-primary-900/50 border border-primary-edge text-primary-950 dark:text-primary-200 px-4 py-3 rounded-xl font-black transition flex items-center justify-center gap-1.5 cursor-pointer text-xs sm:text-sm shadow-xs"
                  title="このチーム編成のままBO3（2本先取）マッチを開始します"
                >
                  <Trophy className="h-4 w-4 text-primary-700 dark:text-primary-400" />
                  🏆 BO3シリーズ開始 (2本先取)
                </button>
              )}
            </div>
            {!bo3State && (
              <p className="text-[11px] font-bold text-muted-strong text-center leading-relaxed break-words">
                ※ BO3は画面上の進行メモです。勝利を記録してもMMRは更新されません（MMRの更新は「この編成で試合結果を記録」で行います）。
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
