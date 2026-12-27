"use client";

import React, { useState } from "react";
import { Info, ChevronDown, Settings, RefreshCw } from "lucide-react";
import { HIGHEST_RANK_OPTIONS, getColorFromRankName } from "../../../lib/mmr";
import { RoleIcon, MmrBadgeInput, getColorFromRole, getPlayerExperienceBadge, getRankFromMMR } from "./adminUtils";
import { RankMedalIcon } from "../../../components/RankMedalIcon";

// 名簿（デスクトップ用の表: 並び替え・出欠・最高Rank・希望/NGレーン・レーン別MMRの展開編集・Discord ID・Riot ID・備考）
// 2026-10-07: app/ktm-admin/page.tsx（1,885行）から分割。表示内容・動作は分割前と同じ。
type SortConfig = { key: string; direction: string };

/** 並び替えできる列見出し（描画のたびに部品を作り直さないよう、表の外で定義する） */
function SortableHeader({ label, sortKey, className = '', sortConfig, requestSort }: {
  label: string; sortKey: string; className?: string; sortConfig: SortConfig; requestSort: (key: string) => void;
}) {
  return (
    <th
      className={`px-2 py-2 font-medium cursor-pointer hover:bg-black/8 transition whitespace-nowrap ${className}`}
      onClick={() => requestSort(sortKey)}
    >
      <div className="flex items-center gap-1 justify-center">
        {label}
        {sortConfig.key === sortKey && (
          <span className="text-primary-700 text-xs">{sortConfig.direction === "desc" ? "↓" : "↑"}</span>
        )}
        {sortConfig.key !== sortKey && <span className="text-muted-strong opacity-30 text-xs">↕</span>}
      </div>
    </th>
  );
}

