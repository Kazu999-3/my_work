'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Award, BookOpen, Brain, CheckCircle2, Flame, ShieldCheck, Sparkles } from 'lucide-react';
import type { PostgameTempoReport } from '@/lib/postgameTempo';
import {
  buildDecisionDrills,
  evaluateHabitGraduation,
  evaluateProcessScorecard,
  extractProcessHighlights,
  recommendYunikaArticles,
  recordHabitHistory,
  type HabitGraduationItem,
} from '@/lib/coachProcessReview';

const GRADE_STYLE: Record<'S' | 'A' | 'B' | 'C' | 'D', string> = {
  S: 'bg-amber-500/20 text-amber-300 border-amber-400/60',
  A: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60',
  B: 'bg-sky-500/20 text-sky-300 border-sky-400/60',
  C: 'bg-orange-500/20 text-orange-300 border-orange-400/60',
  D: 'bg-rose-500/20 text-rose-300 border-rose-400/60',
};

const HABIT_STYLE: Record<HabitGraduationItem['status'], string> = {
  graduated: 'bg-emerald-950/50 text-emerald-300 border-emerald-700/60',
  improving: 'bg-sky-950/40 text-sky-300 border-sky-800/60',
  relapsed: 'bg-rose-950/60 text-rose-300 border-rose-600/70',
  active: 'bg-amber-950/40 text-amber-300 border-amber-700/60',
  no_data: 'bg-stone-900 text-stone-400 border-stone-800',
};

