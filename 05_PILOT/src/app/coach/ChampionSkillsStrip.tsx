'use client';

import React, { useEffect, useState } from 'react';
import { Sparkles, ChevronDown, ChevronUp, AlertTriangle, RefreshCw } from 'lucide-react';
import { formatChampId, getLatestPatch, DDRAGON_FALLBACK_PATCH } from '@/lib/ddragonClient';
import { getChampionJaName } from '@/app/_champions/champDisplayHelper';

interface SkillEntry {
  key: 'P' | 'Q' | 'W' | 'E' | 'R';
  name: string;
  cooldown: string;
  cost: string;
  description: string;
  iconUrl: string;
}

const stripHtml = (raw: string) =>
  (raw || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export default function ChampionSkillsStrip({
  championId,
  label = '対面スキル一覧',
  defaultOpen = false,
}: {
  championId: string;
  label?: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [skills, setSkills] = useState<SkillEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  // SPEC 67-95: 取得失敗を「データなし」と混同しないよう分けて表示する
  const [fetchFailed, setFetchFailed] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [selectedKey, setSelectedKey] = useState<SkillEntry['key'] | null>(null);

  useEffect(() => {
    if (!open || !championId) return;
    let cancelled = false;
    setLoading(true);
    setFetchFailed(false);
    setSkills(null);
    setSelectedKey(null);

    (async () => {
      try {
        const patch = await getLatestPatch().catch(() => DDRAGON_FALLBACK_PATCH);
        const ddId = formatChampId(championId);
        const res = await fetch(
          `https://ddragon.leagueoflegends.com/cdn/${patch}/data/ja_JP/champion/${encodeURIComponent(ddId)}.json`,
        );
        if (!res.ok) throw new Error('DDragon fetch failed');
        const json = await res.json();
        const champData = json?.data?.[ddId];
        if (!champData) throw new Error('Champion data missing');

        const list: SkillEntry[] = [];
        if (champData.passive) {
          list.push({
            key: 'P',
            name: champData.passive.name || 'パッシブ',
            cooldown: '—',
            cost: '—',
            description: stripHtml(champData.passive.description || ''),
            iconUrl: `https://ddragon.leagueoflegends.com/cdn/${patch}/img/passive/${champData.passive.image?.full || ''}`,
          });
        }
        const spellKeys: ('Q' | 'W' | 'E' | 'R')[] = ['Q', 'W', 'E', 'R'];
        (champData.spells || []).slice(0, 4).forEach((sp: any, idx: number) => {
          list.push({
            key: spellKeys[idx],
            name: sp.name || spellKeys[idx],
            cooldown: sp.cooldownBurn ? `${sp.cooldownBurn}秒` : '—',
            cost: sp.costBurn && sp.costBurn !== '0' ? `${sp.costBurn}` : 'なし',
            description: stripHtml(sp.description || ''),
            iconUrl: `https://ddragon.leagueoflegends.com/cdn/${patch}/img/spell/${sp.image?.full || ''}`,
          });
        });

        if (!cancelled) setSkills(list);
      } catch {
        if (!cancelled) {
          setSkills(null);
          setFetchFailed(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, championId, retryNonce]);

  const activeSkill = skills?.find((s) => s.key === selectedKey) || null;

  return (
    <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-3.5 shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-sky-400" />
          <span className="text-xs font-black text-white">
            {label}（{getChampionJaName(championId)} / P・Q・W・E・R）
          </span>
        </div>
        <span className="text-[11px] text-zinc-400 flex items-center gap-1">
          {open ? '閉じる' : 'スキル確認'}
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </span>
      </button>

      {open && (
        <div className="mt-3 pt-3 border-t border-zinc-800/80 space-y-2.5">
          {loading ? (
            <div className="text-xs text-zinc-400 py-2">スキルデータを取得中…</div>
          ) : fetchFailed ? (
            <div
              role="alert"
              className="px-3 py-2.5 rounded-xl bg-rose-950/60 border border-rose-700/70 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs"
            >
              <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
              <span className="text-rose-200">
                <strong className="font-black">スキルデータの取得に失敗しました。</strong>
                データが無いわけではないため、再試行してください。
              </span>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="ml-auto px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/60 text-rose-200 font-black flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                再試行
              </button>
            </div>
          ) : !skills || skills.length === 0 ? (
            <div className="text-xs text-zinc-500 py-2">スキルデータがありません（取得自体は成功しています）</div>
          ) : (
            <>
              <div className="grid grid-cols-5 gap-2">
                {skills.map((sk) => {
                  const isSelected = selectedKey === sk.key;
                  return (
                    <button
                      key={sk.key}
                      type="button"
                      onClick={() => setSelectedKey(isSelected ? null : sk.key)}
                      className={`p-2 rounded-xl border text-left transition cursor-pointer flex flex-col items-center gap-1 ${
                        isSelected
                          ? 'bg-sky-950/50 border-sky-500/70'
                          : 'bg-zinc-950/80 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      <div className="relative">
                        <img
                          src={sk.iconUrl}
                          alt={sk.name}
                          className="w-9 h-9 rounded-lg object-cover border border-zinc-700"
                        />
                        <span className="absolute -bottom-1 -right-1 px-1 rounded bg-zinc-900 border border-zinc-700 text-[9px] font-black text-sky-300">
                          {sk.key}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-zinc-200 line-clamp-1 text-center w-full">
                        {sk.name}
                      </span>
                      <span className="text-[9px] text-zinc-400 font-mono">
                        CD: {sk.cooldown}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeSkill && (
                <div className="p-3 rounded-xl bg-zinc-950 border border-sky-800/50 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-sky-300">
                      [{activeSkill.key}] {activeSkill.name}
                    </span>
                    <span className="text-[10px] text-zinc-400 font-mono">
                      CD: {activeSkill.cooldown} / コスト: {activeSkill.cost}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-300 leading-relaxed">
                    {activeSkill.description || '説明文なし'}
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
