import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from './supabaseAdmin';
import { getAuthSession, type AuthSession } from './authGuard';
import { isAdminDiscordId } from './userSession';
import {
  COMPARE_ADMIN_ONLY,
  COMPARE_TIMERS_SEC,
  calcFinalPayout,
  resolveSingleRound,
  rollMoodBonus,
  type CompareCardSpec,
  type CompareEntryOutcome,
  type CompareMidDecision,
  type CompareMoodRoll,
  type CompareTableMode,
  type CompareTableStatus,
  type CompareTopicKey,
} from './compareGame';

export interface CompareTableRow {
  id: string;
  table_mode: CompareTableMode;
  status: CompareTableStatus;
  host_discord_id: string;
  host_name: string;
  max_players: number;
  topics: CompareTopicKey[];
  current_round: number;
  join_deadline_at: string;
  phase_deadline_at: string | null;
  rounds_summary: CompareRoundSummary[];
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

export interface CompareRoundSummary {
  round: number;
  topic: CompareTopicKey;
  dealerCard: CompareCardSpec;
  dealerMood: CompareMoodRoll;
  results: Array<{
    discordId: string;
    playerName: string;
    cardId: string;
    cardName: string;
    playerBase: number;
    playerMood: CompareMoodRoll;
    playerTotal: number;
    dealerBase: number;
    dealerTotal: number;
    playerWon: boolean;
  }>;
}

export interface CompareEntryRow {
  id: number;
  table_id: string;
  discord_id: string;
  player_id: number;
  player_name: string;
  bet_amount: number;
  extra_bet_amount: number;
  hand_cards: CompareCardSpec[];
  submissions: Record<string, string>;
  mid_decision: CompareMidDecision | null;
  wins: number;
  losses: number;
  outcome: CompareEntryOutcome;
  payout_coins: number;
  settled_at: string | null;
  joined_at: string;
  updated_at: string;
}

/**
 * /api/compare/* 共通の認証・権限ガード。
 * COMPARE_ADMIN_ONLY === true の間は管理者のみ許可し、非管理者は 403 を返す。
 */
export async function requireCompareAccess(): Promise<
  { ok: true; session: AuthSession } | { ok: false; response: NextResponse }
> {
  const session = await getAuthSession();
  if (!session || !session.discordId) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: 'ディーラー戦を利用するにはDiscordログインが必要です。' },
        { status: 401 }
      ),
    };
  }
  if (COMPARE_ADMIN_ONLY && !isAdminDiscordId(session.discordId)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: '現在お題ルーレット対戦は管理者限定プレビュー中です。' },
        { status: 403 }
      ),
    };
  }
  return { ok: true, session };
}

/**
 * FOR UPDATE 行ロック付き 冪等コイン決済 RPC のラッパー。
 * 同一 idempotencyKey で2回呼ばれても二重決済されない。
 */
export async function adjustCompareCoinsIdempotent(params: {
  playerId: number;
  idempotencyKey: string;
  delta: number;
  reason: 'compare_bet' | 'compare_payout' | 'compare_refund';
  metadata?: Record<string, unknown>;
}): Promise<{ ok: boolean; alreadyProcessed: boolean; newBalance: number; error?: string }> {
  if (!supabase) {
    return { ok: false, alreadyProcessed: false, newBalance: 0, error: 'DBクライアント未接続' };
  }
  const { data, error } = await supabase.rpc('compare_adjust_coins_idempotent', {
    p_player_id: params.playerId,
    p_idempotency_key: params.idempotencyKey,
    p_delta: Math.trunc(params.delta),
    p_reason: params.reason,
    p_metadata: params.metadata ?? {},
  });

  if (error) {
    console.error('[compareServer] RPC error:', error.message);
    return { ok: false, alreadyProcessed: false, newBalance: 0, error: error.message };
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || !row.ok) {
    const code = row?.error_message || 'coin_adjust_failed';
    const msg =
      code === 'insufficient_coins'
        ? 'コインが不足しています。'
        : code === 'player_not_found'
          ? 'プレイヤー情報が見つかりません。'
          : `コイン決済に失敗しました（${code}）`;
    return {
      ok: false,
      alreadyProcessed: false,
      newBalance: Number(row?.new_balance ?? 0),
      error: msg,
    };
  }
  return {
    ok: true,
    alreadyProcessed: Boolean(row.already_processed),
    newBalance: Number(row.new_balance ?? 0),
  };
}

