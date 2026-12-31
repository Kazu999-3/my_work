'use client';

import LiteMarkdown from "@/components/LiteMarkdown";
import Link from 'next/link';
import { useState, useEffect, useCallback } from 'react';
import { getChampionJaName } from '@/app/_champions/champDisplayHelper';
import { localizeCoachText } from '@/lib/localizeCoachText';
import { saveNextMatchRule } from '@/lib/nextMatchRule';
import type { MatchClassificationBadgeInfo } from '@/lib/matchClassification';

// ============================================================
// 自動振り返りの履歴 ＆ 傾向分析（2026-09-30新設）
//
// 1時間おきの pg_cron（poll-soloq-coach、毎時25分）が /api/cron/soloq-coach を呼び、新しいランク戦を検知するたびに
// AI振り返りを生成して coach_analyses へ保存している（調査時点で86件、直近30日で14件）。
// サーバー側には一覧用の mode=history と傾向集計用の mode=trends が前からあったが、
// **どの画面からも呼ばれていなかった**ため、貯まった振り返りは通知本文
// （500字で切り詰められる）以外から読めない状態だった。ここで配線する。
//
// コスト: 履歴一覧(mode=history)はDB読みだけでLLMを使わないので自動で取得する。
//         傾向分析(mode=trends)はGeminiを1回呼ぶので、ボタンで明示的に実行させる
//         （Geminiの日次クォータは実際に枯渇するため、開くだけで消費させない）。
// ============================================================

// SPEC 67-6.1: 生の例外文（ブラウザの「Load failed」等）を画面に出さない。
// サーバーが返した平易な日本語の文言だけを通し、それ以外は定型の案内に置き換える。
const plainErrorMessage = (raw: unknown, fallback: string): string => {
  const text = typeof raw === 'string' ? raw.trim() : '';
  return text && /[ぁ-んァ-ヶ一-龠]/.test(text) ? text : fallback;
};

interface Analysis {
  matchId: string;
  queueId?: number;
  win: boolean;
  champion: string;
  enemyChampion: string | null;
  role: string;
  kda: string;
  kdaRatio: string;
  csPerMin: string;
  visionPerMin: string;
  weaknesses: string[];
  advice: string;
  focus: string | null;
  focusAchieved: boolean | null;
  matchClassification?: MatchClassificationBadgeInfo | null;
  playedAt?: string | null;
  createdAt: string;
}

