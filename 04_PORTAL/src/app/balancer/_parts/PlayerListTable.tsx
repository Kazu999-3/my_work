"use client";

import React, { Fragment, useState } from "react";
import { toast } from '../../../components/Toaster';
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "../../../lib/supabaseClient";
import { Users, RefreshCw, Swords, X, Activity, Globe, MessageSquare, Info, Crown, Trophy, History, Shield, AlertTriangle, ChevronDown, ChevronUp, Trees, Zap, Target, Heart, Settings, Sparkles, Copy, Check, Shuffle } from "lucide-react";
import { getColorFromRankName, calculateBlueWinProbability, getKtmRank, getRankBadgeStyle, getHighestLaneMmr } from "../../../lib/mmr";
import { getPlayerTier } from "../../../lib/playerTier";
import { BalancerVcManager, updateVcStatus } from "../components/BalancerVcManager";
import { BalancerBo3Manager } from "../components/BalancerBo3Manager";
import { useCurrentUser } from "../../../hooks/useCurrentUser";
import { Spinner } from "../../../components/Feedback";
import { RoleIcon, LaneBadge, getGroup } from "./helpers";
import { RankMedalIcon } from "../../../components/RankMedalIcon";
import { OfficialLaneIcon } from "../../../components/OfficialLaneIcon";
import { getPlayerBandMmr, getPlayerTierBand, normalizeTierPromotionPref, getDownwardOffroleRule, TIER_BAND_THRESHOLD } from "../../../lib/balancer/tierBand";
import { duplicateNameIdentifiers } from "../../../lib/balancer/playerList";