function addSecondsIso(seconds: number): string {
  return new Date(Date.now() + seconds * 1000).toISOString();
}

/** 未提出の参加者に、残っている先頭カードを自動選出する */
function pickFallbackCardId(entry: CompareEntryRow): string | null {
  const usedIds = new Set(Object.values(entry.submissions || {}));
  const remaining = (entry.hand_cards || []).find((c) => !usedIds.has(c.id));
  return remaining ? remaining.id : entry.hand_cards?.[0]?.id ?? null;
}

/**
 * 卓の状態を締切超過または全員行動完了に応じて自動進行・決着する（Lazy Resolve）。
 * 冪等に何度呼ばれても二重決済・二重進行しない。
 */
export async function advanceTableIfReady(tableId: string): Promise<{
  table: CompareTableRow | null;
  entries: CompareEntryRow[];
}> {
  if (!supabase) return { table: null, entries: [] };

  // 最大4ステップ連鎖進行しうる（waiting -> round1 -> decision -> round2 -> finished 等）
  for (let step = 0; step < 5; step++) {
    const [{ data: tableData }, { data: entryRows }] = await Promise.all([
      supabase.from('compare_tables').select('*').eq('id', tableId).maybeSingle(),
      supabase
        .from('compare_table_entries')
        .select('*')
        .eq('table_id', tableId)
        .order('joined_at', { ascending: true }),
    ]);

    const table = tableData as CompareTableRow | null;
    const entries = (entryRows || []) as CompareEntryRow[];
    if (!table) return { table: null, entries: [] };
    if (table.status === 'finished' || table.status === 'cancelled') {
      return { table, entries };
    }

    const nowMs = Date.now();
    const joinExpired = new Date(table.join_deadline_at).getTime() <= nowMs;
    const phaseExpired = table.phase_deadline_at
      ? new Date(table.phase_deadline_at).getTime() <= nowMs
      : false;

    // 1. waiting フェーズ: 満員または募集締切超過で round1 へ開始
    if (table.status === 'waiting') {
      if (entries.length >= table.max_players || (joinExpired && entries.length > 0)) {
        const { data: updated } = await supabase
          .from('compare_tables')
          .update({
            status: 'round1',
            current_round: 1,
            phase_deadline_at: addSecondsIso(COMPARE_TIMERS_SEC.roundSubmit),
            updated_at: new Date().toISOString(),
          })
          .eq('id', tableId)
          .eq('status', 'waiting')
          .select('id');
        if (updated && updated.length > 0) continue;
      }
      return { table, entries };
    }

    // 2. decision フェーズ（1戦目後・2戦目直前の15秒途中判断）
    if (table.status === 'decision') {
      const playingEntries = entries.filter((e) => e.outcome === 'playing');
      const allDecided = playingEntries.every((e) => e.mid_decision !== null);
      if (!allDecided && !phaseExpired) {
        return { table, entries };
      }

      // 期限切れの未決定者は自動続行（continue）
      if (phaseExpired) {
        for (const e of playingEntries) {
          if (!e.mid_decision) {
            await supabase
              .from('compare_table_entries')
              .update({ mid_decision: 'continue', updated_at: new Date().toISOString() })
              .eq('id', e.id)
              .is('mid_decision', null);
          }
        }
      }

      // 全員が安全撤退していたらそのまま卓終了
      const { data: refreshedRows } = await supabase
        .from('compare_table_entries')
        .select('*')
        .eq('table_id', tableId)
        .order('joined_at', { ascending: true });
      const refreshed = (refreshedRows || []) as CompareEntryRow[];
      const stillPlaying = refreshed.filter((e) => e.outcome === 'playing');

      if (stillPlaying.length === 0) {
        await finalizeTableAndSettle(tableId, refreshed);
        continue;
      }

      const { data: updated } = await supabase
        .from('compare_tables')
        .update({
          status: 'round2',
          current_round: 2,
          phase_deadline_at: addSecondsIso(COMPARE_TIMERS_SEC.roundSubmit),
          updated_at: new Date().toISOString(),
        })
        .eq('id', tableId)
        .eq('status', 'decision')
        .select('id');
      if (updated && updated.length > 0) continue;
      return { table, entries: refreshed };
    }

    // 3. round1 / round2 / round3 の提出＆開封解決
    if (table.status === 'round1' || table.status === 'round2' || table.status === 'round3') {
      const roundNum = table.status === 'round1' ? 1 : table.status === 'round2' ? 2 : 3;
      const roundKey = String(roundNum);
      const activeEntries = entries.filter((e) => e.outcome === 'playing');

      if (activeEntries.length === 0) {
        await finalizeTableAndSettle(tableId, entries);
        continue;
      }

      const allSubmitted = activeEntries.every((e) => Boolean(e.submissions?.[roundKey]));
      if (!allSubmitted && !phaseExpired) {
        return { table, entries };
      }

      // 期限切れの未提出者には残りカード先頭を自動提出
      if (phaseExpired) {
        for (const e of activeEntries) {
          if (!e.submissions?.[roundKey]) {
            const fallbackId = pickFallbackCardId(e);
            if (fallbackId) {
              const nextSubs = { ...(e.submissions || {}), [roundKey]: fallbackId };
              await supabase
                .from('compare_table_entries')
                .update({ submissions: nextSubs, updated_at: new Date().toISOString() })
                .eq('id', e.id);
              e.submissions = nextSubs;
            }
          }
        }
      }

      // ディーラー伏せ札を取得
      const { data: secretRow } = await supabase
        .from('compare_table_secrets')
        .select('dealer_cards')
        .eq('table_id', tableId)
        .maybeSingle();

      const dealerCards = (secretRow?.dealer_cards || []) as CompareCardSpec[];
      const dealerCard = dealerCards[roundNum - 1];
      const topic = table.topics[roundNum - 1];
      if (!dealerCard || !topic) {
        return { table, entries };
      }

      // 既に同ラウンドが summary に反映済みならスキップ（競合ガード）
      const existingSummaries = Array.isArray(table.rounds_summary) ? table.rounds_summary : [];
      if (existingSummaries.some((r) => r.round === roundNum)) {
        return { table, entries };
      }

      const dealerMood = rollMoodBonus();
      const roundResults: CompareRoundSummary['results'] = [];

      for (const e of activeEntries) {
        const chosenId = e.submissions?.[roundKey];
        const playerCard =
          (e.hand_cards || []).find((c) => c.id === chosenId) || e.hand_cards?.[0];
        if (!playerCard) continue;

        const playerMood = rollMoodBonus();
        const res = resolveSingleRound({
          topic,
          playerCard,
          dealerCard,
          playerMood,
          dealerMood,
        });

        const nextWins = e.wins + (res.playerWon ? 1 : 0);
        const nextLosses = e.losses + (res.playerWon ? 0 : 1);
        let nextOutcome: CompareEntryOutcome = 'playing';
        if (nextWins >= 2) nextOutcome = 'win';
        else if (nextLosses >= 2) nextOutcome = 'lose';
        else if (roundNum === 3) nextOutcome = nextWins >= 2 ? 'win' : 'lose';

        await supabase
          .from('compare_table_entries')
          .update({
            wins: nextWins,
            losses: nextLosses,
            outcome: nextOutcome,
            updated_at: new Date().toISOString(),
          })
          .eq('id', e.id);

        e.wins = nextWins;
        e.losses = nextLosses;
        e.outcome = nextOutcome;

        roundResults.push({
          discordId: e.discord_id,
          playerName: e.player_name,
          cardId: playerCard.id,
          cardName: playerCard.name,
          playerBase: res.playerBase,
          playerMood,
          playerTotal: res.playerTotal,
          dealerBase: res.dealerBase,
          dealerTotal: res.dealerTotal,
          playerWon: res.playerWon,
        });
      }

      const nextSummaries: CompareRoundSummary[] = [
        ...existingSummaries,
        {
          round: roundNum,
          topic,
          dealerCard,
          dealerMood,
          results: roundResults,
        },
      ];

      const someoneStillPlaying = entries.some((e) => e.outcome === 'playing');
      let nextStatus: CompareTableStatus;
      let nextDeadline: string | null = null;

      if (roundNum === 1 && someoneStillPlaying) {
        nextStatus = 'decision';
        nextDeadline = addSecondsIso(COMPARE_TIMERS_SEC.midDecision);
      } else if (roundNum === 2 && someoneStillPlaying) {
        nextStatus = 'round3';
        nextDeadline = addSecondsIso(COMPARE_TIMERS_SEC.roundSubmit);
      } else {
        nextStatus = 'finished';
      }

      const { data: updatedTable } = await supabase
        .from('compare_tables')
        .update({
          status: nextStatus,
          current_round: nextStatus === 'round3' ? 3 : roundNum,
          phase_deadline_at: nextDeadline,
          rounds_summary: nextSummaries,
          updated_at: new Date().toISOString(),
          ...(nextStatus === 'finished' ? { finished_at: new Date().toISOString() } : {}),
        })
        .eq('id', tableId)
        .eq('status', table.status)
        .select('id');

      if (updatedTable && updatedTable.length > 0 && nextStatus === 'finished') {
        await finalizeTableAndSettle(tableId, entries);
      }
      continue;
    }

    return { table, entries };
  }

  const [{ data: finalTable }, { data: finalEntries }] = await Promise.all([
    supabase.from('compare_tables').select('*').eq('id', tableId).maybeSingle(),
    supabase
      .from('compare_table_entries')
      .select('*')
      .eq('table_id', tableId)
      .order('joined_at', { ascending: true }),
  ]);
  return {
    table: (finalTable as CompareTableRow) || null,
    entries: (finalEntries || []) as CompareEntryRow[],
  };
}

