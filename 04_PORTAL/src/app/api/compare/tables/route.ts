import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import { findOrCreatePlayer, getPlayerCoins } from '../../../../lib/playerCoins';
import {
  COMPARE_ADMIN_ONLY,
  COMPARE_MODE_CONFIG,
  COMPARE_TIMERS_SEC,
  RENTAL_CARDS,
  buildDealerHand,
  drawThreeTopics,
  validateBetAmount,
  type CompareTableMode,
} from '../../../../lib/compareGame';
import {
  adjustCompareCoinsIdempotent,
  advanceTableIfReady,
  requireCompareAccess,
  type CompareTableRow,
} from '../../../../lib/compareServer';

export const dynamic = 'force-dynamic';

/** GET /api/compare/tables: ロビー一覧と自分の残高を取得 */
export async function GET() {
  try {
    const guard = await requireCompareAccess();
    if (!guard.ok) return guard.response;
    const { session } = guard;

    if (!supabase) {
      return NextResponse.json({ ok: false, error: 'DB未接続' }, { status: 500 });
    }

    const [player, { data: tablesData, error: tErr }] = await Promise.all([
      findOrCreatePlayer({
        discordId: session.discordId,
        name: session.displayName || session.username,
        autoCreate: true,
      }),
      supabase
        .from('compare_tables')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30),
    ]);

    if (tErr) {
      return NextResponse.json({ ok: false, error: tErr.message }, { status: 500 });
    }

    const tables = (tablesData || []) as CompareTableRow[];

    // 締切超過している進行中の卓があれば Lazy Resolve で最新化
    const nowMs = Date.now();
    for (const t of tables) {
      if (t.status === 'finished' || t.status === 'cancelled') continue;
      const deadline = t.status === 'waiting' ? t.join_deadline_at : t.phase_deadline_at;
      if (deadline && new Date(deadline).getTime() <= nowMs) {
        await advanceTableIfReady(t.id);
      }
    }

    const [{ data: freshTables }, { data: entriesData }] = await Promise.all([
      supabase
        .from('compare_tables')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30),
      tables.length > 0
        ? supabase
            .from('compare_table_entries')
            .select('table_id, discord_id, player_name, bet_amount, outcome, wins, losses')
            .in(
              'table_id',
              tables.map((t) => t.id)
            )
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    ]);

    const entriesByTable = new Map<string, Array<Record<string, unknown>>>();
    for (const row of entriesData || []) {
      const tid = String(row.table_id);
      const list = entriesByTable.get(tid) || [];
      list.push(row);
      entriesByTable.set(tid, list);
    }

    return NextResponse.json({
      ok: true,
      adminOnlyPreview: COMPARE_ADMIN_ONLY,
      me: {
        discordId: session.discordId,
        displayName: session.displayName || session.username,
        coins: player ? getPlayerCoins(player) : 0,
      },
      rentalCards: RENTAL_CARDS,
      tables: ((freshTables || []) as CompareTableRow[]).map((t) => ({
        ...t,
        entries: entriesByTable.get(String(t.id)) || [],
      })),
    });
  } catch (err: any) {
    console.error('[GET /api/compare/tables] error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || 'ロビー一覧の取得に失敗しました。' },
      { status: 500 }
    );
  }
}