// 参加者リスト（フィルター・表・行ごとの設定）
// 2026-10-07: app/balancer/page.tsx（3,029行）から分割。表示内容・動作は分割前と同じ。状態は page.tsx が持ち、ここは props で受け取って描画するだけ。
export default function PlayerListTable({ isAdmin, searchQuery, setSearchQuery, roleFilter, setRoleFilter, statusFilter, setStatusFilter, recentOnly, setRecentOnly, sortConfig, setSortConfig, setSelectedPlayer, flashingPlayerIds, getPlayerExperienceBadge, handleInputChange, SortableHeader, filteredPlayers, allPlayers }: {
  isAdmin: boolean;
  searchQuery: string;
  setSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  roleFilter: string | null;
  setRoleFilter: React.Dispatch<React.SetStateAction<string | null>>;
  statusFilter: string | null;
  setStatusFilter: React.Dispatch<React.SetStateAction<string | null>>;
  recentOnly?: boolean;
  setRecentOnly?: React.Dispatch<React.SetStateAction<boolean>>;
  sortConfig?: { key: string; direction: string };
  setSortConfig?: React.Dispatch<React.SetStateAction<{ key: string; direction: string }>>;
  setSelectedPlayer: React.Dispatch<React.SetStateAction<any>>;
  flashingPlayerIds: number[];
  getPlayerExperienceBadge: (p: any) => any;
  handleInputChange: (uid: string, field: string, value: any) => any;
  SortableHeader: React.FC<{ label: string; sortKey: string; className?: string }>;
  filteredPlayers: any[];
  allPlayers?: any[];
}) {
  // 同名プレイヤーの識別子（名簿全体で判定するので、絞り込みで片方だけ残っても併記が消えない）
  const duplicateIdentifiers = duplicateNameIdentifiers(allPlayers && allPlayers.length > 0 ? allPlayers : filteredPlayers);
  const isNameSort = sortConfig?.key === 'name';
  const [expandedPlayerIds, setExpandedPlayerIds] = useState<Set<string | number>>(new Set());
  const toggleRowExpand = (id: string | number) => {
    setExpandedPlayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // 詳細設定（第2希望・NG 1/2・希望の強さ・格上対面OK・レーン別MMR）。
  // デスクトップ表の展開行と1024px未満カード表示の展開で、同じ項目・同じ保存経路
  // （handleInputChange）を共有する。
  const renderDetailSettings = (p: any) => {
    const prefs = p.role_preferences || { primary: 'ALL', secondary: '-' };
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        {/* レーン設定グループ */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* 第2希望 */}
          <div className="flex items-center gap-1.5 bg-surface border border-border rounded px-2 py-1 shadow-2xs">
            <span className="text-[11px] text-muted-strong font-bold">第2希望:</span>
            <RoleIcon role={prefs.secondary || '-'} className="w-3 h-3 flex-shrink-0" />
            <select
              value={prefs.secondary || '-'}
              disabled={prefs.primary === 'ALL'}
              onChange={e => handleInputChange(p.id, 'secondary_role', e.target.value)}
              className="min-h-[44px] bg-transparent text-foreground-subtle outline-none cursor-pointer text-[11px] disabled:cursor-not-allowed font-medium"
            >
              {['-','ALL','TOP','JG','MID','ADC','SUP'].map(r => (
                <option key={r} value={r} className="bg-surface text-foreground-soft">{r}</option>
              ))}
            </select>
          </div>

          {/* NG 1 */}
          <div className="flex items-center gap-1.5 bg-surface border border-border rounded px-2 py-1 shadow-2xs">
            <span className="text-[11px] text-danger-700 font-bold">NG 1:</span>
            <RoleIcon role={p.ng_lane_1 || ''} className="w-2.5 h-2.5 flex-shrink-0" />
            <select
              value={p.ng_lane_1 || ''}
              onChange={e => handleInputChange(p.id, 'ng_lane_1', e.target.value)}
              className="min-h-[44px] bg-transparent text-danger-700 font-bold outline-none cursor-pointer text-[11px]"
            >
              <option value="" className="bg-surface text-faint">なし</option>
              {['TOP','JG','MID','ADC','SUP'].map(r => (
                <option key={r} value={r} className="bg-surface text-danger-700">{r}</option>
              ))}
            </select>
          </div>

          {/* NG 2 */}
          <div className="flex items-center gap-1.5 bg-surface border border-border rounded px-2 py-1 shadow-2xs">
            <span className="text-[11px] text-danger-700 font-bold">NG 2:</span>
            <RoleIcon role={p.ng_lane_2 || ''} className="w-2.5 h-2.5 flex-shrink-0" />
            <select
              value={p.ng_lane_2 || ''}
              onChange={e => handleInputChange(p.id, 'ng_lane_2', e.target.value)}
              className="min-h-[44px] bg-transparent text-danger-700 font-bold outline-none cursor-pointer text-[11px]"
            >
              <option value="" className="bg-surface text-faint">なし</option>
              {['TOP','JG','MID','ADC','SUP'].map(r => (
                <option key={r} value={r} className="bg-surface text-danger-700">{r}</option>
              ))}
            </select>
          </div>

          {/* 希望の強さ */}
          <div className="flex items-center gap-1.5 bg-surface border border-border rounded px-2 py-1 shadow-2xs">
            <span className="text-[11px] text-muted-strong font-bold">強さ{isAdmin ? '' : '🔒'}:</span>
            <select
              value={p.weight || 2}
              disabled={!isAdmin}
              onChange={e => handleInputChange(p.id, 'weight', parseInt(e.target.value))}
              title={isAdmin ? '希望レーンの強さ（絶対このレーン / できれば / どこでもOK）' : '希望レーンの強さの変更は管理者のみ可能です'}
              className="min-h-[44px] bg-transparent text-primary-700 font-bold outline-none cursor-pointer text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {([[1, '絶対'], [2, 'できれば'], [3, 'どこでも']] as const).map(([n, l]) => (
                <option key={n} value={n} className="bg-surface text-foreground-soft">{l}</option>
              ))}
            </select>
          </div>

          {/* 格上対面OK */}
          <label className="flex items-center gap-1.5 bg-surface border border-border rounded px-2.5 py-1 min-h-[44px] cursor-pointer hover:bg-surface-hover transition shadow-2xs" title="格上対面: チェックあり=⚔️挑戦したい（MMR差200以上の相手ともレーンで当たってよい）/ なし=🛡️守ってほしい">
            <input
              type="checkbox"
              checked={!!p.allow_higher}
              onChange={e => handleInputChange(p.id, 'allow_higher', e.target.checked)}
              className="w-3.5 h-3.5 rounded border-border bg-surface text-danger-700 focus:ring-danger-500/50 cursor-pointer"
            />
            <span className="text-[11px] font-bold text-foreground-soft">⚔️ 格上対面OK</span>
          </label>
        </div>

        {/* レーン別MMR要約（SPEC 05の主要情報要件） */}
        {p.rates && typeof p.rates === 'object' && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] bg-surface px-2.5 py-1 min-h-[44px] rounded border border-border font-mono text-muted-strong shadow-2xs max-w-full">
            <span className="font-bold text-foreground-soft text-[11px]">レーン別MMR:</span>
            {['TOP', 'JG', 'MID', 'ADC', 'SUP'].map(role => (
              <span key={role} className="flex items-center gap-0.5">
                <span className="font-semibold text-muted">{role}:</span>
                <span className="font-bold text-foreground">{p.rates[role] ?? '-'}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
        <div className="bg-surface border border-border rounded-xl overflow-hidden shadow-2xl pb-28 md:pb-32">
          <div className="p-3 md:p-4 border-b border-border flex items-center gap-2 bg-surface">
            <Users className="h-4 w-4 md:h-5 md:w-5 text-primary-700" />
            <h2 className="text-base md:text-xl font-bold text-foreground">参加者リスト</h2>
            <span className="text-xs text-muted-strong font-normal ml-1">
              ｜ <Crown className="inline w-3 h-3 text-primary-700" />固定 = 第1希望レーンで固定、<X className="inline w-3 h-3 text-primary-700" />見学 = 見学固定
            </span>
          </div>

          {/* クイック導線（UX改善第3弾）: よく使う絞り込み・並び替えをワンタップで */}
          <div className="px-3 md:px-4 py-2.5 bg-primary-100/60 border-b border-border flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-black text-foreground-soft whitespace-nowrap shrink-0">よく使う絞り込み:</span>
            <button
              type="button"
              aria-pressed={statusFilter === 'active'}
              onClick={() => setStatusFilter(statusFilter === 'active' ? null : 'active')}
              className={`px-3 min-h-[44px] rounded-lg border text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer ${statusFilter === 'active' ? 'bg-primary-600 border-primary-600 text-white' : 'bg-surface border-border text-foreground-soft hover:border-primary-edge-strong'}`}
              title="参加予定のメンバーだけを表示する（もう一度押すと全員に戻る）"
            >
              👥 参加中だけ
            </button>
            <button
              type="button"
              aria-pressed={!!recentOnly}
              onClick={() => setRecentOnly?.(!recentOnly)}
              className={`px-3 min-h-[44px] rounded-lg border text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer ${recentOnly ? 'bg-primary-600 border-primary-600 text-white' : 'bg-surface border-border text-foreground-soft hover:border-primary-edge-strong'}`}
              title="直近30日以内に参加したメンバーだけを表示する（参加状態フィルターと併用可。もう一度押すと解除）"
            >
              🕒 最近参加（直近30日）
            </button>
            <button
              type="button"
              aria-pressed={isNameSort}
              onClick={() => setSortConfig?.((prev) => prev.key === 'name'
                ? { key: 'name', direction: prev.direction === 'asc' ? 'desc' : 'asc' }
                : { key: 'name', direction: 'asc' })}
              className={`px-3 min-h-[44px] rounded-lg border text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer ${isNameSort ? 'bg-primary-600 border-primary-600 text-white' : 'bg-surface border-border text-foreground-soft hover:border-primary-edge-strong'}`}
              title="名前順に並び替える（もう一度押すと逆順）"
            >
              🔤 名前順{isNameSort ? (sortConfig?.direction === 'asc' ? ' ↑' : ' ↓') : ''}
            </button>
            {(statusFilter === 'active' || recentOnly) && (
              <span className="text-[11px] text-muted-strong font-medium">
                {filteredPlayers.length}名を表示中
              </span>
            )}
          </div>

          {/* ★ 追加: フィルターUI (junglepedia風のインタラクティブなフィルタリング機能) */}
          <div className="p-3 md:p-4 bg-black/[0.04] border-b border-black/5 flex flex-col lg:flex-row gap-3 items-center justify-between">
            {/* 検索入力 */}
            <div className="relative w-full lg:max-w-xs flex items-center">
              <input
                type="text"
                placeholder="プレイヤーを検索..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full bg-surface border border-border rounded-lg pl-3 pr-28 py-2 min-h-[44px] text-xs text-foreground placeholder-stone-500 focus:outline-none focus:border-primary-edge-strong transition"
              />
              <div className="absolute right-2 flex items-center gap-1">
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="px-2 min-h-[44px] text-faint hover:text-foreground-subtle text-xs font-bold cursor-pointer"
                    title="検索クリア"
                  >
                    ✕ クリア
                  </button>
                )}
                <span className="text-[10px] font-mono font-bold text-faint bg-surface-subtle px-1.5 py-0.5 rounded">
                  {filteredPlayers.length}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto justify-end">
              {/* ステータスフィルター */}
              <div className="flex bg-surface rounded-lg p-0.5 border border-border text-xs">
                <button
                  onClick={() => setStatusFilter(null)}
                  className={`px-3 py-1.5 rounded-md font-bold transition ${!statusFilter ? 'bg-primary-600 text-white' : 'text-faint hover:text-foreground'}`}
                >
                  全員
                </button>
                <button
                  onClick={() => setStatusFilter('active')}
                  className={`px-3 py-1.5 rounded-md font-bold transition ${statusFilter === 'active' ? 'bg-primary-600 text-white' : 'text-faint hover:text-foreground'}`}
                >
                  参加予定
                </button>
                <button
                  onClick={() => setStatusFilter('spectator')}
                  className={`px-3 py-1.5 rounded-md font-bold transition ${statusFilter === 'spectator' ? 'bg-primary-600 text-white' : 'text-faint hover:text-foreground'}`}
                >
                  見学のみ
                </button>
                <button
                  onClick={() => setStatusFilter('inactive')}
                  className={`px-3 py-1.5 rounded-md font-bold transition ${statusFilter === 'inactive' ? 'bg-primary-600 text-white' : 'text-faint hover:text-foreground'}`}
                >
                  不参加
                </button>
              </div>

              {/* 希望ロールフィルター */}
              <div className="flex bg-surface rounded-lg p-0.5 border border-border text-xs">
                <button
                  onClick={() => setRoleFilter(null)}
                  className={`px-3 py-1.5 rounded-md font-bold transition ${!roleFilter ? 'bg-primary-600 text-white' : 'text-faint hover:text-foreground'}`}
                >
                  すべてのロール
                </button>
                {['TOP', 'JG', 'MID', 'ADC', 'SUP'].map(role => (
                  <button
                    key={role}
                    onClick={() => setRoleFilter(roleFilter === role ? null : role)}
                    className={`px-2.5 py-1.5 rounded-md font-bold transition flex items-center gap-1 ${roleFilter === role ? 'bg-primary-600 text-white' : 'text-faint hover:text-foreground'}`}
                  >
                    <OfficialLaneIcon role={role} className="w-3.5 h-3.5" />
                    <span>{role}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 表操作のミニ注記 */}
          <div className="px-3 md:px-4 py-2 bg-surface-subtle/70 border-b border-border text-[11px] text-muted flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-foreground-soft">💡 各行の「設定 ▼」で第2希望・NG・格上対面OK・全レーンMMRを展開できます</span>
            <div className="flex items-center gap-3">
              <span>🔒 <strong>希望の強さ:</strong> 管理者のみ変更可</span>
              <span>⚔️ <strong>格上対面OK:</strong> MMR差200以上対面許可</span>
            </div>
          </div>

          {/* デスクトップ：テーブル。参加者数分の列(参加設定/No./名前/ランク/MMR/希望×2/NG×2/
              こだわり/棚上げ)が多く、768px(mdブレークポイント)ではまだ収まりきらず横スクロール
              が常に発生していた(scrollWidth約1300pxに対しclientWidthは900px幅ですら530px程度)。
              PCで少し縮めただけでも「はみ出す」体感になっていたため、lgブレークポイント(1024px)
              まではモバイル用カード表示に寄せる(2026-08-15)。 */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-faint bg-surface-subtle border-b border-border">
                <tr>
                  <th className="px-2 py-3 font-medium text-center w-44">参加設定</th>
                  <SortableHeader label="No." sortKey="no" className="w-10 text-center" />
                  <SortableHeader label="プレイヤー名" sortKey="name" className="px-2 min-w-[200px]" />
                  <SortableHeader label="SoloQランク" sortKey="highest_rank" className="px-2 text-center w-28" />
                  <SortableHeader label="推定MMRランク" sortKey="mmr" className="px-2 text-center w-36" />
                  <SortableHeader label="第1希望" sortKey="primary_lane" className="px-2 text-center w-28" />
                  <th className="px-2 py-3 font-medium text-center w-40">詳細設定</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {filteredPlayers.map((p, idx) => {
                  const prefs = p.role_preferences || { primary: 'ALL', secondary: '-' };
                  const isExpanded = expandedPlayerIds.has(p.id);
                  const curGroup = getGroup(p);
                  const prevGroup = idx > 0 ? getGroup(filteredPlayers[idx - 1]) : -1;
                  const isBoundary = idx > 0 && curGroup !== prevGroup;
                  const groupLabelMap: Record<number,string> = { 0:'👑 固定メンバー', 2:'👁 見学固定', 3:'⚫ 不参加' };
                  const groupColorMap: Record<number,string> = { 0:'text-primary-700 bg-primary-100', 2:'text-primary-700 bg-primary-100', 3:'text-muted-strong bg-black/[0.03]' };
                  return (
                    <Fragment key={`balancer-row-${p.id}`}>
                      {isBoundary && groupLabelMap[curGroup] && (
                        <tr key={`div-${idx}`}>
                          <td colSpan={7} className={`px-4 py-1.5 text-[11px] font-bold border-t border-black/5 ${groupColorMap[curGroup]}`}>
                            {groupLabelMap[curGroup]}
                          </td>
                        </tr>
                      )}
                      <tr key={p.id}
                        className={`hover:bg-black/[0.04] transition-all duration-300 ${
                          flashingPlayerIds.includes(p.id) ? 'bg-success-100 border-y border-success-edge-strong/50' :
                          p.is_fixed ? 'bg-primary-100 border-l-2 border-primary-edge-strong/70' :
                          p.is_spectator_fixed ? 'bg-primary-100 border-l-2 border-primary-edge-strong/60 opacity-70' :
                          p.is_active ? 'bg-primary-100 border-l-2 border-primary-edge-strong text-foreground-soft' :
                          'opacity-40 hover:opacity-100'
                        }`}
                      >
                        <td className="px-2 py-1.5 text-center align-middle">
                          <div className="flex items-center justify-center gap-1.5 min-w-[164px] mx-auto">
                            <input type="checkbox" checked={p.is_active}
                              onChange={e => { const a = e.target.checked; handleInputChange(p.id,'is_active',a); if(!a){handleInputChange(p.id,'is_fixed',false);handleInputChange(p.id,'is_spectator_fixed',false);} }}
                              className="w-4 h-4 rounded border-border bg-surface-subtle text-primary-700 focus:ring-primary-500/50 cursor-pointer transition-transform hover:scale-110 flex-shrink-0" title="参加/不参加" />
                            <div className={`flex items-center gap-1 transition-all duration-300 overflow-hidden ${p.is_active?'opacity-100 max-w-[132px]':'opacity-0 max-w-0 pointer-events-none'}`}>
                              <button onClick={() => { if(p.is_spectator_fixed) handleInputChange(p.id,'is_spectator_fixed',false); handleInputChange(p.id,'is_fixed',!p.is_fixed); }}
                                className={`px-2 min-h-[44px] rounded border transition-all inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap cursor-pointer ${p.is_fixed?'bg-primary-100 border-primary-edge-soft text-primary-700':'border-border text-muted-strong hover:text-primary-700 hover:bg-primary-100'}`}
                                title="第1希望レーンで固定する"><Crown className="w-3.5 h-3.5" />固定</button>
                              <button onClick={() => { if(p.is_fixed) handleInputChange(p.id,'is_fixed',false); handleInputChange(p.id,'is_spectator_fixed',!p.is_spectator_fixed); }}
                                className={`px-2 min-h-[44px] rounded border transition-all inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap cursor-pointer ${p.is_spectator_fixed?'bg-primary-100 border-primary-edge-soft text-primary-700':'border-border text-muted-strong hover:text-primary-700 hover:bg-primary-100'}`}
                                title="見学固定にする"><X className="w-3.5 h-3.5" />見学</button>
                            </div>
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-center font-bold text-muted-strong text-xs align-middle">{p.no}</td>
                        <td className="px-2 py-1.5 font-bold text-foreground text-xs min-w-[200px] max-w-[260px] align-middle">
                          <div className="flex flex-col justify-center gap-1">
                            {/* 1行目: アイコン + プレイヤー名 + 参加者層バッジ（絶対に折り返さない） */}
                            <div className="flex items-center gap-1.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => setSelectedPlayer(p)}
                                className="text-primary-700 hover:text-foreground px-1.5 min-h-[44px] hover:bg-surface-subtle rounded transition shrink-0 cursor-pointer inline-flex items-center gap-0.5 text-[11px] font-bold"
                                title="プロフィール詳細を開く"
                              >
                                <Info className="w-3.5 h-3.5" />詳細
                              </button>
                              <span className="font-extrabold text-foreground truncate max-w-[130px]" title={p.name}>
                                {p.name}
                              </span>
                              {duplicateIdentifiers.has(p.id) && (
                                <span className="text-[10px] font-medium text-muted-strong truncate max-w-[110px] shrink-0" title={`同名のメンバーがいるため識別子を表示しています: ${duplicateIdentifiers.get(p.id)}`}>
                                  ({duplicateIdentifiers.get(p.id)})
                                </span>
                              )}
                              {(() => {
                                const exp = getPlayerExperienceBadge(p);
                                return (
                                  <span
                                    className={`text-[9px] font-black px-1.5 py-0.2 rounded border shadow-2xs shrink-0 whitespace-nowrap ${exp.color}`}
                                    title={exp.tip}
                                  >
                                    {exp.label}
                                  </span>
                                );
                              })()}
                            </div>

                            {/* 2行目: 帯＆繰り上げ・格下サポートバッジ */}
                            <div className="flex items-center gap-1 min-w-0 flex-wrap">
                              {(() => {
                                const bandMmr = getPlayerBandMmr(p);
                                const band = getPlayerTierBand(bandMmr);
                                if (band === 'UPPER') {
                                  const strict = getDownwardOffroleRule(bandMmr) === 'STRICT_OFFROLE';
                                  return (
                                    <div className="inline-flex items-center gap-1 flex-wrap">
                                      <span
                                        className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-primary-500/10 text-primary-700 border border-primary-edge/50 whitespace-nowrap shrink-0"
                                        title={`上位帯 (最高レーンMMR ${bandMmr} / 基準${TIER_BAND_THRESHOLD}+)／中初級帯補充時は${strict ? 'メイン・サブ除外（完全オフレーン）' : 'メイン除外（オフレーン）'}`}
                                      >
                                        上位帯
                                      </span>
                                    </div>
                                  );
                                }
                                const tp = normalizeTierPromotionPref(p.tier_promotion_pref);
                                const badge =
                                  tp === 'mix_ok'
                                    ? { text: '中初級帯(混成OK)', cls: 'bg-success-500/15 text-success-700 border-success-edge-soft', tip: '上の帯と混ざってもいい' }
                                    : tp === 'never'
                                    ? { text: '中初級帯(帯固定)', cls: 'bg-surface-subtle text-muted-strong border-border', tip: '自分の帯のみ参加（繰り上げNG）' }
                                    : { text: '中初級帯(不足時繰上)', cls: 'bg-primary-500/10 text-primary-700 border-primary-edge/40', tip: '上の帯が人不足なら繰り上げOK' };
                                return (
                                  <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded border whitespace-nowrap ${badge.cls}`} title={badge.tip}>
                                    {badge.text}
                                  </span>
                                );
                              })()}
                            </div>
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-xs font-semibold text-center align-middle" title="Riot公式 ソロ/フレックス最高ランク（内部MMRとは別）">
                          {p.highest_rank && p.highest_rank !== 'UNRANKED' ? (
                            <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-subtle border border-border/70 ${getColorFromRankName(p.highest_rank)}`}>
                              <span>{p.highest_rank.split(' ')[0]}</span>
                            </span>
                          ) : (
                            <span className="text-faint text-[11px]">ランクなし</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-center align-middle">
                          {(() => {
                            const repMmr = p.mmr || 1200;
                            const isProvisional = !p.total_games && !p.games;
                            const highestLaneMmr = getHighestLaneMmr(p);
                            const ktmTier = getKtmRank(highestLaneMmr);
                            const badgeStyle = getRankBadgeStyle(ktmTier.name);
                            const hasDiff = highestLaneMmr !== repMmr;
                            const tooltip = isProvisional
                              ? `初参加のため初期仮値: ${repMmr} (KTM内部MMRランク: ${ktmTier.name})。試合出場で変動します`
                              : hasDiff
                              ? `代表MMR: ${repMmr} / 最高レーン基準KTMランク: ${ktmTier.name} (${highestLaneMmr})`
                              : `KTM内部MMRランク: ${ktmTier.name} (MMR: ${repMmr})`;
                            return (
                              <div className="flex flex-col items-center justify-center gap-0.5" title={tooltip}>
                                <div className="flex items-center justify-center gap-1 whitespace-nowrap">
                                  <RankMedalIcon rank={ktmTier.name} size={18} title={`KTM内部MMRランク: ${ktmTier.name}`} />
                                  <span className="font-mono text-xs font-black text-primary-800 dark:text-primary-300">{repMmr}</span>
                                  {isProvisional && (
                                    <span className="text-[9px] font-black px-1 py-0.2 rounded border bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 shrink-0 cursor-help" title="初参加のため初期仮値です">
                                      仮
                                    </span>
                                  )}
                                  <span className={`text-[9px] font-black px-1.5 py-0.5 rounded border shrink-0 ${badgeStyle.bg} ${badgeStyle.color} ${badgeStyle.border}`}>
                                    KTM {ktmTier.name.split(' ')[0]}
                                  </span>
                                </div>
                                {hasDiff && !isProvisional ? (
                                  <span className="text-[10px] text-muted-strong font-mono leading-tight whitespace-nowrap" title={`最高レーンMMR: ${highestLaneMmr}`}>
                                    (最高 {highestLaneMmr})
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-transparent select-none leading-tight font-mono whitespace-nowrap" aria-hidden="true">
                                    -
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-2 py-1.5 text-center align-middle">
                          <div className="flex items-center gap-1.5 bg-surface-subtle border border-border rounded px-2 py-1 w-24 mx-auto">
                            <div className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                              {prefs.primary && prefs.primary !== 'ALL' ? (
                                <RoleIcon role={prefs.primary} className="w-3.5 h-3.5" />
                              ) : (
                                <span className="text-[10px] text-muted-strong font-black">🔀</span>
                              )}
                            </div>
                            <select
                              value={prefs.primary || 'ALL'}
                              onChange={e => handleInputChange(p.id,'primary_role',e.target.value)}
                              className="bg-transparent text-foreground outline-none cursor-pointer w-full text-[11px] font-bold"
                            >
                              {['ALL','TOP','JG','MID','ADC','SUP'].map(r => (
                                <option key={r} value={r} className="bg-surface-subtle text-foreground-soft">{r}</option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className="px-2 py-1.5 text-center align-middle">
                          <div className="flex items-center justify-between gap-1.5 w-full max-w-[170px] mx-auto">
                            {/* 設定済みの小型インジケーター（2段で整然と配置） */}
                            <div className="flex flex-col items-start justify-center gap-0.5 flex-1 min-w-0">
                              {prefs.secondary && prefs.secondary !== '-' && prefs.secondary !== 'ALL' ? (
                                <LaneBadge
                                  role={prefs.secondary}
                                  prefix="第2:"
                                  className="px-1.5 py-0.2 rounded bg-surface-subtle border border-border text-foreground-soft font-mono text-[9px] font-bold truncate max-w-full"
                                  iconClassName="w-2.5 h-2.5"
                                  title={`第2希望: ${prefs.secondary}`}
                                />
                              ) : null}
                              <div className="flex items-center gap-1 flex-wrap">
                                {(p.ng_lane_1 || p.ng_lane_2) && (
                                  <span className="inline-flex items-center gap-1 px-1 py-0.2 rounded bg-danger-100 text-danger-700 border border-danger-edge font-bold text-[9px] whitespace-nowrap" title={`回避レーン: ${[p.ng_lane_1, p.ng_lane_2].filter(Boolean).join('/')}`}>
                                    <span>回避:</span>
                                    {[p.ng_lane_1, p.ng_lane_2].filter(Boolean).map((ngRole: string) => (
                                      <LaneBadge key={ngRole} role={ngRole} iconClassName="w-2.5 h-2.5" />
                                    ))}
                                  </span>
                                )}
                                {p.allow_higher && (
                                  <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-surface-subtle border border-border whitespace-nowrap" title="同じ試合での格上対面もOK">
                                    ⚔️格上対面OK
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* 設定ボタン（絶対に縦崩れしない横向き固定） */}
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => toggleRowExpand(p.id)}
                              className={`px-2 py-1 min-h-[44px] rounded-md border text-[11px] font-bold transition inline-flex items-center gap-0.5 cursor-pointer shrink-0 whitespace-nowrap ${
                                isExpanded
                                  ? 'bg-primary-100 border-primary-edge text-primary-800'
                                  : 'bg-surface-subtle hover:bg-surface-hover border-border text-muted-strong hover:text-foreground'
                              }`}
                              title={isExpanded ? '詳細設定を閉じる' : '詳細設定（第2希望・NG・格上対面OKなど）を開く'}
                            >
                              <span>設定</span>
                              {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {/* 案A: アコーディオン展開行（詳細設定・レーン別MMR） */}
                      {isExpanded && (
                        <tr className="bg-surface-subtle/80 border-b border-border/70 animate-fade-in">
                          <td colSpan={7} className="px-4 py-2.5">
                            {renderDetailSettings(p)}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {filteredPlayers.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-muted-strong">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <span className="text-2xl">🔍</span>
                        <span className="text-sm font-bold text-foreground-subtle">条件に一致するプレイヤーが見つかりません</span>
                        <p className="text-xs text-faint">検索文字やフィルター条件を変更してください。</p>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setStatusFilter(null);
                            setRecentOnly?.(false);
                            setRoleFilter(null);
                          }}
                          className="mt-2 px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover text-foreground-subtle font-bold text-xs transition cursor-pointer"
                        >
                          フィルター条件をリセット
                        </button>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* ★ モバイル：カードリスト（〜lg幅、上のテーブル注記を参照） */}
          <div className="lg:hidden divide-y divide-black/5">
            {filteredPlayers.map((p, idx) => {
              const prefs = p.role_preferences || { primary: 'ALL', secondary: '-' };
              const curGroup = getGroup(p);
              const prevGroup = idx > 0 ? getGroup(filteredPlayers[idx - 1]) : -1;
              const isBoundary = idx > 0 && curGroup !== prevGroup;
              const groupLabelMap: Record<number,string> = { 0:'👑 固定メンバー', 2:'👁 見学固定', 3:'⚫ 不参加' };
              const groupBgMap: Record<number,string> = { 0:'bg-primary-100 text-primary-700', 2:'bg-primary-100 text-primary-700', 3:'bg-surface-subtle text-muted-strong' };
              const isExpanded = expandedPlayerIds.has(p.id);
              const repMmr = p.mmr || 1200;
              const highestLaneMmr = getHighestLaneMmr(p);
              const ktmTier = getKtmRank(highestLaneMmr);
              const badgeStyle = getRankBadgeStyle(ktmTier.name);
              const hasDiff = highestLaneMmr !== repMmr;
              const tooltip = hasDiff
                ? `最高レーン基準: ${ktmTier.name} (${highestLaneMmr}) / 代表MMR: ${repMmr}`
                : `KTMランク: ${ktmTier.name} (MMR: ${repMmr})`;
              return (
                <div key={p.id}>
                  {isBoundary && groupLabelMap[curGroup] && (
                    <div className={`px-4 py-2 text-[11px] font-bold ${groupBgMap[curGroup]}`}>{groupLabelMap[curGroup]}</div>
                  )}
                  <div className={`p-3 flex items-start gap-3 transition-all ${
                    p.is_fixed ? 'bg-primary-100 border-l-2 border-primary-edge-strong/70' :
                    p.is_spectator_fixed ? 'bg-primary-100 border-l-2 border-primary-edge-strong/60 opacity-70' :
                    p.is_active ? 'bg-primary-100 border-l-2 border-primary-edge-strong' : 'opacity-40'
                  }`}>
                    <div className="flex flex-col items-center gap-1.5 flex-shrink-0 pt-1">
                      <input type="checkbox" checked={p.is_active}
                        onChange={e => { const a = e.target.checked; handleInputChange(p.id,'is_active',a); if(!a){handleInputChange(p.id,'is_fixed',false);handleInputChange(p.id,'is_spectator_fixed',false);} }}
                        className="w-5 h-5 rounded border-border bg-surface-subtle text-primary-700 cursor-pointer" />
                      {p.is_active && (
                        <div className="flex gap-0.5">
                          <button onClick={() => { if(p.is_spectator_fixed) handleInputChange(p.id,'is_spectator_fixed',false); handleInputChange(p.id,'is_fixed',!p.is_fixed); }}
                            title="第1希望レーンで固定する"
                            className={`px-2 min-h-[44px] rounded border inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap cursor-pointer ${p.is_fixed?'bg-primary-100 border-primary-edge-soft text-primary-700':'border-border text-muted-strong'}`}><Crown className="w-3.5 h-3.5" />固定</button>
                          <button onClick={() => { if(p.is_fixed) handleInputChange(p.id,'is_fixed',false); handleInputChange(p.id,'is_spectator_fixed',!p.is_spectator_fixed); }}
                            title="見学固定にする"
                            className={`px-2 min-h-[44px] rounded border inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap cursor-pointer ${p.is_spectator_fixed?'bg-primary-100 border-primary-edge-soft text-primary-700':'border-border text-muted-strong'}`}><X className="w-3.5 h-3.5" />見学</button>
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-foreground text-sm">{p.name}</span>
                        {duplicateIdentifiers.has(p.id) && (
                          <span className="text-[10px] font-medium text-muted-strong" title={`同名のメンバーがいるため識別子を表示しています: ${duplicateIdentifiers.get(p.id)}`}>
                            ({duplicateIdentifiers.get(p.id)})
                          </span>
                        )}
                        {/* 🔰/🌱/👑 参加者層バッジ */}
                        {(() => {
                          const exp = getPlayerExperienceBadge(p);
                          return (
                            <span className={`text-[9px] font-black px-1.5 py-0.2 rounded border shadow-2xs ${exp.color}`}>
                              {exp.label}
                            </span>
                          );
                        })()}
                        <span className={`text-xs font-semibold ${getColorFromRankName(p.highest_rank)}`}>{p.highest_rank && p.highest_rank !== 'UNRANKED' ? p.highest_rank.split(' ')[0] : 'ランクなし'}</span>
                        {/* 格上対面OKの人だけ印を付ける（保護ありが大多数のため。2026-10-17） */}
                        {p.allow_higher && (
                          <span className="text-[9px] font-black px-1.5 py-0.2 rounded border bg-danger-100 text-danger-700 border-danger-edge-soft" title="格上対面OK（🛡️保護なし）">⚔️格上対面OK</span>
                        )}
                        
                        {/* MMR ＆ KTMランクバッジ */}
                        <div className="ml-auto flex items-center gap-1" title={tooltip}>
                          <span className="font-mono text-primary-700 text-xs font-bold">{repMmr}</span>
                          {(!p.total_games && !p.games) && (
                            <span className="text-[9px] font-black px-1 py-0.2 rounded border bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 shrink-0 cursor-help" title="初参加のため初期仮値です">
                              仮
                            </span>
                          )}
                          <span className={`inline-flex items-center gap-1 text-[9px] font-black px-1.5 py-0.2 rounded border ${badgeStyle.bg} ${badgeStyle.color} ${badgeStyle.border}`}>
                            <RankMedalIcon rank={ktmTier.name} size={13} title={`KTM内部MMRランク: ${ktmTier.name}`} />
                            {ktmTier.name.split(' ')[0]}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* 第1希望 */}
                        <div className="flex items-center gap-1 bg-surface-subtle border border-border rounded px-1.5 py-0.5">
                          <span className="text-[10px] text-faint font-bold">第1希望:</span>
                          <RoleIcon role={prefs.primary || 'ALL'} className="w-3.5 h-3.5" />
                          <select value={prefs.primary || 'ALL'} onChange={e => handleInputChange(p.id,'primary_role',e.target.value)} className="bg-transparent text-foreground outline-none cursor-pointer text-[11px] font-bold">
                            {['ALL','TOP','JG','MID','ADC','SUP'].map(r => <option key={r} value={r} className="bg-surface-subtle">{r}</option>)}
                          </select>
                        </div>
                        {/* 第2希望 */}
                        <div className="flex items-center gap-1 bg-surface-subtle border border-border rounded px-1.5 py-0.5">
                          <span className="text-[10px] text-faint font-bold">第2希望:</span>
                          <RoleIcon role={prefs.secondary || '-'} className="w-3.5 h-3.5" />
                          <select value={prefs.secondary || '-'} disabled={prefs.primary === 'ALL'} onChange={e => handleInputChange(p.id,'secondary_role',e.target.value)} className="bg-transparent text-foreground outline-none cursor-pointer text-[11px] disabled:opacity-40">
                            {['-','ALL','TOP','JG','MID','ADC','SUP'].map(r => <option key={r} value={r} className="bg-surface-subtle">{r}</option>)}
                          </select>
                        </div>
                        {/* NGレーン */}
                        {(p.ng_lane_1 || p.ng_lane_2) && (
                          <div className="flex items-center gap-1 text-danger-700 text-xs font-bold bg-danger-50 border border-danger-edge-soft/60 px-1.5 py-0.5 rounded">
                            <span className="text-[10px] font-black opacity-70">回避:</span>
                            {p.ng_lane_1 && <span className="flex items-center gap-0.5"><RoleIcon role={p.ng_lane_1} className="w-3 h-3" />{p.ng_lane_1}</span>}
                            {p.ng_lane_2 && <span className="flex items-center gap-0.5"><RoleIcon role={p.ng_lane_2} className="w-3 h-3" />{p.ng_lane_2}</span>}
                          </div>
                        )}
                        {/* 詳細設定の展開（デスクトップ表の「設定」と同じ項目） */}
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleRowExpand(p.id)}
                          className={`px-2 min-h-[44px] rounded-md border text-[11px] font-bold transition inline-flex items-center gap-0.5 cursor-pointer shrink-0 whitespace-nowrap ${
                            isExpanded
                              ? 'bg-primary-100 border-primary-edge text-primary-800'
                              : 'bg-surface-subtle hover:bg-surface-hover border-border text-muted-strong hover:text-foreground'
                          }`}
                          title={isExpanded ? '詳細設定を閉じる' : '詳細設定（第2希望・NG・格上対面OKなど）を開く'}
                        >
                          <span>設定</span>
                          {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>
                      </div>
                    </div>
                  </div>
                  {/* 詳細設定パネル（カード全幅で展開し、375pxでも横スクロールを出さない） */}
                  {isExpanded && (
                    <div className="px-3 py-2.5 bg-surface-subtle/80 border-t border-border/70 animate-fade-in">
                      {renderDetailSettings(p)}
                    </div>
                  )}
                </div>
              );
            })}
            {filteredPlayers.length === 0 && (
              <div className="p-8 text-center text-muted-strong space-y-2">
                <div className="text-xl">🔍</div>
                <div className="text-sm font-bold text-foreground-subtle">条件に一致するプレイヤーが見つかりません</div>
                <p className="text-xs text-faint">検索文字やフィルターを変更してください。</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter(null);
                    setRecentOnly?.(false);
                    setRoleFilter(null);
                  }}
                  className="mt-2 px-3 py-1.5 rounded-lg bg-surface-subtle hover:bg-surface-hover text-foreground-subtle font-bold text-xs transition cursor-pointer"
                >
                  条件をリセット
                </button>
              </div>
            )}
          </div>
        </div>
  );
}
