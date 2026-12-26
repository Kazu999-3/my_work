'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Microscope, Send, Loader2 } from 'lucide-react';
import ChampSelect from '../../coach/ChampSelect';
import championsSummary from '@/data/champions_summary.json';

// 確認ダイアログで対象チャンピオンを日本語名でも示すための対応表（値は ChampSelect が返すID）
const CHAMPION_JA = new Map(
  (championsSummary as any[]).map((c) => [String(c.id), String(c.jpName || c.name || c.id)])
);

// 動画深掘りモード（旧ポータル /admin/knowledge の VideoDeepDiveRequestPanel の移植）。2026-10-04
// 通常の解析キューとは別に、1本の動画を対面・マクロ・ビルドの3観点で解析して教本へ追記する。

interface DeepDiveTask {
  id: string;
  status: string;
  payload: { video_url?: string; champion?: string };
  error_message?: string | null;
  created_at: string;
}

const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: '実行待ち（PC待ち）', cls: 'bg-zinc-900 text-zinc-400 border-zinc-700' },
  running: { label: '解析中', cls: 'bg-amber-950/30 text-amber-400 border-amber-800/60' },
  completed: { label: '完了', cls: 'bg-emerald-950/30 text-emerald-400 border-emerald-800/60' },
  failed: { label: '失敗', cls: 'bg-rose-950/30 text-rose-400 border-rose-800/60' },
};

// 生のエラーメッセージを、対処方法付きの利用者向け文言に変換する（技術詳細は末尾に併記）
function userErrorMessage(raw: unknown, action: string): string {
  const detail = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : '';
  const hint = /ログイン|401|unauthorized/i.test(detail)
    ? 'ログインし直してから、もう一度お試しください。'
    : /failed to fetch|network|通信|timeout|timed out/i.test(detail)
      ? '通信環境を確認して、もう一度お試しください。'
      : '時間をおいてもう一度お試しください。繰り返す場合は、PC側の解析プログラムが起動しているか確認してください。';
  // サーバー側で用意された日本語メッセージはそのまま活かし、対処方法だけ添える
  if (/[ぁ-んァ-ヶ一-龠]/.test(detail)) return `${detail.replace(/。$/, '')}。${hint}`;
  return `${action}できませんでした。${hint}${detail ? `（詳細: ${detail}）` : ''}`;
}

export default function DeepDivePanel() {
  const [videoUrl, setVideoUrl] = useState('');
  const [champion, setChampion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [tasks, setTasks] = useState<DeepDiveTask[]>([]);

  const fetchTasks = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/video-analysis/deep-dive');
      const data = await res.json();
      if (data.success) setTasks(data.tasks || []);
    } catch {
      // 次のポーリングで復旧するため黙って待つ
    }
  }, []);

  const hasActive = tasks.some((t) => t.status === 'pending' || t.status === 'running');

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  // 待機中・解析中がある時だけ10秒おきに完了を確認する
  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(fetchTasks, 10000);
    return () => clearInterval(timer);
  }, [hasActive, fetchTasks]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!videoUrl.trim()) return;
    // SPEC 69-233: 教本へ直接追記されるため、実行前に確認を挟む
    const championLabel = champion
      ? `${CHAMPION_JA.get(champion) ?? champion}（${champion}）`
      : '（自動判定: 動画の内容から判定します）';
    if (
      !confirm(
        '深掘り解析を依頼しますか？\n\n' +
          `対象チャンピオン: ${championLabel}\n` +
          `動画: ${videoUrl.trim()}\n\n` +
          '解析結果は通常の解析待ち（キュー）を通らず、対象チャンピオンの教本へ直接追記されます。\n' +
          '追記後にこの画面から取り消すことはできません。戻す場合は、教本ファイルからこの動画の「参考動画」リンクを含む追記部分を手で削除してください。'
      )
    ) {
      return;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/video-analysis/deep-dive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoUrl: videoUrl.trim(), champion: champion.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || '深掘り解析の依頼に失敗しました');
      setMessage({ text: data.message, ok: true });
      setVideoUrl('');
      setChampion('');
      fetchTasks();
    } catch (err: any) {
      setMessage({ text: userErrorMessage(err, '深掘り解析の依頼'), ok: false });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="p-4 rounded-2xl bg-zinc-900/60 border border-zinc-800 space-y-3">
      <div>
        <h2 className="text-sm font-black text-white flex items-center gap-2">
          <Microscope className="w-4 h-4 text-amber-400" /> 動画深掘りモード
        </h2>
        <p className="text-xs text-zinc-400 mt-0.5">
          1本の動画を「対面相性」「マクロ判断」「ビルド」の3観点で解析し、通常の解析待ちを通らず対象チャンピオンの教本へ直接追記します（追記後の取り消しはこの画面ではできません）。実行はPCで動く解析プログラムが行うため、PCが起動していないと進みません。
        </p>
      </div>

      {message && (
        <div className={`p-3.5 rounded-xl text-sm font-bold border ${message.ok ? 'bg-emerald-950/30 text-emerald-400 border-emerald-800/60' : 'bg-rose-950/30 text-rose-400 border-rose-800/60'}`}>
          {message.text}
        </div>
      )}

      <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-[2fr_1fr_auto] gap-2">
        <input
          type="text"
          value={videoUrl}
          onChange={(e) => setVideoUrl(e.target.value)}
          placeholder="YouTube URL または動画ID"
          className="px-3 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-500/60 min-h-[44px]"
        />
        <div className="space-y-1">
          <ChampSelect
            value={champion}
            onChange={setChampion}
            placeholder="対象チャンピオン（候補から選択・省略時は自動判定）"
            className="text-sm min-h-[44px]"
          />
          {champion && (
            <button
              type="button"
              onClick={() => setChampion('')}
              className="px-2 py-1 rounded-lg border border-zinc-800 text-xs font-bold text-zinc-400 hover:text-white cursor-pointer min-h-[44px]"
            >
              選択を消して自動判定に戻す
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={submitting || !videoUrl.trim()}
          className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-black flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 min-h-[44px]"
        >
          <Send className="w-3.5 h-3.5" /> {submitting ? '送信中...' : '深掘り解析'}
        </button>
      </form>

      {tasks.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-bold text-zinc-400">直近の依頼</div>
          {tasks.slice(0, 5).map((t) => {
            const s = STATUS[t.status] || STATUS.pending;
            return (
              <div key={t.id} className="px-3 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {t.status === 'running' && <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin shrink-0" />}
                    <span className="text-zinc-300 truncate">{t.payload?.champion || '（自動判定）'} — {t.payload?.video_url}</span>
                  </div>
                  <span className={`shrink-0 text-xs font-black px-2 py-0.5 rounded-full border ${s.cls}`}>
                    {s.label}
                  </span>
                </div>
                {t.status === 'failed' && (
                  <div className="text-xs text-rose-300">
                    解析に失敗しました。動画URLが正しいか確認して、もう一度依頼してください。繰り返す場合は、PC側の解析プログラムが起動しているか確認してください。
                    {t.error_message && (
                      <details className="text-zinc-500">
                        <summary className="cursor-pointer min-h-[44px] flex items-center">技術詳細を見る</summary>
                        <p className="break-all">{t.error_message}</p>
                      </details>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
