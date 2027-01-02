"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { X, Shield, ChevronDown, ChevronUp } from "lucide-react";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { Spinner } from "../../components/Feedback";
import dynamic from "next/dynamic";
import { diagnoseMmrGaps } from "../../lib/balancer/diagnosis";
import { buildTierBandLobbies, getPlayerBandMmr, getPlayerTierBand } from "../../lib/balancer/tierBand";
import { sortPlayers, filterPlayers } from "../../lib/balancer/playerList";
import { buildFestivalResult } from "../../lib/balancer/teams";
import { useBalancerAdminStats } from "./_parts/useBalancerAdminStats";
import { usePlayerRoster } from "./_parts/usePlayerRoster";
import { useBo3Series } from "./_parts/useBo3Series";
import { useResultSwap } from "./_parts/useResultSwap";
import { useResultActions } from "./_parts/useResultActions";
import { ExperienceSummary, makeSortableHeader, getPlayerExperienceBadge, MatchingGlossary, UsageGuide } from "./_parts/PageSections";
import BalanceResultModal from "./_parts/BalanceResultModal";
import BalancerHeader from "./_parts/BalancerHeader";
import GapDiagnosisPanel from "./_parts/GapDiagnosisPanel";
import TableSplitPanel from "./_parts/TableSplitPanel";
import PlayerListTable from "./_parts/PlayerListTable";
import QuickActionBar from "./_parts/QuickActionBar";
import TodayCustomStatsBar from "./_parts/TodayCustomStatsBar";
import { BalancerVcManager } from "./components/BalancerVcManager";
import CustomSubNav from "../../components/CustomSubNav";
import ConfirmDialog from "../../components/ConfirmDialog";
import type {
  BalancerPlayer,
  BalanceResult,
  BalancerPayloadParticipant,
  TableSplit,
  SelectionMode,
} from "./_parts/types";

// ── 遅延読込 ───────────────────────────────────────────────────────
// いずれも「常に表示されるわけではない」ものを、必要になるまで読み込まない。
//   ProfileModal        … selectedPlayer が選ばれたときだけ表示するモーダル
//   BalancerStadiumView … balanceResult が確定したあとにだけ表示
// ⚠️ dynamic 化が効くのは「描画されるまでマウントされない」場合だけ。
//    上記2つはいずれも元から条件付き描画なので、そのまま効果が出る。
const ProfileModal = dynamic(() => import("../ktm-admin/ProfileModal"), { ssr: false });
const BalancerStadiumView = dynamic(() => import("./components/BalancerStadiumView"), { ssr: false });

// 格差診断: 対面を組めない外れ値とみなすMMR差
const GAP_THRESHOLD = 250;
// ハンデ参加時にチーム分けの計算上で差し引くMMR（実際の戦績・MMRは変わらない）
const HANDICAP_MMR_PENALTY = 150;

/**
 * 参加者リストからチーム分けAPIリクエスト用のペイロードを構築する純粋関数
 * （06_code_smells_and_dod.md: 引数オブジェクト化 ＆ 責務の分離）
 */
function buildParticipantPayloads({
  activePlayers,
  handicapIds,
  defaultHandicapPenalty,
  selectedBand,
}: {
  activePlayers: BalancerPlayer[];
  handicapIds: (string | number)[];
  defaultHandicapPenalty: number;
  selectedBand?: 'UPPER' | 'LOWER';
}): BalancerPayloadParticipant[] {
  return activePlayers.map((p) => {
    const pref1 = p.role_preferences?.primary;
    const customH = p.customHandicap || p.role_preferences?.customHandicap;
    const isHandicapped = handicapIds.includes(p.id) || Boolean(customH);
    const fixedRole = p.is_fixed && pref1 && pref1 !== 'ALL' && pref1 !== '-' ? pref1 : null;
    // 2026-12-24 統一仕様: フラグに関係なく上位帯全員を中初級帯の補充候補とし、オフレーン制限を維持
    const forceOffroleForLowerBand =
      selectedBand === 'LOWER' &&
      getPlayerTierBand(getPlayerBandMmr(p)) === 'UPPER';

    return {
      name: p.name,
      isFixed: Boolean(p.is_fixed),
      isSpectatorFixed: Boolean(p.is_spectator_fixed),
      fixedRole,
      handicap: isHandicapped,
      handicapMmrPenalty: customH?.mmrPenalty ?? (handicapIds.includes(p.id) ? defaultHandicapPenalty : 0),
      handicapRule: customH?.rule ?? (handicapIds.includes(p.id) ? 'ハンデ参加' : null),
      handicappedBy: customH?.by ?? null,
      forceOffroleForLowerBand,
    };
  });
}

