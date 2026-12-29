"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, RefreshCw, Play, CheckCircle2 } from 'lucide-react';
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

const STATUS_LABELS: Record<CompareTableStatus, string> = {
  waiting: '参加者募集中',
  round1: '第1ラウンド（カード提出中）',
  decision: '2戦目直前・途中判断タイム（15秒）',
  round2: '第2ラウンド（カード提出中）',
  round3: '第3ラウンド（カード提出中）',
  finished: '試合決着',
  cancelled: 'キャンセル',
};

const OUTCOME_LABELS: Record<CompareEntryOutcome, string> = {
  playing: '進行中',
  win: '勝利（払戻確定）',
  lose: '敗北',
  retreat: '安全撤退（30%回収）',
  cancelled: 'キャンセル返金',
};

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

  // 進行中は2秒ポーリング（2タブ同期＆Lazy Resolve自動進行）
  useEffect(() => {
    if (!data) return;
    if (data.table.status === 'finished' || data.table.status === 'cancelled') return;
    const poll = setInterval(() => loadTable(true), 2000);
    return () => clearInterval(poll);
  }, [data, loadTable]);

  // 1秒ごとのカウントダウン描画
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
      <main className="max-w-4xl mx-auto px-4 py-6">
        <div className="rounded-2xl bg-surface border border-border p-8 text-center text-sm font-bold text-muted">
          卓を読み込み中...
        </div>
      </main>
    );
  }

  if (errorMsg || !data) {
    return (
      <main className="max-w-4xl mx-auto px-4 py-6 space-y-4">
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
  const currentRoundKey =
    table.status === 'round1' ? '1' : table.status === 'round2' ? '2' : table.status === 'round3' ? '3' : null;
  const currentTopic =
    table.status === 'round1'
      ? table.visibleTopics[0]
      : table.status === 'decision' || table.status === 'round2'
        ? table.visibleTopics[1]
        : table.status === 'round3'
          ? table.visibleTopics[2]
          : null;

  const usedCardIds = new Set(Object.values(myEntry?.mySubmissions || {}));

  return (
    <main className="max-w-4xl mx-auto px-4 py-6 space-y-5">
      {/* ヘッダー */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Link
          href="/compare"
          className="inline-flex items-center gap-1.5 text-xs font-black text-primary-600 dark:text-primary-400 hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> ロビーへ戻る
        </Link>
        <div className="flex items-center gap-2">
          <span className="text-xs font-black text-foreground">所持: {me.coins.toLocaleString()} 🪙</span>
          <button
            type="button"
            onClick={() => loadTable(true)}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-surface border border-border text-xs font-black text-foreground hover:bg-surface-hover cursor-pointer inline-flex items-center gap-1"
          >
            <RefreshCw className="w-3.5 h-3.5" /> 同期
          </button>
        </div>
      </div>

      {/* 卓ステータス */}
      <section className="rounded-2xl bg-surface border border-border p-5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-md text-xs font-black bg-primary-600 text-white">
                {STATUS_LABELS[table.status]}
              </span>
              <span className="text-xs font-black text-muted-strong">
                {modeCfg.label}（{entries.length}/{table.maxPlayers}人）
              </span>
            </div>
            <p className="text-[11px] font-bold text-muted">卓ID: {table.id}</p>
          </div>

          {remainingSec !== null && table.status !== 'finished' && (
            <div className="rounded-xl bg-background border border-border px-3 py-1.5 text-xs font-black text-foreground">
              残り {remainingSec} 秒
            </div>
          )}
        </div>

        {/* 公開済みお題 */}
        {table.visibleTopics.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap pt-1">
            {table.visibleTopics.map((topic, idx) => (
              <span
                key={`${topic}-${idx}`}
                className="px-2.5 py-1 rounded-lg bg-background border border-border text-xs font-black text-foreground"
              >
                R{idx + 1} お題: {COMPARE_TOPIC_LABELS[topic]}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* 待機中の操作（参加 / 即開始） */}
      {table.status === 'waiting' && (
        <section className="rounded-2xl bg-surface border border-border p-5 space-y-3">
          {!myEntry ? (
            <div className="space-y-3">
              <h2 className="text-sm font-black text-foreground">この卓に参加する</h2>
              <div className="flex items-end gap-3 flex-wrap">
                <label className="space-y-1">
                  <span className="block text-xs font-bold text-muted-strong">
                    ベット額（{modeCfg.minBet}〜{modeCfg.maxBet}🪙）
                  </span>
                  <input
                    type="number"
                    min={modeCfg.minBet}
                    max={modeCfg.maxBet}
                    step={10}
                    value={joinBet}
                    onChange={(e) => setJoinBet(Math.trunc(Number(e.target.value) || 0))}
                    className="min-h-[44px] w-36 px-3 rounded-xl bg-background border border-border text-sm font-black text-foreground"
                  />
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => sendAction({ action: 'join', betAmount: joinBet }, '卓に参加しました！')}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 disabled:opacity-40 text-white text-sm font-black cursor-pointer"
                >
                  参加する（-{joinBet}🪙）
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs font-bold text-muted-strong">
                参加済み（ベット {myEntry.betAmount}🪙）。締切または満員で自動開始します。
              </p>
              {isHost && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => sendAction({ action: 'start' }, '第1ラウンドを開始しました！')}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-500 disabled:opacity-40 text-white text-xs font-black cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" /> 今すぐ開始
                </button>
              )}
            </div>
          )}
        </section>
      )}

      {/* カード提出フェーズ */}
      {isSubmitPhase && myEntry && myEntry.outcome === 'playing' && (
        <section className="rounded-2xl bg-surface border border-border p-5 space-y-3">
          <h2 className="text-sm font-black text-foreground">
            第{table.currentRound}ラウンド 裏向き提出
            {currentTopic ? `（お題: ${COMPARE_TOPIC_LABELS[currentTopic]}）` : ''}
          </h2>

          {myEntry.submittedCurrent ? (
            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> 提出済みです。他参加者の提出または締切を待っています...
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(myEntry.handCards || []).map((card) => {
                const used = usedCardIds.has(card.id);
                const topicVal = currentTopic ? card.stats[currentTopic] : null;
                return (
                  <button
                    key={card.id}
                    type="button"
                    disabled={busy || used}
                    onClick={() =>
                      sendAction({ action: 'submit', cardId: card.id }, `${card.name} を裏向き提出しました`)
                    }
                    className={`text-left p-3.5 rounded-xl border transition ${
                      used
                        ? 'opacity-40 border-border bg-background cursor-not-allowed'
                        : 'border-border bg-background hover:border-primary-500 cursor-pointer'
                    }`}
                  >
                    <div className="text-xs font-black text-foreground">{card.name}</div>
                    <div className="text-[11px] font-bold text-muted mt-0.5">
                      {used ? '使用済み' : `${card.archetype} ／ 偏り度 ${card.skewScore}`}
                    </div>
                    {currentTopic && topicVal !== null && (
                      <div className="mt-2 text-sm font-black text-primary-600 dark:text-primary-400">
                        {COMPARE_TOPIC_LABELS[currentTopic]}: {topicVal}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 2戦目直前・途中判断タイム */}
      {table.status === 'decision' && myEntry && myEntry.outcome === 'playing' && (
        <section className="rounded-2xl bg-surface border border-amber-500/50 p-5 space-y-3">
          <h2 className="text-sm font-black text-foreground">
            ⏱️ 2戦目直前の途中判断（次のお題: {currentTopic ? COMPARE_TOPIC_LABELS[currentTopic] : '—'}）
          </h2>

          {myEntry.midDecision ? (
            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
              選択済み（{myEntry.midDecision}）。全員の決定または締切を待っています...
            </p>
          ) : myEntry.wins === 0 && myEntry.losses === 1 ? (
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => sendAction({ action: 'decide', decision: 'continue' }, '続行を選択しました')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-500 text-white text-xs font-black cursor-pointer"
              >
                続行して2連勝を狙う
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
                className="min-h-[44px] px-4 py-2 rounded-xl bg-surface border border-border hover:bg-surface-hover text-foreground text-xs font-black cursor-pointer"
              >
                安全撤退（{calcRetreatRefund(myEntry.betAmount)}🪙 回収して降りる）
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => sendAction({ action: 'decide', decision: 'continue' }, '通常続行を選択しました')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-surface border border-border hover:bg-surface-hover text-foreground text-xs font-black cursor-pointer"
              >
                通常続行
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  sendAction(
                    { action: 'decide', decision: 'straight' },
                    `2-0ストレート宣言（追加 -${calcStraightExtraBet(myEntry.betAmount)}🪙）`
                  )
                }
                className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black cursor-pointer"
              >
                2-0ストレート宣言（+{calcStraightExtraBet(myEntry.betAmount)}🪙 追加賭け）
              </button>
            </div>
          )}
        </section>
      )}

      {/* 参加者状況 */}
      <section className="rounded-2xl bg-surface border border-border p-5 space-y-2.5">
        <h2 className="text-sm font-black text-foreground">参加者ステータス</h2>
        <div className="space-y-2">
          {entries.map((e) => (
            <div
              key={e.discordId}
              className="rounded-xl bg-background border border-border px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap text-xs"
            >
              <div className="font-black text-foreground">
                {e.playerName} {e.isMe && <span className="text-primary-600">（あなた）</span>}
              </div>
              <div className="flex items-center gap-3 flex-wrap font-bold text-muted-strong">
                <span>
                  賭け: {e.betAmount}
                  {e.extraBetAmount > 0 ? `+${e.extraBetAmount}` : ''}🪙
                </span>
                <span>
                  {e.wins}勝 {e.losses}敗
                </span>
                {currentRoundKey && e.outcome === 'playing' && (
                  <span>{e.submittedCurrent ? '✅ 提出済' : '⏳ 選択中'}</span>
                )}
                <span>{OUTCOME_LABELS[e.outcome]}</span>
                {e.payoutCoins > 0 && (
                  <span className="text-emerald-600 dark:text-emerald-400 font-black">
                    払戻 +{e.payoutCoins}🪙
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ラウンド開封結果ログ */}
      {table.roundsSummary.length > 0 && (
        <section className="rounded-2xl bg-surface border border-border p-5 space-y-3">
          <h2 className="text-sm font-black text-foreground">ラウンド開封結果</h2>
          <div className="space-y-3">
            {table.roundsSummary.map((r) => (
              <div key={r.round} className="rounded-xl bg-background border border-border p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap text-xs font-black">
                  <span>
                    第{r.round}ラウンド ／ お題: {COMPARE_TOPIC_LABELS[r.topic]}
                  </span>
                  <span className="text-muted-strong">
                    ディーラー: {r.dealerCard.name}（{r.dealerCard.stats[r.topic]} + {r.dealerMood.label}
                    {r.dealerMood.bonus} = {r.dealerCard.stats[r.topic] + r.dealerMood.bonus}）
                  </span>
                </div>
                <div className="space-y-1">
                  {r.results.map((res) => (
                    <div
                      key={res.discordId}
                      className="text-xs flex items-center justify-between gap-2 flex-wrap border-t border-border/50 pt-1.5"
                    >
                      <span className="font-bold text-foreground">
                        {res.playerName}: {res.cardName}（{res.playerBase} + {res.playerMood.label}
                        {res.playerMood.bonus} = <strong>{res.playerTotal}</strong>）
                      </span>
                      <span
                        className={`font-black ${
                          res.playerWon
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {res.playerWon ? 'WIN' : 'LOSE（同値含む）'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