export default function PlayerTableDesktop({ sortedPlayers, playerCount, loading, sortConfig, requestSort, flashingPlayerIds, handleInputChange, handleInputSave, handleBlurSave, setSelectedPlayer, onSyncSinglePlayer, reSyncingPlayerId }: {
  sortedPlayers: any[];
  playerCount: number;
  loading: boolean;
  sortConfig: SortConfig;
  requestSort: (key: string) => void;
  flashingPlayerIds: Array<string | number>;
  handleInputChange: (uid: string, field: string, value: any) => void;
  handleInputSave: (uid: string, field: string, value: any) => void;
  handleBlurSave: () => void;
  setSelectedPlayer: (p: any) => void;
  onSyncSinglePlayer?: (playerId: number, playerName?: string) => void;
  reSyncingPlayerId?: number | null;
}) {
  const [expandedPlayerIds, setExpandedPlayerIds] = useState<string[]>([]);
  const togglePlayerDetails = (uid: string) => {
    setExpandedPlayerIds(prev => prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]);
  };
  // UX改善第2弾: 列の表示切替。初期表示は主要列だけ（No.・サブ＆回避は隠す）。名前列は常に表示し左に固定する。
  const [visibleColumns, setVisibleColumns] = useState({
    no: false, active: true, rank: true, primary: true, sub: false, mmr: true, detail: true,
  });
  const columnOptions: { key: keyof typeof visibleColumns; label: string }[] = [
    { key: 'no', label: 'No.' },
    { key: 'active', label: 'Active' },
    { key: 'rank', label: '最高Rank' },
    { key: 'primary', label: '第1希望' },
    { key: 'sub', label: 'サブ＆回避' },
    { key: 'mmr', label: '平均MMR' },
    { key: 'detail', label: '詳細設定' },
  ];
  // 固定列（No. 40px → Active 56px → 名前）の左位置は、表示中の固定列の幅の合計
  const activeLeftClass = visibleColumns.no ? 'left-10' : 'left-0';
  const nameLeftClass = visibleColumns.no && visibleColumns.active
    ? 'left-24'
    : visibleColumns.no
      ? 'left-10'
      : visibleColumns.active
        ? 'left-14'
        : 'left-0';


  return (
            <div className="hidden md:block bg-surface border border-border rounded-2xl overflow-hidden shadow-2xl">
              {/* 列の表示切替（名前列は固定表示） */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 border-b border-border text-xs">
                <span className="font-black text-muted-strong">表示列:</span>
                {columnOptions.map((col) => (
                  <label key={col.key} className="flex items-center gap-1 cursor-pointer font-bold text-foreground-subtle whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={visibleColumns[col.key]}
                      onChange={(e) => setVisibleColumns(prev => ({ ...prev, [col.key]: e.target.checked }))}
                      className="h-3.5 w-3.5 rounded border-border accent-primary-600 cursor-pointer"
                    />
                    {col.label}
                  </label>
                ))}
                <span className="text-faint">名前列は横スクロールしても左に固定されます／行クリックでメンバーの詳細を開きます／Active＝参加中チェック</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm whitespace-nowrap">
                  <thead className="bg-black/5 text-faint uppercase text-xs tracking-wider sticky top-0 z-30 shadow-md backdrop-blur-sm">
                    <tr>
                      <SortableHeader label="No." sortKey="no" className={`sticky left-0 z-20 w-10 min-w-10 max-w-10 bg-surface ${visibleColumns.no ? '' : 'hidden'}`} sortConfig={sortConfig} requestSort={requestSort} />
                      <SortableHeader label="Active" sortKey="is_active" className={`sticky ${activeLeftClass} z-20 w-14 min-w-14 max-w-14 bg-surface ${visibleColumns.active ? '' : 'hidden'}`} sortConfig={sortConfig} requestSort={requestSort} />
                      <SortableHeader label="名前" sortKey="name" className={`sticky ${nameLeftClass} z-20 bg-surface shadow-[2px_0_5px_rgba(0,0,0,0.5)]`} sortConfig={sortConfig} requestSort={requestSort} />
                      <SortableHeader label="最高Rank" sortKey="highest_rank" className={visibleColumns.rank ? '' : 'hidden'} sortConfig={sortConfig} requestSort={requestSort} />
                      <SortableHeader label="第1希望" sortKey="primary_role" className={visibleColumns.primary ? '' : 'hidden'} sortConfig={sortConfig} requestSort={requestSort} />
                      <th className={`px-3 py-2 text-xs text-faint font-semibold text-center whitespace-nowrap ${visibleColumns.sub ? '' : 'hidden'}`}>サブ ＆ 回避</th>
                      <SortableHeader label="平均MMR" sortKey="mmr" className={visibleColumns.mmr ? '' : 'hidden'} sortConfig={sortConfig} requestSort={requestSort} />
                      <th className={`px-3 py-2 text-xs text-faint font-semibold text-center whitespace-nowrap ${visibleColumns.detail ? '' : 'hidden'}`}>詳細設定</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-sm">
                    {sortedPlayers.map((p) => {
                      const uid = p.id || p.discord_id;
                      const exp = getPlayerExperienceBadge(p);
                      return (
                        <React.Fragment key={uid}>
                          <tr
                            // UX改善第3弾: 行クリックで詳細ドロワーを開く（操作ボタン・入力要素・チェックボックス等のクリックは除く）
                            onClick={(e) => {
                              if ((e.target as HTMLElement).closest('button, input, select, textarea, a, label')) return;
                              setSelectedPlayer(p);
                            }}
                            title="行をクリックすると詳細を開きます"
                            className={`hover:bg-black/5 transition-all duration-300 cursor-pointer ${
                              flashingPlayerIds.includes(uid)
                                ? 'bg-success-100 text-success-700 font-bold border-y border-success-edge shadow-[inset_0_0_15px_rgba(16,185,129,0.15)]'
                                : ''
                            }`}
                          >
                        <td className={`px-2 py-1.5 text-center font-bold text-muted-strong text-xs sticky left-0 z-10 w-10 min-w-10 max-w-10 bg-surface ${visibleColumns.no ? '' : 'hidden'}`}>
                          {p.no}
                        </td>
                        <td className={`px-2 py-1.5 text-center sticky ${activeLeftClass} z-10 w-14 min-w-14 max-w-14 bg-surface ${visibleColumns.active ? '' : 'hidden'}`}>
                          <input
                            type="checkbox"
                            checked={p.is_active}
                            onChange={(e) => handleInputSave(uid, "is_active", e.target.checked)}
                            className="h-4 w-4 rounded border-border text-primary-600 focus:ring-primary-500 bg-black/5 cursor-pointer"
                          />
                        </td>
                        <td className={`px-2 py-1.5 sticky ${nameLeftClass} z-10 bg-surface shadow-[2px_0_5px_rgba(0,0,0,0.3)]`}>
                          <div className="flex items-center gap-1.5">
                            <button 
                              onClick={() => setSelectedPlayer(p)}
                              className="text-primary-700 hover:text-foreground p-1 hover:bg-black/5 rounded transition shrink-0"
                              title="プロフィールを表示"
                            >
                              <Info className="w-3 h-3" />
                            </button>
                            <input
                              type="text"
                              value={p.name}
                              onChange={(e) => handleInputChange(uid, "name", e.target.value)}
                              onBlur={handleBlurSave}
                              className="bg-transparent border border-transparent focus:border-border hover:border-border focus:bg-black/5 rounded px-1 py-0.5 outline-none min-w-[70px] max-w-[120px] font-bold text-foreground text-xs"
                            />
                            <span
                              className={`text-[9px] font-black px-1.5 py-0.2 rounded border shadow-2xs shrink-0 whitespace-nowrap ${exp.color}`}
                              title={exp.tip}
                            >
                              {exp.label}
                            </span>
                          </div>
                        </td>
                        <td className={`px-2 py-1.5 text-center align-middle ${visibleColumns.rank ? '' : 'hidden'}`}>
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-xs font-bold border border-border/80 shadow-2xs ${getColorFromRankName(p.highest_rank)}`}
                            title="SoloQ最高ランク（Riot同期で自動更新）"
                          >
                            {p.highest_rank && p.highest_rank !== 'UNRANKED' ? p.highest_rank.split(' ')[0] : 'UNRANKED'}
                          </span>
                        </td>
                        <td className={`px-2 py-1.5 text-center align-middle ${visibleColumns.primary ? '' : 'hidden'}`}>
                          <div className="flex items-center gap-1.5 bg-black/5 border border-border rounded px-2 py-1 w-24 mx-auto">
                            <div className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                              <RoleIcon role={p.role_preferences?.primary || "ALL"} />
                            </div>
                            <select
                              value={p.role_preferences?.primary || "ALL"}
                              onChange={(e) => {
                                const newVal = e.target.value;
                                handleInputSave(uid, "primary_role", newVal);
                                if (newVal === "ALL") {
                                  handleInputSave(uid, "secondary_role", "-");
                                }
                              }}
                              className={`bg-transparent outline-none cursor-pointer w-full text-xs font-bold ${getColorFromRole(p.role_preferences?.primary)}`}
                            >
                              {["ALL", "TOP", "JG", "MID", "ADC", "SUP"].map(role => (
                                <option key={role} value={role} className="text-foreground-soft bg-surface">{role}</option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className={`px-2 py-1.5 text-center align-middle ${visibleColumns.sub ? '' : 'hidden'}`}>
                          <div className="flex flex-col items-center justify-center gap-0.5 mx-auto max-w-[150px]">
                            {p.role_preferences?.secondary && p.role_preferences?.secondary !== '-' && p.role_preferences?.secondary !== 'ALL' && (
                              <span className="px-1.5 py-0.2 rounded bg-black/5 border border-border text-foreground-soft font-mono text-[10px] font-bold whitespace-nowrap truncate max-w-full" title={`第2希望: ${p.role_preferences.secondary}`}>
                                第2:{p.role_preferences.secondary}
                              </span>
                            )}
                            <div className="flex items-center gap-1 flex-wrap justify-center">
                              {(p.ng_lane_1 && p.ng_lane_1 !== '-') || (p.ng_lane_2 && p.ng_lane_2 !== '-') ? (
                                <span className="px-1.5 py-0.2 rounded bg-danger-100 text-danger-700 border border-danger-edge font-bold text-[10px] whitespace-nowrap" title={`回避レーン: ${[p.ng_lane_1, p.ng_lane_2].filter(r => r && r !== '-').join('/')}`}>
                                  回避:{[p.ng_lane_1, p.ng_lane_2].filter(r => r && r !== '-').join('/')}
                                </span>
                              ) : (
                                !p.role_preferences?.secondary || p.role_preferences?.secondary === '-' || p.role_preferences?.secondary === 'ALL' ? (
                                  <span className="text-[10px] text-faint">特になし</span>
                                ) : null
                              )}
                            </div>
                          </div>
                        </td>
                        <td className={`px-2 py-1.5 text-center text-xs font-bold align-middle ${visibleColumns.mmr ? '' : 'hidden'}`}>
                          <div className="flex items-center justify-center gap-1.5">
                            {(() => {
                              const r = getRankFromMMR(p.mmr || 1200);
                              return (
                                <>
                                  <RankMedalIcon rank={r.tier} size={15} title={`KTM内部MMRランク: ${r.tier}`} />
                                  <span>{p.mmr || 1200}</span>
                                  <span className={`text-[9px] font-black px-1.5 py-0.2 rounded border border-border shadow-2xs ${r.color}`}>
                                    {r.tier}
                                  </span>
                                </>
                              );
                            })()}
                          </div>
                        </td>
                        <td className={`px-2 py-1.5 text-center align-middle ${visibleColumns.detail ? '' : 'hidden'}`}>
                          <button
                            type="button"
                            onClick={() => togglePlayerDetails(uid)}
                            className={`px-2.5 py-1 rounded-lg border text-xs font-bold transition inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shadow-2xs ${
                              expandedPlayerIds.includes(uid)
                                ? 'bg-primary-600 text-white border-primary-edge shadow-md'
                                : 'bg-surface hover:bg-black/8 border-border text-foreground-soft hover:text-foreground'
                            }`}
                            title={expandedPlayerIds.includes(uid) ? '詳細設定を閉じる' : '詳細設定（第2希望・回避・最高Rank修正・レーン別MMR）を開く'}
                          >
                            <Settings className="w-3 h-3" />
                            <span>設定</span>
                            <ChevronDown className={`w-3 h-3 transform transition-transform duration-300 ${expandedPlayerIds.includes(uid) ? 'rotate-180' : ''}`} />
                          </button>
                        </td>
                      </tr>
                      {expandedPlayerIds.includes(uid) && (
                        <tr key={`${uid}-mmr-details`} className="bg-black/3 border-b border-border">
                          <td colSpan={8} className="p-3">
                            <div className="space-y-2.5 pl-12">
                              {/* 第2希望・回避レーン・最高Rank設定 */}
                              <div className="flex flex-wrap items-center gap-3 text-xs bg-surface/60 p-2 rounded-lg border border-border/80">
                                <div className="text-xs font-bold text-faint flex items-center gap-1.5 border-r border-border pr-3">
                                  <Settings className="w-3.5 h-3.5 text-primary-500" />
                                  希望 ＆ 回避設定:
                                </div>

                                {/* 第2希望 */}
                                <div className="flex items-center gap-1.5 bg-surface border border-border rounded px-2 py-1 shadow-2xs">
                                  <span className="text-[11px] text-muted-strong font-bold">第2希望:</span>
                                  <RoleIcon role={p.role_preferences?.secondary || "-"} />
                                  <select
                                    value={p.role_preferences?.secondary || "-"}
                                    disabled={p.role_preferences?.primary === "ALL"}
                                    onChange={(e) => handleInputSave(uid, "secondary_role", e.target.value)}
                                    className={`bg-transparent outline-none cursor-pointer text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed ${getColorFromRole(p.role_preferences?.secondary)}`}
                                  >
                                    {["-", "ALL", "TOP", "JG", "MID", "ADC", "SUP"].map(role => (
                                      <option key={role} value={role} className="text-foreground-soft bg-surface">{role}</option>
                                    ))}
                                  </select>
                                </div>

                                {/* 回避 1 */}
                                <div className="flex items-center gap-1.5 bg-surface border border-border rounded px-2 py-1 shadow-2xs">
                                  <span className="text-[11px] text-danger-700 font-bold">回避 1:</span>
                                  <RoleIcon role={p.ng_lane_1 || "-"} />
                                  <select
                                    value={p.ng_lane_1 || "-"}
                                    onChange={(e) => handleInputSave(uid, "ng_lane_1", e.target.value)}
                                    className="bg-transparent text-danger-700 font-bold outline-none cursor-pointer text-xs"
                                  >
                                    <option value="-" className="bg-surface text-faint">なし</option>
                                    {["TOP", "JG", "MID", "ADC", "SUP"].map(role => (
                                      <option key={role} value={role} className="text-danger-700 bg-surface">{role}</option>
                                    ))}
                                  </select>
                                </div>

                                {/* 回避 2 */}
                                <div className="flex items-center gap-1.5 bg-surface border border-border rounded px-2 py-1 shadow-2xs">
                                  <span className="text-[11px] text-danger-700 font-bold">回避 2:</span>
                                  <RoleIcon role={p.ng_lane_2 || "-"} />
                                  <select
                                    value={p.ng_lane_2 || "-"}
                                    onChange={(e) => handleInputSave(uid, "ng_lane_2", e.target.value)}
                                    className="bg-transparent text-danger-700 font-bold outline-none cursor-pointer text-xs"
                                  >
                                    <option value="-" className="bg-surface text-faint">なし</option>
                                    {["TOP", "JG", "MID", "ADC", "SUP"].map(role => (
                                      <option key={role} value={role} className="text-danger-700 bg-surface">{role}</option>
                                    ))}
                                  </select>
                                </div>

                                {/* 最高Rank手動修正（万が一の補正用） */}
                                <div className="flex items-center gap-1.5 bg-surface border border-border rounded px-2 py-1 shadow-2xs ml-auto">
                                  <span className="text-[11px] text-muted-strong font-bold">最高Rank修正:</span>
                                  <select
                                    value={p.highest_rank || "UNRANKED"}
                                    onChange={(e) => handleInputSave(uid, "highest_rank", e.target.value)}
                                    className={`bg-transparent outline-none cursor-pointer text-xs font-bold ${getColorFromRankName(p.highest_rank)}`}
                                  >
                                    {HIGHEST_RANK_OPTIONS.map(r => (
                                      <option key={r} value={r} className="text-foreground-soft bg-surface">{r}</option>
                                    ))}
                                  </select>
                                </div>
                              </div>

                              {/* レーン別 MMR 設定 */}
                              <div className="flex flex-wrap items-center gap-4 text-xs bg-surface/60 p-2 rounded-lg border border-border/80">
                                <div className="text-xs font-bold text-faint flex items-center gap-1.5 border-r border-border pr-3">
                                  <Settings className="w-3.5 h-3.5 text-primary-500" />
                                  レーン別 MMR:
                                </div>
                                {['TOP', 'JG', 'MID', 'ADC', 'SUP'].map(role => {
                                  const mmrKey = `mmr_${role.toLowerCase()}` as keyof typeof p;
                                  const val = p[mmrKey] as number || 1200;
                                  return (
                                    <div key={role} className="flex items-center gap-2 bg-surface px-2 py-1 rounded border border-border hover:border-border transition">
                                      <RoleIcon role={role} />
                                      <span className="font-bold text-foreground-subtle w-8">{role}</span>
                                      <MmrBadgeInput
                                        value={val}
                                        onChange={(v) => handleInputSave(uid, `mmr_${role.toLowerCase()}`, v)}
                                      />
                                    </div>
                                  );
                                })}
                                
                                <div className="flex items-center gap-2 bg-surface px-2 py-1 rounded border border-primary-edge-soft ml-auto">
                                  <span className="font-bold text-primary-700 w-14 text-center">平均MMR</span>
                                  <MmrBadgeInput
                                    value={p.mmr || 1200}
                                    onChange={(v) => handleInputSave(uid, "mmr", v)}
                                  />
                                </div>
                              </div>

                              {/* アカウント情報 ＆ 備考 */}
                              <div className="flex flex-wrap items-center gap-4 text-xs bg-surface/60 p-2 rounded-lg border border-border/80">
                                <div className="text-xs font-bold text-faint flex items-center gap-1.5 border-r border-border pr-3">
                                  <Info className="w-3.5 h-3.5 text-primary-500" />
                                  アカウント ＆ 備考:
                                </div>

                                <div className="flex items-center gap-1.5 bg-surface border border-border rounded px-2 py-1">
                                  <span className="text-[11px] text-muted-strong font-bold whitespace-nowrap">Riot IGN（ゲーム内名）:</span>
                                  <input
                                    type="text"
                                    value={p.ign || ""}
                                    onChange={(e) => handleInputChange(uid, "ign", e.target.value)}
                                    onBlur={handleBlurSave}
                                    placeholder="Name#TAG"
                                    className="bg-transparent outline-none w-28 text-xs font-medium text-primary-700"
                                    title={p.ign || "未登録"}
                                  />
                                  {onSyncSinglePlayer && p.ign && p.ign.includes('#') && (
                                    <button
                                      type="button"
                                      onClick={() => onSyncSinglePlayer(p.id, p.name)}
                                      disabled={reSyncingPlayerId === p.id}
                                      className="p-1 text-muted-strong hover:text-primary-600 hover:bg-black/10 rounded transition cursor-pointer disabled:opacity-50"
                                      title="このプレイヤーのRiot情報・SoloQランクを即座に再同期"
                                    >
                                      <RefreshCw className={`w-3 h-3 ${reSyncingPlayerId === p.id ? 'animate-spin text-primary-600' : ''}`} />
                                    </button>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 bg-surface border border-border rounded px-2 py-1">
                                  <span className="text-[11px] text-muted-strong font-bold">Discord ID:</span>
                                  <input
                                    type="text"
                                    value={p.discord_id}
                                    onChange={(e) => handleInputChange(uid, "discord_id", e.target.value)}
                                    onBlur={handleBlurSave}
                                    className="bg-transparent outline-none w-36 text-xs font-mono text-muted-strong"
                                    title={p.discord_id}
                                  />
                                </div>

                                <div className="flex items-center gap-1.5 bg-surface border border-border rounded px-2 py-1 flex-1 min-w-[200px]">
                                  <span className="text-[11px] text-muted-strong font-bold shrink-0">備考:</span>
                                  <input
                                    type="text"
                                    value={p.metadata?.notes || ""}
                                    onChange={(e) => handleInputChange(uid, "notes", e.target.value)}
                                    onBlur={handleBlurSave}
                                    placeholder="備考メモを入力"
                                    className="bg-transparent outline-none w-full text-xs text-foreground-soft"
                                  />
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                      );
                    })}
                    
                    {playerCount === 0 && !loading && (
                      <tr>
                        <td colSpan={8} className="px-6 py-12 text-center text-muted-strong">
                          プレイヤーが登録されていません。Discord & Riot同期を実行して登録してください。
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
  );
}