// カスタムバランサー。状態の大半は _parts/ のフック（参加者リスト・BO3・入れ替え・共有操作・初期レーン編集）が持ち、
// ここはチーム分けの実行と画面の組み立てだけを担う。
// 2026-10-07: 3,029行 → 1,140行（82168c14）→ 本ファイル。使われていなかった状態(selectedHandicaps / showRecordPanel)を削除。
export default function BalancerPage() {
  const { user: currentUser } = useCurrentUser();

  // 🏆 直前の試合結果とMMR変動サマリー（sessionStorage連携）
  const [lastMatchResult, setLastMatchResult] = useState<{
    matchId?: string;
    winningTeam: 'BLUE' | 'RED';
    updates: Array<{ name: string; team: string; role: string; champion_name?: string; mmrDelta: number; newMmr: number }>;
    recordedAt: number;
  } | null>(null);

  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        const raw = sessionStorage.getItem('ktm_last_match_result');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Date.now() - parsed.recordedAt < 15 * 60 * 1000) {
            setLastMatchResult(parsed);
          }
        }
      }
    } catch {}
  }, []);

  const handleDismissLastMatch = () => {
    setLastMatchResult(null);
    try {
      sessionStorage.removeItem('ktm_last_match_result');
    } catch {}
  };
  const [message, setMessage] = useState({ type: "", text: "" });

  // ★ 管理者向け（整合性チェック・品質統計）
  const [isAdmin, setIsAdmin] = useState(false);
  const [rebuildingMmr, setRebuildingMmr] = useState(false);
  const {
    integrityData, checkingIntegrity, checkIntegrity,
    predStats, fetchPredStats, sideStats, satStats, tallyingSat, fetchSatStats,
  } = useBalancerAdminStats(isAdmin);

  const { players, setPlayers, loading, saving, flashingPlayerIds, fetchPlayers, handleInputChange, applyBulkRosterUpdate } = usePlayerRoster(isAdmin, setMessage);

  const [balancing, setBalancing] = useState(false);
  // 画面内確認モーダル（標準 confirm() を完全廃止し、上書き・帯不足・MMR再計算を統一）
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    onConfirm: () => void;
    onCancel?: () => void;
  } | null>(null);
  const [balanceResult, setBalanceResult] = useState<BalanceResult | null>(null); // モーダルプレビュー用
  const [confirmedResult, setConfirmedResult] = useState<BalanceResult | null>(null); // 正式に確定されたチーム分け
  const [proposals, setProposals] = useState<BalanceResult[]>([]);
  // 手動入れ替え後に元案へ戻すためのスナップショット
  const [originalProposals, setOriginalProposals] = useState<BalanceResult[]>([]);
  const [selectedProposalIdx, setSelectedProposalIdx] = useState<number>(0);
  const [analysis, setAnalysis] = useState<Record<string, unknown> | null>(null);
  // ★ チーム分け結果モーダルの表示フラグ
  const [showResultModal, setShowResultModal] = useState(false);
  // Discord送信前の未送信案があるか。送信成功時は useResultActions の onConfirm が
  // 表示中の balanceResult そのものを confirmedResult に入れるため、両者が同一
  // オブジェクトなら送信済み、別オブジェクト（新規案・送信後の入れ替え等）なら未送信。
  const hasUnsentResult = Boolean(balanceResult) && balanceResult !== confirmedResult;

  // フィルター・並び替え
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  // 最近参加（直近30日以内）だけに絞るクイックフィルター（状態フィルターと併用可、UX改善第3弾）
  const [recentOnly, setRecentOnly] = useState(false);
  const [sortConfig, setSortConfig] = useState({ key: "no", direction: "asc" });
  const [selectedPlayer, setSelectedPlayer] = useState<BalancerPlayer | null>(null);

  // BL-02: 探索強度（常に200=精密で固定）
  const [searchDepth, setSearchDepth] = useState(200);
  // 11人以上の時に出る人の選び方（公平 / 低レート優先 / 高レート優先）
  const [selectionMode, setSelectionMode] = useState<SelectionMode>('fair');

  // 格差診断: 参加者をMMR順に2人ずつペアにし、「近い実力の相手がいない人」を検出する。
  // チーム全体のMMR幅より「レーン対面の格差」が体験に効くため、対面を組めない外れ値を警告する。
  const gapDiagnosis = useMemo(() => diagnoseMmrGaps(players, GAP_THRESHOLD), [players]);

  // ハンデ参加(オフロール等)の指定。チーム分け結果とDiscord通知に明示する。
  const [handicapIds, setHandicapIds] = useState<(string | number)[]>([]);
  const toggleHandicap = (id: string | number) =>
    setHandicapIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  // チーム分け結果は名前ベースなので、ハンデ対象の「名前」集合に変換して照合する
  const handicapNames = useMemo(
    () => new Set<string>(players.filter((p: BalancerPlayer) => handicapIds.includes(p.id)).map((p: BalancerPlayer) => p.name)),
    [players, handicapIds]
  );

  // 帯分けロビー編成: 最高レーンMMR 1450基準の2帯（10〜19名時は案A＋厳格保護を自動推奨）
  const [selectedTable, setSelectedTable] = useState<TableSplit | null>(null);
  const [manualFlatOverride, setManualFlatOverride] = useState(false);
  const tableSplit = useMemo(() => buildTierBandLobbies(players), [players]);
  const effectiveTable: TableSplit | null = useMemo(() => {
    if (selectedTable) return selectedTable;
    if (manualFlatOverride || !tableSplit?.recommendedBand) return null;
    const target = tableSplit.recommendedBand === 'LOWER' ? tableSplit.lower : tableSplit.upper;
    return { label: target.label, ids: target.ids, band: target.band };
  }, [selectedTable, manualFlatOverride, tableSplit]);
  // SPEC 12: 運営ツール（VC操作・帯分け・格差診断）は初期状態・閉
  const [showOpsTools, setShowOpsTools] = useState(false);
  // 帯分け不足ダイアログでキャンセルした一般ユーザー向け: 内訳の閲覧専用表示
  // （運営ツール自体は管理者専用のまま。帯の選択操作は出さない）
  const [showBandBreakdown, setShowBandBreakdown] = useState(false);

  const bo3 = useBo3Series(balanceResult, setBalanceResult, setMessage);
  const swap = useResultSwap({ balanceResult, setBalanceResult, setProposals, originalProposals, selectedProposalIdx, players });
  const actions = useResultActions({
    balanceResult,
    proposals,
    players,
    handicapNames,
    setMessage,
    bo3State: bo3.bo3State,
    // 表示中の編成が送信済みか（同一オブジェクト判定。入れ替え等で別オブジェクトになれば未送信に戻る）
    isDiscordSent: Boolean(balanceResult) && balanceResult === confirmedResult,
    onConfirm: (res) => setConfirmedResult(res),
  });

  // 管理者権限の検証はログイン済みかつ管理者候補のときだけ実行し、未ログイン時の401コンソールノイズを防ぐ
  useEffect(() => {
    if (!currentUser?.isAdmin) {
      setIsAdmin(false);
      return;
    }
    fetch("/api/auth/verify", { method: "POST", credentials: "include" })
      .then((res) => setIsAdmin(res.ok))
      .catch(() => setIsAdmin(false));
  }, [currentUser?.isAdmin]);

  useEffect(() => {
    // 正式に確定された進行中チーム分けのみをロード
    fetch("/api/balancer/pending")
      .then((res) => res.json())
      .then((data) => {
        if (data && data.balanceResult) {
          setConfirmedResult((prev) => prev || data.balanceResult);
        }
      })
      .catch(() => {});
  }, []);

  // ★ ESCキーでモーダルを閉じる
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setShowResultModal(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const executeRebuildMmr = async () => {
    setRebuildingMmr(true);
    try {
      const res = await fetch("/api/mmr/rebuild", { method: "POST", credentials: "include" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "再計算に失敗しました");
      setMessage({ type: "success", text: "✅ " + data.message });
      await checkIntegrity();
      fetchPlayers();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setMessage({ type: "error", text: "❌ MMR再計算エラー: " + errMsg });
    } finally {
      setRebuildingMmr(false);
    }
  };

  const handleRebuildMmr = () => {
    setConfirmModal({
      title: "全プレイヤーのMMRを再計算しますか？",
      message: "過去のすべての試合履歴をもとに全プレイヤーのMMRを再計算します。",
      confirmLabel: "再計算を実行する",
      onConfirm: () => { void executeRebuildMmr(); },
    });
  };

  const executeBalanceRequest = async (allActive: BalancerPlayer[], activePlayers: BalancerPlayer[]) => {
    try {
      localStorage.setItem('balancer_active_ids', JSON.stringify(allActive.map((p) => p.id)));
    } catch {}

    setBalancing(true);
    setMessage({ type: "", text: "" });
    setShowResultModal(false);

    try {
      const participants = buildParticipantPayloads({
        activePlayers,
        handicapIds,
        defaultHandicapPenalty: HANDICAP_MMR_PENALTY,
        selectedBand: effectiveTable?.band,
      });

      const res = await fetch('/api/balancer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          participants,
          searchDepth,
          selectionMode,
          handicapPenalty: HANDICAP_MMR_PENALTY,
          selectedBand: effectiveTable?.band || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'チーム分けに失敗しました');

      const hasProposals = Array.isArray(data.proposals) && data.proposals.length > 0;
      const nextProposals: BalanceResult[] = hasProposals ? data.proposals : [data];
      const activeResult: BalanceResult = nextProposals[0];
      setProposals(nextProposals);
      setOriginalProposals(nextProposals);
      setBalanceResult(activeResult);
      setSelectedProposalIdx(0);
      setAnalysis(hasProposals ? (data.analysis || null) : null);
      setShowResultModal(true);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setMessage({ type: "error", text: "❌ バランス計算エラー: " + errMsg });
    } finally {
      setBalancing(false);
    }
  };

  const handleBalance = async (options?: { skipOverwriteConfirm?: boolean; skipShortageConfirm?: boolean }) => {
    const allActive = (players as BalancerPlayer[]).filter((p) => p.is_active);
    const activePlayers = effectiveTable
      ? allActive.filter((p) => effectiveTable.ids.includes(p.id) || p.is_spectator_fixed)
      : allActive;

    const runWithOverwriteCheck = () => {
      if (activePlayers.length < 10) {
        setMessage({
          type: "error",
          text: `チーム分けには最低10人の参加チェックが必要です。(現在 ${activePlayers.length}人)`,
        });
        return;
      }

      if (!options?.skipOverwriteConfirm && balanceResult) {
        setConfirmModal({
          title: hasUnsentResult ? "未送信のチーム分け案を上書きしますか？" : "新しいチーム分けを実行しますか？",
          message: hasUnsentResult
            ? "Discord未送信のチーム分け案があります。\nこのまま実行すると未送信の案が上書きされます。"
            : "前回のチーム分けの試合結果は記録しましたか？\n（[キャンセル] を押すと結果画面に戻ります）",
          confirmLabel: "上書きして実行する",
          onCancel: () => setShowResultModal(true),
          onConfirm: () => { void executeBalanceRequest(allActive, activePlayers); },
        });
        return;
      }

      void executeBalanceRequest(allActive, activePlayers);
    };

    if (!options?.skipShortageConfirm && !selectedTable && !manualFlatOverride && tableSplit?.recommendedMode === 'SHORTAGE') {
      setConfirmModal({
        title: "帯分けを無視して全員フラットで組みますか？",
        message:
          `厳格保護（上の帯NG）により、上位ベース（${tableSplit.upper.members.length}名）・中初級ベース（${tableSplit.lower.members.length}名）とも10名未満です。\n` +
          `このまま全員フラット（${allActive.filter((p) => !p.is_spectator_fixed).length}名）でチーム分けしますか？\n` +
          (isAdmin ? '（[キャンセル] を押すと帯分け内訳を確認できます）' : '（[キャンセル] を押すと閲覧専用で内訳を確認できます）'),
        confirmLabel: "全員フラットで組む",
        onCancel: () => {
          if (isAdmin) setShowOpsTools(true);
          else setShowBandBreakdown(true);
        },
        onConfirm: runWithOverwriteCheck,
      });
      return;
    }

    runWithOverwriteCheck();
  };

  // 🎪 日曜お祭り用: 完全ランダム・闇鍋シャッフル（MMR無視 / 公式勝敗除外）
  const executeFestivalRandomBalance = () => {
    const allActive = players.filter((p: any) => p.is_active && !p.is_spectator_fixed);
    const activePlayers = selectedTable ? allActive.filter(p => selectedTable.ids.includes(p.id)) : allActive;
    if (activePlayers.length < 10) {
      setMessage({ type: "error", text: `お祭りシャッフルには最低10人の参加チェックが必要です。(現在 ${activePlayers.length}人)` });
      return;
    }
    try { localStorage.setItem('balancer_active_ids', JSON.stringify(activePlayers.map(p => p.id))); } catch {}
    const festivalResult = buildFestivalResult(activePlayers, players);
    setProposals([festivalResult]);
    setOriginalProposals([festivalResult]);
    setSelectedProposalIdx(0);
    setBalanceResult(festivalResult);
    setShowResultModal(true);
    setMessage({ type: "success", text: "🎉 【日曜お祭り】完全ランダムシャッフルを実行しました！（MMR無視）" });
  };

  const handleFestivalRandomBalance = () => {
    const allActive = players.filter((p: any) => p.is_active && !p.is_spectator_fixed);
    const activePlayers = selectedTable ? allActive.filter(p => selectedTable.ids.includes(p.id)) : allActive;
    if (activePlayers.length < 10) {
      setMessage({ type: "error", text: `お祭りシャッフルには最低10人の参加チェックが必要です。(現在 ${activePlayers.length}人)` });
      return;
    }
    if (balanceResult || confirmedResult) {
      setConfirmModal({
        title: "既存のチーム分け結果を上書きしますか？",
        message: hasUnsentResult
          ? "Discord未送信のチーム分け案があります。\nお祭りランダム（MMR無視）を実行すると、未送信の案は上書きされます。"
          : "既存のチーム分け結果があります。\nお祭りランダム（MMR無視）を実行すると、新しいランダム案が表示されます。前回の試合結果は記録済みですか？",
        confirmLabel: "上書きして実行する",
        onCancel: () => {
          if (balanceResult || confirmedResult) setShowResultModal(true);
        },
        onConfirm: executeFestivalRandomBalance,
      });
      return;
    }
    executeFestivalRandomBalance();
  };

  const handleRerollFromModal = () => {
    if (balanceResult?.isFestivalMode) {
      executeFestivalRandomBalance();
      return;
    }
    void handleBalance({ skipOverwriteConfirm: true, skipShortageConfirm: true });
  };

  const requestSort = (key: string) => {
    const direction = sortConfig.key === key && sortConfig.direction === "desc" ? "asc" : "desc";
    setSortConfig({ key, direction });
  };
  const SortableHeader = makeSortableHeader(sortConfig, requestSort);

  // ★ グループ優先ソート（固定 > 通常参加 > 見学固定 > 不参加）→ フィルター（名前検索、希望ロール、アクティブ状態）
  const filteredPlayers = filterPlayers(sortPlayers(players, sortConfig), { searchQuery, roleFilter, statusFilter, recentOnly });

  if (loading && players.length === 0) {
    return (
      <div className="flex h-screen items-center justify-center bg-background text-foreground">
        <Spinner label="メンバーデータを読み込み中..." />
      </div>
    );
  }

  // ★ 各種カウント
  const activeCount    = players.filter(p => p.is_active && !p.is_spectator_fixed).length;
  const spectatorCount = players.filter(p => p.is_spectator_fixed).length;
  const inactiveCount  = players.filter(p => !p.is_active).length;
  const canBalance     = activeCount >= 10;

  // ★ 結果表示モーダルを開くハンドラー（confirmedResult がある場合はそれをセットして確実に開く）
  const handleOpenResultModal = () => {
    if (!balanceResult && confirmedResult) {
      setBalanceResult(confirmedResult);
    }
    setShowResultModal(true);
  };

  return (
    <div className="min-h-screen bg-background text-foreground-soft p-3 pb-28 md:p-6 md:pb-28 lg:p-8 lg:pb-28 max-w-[1680px] w-full mx-auto space-y-4">
      <CustomSubNav />

      {/* 共通確認ダイアログ（標準 confirm() 廃止・統一） */}
      <ConfirmDialog
        open={confirmModal !== null}
        title={confirmModal?.title ?? ""}
        message={confirmModal?.message ?? ""}
        confirmLabel={confirmModal?.confirmLabel}
        onCancel={() => {
          const onCancel = confirmModal?.onCancel;
          setConfirmModal(null);
          onCancel?.();
        }}
        onConfirm={() => {
          const onConfirm = confirmModal?.onConfirm;
          setConfirmModal(null);
          onConfirm?.();
        }}
      />

      {/* 🏆 直前の試合結果 ＆ MMR変動サマリーハイライト */}
      {lastMatchResult && (
        <div className="max-w-[1900px] mx-auto">
          <div className="bg-gradient-to-r from-surface to-surface-subtle border border-primary-500/30 rounded-2xl p-4 sm:p-5 shadow-lg relative animate-in fade-in slide-in-from-top-2">
            <button
              onClick={handleDismissLastMatch}
              className="absolute top-3 right-3 text-muted hover:text-foreground px-2 min-h-[44px] rounded-lg transition inline-flex items-center gap-1 text-xs font-bold cursor-pointer"
              title="直前の試合結果の表示を閉じる"
            >
              <X className="w-4 h-4" />閉じる
            </button>
            <div className="flex items-center gap-2 mb-3">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-primary-500 text-white shadow-xs">
                🎉 直前の試合記録完了
              </span>
              <span className="text-xs text-muted font-bold">
                勝利: <strong className={lastMatchResult.winningTeam === 'BLUE' ? 'text-cyan-500' : 'text-rose-500'}>{lastMatchResult.winningTeam === 'BLUE' ? 'BLUEチーム' : 'REDチーム'}</strong>
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
              {lastMatchResult.updates.map((u: any, i: number) => (
                <div key={i} className="bg-surface/90 border border-border rounded-xl p-2.5 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="font-black text-foreground truncate">{u.name}</span>
                    <span className="text-[10px] text-muted font-mono">{u.role}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-muted-strong font-mono">{u.newMmr} pt</span>
                    <span className={`font-black font-mono text-xs ${u.mmrDelta > 0 ? 'text-emerald-500' : u.mmrDelta < 0 ? 'text-rose-500' : 'text-muted'}`}>
                      {u.mmrDelta > 0 ? `+${u.mmrDelta}` : u.mmrDelta} pt
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ★ チーム分け結果モーダル */}
      {(balanceResult || confirmedResult) && showResultModal && (
        <BalanceResultModal
          players={players} savingPending={actions.savingPending} copiedResult={actions.copiedResult} setMessage={setMessage}
          balanceResult={balanceResult || confirmedResult} setBalanceResult={setBalanceResult} proposals={proposals}
          selectedProposalIdx={selectedProposalIdx} setSelectedProposalIdx={setSelectedProposalIdx} analysis={analysis}
          swapSource={swap.swapSource} sendingDiscord={actions.sendingDiscord} message={message}
          discordSent={Boolean(confirmedResult) && (balanceResult || confirmedResult) === confirmedResult}
          setShowResultModal={setShowResultModal}
          selectedTable={selectedTable} effectiveTable={effectiveTable} dragOverSlot={swap.dragOverSlot}
          bo3State={bo3.bo3State} handleStartBo3={bo3.handleStartBo3} handleRecordBo3Win={bo3.handleRecordBo3Win}
          handleNextBo3Game={bo3.handleNextBo3Game} handleResetBo3={bo3.handleResetBo3}
          handleRecordNavigate={actions.handleRecordNavigate}
          handleSendDiscord={actions.handleSendDiscord} handleCopyResultText={actions.handleCopyResultText}
          handleDragStart={swap.handleDragStart} handleDragOver={swap.handleDragOver} handleDragLeave={swap.handleDragLeave}
          handleDropPlayer={swap.handleDropPlayer} handleSelectSwapPlayer={swap.handleSelectSwapPlayer}
          renderSwapSelect={swap.renderSwapSelect} handicapNames={handicapNames}
          handleSwapWholeTeams={swap.handleSwapWholeTeams}
          canResetSwaps={swap.canResetSwaps}
          handleResetSwaps={swap.handleResetSwaps}
          handleReroll={handleRerollFromModal}
          balancing={balancing}
        />
      )}

      <div className="max-w-[1900px] mx-auto space-y-4">
        {/* ファーストビュー最優先: タイトル・参加人数・希望レーン内訳・一括操作を最上部へ配置 */}
        <BalancerHeader
          players={players} setPlayers={setPlayers} applyBulkRosterUpdate={applyBulkRosterUpdate} saving={saving} announcingStats={actions.announcingStats} isAdmin={isAdmin}
          predStats={predStats} satStats={satStats} integrityData={integrityData} balancing={balancing} balanceResult={balanceResult || confirmedResult} hasUnsentResult={hasUnsentResult}
          showResultModal={showResultModal} setShowResultModal={setShowResultModal} onOpenResultModal={handleOpenResultModal} searchDepth={searchDepth} setSearchDepth={setSearchDepth} selectionMode={selectionMode} setSelectionMode={setSelectionMode}
          selectedTable={selectedTable} setSelectedTable={setSelectedTable} bo3State={bo3.bo3State} handleResetBo3={bo3.handleResetBo3}
          handleAnnounceStats={actions.handleAnnounceStats} handleBalance={() => handleBalance()}
          handleFestivalRandomBalance={handleFestivalRandomBalance} activeCount={activeCount} spectatorCount={spectatorCount}
          inactiveCount={inactiveCount} canBalance={canBalance}
        />

        {/* 🏟️ 観戦スタジアムビュー (正式に確定した最新マッチがある場合のみ表示) */}
        {confirmedResult && (
          <BalancerStadiumView
            result={confirmedResult}
            players={players}
            currentUserName={currentUser?.playerName || currentUser?.displayName}
            isAdmin={isAdmin}
            onOpenAdminModal={() => {
              setBalanceResult(confirmedResult);
              setShowResultModal(true);
            }}
          />
        )}

        {/* 📊 当日の定期カスタム勝率（初期折りたたみ・ヘッダー行に自分の戦績を表示） */}
        <TodayCustomStatsBar
          currentUserName={currentUser?.playerName || currentUser?.displayName}
          enabled={Boolean(currentUser)}
        />

        {/* 🏟️ 2帯混在時の帯編成ステータスバー（運営ツールを閉じていても常に視認・切替可能） */}
        {tableSplit && tableSplit.upper.nativeCount > 0 && tableSplit.lower.nativeCount > 0 && (
          <div className="rounded-xl border border-primary-edge-soft bg-surface/90 px-4 py-2.5 flex items-center justify-between gap-2 flex-wrap text-xs">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <span className="font-black text-foreground">
                {selectedTable
                  ? `🎯 選択中の帯: ${selectedTable.label}（${selectedTable.ids.length}名）`
                  : manualFlatOverride
                    ? '🔀 手動設定: 全員フラット（帯分け・オフレーン制限なし）'
                    : tableSplit.recommendedBand === 'LOWER'
                      ? `🌱 自動適用中: ${tableSplit.reasonText}`
                      : tableSplit.recommendedBand === 'UPPER'
                        ? `👑 自動適用中: ${tableSplit.reasonText}`
                        : tableSplit.recommendedMode === 'TWO_TABLES'
                          ? `🏟️ ${tableSplit.reasonText}`
                          : `⚠️ ${tableSplit.reasonText}`}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {selectedTable ? (
                <button
                  type="button"
                  onClick={() => { setSelectedTable(null); setManualFlatOverride(false); }}
                  className="px-2.5 py-1 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border text-[11px] font-bold cursor-pointer transition"
                >
                  自動帯判定に戻す
                </button>
              ) : (effectiveTable || manualFlatOverride) && (
                <button
                  type="button"
                  onClick={() => setManualFlatOverride((v) => !v)}
                  className="px-2.5 py-1 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border text-[11px] font-bold cursor-pointer transition"
                >
                  {manualFlatOverride ? '🤖 自動帯判定に戻す' : '🔀 全員フラットで組む'}
                </button>
              )}
              {isAdmin && !showOpsTools && (
                <button
                  type="button"
                  onClick={() => setShowOpsTools(true)}
                  className="px-2.5 py-1 rounded-lg bg-primary-100 hover:bg-primary-200 text-primary-800 border border-primary-edge-soft text-[11px] font-black cursor-pointer transition"
                >
                  ⚙️ 帯を選び直す
                </button>
              )}
            </div>
          </div>
        )}

        {/* 🏟️ 帯分け内訳（一般ユーザー向け・閲覧専用。不足ダイアログのキャンセルで開く） */}
        {!isAdmin && showBandBreakdown && tableSplit && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-black text-foreground">帯分けの内訳（閲覧専用）</span>
              <button
                type="button"
                onClick={() => setShowBandBreakdown(false)}
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover border border-border text-[11px] font-bold cursor-pointer transition inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />内訳を閉じる
              </button>
            </div>
            <TableSplitPanel
              selectedTable={selectedTable}
              setSelectedTable={setSelectedTable}
              tableSplit={tableSplit}
              readOnly
            />
          </div>
        )}

        {/* ⚠️ MMR整合性ズレ警告バナー（ズレ検知時のみ自動出現） */}
        {integrityData?.hasDiscrepancy && (
          <div className="p-3 bg-danger-100 border border-danger-edge-strong rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-danger-900 font-bold shadow-sm">
            <div className="flex items-center gap-2">
              <span className="text-base">⚠️</span>
              <span>MMRの整合性にズレが検知されました（{integrityData.discrepancyCount}名）。</span>
            </div>
            <button
              onClick={handleRebuildMmr}
              disabled={rebuildingMmr}
              className="px-3 py-1.5 bg-danger-600 hover:bg-danger-500 text-white rounded-lg font-black transition disabled:opacity-50 cursor-pointer"
            >
              {rebuildingMmr ? '再計算中...' : '🔄 MMRを自動修復（再計算）'}
            </button>
          </div>
        )}

        {/* 🛡️ 運営ツール（SPEC 12: VCステータス・帯分け・格差診断を折りたたみ集約 / 初期状態・閉） */}
        {isAdmin && (
          <div className="rounded-xl border border-border bg-surface/80 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowOpsTools((v) => !v)}
              className="w-full flex items-center justify-between gap-2 px-4 py-2.5 bg-surface-subtle hover:bg-surface-hover transition cursor-pointer text-left"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <Shield className="w-4 h-4 text-primary-600 shrink-0" />
                <span className="text-xs font-black text-foreground">🛡️ 運営ツール</span>
                <span className="text-[10px] text-muted-strong">
                  （VCステータス操作・帯分けロビー編成・格差診断）
                </span>
                {selectedTable && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary-100 text-primary-800 border border-primary-edge">
                    対象: {selectedTable.label}
                  </span>
                )}
                {gapDiagnosis && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-danger-100 text-danger-700 border border-danger-edge">
                    ⚠️ 格差注意 {gapDiagnosis.orphans.length}名
                  </span>
                )}
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-primary-700 shrink-0">
                {showOpsTools ? (
                  <>
                    閉じる <ChevronUp className="w-4 h-4" />
                  </>
                ) : (
                  <>
                    開く <ChevronDown className="w-4 h-4" />
                  </>
                )}
              </span>
            </button>

            {showOpsTools && (
              <div className="p-3 space-y-3 border-t border-border">
                <BalancerVcManager onMessage={setMessage} />

                {gapDiagnosis && (
                  <GapDiagnosisPanel
                    handicapIds={handicapIds}
                    handleInputChange={handleInputChange}
                    toggleHandicap={toggleHandicap}
                    gapDiagnosis={gapDiagnosis}
                    HANDICAP_MMR_PENALTY={HANDICAP_MMR_PENALTY}
                  />
                )}

                {tableSplit && (
                  <TableSplitPanel
                    selectedTable={selectedTable}
                    setSelectedTable={(val) => {
                      setSelectedTable(val);
                      setManualFlatOverride(false);
                    }}
                    tableSplit={tableSplit}
                  />
                )}
              </div>
            )}
          </div>
        )}

        {/* メッセージ */}
        {message.text && (
          <div className={`p-3 rounded-lg font-bold border text-sm flex items-start justify-between gap-3 ${message.type === 'error' ? 'bg-danger-100 border-danger-edge text-danger-700' : 'bg-success-100 border-success-edge-strong text-success-700'}`}>
            <span>{message.text}</span>
            <button onClick={() => setMessage({ type:'', text:'' })} className="flex-shrink-0 opacity-60 hover:opacity-100 transition px-2 min-h-[44px] inline-flex items-center gap-1 text-xs font-bold cursor-pointer" title="メッセージを閉じる"><X className="h-4 w-4" />閉じる</button>
          </div>
        )}

        {/* 参加者リスト */}
        <PlayerListTable
          isAdmin={isAdmin} searchQuery={searchQuery} setSearchQuery={setSearchQuery} roleFilter={roleFilter} setRoleFilter={setRoleFilter}
          statusFilter={statusFilter} setStatusFilter={setStatusFilter} recentOnly={recentOnly} setRecentOnly={setRecentOnly}
          sortConfig={sortConfig} setSortConfig={setSortConfig} setSelectedPlayer={setSelectedPlayer} flashingPlayerIds={flashingPlayerIds}
          getPlayerExperienceBadge={getPlayerExperienceBadge} handleInputChange={handleInputChange} SortableHeader={SortableHeader}
          filteredPlayers={filteredPlayers} allPlayers={players}
        />

        {/* ガイド・参加者層・用語解説（ファーストビューを圧迫しないようリスト下へ折りたたみ集約） */}
        <div className="space-y-2.5 pt-2">
          <UsageGuide />
          <ExperienceSummary players={players} />
          <MatchingGlossary />
        </div>

        {/* ★ スティッキー下部クイックアクションバー */}
        <QuickActionBar balancing={balancing} balanceResult={balanceResult || confirmedResult} hasUnsentResult={hasUnsentResult} setShowResultModal={setShowResultModal} onOpenResultModal={handleOpenResultModal} handleBalance={() => handleBalance()} handleFestivalRandomBalance={handleFestivalRandomBalance} activeCount={activeCount} spectatorCount={spectatorCount} canBalance={canBalance} />

        {selectedPlayer && (
          <ProfileModal player={selectedPlayer} onClose={() => setSelectedPlayer(null)} />
        )}
      </div>
    </div>
  );
}
