'use client';

import React from 'react';
import { Compass } from 'lucide-react';

// SPEC 64: 初めての人向けページ案内。
// 「この画面でできること」「どこに何があるか（読む順）」「用語メモ」を共通表示する。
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
  /** true のとき案内全体を折りたたむ（試合前の要点など、すぐ本文を見たい画面用） */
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
  const boxClass =
    'rounded-2xl border border-zinc-800 bg-zinc-900/60 px-3.5 py-3 ' + (className || '');
  if (collapsible) {
    return (
      <details className={boxClass} aria-label="この画面の案内">
        <summary className="cursor-pointer flex items-start gap-2 text-xs text-zinc-200 py-0.5">
          <Compass className="w-4 h-4 shrink-0 text-amber-400 mt-px" />
          <span>
            <strong className="font-black">この画面でできること：</strong>
            {purpose}
            <span className="text-zinc-500">（押すと「どこに何があるか」が開きます）</span>
          </span>
        </summary>
        <GuideBody items={items} terms={terms} />
      </details>
    );
  }
  return (
    <section className={boxClass} aria-label="この画面の案内">
      <p className="flex items-start gap-2 text-xs text-zinc-200">
        <Compass className="w-4 h-4 shrink-0 text-amber-400 mt-px" />
        <span>
          <strong className="font-black">この画面でできること：</strong>
          {purpose}
        </span>
      </p>
      <GuideBody items={items} terms={terms} />
    </section>
  );
}
