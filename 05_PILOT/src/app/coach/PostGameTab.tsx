'use client';

import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, AlertTriangle, TrendingUp, Eye } from 'lucide-react';
import PostGameDeepAnalyticsDashboard from './PostGameDeepAnalyticsDashboard';
import CoachReviewPanel from './CoachReviewPanel';
import MistakeClipsCard from './MistakeClipsCard';
import PostGameJournalCard from './PostGameJournalCard';
import MySoloQDashboard from './MySoloQDashboard';
import MissionCard from './MissionCard';
import HudSessionReviewCard from './HudSessionReviewCard';
import PostGameReadyCheckCard from './PostGameReadyCheckCard';
import LaneDiffCard from './LaneDiffCard';
import TacticScoreCard from './TacticScoreCard';
import { useCoachRiotId } from './riotIdContext';
import KnowledgeCardStrip from '@/components/KnowledgeCardStrip';
import {
  applyKnowledgeCardFeedback,
  loadKnowledgeCardsFromStorage,
  fetchKnowledgeCardsCached,
  postKnowledgeCardFeedback,
  queryPostGameCards,
  saveKnowledgeCardsToStorage,
  type KnowledgeCard,
  type KnowledgeFeedbackType,
  type TimePhase,
} from '@/lib/knowledgeCard';
import type { SituationTag } from '@/lib/vodPhase2';
import type { MatchClassificationResult } from '@/lib/matchClassification';

// 試合後タブ（旧ポータル /coach「3. 試合後」の移植）。2026-10-04
// 詳細分析（対面との実測比較）＋試合メモ・集団戦分析・自動振り返りの履歴と傾向・過去のソロQ記録をまとめる。
// ソロQ試合後の通知（/coach?tab=postgame&matchId=...）は、このタブで該当試合を開く。
// 2026-10-15: 自動振り返りの履歴と過去の振り返りメモは、選んだ試合と関係なく変わらないため
// 「📂 履歴」1つにまとめて最下部で閉じておく（ユーザー判断。10-08の「最初から開く」を上書き）。
// 閉じている間は中身を描画しないので、開くまで取得も走らない。

function Collapsible({
  title,
  badge,
  children,
  defaultOpen = false,
}: {
  title: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-2xl border border-stone-800 bg-stone-900/60">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-4 py-3 text-sm font-black text-white cursor-pointer"
      >
        <span className="flex items-center gap-2 flex-wrap text-left">
          <span>{title}</span>
          {badge}
        </span>
        {open ? <ChevronUp className="w-4 h-4 text-stone-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-stone-400 shrink-0" />}
      </button>
      {open && <div className="px-4 pb-4">{children}</div>}
    </section>
  );
}

