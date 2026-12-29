import { NextResponse } from 'next/server';
import { findOrCreatePlayer, getPlayerCoins } from '../../../../../lib/playerCoins';
import { COMPARE_ADMIN_ONLY, RENTAL_CARDS } from '../../../../../lib/compareGame';
import {
  advanceTableIfReady,
  requireCompareAccess,
} from '../../../../../lib/compareServer';

export const dynamic = 'force-dynamic';

/** GET /api/compare/tables/[id]: 卓状態取得（期限超過時は冪等 Lazy Resolve 実行） */
export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const guard = await requireCompareAccess();
    if (!guard.ok) return guard.response;
    const { session } = guard;
    const { id } = await context.params;

    const [{ table, entries }, player] = await Promise.all([
      advanceTableIfReady(id),
      findOrCreatePlayer({
        discordId: session.discordId,
        name: session.displayName || session.username,
        autoCreate: true,
      }),
    ]);

    if (!table) {
      return NextResponse.json({ ok: false, error: '指定された卓が見つかりません。' }, { status: 404 });
    }

    // 公開すべきお題だけ切り出す（round1前は空、round1は1つ目、decision以降は2つ目まで、round3/finishedは全3つ）
    const visibleTopicCount =
      table.status === 'waiting'
        ? 0
        : table.status === 'round1'
          ? 1
          : table.status === 'decision' || table.status === 'round2'
            ? 2
            : 3;

    const currentRoundKey =
      table.status === 'round1'
        ? '1'
        : table.status === 'round2'
          ? '2'
          : table.status === 'round3'
            ? '3'
            : null;

    // 他プレイヤーの未開封カードIDは伏せ、提出済みフラグのみ公開
    const safeEntries = entries.map((e) => {
      const isMe = e.discord_id === session.discordId;
      const submittedCurrent = currentRoundKey ? Boolean(e.submissions?.[currentRoundKey]) : false;
      return {
        discordId: e.discord_id,
        playerName: e.player_name,
        betAmount: e.bet_amount,
        extraBetAmount: e.extra_bet_amount,
        wins: e.wins,
        losses: e.losses,
        outcome: e.outcome,
        midDecision:
          table.status === 'decision' && !isMe ? (e.mid_decision ? 'decided' : null) : e.mid_decision,
        payoutCoins: e.payout_coins,
        submittedCurrent,
        isMe,
        handCards: isMe ? e.hand_cards : undefined,
        mySubmissions: isMe ? e.submissions : undefined,
      };
    });

    return NextResponse.json({
      ok: true,
      adminOnlyPreview: COMPARE_ADMIN_ONLY,
      serverNow: new Date().toISOString(),
      me: {
        discordId: session.discordId,
        displayName: session.displayName || session.username,
        coins: player ? getPlayerCoins(player) : 0,
      },
      rentalCards: RENTAL_CARDS,
      table: {
        id: table.id,
        tableMode: table.table_mode,
        status: table.status,
        hostDiscordId: table.host_discord_id,
        hostName: table.host_name,
        maxPlayers: table.max_players,
        currentRound: table.current_round,
        visibleTopics: (table.topics || []).slice(0, visibleTopicCount),
        joinDeadlineAt: table.join_deadline_at,
        phaseDeadlineAt: table.phase_deadline_at,
        roundsSummary: table.rounds_summary || [],
        createdAt: table.created_at,
        finishedAt: table.finished_at,
      },
      entries: safeEntries,
    });
  } catch (err: any) {
    console.error('[GET /api/compare/tables/[id]] error:', err);
    return NextResponse.json(
      { ok: false, error: err?.message || '卓情報の取得に失敗しました。' },
      { status: 500 }
    );
  }
}
