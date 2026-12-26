'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useVisiblePolling } from '@/lib/useVisiblePolling';
import { Gamepad2, Video, RefreshCw } from 'lucide-react';

interface SystemStatus {
  hud: { active: boolean; lastSeenSec: number | null; status: string };
  worker: { active: boolean; lastSeenSec: number | null; status: string };
}

function formatSec(sec: number | null): string {
  if (sec === null) return '記録なし';
  if (sec < 60) return `${sec}秒前`;
  if (sec < 3600) return `${Math.floor(sec / 60)}分前`;
  return `${Math.floor(sec / 3600)}時間前`;
}

// SPEC 69 §5.2: ヘッダーバッジもページ内と同じ実測表記にする。
// 判定はAPI側の閾値（動画解析2分以内・HUD1分以内）のままで、表示だけを「応答あり／なし・最終応答○前」に統一する。
// 取得できていないときは止まっていると断定せず「状態は確認できません」、記録自体が無ければ「応答の記録なし」と書く。
function measuredLabel(name: string, entry: { active: boolean; lastSeenSec: number | null } | null | undefined): string {
  if (!entry) return `${name}: 状態は確認できません`;
  if (entry.lastSeenSec === null) return `${name}: 応答の記録なし`;
  return `${name}: ${entry.active ? '応答あり' : '応答なし'}・最終応答${formatSec(entry.lastSeenSec)}`;
}

