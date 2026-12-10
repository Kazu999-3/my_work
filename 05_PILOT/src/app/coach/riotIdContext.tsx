'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';

// コーチ画面の全タブで共有する「自分のRiot ID」（2026-10-04）。
// 以前は各タブが別々に入力欄を持ち、どのタブで入力しても同じ保存場所(coach_riot_id)を上書きしていた。
// そのため偵察タブで他人のIDを調べると自分のIDが置き換わっていた。
// ここは画面上部の欄だけが書き換え、各タブでの一時的な書き換えはそのタブの中だけで使う。
const STORAGE_KEY = 'coach_riot_id';
const LEGACY_KEYS = ['scout_own_riot_id', 'soloq_riot_id'];
const PRESET_ACCOUNTS: { id: string; label: string }[] = [
  { id: 'Kazurin#4036', label: 'Kazurin#4036 (ランク)' },
  { id: 'Kazu#4036', label: 'Kazu#4036 (ノーマル)' },
];

interface Ctx {
  riotId: string;
  setRiotId: (v: string) => void;
  loaded: boolean;
}

const CoachRiotIdContext = createContext<Ctx>({ riotId: '', setRiotId: () => {}, loaded: false });

export function CoachRiotIdProvider({ children }: { children: React.ReactNode }) {
  const [riotId, setRiotIdState] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    try {
      // 通知リンク（/coach?tab=postgame&riotId=Kazu%234036 等）経由の指定を最優先で反映する
      const fromUrl = typeof window !== 'undefined'
        ? (new URLSearchParams(window.location.search).get('riotId') || '').trim()
        : '';
      if (fromUrl.includes('#')) {
        setRiotIdState(fromUrl);
        localStorage.setItem(STORAGE_KEY, fromUrl);
        setLoaded(true);
        return;
      }
      const saved = localStorage.getItem(STORAGE_KEY) || LEGACY_KEYS.map((k) => localStorage.getItem(k)).find(Boolean) || '';
      if (saved.includes('#')) setRiotIdState(saved);
    } catch {}
    setLoaded(true);
  }, []);

  const setRiotId = useCallback((v: string) => {
    const value = v.trim();
    setRiotIdState(value);
    try {
      if (value) localStorage.setItem(STORAGE_KEY, value);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }, []);

  return <CoachRiotIdContext.Provider value={{ riotId, setRiotId, loaded }}>{children}</CoachRiotIdContext.Provider>;
}

export function useCoachRiotId() {
  return useContext(CoachRiotIdContext);
}

export function CoachRiotIdBar() {
  const { riotId, setRiotId, loaded } = useCoachRiotId();
  const [draft, setDraft] = useState('');
  useEffect(() => { setDraft(riotId); }, [riotId]);

  const valid = draft.trim().includes('#');
  const changed = draft.trim() !== riotId;

  return (
    <div className="p-3 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2">
      <form
        onSubmit={(e) => { e.preventDefault(); if (valid) setRiotId(draft); }}
        className="flex flex-col sm:flex-row sm:items-center gap-2"
      >
        <label className="text-[11px] font-bold text-zinc-400 shrink-0">自分のRiot ID</label>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="名前#JP1"
          className="flex-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-500/60"
        />
        <button
          type="submit"
          disabled={!valid || !changed}
          className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-black cursor-pointer disabled:opacity-40"
        >
          {riotId && !changed ? '保存済み' : '保存'}
        </button>
      </form>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-bold text-zinc-500">クイック切替:</span>
        {PRESET_ACCOUNTS.map((acc) => {
          const active = riotId.toLowerCase() === acc.id.toLowerCase();
          return (
            <button
              key={acc.id}
              type="button"
              onClick={() => setRiotId(acc.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                active
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/60'
                  : 'bg-zinc-950/70 text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
              }`}
            >
              {acc.label}
            </button>
          );
        })}
        {loaded && !riotId && (
          <span className="text-[10px] text-amber-400 ml-auto">全タブの分析にこのIDを使います。</span>
        )}
      </div>
    </div>
  );
}
