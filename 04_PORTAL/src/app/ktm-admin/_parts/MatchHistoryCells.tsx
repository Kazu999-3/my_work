'use client';

import { useState } from 'react';
import { getSummonerSpellIcon } from '../../../lib/ddragonClient';
import type { MmrBreakdown } from '../../../lib/mmr';
import MatchItemSlots from './MatchItemSlots';

export function formatMmrBreakdown(b?: MmrBreakdown | null, delta?: number): string {
  if (!b) return delta !== undefined ? `MMR変動: ${delta > 0 ? '+' : ''}${delta}` : '';
  if ((b as any).isExhibition) return 'お祭りカスタム（戦績対象外）: 変動0';
  if ((b as any).note) return (b as any).note;

  const parts: string[] = [];
  if (b.base !== undefined) {
    if (b.base > 0) parts.push(`勝利+${b.base}`);
    else if (b.base < 0) parts.push(`敗北${b.base}`);
    else parts.push('ベース0');
  }
  if (b.elo) {
    parts.push(`${b.elo > 0 ? '格上補正+' : '格下補正'}${b.elo}`);
  }
  if (b.wrAdjust) {
    parts.push(`高勝率補正${b.wrAdjust > 0 ? '+' : ''}${b.wrAdjust}`);
  }
  if (b.kda) {
    parts.push(`KDA+${b.kda}`);
  }
  const giantKilling = b.giantKilling ?? 0; // 旧レコードには無い(2026-12-27追加)
  if (giantKilling) {
    parts.push(`格上撃破+${giantKilling}`);
  }
  if (b.dampener && b.dampener < 1.0) {
    parts.push(`対面減衰×${b.dampener}`);
  }
  if (b.placement) {
    parts.push('プレースメント×1.5');
  }
  if ((b as any).surrenderMitigated) {
    parts.push('早期投了緩和(-50%)');
  }
  parts.push(`計 ${b.final > 0 ? '+' : ''}${b.final ?? delta ?? 0}`);
  return parts.join(' / ');
}

// MMR内訳に出てきた用語だけの短い説明（スマホでも読めるよう行内展開に添える）
export function breakdownGlosses(b?: MmrBreakdown | null): string[] {
  if (!b) return [];
  const glosses: string[] = [];
  if ((b as any).isExhibition) glosses.push('お祭り＝戦績・MMRの対象外（参加試合数だけ数えます）');
  if (b.elo > 0) glosses.push('格上補正＝対面相手のMMRが自分より高かった分の調整（勝ち幅が増え、負け幅が減ります）');
  if (b.elo < 0) glosses.push('格下補正＝対面相手のMMRが自分より低かった分の調整（勝ち幅が減り、負け幅が増えます）');
  if (b.wrAdjust) glosses.push('高勝率補正＝勝率60%超の人のMMRが膨らみすぎないよう抑えるマイナス補正');
  if (b.kda) glosses.push('KDA加点＝同じロールの基準よりKDA（キル＋アシスト÷デス、デス0は（キル＋アシスト）×1.2）が高かった分の加点');
  if ((b.giantKilling ?? 0) > 0) glosses.push('格上撃破＝対面が自分よりMMR200以上高く、勝利または高KDAだった場合の快挙ボーナス（+2〜+6）');
  if (b.dampener && b.dampener < 1.0) glosses.push('対面減衰＝同じ相手との対戦回数が多いときに変動を抑える係数（現在は廃止され、過去の試合の内訳にだけ残ります）');
  if (b.placement) glosses.push('プレースメント＝そのレーンでの試合数が5未満のため、適正レートへ早く寄せるよう変動を1.5倍にしています');
  if ((b as any).surrenderMitigated) glosses.push('早期投了緩和＝18分未満で終わった試合のため、敗北側のMMR減少を半減しています');
  return glosses;
}