// SPEC 70-20: showLabels はスマホの「その他」ドロワー用。アイコンだけにせず状態文を常時表示する
export default function SystemStatusBadge({ showLabels = false }: { showLabels?: boolean }) {
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [openModal, setOpenModal] = useState<'hud' | 'worker' | null>(null);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const fetchStatus = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/system/status');
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          setStatus(data);
        }
      }
    } catch {}
    finally {
      setLoading(false);
    }
  }, []);

  // 初回取得 ＆ 画面表示中30秒おきポーリング（完全無料・負荷ゼロ）
  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);
  useVisiblePolling(fetchStatus, 30_000);

  // 外側クリックで閉じる
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpenModal(null);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const hudActive = status?.hud?.active ?? false;
  const workerActive = status?.worker?.active ?? false;

  return (
    <div className={`flex items-center gap-1.5 shrink-0 ${showLabels ? 'w-full' : ''}`} ref={containerRef}>
      {/* 🎮 1. HUDオーバーレイ 独立バッジ */}
      <div className={`relative ${showLabels ? 'flex-1 min-w-0' : ''}`}>
        <button
          type="button"
          onClick={() => setOpenModal(openModal === 'hud' ? null : 'hud')}
          className={`flex items-center gap-1.5 px-1.5 xl:px-2 py-1.5 rounded-xl border text-[11px] font-bold transition cursor-pointer shadow-sm ${showLabels ? 'w-full' : ''} ${
            hudActive
              ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-300 hover:bg-emerald-900/50'
              : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-850'
          }`}
          title="試合中の画面表示（HUD）の応答状況（最終応答から1分以内を「応答あり」とします）"
          aria-label={measuredLabel('HUD', status?.hud)}
        >
          {/* ランプ */}
          <span className="relative flex h-2 w-2">
            {hudActive ? (
              <>
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </>
            ) : (
              <span className="relative inline-flex rounded-full h-2 w-2 bg-zinc-600"></span>
            )}
          </span>

          <Gamepad2 size={13} className={`shrink-0 ${hudActive ? 'text-emerald-400' : 'text-zinc-500'}`} />
          {/* 短縮ラベルは sm 以上、広い画面では状態まで出す（スマホ幅の横スクロール対策）。
              ドロワー内（showLabels）では状態文を常時表示する */}
          {showLabels ? (
            <span className="text-left leading-tight">{measuredLabel('HUD', status?.hud)}</span>
          ) : (
            <>
              <span className="hidden sm:inline xl:hidden">HUD</span>
              <span className="hidden xl:inline">{!status ? 'HUD' : measuredLabel('HUD', status.hud)}</span>
            </>
          )}
        </button>

        {/* HUD 詳細ポップオーバー（ドロワー内では左端基準にして画面外へ出さない） */}
        {openModal === 'hud' && (
          <div className={`absolute ${showLabels ? 'left-0' : 'right-0'} mt-2 w-56 max-w-[calc(100vw-32px)] rounded-2xl bg-zinc-900/95 border border-zinc-800 p-3 shadow-2xl backdrop-blur-xl z-50 animate-in fade-in zoom-in-95 duration-100 text-xs space-y-2.5`}>
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <span className="font-extrabold text-[11px] text-zinc-300 flex items-center gap-1.5">
                <Gamepad2 size={14} className="text-emerald-400" />
                <span>Overwolf HUD</span>
              </span>
              <button
                onClick={() => fetchStatus()}
                disabled={loading}
                className="text-zinc-400 hover:text-white transition p-1 cursor-pointer disabled:opacity-50"
                title="更新"
              >
                <RefreshCw size={11} className={loading ? 'animate-spin text-amber-400' : ''} />
              </button>
            </div>

            <div className="p-2 rounded-xl bg-zinc-950/70 border border-zinc-850 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-zinc-400">応答:</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  hudActive ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/60' : 'bg-zinc-800 text-zinc-400'
                }`}>
                  {!status ? '状態は確認できません' : status.hud.lastSeenSec === null ? '⚪ 応答の記録なし' : hudActive ? '🟢 応答あり' : '⚪ 応答なし'}
                </span>
              </div>
              <div className="text-[10px] text-zinc-500">
                最終応答: {formatSec(status?.hud?.lastSeenSec ?? null)}（1分以内を「応答あり」と判定）
              </div>
            </div>

            <p className="text-[10px] text-zinc-500 text-center leading-tight">
              {hudActive ? 'ゲーム画面上にキルライン等のHUDが表示されます' : 'OverwolfデスクトップアプリからHUDを起動してください'}
            </p>
          </div>
        )}
      </div>

      {/* 🎥 2. 動画解析ワーカー 独立バッジ */}
      <div className={`relative ${showLabels ? 'flex-1 min-w-0' : ''}`}>
        <button
          type="button"
          onClick={() => setOpenModal(openModal === 'worker' ? null : 'worker')}
          className={`flex items-center gap-1.5 px-1.5 xl:px-2 py-1.5 rounded-xl border text-[11px] font-bold transition cursor-pointer shadow-sm ${showLabels ? 'w-full' : ''} ${
            workerActive
              ? 'bg-purple-950/40 border-purple-500/50 text-purple-300 hover:bg-purple-900/50'
              : 'bg-zinc-900/80 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-850'
          }`}
          title="動画解析（PCの解析プログラム）の応答状況（最終応答から2分以内を「応答あり」とします）"
          aria-label={measuredLabel('動画解析', status?.worker)}
        >
          {/* ランプ */}
          <span className="relative flex h-2 w-2">
            {workerActive ? (
              <>
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-purple-500"></span>
              </>
            ) : (
              <span className="relative inline-flex rounded-full h-2 w-2 bg-zinc-600"></span>
            )}
          </span>

          <Video size={13} className={`shrink-0 ${workerActive ? 'text-purple-400' : 'text-zinc-500'}`} />
          {/* 短縮ラベルは sm 以上、広い画面では状態まで出す（スマホ幅の横スクロール対策）。
              ドロワー内（showLabels）では状態文を常時表示する */}
          {showLabels ? (
            <span className="text-left leading-tight">{measuredLabel('動画解析', status?.worker)}</span>
          ) : (
            <>
              <span className="hidden sm:inline xl:hidden">解析</span>
              <span className="hidden xl:inline">{!status ? '解析' : measuredLabel('動画解析', status.worker)}</span>
            </>
          )}
        </button>

        {/* 動画解析 詳細ポップオーバー */}
        {openModal === 'worker' && (
          <div className="absolute right-0 mt-2 w-56 max-w-[calc(100vw-32px)] rounded-2xl bg-zinc-900/95 border border-zinc-800 p-3 shadow-2xl backdrop-blur-xl z-50 animate-in fade-in zoom-in-95 duration-100 text-xs space-y-2.5">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <span className="font-extrabold text-[11px] text-zinc-300 flex items-center gap-1.5">
                <Video size={14} className="text-purple-400" />
                <span>動画の自動解析</span>
              </span>
              <button
                onClick={() => fetchStatus()}
                disabled={loading}
                className="text-zinc-400 hover:text-white transition p-1 cursor-pointer disabled:opacity-50"
                title="更新"
              >
                <RefreshCw size={11} className={loading ? 'animate-spin text-amber-400' : ''} />
              </button>
            </div>

            <div className="p-2 rounded-xl bg-zinc-950/70 border border-zinc-850 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-zinc-400">応答:</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  workerActive ? 'bg-purple-950 text-purple-300 border border-purple-800/60' : 'bg-zinc-800 text-zinc-400'
                }`}>
                  {!status ? '状態は確認できません' : status.worker.lastSeenSec === null ? '⚪ 応答の記録なし' : workerActive ? '🟢 応答あり' : '⚪ 応答なし'}
                </span>
              </div>
              <div className="text-[10px] text-zinc-500">
                最終応答: {formatSec(status?.worker?.lastSeenSec ?? null)}（2分以内を「応答あり」と判定）
              </div>
            </div>

            <p className="text-[10px] text-zinc-500 text-center leading-tight">
              PC上の自動解析ツールが新着動画を要約し、攻略メモの保管庫へ追加します
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
