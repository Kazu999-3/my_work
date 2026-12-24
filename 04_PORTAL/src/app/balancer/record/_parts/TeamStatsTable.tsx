'use client';

import { useMemo, useState } from 'react';
import Image from 'next/image';
import { getChampIcon } from '../../../../lib/ddragonClient';
import { ROLES, type PlayerStat, type PlayerPoolItem, type ChampionItem, type Role } from './types';

interface TeamStatsTableProps {
  team: 'BLUE' | 'RED';
  indices: number[];
  stats: PlayerStat[];
  playersPool: PlayerPoolItem[];
  championsList: ChampionItem[];
  onStatChange: (index: number, field: keyof PlayerStat, value: string) => void;
  onOpenChampSelector: (team: 'BLUE' | 'RED', role: Role, slotIndex: number) => void;
}

/** OCRで反映された項目の色付け（保存前に目視確認してもらうための印） */
const OCR_FILLED_CLASS = 'bg-amber-100 dark:bg-amber-950/40 border-amber-400 dark:border-amber-500';

/**
 * プレイヤー選択（検索付きコンボボックス）。
 * 候補は「いま入力されている参加者（チーム分けの10名）」を先に、その後に名簿の残りを表示する。
 * 既に他の枠で選択済みの人は候補に「選択済み」と出し、選ぶと重複警告が出る。
 */
