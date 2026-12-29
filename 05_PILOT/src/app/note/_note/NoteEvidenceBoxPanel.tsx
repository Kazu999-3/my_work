'use client';

import React, { useEffect, useState } from 'react';
import { BarChart3, Copy, Check, RefreshCw } from 'lucide-react';
import { inferChampionHintFromDraft, type NoteEvidenceSummary } from '@/lib/noteEvidenceBox';

export default function NoteEvidenceBoxPanel({
  draftTitle,
  draftMeta,
  onCopyText,
}: {
  draftTitle: string;
  draftMeta?: Record<string, string>;
  onCopyText: (text: string, successMessage: string, onSuccess?: () => void) => Promise<boolean>;
}) {
  const [champion, setChampion] = useState<string>(() => inferChampionHintFromDraft(draftTitle, draftMeta));
  const [summary, setSummary] = useState<NoteEvidenceSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedBox, setCopiedBox] = useState(false);

  useEffect(() => {
    setChampion(inferChampionHintFromDraft(draftTitle, draftMeta));
    setSummary(null);
    setError(null);
    setCopiedBox(false);
  }, [draftTitle, draftMeta]);

  const handleFetch = async (overrideChamp?: string) => {
    const target = (overrideChamp ?? champion).trim();
    try {
      setLoading(true);
      setError(null);
      setCopiedBox(false);
      const qs = target ? `?champion=${encodeURIComponent(target)}` : '';
      const res = await fetch(`/api/note/evidence-box${qs}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error || '取得に失敗しました');
        return;
      }
      setSummary(json.summary);
    } catch {
      setError('通信エラーが発生しました');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="rounded-2xl bg-zinc-900/70 border border-amber-500/30 p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="text-xs font-black text-amber-200">
            実戦データ根拠ボックス ＆ 有料CTA枠（自動生成）
          </span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <input
            type="text"
            value={champion}
            onChange={(e) => setChampion(e.target.value)}
            placeholder="チャンプID (空=全試合)"
            className="min-h-[36px] w-40 px-2.5 rounded-lg bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 placeholder:text-zinc-500"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => handleFetch()}
            className="min-h-[36px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 text-xs font-black cursor-pointer inline-flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? '集計中...' : '実測データ生成'}
          </button>
        </div>
      </div>

      {error && <p className="text-xs font-bold text-rose-400">{error}</p>}

      {summary && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-zinc-300">
            <span>
              対象: <strong>{summary.scopeLabel}</strong>（{summary.games}戦・勝率 {summary.winRate}%）
            </span>
            <button
              type="button"
              onClick={() =>
                void onCopyText(
                  summary.markdown,
                  '実戦データ根拠ボックスをコピーしました',
                  () => setCopiedBox(true)
                )
              }
              className={`min-h-[34px] px-3 rounded-lg text-xs font-black cursor-pointer inline-flex items-center gap-1 ${
                copiedBox
                  ? 'bg-emerald-600 text-white'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-amber-300 border border-amber-500/40'
              }`}
            >
              {copiedBox ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedBox ? 'コピー済' : '根拠ボックスをコピー'}
            </button>
          </div>
          <pre className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-[11px] text-zinc-200 whitespace-pre-wrap overflow-x-auto leading-relaxed">
            {summary.markdown}
          </pre>
        </div>
      )}
    </section>
  );
}
