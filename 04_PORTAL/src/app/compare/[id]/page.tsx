"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, RefreshCw, Play, CheckCircle2, Trophy, ShieldAlert, Flame } from 'lucide-react';
import { toast } from '../../../components/Toaster';
import {
  COMPARE_MODE_CONFIG,
  COMPARE_TOPIC_LABELS,
  calcRetreatRefund,
  calcStraightExtraBet,
  type CompareCardSpec,
  type CompareEntryOutcome,
  type CompareMidDecision,
  type CompareTableMode,
  type CompareTableStatus,
  type CompareTopicKey,
} from '../../../lib/compareGame';
import { CompareCardView, DealerBackCard } from '../_compare/CompareCardView';

interface TableEntryView {
  discordId: string;
  playerName: string;
  betAmount: number;
  extraBetAmount: number;
  wins: number;
  losses: number;
  outcome: CompareEntryOutcome;
  midDecision: CompareMidDecision | 'decided' | null;
  payoutCoins: number;
  submittedCurrent: boolean;
  isMe: boolean;
  handCards?: CompareCardSpec[];
  mySubmissions?: Record<string, string>;
}

interface RoundSummaryView {
  round: number;
  topic: CompareTopicKey;
  dealerCard: CompareCardSpec;
  dealerMood: { label: string; bonus: number };
  results: Array<{
    discordId: string;
    playerName: string;
    cardId: string;
    cardName: string;
    playerBase: number;
    playerMood: { label: string; bonus: number };
    playerTotal: number;
    dealerBase: number;
    dealerTotal: number;
    playerWon: boolean;
  }>;
}

interface TableDetailResponse {
  ok: boolean;
  adminOnlyPreview: boolean;
  serverNow: string;
  me: {
    discordId: string;
    displayName: string;
    coins: number;
  };
  table: {
    id: string;
    tableMode: CompareTableMode;
    status: CompareTableStatus;
    hostDiscordId: string;
    hostName: string;
    maxPlayers: number;
    currentRound: number;
    visibleTopics: CompareTopicKey[];
    joinDeadlineAt: string;
    phaseDeadlineAt: string | null;
    roundsSummary: RoundSummaryView[];
  };
  entries: TableEntryView[];
  error?: string;
}

const OUTCOME_LABELS: Record<CompareEntryOutcome, string> = {
  playing: '対戦中',
  win: '勝利（2倍獲得）',
  lose: '敗北',
  retreat: '安全撤退（30%回収）',
  cancelled: '返金済',
};

/** 2本先取の星取り（● ○） */
function WinDots({ count, color }: { count: number; color: 'emerald' | 'rose' }) {
  const activeClass =
    color === 'emerald'
      ? 'bg-emerald-400 border-emerald-200 shadow-xs shadow-emerald-400/60'
      : 'bg-rose-400 border-rose-200 shadow-xs shadow-rose-400/60';
  return (
    <div className="flex items-center gap-1.5">
      {[0, 1].map((idx) => (
        <span
          key={idx}
          className={`w-3.5 h-3.5 rounded-full border ${
            idx < count ? activeClass : 'bg-slate-800 border-slate-600'
          }`}
        />
      ))}
    </div>
  );
}

