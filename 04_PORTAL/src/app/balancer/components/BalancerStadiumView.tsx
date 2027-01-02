'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { Swords, Users, Coins, ChevronDown, ChevronUp, BrainCircuit } from 'lucide-react';
import { generatePreMatchBriefing, TacticalBriefing } from '../../../lib/tacticalBriefingRAG';
import { OfficialLaneIcon } from '../../../components/OfficialLaneIcon';

const ROLE_ICONS: Record<string, React.ReactNode> = {
  TOP: <OfficialLaneIcon role="TOP" className="w-3.5 h-3.5 text-primary-600" />,
  JG: <OfficialLaneIcon role="JG" className="w-3.5 h-3.5 text-success-600" />,
  MID: <OfficialLaneIcon role="MID" className="w-3.5 h-3.5 text-danger-600" />,
  ADC: <OfficialLaneIcon role="ADC" className="w-3.5 h-3.5 text-secondary-600" />,
  SUP: <OfficialLaneIcon role="SUP" className="w-3.5 h-3.5 text-primary-600" />,
};

interface BalancerStadiumViewProps {
  result: any;
  currentUserName?: string;
  onOpenAdminModal?: () => void;
  isAdmin?: boolean;
  // 見学固定かどうかを判定して「見学／待機」を出し分けるための参加者リスト
  players?: Array<{ name: string; is_spectator_fixed?: boolean }>;
}

