'use client';

import { useEffect, useState } from 'react';
import { Newspaper, ChevronDown, ChevronUp, ExternalLink } from 'lucide-react';
import type { DailyDigestPayload } from '@/lib/dailyDigest';

function getYesterdayJstStr(): string {
  const jst = new Date(Date.now() + 9 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

export default function DailyDigestCard() {
  const [date, setDate] = useState<string>(getYesterdayJstStr);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [digest, setDigest] = useState<DailyDigestPayload | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setNotFound(false);
      try {
        const res = await fetch(`/api/digest?date=${encodeURIComponent(date)}`, { cache: 'no-store' });
        if (!active) return;
        if (res.status === 404) {
          setDigest(null);
          setNotFound(true);
          return;
        }
        if (!res.ok) {
          setDigest(null);
          return;
        }
        const data = (await res.json()) as DailyDigestPayload;
        setDigest(data);
      } catch {
        if (active) setDigest(null);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [date]);

  const itemCount = digest?.items?.length ?? 0;

  // SPEC 53: 未生成ダイジェスト枠は生成後のみ表示する
  if (!loading && !digest) {
    return null;
  }

  return (
    <section className="rounded-xl bg-zinc-900/70 border border-zinc-800 px-3.5 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-2 text-xs font-black text-amber-300 hover:text-amber-200 transition-colors"
        >
          <Newspaper className="w-4 h-4 text-amber-400" />
          <span>デイリー解析ダイジェスト</span>
          {loading ? (
            <span className="text-[10px] font-normal text-zinc-400">読込中...</span>
          ) : digest ? (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] font-mono">
              解析{itemCount}件
            </span>
          ) : (
            <span className="text-[10px] font-normal text-zinc-500">
              {notFound ? 'この日のダイジェスト未生成' : '取得不可'}
            </span>
          )}
          {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="bg-zinc-950 border border-zinc-700 rounded-md px-2 py-0.5 text-[11px] font-mono text-zinc-200"
          aria-label="ダイジェスト対象日"
        />
      </div>

      {open && (
        <div className="mt-3 pt-3 border-t border-zinc-800 space-y-2">
          {!digest || itemCount === 0 ? (
            <p className="text-xs text-zinc-400">
              {date} の保存済みダイジェストはありません。別の日付を選ぶと過去のダイジェストを確認できます。
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {digest.items.map((item) => (
                <div
                  key={item.id}
                  className={`p-2.5 rounded-lg border space-y-1 ${
                    item.priority === 'featured'
                      ? 'bg-amber-950/20 border-amber-700/40'
                      : 'bg-zinc-950/70 border-zinc-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-bold text-zinc-100 leading-snug">
                      {item.priority === 'featured' && (
                        <span className="mr-1.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/25 text-amber-300 font-black">
                          注目
                        </span>
                      )}
                      {item.title}
                    </span>
                    {item.source_url && (
                      <a
                        href={item.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-zinc-400 hover:text-amber-300 shrink-0"
                        title="元ソースを開く"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-300 leading-relaxed">{item.one_liner || item.gist}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
