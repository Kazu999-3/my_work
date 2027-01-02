"use client";

import React, { Fragment, useEffect, useRef, useState } from "react";
import { toast } from '../../../components/Toaster';
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "../../../lib/supabaseClient";
import { Users, RefreshCw, Swords, X, Activity, Globe, MessageSquare, Info, Crown, Trophy, History, Shield, AlertTriangle, ChevronDown, Trees, Zap, Target, Heart, Settings, Sparkles, Coins, Copy, Check, Shuffle } from "lucide-react";
import { getColorFromRankName, calculateBlueWinProbability, getKtmRank, getRankBadgeStyle, getHighestLaneMmr } from "../../../lib/mmr";
import { getPlayerTier } from "../../../lib/playerTier";
import { BalancerVcManager, updateVcStatus } from "../components/BalancerVcManager";
import { BalancerBo3Manager } from "../components/BalancerBo3Manager";
import { useCurrentUser } from "../../../hooks/useCurrentUser";
import { Spinner } from "../../../components/Feedback";
import ConfirmDialog from "../../../components/ConfirmDialog";
import { RoleIcon, getPlayerCasinoBadges, MAX_VISIBLE_BADGES, CasinoBadges, getGroup } from "./helpers";

// メンバー一括操作（全員参加ON・全員解除・Discord募集メンバーを反映）の実行前に
// 退避する「変更前の構成」の保存先。既存の復元用保存 balancer_active_ids
// （チーム分け実行時に保存される前回構成）とは別キーにし、そちらは上書きしない。
const BULK_BACKUP_STORAGE_KEY = 'balancer_active_ids_before_bulk';

type BulkBackup = {
  activeIds: (string | number)[];
  spectatorFixedIds: (string | number)[];
  fixedIds: (string | number)[];
};

function readBulkBackup(): BulkBackup | null {
  try {
    const raw = localStorage.getItem(BULK_BACKUP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      Array.isArray(parsed.activeIds) &&
      Array.isArray(parsed.spectatorFixedIds) &&
      Array.isArray(parsed.fixedIds)
    ) {
      return parsed as BulkBackup;
    }
    return null;
  } catch {
    return null;
  }
}