/** POST /api/compare/tables: 新規卓を作成し、ホストが参加＆ベット決済する */
export async function POST(req: Request) {
  try {
    const guard = await requireCompareAccess();
    if (!guard.ok) return guard.response;
    const { session } = guard;

    if (!supabase) {
      return NextResponse.json({ ok: false, error: 'DB未接続' }, { status: 500 });
    }

    const body = await req.json().catch(() => ({}));
    const mode: CompareTableMode =
      body?.tableMode === 'specialist' ? 'specialist' : 'standard';
    const betAmount = Math.trunc(Number(body?.betAmount));
    const soloStart = Boolean(body?.soloStart);
    const maxPlayers = soloStart
      ? 1
      : Math.max(2, Math.min(4, Math.trunc(Number(body?.maxPlayers) || 4)));

    const betCheck = validateBetAmount(mode, betAmount);
    if (!betCheck.ok) {
      return NextResponse.json({ ok: false, error: betCheck.error }, { status: 400 });
    }

    const player = await findOrCreatePlayer({
      discordId: session.discordId,
      name: session.displayName || session.username,
      autoCreate: true,
    });
    if (!player?.id) {
      return NextResponse.json(
        { ok: false, error: 'プレイヤー情報の取得に失敗しました。' },
        { status: 500 }
      );
    }

    const currentCoins = getPlayerCoins(player);
    if (currentCoins < betAmount) {
      return NextResponse.json(
        { ok: false, error: `コインが不足しています（所持: ${currentCoins} / 必要: ${betAmount}）` },
        { status: 400 }
      );
    }

    const topics = drawThreeTopics();
    const dealerCards = buildDealerHand(mode);
    const now = Date.now();
    const joinDeadlineAt = new Date(now + COMPARE_TIMERS_SEC.waitingJoin * 1000).toISOString();
    const initialStatus = soloStart ? 'round1' : 'waiting';
    const phaseDeadlineAt = soloStart
      ? new Date(now + COMPARE_TIMERS_SEC.roundSubmit * 1000).toISOString()
      : null;

    // 1. 卓を作成
    const { data: createdTable, error: createErr } = await supabase
      .from('compare_tables')
      .insert({
        table_mode: mode,
        status: initialStatus,
        host_discord_id: session.discordId,
        host_name: session.displayName || session.username || player.name,
        max_players: maxPlayers,
        topics,
        current_round: soloStart ? 1 : 0,
        join_deadline_at: joinDeadlineAt,
        phase_deadline_at: phaseDeadlineAt,
      })
      .select('*')
      .single();

    if (createErr || !createdTable) {
      return NextResponse.json(
        { ok: false, error: createErr?.message || '卓の作成に失敗しました。' },
        { status: 500 }
      );
    }

    // 2. ディーラー伏せ札を隔離テーブルへ保存
    const { error: secretErr } = await supabase.from('compare_table_secrets').insert({
      table_id: createdTable.id,
      dealer_cards: dealerCards,
    });
    if (secretErr) {
      await supabase.from('compare_tables').delete().eq('id', createdTable.id);
      return NextResponse.json({ ok: false, error: secretErr.message }, { status: 500 });
    }

    // 3. 冪等RPCでホストのベットを引き落とし
    const coinRes = await adjustCompareCoinsIdempotent({
      playerId: player.id,
      idempotencyKey: `compare:bet:${createdTable.id}:${session.discordId}`,
      delta: -betAmount,
      reason: 'compare_bet',
      metadata: {
        tableId: createdTable.id,
        tableMode: mode,
        modeLabel: COMPARE_MODE_CONFIG[mode].label,
        role: 'host',
      },
    });
    if (!coinRes.ok) {
      await supabase.from('compare_tables').delete().eq('id', createdTable.id);
      return NextResponse.json(
        { ok: false, error: coinRes.error || 'ベット決済に失敗しました。' },
        { status: 400 }
      );
    }

    // 4. ホストのエントリーを登録（Phase 1 MVPは無料レンタル3枚を持ち込み）
    const { error: entryErr } = await supabase.from('compare_table_entries').insert({
      table_id: createdTable.id,
      discord_id: session.discordId,
      player_id: player.id,
      player_name: session.displayName || session.username || player.name,
      bet_amount: betAmount,
      hand_cards: RENTAL_CARDS,
    });
    if (entryErr) {
      // エントリー作成失敗時は冪等返金＋卓削除
      await adjustCompareCoinsIdempotent({
        playerId: player.id,
        idempotencyKey: `compare:refund-create:${createdTable.id}:${session.discordId}`,
        delta: betAmount,
        reason: 'compare_refund',
        metadata: { tableId: createdTable.id, reason: 'entry_insert_failed' },
      });
      await supabase.from('compare_tables').delete().eq('id', createdTable.id);
      return NextResponse.json({ ok: false, error: entryErr.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      tableId: createdTable.id,
      newBalance: coinRes.newBalance,
    });
  } catch (err: any) {
    console.error('[POST /api/compare/tables] error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || '卓の作成に失敗しました。' },
      { status: 500 }
    );
  }
}