export default function CoachReviewPanel({
  summonerName,
  onOpenDeepAnalytics,
}: {
  summonerName?: string;
  onOpenDeepAnalytics?: (matchId: string) => void;
}) {
  const [analyses, setAnalyses] = useState<Analysis[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // SPEC 53: 初期表示は最新1件のみ展開し、2件目以降は折りたたみ（縦長スクロール解消）
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const [trendSummary, setTrendSummary] = useState<string>('');
  const [trendQueueScope, setTrendQueueScope] = useState<'solo' | 'normal' | null>(null);
  const [trendBreakdown, setTrendBreakdown] = useState<{
    freeWin: number;
    unavoidableLoss: number;
    contested: number;
    contestedWin?: number;
    contestedLoss?: number;
    unavoidableLossWeight: number;
  } | null>(null);
  const [trendLoading, setTrendLoading] = useState<'solo' | 'normal' | null>(null);
  const [trendError, setTrendError] = useState('');
  // SPEC 65: 履歴のキュー絞り込み（ランク／フレックス／ノーマルを別枠で見る）
  const [queueFilter, setQueueFilter] = useState<'all' | 'solo' | 'flex' | 'normal'>('all');
  // 2027 Phase C: 不可抗力負けは初期折りたたみにして勝負試合を前面表示する
  const [hideUnavoidable, setHideUnavoidable] = useState<boolean>(true);

  // SPEC 27: 自動振り返り各行の「ひとことメモ」入力状態（matchId ごとに管理）
  const [memoDrafts, setMemoDrafts] = useState<Record<string, string>>({});
  const [memoSaving, setMemoSaving] = useState<Record<string, boolean>>({});
  const [memoFeedback, setMemoFeedback] = useState<Record<string, { ok: boolean; message: string; savedText?: string }>>({});
  const [pinnedMatchId, setPinnedMatchId] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState<Record<string, boolean>>({});
  const [regenError, setRegenError] = useState<Record<string, string>>({});
  // SPEC 76: 手動同期（毎朝の自動実行を待たずに新着試合を取り込む）
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const pinNextMatchRuleFromReview = (a: Analysis) => {
    const actionMatch = (a.advice || '').match(/次戦のアクション[\s\S]*?(?:\n1\.\s*|・)([^\n]+)/);
    const candidate =
      (actionMatch && actionMatch[1]) ||
      (a.weaknesses && a.weaknesses[0]) ||
      `${getChampionJaName(a.champion)} の序盤テンポとデス回避を徹底する`;
    const cleanRule = localizeCoachText(candidate).replace(/[*`]/g, '').trim().slice(0, 80);
    saveNextMatchRule({
      id: `review_${a.matchId}`,
      title: `${getChampionJaName(a.champion)} 振り返り課題`,
      actionRule: cleanRule,
      triggerEvidence: a.enemyChampion ? `vs ${getChampionJaName(a.enemyChampion)}` : a.kda,
    });
    setPinnedMatchId(a.matchId);
  };

  const isSampleSummoner = summonerName === 'SampleSummoner#JP1';

  const loadHistory = useCallback(async () => {
    if (!summonerName || isSampleSummoner) { setLoading(false); setError(''); setAnalyses([]); return; }
    setLoading(true); setError('');
    // SPEC 67-6.1 / SPEC 82: 履歴取得は読み取りのみのため、失敗時は1回だけ自動で再試行する。
    // 再試行で成功した場合はエラー帯を残さず、最終試行が失敗した時だけ平易なエラー帯を出す。
    const maxAttempts = 2;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const res = await fetch('/api/coach/reviews', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'history', limit: 50, summoner: summonerName }),
        });
        const data = await res.json().catch(() => null);
        if (!data) throw new Error('サーバーから正常な応答がありませんでした。再試行してください。');
        if (!res.ok) {
          throw new Error(plainErrorMessage(data.error, '自動振り返りの取得に失敗しました。再試行してください。'));
        }
        const list: Analysis[] = data.analyses || [];
        setError('');
        setAnalyses(list);
        const firstContested = list.find((item) => item.matchClassification?.category !== 'unavoidable_loss');
        const initialOpenId = firstContested?.matchId ?? list[0]?.matchId;
        setExpanded(initialOpenId ? new Set([initialOpenId]) : new Set());
        setLoading(false);
        return;
      } catch (e: any) {
        const isNetworkFailure = e instanceof TypeError;
        const isLastAttempt = attempt >= maxAttempts - 1;
        if (!isLastAttempt) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          continue;
        }
        setError(
          isNetworkFailure
            ? '通信に失敗しました。接続を確認して再試行してください。'
            : plainErrorMessage(e?.message, '自動振り返りの取得に失敗しました。再試行してください。'),
        );
      }
    }
    setLoading(false);
  }, [summonerName, isSampleSummoner]);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const saveQuickMemo = async (a: Analysis) => {
    const text = (memoDrafts[a.matchId] || '').trim();
    if (!text || !a.enemyChampion) return;
    setMemoSaving((prev) => ({ ...prev, [a.matchId]: true }));
    setMemoFeedback((prev) => {
      const next = { ...prev };
      delete next[a.matchId];
      return next;
    });
    try {
      const res = await fetch('/api/soloq/reflections', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memoOnly: true,
          matchId: a.matchId,
          champion: a.champion,
          enemyChampion: a.enemyChampion,
          matchupMemo: text,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(plainErrorMessage(data?.error || data?.matchupSync?.message, 'メモの保存に失敗しました。再試行してください。'));
      }
      setMemoDrafts((prev) => ({ ...prev, [a.matchId]: '' }));
      setMemoFeedback((prev) => ({
        ...prev,
        [a.matchId]: {
          ok: true,
          message: data.matchupSync?.message || 'メモを保存しました（次回の試合前の要点に表示されます）',
          savedText: text,
        },
      }));
    } catch (e: any) {
      setMemoFeedback((prev) => ({
        ...prev,
        [a.matchId]: { ok: false, message: plainErrorMessage(e?.message, 'メモの保存に失敗しました。再試行してください。') },
      }));
    } finally {
      setMemoSaving((prev) => ({ ...prev, [a.matchId]: false }));
    }
  };

  const runTrends = async (scope: 'solo' | 'normal') => {
    setTrendLoading(scope); setTrendError('');
    try {
      const res = await fetch('/api/coach/reviews', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'trends', summoner: summonerName, queueScope: scope }),
      });
      const data = await res.json().catch(() => null);
      if (!data) throw new Error('サーバーから正常な応答がありませんでした。再試行してください。');
      if (!res.ok) throw new Error(plainErrorMessage(data.error, '傾向分析に失敗しました。再試行してください。'));
      if (!data.summary) throw new Error(plainErrorMessage(data.message, '集計できるデータが足りません'));
      setTrendSummary(data.summary);
      setTrendQueueScope(data.queueScope === 'normal' ? 'normal' : 'solo');
      setTrendBreakdown(data.classificationBreakdown || null);
    } catch (e: any) {
      setTrendError(plainErrorMessage(e?.message, '傾向分析に失敗しました。再試行してください。'));
    } finally {
      setTrendLoading(null);
    }
  };

  const runSync = async () => {
    if (syncing || isSampleSummoner) return;
    setSyncing(true);
    setSyncMessage(null);
    try {
      // 認証はセッションCookieで通る（proxy.ts は Bearer が無ければセッション検証へ進む）。
      const res = await fetch('/api/cron/soloq-coach', {
        method: 'GET',
        credentials: 'include',
      });
      const data = await res.json().catch(() => null);
      if (!data) throw new Error('サーバーから正常な応答がありませんでした。再試行してください。');
      if (!res.ok) throw new Error(plainErrorMessage(data.error, '同期に失敗しました。再試行してください。'));
      const fetchErrors: { riotId: string; message: string }[] = Array.isArray(data.normalFetchErrors)
        ? data.normalFetchErrors
        : [];
      const errorNote = fetchErrors.length > 0
        ? `ノーマルの取得でエラーがありました（${fetchErrors.map((e) => e.riotId).join('、')}）。`
        : '';
      if (data.skipped) {
        setSyncMessage({ ok: false, text: plainErrorMessage(data.reason, '同期を見送りました。しばらくしてから再試行してください。') });
      } else if (data.noGame) {
        setSyncMessage({ ok: fetchErrors.length === 0, text: `取り込める試合が見つかりませんでした。${errorNote}` });
      } else if (data.noNew) {
        setSyncMessage({ ok: fetchErrors.length === 0, text: `新しい試合はありませんでした。${errorNote}` });
      } else {
        const remainingTotal = data.remaining
          ? (data.remaining.solo || 0) + (data.remaining.flex || 0) + (data.remaining.normal || 0)
          : 0;
        const remainingNote = remainingTotal > 0
          ? `残り${remainingTotal}件は次回の自動実行か、もう一度同期すると取り込めます。`
          : '';
        setSyncMessage({
          ok: fetchErrors.length === 0,
          text: `同期しました。新しい振り返りを${data.count ?? 0}件生成しました。${remainingNote}${errorNote}`,
        });
      }
      await loadHistory();
    } catch (e: any) {
      setSyncMessage({
        ok: false,
        text: e instanceof TypeError
          ? '通信に失敗しました。接続を確認して再試行してください。'
          : plainErrorMessage(e?.message, '同期に失敗しました。再試行してください。'),
      });
    } finally {
      setSyncing(false);
    }
  };

  const regenerateReview = async (a: Analysis) => {
    if (!summonerName || regenerating[a.matchId]) return;
    setRegenerating((prev) => ({ ...prev, [a.matchId]: true }));
    setRegenError((prev) => {
      const next = { ...prev };
      delete next[a.matchId];
      return next;
    });
    try {
      const res = await fetch('/api/coach/reviews', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'regenerate',
          summoner: summonerName,
          match_id: a.matchId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!data) throw new Error('サーバーから正常な応答がありませんでした。再試行してください。');
      if (!res.ok) throw new Error(plainErrorMessage(data.error, '再生成に失敗しました。再試行してください。'));
      if (data.analysis) {
        setAnalyses((prev) =>
          prev.map((item) =>
            item.matchId === a.matchId
              ? { ...data.analysis, playedAt: item.playedAt ?? null }
              : item,
          ),
        );
      }
    } catch (e: any) {
      setRegenError((prev) => ({
        ...prev,
        [a.matchId]: plainErrorMessage(e?.message, '再生成に失敗しました。再試行してください。'),
      }));
    } finally {
      setRegenerating((prev) => ({ ...prev, [a.matchId]: false }));
    }
  };

  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleString('ja-JP', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  // SPEC 65: キューグループ別の件数と絞り込み（queueId 不明は「すべて」にだけ含める）
  const queueGroupOf = (a: Analysis): 'solo' | 'flex' | 'normal' | 'other' =>
    a.queueId === 420 ? 'solo'
      : a.queueId === 440 ? 'flex'
      : a.queueId === 400 || a.queueId === 430 || a.queueId === 480 || a.queueId === 490 ? 'normal'
      : 'other';
  const queueCounts = {
    all: analyses.length,
    solo: analyses.filter((a) => queueGroupOf(a) === 'solo').length,
    flex: analyses.filter((a) => queueGroupOf(a) === 'flex').length,
    normal: analyses.filter((a) => queueGroupOf(a) === 'normal').length,
  };
  const queueFiltered = queueFilter === 'all'
    ? analyses
    : analyses.filter((a) => queueGroupOf(a) === queueFilter);
  const unavoidableCount = queueFiltered.filter(
    (a) => a.matchClassification?.category === 'unavoidable_loss',
  ).length;
  const filteredAnalyses = hideUnavoidable
    ? queueFiltered.filter((a) => a.matchClassification?.category !== 'unavoidable_loss')
    : queueFiltered;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm text-zinc-400 min-w-0 flex-1">
          毎朝の自動実行で生成された振り返りです。まだ解析されていない試合は履歴に出ません。通知では要点だけが届くので、全文はここで読めます。
        </p>
        <button
          type="button"
          onClick={() => runSync()}
          disabled={syncing || isSampleSummoner || !summonerName}
          className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-black transition-colors disabled:opacity-50 cursor-pointer shrink-0"
        >
          {syncing ? '同期中…' : '今すぐ同期'}
        </button>
      </div>
      {syncing && (
        <p className="text-[11px] text-zinc-400">
          新しい試合を探して振り返りを生成しています。数分かかる場合があります。この画面のままお待ちください。
        </p>
      )}
      {syncMessage && (
        <p
          role={syncMessage.ok ? 'status' : 'alert'}
          className={`text-xs ${syncMessage.ok ? 'text-emerald-300' : 'text-rose-400'}`}
        >
          {syncMessage.ok ? '✅' : '❌'} {syncMessage.text}
        </p>
      )}

      {/* 傾向分析（Geminiを使うのでボタン実行） */}
      <div className="rounded-xl border border-zinc-800 dark:border-stone-700/60 bg-zinc-900/60 dark:bg-stone-900/60 p-3.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-black text-zinc-100 dark:text-stone-100">蓄積した振り返りの傾向分析</div>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              繰り返し出ている弱点と「今の課題（次の3試合）」をまとめます。ランク（ソロキュー）とノーマルは混ぜず、別々に集計します。全機能無料（有料プランなし）・1日の無料枠を共有するため、ボタンを押した時だけAIを実行します。
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-1.5">
            <button
              onClick={() => runTrends('solo')}
              disabled={trendLoading !== null || isSampleSummoner || !summonerName}
              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black transition-colors disabled:opacity-50 cursor-pointer"
            >
              {trendLoading === 'solo' ? '分析中…' : 'ランクの傾向'}
            </button>
            <button
              onClick={() => runTrends('normal')}
              disabled={trendLoading !== null || isSampleSummoner || !summonerName}
              className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-black transition-colors disabled:opacity-50 cursor-pointer"
            >
              {trendLoading === 'normal' ? '分析中…' : 'ノーマルの傾向'}
            </button>
          </div>
        </div>
        {trendError && <p className="text-xs text-rose-400 dark:text-rose-400">❌ {trendError}</p>}
        {trendSummary && (
          <div className="rounded-lg bg-zinc-900 dark:bg-stone-800/60 px-3 py-2 text-xs text-zinc-200 dark:text-stone-200 whitespace-pre-wrap leading-relaxed space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 mb-1">
              {trendQueueScope && (
                <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded border ${
                  trendQueueScope === 'normal'
                    ? 'bg-teal-950/60 text-teal-300 border-teal-700/70'
                    : 'bg-amber-950/60 text-amber-300 border-amber-700/70'
                }`}>
                  対象: {trendQueueScope === 'normal' ? 'ノーマル戦のみ（ランクとは別枠）' : 'ソロキュー（ランク）のみ'}
                </span>
              )}
              {trendBreakdown && (
                <span className="inline-block text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-950/80 text-zinc-300 border border-zinc-700/70">
                  試合分類: 勝負{trendBreakdown.contested}（勝ち{trendBreakdown.contestedWin ?? '-'}・負け{trendBreakdown.contestedLoss ?? '-'}） / 拾い勝ち{trendBreakdown.freeWin} / 不可抗力負け{trendBreakdown.unavoidableLoss}
                </span>
              )}
            </div>
            <div>{localizeCoachText(trendSummary)}</div>
          </div>
        )}
      </div>

      {/* 自動振り返りの一覧 */}
      {isSampleSummoner ? (
        <p className="text-xs text-amber-300/90 py-3">
          サンプル表示中のため、自動振り返り履歴は Riot ID を登録すると自動で読み込まれます。
        </p>
      ) : loading ? (
        <div className="py-6 text-center text-xs text-zinc-500">読み込み中…</div>
      ) : error ? (
        <div
          role="alert"
          className="px-3 py-2.5 rounded-xl bg-rose-950/60 border border-rose-700/70 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs"
        >
          <span className="text-rose-200">
            <strong className="font-black">自動振り返りの取得に失敗しました。</strong>
            {error}
          </span>
          <button
            type="button"
            onClick={() => loadHistory()}
            className="ml-auto px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/60 text-rose-200 font-black cursor-pointer shrink-0"
          >
            再試行
          </button>
        </div>
      ) : analyses.length === 0 ? (
        <p className="text-sm text-zinc-400 py-4">
          まだ自動振り返りがありません。ランク戦・ノーマル戦が終わると自動で生成されます。
        </p>
      ) : (
        <div className="space-y-2">
          {/* SPEC 56 (高2): 母集団（対象ID・キュー種別・期間・件数）を明示 */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                対象: <strong className="text-zinc-200">{summonerName}</strong> ／ 直近{analyses.length}件中{filteredAnalyses.length}件を表示（クリックで開閉）
              </span>
              {unavoidableCount > 0 && (
                <button
                  type="button"
                  onClick={() => setHideUnavoidable((v) => !v)}
                  className={`px-2 py-0.5 rounded-md border text-[10px] font-bold transition cursor-pointer ${
                    hideUnavoidable
                      ? 'border-amber-500/50 bg-amber-950/40 text-amber-200 hover:bg-amber-900/50'
                      : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500'
                  }`}
                >
                  {hideUnavoidable
                    ? `🛡️ 不可抗力負け ${unavoidableCount}件を折りたたみ中（表示する）`
                    : `🛡️ 不可抗力負け ${unavoidableCount}件を表示中（折りたたむ）`}
                </button>
              )}
            </div>
            {filteredAnalyses.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  if (expanded.size >= filteredAnalyses.length) {
                    setExpanded(new Set([filteredAnalyses[0].matchId]));
                  } else {
                    setExpanded(new Set(filteredAnalyses.map((x) => x.matchId)));
                  }
                }}
                className="text-amber-300 hover:text-amber-200 font-bold underline cursor-pointer"
              >
                {expanded.size >= filteredAnalyses.length ? '最新1件だけに戻す' : 'すべて展開する'}
              </button>
            )}
          </div>
          {/* SPEC 65: キュー絞り込み（ランク／フレックス／ノーマル別枠） */}
          <div className="flex flex-wrap gap-1.5">
            {([
              { key: 'all', label: 'すべて' },
              { key: 'solo', label: 'ソロキュー' },
              { key: 'flex', label: 'フレックス' },
              { key: 'normal', label: 'ノーマル' },
            ] as const).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setQueueFilter(opt.key)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                  queueFilter === opt.key
                    ? 'bg-amber-500 text-white border-amber-500'
                    : 'bg-zinc-900 text-zinc-300 border-zinc-700 hover:bg-zinc-800'
                }`}
              >
                {opt.label}（{queueCounts[opt.key]}）
              </button>
            ))}
          </div>
          {filteredAnalyses.length === 0 && (
            <p className="text-sm text-zinc-400 py-4">
              この枠の自動振り返りはまだありません。試合が終わると自動で生成されます。
            </p>
          )}
          {filteredAnalyses.map((a) => {
            const open = expanded.has(a.matchId);
            return (
              <div
                key={a.matchId}
                className="rounded-xl border border-zinc-800 dark:border-stone-700/60 bg-zinc-900/60 dark:bg-stone-900/60 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpanded((prev) => { const next = new Set(prev); if (open) next.delete(a.matchId); else next.add(a.matchId); return next; })}
                  className="w-full flex flex-wrap items-center gap-2 px-3.5 py-2.5 text-left hover:bg-zinc-950 dark:hover:bg-stone-800/40 transition-colors cursor-pointer"
                >
                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border shrink-0 ${
                      a.win
                        ? 'bg-emerald-950/30 text-emerald-400 border-emerald-700'
                        : 'bg-rose-950/30 text-rose-400 border-rose-700'
                    }`}
                  >
                    {a.win ? '勝' : '負'}
                  </span>
                  {(() => {
                    const isFlex = a.queueId === 440;
                    const isNormal = a.queueId === 400 || a.queueId === 430 || a.queueId === 480 || a.queueId === 490;
                    const isSolo = a.queueId === 420;
                    const cls = isFlex
                      ? 'bg-indigo-950/50 text-indigo-300 border-indigo-700/70'
                      : isNormal
                        ? 'bg-teal-950/50 text-teal-300 border-teal-700/70'
                        : isSolo
                          ? 'bg-zinc-800/80 text-zinc-300 border-zinc-700'
                          : 'bg-zinc-900 text-zinc-400 border-zinc-800';
                    const label = isFlex ? 'フレックス' : isNormal ? 'ノーマル' : isSolo ? 'ソロキュー' : 'キュー不明';
                    return (
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${cls}`}>
                        {label}
                      </span>
                    );
                  })()}
                  {a.matchClassification && (
                    <span
                      className={`text-[10px] font-black px-1.5 py-0.5 rounded border shrink-0 ${
                        a.matchClassification.category === 'unavoidable_loss'
                          ? 'bg-rose-950/60 text-rose-300 border-rose-700/70'
                          : a.matchClassification.category === 'free_win'
                          ? 'bg-sky-950/60 text-sky-300 border-sky-700/70'
                          : 'bg-indigo-950/60 text-indigo-300 border-indigo-700/70'
                      }`}
                      title={
                        a.matchClassification.summaryLine ||
                        a.matchClassification.label
                      }
                    >
                      {a.matchClassification.shortLabel}
                    </span>
                  )}
                  <span className="text-xs font-black text-zinc-100 dark:text-stone-100 truncate">
                    {getChampionJaName(a.champion)}
                    {a.enemyChampion ? ` vs ${getChampionJaName(a.enemyChampion)}` : ''}
                  </span>
                  <span className="text-[11px] text-zinc-400 font-mono">
                    {a.kda} ({a.kdaRatio})
                  </span>
                  <span className="text-[10px] text-zinc-500 ml-auto shrink-0" title={`振り返り生成: ${fmtDate(a.createdAt)}`}>
                    {a.playedAt ? `試合 ${fmtDate(a.playedAt)}` : `生成 ${fmtDate(a.createdAt)}`}
                  </span>
                </button>

                {open && (
                  <div className="px-3.5 pb-3 space-y-2 border-t border-zinc-800 dark:border-stone-800 pt-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                      <div className="flex flex-wrap gap-3">
                        <span>ロール: {({ JUNGLE: 'JG', UTILITY: 'SUP', MIDDLE: 'MID', BOTTOM: 'ADC', TOP: 'TOP' } as Record<string, string>)[(a.role || '').toUpperCase()] || a.role || '—'}</span>
                        <span>CS/分: {a.csPerMin}</span>
                        <span>視界スコア/分: {a.visionPerMin}</span>
                        {a.playedAt && <span className="text-zinc-500">生成: {fmtDate(a.createdAt)}</span>}
                      </div>
                      {onOpenDeepAnalytics && (
                        <button
                          type="button"
                          onClick={() => onOpenDeepAnalytics(a.matchId)}
                          className="px-2.5 py-1 rounded-lg bg-cyan-950/50 hover:bg-cyan-900/60 border border-cyan-700/70 text-cyan-200 text-[11px] font-bold transition cursor-pointer"
                        >
                          🎬 この試合の深層分析・VOD検証を見る
                        </button>
                      )}
                    </div>
                    {a.matchClassification && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="font-bold text-zinc-400">試合分類:</span>
                        <span className={`px-1.5 py-0.5 rounded font-black border ${
                          a.matchClassification.category === 'unavoidable_loss'
                            ? 'bg-rose-950/60 text-rose-300 border-rose-700/70'
                            : a.matchClassification.category === 'free_win'
                            ? 'bg-sky-950/60 text-sky-300 border-sky-700/70'
                            : 'bg-indigo-950/60 text-indigo-300 border-indigo-700/70'
                        }`}>
                          {a.matchClassification.label}
                        </span>
                        {a.matchClassification.evidenceBadges?.slice(0, 3).map((b, i) => (
                          <span key={i} className="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 font-mono text-zinc-300">
                            {b}
                          </span>
                        ))}
                      </div>
                    )}
                    {a.weaknesses.length > 0 && (
                      <div className="text-xs">
                        <span className="font-bold text-zinc-300 dark:text-stone-200">弱点: </span>
                        <span className="text-zinc-400">{a.weaknesses.map((w) => localizeCoachText(w)).join(' / ')}</span>
                      </div>
                    )}
                    {a.focus && (
                      <div className="text-xs">
                        <span className="font-bold text-zinc-300 dark:text-stone-200">今の課題（次の試合）: </span>
                        <span className="text-zinc-400">{localizeCoachText(a.focus)}</span>
                        {a.focusAchieved !== null && (
                          <span className={`ml-1.5 text-[10px] font-bold ${a.focusAchieved ? 'text-emerald-400' : 'text-zinc-500'}`}>
                            {a.focusAchieved ? '（達成）' : '（未達）'}
                          </span>
                        )}
                      </div>
                    )}
                    {a.advice && (
                      <LiteMarkdown
                        text={localizeCoachText(a.advice)}
                        className="rounded-lg bg-zinc-900 dark:bg-stone-800/60 px-3 py-2 text-xs text-zinc-200 dark:text-stone-200 leading-relaxed space-y-0.5"
                      />
                    )}

                    {/* Phase 5: 次戦ルール1タップピン留め ＆ 対策動画復習リンク */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => pinNextMatchRuleFromReview(a)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                          pinnedMatchId === a.matchId
                            ? 'bg-emerald-950/40 text-emerald-300 border-emerald-700/70'
                            : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/40'
                        }`}
                      >
                        {pinnedMatchId === a.matchId ? '✅ 次戦の要点と小窓にセット済み' : '📌 次戦のルールにセット'}
                      </button>
                      <Link
                        href={`/library?q=${encodeURIComponent(a.enemyChampion || a.champion)}`}
                        className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-bold transition"
                      >
                        🎬 {getChampionJaName(a.enemyChampion || a.champion)} の動画・記事で復習 ▶
                      </Link>
                      <button
                        type="button"
                        onClick={() => regenerateReview(a)}
                        disabled={!!regenerating[a.matchId] || isSampleSummoner || !summonerName}
                        className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-bold transition disabled:opacity-50 cursor-pointer"
                      >
                        {regenerating[a.matchId] ? '再生成中…' : '🔄 再生成'}
                      </button>
                    </div>
                    {regenError[a.matchId] && (
                      <p className="text-[11px] text-rose-400">❌ {regenError[a.matchId]}</p>
                    )}

                    {/* SPEC 27: この対面のひとことメモ（matchup_sentinel へ「本人のメモ」として追記 → /pregame で表示） */}
                    <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
                      {a.enemyChampion ? (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-amber-300">
                              📝 ひとことメモ（{getChampionJaName(a.champion)} vs {getChampionJaName(a.enemyChampion)}）
                            </span>
                            <span className="text-[10px] text-zinc-500">
                              次回の試合前の要点「あなたのメモ」に表示
                            </span>
                          </div>
                          {/* SPEC 67 (107): 保存先・役割の明示（実態: memoOnly 経路で対面メモ帳のみへ追記） */}
                          <p className="text-[10px] text-zinc-500 leading-relaxed">
                            役割：次回その対面に当たったとき用。保存先：サーバーの対面メモ帳（試合ごとの振り返り記録には入りません。その試合の反省は③深掘り分析の「振り返りメモ」へ）。
                          </p>
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              saveQuickMemo(a);
                            }}
                            className="flex flex-col sm:flex-row gap-1.5"
                          >
                            <input
                              type="text"
                              maxLength={500}
                              value={memoDrafts[a.matchId] || ''}
                              onChange={(e) =>
                                setMemoDrafts((prev) => ({ ...prev, [a.matchId]: e.target.value }))
                              }
                              placeholder={`例: ${getChampionJaName(a.enemyChampion)}相手はLv3のスカトルを避けて逆側スタート`}
                              className="flex-1 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-500/70"
                            />
                            <button
                              type="submit"
                              disabled={memoSaving[a.matchId] || !(memoDrafts[a.matchId] || '').trim()}
                              className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-black transition-colors disabled:opacity-40 cursor-pointer"
                            >
                              {memoSaving[a.matchId] ? '保存中…' : 'メモを保存'}
                            </button>
                          </form>
                          {memoFeedback[a.matchId] && (
                            <div
                              className={`text-[11px] leading-relaxed ${
                                memoFeedback[a.matchId].ok ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              <span>{memoFeedback[a.matchId].ok ? '✅ ' : '❌ '}</span>
                              <span>{memoFeedback[a.matchId].message}</span>
                              {memoFeedback[a.matchId].savedText && (
                                <div className="mt-1 px-2.5 py-1.5 rounded-md bg-emerald-950/30 border border-emerald-800/50 text-zinc-200 text-[11px]">
                                  保存内容: {memoFeedback[a.matchId].savedText}
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      ) : (
                        <p className="text-[11px] text-zinc-500">
                          ※ 対面チャンピオン情報が無いため、この試合には対面メモを紐付けできません。
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