// ヘッダー（タイトル・操作ボタン群）
// 2026-10-07: app/balancer/page.tsx（3,029行）から分割。表示内容・動作は分割前と同じ。状態は page.tsx が持ち、ここは props で受け取って描画するだけ。
export default function BalancerHeader({ players, setPlayers, saving, isAdmin, predStats, satStats, integrityData, balancing, balanceResult, hasUnsentResult, showResultModal, setShowResultModal, selectedTable, setSelectedTable, bo3State, handleResetBo3, handleBalance, handleFestivalRandomBalance, activeCount, spectatorCount, inactiveCount, canBalance, selectionMode, setSelectionMode, onOpenResultModal }: {
  players: any[];
  setPlayers: React.Dispatch<React.SetStateAction<any[]>>;
  saving: boolean;
  announcingStats?: boolean;
  isAdmin: boolean;
  predStats?: { total: number; correct: number; accuracy: number; avgConfidence: number; avgCloseness: number } | null;
  satStats?: { tallied: number; totalUp: number; totalDown: number; satisfactionRate: number | null } | null;
  setShowAdminPanel?: React.Dispatch<React.SetStateAction<boolean>>;
  integrityData: any;
  balancing: boolean;
  balanceResult: any;
  // Discord未送信の案を表示対象にしているか（再表示ボタン文言の出し分け用）
  hasUnsentResult?: boolean;
  showResultModal: boolean;
  setShowResultModal: React.Dispatch<React.SetStateAction<boolean>>;
  searchDepth?: number;
  setSearchDepth?: React.Dispatch<React.SetStateAction<number>>;
  selectedTable: { label: string; ids: any[] } | null;
  setSelectedTable: React.Dispatch<React.SetStateAction<{ label: string; ids: any[] } | null>>;
  bo3State: any;
  handleResetBo3: () => any;
  handleAnnounceStats?: () => any;
  handleBalance: () => any;
  handleFestivalRandomBalance: () => any;
  activeCount: number;
  spectatorCount: number;
  inactiveCount: number;
  canBalance: boolean;
  selectionMode?: 'fair' | 'low' | 'high';
  setSelectionMode?: React.Dispatch<React.SetStateAction<'fair' | 'low' | 'high'>>;
  onOpenResultModal?: () => void;
}) {
  const [importingDiscord, setImportingDiscord] = useState(false);
  // 一括操作の実行前確認（画面内モーダル）。標準 confirm() は取得後に出すと
  // 表示が確認できず即時反映に見えるため使わない（第6弾本番確認×是正）。
  const [pendingBulk, setPendingBulk] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    action: () => void;
  } | null>(null);
  // 一括操作前の構成の退避があるか（復元メニューの文言出し分け用）。
  // localStorage はマウント後に読む（SSRとの表示差異を避けるため）。
  const [hasBulkBackup, setHasBulkBackup] = useState(false);
  useEffect(() => {
    setHasBulkBackup(readBulkBackup() !== null);
  }, []);
  // Discord募集の取得中に参加チェックが変わっても、反映直前の構成を退避できるよう最新を保持。
  // 描画中の ref 更新は react-hooks/refs 違反（CI portal-test 失敗）のため effect で更新する。
  const playersRef = useRef(players);
  useEffect(() => {
    playersRef.current = players;
  }, [players]);

  // 変更前の構成を退避する。退避できなければ一括操作自体を中止する（戻せないまま進めない）。
  // 既存の復元用保存 balancer_active_ids（前回構成）は上書きしない。
  const saveBulkBackup = (): boolean => {
    const current = playersRef.current;
    const backup: BulkBackup = {
      activeIds: current.filter(p => p.is_active).map(p => p.id),
      spectatorFixedIds: current.filter(p => p.is_spectator_fixed).map(p => p.id),
      fixedIds: current.filter(p => p.is_fixed).map(p => p.id),
    };
    try {
      localStorage.setItem(BULK_BACKUP_STORAGE_KEY, JSON.stringify(backup));
    } catch {
      toast.error('変更前の構成を退避できなかったため、一括操作を中止しました');
      return false;
    }
    setHasBulkBackup(true);
    return true;
  };

  const currentActiveCount = () => playersRef.current.filter(p => p.is_active).length;
  const bulkConfirmSuffix = '\n変更前の構成は退避され、「一括操作前の構成に戻す」で戻せます。';

  const handleImportDiscordRecruits = async () => {
    setImportingDiscord(true);
    try {
      const res = await fetch('/api/balancer/import-recruits');
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || 'Discord募集メンバーの取得に失敗しました');
        return;
      }

      const activeSet = new Set(data.activePlayerIds || []);
      const spectatorSet = new Set(data.spectatorPlayerIds || []);

      // 取得できた人数を示してから反映するか確認する（キャンセル時は構成も退避も変えない）
      setPendingBulk({
        title: 'Discord募集メンバーを反映しますか？',
        message:
          `「${data.title || '定期カスタム'}」の参加${activeSet.size}名・見学${spectatorSet.size}名で、現在の参加チェック（${currentActiveCount()}名）を置き換えます。` +
          bulkConfirmSuffix,
        confirmLabel: '反映する',
        action: () => {
          if (!saveBulkBackup()) return;
          const updated = playersRef.current.map(p => ({
            ...p,
            is_active: activeSet.has(p.id),
            is_spectator_fixed: spectatorSet.has(p.id),
          }));
          setPlayers(updated);
          toast.success(`📥 ${data.title || '定期カスタム'} から ${data.activeCount} 名を反映しました！`);
          if (data.unmappedDiscordIds && data.unmappedDiscordIds.length > 0) {
            toast.info(`⚠️ 名簿未登録のDiscordメンバーが ${data.unmappedDiscordIds.length} 名いました`);
          }
        },
      });
    } catch (err: any) {
      toast.error('通信エラーが発生しました: ' + (err?.message || ''));
    } finally {
      setImportingDiscord(false);
    }
  };

  // 全員参加ON／全員解除。実行前に確認し、変更前の構成を退避してから適用する。
  const handleBulkSetActive = (nextActive: boolean) => {
    setPendingBulk({
      title: nextActive ? '全員参加ONにしますか？' : '全員解除しますか？',
      message: nextActive
        ? `現在の参加チェック（${currentActiveCount()}名）が全員参加に変わります（見学固定はそのままです）。${bulkConfirmSuffix}`
        : `現在の参加チェック（${currentActiveCount()}名）がすべて解除されます（見学固定はそのままです）。${bulkConfirmSuffix}`,
      confirmLabel: nextActive ? '全員参加ONにする' : '全員解除する',
      action: () => {
        if (!saveBulkBackup()) return;
        const updated = playersRef.current.map(p => p.is_spectator_fixed ? p : { ...p, is_active: nextActive });
        setPlayers(updated);
        toast[nextActive ? 'success' : 'info'](nextActive ? '全員参加ONにしました' : '全員解除しました');
      },
    });
  };

  // 復元: 一括操作前の退避があればそれへ戻し（退避は消費する）、
  // 無ければ従来どおり balancer_active_ids の前回構成を復元する。
  const handleRestoreComposition = () => {
    const backup = readBulkBackup();
    if (backup) {
      const activeSet = new Set(backup.activeIds);
      const spectatorSet = new Set(backup.spectatorFixedIds);
      const fixedSet = new Set(backup.fixedIds);
      setPlayers(prev => prev.map(p => ({
        ...p,
        is_active: activeSet.has(p.id),
        is_spectator_fixed: spectatorSet.has(p.id),
        is_fixed: fixedSet.has(p.id),
      })));
      try { localStorage.removeItem(BULK_BACKUP_STORAGE_KEY); } catch {}
      setHasBulkBackup(false);
      toast.success('一括操作前の構成に戻しました');
      return;
    }
    try {
      const savedIds = JSON.parse(localStorage.getItem('balancer_active_ids') || '[]');
      if (Array.isArray(savedIds) && savedIds.length > 0) {
        setPlayers(prev => prev.map(p => ({ ...p, is_active: savedIds.includes(p.id) })));
        toast.success('前回構成を復元しました');
      } else {
        toast.info('保存された前回のメンバー構成が見つかりません。');
      }
    } catch {
      toast.error('復元に失敗しました。');
    }
  };

  return (
        <div className="flex flex-col gap-3 border-b border-border pb-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl md:text-3xl font-bold text-foreground flex items-center gap-2">
                <Users className="h-6 w-6 md:h-8 md:w-8 text-primary-700" /> チーム分けバランサー
              </h1>
              <p className="text-xs text-muted-strong font-medium">
                参加メンバーの実力（MMR）と希望レーンから、公平な5v5チームを自動編成するページです。参加チェックや希望レーンの変更は誰でも行えます。（最高レーンMMR 1450基準で上位帯・中初級帯に分けて編成し、不足時は繰り上げ調整されます）
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {saving && <span className="flex items-center gap-1 text-primary-700 text-xs"><RefreshCw className="h-3 w-3 animate-spin" /> 保存中...</span>}
              {/* 🎯 品質ヘルスバッジ（接戦度 ＆ 満足度） */}
              {(predStats || satStats) && (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 bg-surface-subtle border border-border px-3 py-1.5 rounded-xl text-xs font-bold shadow-2xs">
                  {predStats && predStats.total > 0 && (
                    <span className="flex items-center gap-1 text-primary-700 whitespace-nowrap" title={`直近${predStats.total}戦の平均接戦度（100点満点。100に近いほど拮抗したチーム分け）`}>
                      <span>🎯 接戦度:</span>
                      <span className="font-mono font-black text-foreground">{predStats.avgCloseness}/100点</span>
                      <span className="text-[10px] font-bold text-muted-strong">（直近{predStats.total}戦）</span>
                    </span>
                  )}
                  {predStats && satStats && predStats.total > 0 && satStats.tallied > 0 && (
                    <span className="text-border">|</span>
                  )}
                  {satStats && satStats.tallied > 0 && satStats.satisfactionRate !== null && (
                    <span className="flex items-center gap-1 text-success-700 whitespace-nowrap" title={`直近${satStats.tallied}戦の試合後満足度（${satStats.totalUp}👍 / ${satStats.totalDown}👎）`}>
                      <span>👍 満足度:</span>
                      <span className="font-mono font-black text-foreground">{satStats.satisfactionRate}%</span>
                      <span className="text-[10px] font-bold text-muted-strong">（直近{satStats.tallied}戦・{satStats.totalUp}👍/{satStats.totalDown}👎）</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ★ リアルタイム参加者バッジ */}
          <div className="flex flex-wrap items-center gap-2">
            <div className={`flex items-center gap-2 px-4 py-2 rounded-xl border font-bold text-sm transition-all ${
              canBalance ? 'bg-success-100 border-success-edge/60 text-success-700 shadow-[0_0_12px_rgba(16,185,129,0.15)]' : 'bg-primary-100 border-primary-edge/60 text-primary-700'
            }`}>
              <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${canBalance ? 'bg-success-400' : 'bg-primary-400 animate-pulse'}`}></span>
              {/* 参加状況は圧縮表記にせず「参加希望／出場／待機」に分解して表示する（UX改善第2弾） */}
              <span className="text-xs">参加希望 <span className={`text-2xl font-black leading-none ${canBalance ? 'text-success-700' : 'text-primary-700'}`}>{activeCount}</span>名</span>
              <span className="text-xs opacity-60">／</span>
              <span className="text-xs">出場 <span className="text-lg font-black leading-none">{Math.min(activeCount, 10)}</span>名</span>
              <span className="text-xs opacity-60">／</span>
              <span className="text-xs">待機 <span className="text-lg font-black leading-none">{Math.max(activeCount - 10, 0)}</span>名</span>
              {activeCount === 10 ? (
                <span className="text-xs text-success-700 font-black border-l border-success-edge pl-2">✅ 準備完了！</span>
              ) : activeCount > 10 ? (
                <span className="text-xs text-success-700 font-black border-l border-success-edge pl-2">✅ 実行可</span>
              ) : (
                <span className="text-xs text-primary-700 font-bold border-l border-primary-edge pl-2">あと {10 - activeCount} 人必要</span>
              )}
            </div>
            {spectatorCount > 0 && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-primary-edge-soft bg-primary-100 text-primary-700 font-bold text-sm">
                <span className="w-2 h-2 rounded-full bg-primary-400"></span>
                <span className="text-xs">見学</span>
                <span className="text-xl font-black text-primary-700">{spectatorCount}</span>
                <span className="text-xs opacity-60">人</span>
              </div>
            )}
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-border bg-black/[0.03] text-muted-strong font-bold text-sm">
              <span className="w-2 h-2 rounded-full bg-stone-600"></span>
              <span className="text-xs">不参加</span>
              <span className="text-xl font-black text-faint">{inactiveCount}</span>
              <span className="text-xs opacity-60">人</span>
            </div>

            {/* 待機の決め方（実装: /api/balancer の選抜。固定・初参加を最優先し、
                fair=待機優先度Pity順→同点ランダム / low・high=MMR順） */}
            {activeCount > 10 && (
              <p className="w-full text-[11px] text-muted-strong font-medium">
                待機の決め方: 通常のチーム分けでは固定メンバーと初参加の方を優先して出場枠に入れ、残りは
                {selectionMode === 'low'
                  ? 'MMRの低い順（「出る人: 低レート優先」選択中）'
                  : selectionMode === 'high'
                    ? 'MMRの高い順（「出る人: 高レート優先」選択中）'
                    : '待機優先度（前回待機した人ほど優先、同点の場合はランダム）順'}
                に選出します。待機になった人には次回優先されるpt（待機優先度）が付きます。
              </p>
            )}

            {/* 🏆 BO3 シリーズ進行状況バナー (アクティブ時) */}
            {bo3State && (
              <div className="w-full flex flex-wrap items-center justify-between gap-3 p-3 bg-gradient-to-r from-primary-500/15 via-primary-500/15 to-primary-500/15 border-2 border-primary-edge-strong/40 rounded-2xl shadow-sm">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="text-xl">🏆</span>
                  <span className="text-xs font-black text-primary-950">
                    BO3 シリーズ進行中 [第{bo3State.gameNumber}戦]
                  </span>
                  <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-secondary-100 text-secondary-900 border border-secondary-edge">
                    🔵 {bo3State.team1IsCurrentlyBlue ? (bo3State.team1Name || 'Blue') : (bo3State.team2Name || 'Red')}: {bo3State.team1IsCurrentlyBlue ? Number(bo3State.team1Wins || 0) : Number(bo3State.team2Wins || 0)}勝
                  </span>
                  <span className="text-xs font-black text-muted-strong">VS</span>
                  <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-danger-100 text-danger-900 border border-danger-edge">
                    🔴 {!bo3State.team1IsCurrentlyBlue ? (bo3State.team1Name || 'Blue') : (bo3State.team2Name || 'Red')}: {!bo3State.team1IsCurrentlyBlue ? Number(bo3State.team1Wins || 0) : Number(bo3State.team2Wins || 0)}勝
                  </span>
                  {bo3State.gameNumber === 3 && (
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-danger-600 text-white animate-pulse">
                      🔥 1-1 最終決戦！
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenResultModal || (() => setShowResultModal(true))}
                    className="px-3 py-1.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-black text-xs shadow-xs transition cursor-pointer flex items-center gap-1"
                  >
                    <span>スコアボードを開く 📊</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetBo3}
                    className="text-[11px] font-bold text-muted-strong hover:text-foreground-soft underline cursor-pointer"
                  >
                    終了
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 ml-auto flex-wrap">
              {/* 一括操作セレクター（ON/解除/復元を1つに集約） */}
              <div className="relative">
                <select
                  value=""
                  onChange={(e) => {
                    const action = e.target.value;
                    if (action === 'import_discord') {
                      handleImportDiscordRecruits();
                    } else if (action === 'all_on') {
                      handleBulkSetActive(true);
                    } else if (action === 'all_off') {
                      handleBulkSetActive(false);
                    } else if (action === 'restore') {
                      handleRestoreComposition();
                    }
                  }}
                  disabled={importingDiscord}
                  aria-label="一括操作メニュー"
                  className="bg-surface-subtle hover:bg-surface-hover border border-border text-foreground-soft text-xs font-bold rounded-xl px-3 py-2 outline-none cursor-pointer transition shadow-2xs disabled:opacity-50"
                >
                  <option value="" disabled>{importingDiscord ? '⏳ 募集読込中...' : '⚙️ メンバー一括操作 ▾'}</option>
                  <option value="import_discord">📥 Discord募集メンバーを反映</option>
                  <option value="all_on">✅ 全員参加ON</option>
                  <option value="all_off">❌ 全員解除</option>
                  <option value="restore">{hasBulkBackup ? '⏪ 一括操作前の構成に戻す' : '⏪ 前回構成を復元'}</option>
                </select>
              </div>

              {/* 卓分割の選択状態表示 */}
              {selectedTable && (
                <span className="text-xs font-black px-3 py-2 rounded-lg bg-primary-100 text-primary-700 border border-primary-edge-soft flex items-center gap-1.5">
                  {selectedTable.label}でチーム分け
                  <button onClick={() => setSelectedTable(null)} className="text-primary-700/70 hover:text-foreground min-h-[44px] px-2 font-bold cursor-pointer" title="卓の選択を解除">✕ 解除</button>
                </span>
              )}

              {/* 11人以上の時に出る人の選び方（2026-10-17） */}
              {activeCount > 10 && setSelectionMode && (
                <label className="flex items-center gap-1.5 text-xs font-bold text-foreground-soft">
                  出る人:
                  <select
                    value={selectionMode}
                    onChange={(e) => setSelectionMode(e.target.value as 'fair' | 'low' | 'high')}
                    className="px-2 py-2 rounded-xl text-xs font-bold bg-surface border border-border text-foreground"
                    title="参加者が11人以上の時、この試合に出る10人をどう選ぶか"
                  >
                    <option value="fair">公平（休んだ回数順）</option>
                    <option value="low">低レート優先</option>
                    <option value="high">高レート優先</option>
                  </select>
                </label>
              )}

            </div>
          </div>

          {/* 結果の再表示ボタン（Discord未送信の案でも閉じた後に開き直せる） */}
          {balanceResult && !showResultModal && (
            <button onClick={onOpenResultModal || (() => setShowResultModal(true))}
              className="flex items-center gap-2 bg-primary-100 hover:bg-primary-100 border border-primary-edge/50 text-primary-700 px-4 py-2 min-h-[44px] rounded-lg font-bold transition text-sm cursor-pointer">
              <Globe className="h-4 w-4 shrink-0" /> {hasUnsentResult ? '結果表示（未送信）' : '前回のチーム分け結果を再表示'}
            </button>
          )}

          {/* 一括操作の実行前確認モーダル */}
          <ConfirmDialog
            open={pendingBulk !== null}
            title={pendingBulk?.title ?? ''}
            message={pendingBulk?.message ?? ''}
            confirmLabel={pendingBulk?.confirmLabel}
            onCancel={() => setPendingBulk(null)}
            onConfirm={() => {
              const action = pendingBulk?.action;
              setPendingBulk(null);
              action?.();
            }}
          />
        </div>
  );
}
