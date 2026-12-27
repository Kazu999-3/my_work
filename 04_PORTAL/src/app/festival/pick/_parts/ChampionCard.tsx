'use client';

import { ChampionIcon } from '../../../../components/ChampionIcon';
import { REGIONS, type ChampionMeta } from '../../../../lib/championMetadata';

interface ChampionCardProps {
  meta: ChampionMeta;
  isExcluded: boolean;
  onClick: () => void;
}

export default function ChampionCard({ meta, isExcluded, onClick }: ChampionCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isExcluded}
      aria-label={
        isExcluded
          ? `${meta.name}は候補から除外中（❌）。押すと除外を解除して候補に戻します`
          : `${meta.name}を候補から除外（❌）する。選択ではなく除外です`
      }
      className={`group relative flex flex-col items-center p-1 sm:p-1.5 rounded-xl border transition-all text-center cursor-pointer select-none ${
        isExcluded
          ? 'bg-danger-500/5 border-danger-500/30 opacity-35 hover:opacity-70'
          : 'bg-surface-subtle hover:bg-surface-hover border-border/80 hover:border-primary-500/60 shadow-2xs hover:shadow-sm'
      }`}
      title={`${meta.name} (${REGIONS[meta.region]?.name || meta.region})\n${isExcluded ? '除外中（❌）です。クリックで除外を解除して候補に戻します' : 'クリックで候補から除外（❌）します（選択ではありません）'}`}
    >
      {/* アイコン枠（ChampionIcon耐障害性対応） */}
      <div className="relative w-10 h-10 sm:w-12 sm:h-12 rounded-xl overflow-hidden border border-border/80 group-hover:scale-105 transition-transform shadow-xs">
        <ChampionIcon
          champId={meta.id}
          champName={meta.name}
          className="w-full h-full object-cover"
        />

        {/* ❌ 除外オーバーレイ */}
        {isExcluded && (
          <div className="absolute inset-0 bg-danger-950/75 flex items-center justify-center animate-fade-in backdrop-blur-[1px]">
            <span className="text-danger-400 font-black text-xl sm:text-2xl drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">✕</span>
          </div>
        )}
      </div>

      {/* 名前（ダークモード超高視認性・2行折り返し表示で文字切れ防止） */}
      <span
        className={`mt-1 text-[9px] sm:text-[10px] font-black leading-tight break-words line-clamp-2 w-full min-h-[1.75rem] px-0.5 tracking-tight flex items-center justify-center ${
          isExcluded
            ? 'line-through text-faint'
            : 'text-foreground dark:text-zinc-100 group-hover:text-primary-500 dark:group-hover:text-amber-300 drop-shadow-[0_1px_1px_rgba(0,0,0,0.5)]'
        }`}
      >
        {meta.name}
      </span>
      {/* 押す前に分かる操作表示：クリックは選択ではなく除外（❌） */}
      <span
        aria-hidden="true"
        className={`mt-0.5 text-[8px] font-black leading-tight break-words w-full ${
          isExcluded ? 'text-danger-500' : 'text-muted-strong'
        }`}
      >
        {isExcluded ? '除外中❌ 押すと戻る' : '押すと除外❌'}
      </span>
    </button>
  );
}
