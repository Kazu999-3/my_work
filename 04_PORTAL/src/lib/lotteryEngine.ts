import { supabaseAdmin as supabase } from './supabaseAdmin';
import { getJackpotPool, addToJackpot, deductFromJackpot } from './jackpot';
import { getPlayerCoins, getPlayerInventory, updatePlayerCoinsAndInventory, consumeInventoryItems } from './playerCoins';
import { sendShopNotification } from './discordNotify';

export interface LotteryResult {
  success: boolean;
  skipped?: boolean;
  lastDrawAt?: string | null;
  message?: string;
  totalTickets: number;
  totalParticipants: number;
  isFirstPrizeWon: boolean;
  firstPrizeWinner: string | null;
  firstPrizePayout: number;
  secondPrizeWinner: string | null;
  secondPrizePayout: number;
  refundTotal: number;
  nextJackpotAmount: number;
}

export interface LotteryDrawOptions {
  now?: Date;
  db?: any;
  getJackpotPoolFn?: typeof getJackpotPool;
  addToJackpotFn?: typeof addToJackpot;
  deductFromJackpotFn?: typeof deductFromJackpot;
  consumeInventoryItemsFn?: typeof consumeInventoryItems;
  updatePlayerCoinsAndInventoryFn?: typeof updatePlayerCoinsAndInventory;
  sendShopNotificationFn?: typeof sendShopNotification;
}

interface LotteryParticipant {
  player: any;
  ticketCount: number;
}

/** 宝くじ1口の価格。shop/route.ts の lottery_ticket.price と一致させること */
export const TICKET_PRICE = 100;

/** 二重抽選ガード用の ktm_settings キー（新規テーブル不要・casino_jackpot_pool とも干渉しない） */
export const LOTTERY_LAST_DRAW_KEY = 'casino_lottery_last_draw';

/** 二重抽選ガードの最短間隔（6日未満なら再抽選しない） */
export const LOTTERY_MIN_INTERVAL_DAYS = 6;
export const LOTTERY_MIN_INTERVAL_MS = LOTTERY_MIN_INTERVAL_DAYS * 24 * 60 * 60 * 1000;

/**
 * 前回抽選日時から 6 日未満かどうかを判定する（Bot 指示文44: 二重抽選ガード）
 */
export function isWithinLotteryCooldown(
  lastDrawAt: string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!lastDrawAt) return false;
  const lastMs = Date.parse(lastDrawAt);
  if (Number.isNaN(lastMs)) return false;
  return now.getTime() - lastMs < LOTTERY_MIN_INTERVAL_MS;
}