export default function PostGameTab({ initialMatchId }: { initialMatchId?: string | null }) {
  const { riotId, setRiotId, loaded } = useCoachRiotId();
  const [matchId, setMatchId] = useState<string>(initialMatchId || '');
  const [vodFocusToken, setVodFocusToken] = useState<number>(0);
  const [selectedClassification, setSelectedClassification] = useState<{
    matchId: string;
    classification: MatchClassificationResult;
  } | null>(null);
  const [knowledgeContext, setKnowledgeContext] = useState<{
    matchId: string;
    championId: string;
    situationTags: SituationTag[];
    timePhase: TimePhase;
  } | null>(null);
  const [inlineInput, setInlineInput] = useState('');
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [showSample, setShowSample] = useState(false);
  const inlineInputRef = useRef<HTMLInputElement | null>(null);
  const [allKnowledgeCards, setAllKnowledgeCards] = useState<KnowledgeCard[]>([]);

  useEffect(() => {
    setAllKnowledgeCards(loadKnowledgeCardsFromStorage());
    fetchKnowledgeCardsCached().then(setAllKnowledgeCards);
    setSelectedClassification(null);
    setKnowledgeContext(null);
  }, [riotId]);

  // 厳格AND検索: 対象試合の自チャンピオン・状況タグ・時間帯が揃わない場合は0件（無関係カードを出さない）
  const postGameKnowledgeCards =
    knowledgeContext && (!matchId || knowledgeContext.matchId === matchId)
      ? queryPostGameCards(allKnowledgeCards, {
          championId: knowledgeContext.championId,
          situationTags: knowledgeContext.situationTags,
          timePhase: knowledgeContext.timePhase,
        })
      : [];

  const handleKnowledgeFeedback = (cardId: string, feedbackType: KnowledgeFeedbackType) => {
    const next = allKnowledgeCards.map((c) =>
      c.id === cardId ? applyKnowledgeCardFeedback(c, feedbackType) : c
    );
    setAllKnowledgeCards(next);
    saveKnowledgeCardsToStorage(next);
    postKnowledgeCardFeedback(cardId, feedbackType);
  };

  useEffect(() => {
    if (initialMatchId) setMatchId(initialMatchId);
  }, [initialMatchId]);

  const handleRegisterRiotId = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inlineInput.trim();
    if (!trimmed || !trimmed.includes('#')) {
      setInlineError('「名前#タグ」の形式で入力してください（例: Player#JP1）');
      inlineInputRef.current?.focus();
      return;
    }
    setInlineError(null);
    setRiotId(trimmed);
  };

  const handleOpenDeepAnalytics = (targetMatchId: string) => {
    setMatchId(targetMatchId);
    setVodFocusToken((n) => n + 1);
    if (typeof document !== 'undefined') {
      window.setTimeout(() => {
        document.getElementById('postgame-deep-analytics')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 60);
    }
  };

  const activeRiotId = riotId || (showSample ? 'SampleSummoner#JP1' : '');
  const sharedClassification =
    selectedClassification && (!matchId || selectedClassification.matchId === matchId)
      ? selectedClassification.classification
      : null;

  if (!loaded) {
    return (
      <div className="p-6 rounded-2xl bg-zinc-900/60 border border-zinc-800 text-center text-xs text-zinc-400">
        保存済みの Riot ID を確認中…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!activeRiotId ? (
        <div className="p-6 rounded-2xl bg-zinc-900/90 border border-amber-500/40 space-y-6">
          <div className="space-y-2 text-center max-w-lg mx-auto">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-400 flex items-center justify-center mx-auto mb-3">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-[11px] font-black text-amber-300">
              ⚠️ Riot IDが未登録です
            </div>
            <h3 className="text-base font-black text-white">Riot ID を登録して自動振り返りを表示</h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              「名前#タグ」を登録すると、生成済みの最新AI自動振り返り・0〜14分のレーン戦勝敗分岐点・定石遵守スコアをこの場で自動読み込みします（試合前の要点と共通保存）。
            </p>
          </div>

          {/* その場で登録・保存できるインラインフォーム（coach_riot_id へ保存） */}
          <form
            onSubmit={handleRegisterRiotId}
            className="flex flex-col sm:flex-row items-center gap-2 max-w-md mx-auto"
          >
            <input
              ref={inlineInputRef}
              type="text"
              value={inlineInput}
              onChange={(e) => {
                setInlineInput(e.target.value);
                if (inlineError) setInlineError(null);
              }}
              placeholder="名前#JP1"
              className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500"
            />
            <button
              type="submit"
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black shrink-0 transition cursor-pointer shadow-md"
            >
              保存して振り返りを表示
            </button>
          </form>
          {inlineError && (
            <p className="text-center text-xs font-bold text-rose-400">{inlineError}</p>
          )}

          {/* 見本ボタン */}
          <div className="text-center pt-1">
            <button
              type="button"
              onClick={() => setShowSample(true)}
              className="inline-flex items-center gap-1.5 text-xs text-amber-400 hover:text-amber-300 font-bold underline cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>入力すると何が見える？（見本・サンプル表示）</span>
            </button>
          </div>

          {/* 機能案内見本カード一覧 */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-zinc-800/80 text-xs">
            <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-850 space-y-1.5">
              <span className="font-bold text-amber-300 flex items-center gap-1.5 text-[11px]">
                今の課題（今日の課題）
              </span>
              <p className="text-zinc-400 text-[11px] leading-relaxed">
                前回の反省点を踏まえ、次の試合で意識すべき「1つの具体行動」を提示します。
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-850 space-y-1.5">
              <span className="font-bold text-emerald-300 flex items-center gap-1.5 text-[11px]">
                ⚖️ 0〜14分レーン分岐点
              </span>
              <p className="text-zinc-400 text-[11px] leading-relaxed">
                対面とのCS差・ゴールド差の推移から、レーン戦の勝敗がどこで決定づけられたかを実測特定。
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-850 space-y-1.5">
              <span className="font-bold text-cyan-300 flex items-center gap-1.5 text-[11px]">
                🤖 AI自動振り返り
              </span>
              <p className="text-zinc-400 text-[11px] leading-relaxed">
                ミスへのダメ出しではなく、「次はどう動けば勝てたか」の実戦改善アクションを自動抽出。
              </p>
            </div>
          </div>
        </div>
      ) : (
        // Riot ID を変えたら部品ごと作り直して、前の人のデータが残らないようにする
        <div key={activeRiotId} className="space-y-4">
          {showSample && !riotId && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-center justify-between">
              <span>👀 <strong>サンプル表示中:</strong> 実際のデータを見るには上のフォームに Riot ID を入力してください</span>
              <button
                type="button"
                onClick={() => setShowSample(false)}
                className="text-[11px] font-bold underline cursor-pointer hover:text-white"
              >
                サンプルを閉じる
              </button>
            </div>
          )}

          {/* SPEC 54: 試合後タブ冒頭の「読む順」目次 */}
          <nav
            aria-label="試合後タブの読む順"
            className="px-3.5 py-2.5 rounded-xl bg-zinc-900/80 border border-zinc-800 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs"
          >
            <span className="font-black text-amber-300 shrink-0">読む順：</span>
            <a href="#postgame-mission" className="text-zinc-200 hover:text-amber-300 font-bold transition">
              ① 今の課題
            </a>
            <span className="text-zinc-600">→</span>
            <a href="#postgame-reviews" className="text-zinc-200 hover:text-amber-300 font-bold transition">
              ② 自動振り返り（結論・メモ）
            </a>
            <span className="text-zinc-600">→</span>
            <a href="#postgame-mistake-clips" className="text-zinc-200 hover:text-cyan-300 font-bold transition">
              再生時刻付きミス集
            </a>
            <span className="text-zinc-600">→</span>
            <a href="#postgame-deep-analytics" className="text-zinc-200 hover:text-amber-300 font-bold transition">
              ③ 試合を選んで深掘り分析
            </a>
            <span className="text-zinc-600">→</span>
            <a href="#postgame-detail-scores" className="text-zinc-200 hover:text-amber-300 font-bold transition">
              ④ 詳細スコア
            </a>
          </nav>

          {/* 連戦LP溶かしブレーキ（1タップ状態チェック × 連敗ストッパー連動） */}
          <PostGameReadyCheckCard riotId={activeRiotId} />

          {/* ① 今の課題（今日の課題） */}
          <div id="postgame-mission" className="scroll-mt-20">
            <MissionCard riotId={activeRiotId} />
          </div>

          {/* ①-B HUD 1秒ログ答え合わせ ＆ 直近5戦の癖チェック */}
          <HudSessionReviewCard />

          {/* ② 自動振り返り（最新1件のみ初期展開、2件目以降は折りたたみ） */}
          <section id="postgame-reviews" className="scroll-mt-20 rounded-2xl border border-amber-500/30 bg-stone-900/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 pb-2.5">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-amber-400" />
                <span>自動振り返り（最新履歴 ＆ ひとことメモ）</span>
              </h3>
              <span className="text-[10px] font-bold text-zinc-400">
                対象ID: <strong className="text-amber-300">{activeRiotId}</strong>
              </span>
            </div>
            {/* メモの役割説明は初期折りたたみにして視界ノイズを抑える（2026-12-29 スリム化） */}
            <details className="rounded-xl bg-zinc-950/60 border border-zinc-800 px-3 py-2 text-[11px] text-zinc-400">
              <summary className="cursor-pointer font-bold text-zinc-300 select-none">
                ▶ メモの置き場所・使い分けを見る
              </summary>
              <div className="pt-2 leading-relaxed space-y-1">
                <p>・<strong className="text-zinc-200">ひとことメモ</strong>（この一覧）：次回の同対面向けメモ帳へ保存。</p>
                <p>・<strong className="text-zinc-200">試合後感想→AI自動分割</strong>（下パネル）：自由記述を対面・自チャンプ・マクロ・次戦HUDへ一括仕分け。</p>
                <p>・<strong className="text-zinc-200">振り返りメモ</strong>（③深掘り分析内）：試合ごとの個別振り返り記録として保存。</p>
              </div>
            </details>
            <CoachReviewPanel summonerName={activeRiotId} onOpenDeepAnalytics={handleOpenDeepAnalytics} />
          </section>

          {/* 再生時刻付きミス集（自分の死亡シーン × ライブラリ動画の再生時刻リンク） */}
          <MistakeClipsCard
            summonerName={activeRiotId}
            onOpenDeepAnalytics={handleOpenDeepAnalytics}
          />

          {/* 📝 試合後の感想メモ → AI自動分割＆ノウハウ吸収 */}
          <PostGameJournalCard
            defaultChampion={knowledgeContext?.championId || ''}
          />

          {/* SPEC 67 (104): 読む順①②の後、③深掘りの前に置く補助情報（番号なし） */}
          <KnowledgeCardStrip
            title="📚 試合後の振り返り Knowledge Card"
            cards={postGameKnowledgeCards}
            onFeedback={handleKnowledgeFeedback}
          />

          {/* SPEC 55: 30/30/40ルールの心構え（初期折りたたみで視界をすっきり保つ） */}
          <details className="px-3.5 py-2 rounded-xl bg-zinc-900/60 border border-zinc-800/80 text-[11px] text-zinc-400">
            <summary className="cursor-pointer font-bold text-zinc-300 select-none">
              ▶ 心構え（30/30/40ルール）を読む
            </summary>
            <p className="pt-2 leading-relaxed">
              ソロキューはおおよそ30%が実力関係なく勝ち、30%が実力関係なく負け、残りの40%が自分の実力と判断で決まると言われます。結果だけでなく、自分で動かせる判断の質を振り返りましょう。
            </p>
          </details>

          {/* 選択中試合の分類サマリーバー（PostGameDeepAnalyticsDashboard の確定判定を試合後タブ全体で共有） */}
          {sharedClassification && (
            <div className={`px-3.5 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
              sharedClassification.category === 'unavoidable_loss'
                ? 'bg-rose-950/25 border-rose-800/60'
                : sharedClassification.category === 'free_win'
                ? 'bg-sky-950/25 border-sky-800/60'
                : 'bg-zinc-900/70 border-zinc-800'
            }`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-zinc-400">選択中試合の分類:</span>
                <span className={`px-2 py-0.5 rounded text-[11px] font-black border ${
                  sharedClassification.category === 'unavoidable_loss'
                    ? 'bg-rose-600/20 text-rose-300 border-rose-600/50'
                    : sharedClassification.category === 'free_win'
                    ? 'bg-sky-600/20 text-sky-300 border-sky-600/50'
                    : 'bg-indigo-600/20 text-indigo-300 border-indigo-600/50'
                }`}>
                  {sharedClassification.label}
                </span>
                <span className="text-[10px] font-mono text-zinc-400">
                  弱点集計重み ×{sharedClassification.weaknessWeight}
                  {sharedClassification.category === 'unavoidable_loss' ? '（軽減）' : ''}
                </span>
              </div>
              {/* SPEC 68 (105): 分類・重みの説明はこの分類バー1か所に集約する */}
              <span className="w-full text-[10px] text-zinc-400 leading-relaxed">
                弱点集計重みは、弱点の集計でこの試合をどれだけ重く数えるかの倍率です（×1が通常、不可抗力負けは×0.35で軽く数えます）。他のカードでは分類名だけを表示します。
              </span>
              {sharedClassification.evidenceBadges.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {sharedClassification.evidenceBadges.slice(0, 4).map((badge, i) => (
                    <span
                      key={i}
                      className="px-1.5 py-0.5 rounded bg-zinc-950/90 border border-zinc-800 text-[10px] font-mono text-zinc-300"
                    >
                      {badge}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ③ 1試合の深層分析 */}
          <div id="postgame-deep-analytics" className="scroll-mt-16">
            <PostGameDeepAnalyticsDashboard
              summonerName={activeRiotId}
              controlledMatchId={matchId || undefined}
              onSelectMatchId={setMatchId}
              onMatchClassificationChange={(cls, resolvedMatchId, ctx) => {
                setSelectedClassification(cls ? { matchId: resolvedMatchId, classification: cls } : null);
                setKnowledgeContext(ctx ? { matchId: resolvedMatchId, ...ctx } : null);
              }}
              focusVodToken={vodFocusToken}
            />
          </div>

          {/* ④ 補助スコア（初期折りたたみ：開いた時だけ詳細を取得） */}
          <div id="postgame-detail-scores" className="scroll-mt-20">
            <Collapsible
              title="詳細スコア（0〜14分レーン差・定石遵守スコア）"
              badge={
                sharedClassification ? (
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-black border ${
                      sharedClassification.category === 'unavoidable_loss'
                        ? 'bg-rose-950/60 text-rose-300 border-rose-700/70'
                        : sharedClassification.category === 'free_win'
                        ? 'bg-sky-950/60 text-sky-300 border-sky-700/70'
                        : 'bg-indigo-950/60 text-indigo-300 border-indigo-700/70'
                    }`}
                    title={sharedClassification.summaryLine}
                  >
                    {sharedClassification.label}
                  </span>
                ) : null
              }
            >
              <div className="space-y-4 pt-2">
                <LaneDiffCard
                  riotId={activeRiotId}
                  matchId={matchId || undefined}
                  sharedClassification={sharedClassification}
                />
                <TacticScoreCard
                  riotId={activeRiotId}
                  matchId={matchId || undefined}
                  sharedClassification={sharedClassification}
                />
              </div>
            </Collapsible>
          </div>

          {/* 旧自己記録の履歴パネル */}
          <Collapsible title="過去の自己記録履歴（2026-08-25以前）">
            <div className="space-y-2 pt-1">
              <MySoloQDashboard />
            </div>
          </Collapsible>
        </div>
      )}
    </div>
  );
}