export default function ProcessGrowthCard({ report }: { report: PostgameTempoReport }) {
  const scorecard = useMemo(() => evaluateProcessScorecard(report), [report]);
  const highlights = useMemo(() => extractProcessHighlights(report), [report]);
  const drills = useMemo(() => buildDecisionDrills(report), [report]);
  const recommendations = useMemo(() => recommendYunikaArticles(report), [report]);

  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [habitItems, setHabitItems] = useState<HabitGraduationItem[]>([]);

  useEffect(() => {
    setSelectedAnswers({});
    const triggered = (report.prescriptions || []).map((p) => p.id);
    const updatedHistory = recordHabitHistory(report.matchId, triggered);
    setHabitItems(evaluateHabitGraduation(updatedHistory));
  }, [report.matchId, report.prescriptions]);

  return (
    <section className="p-5 rounded-2xl bg-stone-900/90 border border-emerald-800/50 space-y-5">
      {/* ヘッダー：プロセス通信簿（勝敗非依存） */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 pb-3">
        <div>
          <h4 className="text-xs font-black text-emerald-300 uppercase tracking-wider flex items-center gap-2">
            <Award className="w-4 h-4 text-emerald-400" />
            上達道場：プロセス通信簿（味方運ゼロの自己評価）
          </h4>
          <p className="text-[11px] text-stone-400 mt-1">{scorecard.summary}</p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="text-right">
            <div className="text-[10px] text-stone-400 font-bold">プロセス点</div>
            <div className="text-lg font-black font-mono text-white">
              {scorecard.totalScore}
              <span className="text-xs text-stone-500 font-normal">/100</span>
            </div>
          </div>
          <span
            className={`w-10 h-10 rounded-xl border text-lg font-black flex items-center justify-center ${GRADE_STYLE[scorecard.grade]}`}
          >
            {scorecard.grade}
          </span>
        </div>
      </div>

      {/* 1. 5項目スコア */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        {scorecard.items.map((item) => (
          <div
            key={item.key}
            className="p-2.5 rounded-xl bg-stone-950/90 border border-stone-800 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-1 text-[11px] font-bold">
              <span className="text-stone-200 truncate">{item.label}</span>
              <span
                className={`font-mono font-black ${
                  item.status === 'good'
                    ? 'text-emerald-400'
                    : item.status === 'ok'
                      ? 'text-amber-300'
                      : 'text-rose-400'
                }`}
              >
                {item.score}/{item.maxScore}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-stone-800 overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  item.status === 'good'
                    ? 'bg-emerald-500'
                    : item.status === 'ok'
                      ? 'bg-amber-400'
                      : 'bg-rose-500'
                }`}
                style={{ width: `${Math.round((item.score / item.maxScore) * 100)}%` }}
              />
            </div>
            <p className="text-[10px] text-stone-400 leading-snug">{item.detail}</p>
          </div>
        ))}
      </div>

      {/* 2. 勝ち試合の隠れミス ＆ 負け試合の再現すべき好判断
          SPEC 72-109: 並びは勝敗によらず「①直す点 → ②再現すべき好判断」に固定する。
          バッジ文言だけが勝敗で変わるため、読む順が入れ替わったと誤認しないよう番号を付ける。
          内容・判定は従来どおり。 */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold text-stone-400">
          読む順は勝敗によらず固定：① 直す点 → ② 再現すべき好判断
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-amber-950/20 border border-amber-800/50 space-y-1">
            <div className="text-[10px] font-black text-amber-300">① 直す点｜{highlights.hiddenMistake.badge}</div>
            <div className="text-xs font-black text-stone-100">{highlights.hiddenMistake.title}</div>
            <p className="text-[11px] text-stone-300 leading-relaxed">{highlights.hiddenMistake.detail}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-emerald-950/20 border border-emerald-800/50 space-y-1">
            <div className="text-[10px] font-black text-emerald-300">② 再現すべき好判断｜{highlights.reproducibleGoodPlay.badge}</div>
            <div className="text-xs font-black text-stone-100">{highlights.reproducibleGoodPlay.title}</div>
            <p className="text-[11px] text-stone-300 leading-relaxed">{highlights.reproducibleGoodPlay.detail}</p>
          </div>
        </div>
      </div>

      {/* 3. 自分の実戦盤面 1分意思決定ドリル（3択クイズ） */}
      <div className="space-y-2.5">
        <h5 className="text-xs font-black text-sky-300 flex items-center gap-1.5">
          <Brain className="w-4 h-4 text-sky-400" />
          実戦盤面 1分意思決定ドリル（タップして思考チェック）
        </h5>
        <div className="space-y-3">
          {drills.map((drill) => {
            const picked = selectedAnswers[drill.id];
            const answered = picked !== undefined;
            const isCorrect = picked === drill.correctIndex;
            return (
              <div key={drill.id} className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 space-y-2.5">
                <div className="text-xs font-black text-stone-100">{drill.title}</div>
                <p className="text-[11px] text-stone-300 leading-relaxed">{drill.situation}</p>
                <div className="space-y-1.5">
                  {drill.options.map((opt, idx) => {
                    const isThisCorrect = idx === drill.correctIndex;
                    const isThisPicked = picked === idx;
                    let cls = 'bg-stone-900 hover:bg-stone-800 border-stone-700 text-stone-200';
                    if (answered) {
                      if (isThisCorrect) {
                        cls = 'bg-emerald-950/60 border-emerald-500/70 text-emerald-200';
                      } else if (isThisPicked) {
                        cls = 'bg-rose-950/50 border-rose-500/70 text-rose-200';
                      } else {
                        cls = 'bg-stone-900/50 border-stone-800 text-stone-500';
                      }
                    }
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedAnswers((prev) => ({ ...prev, [drill.id]: idx }))}
                        className={`w-full text-left px-3 py-2 rounded-lg border text-[11px] font-bold transition cursor-pointer ${cls}`}
                      >
                        {String.fromCharCode(65 + idx)}. {opt}
                      </button>
                    );
                  })}
                </div>
                {answered && (
                  <div
                    className={`p-3 rounded-lg border text-[11px] space-y-1.5 ${
                      isCorrect
                        ? 'bg-emerald-950/30 border-emerald-700/60 text-emerald-200'
                        : 'bg-amber-950/30 border-amber-700/60 text-amber-200'
                    }`}
                  >
                    <div className="font-black flex items-center gap-1.5">
                      {isCorrect ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Sparkles className="w-3.5 h-3.5 text-amber-400" />}
                      <span>{isCorrect ? '正解！判断軸がブレていません' : `ポイント確認（正解は ${String.fromCharCode(65 + drill.correctIndex)}）`}</span>
                    </div>
                    <p className="leading-relaxed text-stone-200">{drill.explanation}</p>
                    <Link
                      href={drill.studyUrl}
                      className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 font-bold underline"
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>📘 {drill.studyLabel} ↗</span>
                    </Link>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. 今の弱点に効くゆにか記事 TOP 3 ＆ 5. 悪癖の卒業トラッカー */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 space-y-2.5">
          <h5 className="text-xs font-black text-amber-300 flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 text-amber-400" />
            今の弱点に効く ゆにか記事 TOP 3
          </h5>
          <div className="space-y-2">
            {recommendations.map((rec, i) => (
              <Link
                key={rec.key}
                href={rec.href}
                className="block p-2.5 rounded-lg bg-stone-900/90 hover:bg-stone-800 border border-stone-800 hover:border-amber-500/40 transition space-y-0.5"
              >
                <div className="text-[11px] font-black text-stone-100">
                  {i + 1}. 📘 {rec.title} ↗
                </div>
                <p className="text-[10px] text-stone-400 leading-snug">{rec.reason}</p>
              </Link>
            ))}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-stone-950 border border-stone-800 space-y-2.5">
          <h5 className="text-xs font-black text-emerald-300 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            悪癖の卒業トラッカー（5試合連続ゼロで卒業）
          </h5>
          <div className="space-y-2">
            {habitItems.map((h) => (
              <div
                key={h.key}
                className="p-2.5 rounded-lg bg-stone-900/80 border border-stone-800 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-stone-200 flex items-center gap-1">
                    {h.status === 'relapsed' && <Flame className="w-3 h-3 text-rose-400 shrink-0" />}
                    <span className="truncate">{h.label}</span>
                  </div>
                  <Link href={h.studyUrl} className="text-[10px] text-sky-400 hover:underline">
                    復習記事を開く ↗
                  </Link>
                </div>
                <span className={`px-2 py-0.5 rounded-md border text-[10px] font-black shrink-0 ${HABIT_STYLE[h.status]}`}>
                  {h.badgeText}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
