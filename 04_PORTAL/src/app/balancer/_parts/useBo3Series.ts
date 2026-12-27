import { useEffect, useState } from "react";
import { toast } from "../../../components/Toaster";

type SetMessage = (m: { type: string; text: string }) => void;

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

const BO3_STORAGE_KEY = 'ktm_bo3_series_state';

function isValidBo3State(v: unknown): v is Bo3State {
  if (!v || typeof v !== 'object') return false;
  const b = v as Record<string, unknown>;
  return (
    typeof b.gameNumber === 'number' && b.gameNumber >= 1 && b.gameNumber <= 3 &&
    typeof b.team1Name === 'string' && typeof b.team2Name === 'string' &&
    typeof b.team1Wins === 'number' && typeof b.team2Wins === 'number' &&
    typeof b.team1IsCurrentlyBlue === 'boolean' &&
    typeof b.isFinished === 'boolean' &&
    Array.isArray(b.history)
  );
}

/**
 * 🏆 BO3 (Best of 3) シリーズの進行（開始・勝敗記録・サイド交代・リセット）。
 * 2026-10-07: app/balancer/page.tsx から分離（処理は分離前と同じ）。
 * 勝利ボタンは画面上の進行メモで、MMRは更新しない（MMR更新は試合結果記録で行う）。
 * 進行はこの端末の localStorage に保持し、リロードしても残る（終了・リセットで消える）。
 */
export function useBo3Series(balanceResult: any, setBalanceResult: (r: any) => void, setMessage: SetMessage) {
  const [bo3State, setBo3State] = useState<Bo3State | null>(null);
  const [bo3Loaded, setBo3Loaded] = useState(false);

  // 保存済みの進行を復元（SSRとの表示差異を避けるためマウント後に読む）
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(BO3_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isValidBo3State(parsed)) setBo3State({ ...parsed, isActive: true });
      }
    } catch {}
    setBo3Loaded(true);
  }, []);

  // 進行を保持（復元完了前は保存済みデータを上書きしない）
  useEffect(() => {
    if (!bo3Loaded) return;
    try {
      if (bo3State) window.localStorage.setItem(BO3_STORAGE_KEY, JSON.stringify(bo3State));
      else window.localStorage.removeItem(BO3_STORAGE_KEY);
    } catch {}
  }, [bo3State, bo3Loaded]);

  // BO3シリーズ開始
  const handleStartBo3 = () => {
    if (!balanceResult) return;
    const t1Name = `Team ${balanceResult.teamBlue?.[0]?.name || 'Blue'}`;
    const t2Name = `Team ${balanceResult.teamRed?.[0]?.name || 'Red'}`;
    setBo3State({
      isActive: true,
      gameNumber: 1,
      team1Name: t1Name,
      team2Name: t2Name,
      team1Wins: 0,
      team2Wins: 0,
      team1IsCurrentlyBlue: true,
      isFinished: false,
      history: []
    });
    setMessage({ type: 'success', text: `🏆 【BO3シリーズ開始】${t1Name} vs ${t2Name} の2本先取マッチがスタートしました！` });
  };

  // BO3ゲーム勝敗記録
  const handleRecordBo3Win = (side: 'BLUE' | 'RED') => {
    if (!bo3State || bo3State.isFinished) return;
    // 同じ試合の勝敗を二重に記録しない
    if (bo3State.history.some((h) => h.game === bo3State.gameNumber)) {
      setMessage({ type: 'error', text: `第${bo3State.gameNumber}戦の勝敗は記録済みです。次戦へ進んでください。` });
      return;
    }

    const isTeam1Winner = (side === 'BLUE' && bo3State.team1IsCurrentlyBlue) || (side === 'RED' && !bo3State.team1IsCurrentlyBlue);
    const winnerName = isTeam1Winner ? bo3State.team1Name : bo3State.team2Name;
    const nextT1Wins = isTeam1Winner ? bo3State.team1Wins + 1 : bo3State.team1Wins;
    const nextT2Wins = !isTeam1Winner ? bo3State.team2Wins + 1 : bo3State.team2Wins;
    const isSeriesFinished = nextT1Wins >= 2 || nextT2Wins >= 2;

    const newHistory = [
      ...bo3State.history,
      { game: bo3State.gameNumber, winnerTeamName: winnerName, winnerSide: side }
    ];

    setBo3State({
      ...bo3State,
      team1Wins: nextT1Wins,
      team2Wins: nextT2Wins,
      isFinished: isSeriesFinished,
      history: newHistory
    });

    if (isSeriesFinished) {
      const champion = nextT1Wins >= 2 ? bo3State.team1Name : bo3State.team2Name;
      const score = `${Math.max(nextT1Wins, nextT2Wins)} - ${Math.min(nextT1Wins, nextT2Wins)}`;
      setMessage({ type: 'success', text: `🎉 【BO3シリーズ決着】${champion} が ${score} でシリーズを制覇しました！🏆` });
      toast.success(`🎉 【BO3シリーズ決着】\n${champion} が ${score} でシリーズを制覇しました！\nDiscordへ総合リザルトを投稿できます。`);
    } else {
      setMessage({ type: 'success', text: `✅ 第${bo3State.gameNumber}戦: ${winnerName} が勝利！「第${bo3State.gameNumber + 1}戦へ（サイド交代）」を押して次戦へ進んでください。` });
    }
  };

  // BO3次戦移行（サイド交代）
  const handleNextBo3Game = () => {
    if (!bo3State || !balanceResult) return;
    if (bo3State.isFinished) return;
    // 勝敗未記録のまま次戦へ進めない
    if (!bo3State.history.some((h) => h.game === bo3State.gameNumber)) {
      setMessage({ type: 'error', text: `先に第${bo3State.gameNumber}戦の勝利チームを記録してください（勝利ボタンは進行メモで、MMRは更新されません）。` });
      return;
    }

    // 陣営を交代
    setBalanceResult({
      ...balanceResult,
      teamBlue: balanceResult.teamRed,
      teamRed: balanceResult.teamBlue,
      teamBlueMMR: balanceResult.teamRedMMR,
      teamRedMMR: balanceResult.teamBlueMMR,
    });

    setBo3State({
      ...bo3State,
      gameNumber: bo3State.gameNumber + 1,
      team1IsCurrentlyBlue: !bo3State.team1IsCurrentlyBlue
    });

    setMessage({
      type: 'success',
      text: `🔄 【BO3 第${bo3State.gameNumber + 1}戦】サイドを交代しました！（${bo3State.gameNumber + 1 === 3 ? '🔥 1-1 運命の最終決戦！' : ''}）`
    });
  };

  // BO3リセット
  const handleResetBo3 = () => {
    if (!confirm('BO3シリーズを終了してリセットしますか？')) return;
    setBo3State(null);
    setMessage({ type: 'success', text: 'BO3シリーズを終了しました。' });
  };

  return { bo3State, handleStartBo3, handleRecordBo3Win, handleNextBo3Game, handleResetBo3 };
}
