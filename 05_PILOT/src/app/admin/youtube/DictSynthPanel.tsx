'use client';

import React, { useState } from 'react';
import { BookOpen, Loader2 } from 'lucide-react';

// 辞典の合成（dict_synthesizer）を手動で起動する（旧ポータル /admin/knowledge の動画キュー管理にあったボタンの移植）。2026-10-20
// 普段は動画の取り込みが終わるたびに自動で走る（youtube_absorber.py）。急いで辞典へ反映したい時だけ使う。

// 生のエラーメッセージを、対処方法付きの利用者向け文言に変換する（技術詳細は末尾に併記）
function userErrorMessage(raw: unknown, action: string): string {
  const detail = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : '';
  const hint = /ログイン|401|unauthorized/i.test(detail)
    ? 'ログインし直してから、もう一度お試しください。'
    : /failed to fetch|network|通信|timeout|timed out/i.test(detail)
      ? '通信環境を確認して、もう一度お試しください。'
      : '時間をおいてもう一度お試しください。繰り返す場合は、PC側の解析プログラム（エッジワーカー）が起動しているか確認してください。';
  // サーバー側で用意された日本語メッセージはそのまま活かし、対処方法だけ添える
  if (/[ぁ-んァ-ヶ一-龠]/.test(detail)) return `${detail.replace(/。$/, '')}。${hint}`;
  return `${action}できませんでした。${hint}${detail ? `（詳細: ${detail}）` : ''}`;
}

export default function DictSynthPanel() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  const trigger = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/tasks/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task_type: 'dict_synthesizer' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '辞典への反映（合成）の実行依頼に失敗しました');
      setMessage({ text: data.message, ok: true });
    } catch (e: any) {
      setMessage({ text: userErrorMessage(e, '辞典への反映（合成）の実行依頼'), ok: false });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <div className="text-sm font-bold text-white flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-amber-400" /> 辞典への反映（合成）
        </div>
        <p className="text-xs text-zinc-400 mt-1">
          集めた知見を各チャンピオンの教本へまとめて反映する処理です。普段は動画の取り込みが終わるたびに自動で実行されます。すぐ反映したい時だけ押してください。
        </p>
        {message && (
          <p className={`text-xs mt-1.5 ${message.ok ? 'text-emerald-400' : 'text-rose-400'}`}>{message.text}</p>
        )}
      </div>
      <button
        type="button"
        onClick={trigger}
        disabled={busy}
        className="shrink-0 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-bold disabled:opacity-50 cursor-pointer min-h-[44px]"
      >
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
        今すぐ辞典へ反映する
      </button>
    </div>
  );
}