/**
 * 卓を最終確定し、未精算の全参加者に冪等RPCで払戻を実行。
 * 仕様どおり決着後に compare_table_secrets（ディーラー伏せ札）を削除する。
 */
export async function finalizeTableAndSettle(
  tableId: string,
  entries: CompareEntryRow[]
): Promise<void> {
  if (!supabase) return;

  for (const e of entries) {
    if (e.settled_at) continue;
    const finalOutcome: CompareEntryOutcome =
      e.outcome === 'playing' ? (e.wins >= 2 ? 'win' : 'lose') : e.outcome;
    const payout = calcFinalPayout({
      outcome: finalOutcome,
      betAmount: e.bet_amount,
      extraBetAmount: e.extra_bet_amount,
      midDecision: e.mid_decision,
      wins: e.wins,
      losses: e.losses,
    });

    if (payout > 0) {
      await adjustCompareCoinsIdempotent({
        playerId: e.player_id,
        idempotencyKey: `compare:settle:${tableId}:${e.discord_id}`,
        delta: payout,
        reason: 'compare_payout',
        metadata: {
          tableId,
          outcome: finalOutcome,
          betAmount: e.bet_amount,
          extraBetAmount: e.extra_bet_amount,
          wins: e.wins,
          losses: e.losses,
        },
      });
    }

    await supabase
      .from('compare_table_entries')
      .update({
        outcome: finalOutcome,
        payout_coins: payout,
        settled_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', e.id)
      .is('settled_at', null);
  }

  await supabase
    .from('compare_tables')
    .update({
      status: 'finished',
      phase_deadline_at: null,
      finished_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', tableId);

  // 仕様書7章: ディーラー伏せ札は決着後に削除
  await supabase.from('compare_table_secrets').delete().eq('table_id', tableId);
}
