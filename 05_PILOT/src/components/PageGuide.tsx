'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ChevronDown, Compass } from 'lucide-react';

// SPEC 64: 初めての人向けページ案内。
// 「この画面でできること」「どこに何があるか（読む順）」「用語メモ」を共通表示する。
// SPEC 66-17: 初回は展開し、以降は画面ごとに開閉を localStorage で記憶する。
// 見出し行を押せばいつでも開閉できる。
export interface PageGuideItem {
  label: string;
  desc: string;
}

export interface PageGuideTerm {
  term: string;
  meaning: string;
}

interface PageGuideProps {
  /** この画面でできること（1文） */
  purpose: string;
  /** どこに何があるか（読む順） */
  items: PageGuideItem[];
  /** カタカナ・専門用語の短い意味（折りたたみ表示） */
  terms?: PageGuideTerm[];
  /**
   * true の画面（試合前の要点など、すぐ本文を見たい画面）は初回も畳んだ状態で出す。
   * どちらでも、開閉した状態は画面ごとに記憶され、次回はその状態で表示される。
   */
  collapsible?: boolean;
  className?: string;
}

function GuideBody({ items, terms }: { items: PageGuideItem[]; terms?: PageGuideTerm[] }) {
  return (
    <div className="mt-2 space-y-2">
      <ol className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-zinc-300">
        {items.map((item, i) => (
          <li key={item.label} className="flex items-baseline gap-1.5 min-w-0">
            <span className="shrink-0 inline-flex items-center justify-center w-4.5 h-4.5 min-w-[18px] min-h-[18px] rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-black">
              {i + 1}
            </span>
            <span>
              <strong className="text-zinc-100 font-bold">{item.label}</strong>
              <span className="text-zinc-400">：{item.desc}</span>
            </span>
          </li>
        ))}
      </ol>
      {terms && terms.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-zinc-400 hover:text-zinc-200 font-bold py-1">
            用語メモ（カタカナ語の意味）
          </summary>
          <dl className="mt-1 grid gap-x-6 gap-y-1 sm:grid-cols-2 text-zinc-400">
            {terms.map((t) => (
              <div key={t.term} className="flex gap-2 min-w-0">
                <dt className="shrink-0 font-bold text-zinc-200">{t.term}</dt>
                <dd className="min-w-0">{t.meaning}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}

export default function PageGuide({ purpose, items, terms, collapsible, className }: PageGuideProps) {
  const pathname = usePathname();
  const storageKey = `pilot_page_guide_open:${pathname || 'unknown'}`;
  // null = 記憶した状態をまだ読んでいない（読み込むまでは見出し行だけ出す）
  const [open, setOpen] = useState<boolean | null>(null);

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(storageKey);
    } catch {
      // localStorage が使えない環境では初回表示の扱いにする
    }
    if (saved === 'open') setOpen(true);
    else if (saved === 'closed') setOpen(false);
    else setOpen(!collapsible);
  }, [storageKey, collapsible]);

  const toggle = () => {
    const next = !(open ?? !collapsible);
    setOpen(next);
    try {
      window.localStorage.setItem(storageKey, next ? 'open' : 'closed');
    } catch {
      // 保存できなくても今回の開閉は効かせる
    }
  };

  const isOpen = open === true;
  const boxClass =
    'rounded-2xl border border-zinc-800 bg-zinc-900/60 px-3.5 py-3 ' + (className || '');
  return (
    <section className={boxClass} aria-label="この画面の案内">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={isOpen}
        className="w-full flex items-start gap-2 text-left text-xs text-zinc-200 cursor-pointer"
      >
        <Compass className="w-4 h-4 shrink-0 text-amber-400 mt-px" />
        <span className="min-w-0 flex-1">
          <strong className="font-black">この画面でできること：</strong>
          {purpose}
          <span className="text-zinc-500">
            {isOpen ? '（押すと案内を畳みます）' : '（押すと「どこに何があるか」が開きます）'}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-zinc-400 mt-px transition-transform ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>
      {isOpen && <GuideBody items={items} terms={terms} />}
    </section>
  );
}
