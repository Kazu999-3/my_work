import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../../../../lib/supabaseAdmin';
import { findOrCreatePlayer, getPlayerCoins } from '../../../../../../lib/playerCoins';
import {
  COMPARE_TIMERS_SEC,
  RENTAL_CARDS,
  calcRetreatRefund,
  calcStraightExtraBet,
  validateBetAmount,
  type CompareMidDecision,
} from '../../../../../../lib/compareGame';
import {
  adjustCompareCoinsIdempotent,
  advanceTableIfReady,
  requireCompareAccess,
} from '../../../../../../lib/compareServer';

export const dynamic = 'force-dynamic';

/** POST /api/compare/tables/[id]/action: join / start / submit / decide */
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const guard = await requireCompareAccess();
    if (!guard.ok) return guard.response;
    const { session } = guard;
    const { id: tableId } = await context.params;

    if (!supabase) {
      return NextResponse.json({ ok: false, error: 'DB未接続' }, { status: 500 });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');

    // 先に期限超過の自動進行を適用して最新状態を取得
    const { table, entries } = await advanceTableIfReady(tableId);
    if (!table) {
      return NextResponse.json({ ok: false, error: '指定された卓が見つかりません。' }, { status: 404 });
    }

    const myEntry = entries.find((e) => e.discord_id === session.discordId) || null;

    // 1. 卓への参加 (join)
    if (action === 'join') {
      if (table.status !== 'waiting') {
        return NextResponse.json({ ok: false, error: 'この卓はすでに開始または終了しています。' }, { status: 400 });
      }
      if (myEntry) {
        return NextResponse.json({ ok: true, alreadyJoined: true });
      }
      if (entries.length >= table.max_players) {
        return NextResponse.json({ ok: false, error: 'この卓は満員です。' }, { status: 400 });
      }

      const betAmount = Math.trunc(Number(body?.betAmount));
      const betCheck = validateBetAmount(table.table_mode, betAmount);
      if (!betCheck.ok) {
        return NextResponse.json({ ok: false, error: betCheck.error }, { status: 400 });
      }

      const player = await findOrCreatePlayer({
        discordId: session.discordId,
        name: session.displayName || session.username,
        autoCreate: true,
      });
      if (!player?.id) {
        return NextResponse.json({ ok: false, error: 'プレイヤー情報の取得に失敗しました。' }, { status: 500 });
      }

      const currentCoins = getPlayerCoins(player);
      if (currentCoins < betAmount) {
        return NextResponse.json(
          { ok: false, error: `コインが不足しています（所持: ${currentCoins} / 必要: ${betAmount}）` },
          { status: 400 }
        );
      }

      const coinRes = await adjustCompareCoinsIdempotent({
        playerId: player.id,
        idempotencyKey: `compare:bet:${tableId}:${session.discordId}`,
        delta: -betAmount,
        reason: 'compare_bet',
        metadata: { tableId, tableMode: table.table_mode, role: 'guest' },
      });
      if (!coinRes.ok) {
        return NextResponse.json(
          { ok: false, error: coinRes.error || 'ベット決済に失敗しました。' },
          { status: 400 }
        );
      }

      const { error: insertErr } = await supabase.from('compare_table_entries').insert({
        table_id: tableId,
        discord_id: session.discordId,
        player_id: player.id,
        player_name: session.displayName || session.username || player.name,
        bet_amount: betAmount,
        hand_cards: RENTAL_CARDS,
      });
      if (insertErr) {
        if (insertErr.code !== '23505') {
          await adjustCompareCoinsIdempotent({
            playerId: player.id,
            idempotencyKey: `compare:refund-join:${tableId}:${session.discordId}`,
            delta: betAmount,
            reason: 'compare_refund',
            metadata: { tableId, reason: 'join_insert_failed' },
          });
          return NextResponse.json({ ok: false, error: insertErr.message }, { status: 500 });
        }
      }

      await advanceTableIfReady(tableId);
      return NextResponse.json({ ok: true, newBalance: coinRes.newBalance });
    }

    // 2. 今すぐ開始 (start: ホストが waiting -> round1 へ即開始)
    if (action === 'start') {
      if (table.status !== 'waiting') {
        return NextResponse.json({ ok: true });
      }
      if (table.host_discord_id !== session.discordId) {
        return NextResponse.json({ ok: false, error: '即時開始できるのは卓の作成者のみです。' }, { status: 403 });
      }
      await supabase
        .from('compare_tables')
        .update({
          status: 'round1',
          current_round: 1,
          phase_deadline_at: new Date(Date.now() + COMPARE_TIMERS_SEC.roundSubmit * 1000).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', tableId)
        .eq('status', 'waiting');

      return NextResponse.json({ ok: true });
    }

    // 3. 裏向きカード提出 (submit)
    if (action === 'submit') {
      if (!myEntry) {
        return NextResponse.json({ ok: false, error: 'この卓に参加していません。' }, { status: 403 });
      }
      if (myEntry.outcome !== 'playing') {
        return NextResponse.json({ ok: false, error: 'すでに勝敗が確定または撤退済みです。' }, { status: 400 });
      }
      if (table.status !== 'round1' && table.status !== 'round2' && table.status !== 'round3') {
        return NextResponse.json({ ok: false, error: '現在はカード提出フェーズではありません。' }, { status: 400 });
      }

      const roundKey = table.status === 'round1' ? '1' : table.status === 'round2' ? '2' : '3';
      const cardId = String(body?.cardId || '');
      const hasCard = (myEntry.hand_cards || []).some((c) => c.id === cardId);
      if (!hasCard) {
        return NextResponse.json({ ok: false, error: '手札に存在しないカードです。' }, { status: 400 });
      }

      const currentSubs = myEntry.submissions || {};
      if (currentSubs[roundKey]) {
        return NextResponse.json({ ok: false, error: 'このラウンドはすでに提出済みです。' }, { status: 400 });
      }
      const alreadyUsedInOtherRound = Object.values(currentSubs).includes(cardId);
      if (alreadyUsedInOtherRound) {
        return NextResponse.json({ ok: false, error: 'すでに過去ラウンドで使用したカードです。' }, { status: 400 });
      }

      const nextSubs = { ...currentSubs, [roundKey]: cardId };
      await supabase
        .from('compare_table_entries')
        .update({ submissions: nextSubs, updated_at: new Date().toISOString() })
        .eq('id', myEntry.id);

      await advanceTableIfReady(tableId);
      return NextResponse.json({ ok: true });
    }

    // 4. 2戦目直前の途中判断 (decide: continue / retreat / straight)
    if (action === 'decide') {
      if (!myEntry) {
        return NextResponse.json({ ok: false, error: 'この卓に参加していません。' }, { status: 403 });
      }
      if (table.status !== 'decision') {
        return NextResponse.json({ ok: false, error: '現在は途中判断フェーズではありません。' }, { status: 400 });
      }
      if (myEntry.mid_decision) {
        return NextResponse.json({ ok: true, alreadyDecided: true });
      }

      const decision = String(body?.decision || '') as CompareMidDecision;
      if (decision !== 'continue' && decision !== 'retreat' && decision !== 'straight') {
        return NextResponse.json({ ok: false, error: '無効な選択です。' }, { status: 400 });
      }

      // 0勝1敗（負け先行）のみ安全撤退が可能
      if (decision === 'retreat') {
        if (!(myEntry.wins === 0 && myEntry.losses === 1)) {
          return NextResponse.json(
            { ok: false, error: '安全撤退は1戦目敗北（0勝1敗）のときのみ選べます。' },
            { status: 400 }
          );
        }
        const refund = calcRetreatRefund(myEntry.bet_amount);
        if (refund > 0) {
          await adjustCompareCoinsIdempotent({
            playerId: myEntry.player_id,
            idempotencyKey: `compare:settle:${tableId}:${session.discordId}`,
            delta: refund,
            reason: 'compare_payout',
            metadata: { tableId, outcome: 'retreat', betAmount: myEntry.bet_amount },
          });
        }
        await supabase
          .from('compare_table_entries')
          .update({
            mid_decision: 'retreat',
            outcome: 'retreat',
            payout_coins: refund,
            settled_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', myEntry.id)
          .is('mid_decision', null);

        await advanceTableIfReady(tableId);
        return NextResponse.json({ ok: true, refund });
      }

      // 1勝0敗（勝ち先行）のみ 2-0ストレート宣言（+50%追加賭け）が可能
      if (decision === 'straight') {
        if (!(myEntry.wins === 1 && myEntry.losses === 0)) {
          return NextResponse.json(
            { ok: false, error: '2-0ストレート宣言は1戦目勝利（1勝0敗）のときのみ選べます。' },
            { status: 400 }
          );
        }
        const extraBet = calcStraightExtraBet(myEntry.bet_amount);
        const coinRes = await adjustCompareCoinsIdempotent({
          playerId: myEntry.player_id,
          idempotencyKey: `compare:straight:${tableId}:${session.discordId}`,
          delta: -extraBet,
          reason: 'compare_bet',
          metadata: { tableId, type: 'straight_extra_bet', baseBet: myEntry.bet_amount },
        });
        if (!coinRes.ok) {
          return NextResponse.json(
            { ok: false, error: coinRes.error || '追加ベット決済に失敗しました。' },
            { status: 400 }
          );
        }
        await supabase
          .from('compare_table_entries')
          .update({
            mid_decision: 'straight',
            extra_bet_amount: extraBet,
            updated_at: new Date().toISOString(),
          })
          .eq('id', myEntry.id)
          .is('mid_decision', null);

        await advanceTableIfReady(tableId);
        return NextResponse.json({ ok: true, extraBet, newBalance: coinRes.newBalance });
      }

      // continue（通常続行）
      await supabase
        .from('compare_table_entries')
        .update({ mid_decision: 'continue', updated_at: new Date().toISOString() })
        .eq('id', myEntry.id)
        .is('mid_decision', null);

      await advanceTableIfReady(tableId);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: `未対応のアクションです: ${action}` }, { status: 400 });
  } catch (err: any) {
    console.error('[POST /api/compare/tables/[id]/action] error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || '操作に失敗しました。' },
      { status: 500 }
    );
  }
}
