'use client';

import React, { useEffect, useRef, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Share2, CheckCircle2, AlertCircle, Loader2, ArrowRight, Sparkles, Undo2, X } from 'lucide-react';
import Link from 'next/link';

// SPEC 66 (183): 開いただけで登録せず、タイトルとURLを見せて確認してから登録する。
// 登録後は取り消せる成功画面にする（取消は既存APIの DELETE = manually_closed 化。
// 取り消した動画は共有し直しても自動では再登録されないため、その旨を画面に明記する）。

type Pending =
  | { kind: 'single'; url: string; title: string }
  | { kind: 'bulk'; videoIds: string[]; playlistTitle: string };

interface Registered {
  id: string;
  title: string;
  // 今回新たに登録され、まだ解析待ち（pending）の場合だけ取り消せる。
  // 既に登録済みだった動画や、解析が始まった動画は取り消し対象にしない。
  canCancel: boolean;
  alreadyExisted: boolean;
}

function ShareTargetContent() {
  const searchParams = useSearchParams();

  const [status, setStatus] = useState<'idle' | 'confirm' | 'processing' | 'success' | 'error' | 'cancelled'>('idle');
  const [message, setMessage] = useState<string>('');
  const [manualUrl, setManualUrl] = useState<string>('');
  const [detectedTitle, setDetectedTitle] = useState<string>('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [registered, setRegistered] = useState<Registered | null>(null);
  const [cancelError, setCancelError] = useState<string>('');
  const [cancelling, setCancelling] = useState(false);
  // PCのブックマークレットから小窓で開かれた場合。確認・取消ができるよう自動では閉じない
  const isPopup = searchParams?.get('popup') === '1';

  // 共有パラメータは一度だけ読み取る（再描画で確認画面に戻ったり二重登録したりしないため）
  const paramsHandledRef = useRef(false);
  useEffect(() => {
    if (!searchParams || paramsHandledRef.current) return;
    paramsHandledRef.current = true;

    // プレイリストのまとめて登録（ブックマークレットが ids=動画ID,動画ID,... を渡す）
    const rawIds = searchParams.get('ids') || '';
    if (rawIds) {
      const videoIds = rawIds.split(',').filter(Boolean);
      if (videoIds.length > 0) {
        setPending({ kind: 'bulk', videoIds, playlistTitle: searchParams.get('title') || '' });
        setStatus('confirm');
        return;
      }
    }

    const rawTitle = searchParams.get('title') || '';
    const rawText = searchParams.get('text') || '';
    const rawUrl = searchParams.get('url') || '';

    // text または url から最初の http(s) URL を抽出
    const combined = `${rawUrl} ${rawText}`.trim();
    const urlMatch = combined.match(/https?:\/\/[^\s]+/i);
    const targetUrl = urlMatch ? urlMatch[0] : '';

    if (targetUrl) {
      setDetectedTitle(rawTitle);
      setPending({ kind: 'single', url: targetUrl, title: rawTitle });
      setStatus('confirm');
    } else {
      setStatus('idle');
      setMessage('URLが見つかりませんでした。URLを直接入力してください。');
    }
  }, [searchParams]);

  const submitSingle = async (url: string, title?: string) => {
    setStatus('processing');
    setMessage('解析待ちリストへ登録中...');
    setCancelError('');

    try {
      const res = await fetch('/api/youtube/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, title }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        const alreadyExisted = typeof data.message === 'string' && data.message.startsWith('既に');
        setRegistered({
          id: data.item?.id || '',
          title: data.item?.title || title || '',
          canCancel: !alreadyExisted && !!data.item?.id && data.item?.status === 'pending',
          alreadyExisted,
        });
        setStatus('success');
        setMessage(data.message || '解析待ちリストに追加しました。');
      } else {
        setStatus('error');
        setMessage('解析待ちリストへの登録に失敗しました。URLを確認して、もう一度お試しください。');
        setManualUrl(url);
      }
    } catch {
      setStatus('error');
      setMessage('通信エラーで登録できませんでした。通信を確認して、もう一度お試しください。');
      setManualUrl(url);
    }
  };

  const submitBulk = async (videoIds: string[], playlistTitle: string) => {
    setStatus('processing');
    setMessage(`プレイリストの${videoIds.length}本を登録中...`);
    setCancelError('');
    try {
      const res = await fetch('/api/youtube/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoIds, source: playlistTitle }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error('bulk');
      // まとめて登録は「今回追加された分」をAPIが返さないため、取り消しは出さない
      // （既に登録済みだった動画まで巻き込んで取り消してしまうため）
      setRegistered(null);
      setStatus('success');
      setMessage(data.message);
    } catch {
      setStatus('error');
      setMessage('まとめて登録できませんでした。通信を確認して、もう一度お試しください。');
    }
  };

  const handleConfirm = () => {
    if (!pending || status === 'processing') return;
    if (pending.kind === 'single') submitSingle(pending.url, pending.title);
    else submitBulk(pending.videoIds, pending.playlistTitle);
  };

  const handleDecline = () => {
    // 登録せず、手入力フォームに戻す（URLは残して考え直せるようにする）
    if (pending?.kind === 'single') setManualUrl(pending.url);
    setPending(null);
    setStatus('idle');
    setMessage('登録しませんでした。別のURLを入力することもできます。');
  };

  const handleCancelRegistration = async () => {
    if (!registered?.canCancel || cancelling) return;
    setCancelling(true);
    setCancelError('');
    try {
      const res = await fetch(`/api/youtube/queue?id=${encodeURIComponent(registered.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error('cancel');
      setStatus('cancelled');
      setMessage('登録を取り消しました。この動画は解析されません。');
    } catch {
      setCancelError('取り消しできませんでした。通信を確認して、もう一度お試しください。');
    } finally {
      setCancelling(false);
    }
  };

  // 取り消しの取り消し（解析待ちに戻す）
  const handleRestoreRegistration = async () => {
    if (!registered?.id || cancelling) return;
    setCancelling(true);
    setCancelError('');
    try {
      const res = await fetch('/api/youtube/queue', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: registered.id, status: 'pending' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error('restore');
      setRegistered({ ...registered, canCancel: true, alreadyExisted: false });
      setStatus('success');
      setMessage('解析待ちリストに登録し直しました。');
    } catch {
      setCancelError('登録し直しできませんでした。通信を確認して、もう一度お試しください。');
    } finally {
      setCancelling(false);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualUrl.trim()) return;
    // URLを自分で入力してボタンを押す操作自体が確認になるため、そのまま登録する
    setPending({ kind: 'single', url: manualUrl.trim(), title: detectedTitle });
    submitSingle(manualUrl.trim(), detectedTitle);
  };

  const confirmTitle =
    pending?.kind === 'single'
      ? pending.title && pending.title !== pending.url
        ? pending.title
        : ''
      : pending?.playlistTitle || '';

  return (
    <div className="min-h-screen bg-[#0d0d10] text-[#f1f5f9] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#16161c] border border-zinc-800 rounded-2xl p-6 shadow-2xl relative overflow-hidden">
        {/* 背景の装飾光 */}
        <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/10 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-32 h-32 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />

        {/* ヘッダーアイコン */}
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <Share2 className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <h1 className="text-sm font-black tracking-wide text-white">
              共有された動画の受け取り
            </h1>
            <p className="text-[11px] leading-relaxed text-zinc-400">
              共有されたYouTube動画を受け取る画面です。この画面を開いただけでは登録されず、下で確認してボタンを押したときだけ解析待ちリストに入ります。
            </p>
          </div>
        </div>

        {/* 状態に応じたメイン表示 */}
        <div className="space-y-4">
          {status === 'confirm' && pending && (
            <div className="space-y-4">
              <p className="text-xs font-bold text-zinc-200">
                {pending.kind === 'bulk'
                  ? `プレイリストの動画${pending.videoIds.length}本を、解析待ちリストに登録しますか？`
                  : 'この動画を解析待ちリストに登録しますか？'}
              </p>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                登録すると解析待ちリストに入り、PCの解析プログラムが順番に処理します。すぐには反映されず、解析が終わると攻略メモの保管庫で見られるようになります。
                「登録しない」を押した場合や、この画面を閉じた場合は何も保存されません。
              </p>
              <div className="p-3 rounded-xl bg-[#101014] border border-zinc-700 space-y-1.5">
                {confirmTitle ? (
                  <p className="text-xs font-bold text-white leading-relaxed">{confirmTitle}</p>
                ) : (
                  <p className="text-xs text-zinc-400">
                    {pending.kind === 'bulk' ? 'プレイリスト名は取得できませんでした' : 'タイトルは取得できませんでした'}
                  </p>
                )}
                {pending.kind === 'single' && (
                  <p className="text-[11px] text-zinc-400 break-all">{pending.url}</p>
                )}
                {pending.kind === 'bulk' && (
                  <p className="text-[11px] text-zinc-400">
                    既に登録済みの動画は飛ばして、新しい動画だけを追加します。
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={handleConfirm}
                className="w-full bg-amber-600 hover:bg-amber-500 text-white rounded-xl py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shadow-lg shadow-amber-600/20"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {pending.kind === 'bulk' ? `${pending.videoIds.length}本を解析待ちリストに登録する` : 'この動画を解析待ちリストに登録する'}
              </button>
              <button
                type="button"
                onClick={handleDecline}
                className="w-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-xl py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <X className="w-3.5 h-3.5" /> 登録しない
              </button>
            </div>
          )}

          {status === 'processing' && (
            <div className="flex flex-col items-center justify-center py-8 space-y-3">
              <Loader2 className="w-8 h-8 text-amber-400 animate-spin" />
              <p className="text-xs font-bold text-zinc-300">{message}</p>
            </div>
          )}

          {(status === 'success' || status === 'cancelled') && (
            <div className="flex flex-col items-center justify-center py-6 space-y-3 text-center">
              <div
                className={`w-12 h-12 rounded-full border flex items-center justify-center ${
                  status === 'success'
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400'
                    : 'bg-zinc-500/20 border-zinc-500/40 text-zinc-300'
                }`}
              >
                {status === 'success' ? <CheckCircle2 className="w-6 h-6" /> : <Undo2 className="w-6 h-6" />}
              </div>
              {registered?.title && (
                <p className="text-xs font-bold text-white leading-relaxed px-2">{registered.title}</p>
              )}
              <p
                className={`text-xs font-bold leading-relaxed px-2 ${
                  status === 'success' ? 'text-emerald-300' : 'text-zinc-300'
                }`}
              >
                {message}
              </p>
              {status === 'success' && (
                <p className="text-[11px] leading-relaxed text-zinc-400 px-2">
                  解析が終わると、攻略メモの保管庫で見られるようになります。進み具合は管理メニューの「YouTube解析」で確認できます。
                </p>
              )}
              {registered?.alreadyExisted && status === 'success' && (
                <p className="text-[11px] text-zinc-400 px-2">
                  今回新たに登録したわけではないため、ここでは取り消しません。
                </p>
              )}
              {cancelError && (
                <div className="w-full p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 flex items-start gap-2.5 text-left">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-rose-200">{cancelError}</p>
                </div>
              )}

              {status === 'success' && registered?.canCancel && (
                <div className="w-full space-y-1.5">
                  <button
                    type="button"
                    onClick={handleCancelRegistration}
                    disabled={cancelling}
                    className="w-full bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 rounded-xl py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    {cancelling ? '取り消し中...' : '登録を取り消す'}
                  </button>
                  <p className="text-[10px] text-zinc-500 leading-relaxed">
                    取り消した動画は、共有し直しても自動では再登録されません。
                  </p>
                </div>
              )}

              {status === 'cancelled' && registered?.id && (
                <button
                  type="button"
                  onClick={handleRestoreRegistration}
                  disabled={cancelling}
                  className="w-full bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white rounded-xl py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {cancelling ? '登録し直し中...' : 'やっぱり登録する'}
                </button>
              )}

              {isPopup ? (
                <button
                  type="button"
                  onClick={() => window.close()}
                  className="mt-2 inline-flex items-center gap-1 text-xs text-amber-400 hover:text-amber-300 font-bold"
                >
                  この画面を閉じる <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <Link
                  href="/library"
                  className="mt-2 inline-flex items-center gap-1 text-xs text-amber-400 hover:text-amber-300 font-bold"
                >
                  攻略メモの保管庫を開く <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              )}
            </div>
          )}

          {(status === 'error' || status === 'idle') && (
            <div className="space-y-4">
              {status === 'error' && (
                <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-rose-200">{message}</p>
                </div>
              )}
              {status === 'idle' && message && (
                <p className="text-xs text-zinc-300">{message}</p>
              )}

              {status === 'error' && pending?.kind === 'bulk' && (
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="w-full bg-amber-600 hover:bg-amber-500 text-white rounded-xl py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" /> もう一度登録を試す
                </button>
              )}

              <form onSubmit={handleManualSubmit} className="space-y-3">
                <p className="text-[11px] leading-relaxed text-zinc-400">
                  共有からURLを受け取れなかったときは、ここにYouTube動画のURLを貼ってください。
                  ボタンを押すと、そのまま解析待ちリストに登録されます（解析後は攻略メモの保管庫へ保存されます）。
                </p>
                <label className="block text-[11px] font-bold text-zinc-300">
                  YouTube動画のURL
                </label>
                <input
                  type="url"
                  value={manualUrl}
                  onChange={(e) => setManualUrl(e.target.value)}
                  placeholder="https://youtube.com/watch?v=..."
                  className="w-full bg-[#101014] border border-zinc-700 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                  required
                />
                <button
                  type="submit"
                  className="w-full bg-amber-600 hover:bg-amber-500 text-white rounded-xl py-2.5 px-4 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors shadow-lg shadow-amber-600/20"
                >
                  <Sparkles className="w-3.5 h-3.5" /> 解析待ちリストに登録する
                </button>
              </form>

              <div className="pt-2 text-center">
                <Link href="/" className="text-xs text-zinc-400 hover:text-white transition-colors">
                  ← 辞典へ戻る
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ShareTargetPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#0d0d10] flex items-center justify-center text-zinc-400 text-xs">
        受信準備中...
      </div>
    }>
      <ShareTargetContent />
    </Suspense>
  );
}
