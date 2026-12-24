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
  /** 保存前確認サマリー用 */
  enteredCount?: number;
  blueKills?: number;
  redKills?: number;
  kdaMissingCount?: number;
  duplicateCount?: number;
  /** OCRで反映された勝者・試合時間（色付け） */
  ocrWinnerApplied?: boolean;
  ocrDurationApplied?: boolean;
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
  enteredCount = 0,
  blueKills = 0,
  redKills = 0,
  kdaMissingCount = 0,
  duplicateCount = 0,
  ocrWinnerApplied = false,
  ocrDurationApplied = false,
  onSubmit,
}: MatchSummaryControlsProps) {
  const parsedSec = parseDurationText(durationText);
  const isEarlySurrender = parsedSec !== undefined && parsedSec < 18 * 60;
  const missingReasons: string[] = [];
  if (!winningTeam) missingReasons.push('勝利チーム（BLUE / RED）の選択');
  if (missingNamesCount > 0) missingReasons.push(`未入力のプレイヤー名（あと${missingNamesCount}人）`);
  if (duplicateCount > 0) missingReasons.push(`重複しているプレイヤー（${duplicateCount}名）`);
  const requiredMissingCount = (winningTeam ? 0 : 1) + missingNamesCount;
  const isSaveDisabled = submitting || !winningTeam || missingNamesCount > 0 || duplicateCount > 0;

  return (
    <div className="border-t border-border pt-6 space-y-4">
      {/* 上段：設定・オプション群（3カラムグリッド） */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* 1. 勝利チーム選択 */}
        <div className={`p-3 rounded-xl border flex flex-col justify-between gap-2 ${ocrWinnerApplied ? 'bg-amber-100 dark:bg-amber-950/40 border-amber-400 dark:border-amber-500' : 'bg-black/3 dark:bg-white/5 border-border'}`}>
          <span className="text-xs font-black text-muted-strong flex items-center gap-1">
            🏆 勝利チームの選択（必須）
            {ocrWinnerApplied && <span className="text-[9px] font-black px-1 py-0.5 rounded bg-amber-500 text-white">OCR反映・要確認</span>}
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onSelectWinningTeam('BLUE')}
              className={`py-2 px-3 min-h-[44px] rounded-lg font-black text-xs sm:text-sm transition cursor-pointer flex items-center justify-center gap-1 border ${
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
              className={`py-2 px-3 min-h-[44px] rounded-lg font-black text-xs sm:text-sm transition cursor-pointer flex items-center justify-center gap-1 border ${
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
        <div className={`p-3 rounded-xl border flex flex-col justify-between gap-1.5 ${ocrDurationApplied ? 'bg-amber-100 dark:bg-amber-950/40 border-amber-400 dark:border-amber-500' : 'bg-black/3 dark:bg-white/5 border-border'}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-muted-strong flex items-center gap-1">
              ⏱️ 試合時間（任意）
              {ocrDurationApplied && <span className="text-[9px] font-black px-1 py-0.5 rounded bg-amber-500 text-white">OCR反映・要確認</span>}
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

      {/* 保存前の確認サマリー（勝者・スコア・入力済み人数） */}
      <div className="bg-surface-subtle border border-border rounded-xl px-4 py-3 text-xs font-bold text-foreground-soft flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-black text-foreground">保存前の確認:</span>
        <span>勝者: {winningTeam ? `${winningTeam}チーム` : '未選択'}</span>
        <span>スコア（キル合計）: BLUE {blueKills} - {redKills} RED</span>
        <span>プレイヤー入力済み: {enteredCount}/10名</span>
        <span>K/D/A未入力: {kdaMissingCount}名分（空欄は0として保存）</span>
        {duplicateCount > 0 && <span className="text-danger-600 dark:text-danger-400">⚠️ 重複: {duplicateCount}名</span>}
      </div>

      {/* 下段：保存送信ボタン ＋ 未入力件数（常時表示） */}
      <div className="pt-2 flex flex-col items-center justify-center gap-2">
        <p
          className={`text-xs font-bold flex items-center gap-1 px-3 py-1 rounded-full border ${
            requiredMissingCount > 0 || duplicateCount > 0
              ? 'text-danger-600 dark:text-danger-400 bg-danger-500/10 border-danger-500/20'
              : 'text-success-700 dark:text-success-400 bg-success-500/10 border-success-500/20'
          }`}
        >
          {requiredMissingCount > 0 || duplicateCount > 0
            ? `⚠️ 必須の未入力: ${requiredMissingCount}件${missingReasons.length > 0 ? `（${missingReasons.join('、')}）` : ''}`
            : '✅ 必須項目はすべて入力済みです（未入力 0件）'}
        </p>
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
      </div>
    </div>
  );
}
