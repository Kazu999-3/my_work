'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import Image from 'next/image';
import { getChampIcon } from '@/lib/ddragonClient';
import championsSummary from '@/data/champions_summary.json';

// チャンピオン選択（旧ポータル components/ChampSelect の移植）。2026-10-04
// 旧版は173体を手書きした一覧(championConstants.ts)を使っており、ウーコンが "Wukong"
// （DDragonの正式IDは MonkeyKing）になっていてアイコンが出なかった。05では辞典トップと同じ
// champions_summary.json（DDragon由来の173体）から作る。

interface ChampEntry { id: string; ja: string; primaryRole: string }

// SPEC 66-97: ひらがな入力でも探せるよう、照合前にカタカナへ寄せる。
// 「リー シン」「りーしん」でも「リー・シン」に当たるよう、区切り記号と空白も落とす。
const normalizeForSearch = (s: string): string =>
  (s || '')
    .replace(/[\u3041-\u3096]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60))
    .replace(/[・\s-]/g, '')
    .toLowerCase();

const CHAMPIONS: ChampEntry[] = (championsSummary as any[])
  .map((c) => ({
    id: String(c.id),
    ja: String(c.jpName || c.name || c.id),
    // roles の先頭が本職（主）レーン（TOP / JG / MID / BOT / SUP）
    primaryRole: String((Array.isArray(c.roles) && c.roles[0]) || ''),
  }))
  .sort((a, b) => a.ja.localeCompare(b.ja, 'ja'));
const BY_ID = new Map(CHAMPIONS.map((c) => [c.id, c]));

/**
 * SPEC 72-78: チャンピオンの本職（主）レーンをコーチのレーンキー
 * （TOP / JUNGLE / MID / ADC / SUP）で返す。分からない場合は null。
 * 表示の初期値を決めるためだけに使い、保存値・判定には使わない。
 */
export function getPrimaryLaneKey(championId?: string | null): string | null {
  const role = BY_ID.get(String(championId || ''))?.primaryRole.toUpperCase();
  if (!role) return null;
  if (role === 'JG' || role === 'JUNGLE') return 'JUNGLE';
  if (role === 'BOT' || role === 'BOTTOM' || role === 'ADC') return 'ADC';
  if (role === 'SUP' || role === 'SUPPORT' || role === 'UTILITY') return 'SUP';
  if (role === 'TOP' || role === 'MID' || role === 'MIDDLE') return role === 'MIDDLE' ? 'MID' : role;
  return null;
}

interface ChampSelectProps {
  value: string;
  onChange: (value: string) => void;
  /** 複数選択モード用: リストからクリック選択された時に呼ばれる */
  onSelect?: (value: string) => void;
  placeholder?: string;
  className?: string;
  /** SPEC 72-98: 自キャラ／相手の取り違え防止に、入力欄の役割を読み上げ・識別できるようにする */
  ariaLabel?: string;
}

export default function ChampSelect({ value, onChange, onSelect, placeholder = 'チャンピオン名', className = '', ariaLabel }: ChampSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) setSearchTerm(BY_ID.get(value || '')?.ja || value || '');
  }, [value, isOpen]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) setIsOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filtered = useMemo(() => {
    const term = normalizeForSearch(searchTerm);
    if (!term) return CHAMPIONS;
    return CHAMPIONS.filter(
      (c) => normalizeForSearch(c.id).includes(term) || normalizeForSearch(c.ja).includes(term),
    );
  }, [searchTerm]);

  const handleSelect = (id: string) => {
    if (onSelect) {
      onSelect(id);
      setSearchTerm('');
      onChange('');
    } else {
      setSearchTerm(BY_ID.get(id)?.ja || id);
      onChange(id);
    }
    setIsOpen(false);
  };

  return (
    <div ref={wrapperRef} className="relative w-full">
      <input
        type="text"
        value={searchTerm}
        onChange={(e) => {
          // SPEC 66-97: 入力途中では確定しない。候補を選んだとき（handleSelect）だけ
          // onChange / onSelect を呼ぶ。選ばずに閉じると表示は現在の選択に戻る。
          setSearchTerm(e.target.value);
          setIsOpen(true);
        }}
        onFocus={(e) => {
          setIsOpen(true);
          // 今の名前を全選択しておくと、そのまま打てば新しい検索語に置き換わる
          e.currentTarget.select();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setIsOpen(false);
        }}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        className={`w-full min-w-0 bg-zinc-950 border border-zinc-800 focus:border-amber-500/60 rounded-xl p-3 text-zinc-100 placeholder-zinc-500 outline-none transition-colors ${className}`}
      />
      {isOpen && filtered.length === 0 && (
        <div className="absolute z-50 w-full mt-2 bg-zinc-900 border border-zinc-700 rounded-xl shadow-xl p-3 text-xs text-zinc-300">
          <p className="font-bold text-zinc-100">見つかりません</p>
          <p className="text-zinc-400 mt-0.5">
            「{searchTerm}」に合うチャンピオンはいません。名前の一部だけ、またはひらがな・カタカナで試してください。
          </p>
        </div>
      )}
      {isOpen && filtered.length > 0 && (
        <div className="absolute z-50 w-full mt-2 bg-zinc-900 border border-zinc-700 rounded-xl shadow-xl max-h-60 overflow-y-auto">
          {filtered.map((c) => (
            <div
              key={c.id}
              className="flex items-center gap-3 p-2.5 hover:bg-zinc-800 cursor-pointer border-b border-zinc-800 last:border-none"
              onClick={() => handleSelect(c.id)}
            >
              <Image src={getChampIcon(c.id)} alt={c.id} width={32} height={32} className="w-8 h-8 rounded-full border border-zinc-700" />
              <div className="flex flex-col">
                <span className="font-bold text-sm text-zinc-100">{c.ja}</span>
                <span className="text-[10px] text-zinc-500 font-mono">{c.id}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
