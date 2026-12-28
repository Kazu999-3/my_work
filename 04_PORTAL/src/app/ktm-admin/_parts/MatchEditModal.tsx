'use client';

import type React from 'react';
import { Edit, GripVertical, RefreshCw } from 'lucide-react';
import ChampionIcon from '../../../components/ChampionIcon';
import { isEventMatch } from '../../../lib/matchType';
import type { Match } from './types';

const ROLES = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];

interface MatchEditModalProps {
  editingMatch: Match;
  setEditingMatch: React.Dispatch<React.SetStateAction<Match | null>>;
  tapSwapIndex: number | null;
  draggedParticipantIndex: number | null;
  setDraggedParticipantIndex: React.Dispatch<React.SetStateAction<number | null>>;
  playersPool: { name: string }[];
  championsList: { id: string; name: string }[];
  saving: boolean;
  onDragStart: (e: React.DragEvent, idx: number) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent, idx: number) => void;
  onTapSwap: (idx: number) => void;
  onParticipantChange: (idx: number, field: string, value: any) => void;
  onOpenChampSelector: (idxStr: string) => void;
  onSave: () => void;
}

export default function MatchEditModal({
  editingMatch,
  setEditingMatch,
  tapSwapIndex,
  draggedParticipantIndex,
  setDraggedParticipantIndex,
  playersPool,
  championsList,
  saving,
  onDragStart,
  onDragOver,
  onDrop,
  onTapSwap,
  onParticipantChange,
  onOpenChampSelector,
  onSave,
}: MatchEditModalProps) {
  const renderTeamColumn = (team: 'BLUE' | 'RED') => {
    const isBlue = team === 'BLUE';
    const indices: number[] = [];
    const used = new Set<number>();
    ROLES.forEach((r) => {
      const found = editingMatch.participants.findIndex(
        (p, i) => p.team === team && p.role === r && !used.has(i)
      );
      if (found !== -1) {
        indices.push(found);
        used.add(found);
      }
    });
    editingMatch.participants.forEach((p, i) => {
      if (p.team === team && !used.has(i)) {
        indices.push(i);
        used.add(i);
      }
    });

    return (
      <div>
        <h4 className={`font-bold mb-3 text-lg tracking-wider ${isBlue ? 'text-secondary-400' : 'text-danger-400'}`}>
          {isBlue ? '🟦 BLUE TEAM' : '🟥 RED TEAM'}
        </h4>
        <div className="space-y-3">
          {indices.map((idx) => {
            const p = editingMatch.participants[idx];
            const role = p.role;
            const isDragging = draggedParticipantIndex === idx;
            const isTapSelected = tapSwapIndex === idx;
            return (
              <div
                key={`edit-${team}-${idx}`}
                onDragOver={onDragOver}
                onDrop={(e) => onDrop(e, idx)}
                onDragEnd={() => setDraggedParticipantIndex(null)}
                className={`flex flex-wrap items-center gap-2 bg-black/5 p-3 rounded-lg border border-border hover:bg-black/8 hover:border-border transition-all ${
                  isDragging
                    ? `opacity-40 border-dashed ${isBlue ? 'border-primary-edge-strong' : 'border-danger-edge-strong'} bg-surface`
                    : isTapSelected
                    ? 'ring-2 ring-primary-500 border-primary-edge-strong'
                    : ''
                }`}
              >
                <button
                  type="button"
                  draggable
                  onDragStart={(e) => onDragStart(e, idx)}
                  onDragEnd={() => setDraggedParticipantIndex(null)}
                  onClick={() => onTapSwap(idx)}
                  title="押してから、入れ替えたい相手の ⠿ を押すと入れ替わります（同じチーム内）"
                  className={`p-1 -m-1 rounded transition shrink-0 cursor-grab active:cursor-grabbing ${
                    isTapSelected ? 'bg-primary-500 text-white' : 'text-muted-strong hover:text-foreground-subtle hover:bg-black/10'
                  }`}
                >
                  <GripVertical className="h-5 w-5" />
                </button>
                <div className="w-8 text-center font-bold text-muted-strong text-xs">{role}</div>
                <select
                  value={p.player_name}
                  onChange={(e) => onParticipantChange(idx, 'player_name', e.target.value)}
                  onDragStart={(e) => e.stopPropagation()}
                  className={`flex-1 min-w-0 bg-surface border border-border rounded px-2 py-1 text-foreground outline-none text-xs ${
                    isBlue ? 'focus:border-secondary-edge-strong' : 'focus:border-danger-edge-strong'
                  }`}
                >
                  <option value="">選択...</option>
                  {p.player_name && !playersPool.some((pl) => pl.name === p.player_name) && (
                    <option value={p.player_name}>{p.player_name} (未登録)</option>
                  )}
                  {playersPool.map((pl) => (
                    <option key={pl.name} value={pl.name}>
                      {pl.name}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => onOpenChampSelector(idx.toString())}
                  onDragStart={(e) => e.stopPropagation()}
                  type="button"
                  className={`w-28 bg-surface border border-border rounded px-1.5 py-1 text-foreground-subtle hover:text-foreground text-xs flex items-center justify-between gap-1 transition shrink-0 ${
                    isBlue ? 'hover:border-secondary-edge-strong' : 'hover:border-danger-edge-strong'
                  }`}
                >
                  <span className="truncate">
                    {p.champion_name ? championsList.find((c) => c.id === p.champion_name)?.name || 'チャンプ' : '選択'}
                  </span>
                  {p.champion_name && (
                    <ChampionIcon
                      champId={p.champion_name}
                      champName={p.champion_name}
                      className="w-4 h-4 rounded-full border border-border shrink-0"
                    />
                  )}
                </button>
                {/* 2段目: K/D/A（1行に詰めると枠からはみ出していた。2026-10-18） */}
                <div className="basis-full flex flex-wrap gap-1 justify-end items-center" onDragStart={(e) => e.stopPropagation()}>
                  <input
                    type="number"
                    value={p.kills ?? ''}
                    onChange={(e) => onParticipantChange(idx, 'kills', e.target.value)}
                    className="w-10 bg-surface border border-border text-foreground text-center rounded text-xs py-0.5"
                    placeholder="K"
                  />
                  <span className="text-muted-strong text-xs self-center">/</span>
                  <input
                    type="number"
                    value={p.deaths ?? ''}
                    onChange={(e) => onParticipantChange(idx, 'deaths', e.target.value)}
                    className="w-10 bg-surface border border-danger-edge-soft text-danger-700 text-center rounded text-xs py-0.5"
                    placeholder="D"
                  />
                  <span className="text-muted-strong text-xs self-center">/</span>
                  <input
                    type="number"
                    value={p.assists ?? ''}
                    onChange={(e) => onParticipantChange(idx, 'assists', e.target.value)}
                    className="w-10 bg-surface border border-border text-foreground text-center rounded text-xs py-0.5"
                    placeholder="A"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
      <div className="bg-surface border border-border rounded-2xl w-full max-w-4xl p-6 shadow-2xl my-8 animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between border-b border-border pb-4 mb-6">
          <h3 className="text-xl font-bold text-foreground flex items-center gap-2">
            <Edit className="h-5 w-5 text-primary-700" />
            試合履歴の編集 (Match #{editingMatch.id})
          </h3>
          <button
            onClick={() => setEditingMatch(null)}
            className="text-faint hover:text-foreground bg-black/5 px-3 py-1.5 rounded-lg border border-border transition text-sm"
          >
            キャンセル
          </button>
        </div>

        <p className="text-xs text-muted-strong -mt-3 mb-4">
          {tapSwapIndex === null
            ? '入れ替え: ⠿ を押してから、入れ替えたい相手の ⠿ を押します（同じチーム内。ドラッグでも可）'
            : '入れ替える相手の ⠿ を押してください（同じ ⠿ をもう一度押すと取り消し）'}
        </p>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-6">
          {renderTeamColumn('BLUE')}
          {renderTeamColumn('RED')}
        </div>

        {/* 勝敗選択と保存 */}
        <div className="border-t border-border pt-6 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 bg-black/5 p-2 rounded-lg border border-border">
            <div className="flex items-center gap-2">
              <span className="font-bold text-muted-strong px-2 text-sm">勝利チーム:</span>
              <button
                onClick={() => setEditingMatch((prev) => (prev ? { ...prev, winning_team: 'BLUE' } : null))}
                type="button"
                className={`px-4 sm:px-6 py-2 rounded-lg font-bold transition text-xs ${
                  editingMatch.winning_team === 'BLUE'
                    ? 'bg-secondary-600 text-white shadow-[0_0_15px_rgba(37,99,235,0.4)]'
                    : 'bg-surface text-muted-strong border border-border hover:bg-black/5'
                }`}
              >
                BLUE WIN
              </button>
              <button
                onClick={() => setEditingMatch((prev) => (prev ? { ...prev, winning_team: 'RED' } : null))}
                type="button"
                className={`px-4 sm:px-6 py-2 rounded-lg font-bold transition text-xs ${
                  editingMatch.winning_team === 'RED'
                    ? 'bg-danger-600 text-white shadow-[0_0_15px_rgba(220,38,38,0.4)]'
                    : 'bg-surface text-muted-strong border border-border hover:bg-black/5'
                }`}
              >
                RED WIN
              </button>
            </div>

            <div className="h-5 w-px bg-border hidden sm:block" />

            <div className="flex items-center gap-2">
              <span className="font-bold text-muted-strong px-2 text-sm">種別:</span>
              <button
                onClick={() =>
                  setEditingMatch((prev) =>
                    prev
                      ? { ...prev, match_type: 'NORMAL', riot_match_id: prev.riot_match_id === 'EXHIBITION' ? null : prev.riot_match_id }
                      : null
                  )
                }
                type="button"
                className={`px-3 py-2 rounded-lg font-bold transition text-xs ${
                  !isEventMatch(editingMatch)
                    ? 'bg-primary-600 text-white shadow-[0_0_12px_rgba(16,185,129,0.3)]'
                    : 'bg-surface text-muted-strong border border-border hover:bg-black/5'
                }`}
              >
                ⚔️ 公式戦
              </button>
              <button
                onClick={() =>
                  setEditingMatch((prev) => (prev ? { ...prev, match_type: 'EVENT', riot_match_id: 'EXHIBITION' } : null))
                }
                type="button"
                className={`px-3 py-2 rounded-lg font-bold transition text-xs ${
                  isEventMatch(editingMatch)
                    ? 'bg-amber-600 text-white shadow-[0_0_12px_rgba(217,119,6,0.3)]'
                    : 'bg-surface text-muted-strong border border-border hover:bg-black/5'
                }`}
              >
                🎪 お祭りカスタム（戦績対象外）
              </button>
            </div>
          </div>

          <div className="flex gap-3">
            <button
              onClick={() => setEditingMatch(null)}
              type="button"
              className="px-6 py-2.5 rounded-xl font-bold bg-black/5 hover:bg-black/8 border border-border text-foreground-subtle transition text-sm"
            >
              キャンセル
            </button>
            <button
              onClick={onSave}
              disabled={saving}
              type="button"
              className="px-8 py-2.5 rounded-xl font-black bg-gradient-to-r from-success-500 to-secondary-600 hover:from-success-400 hover:to-secondary-500 text-white transition shadow-xl shadow-success-900/20 text-sm flex items-center gap-2"
            >
              {saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : null}
              変更を保存
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
