"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight, Play, RefreshCw, UserCheck } from "lucide-react";

interface IntroPreviewItem {
  id: string;
  author?: string;
  authorDisplayName?: string;
  authorId?: string;
  isBot?: boolean;
  content?: string;
  timestamp?: string;
  hasCheckReaction: boolean;
  parsed: {
    ign: string;
    mainLane: string;
    subLane: string;
    declaredRank?: string;
  } | null;
  willProcess: boolean;
}

interface ManualIntroOnboardingCardProps {
  onCompleted?: () => void;
}

function formatShortDate(iso?: string): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ManualIntroOnboardingCard({ onCompleted }: ManualIntroOnboardingCardProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<IntroPreviewItem[]>([]);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ignInputs, setIgnInputs] = useState<Record<string, string>>({});
  const [runningId, setRunningId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadIntros = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/onboarding/process-intro?limit=20", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "自己紹介の取得に失敗しました");
      const preview: IntroPreviewItem[] = Array.isArray(data.preview) ? data.preview : [];
      // Bot除外・未処理（✅なし）のみを上に並べる
      const unprocessed = preview.filter((p) => !p.isBot && !p.hasCheckReaction);
      setItems(unprocessed);
      setIgnInputs((prev) => {
        const next = { ...prev };
        for (const item of unprocessed) {
          if (next[item.id] === undefined && item.parsed?.ign) {
            next[item.id] = item.parsed.ign;
          }
        }
        return next;
      });
      setLoadedOnce(true);
    } catch (e: any) {
      setError(e?.message || "自己紹介一覧の取得に失敗しました");
    } finally {
      setLoading(false);
    }
  };

  const handleToggle = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && !loadedOnce && !loading) {
      void loadIntros();
    }
  };

  const handleRunManual = async (item: IntroPreviewItem) => {
    const ignValue = (ignInputs[item.id] ?? "").trim();
    if (!ignValue) {
      setFeedback({ ok: false, text: "正しい LoL ID（例: 名前#JP1）を入力してください。" });
      return;
    }
    const displayName = item.authorDisplayName || item.author || item.authorId || "不明";
    if (
      !window.confirm(
        `${displayName} さんを LoL ID「${ignValue}」で手動オンボーディング実行しますか？\n（名簿登録・ロール付与・個別案内チャンネル作成・元投稿へ✅付与まで自動で進みます）`,
      )
    ) {
      return;
    }

    setRunningId(item.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/onboarding/process-intro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messageId: item.id,
          ignOverride: ignValue,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.status !== "SUCCESS") {
        throw new Error(data.message || data.error || "手動オンボーディングに失敗しました");
      }
      setFeedback({
        ok: true,
        text: `${displayName} さん（${data.ign || ignValue}）の自動処理が完了しました（名簿登録・ロール付与・個別案内作成・✅付与済み）`,
      });
      // 成功した行を一覧から外し、親の個別案内一覧も再読み込み
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      onCompleted?.();
    } catch (e: any) {
      setFeedback({ ok: false, text: e?.message || "手動オンボーディングに失敗しました" });
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-surface shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <button
          type="button"
          onClick={handleToggle}
          className="flex items-center gap-2 text-left text-sm font-bold text-foreground hover:text-amber-600 transition cursor-pointer"
        >
          {open ? <ChevronDown className="h-4 w-4 text-muted-strong" /> : <ChevronRight className="h-4 w-4 text-muted-strong" />}
          <UserCheck className="h-4 w-4 text-amber-500 shrink-0" />
          <span>未処理の自己紹介を手動で進める（LoL ID 補完）</span>
          {loadedOnce && items.length > 0 && (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
              未処理 {items.length}件
            </span>
          )}
        </button>

        {open && (
          <button
            type="button"
            onClick={loadIntros}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-black/5 px-2.5 py-1.5 text-xs font-bold text-foreground hover:bg-black/10 disabled:opacity-50 transition cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            再取得
          </button>
        )}
      </div>

      {open && (
        <div className="border-t border-border px-4 py-3 space-y-3">
          <p className="text-xs text-muted-strong leading-relaxed">
            #📝自己紹介 で「#タグ」抜けや入力ミスにより止まっている投稿（✅なし）を確認し、正しい LoL ID（例: <code className="font-mono">名前#JP1</code>）を入れてボタンを押すと、そのまま名簿登録・ロール付与・個別案内作成・✅付与まで自動完了します。
          </p>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-danger-edge bg-danger-100 px-3 py-2 text-xs font-bold text-danger-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold ${
                feedback.ok
                  ? "border-emerald-800/40 bg-emerald-950/15 text-emerald-700 dark:text-emerald-400"
                  : "border-danger-edge bg-danger-100 text-danger-700"
              }`}
            >
              {feedback.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          {loading ? (
            <div className="py-4 text-center text-xs text-muted-strong">自己紹介チャンネルの未処理投稿を確認中...</div>
          ) : items.length === 0 ? (
            <div className="rounded-lg border border-border bg-black/2 px-3 py-3 text-xs text-muted-strong">
              現在、直近20件の中に未処理（✅なし）の自己紹介はありません。
            </div>
          ) : (
            <div className="space-y-2.5">
              {items.map((item) => {
                const isRunning = runningId === item.id;
                const displayName = item.authorDisplayName || item.author || item.authorId || "不明";
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-border bg-black/2 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-foreground">{displayName}</span>
                        <span className="font-mono text-[11px] text-muted-strong">
                          {formatShortDate(item.timestamp)}
                        </span>
                        {item.parsed ? (
                          <span className="rounded border border-emerald-600/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                            自動検出: {item.parsed.ign}
                          </span>
                        ) : (
                          <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                            #タグ未検出（要補完）
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[10px] text-muted-strong">ID: {item.id}</span>
                    </div>

                    {item.content && (
                      <pre className="whitespace-pre-wrap break-words rounded-lg border border-border bg-surface px-2.5 py-2 font-sans text-xs text-foreground/90 max-h-32 overflow-y-auto">
                        {item.content}
                      </pre>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={ignInputs[item.id] ?? ""}
                        onChange={(e) =>
                          setIgnInputs((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder="正しい LoL ID（例: 名前#JP1）"
                        aria-label={`${displayName} の正しい LoL ID`}
                        className="min-w-[220px] flex-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-mono text-foreground placeholder:text-muted-strong focus:border-amber-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleRunManual(item)}
                        disabled={isRunning || runningId !== null}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-500/25 disabled:opacity-50 transition cursor-pointer whitespace-nowrap"
                      >
                        <Play className={`h-3.5 w-3.5 ${isRunning ? "animate-pulse" : ""}`} />
                        {isRunning ? "実行中..." : "このIDで自動処理を実行"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
