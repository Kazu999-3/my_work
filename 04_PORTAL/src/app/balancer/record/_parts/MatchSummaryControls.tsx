'use client';

import { RefreshCw, Target } from 'lucide-react';
import { parseDurationText } from './ocrUtils';

interface MatchSummaryControlsProps {
  winningTeam: 'BLUE' | 'RED' | null;
  onSelectWinningTeam: (team: 'BLUE' | 'RED') => void;
  durationText: string;
  onChangeDurationText: (text: string) => void;
  isFinalMatch: boolean;
  onChangeIsFinalMatch: (checked: boolean) => void;
  submitting: boolean;
  missingNamesCount?: number;
  onSubmit: () => void;
}

export default function MatchSummaryControls({
  winningTeam,
  onSelectWinningTeam,
  durationText,
  onChangeDurationText,
  isFinalMatch,
  onChangeIsFinalMatch,
  submitting,
  missingNamesCount = 0,
  onSubmit,
}: MatchSummaryControlsProps) {
  const parsedSec = parseDurationText(durationText);
  const isEarlySurrender = parsedSec !== undefined && parsedSec < 18 * 60;
  const missingReasons: string[] = [];
  if (!winningTeam) missingReasons.push('勝利チーム（BLUE / RED）の選択');
  if (missingNamesCount > 0) missingReasons.push(`未入力のプレイヤー名（あと${missingNamesCount}人）`);
  const isSaveDisabled = submitting || !winningTeam || missingNamesCount > 0;

  return (
    <div className="border-t border-border pt-6 space-y-4">
      {/* 上段：設定・オプション群（3カラムグリッド） */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* 1. 勝利チーム選択 */}
        <div className="bg-black/3 dark:bg-white/5 p-3 rounded-xl border border-border flex flex-col justify-between gap-2">
          <span className="text-xs font-black text-muted-strong flex items-center gap-1">
            🏆 勝利チームの選択
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onSelectWinningTeam('BLUE')}
              className={`py-2 px-3 rounded-lg font-black text-xs sm:text-sm transition cursor-pointer flex items-center justify-center gap-1 border ${
                winningTeam === 'BLUE'
                  ? 'bg-secondary-600 text-white border-secondary-500 shadow-md shadow-secondary-600/30 ring-2 ring-secondary-400'
                  : 'bg-surface text-muted-strong border-border hover:bg-black/5 hover:text-foreground'
              }`}
            >
              BLUE勝利
            </button>
            <button
              type="button"
              onClick={() => onSelectWinningTeam('RED')}
              className={`py-2 px-3 rounded-lg font-black text-xs sm:text-sm transition cursor-pointer flex items-center justify-center gap-1 border ${
                winningTeam === 'RED'
                  ? 'bg-danger-600 text-white border-danger-500 shadow-md shadow-danger-600/30 ring-2 ring-danger-400'
                  : 'bg-surface text-muted-strong border-border hover:bg-black/5 hover:text-foreground'
              }`}
            >
              RED勝利
            </button>
          </div>
        </div>

        {/* 2. 試合時間（スクショ解析で自動入力。18分未満の敗北は MMR 減少が半分になる） */}
        <div className="bg-black/3 dark:bg-white/5 p-3 rounded-xl border border-border flex flex-col justify-between gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-muted-strong flex items-center gap-1">
              ⏱️ 試合時間
            </span>
            <input
              type="text"
              inputMode="numeric"
              value={durationText}
              onChange={(e) => onChangeDurationText(e.target.value)}
              placeholder="28:14"
              className="w-24 px-2 py-1 rounded-lg bg-surface border border-border text-sm font-mono text-foreground font-bold text-center focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>
          <p className="text-[11px] text-muted-strong leading-tight">
            {durationText && parsedSec === undefined
              ? '「分:秒」で入力（例 28:14）'
              : '18分未満の早期終了は敗北側のMMR減少が半分に緩和されます'}
          </p>
          {isEarlySurrender && (
            <span className="text-[10px] font-black text-amber-700 dark:text-amber-400 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 rounded flex items-center gap-1 animate-pulse">
              ⚡ 早期投了緩和(-50%)が適用されます
            </span>
          )}
        </div>

        {/* 3. 🏁 本日の最終戦チェックボックス（解散時にVCステータスを自動クリア） */}
        <label className="bg-black/3 dark:bg-white/5 hover:bg-black/5 dark:hover:bg-white/10 p-3 rounded-xl border border-border flex items-start gap-2.5 cursor-pointer transition select-none">
          <input
            type="checkbox"
            checked={isFinalMatch}
            onChange={(e) => onChangeIsFinalMatch(e.target.checked)}
            className="w-4 h-4 mt-0.5 rounded text-secondary-600 focus:ring-secondary-500 cursor-pointer shrink-0"
          />
          <div className="text-xs font-bold text-foreground leading-snug">
            <span>🏁 本日の最終戦</span>
            <p className="text-[11px] font-normal text-muted-strong mt-0.5 leading-relaxed">
              ONにすると保存時にDiscordのVC横吹き出しステータスを自動で消去します
            </p>
          </div>
        </label>
      </div>

      {/* 下段：保存送信ボタン ＋ 不足項目案内 */}
      <div className="pt-2 flex flex-col items-center justify-center gap-2">
        <button
          onClick={onSubmit}
          disabled={isSaveDisabled}
          type="button"
          className={`w-full max-w-md py-3.5 px-6 rounded-xl font-black text-base transition flex items-center justify-center gap-2.5 shadow-lg ${
            isSaveDisabled
              ? 'bg-black/5 dark:bg-white/5 text-faint cursor-not-allowed border border-border'
              : 'bg-gradient-to-r from-success-600 to-secondary-600 text-white hover:from-success-500 hover:to-secondary-500 shadow-success-900/30 cursor-pointer active:scale-[0.99]'
          }`}
        >
          {submitting ? <RefreshCw className="h-5 w-5 animate-spin" /> : <Target className="h-5 w-5" />}
          <span>試合結果を保存してMMR更新</span>
        </button>
        {missingReasons.length > 0 && (
          <p className="text-xs font-bold text-danger-600 dark:text-danger-400 flex items-center gap-1 bg-danger-500/10 px-3 py-1 rounded-full border border-danger-500/20">
            ⚠️ 保存するには「{missingReasons.join('」と「')}」が必要です
          </p>
        )}
      </div>
    </div>
  );
}
