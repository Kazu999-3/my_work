import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../lib/supabaseAdmin';
import { findOrCreatePlayer, getPlayerCoins, updatePlayerCoinsAndInventory } from '../../../lib/playerCoins';
import { isLuckyDay, LUCKY_OMIKUJI_MULTIPLIER } from '../../../lib/luckyDay';
import { reportApiError } from '../../../lib/apiHandler';

export const dynamic = 'force-dynamic';

// ユーザーの所持コイン・ランキング・リアルタイム投票統計取得
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const discordId = searchParams.get('discordId');
    const name = searchParams.get('name');

    // 1. 所持コインランキング TOP 10
    let ranking: any[] = [];
    try {
      const { data: allPlayers, error: pErr } = await supabase
        .from('ktm_players')
        .select('name, discord_id, highest_rank, coins, role_preferences, metadata');

      if (pErr) throw pErr;

      // 2026-10-16: 以前は is_active !== false で絞っていたが、is_active は「今回のカスタムに参加するか」の
      // フラグで退会ではない（73人中54人が false）。そのため1位のなつみさん等が番付から消え、
      // 参加予定者だけで繰り上げた順位になっていた。/api/leaderboard/coins と同じく全員を対象にする。
      ranking = (allPlayers || [])
        .map((p: any) => ({
          name: p.name,
          discordId: p.discord_id,
          rank: p.highest_rank || 'UNRANKED',
          coins: getPlayerCoins(p),
        }))
        .sort((a: { coins: number }, b: { coins: number }) => b.coins - a.coins)
        .slice(0, 10);
    } catch (rErr) {
      console.warn('[bet GET] Ranking query failed:', rErr);
    }

    // 2. 指定ユーザーの残高と履歴
    let userCoins = 1000;
    let lastClaimDate: string | null = null;
    let lastRescueMonth: string | null = null;
    let userStreak = 0;
    let userMaxStreak = 0;

    if (discordId || name) {
      const player = await findOrCreatePlayer({
        discordId,
        name,
        autoCreate: false,
      });

      if (player) {
        userCoins = getPlayerCoins(player);
        lastClaimDate = player.role_preferences?.lastDailyClaim || null;
        lastRescueMonth = player.role_preferences?.lastRescueMonth || null;
        userStreak = Number(player.role_preferences?.betStreak) || 0;
        userMaxStreak = Number(player.role_preferences?.maxBetStreak) || userStreak;
      }
    }

    // 3. リアルタイム投票統計（現在アクティブな未精算ベット状況）
    let blueAmount = 0;
    let redAmount = 0;
    let blueCount = 0;
    let redCount = 0;
    let myBet: { team: 'BLUE' | 'RED'; amount: number } | null = null;

    try {
      // 現在アクティブなラウンド（最新の未確定 balancer_predictions）を特定し、
      // 前の試合の未精算ベットが次の試合の投票プールに混ざるのを防ぐ
      let currentRoundId: string | number | null = null;
      try {
        const { data: liveRound } = await supabase
          .from('balancer_predictions')
          .select('id')
          .is('match_id', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        currentRoundId = liveRound?.id ?? null;
      } catch (rErr) {
        console.warn('[bet GET] round linkage lookup warning:', rErr);
      }

      const { data: betTasks } = await supabase
        .from('edge_tasks')
        .select('payload')
        .eq('task_type', 'custom_bet')
        .eq('status', 'pending');

      if (betTasks && betTasks.length > 0) {
        const { filterBetsByRound } = await import('../../../lib/betOdds');
        const rawBets: any[] = betTasks.map((t: any) => t.payload).filter(Boolean);
        const bets = filterBetsByRound(rawBets, currentRoundId);
        blueAmount = bets.filter((b: any) => b.team === 'BLUE').reduce((s: number, b: any) => s + (b.amount || 0), 0);
        redAmount = bets.filter((b: any) => b.team === 'RED').reduce((s: number, b: any) => s + (b.amount || 0), 0);
        blueCount = bets.filter((b: any) => b.team === 'BLUE').length;
        redCount = bets.filter((b: any) => b.team === 'RED').length;

        if (discordId || name) {
          const { summarizeUserBet } = await import('../../../lib/betValidation');
          myBet = summarizeUserBet(bets, { discordId, name }, currentRoundId);
        }
      }
    } catch {}

    const totalAmount = blueAmount + redAmount;
    const blueRatio = totalAmount > 0 ? Math.round((blueAmount / totalAmount) * 100) : 50;
    const redRatio = totalAmount > 0 ? 100 - blueRatio : 50;

    const { getJackpotPool, addToJackpot } = await import('../../../lib/jackpot');
    const jackpot = await getJackpotPool();

    return NextResponse.json({
      success: true,
      userCoins,
      ranking,
      lastClaimDate,
      lastRescueMonth,
      userStreak,
      userMaxStreak,
      jackpot,
      myBet,
      betStats: {
        blueAmount,
        redAmount,
        blueCount,
        redCount,
        totalAmount,
        blueRatio,
        redRatio,
        jackpotAmount: jackpot.amount
      }
    });
  } catch (error: any) {
    console.error('Bet API GET error:', error);
    reportApiError({
      route: '/api/bet',
      error,
      statusCode: 500,
    });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// デイリーボーナス / 破産救済ボーナス受取
export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const { type } = body; // type: 'daily' | 'rescue'

    // ⚠️ 2026-09-22 セキュリティ修正:
    // 以前は認証が無く、ボディに他人の識別子を書くだけで他人のデイリーボーナスや
    // 破産救済保険を勝手に消化できた（受取権の踏み倒し）。
    const { getAuthSession } = await import('../../../lib/authGuard');
    const session = await getAuthSession();
    if (!session || (!session.discordId && !session.displayName && !session.username)) {
      return NextResponse.json({ error: 'ボーナスの受取にはDiscordログインが必要です。' }, { status: 401 });
    }

    // プレイヤーはセッションから特定する（ボディの識別子は受け付けない）
    const player = await findOrCreatePlayer({
      discordId: session.discordId,
      name: session.displayName || session.username,
      autoCreate: true,
    });

    if (!player) {
      return NextResponse.json({ error: 'プレイヤー情報の取得・初期化に失敗しました。時間をおいて再ログインしてください。' }, { status: 500 });
    }

    // 日本時間（JST = UTC+9）基準で今日の日付（YYYY-MM-DD）を取得
    const todayStr = new Intl.DateTimeFormat('ja-JP', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date()).replace(/\//g, '-');

    const currentCoins = getPlayerCoins(player);
    let addedCoins = 0;
    let successMessage = '';

    const currentMonth = todayStr.slice(0, 7); // 'YYYY-MM'

    let omikujiData: {
      tier: '大大吉' | '大吉' | '中吉' | '小吉';
      coins: number;
      icon: string;
      comment: string;
    } | null = null;

    if (type === 'daily') {
      const lastClaim = player.role_preferences?.lastDailyClaim;
      if (lastClaim === todayStr) {
        return NextResponse.json({ error: '本日のデイリーボーナスは受取済みです！明日またお越しください🎁' }, { status: 400 });
      }

      // 🎰 デイリーおみくじ抽選 (大大吉:10%, 大吉:25%, 中吉:40%, 小吉:25%)
      const rand = Math.random() * 100;
      if (rand < 10) {
        omikujiData = {
          tier: '大大吉',
          coins: 300,
          icon: '👑',
          comment: '超絶豪運！本日のカスタムで無双キャリー確定！？',
        };
      } else if (rand < 35) {
        omikujiData = {
          tier: '大吉',
          coins: 200,
          icon: '🌟',
          comment: '大幸運！ここぞという場面の判断が冴え渡る予感！',
        };
      } else if (rand < 75) {
        omikujiData = {
          tier: '中吉',
          coins: 150,
          icon: '🎯',
          comment: '好調！チームプレイと連携が光る充実の1日！',
        };
      } else {
        omikujiData = {
          tier: '小吉',
          coins: 100,
          icon: '🍀',
          comment: '堅実！コツコツ貯めて勝負どころに備えよう！',
        };
      }

      // 🍀 ラッキーデー（7・17・27日）はおみくじの報酬2倍（2026-10-17）
      const lucky = isLuckyDay();
      addedCoins = omikujiData.coins * (lucky ? LUCKY_OMIKUJI_MULTIPLIER : 1);
      omikujiData.coins = addedCoins; // 画面のおみくじ演出にも2倍後の額を出す
      successMessage = `${omikujiData.icon} 【${omikujiData.tier}】+${addedCoins}コイン を獲得しました！${lucky ? '（🍀ラッキーデーで2倍）' : ''} ${omikujiData.comment}`;
    } else if (type === 'rescue') {
      const lastRescue = player.role_preferences?.lastRescueMonth;
      if (lastRescue === currentMonth) {
        return NextResponse.json({ error: '破産救済保険の受取は月1回までです。今月分はすでに利用済みです（来月1日以降に再度利用可能になります）。' }, { status: 400 });
      }
      if (currentCoins >= 100) {
        return NextResponse.json({ error: '破産救済ボーナスは残高100コイン未満のときのみ利用可能です。' }, { status: 400 });
      }
      addedCoins = 300;
      successMessage = '💸 破産救済保険が発動！ +300コイン を獲得して復活しました！🔥（※月1回限定）';
    } else {
      return NextResponse.json({ error: '不正なボーナスタイプです。' }, { status: 400 });
    }

    // 受取の印を1回の UPDATE で付け、付けられた時だけ報酬を渡す（同時に2回送ると2回もらえていた。migration 108、2026-10-19）
    {
      const claimKey = type === 'daily' ? 'lastDailyClaim' : 'lastRescueMonth';
      const claimValue = type === 'daily' ? todayStr : currentMonth;
      const { data: claimed, error: claimErr } = await supabase.rpc('claim_player_once', {
        p_name: player.name,
        p_key: claimKey,
        p_value: claimValue,
      });
      const claimMissing = !!claimErr && (claimErr.code === 'PGRST202' || /claim_player_once/.test(claimErr.message || ''));
      if (claimErr && !claimMissing) {
        return NextResponse.json({ error: '受取処理に失敗しました。時間をおいて試してください。' }, { status: 500 });
      }
      if (!claimMissing && claimed !== true) {
        return NextResponse.json({
          error: type === 'daily'
            ? '本日のデイリーボーナスは受取済みです！明日またお越しください🎁'
            : '破産救済保険の受取は月1回までです。今月分はすでに利用済みです。',
        }, { status: 400 });
      }
    }

    const newCoins = currentCoins + addedCoins;
    const rolePreferencesUpdate = {
      ...(type === 'daily' ? { lastDailyClaim: todayStr } : {}),
      ...(type === 'rescue' ? { lastRescueMonth: currentMonth } : {}),
    };

    const updateRes = await updatePlayerCoinsAndInventory({
      player,
      newCoins,
      rolePreferencesUpdate,
      reason: type === 'daily' ? 'daily_omikuji' : 'rescue_insurance',
      reasonMetadata: omikujiData ? { tier: omikujiData.tier } : undefined,
    });

    if (!updateRes.success) {
      return NextResponse.json({ error: 'コインの更新に失敗しました: ' + updateRes.error }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      remainingCoins: newCoins,
      message: successMessage,
      omikuji: omikujiData,
    });
  } catch (error: any) {
    console.error('Bonus claim error:', error);
    reportApiError({
      route: '/api/bet',
      error,
      statusCode: 500,
    });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// ベット受付
export async function POST(req: Request) {
  try {
    const body = await req.json();
    // ⚠️ body.odds は受け取らない。オッズはサーバーが算出した値のみを使う（下記参照）。
    const { discordId, playerName, team, amount, matchId } = body;
    const rawNum = Number(amount);
    const parsedAmount = Math.floor(rawNum);
    if (!team || !Number.isFinite(rawNum) || !Number.isSafeInteger(parsedAmount) || parsedAmount <= 0) {
      return NextResponse.json({ error: 'チームと有効な賭け金（1コイン以上の整数）を指定してください。' }, { status: 400 });
    }

    if (!['BLUE', 'RED'].includes(team.toUpperCase())) {
      return NextResponse.json({ error: 'ベット対象は BLUE または RED です。' }, { status: 400 });
    }

    if (!discordId && !playerName) {
      return NextResponse.json({ error: 'プレイヤー情報が不足しています。' }, { status: 400 });
    }

    // 他者のコインを勝手に賭けないよう本人・管理者検証。
    // KTM Bot（Discordの /bet モーダル）からも叩かれるが、Botはセッションcookieを持たず
    // X-Bot-Secret しか送らないため、Bot経由は verifyBotSecretStrict で許可する。
    // Discord Interaction は署名検証済みで discordId は詐称できないため、
    // Bot経由の場合に限りボディの識別子を正本として扱ってよい。
    const { verifyUserOrAdmin } = await import('../../../lib/authGuard');
    const { verifyBotSecretStrict } = await import('../../../lib/botAuth');
    const isBot = verifyBotSecretStrict(req).ok;

    let actorDiscordId = discordId;
    let actorName = playerName;

    if (!isBot) {
      const authCheck = await verifyUserOrAdmin({ discordId, playerName });
      if (!authCheck.ok || !authCheck.session) {
        return NextResponse.json({ error: authCheck.error || 'Discordログインが必要です。' }, { status: 403 });
      }
      // プレイヤーの特定はセッションの識別子を正本とする（ボディの値は信用しない）。
      // 管理者が代理でベットを入れる運用だけは従来どおりボディ指定を許可する。
      const session = authCheck.session;
      const actAsOther = session.isAdmin && (discordId || playerName);
      actorDiscordId = actAsOther ? discordId : (session.discordId || discordId);
      actorName = actAsOther ? playerName : (session.displayName || session.username || playerName);
    }

    const player = await findOrCreatePlayer({
      discordId: actorDiscordId,
      name: actorName,
      autoCreate: true,
    });

    if (!player) {
      return NextResponse.json({ error: 'プレイヤーが見つかりません。名簿登録を行ってください。' }, { status: 404 });
    }

    // 受付中の試合（最新のチーム分けの承認待ち）があり、締め切り前であること。
    // 2026-10-19: 締め切りは「その回で最初に保存した時刻+15分」に固定（やり直しで延びないよう修正）。
    const { data: latestPending, error: pendingErr } = await supabase
      .from('edge_tasks')
      .select('payload, created_at')
      .eq('task_type', 'balancer_pending')
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!pendingErr) {
      if (!latestPending) {
        return NextResponse.json({ error: '現在、予想を受け付けている試合はありません。' }, { status: 409 });
      }
      const { betDeadlineMs, BET_DEADLINE_MINUTES } = await import('../../../lib/betDeadline');
      // 観戦投票（勝敗予想）の締め切り判定: Discordへチーム発表した時刻（announcedAt）を起点とする
      const announcedAt = latestPending.payload?.announcedAt || latestPending.payload?.balanceResult?.announcedAt;

      // まだDiscordでチーム発表されていない場合（バランサーで案を検討中）のフライング防止
      if (!announcedAt) {
        const draftElapsedMs = Date.now() - new Date(latestPending.created_at).getTime();
        if (draftElapsedMs < BET_DEADLINE_MINUTES * 60 * 1000) {
          return NextResponse.json({
            error: `この試合はまだDiscordでチーム発表されていません。発表後に予想受付が開始されます（発表から${BET_DEADLINE_MINUTES}分間）。`
          }, { status: 409 });
        }
      }

      const matchCreatedAt = announcedAt || latestPending.payload?.initialCreatedAt || latestPending.created_at;
      if (Date.now() > betDeadlineMs(matchCreatedAt)) {
        return NextResponse.json({ error: `この試合の予想受付は締め切られました（チーム発表から${BET_DEADLINE_MINUTES}分）。` }, { status: 409 });
      }
    }

    // ⚔️ 出場選手（BLUE / RED チームメンバー）のベット禁止チェック
    try {
      const bResult = latestPending?.payload?.balanceResult;
      if (bResult) {
        const playingMembers = [...(bResult.teamBlue || []), ...(bResult.teamRed || [])];
        const isParticipant = playingMembers.some((p: any) => {
          const pName = (p.name || '').trim().toLowerCase();
          const pDiscord = p.discordId || p.discord_id;
          const targetName = (player.name || '').trim().toLowerCase();
          const targetDiscord = player.discord_id || discordId;
          return pName === targetName || (pDiscord && targetDiscord && pDiscord === targetDiscord);
        });

        if (isParticipant) {
          return NextResponse.json({
            error: '⚔️ 試合の出場選手はこの試合にベットすることはできません（公正な運用のための観戦者・非参加者限定機能です）。全力で勝利を目指してください🔥'
          }, { status: 403 });
        }
      }
    } catch (chkErr) {
      console.warn('[bet POST] Participant check warning:', chkErr);
    }

    // 🎯 このベットが属する「ラウンド」を特定
    let roundId: string | number | null = null;
    try {
      const { data: liveRound } = await supabase
        .from('balancer_predictions')
        .select('id')
        .is('match_id', null)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      roundId = liveRound?.id ?? null;
    } catch (rErr) {
      console.warn('[bet POST] round linkage lookup warning:', rErr);
    }

    // 🚫 両建て（同一試合で BLUE と RED の両方に投票する行為）の防止
    try {
      const { data: openBetTasks } = await supabase
        .from('edge_tasks')
        .select('payload')
        .eq('task_type', 'custom_bet')
        .eq('status', 'pending');

      if (openBetTasks && openBetTasks.length > 0) {
        const { checkHedgeBet } = await import('../../../lib/betValidation');
        const existingBets = openBetTasks.map((t: any) => t.payload).filter(Boolean);
        const hedgeCheck = checkHedgeBet(
          existingBets,
          { discordId: player.discord_id || discordId, name: player.name },
          team,
          roundId
        );

        if (hedgeCheck.isHedge) {
          return NextResponse.json({
            error: `すでに【${hedgeCheck.oppositeTeam}】チームに投票済みです！同一の試合で両方のチームに投票（両建て）することはできません。`,
          }, { status: 409 });
        }
      }
    } catch (hedgeErr) {
      console.warn('[bet POST] Hedge check warning:', hedgeErr);
    }

    const currentCoins = getPlayerCoins(player);
    const betAmount = Math.min(parsedAmount, currentCoins);
    if (betAmount <= 0 || currentCoins < betAmount) {
      return NextResponse.json({ error: `所持コインが足りません（現在: ${currentCoins}コイン）。` }, { status: 400 });
    }

    // コインを控除
    const newCoins = currentCoins - betAmount;
    const updateRes = await updatePlayerCoinsAndInventory({
      player,
      newCoins,
      reason: 'bet_place',
      reasonMetadata: { team: team.toUpperCase(), amount: betAmount },
    });

    if (!updateRes.success) {
      return NextResponse.json({ error: 'コインの控除に失敗しました。' }, { status: 500 });
    }

    // ベットレコードを edge_tasks に保存（試合確定時の自動精算・配当払い出し用）
    // ⚠️ オッズは「このベットを投入する直前の投票状況」からサーバーが算出する（クライアント申告oddsは不使用）。
    const { calculateBetOdds, fetchPendingBetTotals } = await import('../../../lib/betOdds');
    const totalsBefore = await fetchPendingBetTotals(supabase, roundId);
    const serverOdds = calculateBetOdds(totalsBefore.blueAmount, totalsBefore.redAmount);
    const effectiveOdds = team.toUpperCase() === 'BLUE' ? serverOdds.blue : serverOdds.red;
    const { error: taskInsertErr } = await supabase
      .from('edge_tasks')
      .insert({
        task_type: 'custom_bet',
        status: 'pending',
        payload: {
          player_name: player.name,
          discord_id: player.discord_id || discordId || null,
          team: team.toUpperCase(),
          amount: betAmount,
          odds: effectiveOdds,
          match_id: matchId || null,
          round_id: roundId, // このベットが属するラウンド(balancer_predictions.id)。精算時の照合キー
          created_at: new Date().toISOString()
        }
      });

    if (taskInsertErr) {
      console.error('[bet POST] edge_tasks insert failed, rolling back coins:', taskInsertErr);
      // 控除したコインを返金ロールバック（コイン消失を防止）
      await updatePlayerCoinsAndInventory({
        player: { ...player, coins: newCoins },
        newCoins: currentCoins,
        reason: 'bet_rollback',
        reasonMetadata: { team: team.toUpperCase(), amount: betAmount, error: taskInsertErr.message },
      }).catch((rbErr) => console.error('[bet POST] rollback failed:', rbErr));
      return NextResponse.json({ error: 'ベットの記録に失敗したため、コインを返金しました。もう一度お試しください。' }, { status: 500 });
    }

    try {
      // 💎 ベット金額の 5% をサーバー共有ジャックポット金庫へ自動積立
      const { addToJackpot } = await import('../../../lib/jackpot');
      await addToJackpot(Math.max(1, Math.floor(betAmount * 0.05)));
    } catch (jpErr) {
      console.warn('[bet POST] jackpot insert warning:', jpErr);
    }

    const oddsText = ` (オッズ: x${effectiveOdds}倍)`;

    return NextResponse.json({
      success: true,
      playerName: player.name,
      team: team.toUpperCase(),
      amount: betAmount,
      remainingCoins: newCoins,
      odds: effectiveOdds,
      message: `🎉 ${player.name} さんが 【${team.toUpperCase()} チーム】に ${betAmount}コイン をベットしました！${oddsText}（残り: ${newCoins}コイン）`,
    });
  } catch (error: any) {
    console.error('Bet API POST error:', error);
    reportApiError({
      route: '/api/bet',
      error,
      statusCode: 500,
    });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