function PlayerNameCombobox({
  value,
  playersPool,
  participantNames,
  selectedNames,
  isOcrFilled,
  isDuplicate,
  focusBorder,
  onChange,
}: {
  value: string;
  playersPool: PlayerPoolItem[];
  participantNames: string[];
  selectedNames: Set<string>;
  isOcrFilled: boolean;
  isDuplicate: boolean;
  focusBorder: string;
  onChange: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);

  const candidates = useMemo(() => {
    const participantSet = new Set(participantNames);
    const participants = participantNames
      .map((name) => playersPool.find((p) => p.name === name) || { name })
      .filter((p, i, arr) => arr.findIndex((x) => x.name === p.name) === i);
    const rest = playersPool.filter((p) => !participantSet.has(p.name));
    const ordered = [
      ...participants.map((p) => ({ ...p, isParticipant: true })),
      ...rest.map((p) => ({ ...p, isParticipant: false })),
    ];
    // フォーカス直後（検索語=現在の名前）は絞り込まず、参加者優先の全候補を出す
    const rawQ = (query ?? '').trim().toLowerCase();
    const q = rawQ === value.trim().toLowerCase() ? '' : rawQ;
    const poolNames = new Set(playersPool.map((p) => p.name));
    const filtered = q
      ? ordered.filter(
          (p) =>
            // 入力途中の文字列そのもの（名簿外）は候補に出さない
            !(p.name.toLowerCase() === q && !poolNames.has(p.name)) &&
            (p.name.toLowerCase().includes(q) || (p.ign || '').toLowerCase().includes(q))
        )
      : ordered;
    return filtered.slice(0, 30);
  }, [playersPool, participantNames, query, value]);

  return (
    <div className="relative w-36 shrink-0">
      <input
        type="text"
        value={query ?? value}
        placeholder="プレイヤー検索..."
        aria-label="プレイヤー名（検索して選択）"
        title={isOcrFilled ? 'OCRで反映された項目です。保存前に確認してください' : undefined}
        onFocus={() => {
          setOpen(true);
          setQuery(value);
        }}
        onBlur={() => {
          // 候補クリック（onMouseDown）を先に処理させるため少し遅らせて閉じる
          setTimeout(() => {
            setOpen(false);
            setQuery(null);
          }, 150);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          onChange(e.target.value);
        }}
        className={`w-full border rounded px-2 py-1.5 min-h-[44px] text-foreground outline-none ${focusBorder} text-sm ${
          isDuplicate
            ? 'bg-danger-100 dark:bg-danger-950/40 border-danger-500'
            : isOcrFilled
              ? OCR_FILLED_CLASS
              : 'bg-surface border-border'
        }`}
      />
      {open && candidates.length > 0 && (
        <ul className="absolute z-20 left-0 top-full mt-1 w-56 max-h-64 overflow-y-auto bg-surface border border-border rounded-lg shadow-xl py-1">
          {candidates.map((p) => {
            const alreadySelected = selectedNames.has(p.name) && p.name !== value;
            return (
              <li key={p.name}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChange(p.name);
                    setQuery(null);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 min-h-[44px] text-sm flex items-center gap-1.5 cursor-pointer hover:bg-surface-hover ${
                    alreadySelected ? 'text-danger-600' : 'text-foreground'
                  }`}
                >
                  <span className="truncate">{p.name}</span>
                  {p.isParticipant && (
                    <span className="text-[9px] font-black px-1 py-0.5 rounded bg-success-100 text-success-700 border border-success-edge-soft shrink-0">
                      参加者
                    </span>
                  )}
                  {alreadySelected && (
                    <span className="text-[9px] font-black px-1 py-0.5 rounded bg-danger-100 text-danger-700 border border-danger-edge shrink-0">
                      ⚠️ 選択済み
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function TeamStatsTable({
  team,
  indices,
  stats,
  playersPool,
  championsList,
  onStatChange,
  onOpenChampSelector,
}: TeamStatsTableProps) {
  const isBlue = team === 'BLUE';
  const titleColor = isBlue ? 'text-secondary-700' : 'text-danger-700';
  const focusBorder = isBlue ? 'focus:border-secondary-edge-strong' : 'focus:border-danger-edge-strong';
  const hoverBorder = isBlue ? 'hover:border-secondary-edge-strong' : 'hover:border-danger-edge-strong';

  // 参加者優先表示用: いま10枠に入力されている名前（チーム分けの編成）
  const participantNames = stats.map((s) => s.name?.trim()).filter(Boolean) as string[];
  const selectedNames = new Set(participantNames);
  const nameCounts = new Map<string, number>();
  participantNames.forEach((n) => nameCounts.set(n, (nameCounts.get(n) || 0) + 1));

  return (
    <div>
      <h4 className={`font-bold ${titleColor} mb-4 text-xl tracking-wider`}>
        {isBlue ? '🟦 BLUEチーム' : '🟥 REDチーム'}
      </h4>
      <div className="space-y-3">
        {indices.map((index) => {
          const s = stats[index];
          if (!s) return null;
          const uid = `${team}-slot-${index}`;
          const ocrFields = new Set(s.ocr_filled_fields || []);
          const isDuplicate = Boolean(s.name?.trim()) && (nameCounts.get(s.name.trim()) || 0) > 1;

          const kdaInput = (
            field: 'kills' | 'deaths' | 'assists',
            label: string,
            labelClass: string,
            inputClass: string
          ) => (
            <label className="flex flex-col items-center gap-0.5">
              <span className={`text-[9px] font-bold ${labelClass}`}>{label}</span>
              <input
                type="number"
                min={0}
                value={s[field]}
                onChange={(e) => onStatChange(index, field, e.target.value)}
                className={`w-14 border text-center rounded py-1 min-h-[44px] text-sm placeholder:text-[10px] placeholder:text-faint ${inputClass} ${
                  ocrFields.has(field) ? OCR_FILLED_CLASS : ''
                }`}
                placeholder="未入力"
                title={
                  ocrFields.has(field)
                    ? 'OCRで反映された項目です。保存前に確認してください（空欄のまま保存すると0になります）'
                    : '空欄のまま保存すると0になります'
                }
              />
            </label>
          );

          return (
            <div key={uid} className="flex flex-col bg-surface/70 p-3 rounded-lg border border-border gap-2">
              <div className="flex flex-wrap items-center gap-2 w-full">
                {/* ロール選択 */}
                <select
                  value={s.currentRole}
                  onChange={(e) => onStatChange(index, 'currentRole', e.target.value)}
                  className={`w-16 bg-surface border border-border rounded px-1.5 py-1 min-h-[44px] text-foreground outline-none ${focusBorder} text-xs font-bold`}
                  aria-label="ロール"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>

                {/* プレイヤー名選択（検索付き・参加者優先・重複警告） */}
                <PlayerNameCombobox
                  value={s.name}
                  playersPool={playersPool}
                  participantNames={participantNames}
                  selectedNames={selectedNames}
                  isOcrFilled={ocrFields.has('name')}
                  isDuplicate={isDuplicate}
                  focusBorder={focusBorder}
                  onChange={(name) => onStatChange(index, 'name', name)}
                />

                {/* チャンピオン選択ボタン */}
                <button
                  onClick={() => onOpenChampSelector(team, s.currentRole, index)}
                  type="button"
                  title={ocrFields.has('champion_name') ? 'OCRで反映された項目です。保存前に確認してください' : undefined}
                  className={`w-32 border ${hoverBorder} rounded px-2 py-1.5 min-h-[44px] text-muted-strong hover:text-foreground text-xs flex items-center justify-between gap-1 transition shrink-0 cursor-pointer ${
                    ocrFields.has('champion_name') ? OCR_FILLED_CLASS : 'bg-surface border-border'
                  }`}
                >
                  <span className="truncate">
                    {s.champion_name
                      ? championsList.find((c) => c.id === s.champion_name)?.name || 'チャンプ'
                      : 'チャンプ選択'}
                  </span>
                  {s.champion_name && (
                    <Image
                      src={getChampIcon(s.champion_name)}
                      width={20}
                      height={20}
                      className="w-5 h-5 rounded-full border border-border shrink-0 object-cover"
                      alt={s.champion_name}
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  )}
                </button>

                {/* KDA & ペンタキル入力（K/D/Aは空欄=未入力。保存時は0） */}
                <div className="flex-1 min-w-0 flex flex-wrap gap-1.5 justify-end items-end">
                  {kdaInput('kills', 'キル', 'text-muted-strong', 'bg-surface border-border text-foreground')}
                  <span className="text-muted-strong pb-1.5 text-xs">/</span>
                  {kdaInput('deaths', 'デス', 'text-danger-600', 'bg-surface border-danger-edge-soft text-danger-700')}
                  <span className="text-muted-strong pb-1.5 text-xs">/</span>
                  {kdaInput('assists', 'アシスト', 'text-muted-strong', 'bg-surface border-border text-foreground')}
                  <button
                    type="button"
                    onClick={() => {
                      const cur = s.penta_kills || 0;
                      const next = cur >= 2 ? 0 : cur + 1;
                      onStatChange(index, 'penta_kills', String(next));
                    }}
                    className={`ml-1 px-2 py-1 min-h-[44px] rounded text-[11px] font-bold transition flex items-center gap-1 cursor-pointer ${
                      (s.penta_kills || 0) > 0
                        ? 'bg-amber-500 text-white shadow-md shadow-amber-500/30'
                        : 'bg-black/5 text-muted-strong hover:text-foreground border border-border'
                    }`}
                    title="ペンタキル達成回数（タップで0→1→2と切り替え・ジャックポット総取り対象）"
                  >
                    💎 ペンタ:{(s.penta_kills || 0) > 0 ? `${s.penta_kills}` : '0'}
                  </button>
                </div>
              </div>
              {s.name?.trim() && playersPool.length > 0 && !playersPool.some((p) => p.name === s.name.trim()) && (
                <p className="text-xs font-bold text-amber-700 dark:text-amber-400">
                  ⚠️ 「{s.name.trim()}」は名簿にない名前です。候補から選択してください。
                </p>
              )}
              {isDuplicate && (
                <p className="text-xs font-bold text-danger-600 dark:text-danger-400">
                  ⚠️ 「{s.name.trim()}」が他の枠と重複しています。10人全員別のプレイヤーを選択してください。
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