async function getLastLotteryDrawAt(db: any): Promise<string | null> {
  const { data, error } = await db
    .from('ktm_settings')
    .select('value')
    .eq('key', LOTTERY_LAST_DRAW_KEY)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to fetch last lottery draw timestamp: ${error.message}`);
  }
  const value = data?.value;
  return typeof value?.lastDrawAt === 'string' ? value.lastDrawAt : null;
}

async function recordLastLotteryDraw(
  db: any,
  now: Date,
  meta: { totalTickets: number; totalParticipants: number }
): Promise<void> {
  const iso = now.toISOString();
  const { error } = await db
    .from('ktm_settings')
    .upsert(
      {
        key: LOTTERY_LAST_DRAW_KEY,
        value: {
          lastDrawAt: iso,
          totalTickets: meta.totalTickets,
          totalParticipants: meta.totalParticipants,
        },
        updated_at: iso,
      },
      { onConflict: 'key' }
    );
  if (error) {
    console.warn('[lotteryEngine] Failed to save casino_lottery_last_draw:', error.message);
  }
}

/**
 * 週末メガ宝くじ 抽選エンジン（等級分け＆キャリーオーバー方式）
 *
 * 賞金はすべて当週の売上（TICKET_PRICE × 口数）の内訳から拠出され、
 * 払い戻し総額が売上を超えることはない（コインの純粋な再分配）。
 * 🥇 1等 (MEGA JACKPOT): 当選確率 8%（購入口数に応じて抽選） ➔ 金庫全額総取り。外れたら売上の60%をキャリーオーバー
 * 🥈 2等 (ラッキー賞): 購入チケットの中から必ず1口当選 ➔ 売上の10%（上限1,000コイン）
 * 🥉 3等 (参加還元賞): 購入した全口 ➔ 1口につき30コイン（売上の30%）還元
 */
export async function executeLotteryDraw(options: LotteryDrawOptions = {}): Promise<LotteryResult> {
  const {
    now = new Date(),
    db = supabase,
    getJackpotPoolFn = getJackpotPool,
    addToJackpotFn = addToJackpot,
    deductFromJackpotFn = deductFromJackpot,
    consumeInventoryItemsFn = consumeInventoryItems,
    updatePlayerCoinsAndInventoryFn = updatePlayerCoinsAndInventory,
    sendShopNotificationFn = sendShopNotification,
  } = options;

  if (!db) {
    throw new Error('Supabase admin is not configured');
  }

  // 0. 二重抽選ガード（Bot 指示文44）: 前回抽選から6日未満なら抽選・消費・発表を行わず早期リターン
  const lastDrawAt = await getLastLotteryDrawAt(db);
  const currentPool = await getJackpotPoolFn();
  const curJackpotAmount = currentPool.amount;

  if (isWithinLotteryCooldown(lastDrawAt, now)) {
    return {
      success: true,
      skipped: true,
      lastDrawAt,
      message: `Skipped lottery draw: last draw was at ${lastDrawAt} (within ${LOTTERY_MIN_INTERVAL_DAYS} days).`,
      totalTickets: 0,
      totalParticipants: 0,
      isFirstPrizeWon: false,
      firstPrizeWinner: null,
      firstPrizePayout: 0,
      secondPrizeWinner: null,
      secondPrizePayout: 0,
      refundTotal: 0,
      nextJackpotAmount: curJackpotAmount,
    };
  }

  // 1. 全プレイヤーを取得（宝くじ抽選・コイン付与に必要な列のみ）
  const { data: players, error: fetchErr } = await db
    .from('ktm_players')
    .select('id, name, discord_id, coins, inventory, role_preferences, metadata, highest_rank, mmr, is_active');

  if (fetchErr || !players) {
    throw new Error(`Failed to fetch players: ${fetchErr?.message}`);
  }

  // 2. 宝くじチケット（lottery_ticket）を所持しているプレイヤーを集計
  const participants: LotteryParticipant[] = [];
  const flatTickets: Array<{ player: any; ticketIdx: number }> = [];

  for (const p of players) {
    const seen = getPlayerInventory(p).filter((item: any) => item.id === 'lottery_ticket').length;
    if (seen === 0) continue;

    // 抽選の前にチケットを DB 上で回収し、実際に回収できた枚数だけ抽選に入れる（consume_player_items、migration 110）。
    // 以前は抽選後に「チケットを除いた持ち物」で丸ごと上書きしており、抽選中にショップで買った物
    // （宝くじチケット自体も含む。コインは引かれたまま）が消えていた。読んだ後に買われたチケットは来週へ持ち越す（2026-10-19）
    const ticketCount = await consumeInventoryItemsFn(p, 'lottery_ticket', seen);
    if (ticketCount === 0) continue;

    participants.push({ player: p, ticketCount });
    for (let i = 0; i < ticketCount; i++) {
      flatTickets.push({ player: p, ticketIdx: i });
    }
  }

  const totalTickets = flatTickets.length;
  const totalParticipants = participants.length;

  // 参加者が0人の場合
  if (totalTickets === 0) {
    const embed = {
      title: '🎟️ 【週末メガ宝くじ】 抽選結果発表',
      description: `今週は宝くじの購入者がいなかったため、**ジャックポットは全額次週へキャリーオーバー**されます！\n\n💰 **現在のキャリーオーバー金庫**: **\`${curJackpotAmount.toLocaleString()}\` コイン**\n\n次週の抽選に向けて、カジノショップ（1口 100コイン）で購入して夢のジャックポット総取りを狙おう！`,
      color: 0xf59e0b,
      footer: { text: 'KTM 週末メガ宝くじ • 毎週日曜 22:00 定期抽選' },
      timestamp: new Date().toISOString(),
    };

    await sendShopNotificationFn({ embeds: [embed] });
    await recordLastLotteryDraw(db, now, { totalTickets: 0, totalParticipants: 0 });

    return {
      success: true,
      message: 'No participants this week. Jackpot carried over.',
      totalTickets: 0,
      totalParticipants: 0,
      isFirstPrizeWon: false,
      firstPrizeWinner: null,
      firstPrizePayout: 0,
      secondPrizeWinner: null,
      secondPrizePayout: 0,
      refundTotal: 0,
      nextJackpotAmount: curJackpotAmount,
    };
  }

  // 3. 抽選ロジック
  const coinGains: Map<number, number> = new Map();
  participants.forEach(pt => coinGains.set(pt.player.id, 0));

  // ── 賞金原資の配分（2026-10-04 改定: 2等1,000コイン保証＆金庫プール補充） ─────────────────────────
  // 3等（参加還元）: 売上の30% → 1口あたり30コイン
  // 2等（ラッキー賞）: 固定 1,000 コイン！
  //   ・まず売上の10%を充当
  //   ・不足分は金庫プール（jackpot_pool）から補充
  // 1等原資（金庫積立）: 残り売上の60%を金庫へ積み立て
  const ticketSales = totalTickets * TICKET_PRICE;
  const REFUND_PER_TICKET = 30;                                  // 売上の30%
  const totalRefund = totalTickets * REFUND_PER_TICKET;

  const TARGET_SECOND_PRIZE = 1000;
  const salesForSecond = Math.floor(ticketSales * 0.10);
  const neededFromPool = Math.max(0, TARGET_SECOND_PRIZE - salesForSecond);

  // 金庫プールから不足分を引き出して補填
  const { deducted: poolCover, remaining: poolAfterCover } = await deductFromJackpotFn(neededFromPool);
  const SECOND_PRIZE_COINS = salesForSecond + poolCover;

  const jackpotContribution = Math.max(0, ticketSales - totalRefund - salesForSecond);

  // 🥇 1等 (MEGA JACKPOT): 当選確率 8%
  const isFirstPrizeWon = Math.random() < 0.08;
  let firstPrizeWinner: any = null;
  let firstPrizePayout = 0;
  let nextJackpotAmount = poolAfterCover;

  if (isFirstPrizeWon) {
    const winningTicket = flatTickets[Math.floor(Math.random() * flatTickets.length)];
    firstPrizeWinner = winningTicket.player;
    // 当選時は「2等補填後の金庫 ＋ 今回の売上からの積立」を総取りする
    firstPrizePayout = poolAfterCover + jackpotContribution;
    coinGains.set(firstPrizeWinner.id, (coinGains.get(firstPrizeWinner.id) || 0) + firstPrizePayout);

    const RESET_JACKPOT = 0;
    nextJackpotAmount = RESET_JACKPOT;
    await db
      .from('ktm_settings')
      .upsert({
        key: 'casino_jackpot_pool',
        value: {
          amount: RESET_JACKPOT,
          lastWinner: firstPrizeWinner.name || firstPrizeWinner.ign || 'Anonymous',
          lastPayout: firstPrizePayout,
          lastWonAt: now.toISOString(),
        },
        updated_at: now.toISOString(),
      }, { onConflict: 'key' });
  } else {
    // キャリーオーバー！ 売上積立分を金庫へ積み立て
    nextJackpotAmount = await addToJackpotFn(jackpotContribution);
  }

  // 🥈 2等 (ラッキー賞): 購入チケットの中から必ず1口選出（1,000コイン）
  // 複数人参加時は1等当選者以外の参加者チケットから優先選出（コミュニティへの公平分配）
  const eligibleSecondTickets = (isFirstPrizeWon && totalParticipants > 1)
    ? flatTickets.filter(t => t.player.id !== firstPrizeWinner?.id)
    : flatTickets;
  const poolForSecond = eligibleSecondTickets.length > 0 ? eligibleSecondTickets : flatTickets;

  const secondPrizeTicket = poolForSecond[Math.floor(Math.random() * poolForSecond.length)];
  const secondPrizeWinner = secondPrizeTicket.player;
  const secondPrizeWinnerName = secondPrizeWinner?.name || secondPrizeWinner?.ign || 'Anonymous';
  coinGains.set(secondPrizeWinner.id, (coinGains.get(secondPrizeWinner.id) || 0) + SECOND_PRIZE_COINS);

  // 🥉 3等 (参加還元賞): 購入口数 1口あたり 30コイン還元
  // ※コメントは長らく「ハズレ口数」だったが、実装は当初から1等・2等当選者を含む
  //   全口へ還元している。実装に合わせて表記を是正した（2026-09-22）。
  for (const pt of participants) {
    coinGains.set(pt.player.id, (coinGains.get(pt.player.id) || 0) + pt.ticketCount * REFUND_PER_TICKET);
  }

  // 4. DB更新（チケット消費 & コイン加算）
  for (const pt of participants) {
    const curCoins = getPlayerCoins(pt.player);
    const addedCoins = coinGains.get(pt.player.id) || 0;
    const newCoins = curCoins + addedCoins;

    await updatePlayerCoinsAndInventoryFn({
      player: pt.player,
      newCoins,
      reason: 'lottery_prize',
      reasonMetadata: {
        tickets: pt.ticketCount,
        isFirstPrize: isFirstPrizeWon && firstPrizeWinner?.id === pt.player.id,
        isSecondPrize: secondPrizeWinner?.id === pt.player.id,
      },
    });
  }

  // 5. Discord `#ショップ通知` へ豪華Embedアナウンス送信
  const firstPrizeText = isFirstPrizeWon
    ? `🎉 **当選者誕生！！**\n👑 **${firstPrizeWinner?.name || firstPrizeWinner?.ign || 'Anonymous'}** さんが **\`${firstPrizePayout.toLocaleString()}\` コイン** を総取り獲得！おめでとうございます！`
    : `🔥 **当選者なし（キャリーオーバー発動！）**\n次週の賞金プールにチケット売上が加算され、さらに巨大化しました！\n💰 **次回キャリーオーバー額**: **\`${nextJackpotAmount.toLocaleString()}\` コイン**`;

  const embed = {
    title: '🎟️ 【週末メガ宝くじ】 当選結果速報！',
    description: `今週のメガ宝くじ抽選が完了いたしました！\n総購入口数: **${totalTickets} 口** （参加者: **${totalParticipants} 名**）\n\n━━━━━━━━━━━━━━━━━━━\n🥇 **1等: MEGA JACKPOT (総取り)**\n${firstPrizeText}\n\n🥈 **2等: ラッキー賞 (${SECOND_PRIZE_COINS.toLocaleString()} コイン)**\n🎯 当選者: **${secondPrizeWinnerName}** さん (+${SECOND_PRIZE_COINS.toLocaleString()}コイン)\n\n🥉 **3等: 参加還元賞**\n🛡️ 参加者全員へ 1口につき **${REFUND_PER_TICKET} コイン** をキャッシュバック還元！\n━━━━━━━━━━━━━━━━━━━`,
    color: isFirstPrizeWon ? 0x10b981 : 0xec4899,
    fields: [
      {
        name: '🎟️ 次回の宝くじ',
        value: 'カジノショップ（1口 100コイン）で今すぐ次週分のチケットを購入できます！',
        inline: false,
      },
    ],
    footer: { text: 'KTM 週末メガ宝くじ • 毎週日曜 22:00 定期抽選' },
    timestamp: new Date().toISOString(),
  };

  await sendShopNotificationFn({ embeds: [embed] });
  await recordLastLotteryDraw(db, now, { totalTickets, totalParticipants });

  return {
    success: true,
    totalTickets,
    totalParticipants,
    isFirstPrizeWon,
    firstPrizeWinner: firstPrizeWinner?.name || firstPrizeWinner?.ign || null,
    firstPrizePayout,
    secondPrizeWinner: secondPrizeWinnerName,
    secondPrizePayout: SECOND_PRIZE_COINS,
    refundTotal: totalRefund,
    nextJackpotAmount,
  };
}
