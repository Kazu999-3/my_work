"use client";

import React, { memo } from "react";
import { RefreshCw, Trophy } from "lucide-react";

export interface Bo3State {
  isActive: boolean;
  gameNumber: number; // 1, 2, 3
  team1Name: string;
  team2Name: string;
  team1Wins: number;
  team2Wins: number;
  team1IsCurrentlyBlue: boolean;
  isFinished: boolean;
  history: Array<{ game: number; winnerTeamName: string; winnerSide: 'BLUE' | 'RED' }>;
}

interface BalancerBo3ManagerProps {
  bo3State: Bo3State | null;
  onStartBo3?: () => void;
  onRecordBo3Win: (side: 'BLUE' | 'RED') => void;
  onNextBo3Game: () => void;
  onResetBo3: () => void;
}


export const BalancerBo3Manager = memo(function BalancerBo3Manager({
  bo3State,
  onRecordBo3Win,
  onNextBo3Game,
  onResetBo3,
}: BalancerBo3ManagerProps) {
  if (!bo3State) return null;

  const currentGameRecord = bo3State.history.find((h) => h.game === bo3State.gameNumber);
  const currentGameRecorded = Boolean(currentGameRecord);


  return (
    <div className="p-4 rounded-2xl bg-gradient-to-r from-primary-50 via-primary-50 to-primary-50 border-2 border-primary-edge shadow-md space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <span className="text-base">🏆</span>
          <strong className="text-foreground text-sm font-black">
            BO3 シリーズ進行中 — 第{bo3State.gameNumber}戦
          </strong>
          {bo3State.gameNumber === 3 && (
            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-danger-600 text-white animate-pulse">
              🔥 1-1 運命の最終決戦！
            </span>
          )}
          {bo3State.isFinished && (
            <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-success-600 text-white">
              🎉 シリーズ決着！
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onResetBo3}
          className="text-[11px] font-bold text-muted-strong hover:text-foreground-soft underline cursor-pointer"
        >
          BO3を終了
        </button>
      </div>

      <p className="text-[11px] font-bold text-muted-strong leading-relaxed break-words">
        ※ 勝利ボタンは画面上の進行メモです。MMRは更新されません（MMRの更新は「試合結果を記録」で行います）。
        進行はこの端末のブラウザに保存され、ページを再読み込みしても残ります。「BO3を終了」で消えます。
      </p>

      {/* チーム別スコア比較 */}
      <div className="grid grid-cols-2 gap-3 bg-surface p-3 rounded-xl border border-primary-edge-soft">
        {/* BLUEチーム */}
        <div className="text-center space-y-1 min-w-0">
          <span className="text-[11px] font-extrabold text-secondary-700 block break-words">
            🔵 BLUE: {bo3State.team1IsCurrentlyBlue ? bo3State.team1Name : bo3State.team2Name}
          </span>
          <div className="flex items-center justify-center gap-1.5 text-lg font-black">
            <span className={`w-3.5 h-3.5 rounded-full border ${ (bo3State.team1IsCurrentlyBlue ? bo3State.team1Wins : bo3State.team2Wins) >= 1 ? 'bg-secondary-600 border-secondary-edge-strong' : 'bg-surface-hover border-border' }`} />
            <span className={`w-3.5 h-3.5 rounded-full border ${ (bo3State.team1IsCurrentlyBlue ? bo3State.team1Wins : bo3State.team2Wins) >= 2 ? 'bg-secondary-600 border-secondary-edge-strong' : 'bg-surface-hover border-border' }`} />
            <span className="text-sm font-mono ml-1 text-secondary-900">
              ({bo3State.team1IsCurrentlyBlue ? bo3State.team1Wins : bo3State.team2Wins}勝)
            </span>
          </div>
          {!bo3State.isFinished && (
            <button
              type="button"
              onClick={() => onRecordBo3Win('BLUE')}
              disabled={currentGameRecorded}
              className="mt-1 px-2.5 py-1 min-h-[44px] max-w-full whitespace-normal break-words rounded-lg bg-secondary-100 hover:bg-secondary-200 disabled:opacity-50 disabled:cursor-not-allowed text-secondary-900 font-bold text-[11px] border border-secondary-edge transition cursor-pointer"
            >
              🔵 この試合 Blue勝利
            </button>
          )}
        </div>

        {/* REDチーム */}
        <div className="text-center space-y-1 border-l border-border min-w-0">
          <span className="text-[11px] font-extrabold text-danger-700 block break-words">
            🔴 RED: {!bo3State.team1IsCurrentlyBlue ? bo3State.team1Name : bo3State.team2Name}
          </span>
          <div className="flex items-center justify-center gap-1.5 text-lg font-black">
            <span className={`w-3.5 h-3.5 rounded-full border ${ (!bo3State.team1IsCurrentlyBlue ? bo3State.team1Wins : bo3State.team2Wins) >= 1 ? 'bg-danger-600 border-danger-edge-strong' : 'bg-surface-hover border-border' }`} />
            <span className={`w-3.5 h-3.5 rounded-full border ${ (!bo3State.team1IsCurrentlyBlue ? bo3State.team1Wins : bo3State.team2Wins) >= 2 ? 'bg-danger-600 border-danger-edge-strong' : 'bg-surface-hover border-border' }`} />
            <span className="text-sm font-mono ml-1 text-danger-900">
              ({!bo3State.team1IsCurrentlyBlue ? bo3State.team1Wins : bo3State.team2Wins}勝)
            </span>
          </div>
          {!bo3State.isFinished && (
            <button
              type="button"
              onClick={() => onRecordBo3Win('RED')}
              disabled={currentGameRecorded}
              className="mt-1 px-2.5 py-1 min-h-[44px] max-w-full whitespace-normal break-words rounded-lg bg-danger-100 hover:bg-danger-200 disabled:opacity-50 disabled:cursor-not-allowed text-danger-900 font-bold text-[11px] border border-danger-edge transition cursor-pointer"
            >
              🔴 この試合 Red勝利
            </button>
          )}
        </div>
      </div>

      {/* 次戦へ進むボタン */}
      {!bo3State.isFinished && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold text-center break-words" role="status">
            {currentGameRecorded
              ? `✅ 第${bo3State.gameNumber}戦の勝敗を記録済みです（${currentGameRecord?.winnerTeamName} の勝利）。次戦へ進めます。`
              : `先に第${bo3State.gameNumber}戦の勝利チームを記録してください。記録するまで次戦へ進めません。`}
          </p>
          <div className="flex justify-center">
            <button
              type="button"
              onClick={onNextBo3Game}
              disabled={!currentGameRecorded}
              className="w-full bg-gradient-to-r from-primary-600 to-primary-600 hover:from-primary-500 hover:to-primary-500 disabled:opacity-50 disabled:cursor-not-allowed text-white px-4 py-2.5 min-h-[44px] rounded-xl font-black text-xs transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer whitespace-normal break-words"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              第{bo3State.gameNumber + 1}戦へ進む (陣営サイド交代)
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
