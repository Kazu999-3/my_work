export default function Loading() {
  return (
    <div
      className="max-w-7xl mx-auto px-4 py-8 min-h-[45vh] flex flex-col gap-4 animate-pulse"
      role="status"
      aria-live="polite"
      aria-label="画面を読み込み中"
    >
      <div className="h-7 w-48 rounded-lg bg-zinc-800/40" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="h-28 rounded-2xl bg-zinc-800/30 border border-zinc-800/40" />
        <div className="h-28 rounded-2xl bg-zinc-800/30 border border-zinc-800/40" />
        <div className="h-28 rounded-2xl bg-zinc-800/30 border border-zinc-800/40 hidden lg:block" />
      </div>
      <div className="h-48 rounded-2xl bg-zinc-800/25 border border-zinc-800/40" />
      <span className="sr-only">読み込み中...</span>
    </div>
  );
}
