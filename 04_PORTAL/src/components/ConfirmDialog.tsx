"use client";

import React from "react";

// 画面内モーダル確認。ブラウザ標準 confirm() は取得（fetch）後などに出すと
// 環境によって表示が確認できず「確認なしで進んだ」ように見えるため、
// 破壊的・上書き操作の確認はこのモーダルを通す（第6弾本番確認×是正）。
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "実行する",
  cancelLabel = "キャンセル",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-4 bg-stone-900/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-surface border border-border shadow-xl p-5 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-base font-black text-foreground">{title}</h2>
        <p className="text-sm text-foreground-soft whitespace-pre-line leading-relaxed">{message}</p>
        <div className="flex gap-2 justify-end flex-wrap">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-border bg-surface-subtle hover:bg-surface-hover text-foreground-soft text-sm font-bold cursor-pointer transition"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-500 text-white text-sm font-black cursor-pointer transition"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