export default function CompareTablePage() {
  const params = useParams<{ id: string }>();
  const tableId = String(params?.id || '');

  const [data, setData] = useState<TableDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joinBet, setJoinBet] = useState<number>(100);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const loadTable = useCallback(
    async (silent = false) => {
      if (!tableId) return;
      try {
        if (!silent) setLoading(true);
        setErrorMsg(null);
        const res = await fetch(`/api/compare/tables/${tableId}`, { cache: 'no-store' });
        const json: TableDetailResponse = await res.json();
        if (!res.ok || !json.ok) {
          setErrorMsg(json.error || '卓情報の取得に失敗しました。');
          return;
        }
        setData(json);
        const cfg = COMPARE_MODE_CONFIG[json.table.tableMode];
        setJoinBet((prev) => (prev < cfg.minBet || prev > cfg.maxBet ? cfg.minBet : prev));
      } catch {
        setErrorMsg('通信エラーが発生しました。');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [tableId]
  );

  useEffect(() => {
    loadTable();
  }, [loadTable]);

  useEffect(() => {
    if (!data) return;
    if (data.table.status === 'finished' || data.table.status === 'cancelled') return;
    const poll = setInterval(() => loadTable(true), 2000);
    return () => clearInterval(poll);
  }, [data, loadTable]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const sendAction = async (payload: Record<string, unknown>, successMsg?: string) => {
    try {
      setBusy(true);
      const res = await fetch(`/api/compare/tables/${tableId}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error(json.error || '操作に失敗しました。');
        return;
      }
      if (successMsg) toast.success(successMsg);
      await loadTable(true);
    } catch {
      toast.error('通信エラーが発生しました。');
    } finally {
      setBusy(false);
    }
  };

  const myEntry = useMemo(
    () => data?.entries.find((e) => e.isMe) || null,
    [data?.entries]
  );

  const activeDeadlineIso = data
    ? data.table.status === 'waiting'
      ? data.table.joinDeadlineAt
      : data.table.phaseDeadlineAt
    : null;

  const remainingSec = activeDeadlineIso
    ? Math.max(0, Math.ceil((new Date(activeDeadlineIso).getTime() - nowMs) / 1000))
    : null;

  if (loading && !data) {
    return (
      <main className="max-w-5xl mx-auto px-4 py-6">
        <div className="rounded-2xl bg-surface border border-border p-8 text-center text-sm font-bold text-muted">
          対戦テーブルを準備中...
        </div>
      </main>
    );
  }

  if (errorMsg || !data) {
    return (
      <main className="max-w-5xl mx-auto px-4 py-6 space-y-4">
        <Link
          href="/compare"
          className="inline-flex items-center gap-1.5 text-xs font-black text-primary-600 dark:text-primary-400"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> ロビーへ戻る
        </Link>
        <div
          role="alert"
          className="rounded-2xl bg-danger-500/10 border border-danger-edge p-5 text-sm font-bold text-danger-700 dark:text-danger-300"
        >
          {errorMsg || '卓が見つかりませんでした。'}
        </div>
      </main>
    );
  }

  const { table, entries, me } = data;
  const modeCfg = COMPARE_MODE_CONFIG[table.tableMode];
  const isHost = table.hostDiscordId === me.discordId;
  const isSubmitPhase =
    table.status === 'round1' || table.status === 'round2' || table.status === 'round3';
  const currentTopic: CompareTopicKey | null =
    table.status === 'round1'
      ? table.visibleTopics[0] ?? null
      : table.status === 'decision' || table.status === 'round2'
        ? table.visibleTopics[1] ?? null
        : table.status === 'round3'
          ? table.visibleTopics[2] ?? null
          : null;

  const usedCardIds = new Set(Object.values(myEntry?.mySubmissions || {}));
  const latestRound =
    table.roundsSummary.length > 0 ? table.roundsSummary[table.roundsSummary.length - 1] : null;
  const myLatestRoundResult = latestRound?.results.find((r) => r.discordId === me.discordId) || null;

  const potentialWinPayout = myEntry
    ? myEntry.betAmount * 2 + (myEntry.midDecision === 'straight' ? myEntry.extraBetAmount * 2 : 0)
    : 0;

  return (
    <main className="max-w-5xl mx-auto px-4 py-5 space-y-5">
      {/* 上部バー */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Link
          href="/compare"
          className="inline-flex items-center gap-1.5 text-xs font-black text-primary-600 dark:text-primary-400 hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> ロビーへ戻る
        </Link>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-2.5 py-1 rounded-lg bg-surface border border-border text-xs font-black text-foreground">
            {modeCfg.label}（{entries.length}/{table.maxPlayers}人）
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs font-black text-amber-800 dark:text-amber-200">
            所持 {me.coins.toLocaleString()} 🪙
          </span>
          <button
            type="button"
            onClick={() => loadTable(true)}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-surface border border-border text-xs font-black text-foreground hover:bg-surface-hover cursor-pointer inline-flex items-center gap-1"
          >
            <RefreshCw className="w-3.5 h-3.5" /> 同期
          </button>
        </div>
      </div>

      {/* メイン対戦テーブル（ダークアリーナ） */}
      <section className="rounded-3xl bg-gradient-to-b from-[#0c1426] via-[#0f1b33] to-[#0a1020] border border-slate-700/80 p-4 sm:p-6 text-slate-100 shadow-xl space-y-5">
        {/* ① スコアボード（2本先取） */}
        <div className="grid grid-cols-3 items-center gap-2 rounded-2xl bg-slate-950/70 border border-slate-700/70 px-4 py-3">
          <div className="flex flex-col items-start gap-1">
            <span className="text-[10px] font-black tracking-widest text-emerald-300 uppercase">
              YOU（2勝で勝利）
            </span>
            <div className="flex items-center gap-2">
              <WinDots count={myEntry?.wins ?? 0} color="emerald" />
              <span className="text-sm font-black text-white">{myEntry?.wins ?? 0}勝</span>
            </div>
          </div>

          <div className="text-center">
            {table.status === 'finished' ? (
              <span className="inline-block px-3 py-1 rounded-full bg-amber-400 text-slate-950 text-xs font-black">
                試合決着
              </span>
            ) : (
              <>
                <div className="text-[10px] font-black tracking-widest text-amber-300 uppercase">
                  {table.status === 'waiting'
                    ? 'WAITING'
                    : table.status === 'decision'
                      ? '途中判断'
                      : `ROUND ${table.currentRound} / 3`}
                </div>
                {remainingSec !== null && (
                  <div className="text-sm font-black text-white mt-0.5">残り {remainingSec}秒</div>
                )}
              </>
            )}
          </div>

          <div className="flex flex-col items-end gap-1">
            <span className="text-[10px] font-black tracking-widest text-rose-300 uppercase">DEALER</span>
            <div className="flex items-center gap-2">
              <span className="text-sm font-black text-white">{myEntry?.losses ?? 0}勝</span>
              <WinDots count={myEntry?.losses ?? 0} color="rose" />
            </div>
          </div>
        </div>

        {/* ② 今のお題バナー（主役） */}
        {table.status !== 'waiting' && table.status !== 'finished' && currentTopic && (
          <div className="rounded-2xl bg-gradient-to-r from-amber-500/20 via-amber-400/25 to-amber-500/20 border border-amber-300/60 px-4 py-3.5 text-center space-y-1">
            <div className="text-[11px] font-black tracking-widest text-amber-200 uppercase">
              {table.status === 'decision'
                ? '⚡ 次の第2ラウンドのお題が公開されました'
                : `🎯 第${table.currentRound}ラウンドの勝負お題`}
            </div>
            <div className="text-2xl sm:text-3xl font-black text-amber-300 tracking-wide">
              「{COMPARE_TOPIC_LABELS[currentTopic]}」対決！
            </div>
            <p className="text-xs font-bold text-slate-200">
              選んだカードの「{COMPARE_TOPIC_LABELS[currentTopic]}」＋ランダム調子ボーナス（+0 / +8 / +18）が高い方が勝ち（同値はディーラー勝ち）
            </p>
          </div>
        )}

        {/* 試合決着バナー */}
        {table.status === 'finished' && myEntry && (
          <div
            className={`rounded-2xl border px-5 py-4 text-center space-y-2 ${
              myEntry.outcome === 'win'
                ? 'bg-emerald-500/20 border-emerald-400/70'
                : myEntry.outcome === 'retreat'
                  ? 'bg-amber-500/20 border-amber-400/70'
                  : 'bg-rose-500/20 border-rose-400/70'
            }`}
          >
            <div className="text-2xl font-black text-white flex items-center justify-center gap-2">
              {myEntry.outcome === 'win' && <Trophy className="w-6 h-6 text-amber-300" />}
              {myEntry.outcome === 'win'
                ? `勝利！ +${myEntry.payoutCoins.toLocaleString()} 🪙 獲得！`
                : myEntry.outcome === 'retreat'
                  ? `安全撤退（+${myEntry.payoutCoins.toLocaleString()} 🪙 回収）`
                  : '敗北…（ディーラーの勝利）'}
            </div>
            <p className="text-xs font-bold text-slate-200">
              最終スコア: あなた {myEntry.wins}勝 - {myEntry.losses}勝 ディーラー ／ 賭け金 {myEntry.betAmount}
              {myEntry.extraBetAmount > 0 ? `+${myEntry.extraBetAmount}` : ''}🪙
            </p>
            <div className="pt-1">
              <Link
                href="/compare"
                className="inline-flex items-center justify-center min-h-[44px] px-6 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-black"
              >
                ロビーへ戻ってもう1戦遊ぶ
              </Link>
            </div>
          </div>
        )}

        {/* 待機フェーズ（募集・参加・開始） */}
        {table.status === 'waiting' && (
          <div className="rounded-2xl bg-slate-900/80 border border-slate-700 p-5 space-y-4 text-center">
            <div className="text-base font-black text-white">
              参加者募集中（現在 {entries.length} / {table.maxPlayers} 人）
            </div>
            {!myEntry ? (
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-200">
                  <span>ベット額（{modeCfg.minBet}〜{modeCfg.maxBet}🪙）</span>
                  <input
                    type="number"
                    min={modeCfg.minBet}
                    max={modeCfg.maxBet}
                    step={10}
                    value={joinBet}
                    onChange={(e) => setJoinBet(Math.trunc(Number(e.target.value) || 0))}
                    className="min-h-[44px] w-28 px-3 rounded-xl bg-slate-950 border border-slate-600 text-sm font-black text-white"
                  />
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => sendAction({ action: 'join', betAmount: joinBet }, '卓に参加しました！')}
                  className="min-h-[44px] px-6 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 text-sm font-black cursor-pointer"
                >
                  参加して席に着く（-{joinBet}🪙）
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs font-bold text-slate-300">
                  あなたのベット: {myEntry.betAmount}🪙（勝てば {myEntry.betAmount * 2}🪙）。締切または満員で自動開始します。
                </p>
                {isHost && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => sendAction({ action: 'start' }, '第1ラウンドを開始しました！')}
                    className="min-h-[44px] px-6 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 text-sm font-black cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Play className="w-4 h-4" /> 今すぐ1戦目を開始する
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* ③ DEALER SIDE（ディーラーの3枚：公開済み vs 伏せ札） */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-black text-slate-300">
            <span>🎩 ディーラーの手札（3枚）</span>
            <span className="text-[11px] font-bold text-slate-400">※開封まで伏せ札（サーバー隔離）</span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[1, 2, 3].map((rNum) => {
              const summary = table.roundsSummary.find((r) => r.round === rNum);
              if (!summary) {
                return <DealerBackCard key={rNum} roundLabel={`ROUND ${rNum}`} />;
              }
              const total = summary.dealerCard.stats[summary.topic] + summary.dealerMood.bonus;
              return (
                <div
                  key={rNum}
                  className="rounded-2xl border border-rose-400/50 bg-rose-950/35 p-3 space-y-1 text-center"
                >
                  <div className="text-[10px] font-black text-rose-200">
                    R{rNum}・{COMPARE_TOPIC_LABELS[summary.topic]}
                  </div>
                  <div className="text-xs font-black text-white truncate">{summary.dealerCard.name}</div>
                  <div className="text-lg font-black text-rose-300">{total}</div>
                  <div className="text-[10px] font-bold text-slate-300">
                    基礎{summary.dealerCard.stats[summary.topic]} + {summary.dealerMood.label}(+{summary.dealerMood.bonus})
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ④ 直前ラウンドのVS開封結果パネル */}
        {latestRound && myLatestRoundResult && (
          <div className="rounded-2xl bg-slate-950/80 border border-slate-700 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-black text-amber-300">
                📢 直前結果：第{latestRound.round}ラウンド「{COMPARE_TOPIC_LABELS[latestRound.topic]}」
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-black ${
                  myLatestRoundResult.playerWon
                    ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/50'
                    : 'bg-rose-500/25 text-rose-300 border border-rose-400/50'
                }`}
              >
                {myLatestRoundResult.playerWon ? 'WIN! あなたの勝ち' : 'LOSE... ディーラーの勝ち'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2 text-center pt-1">
              <div className="rounded-xl bg-emerald-950/40 border border-emerald-500/40 p-2.5">
                <div className="text-[11px] font-bold text-emerald-200 truncate">
                  あなた：{myLatestRoundResult.cardName}
                </div>
                <div className="text-2xl font-black text-white">{myLatestRoundResult.playerTotal}</div>
                <div className="text-[10px] font-bold text-slate-300">
                  基礎{myLatestRoundResult.playerBase} + {myLatestRoundResult.playerMood.label}(+
                  {myLatestRoundResult.playerMood.bonus})
                </div>
              </div>
              <div className="text-lg font-black text-amber-300">VS</div>
              <div className="rounded-xl bg-rose-950/40 border border-rose-500/40 p-2.5">
                <div className="text-[11px] font-bold text-rose-200 truncate">
                  ディーラー：{latestRound.dealerCard.name}
                </div>
                <div className="text-2xl font-black text-white">{myLatestRoundResult.dealerTotal}</div>
                <div className="text-[10px] font-bold text-slate-300">
                  基礎{myLatestRoundResult.dealerBase} + {latestRound.dealerMood.label}(+{latestRound.dealerMood.bonus})
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ⑤ 2戦目直前の途中判断タイム（15秒） */}
        {table.status === 'decision' && myEntry && myEntry.outcome === 'playing' && (
          <div className="rounded-2xl bg-amber-500/15 border-2 border-amber-400/80 p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-base font-black text-amber-200 flex items-center gap-1.5">
                {myEntry.wins === 0 ? (
                  <>
                    <ShieldAlert className="w-5 h-5 text-amber-300" /> 1戦目敗北！2戦目のお題を見て判断してください
                  </>
                ) : (
                  <>
                    <Flame className="w-5 h-5 text-amber-300" /> 1戦目勝利！2-0ストレートで上乗せを狙いますか？
                  </>
                )}
              </h2>
            </div>

            {myEntry.midDecision ? (
              <p className="text-xs font-bold text-emerald-300">
                選択済みです。他参加者の判断または締切を待っています...
              </p>
            ) : myEntry.wins === 0 && myEntry.losses === 1 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => sendAction({ action: 'decide', decision: 'continue' }, '続行を選択しました')}
                  className="min-h-[56px] p-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-left cursor-pointer"
                >
                  <div className="text-sm font-black">🔥 続行して2連勝を狙う</div>
                  <div className="text-[11px] font-bold opacity-85 mt-0.5">
                    残り2戦を連勝すれば {myEntry.betAmount * 2}🪙 獲得（1敗で没収）
                  </div>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    sendAction(
                      { action: 'decide', decision: 'retreat' },
                      `安全撤退で ${calcRetreatRefund(myEntry.betAmount)}🪙 回収しました`
                    )
                  }
                  className="min-h-[56px] p-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-500 text-white text-left cursor-pointer"
                >
                  <div className="text-sm font-black">
                    🛡️ 安全撤退（+{calcRetreatRefund(myEntry.betAmount)}🪙 回収）
                  </div>
                  <div className="text-[11px] font-bold text-slate-300 mt-0.5">
                    残り手札が不利なら賭け金の30%を確保して今すぐ降りる
                  </div>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    sendAction(
                      { action: 'decide', decision: 'straight' },
                      `2-0ストレート宣言（追加 -${calcStraightExtraBet(myEntry.betAmount)}🪙）`
                    )
                  }
                  className="min-h-[56px] p-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-left cursor-pointer"
                >
                  <div className="text-sm font-black">
                    👑 2-0ストレート宣言（+{calcStraightExtraBet(myEntry.betAmount)}🪙 追加賭け）
                  </div>
                  <div className="text-[11px] font-bold opacity-85 mt-0.5">
                    2戦目で勝ち切れば合計 {(myEntry.betAmount + calcStraightExtraBet(myEntry.betAmount)) * 2}🪙 獲得！
                  </div>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => sendAction({ action: 'decide', decision: 'continue' }, '通常続行を選択しました')}
                  className="min-h-[56px] p-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-500 text-white text-left cursor-pointer"
                >
                  <div className="text-sm font-black">⚖️ 追加なしで通常続行</div>
                  <div className="text-[11px] font-bold text-slate-300 mt-0.5">
                    残り2戦のうち1勝すれば {myEntry.betAmount * 2}🪙 獲得
                  </div>
                </button>
              </div>
            )}
          </div>
        )}

        {/* ⑥ YOUR HAND（自分の手札3枚：全6ステータス表示＋今のお題ハイライト） */}
        {myEntry && (
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-sm font-black text-white">
                🃏 あなたの手札（使ったカードは二度と使えません）
              </div>
              <div className="text-xs font-bold text-amber-300">
                賭け: {myEntry.betAmount}
                {myEntry.extraBetAmount > 0 ? `+${myEntry.extraBetAmount}` : ''}🪙 ／ 勝利目標: +{potentialWinPayout}🪙
              </div>
            </div>

            {isSubmitPhase && myEntry.submittedCurrent && myEntry.outcome === 'playing' && (
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/50 px-4 py-2.5 text-xs font-bold text-emerald-200 inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> カードを裏向き提出しました。開封を待っています...
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(myEntry.handCards || []).map((card) => {
                const used = usedCardIds.has(card.id);
                const canPick =
                  isSubmitPhase && myEntry.outcome === 'playing' && !myEntry.submittedCurrent && !used;
                return (
                  <CompareCardView
                    key={card.id}
                    card={card}
                    highlightTopic={currentTopic}
                    used={used}
                    disabled={busy || !canPick}
                    actionLabel={
                      canPick && currentTopic
                        ? `このカードで勝負（${COMPARE_TOPIC_LABELS[currentTopic]} ${card.stats[currentTopic]}）`
                        : undefined
                    }
                    onClick={
                      canPick
                        ? () =>
                            sendAction(
                              { action: 'submit', cardId: card.id },
                              `${card.name} を裏向き提出しました`
                            )
                        : undefined
                    }
                  />
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 同卓メンバー状況 */}
      <section className="rounded-2xl bg-surface border border-border p-4 space-y-2.5">
        <h2 className="text-xs font-black text-muted-strong uppercase tracking-wider">
          同卓メンバー（{entries.length}人）
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {entries.map((e) => (
            <div
              key={e.discordId}
              className="rounded-xl bg-background border border-border px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
            >
              <div className="font-black text-foreground truncate">
                {e.playerName} {e.isMe && <span className="text-primary-600">（あなた）</span>}
              </div>
              <div className="flex items-center gap-2 font-bold text-muted-strong shrink-0">
                <span>
                  {e.wins}勝{e.losses}敗
                </span>
                <span>{OUTCOME_LABELS[e.outcome]}</span>
                {e.payoutCoins > 0 && (
                  <span className="text-emerald-600 dark:text-emerald-400 font-black">+{e.payoutCoins}🪙</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