export default function BalancerStadiumView({
  result,
  currentUserName,
  onOpenAdminModal,
  isAdmin,
  players,
}: BalancerStadiumViewProps) {
  // ファーストビュー圧迫を防ぐためAIブリーフィングは初期折りたたみ
  const [briefingOpen, setBriefingOpen] = useState(false);
  const briefing: TacticalBriefing | null = useMemo(() => generatePreMatchBriefing(result), [result]);

  if (!result || !result.teamBlue || !result.teamRed) return null;

  const blue = result.teamBlue || [];
  const red = result.teamRed || [];
  const spectators = result.spectators || [];

  const getPlayerRole = (p: any) => p?.currentRole || p?.role || p?.assignedRole || null;

  // 自分がどちらのチームにいるか判定
  const myBlueEntry = currentUserName ? blue.find((p: any) => p.name === currentUserName) : null;
  const myRedEntry = currentUserName ? red.find((p: any) => p.name === currentUserName) : null;
  const mySide = myBlueEntry ? 'BLUE' : myRedEntry ? 'RED' : null;
  const myRole = getPlayerRole(myBlueEntry) || getPlayerRole(myRedEntry) || null;

  const roles = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

  return (
    <div className="bg-surface border border-primary-edge-soft rounded-2xl p-4 sm:p-5 shadow-xs text-foreground space-y-4 animate-in fade-in">
      {/* スタジアムヘッダー */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-primary-100 border border-primary-edge-soft flex items-center justify-center text-lg shrink-0">
            🏟️
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-black tracking-tight text-foreground flex items-center gap-1.5">
                <span>進行中の対戦カード</span>
                <span className="text-[10px] bg-success-100 border border-success-edge text-success-700 font-extrabold px-2 py-0.5 rounded-full">
                  進行中
                </span>
              </h2>
            </div>
            <p className="text-xs text-muted-strong font-medium">
              MMR差: <strong className="text-primary-700 font-mono">{result.mmrDiff || 0}</strong> │ Blue: {result.teamBlueMMR || 0} vs Red: {result.teamRedMMR || 0}
            </p>
          </div>
        </div>

        {/* アクションボタングループ */}
        <div className="flex items-center gap-2 flex-wrap">
          <Link
            href={result.id ? `/balancer/record?pending_id=${result.id}` : '/balancer/record'}
            className="px-3 py-1.5 min-h-[40px] bg-surface-subtle hover:bg-surface-hover text-foreground font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer border border-border"
            title="試合結果の入力・OCRスコアボード解析へ進む"
          >
            <span>📝 結果記録・OCR</span>
          </Link>

          <Link
            href="/casino"
            className="px-3 py-1.5 min-h-[40px] bg-primary-500 hover:bg-primary-600 text-stone-950 font-black text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer border border-primary-edge"
          >
            <Coins size={14} />
            <span>勝敗予想にベット</span>
          </Link>

          {isAdmin && onOpenAdminModal && (
            <button
              type="button"
              onClick={onOpenAdminModal}
              className="px-3 py-1.5 min-h-[40px] bg-surface-subtle hover:bg-surface-hover text-foreground border border-border font-bold text-xs rounded-xl transition cursor-pointer"
            >
              ⚙️ 運営詳細
            </button>
          )}
        </div>
      </div>

      {/* 👤 ログインユーザー専用の所属アナウンスバナー */}
      {mySide && (
        <div className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${
          mySide === 'BLUE'
            ? 'bg-secondary-50 dark:bg-secondary-950/30 border-secondary-edge-soft text-secondary-900 dark:text-secondary-200'
            : 'bg-danger-50 dark:bg-danger-950/30 border-danger-edge-soft text-danger-900 dark:text-danger-200'
        }`}>
          <div className="flex items-center gap-2">
            <span className="text-base">{mySide === 'BLUE' ? '🟦' : '🟥'}</span>
            <span className="font-bold">
              あなたは <strong className="font-black">{mySide}チーム ({myRole})</strong> です
            </span>
          </div>
        </div>
      )}

      {/* ⚔️ 5レーン対面グリッド */}
      <div className="space-y-1.5">
        {roles.map((role) => {
          const blueP = blue.find((p: any) => getPlayerRole(p) === role) || blue[roles.indexOf(role)];
          const redP = red.find((p: any) => getPlayerRole(p) === role) || red[roles.indexOf(role)];

          const isMyBlue = currentUserName && blueP?.name === currentUserName;
          const isMyRed = currentUserName && redP?.name === currentUserName;

          return (
            <div
              key={role}
              className="bg-surface-subtle/70 border border-border rounded-xl p-2 sm:p-2.5 flex items-center justify-between gap-2"
            >
              {/* BLUEサイド選手 */}
              <div className={`flex items-center gap-2 min-w-0 flex-1 ${isMyBlue ? 'p-1.5 rounded-lg bg-secondary-100/70 dark:bg-secondary-900/40 border border-secondary-edge' : ''}`}>
                <div className="w-6 h-6 rounded-lg bg-secondary-100 dark:bg-secondary-950/50 border border-secondary-edge-soft flex items-center justify-center text-[11px] font-black text-secondary-700 dark:text-secondary-300 shrink-0">
                  {blueP?.highest_rank?.slice(0, 1) || 'B'}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="text-xs sm:text-sm font-black text-foreground truncate">
                      {blueP?.name || '未定'}
                    </span>
                    {isMyBlue && (
                      <span className="text-[9px] font-black bg-secondary-600 text-white px-1 rounded shrink-0">YOU</span>
                    )}
                  </div>
                  <div className="text-[10px] text-muted-strong font-mono">
                    MMR {blueP?.mmr || 1200}
                  </div>
                </div>
              </div>

              {/* 中央レーンバッジ */}
              <div className="flex flex-col items-center justify-center px-1.5 shrink-0">
                <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface border border-border text-[10px] font-black font-mono text-foreground-soft">
                  {ROLE_ICONS[role]}
                  <span>{role}</span>
                </div>
              </div>

              {/* REDサイド選手 */}
              <div className={`flex items-center justify-end gap-2 min-w-0 flex-1 text-right ${isMyRed ? 'p-1.5 rounded-lg bg-danger-100/70 dark:bg-danger-900/40 border border-danger-edge' : ''}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-end gap-1">
                    {isMyRed && (
                      <span className="text-[9px] font-black bg-danger-600 text-white px-1 rounded shrink-0">YOU</span>
                    )}
                    <span className="text-xs sm:text-sm font-black text-foreground truncate">
                      {redP?.name || '未定'}
                    </span>
                  </div>
                  <div className="text-[10px] text-muted-strong font-mono">
                    MMR {redP?.mmr || 1200}
                  </div>
                </div>
                <div className="w-6 h-6 rounded-lg bg-danger-100 dark:bg-danger-950/50 border border-danger-edge-soft flex items-center justify-center text-[11px] font-black text-danger-700 dark:text-danger-300 shrink-0">
                  {redP?.highest_rank?.slice(0, 1) || 'R'}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 🧠 AI試合前戦術ブリーフィング (折りたたみ) */}
      {briefing && (
        <div className="bg-surface-subtle/60 border border-border rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setBriefingOpen(!briefingOpen)}
            className="w-full px-3.5 py-2.5 hover:bg-surface-hover flex items-center justify-between text-left transition cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <BrainCircuit size={15} className="text-primary-600 shrink-0" />
              <span className="text-xs font-black text-foreground">AI試合前戦術ブリーフィング</span>
              <span className="text-[10px] bg-primary-100 border border-primary-edge-soft text-primary-800 font-bold px-2 py-0.5 rounded-full">
                {briefing.overview.statusText}
              </span>
            </div>
            <div className="flex items-center gap-1 text-xs text-primary-700 font-bold shrink-0">
              <span>{briefingOpen ? '閉じる' : '開く'}</span>
              {briefingOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </div>
          </button>

          {briefingOpen && (
            <div className="p-3 border-t border-border space-y-2.5 text-xs bg-surface">
              <div className="p-2.5 rounded-lg bg-surface-subtle border border-border text-[11px] sm:text-xs text-foreground-soft">
                💡 <span className="font-bold text-foreground">{briefing.overview.favoredReason}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl bg-surface-subtle/70 border border-border flex flex-col justify-between">
                  <div>
                    <div className="text-[10px] font-extrabold text-primary-700 flex items-center gap-1 mb-1">
                      <Swords size={12} />
                      <span>最重要激突区間</span>
                    </div>
                    <div className="text-xs font-black text-foreground mb-1">
                      {briefing.keyMatchup.role}: {briefing.keyMatchup.bluePlayer} <span className="text-muted font-normal">vs</span> {briefing.keyMatchup.redPlayer}
                    </div>
                    <p className="text-[11px] text-foreground-soft leading-relaxed">
                      {briefing.keyMatchup.tacticalNote}
                    </p>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-border text-[10px] text-primary-700 font-mono font-bold">
                    MMR差: ±{briefing.keyMatchup.mmrDiff}
                  </div>
                </div>

                <div className={`p-3 rounded-xl border flex flex-col justify-between ${
                  mySide === 'BLUE'
                    ? 'bg-secondary-50 dark:bg-secondary-950/30 border-secondary-edge-strong'
                    : 'bg-surface-subtle/70 border-secondary-edge-soft'
                }`}>
                  <div>
                    <div className="text-[10px] font-extrabold text-secondary-700 flex items-center gap-1 mb-1">
                      <span>🟦 Blueチームの勝ち筋</span>
                      {mySide === 'BLUE' && (
                        <span className="text-[9px] bg-secondary-600 text-white px-1 rounded font-black">自軍</span>
                      )}
                    </div>
                    <div className="text-xs font-black text-foreground mb-1">
                      {briefing.blueWinCondition.title}
                    </div>
                    <p className="text-[11px] text-foreground-soft leading-relaxed">
                      {briefing.blueWinCondition.strategy}
                    </p>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-border text-[10px] text-secondary-700 font-medium">
                    {briefing.blueWinCondition.phase}
                  </div>
                </div>

                <div className={`p-3 rounded-xl border flex flex-col justify-between ${
                  mySide === 'RED'
                    ? 'bg-danger-50 dark:bg-danger-950/30 border-danger-edge-strong'
                    : 'bg-surface-subtle/70 border-danger-edge-soft'
                }`}>
                  <div>
                    <div className="text-[10px] font-extrabold text-danger-700 flex items-center gap-1 mb-1">
                      <span>🟥 Redチームの勝ち筋</span>
                      {mySide === 'RED' && (
                        <span className="text-[9px] bg-danger-600 text-white px-1 rounded font-black">自軍</span>
                      )}
                    </div>
                    <div className="text-xs font-black text-foreground mb-1">
                      {briefing.redWinCondition.title}
                    </div>
                    <p className="text-[11px] text-foreground-soft leading-relaxed">
                      {briefing.redWinCondition.strategy}
                    </p>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-border text-[10px] text-danger-700 font-medium">
                    {briefing.redWinCondition.phase}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 見学・待機者 */}
      {spectators.length > 0 && (
        <div className="pt-2 border-t border-border flex items-center justify-between flex-wrap gap-2 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-muted-strong font-bold flex items-center gap-1">
              <Users size={13} />
              <span>見学・待機 ({spectators.length}人):</span>
            </span>
            {spectators.map((s: any, idx: number) => {
              const specName = typeof s === 'string' ? s : s.name;
              const isSpectatorFixed = players?.find((p) => p.name === specName)?.is_spectator_fixed;
              return (
                <span key={idx} className="bg-surface-subtle text-foreground-soft px-2 py-0.5 rounded-lg text-[11px] font-bold border border-border">
                  {specName}
                  {players && (
                    <span className="ml-1 text-[10px] text-muted">{isSpectatorFixed ? '（見学）' : '（待機）'}</span>
                  )}
                </span>
              );
            })}
          </div>
          <span className="text-[10px] text-primary-700 font-bold">
            ※待機の方は次戦優先選出の対象です
          </span>
        </div>
      )}
    </div>
  );
}
