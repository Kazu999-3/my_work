'use client';

import React, { useEffect, useState } from 'react';
import { Sparkles, Save, CheckCircle2, AlertTriangle, PenLine } from 'lucide-react';
import {
  JOURNAL_CATEGORY_META,
  type JournalKnowledgeCategory,
  type SplitJournalItem,
} from '@/lib/postgameJournalSplit';

export default function PostGameJournalCard({
  defaultChampion = '',
  defaultEnemyChampion = '',
  defaultLane = 'JG',
}: {
  defaultChampion?: string;
  defaultEnemyChampion?: string;
  defaultLane?: string;
}) {
  const [myChampion, setMyChampion] = useState(defaultChampion);
  const [enemyChampion, setEnemyChampion] = useState(defaultEnemyChampion);
  const [lane, setLane] = useState(defaultLane || 'JG');
  const [memo, setMemo] = useState('');

  const [splitting, setSplitting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<SplitJournalItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveSummary, setSaveSummary] = useState<
    Array<{ id: string; ok: boolean; destination: string; message: string }> | null
  >(null);

  useEffect(() => {
    if (defaultChampion) setMyChampion(defaultChampion);
  }, [defaultChampion]);

  useEffect(() => {
    if (defaultEnemyChampion) setEnemyChampion(defaultEnemyChampion);
  }, [defaultEnemyChampion]);

  const handlePreviewSplit = async () => {
    if (memo.trim().length < 10) {
      setErrorMsg('感想メモは10文字以上入力してください。');
      return;
    }
    try {
      setSplitting(true);
      setErrorMsg(null);
      setSaveSummary(null);
      const res = await fetch('/api/coach/journal-split', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'preview',
          memo: memo.trim(),
          myChampion: myChampion.trim(),
          enemyChampion: enemyChampion.trim(),
          lane,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error || 'AI分割に失敗しました。');
        return;
      }
      setItems(json.items || []);
    } catch {
      setErrorMsg('通信エラーが発生しました。');
    } finally {
      setSplitting(false);
    }
  };

  const handleSave = async () => {
    const selected = items.filter((i) => i.selected);
    if (selected.length === 0) {
      setErrorMsg('保存するノウハウを1つ以上チェックしてください。');
      return;
    }
    try {
      setSaving(true);
      setErrorMsg(null);
      const res = await fetch('/api/coach/journal-split', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save', items: selected }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error || '保存に失敗しました。');
        return;
      }
      setSaveSummary(json.results || []);
      setMemo('');
      setItems([]);
    } catch {
      setErrorMsg('保存中に通信エラーが発生しました。');
    } finally {
      setSaving(false);
    }
  };

  const updateItem = (id: string, patch: Partial<SplitJournalItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const selectedCount = items.filter((i) => i.selected).length;

  return (
    <section className="rounded-2xl border border-indigo-500/35 bg-zinc-900/75 p-4 space-y-3.5 shadow-md">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h3 className="text-sm font-black text-white flex items-center gap-1.5">
            <PenLine className="w-4 h-4 text-indigo-400" />
            試合後の感想メモ → AI自動分割＆ノウハウ吸収
          </h3>
          <p className="text-[11px] text-zinc-400 mt-0.5">
            試合直後の気づきを雑に書くだけで、AIが「対面メモ / 自チャンプ / マクロ論 / 次戦HUDルール」に自動仕分けします。
          </p>
        </div>
      </div>

      {/* コンテキスト入力（任意・自動補完可） */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input
          type="text"
          value={myChampion}
          onChange={(e) => setMyChampion(e.target.value)}
          placeholder="自チャンプ (例: Zyra)"
          className="min-h-[38px] px-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder:text-zinc-500"
        />
        <input
          type="text"
          value={enemyChampion}
          onChange={(e) => setEnemyChampion(e.target.value)}
          placeholder="対面チャンプ (例: LeeSin)"
          className="min-h-[38px] px-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder:text-zinc-500"
        />
        <select
          value={lane}
          onChange={(e) => setLane(e.target.value)}
          className="min-h-[38px] px-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
        >
          <option value="JG">JG</option>
          <option value="TOP">TOP</option>
          <option value="MID">MID</option>
          <option value="ADC">ADC</option>
          <option value="SUP">SUP</option>
          <option value="COMMON">共通</option>
        </select>
      </div>

      {/* 自由記述エリア */}
      <textarea
        rows={3}
        value={memo}
        onChange={(e) => setMemo(e.target.value)}
        placeholder="例：リーシン対面のLv3カニで無理に当たって負けた。相手が赤スタートの時は反対側から入ってフルクリア優先すべき。あと20分前のドラゴンでピンク買い忘れてたから次の試合は60秒前にリコール徹底する。"
        className="w-full rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-xs text-zinc-100 placeholder:text-zinc-500 leading-relaxed"
      />

      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[11px] text-zinc-400">
          文字数: {memo.trim().length}字（10字以上で分割可能）
        </span>
        <button
          type="button"
          disabled={splitting || memo.trim().length < 10}
          onClick={handlePreviewSplit}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-black cursor-pointer inline-flex items-center gap-1.5"
        >
          <Sparkles className={`w-3.5 h-3.5 ${splitting ? 'animate-spin' : ''}`} />
          {splitting ? 'AIがノウハウ分割中...' : 'AIでノウハウ分割'}
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-rose-950/50 border border-rose-500/40 px-3 py-2 text-xs font-bold text-rose-200 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {saveSummary && (
        <div className="rounded-xl bg-emerald-950/40 border border-emerald-500/40 p-3 space-y-1">
          <div className="text-xs font-black text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" /> ノウハウの吸収が完了しました！
          </div>
          {saveSummary.map((r) => (
            <div key={r.id} className="text-[11px] text-emerald-100/90">
              ・{r.message}
            </div>
          ))}
        </div>
      )}

      {/* AI分割プレビュー */}
      {items.length > 0 && (
        <div className="space-y-2.5 pt-2 border-t border-zinc-800">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-black text-indigo-200">
              ✨ 分割結果プレビュー（{selectedCount} / {items.length}件 選択中）
            </span>
            <button
              type="button"
              disabled={saving || selectedCount === 0}
              onClick={handleSave}
              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-black cursor-pointer inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? '保存中...' : `選んだ ${selectedCount}件 をノウハウ保存`}
            </button>
          </div>

          <div className="space-y-2">
            {items.map((item) => {
              const meta = JOURNAL_CATEGORY_META[item.category];
              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-3 space-y-2 transition ${
                    item.selected
                      ? 'bg-zinc-950/90 border-zinc-700'
                      : 'bg-zinc-950/40 border-zinc-800/60 opacity-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={(e) => updateItem(item.id, { selected: e.target.checked })}
                        className="accent-emerald-500 w-4 h-4"
                      />
                      <select
                        value={item.category}
                        onChange={(e) =>
                          updateItem(item.id, { category: e.target.value as JournalKnowledgeCategory })
                        }
                        className={`text-[11px] font-black px-2 py-0.5 rounded border ${meta.badgeClass}`}
                      >
                        <option value="matchup">対面対策メモ</option>
                        <option value="champion">自チャンプ知見</option>
                        <option value="macro">レーン・マクロ論</option>
                        <option value="next_rule">次戦の意識ルール</option>
                      </select>
                    </label>
                    <span className="text-[10px] font-bold text-zinc-400">
                      保存先: {meta.destLabel}
                      {item.category === 'matchup' && item.champion && item.enemyChampion
                        ? `（${item.champion} vs ${item.enemyChampion}）`
                        : item.champion
                          ? `（${item.champion}）`
                          : ''}
                    </span>
                  </div>

                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) => updateItem(item.id, { title: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-black text-white"
                  />
                  <textarea
                    rows={2}
                    value={item.content}
                    onChange={(e) => updateItem(item.id, { content: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 leading-relaxed"
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