// MMR変動値。ホバーのツールチップに加え、タップ/クリックで内訳を行内に展開する（スマホ対応。2026-12-27）
export function MmrDeltaCell({ breakdown, delta }: { breakdown?: MmrBreakdown | null; delta: number }) {
  const [open, setOpen] = useState(false);
  const text = formatMmrBreakdown(breakdown, delta);
  return (
    <>
      <button
        type="button"
        title={text}
        aria-expanded={open}
        aria-label={`MMR変動 ${delta > 0 ? '+' : ''}${delta}。タップで内訳を表示`}
        onClick={() => setOpen((v) => !v)}
        className={`min-w-10 sm:min-w-12 min-h-[40px] px-1 text-right font-black font-mono text-xs sm:text-sm shrink-0 cursor-pointer rounded-lg hover:bg-black/5 ${delta > 0 ? 'text-success-700' : delta < 0 ? 'text-danger-700' : 'text-muted-strong'}`}
      >
        {delta > 0 ? '+' : ''}{delta}
        <span aria-hidden="true" className="block text-[9px] font-bold text-faint leading-none">{open ? '▲ 内訳' : '▼ 内訳'}</span>
      </button>
      {open && text && (
        <div className="basis-full w-full text-[11px] font-bold text-foreground-subtle bg-surface-subtle border border-border/60 rounded-lg px-2.5 py-1.5 space-y-1">
          <div>MMR内訳: {text}</div>
          {breakdownGlosses(breakdown).map((g) => (
            <div key={g} className="font-medium text-muted-strong">※ {g}</div>
          ))}
        </div>
      )}
    </>
  );
}

export function DamageBar({ damage, maxDamage, team }: { damage?: number; maxDamage: number; team: 'BLUE' | 'RED' }) {
  const dmg = Number(damage) || 0;
  if (dmg <= 0 || maxDamage <= 0) return null;
  const pct = Math.min(100, Math.round((dmg / maxDamage) * 100));
  const isBlue = team === 'BLUE';

  return (
    <div className="flex flex-col items-end gap-0.5 min-w-[55px] sm:min-w-[75px] shrink-0" title={`与ダメージ: ${dmg.toLocaleString()}`}>
      <div className="text-[10px] font-mono font-bold text-foreground-subtle flex items-center gap-1">
        <span>{(dmg / 1000).toFixed(1)}k</span>
      </div>
      <div className="w-full h-1.5 bg-black/30 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${isBlue ? 'bg-secondary-500' : 'bg-danger-500'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

// サモナースペルID→日本語名（ddragonClient の SPELL_ID_TO_NAME に対応する範囲）
const SUMMONER_SPELL_NAMES: Record<number, string> = {
  1: 'クレンズ',
  3: 'イグゾースト',
  4: 'フラッシュ',
  6: 'ゴースト',
  7: 'ヒール',
  11: 'スマイト',
  12: 'テレポート',
  13: 'クラリティ',
  14: 'イグナイト',
  21: 'バリア',
  32: 'マーク',
};

export function SummonerSpells({ spells }: { spells?: number[] }) {
  if (!spells || spells.length === 0 || spells.every(s => !s || s <= 0)) return null;
  return (
    <div className="flex flex-col gap-0.5 shrink-0">
      {spells.slice(0, 2).map((spellId, i) => {
        const icon = getSummonerSpellIcon(spellId);
        const name = SUMMONER_SPELL_NAMES[spellId] || (spellId > 0 ? `サモナースペル（ID: ${spellId}）` : 'サモナースペルなし');
        if (!icon) return <div key={i} title={name} aria-label={name} role="img" className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded bg-black/30 border border-border/30" />;
        return (
          <img key={i} src={icon} alt={name} title={name} className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded object-cover border border-black/40 shadow-2xs" />
        );
      })}
    </div>
  );
}

// アイテムアイコン群に名称を付けるラッパー。
// アイコン自体は _parts/MatchItemSlots が描画するため、ここでは取得済みの
// アイテム名一覧を title / aria-label として添える（名称が取れないIDはID表記）。
export function ItemSlotsWithNames({ items, itemNames }: { items?: number[]; itemNames: Record<string, string> }) {
  if (!items || items.length === 0 || items.every((id) => !id || id <= 0)) return null;
  const names = items
    .filter((id) => id && id > 0)
    .map((id) => itemNames[String(id)] || `アイテム（ID: ${id}）`);
  const label = `アイテム: ${names.join(' / ')}`;
  return (
    <div title={label} aria-label={label} role="img" className="shrink-0">
      <MatchItemSlots items={items} />
    </div>
  );
}
