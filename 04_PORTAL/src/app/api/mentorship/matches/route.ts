import { NextResponse } from 'next/server';
import { fetchAllRows } from '../../../../lib/fetchAll';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import { getAuthSession } from '../../../../lib/authGuard';
import { verifyBotSecret } from '../../../../lib/botAuth';
import { findOrCreatePlayer, getPlayerCoins, updatePlayerCoinsAndInventory } from '../../../../lib/playerCoins';
import { MENTORSHIP_DURATIONS } from '../../../../lib/mentorshipConstants';
import { isFirstPairing, isGraduationBonusEligible } from '../../../../lib/mentorshipRewards';
import { sendErrorNotification } from '../../../../lib/discordNotify';
// 師弟の通知は DM ではなく本人の個別案内チャンネルへ送る（2026-10-20 ユーザー判断）
import { sendToMemberChannel } from '../../../../lib/onboardingChannels';
import { syncMentorshipDashboard, createMentorshipForumThread } from '../../../../lib/discordMentorship';
import { autoCloseExpiredMentorshipMatches } from '../../../../lib/mentorshipAutoClose';

export const dynamic = 'force-dynamic';


export interface MentorshipCheckin {
  id: string;
  trigger: 'DAYS_7' | 'MATCHES_3';
  triggeredAt: string;
  status: 'PENDING' | 'COMPLETED';
  pupilFeedback?: {
    rating: number; // 1-5
    growthNote: string; // 教わって上達した手応え
    challenges: string; // 今の悩み・次の目標
    submittedAt: string;
  };
  mentorFeedback?: {
    praise: string; // 見ていて上達を感じた点
    advice: string; // 次の一歩への助言
    submittedAt: string;
  };
  statsSnapshot?: {
    matchesPlayed: number;
    winRate: number;
    soloqRank?: string;
  };
}

export interface MatchMeta {
  durationKey: string;
  durationLabel: string;
  durationDays: number;
  commStyle?: string;
  autoRenew: boolean;
  message: string;
  fromDiscordId: string;
  cancelReason?: string;
  progressNotes?: string;
  targetRank?: string;
  threadId?: string;
  threadUrl?: string;
  checkins?: MentorshipCheckin[];
}

export function parseNotesMeta(notes: string | null): MatchMeta {
  const defaultMeta: MatchMeta = {
    durationKey: '30_DAYS',
    durationLabel: '🎯 約1ヶ月（推奨・標準コース）',
    durationDays: 30,
    commStyle: 'VC_ACTIVE',
    autoRenew: false,
    message: '',
    fromDiscordId: '',
    progressNotes: '',
    targetRank: '',
    threadId: '',
    threadUrl: '',
    checkins: [],
  };

  if (!notes) return defaultMeta;

  try {
    if (notes.startsWith('{') && notes.endsWith('}')) {
      const parsed = JSON.parse(notes);
      return { ...defaultMeta, ...parsed };
    }
  } catch (_) {}

  // 構造化タグ文字列のパース
  const fromMatch = notes.match(/\[FROM:([^\]]+)\]/);
  const durMatch = notes.match(/\[DURATION:([^\]]+)\]/);
  const renewMatch = notes.match(/\[AUTORENEW:([^\]]+)\]/);
  const cleanMsg = notes
    .replace(/\[FROM:[^\]]+\]/g, '')
    .replace(/\[DURATION:[^\]]+\]/g, '')
    .replace(/\[AUTORENEW:[^\]]+\]/g, '')
    .trim();

  const durKey = durMatch ? durMatch[1] : '30_DAYS';
  const durationInfo = MENTORSHIP_DURATIONS[durKey] || MENTORSHIP_DURATIONS['30_DAYS'];

  return {
    durationKey: durKey,
    durationLabel: durationInfo.label,
    durationDays: durationInfo.days,
    commStyle: 'VC_ACTIVE',
    autoRenew: renewMatch ? renewMatch[1] === 'true' : false,
    message: cleanMsg,
    fromDiscordId: fromMatch ? fromMatch[1] : '',
    progressNotes: '',
    targetRank: '',
  };
}

export function encodeNotesMeta(meta: Partial<MatchMeta>): string {
  const durKey = meta.durationKey || '30_DAYS';
  const durInfo = MENTORSHIP_DURATIONS[durKey] || MENTORSHIP_DURATIONS['30_DAYS'];
  const fullMeta: MatchMeta = {
    durationKey: durKey,
    durationLabel: durInfo.label,
    durationDays: durInfo.days,
    commStyle: meta.commStyle || 'VC_ACTIVE',
    autoRenew: meta.autoRenew !== undefined ? meta.autoRenew : false,
    message: meta.message || '',
    fromDiscordId: meta.fromDiscordId || '',
    cancelReason: meta.cancelReason || '',
    progressNotes: meta.progressNotes || '',
    targetRank: meta.targetRank || '',
    threadId: meta.threadId || '',
    threadUrl: meta.threadUrl || '',
    checkins: meta.checkins || [],
  };
  return JSON.stringify(fullMeta);
}

/**
 * #🤝師弟募集 チャンネルへ投稿する。Bot で直接投稿し、できなければ Webhook（設定されていれば）。
 * 2026-10-19: ペア結成のお知らせとオファーの代替通知は Webhook（DISCORD_WEBHOOK_URL / DISCORD_RECRUIT_WEBHOOK_URL）だけを
 * 使っており、どちらも本番に未設定のため一度もチャンネルに届いていなかった。卒業のお知らせと同じ Bot 投稿にそろえる。
 */
async function postToMentorshipChannel(payload: { content?: string; embeds: any[] }): Promise<boolean> {
  const botToken = process.env.DISCORD_BOT_TOKEN;
  const mentorshipChannelId = process.env.DISCORD_MENTORSHIP_CHANNEL_ID || '1550159520687325205';
  if (botToken && mentorshipChannelId) {
    try {
      const res = await fetch(`https://discord.com/api/v10/channels/${mentorshipChannelId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bot ${botToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, allowed_mentions: { parse: ['users'] } }),
      });
      if (res.ok) return true;
      console.warn('[mentorship/matches] Bot channel post failed:', res.status);
    } catch (e) {
      console.warn('[mentorship/matches] Bot channel post error:', e);
    }
  }
  const webhookUrl = process.env.DISCORD_WEBHOOK_URL || process.env.DISCORD_RECRUIT_WEBHOOK_URL;
  if (!webhookUrl) return false;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch (err) {
    console.warn('[mentorship/matches] Webhook post error:', err);
    return false;
  }
}

/**
 * Discord への師弟ペア結成速報の通知ヘルパー（個別案内チャンネル ＋ チャンネル通知 ＋ 専用チャットリンク）
 */
async function sendDiscordPairAnnounce(
  mentorName: string,
  pupilName: string,
  durationLabel: string,
  mentorDiscordId?: string,
  pupilDiscordId?: string,
  threadUrl?: string
) {
  const portalUrl = 'https://my-work-8jbd.vercel.app/mypage';
  const threadLinkText = threadUrl
    ? `\n\n💬 **[🎓 Discord専用指導チャットはこちら](${threadUrl})**`
    : '';

  const embed = {
    title: '🎉 【教えて先輩！】先輩・後輩ペアが結成されました！',
    description: `👑 **先輩:** ${mentorName}\n🌱 **後輩:** ${pupilName}\n⏱️ **活動期間:** ${durationLabel}\n\nお互いに楽しく上達していきましょう！キックオフガイドに沿ってまずは挨拶からスタート🤝\nマイページで目標ランク進捗と指導メモを共有できます。${threadLinkText}\n👉 **[マイページで確認する](${portalUrl})**`,
    color: 0x10b981, // エメラルドグリーン
    timestamp: new Date().toISOString(),
    footer: {
      text: 'KTM 教えて先輩！マッチング ＆ 自己紹介ハブ',
    },
  };

  // 1. 師匠・弟子の双方の個別案内チャンネルへ送信
  if (mentorDiscordId) {
    sendToMemberChannel(mentorDiscordId, { embeds: [embed] }).catch(() => {});
  }
  if (pupilDiscordId) {
    sendToMemberChannel(pupilDiscordId, { embeds: [embed] }).catch(() => {});
  }

  // 2. #🤝師弟募集 チャンネルへもアナウンス
  await postToMentorshipChannel({ embeds: [embed] });
}

/**
 * Discord への師弟卒業・指導完了速報の通知ヘルパー（個別案内チャンネル ＋ #🤝師弟募集チャンネル）
 */
async function sendDiscordGraduationAnnounce(
  mentorName: string,
  pupilName: string,
  durationLabel: string,
  mentorDiscordId?: string,
  pupilDiscordId?: string,
  bonusGiven = true
) {
  const portalUrl = 'https://my-work-8jbd.vercel.app/mentorship';
  const bonusLine = bonusGiven ? '両名に卒業ボーナス **+200コイン** を進呈しました！🪙\n' : '';
  const embed = {
    title: '🎓 【祝・卒業】指導期間が無事に修了しました！🎉',
    description: `👑 **先輩:** ${mentorName}\n🌱 **後輩:** ${pupilName}\n⏱️ **完走コース:** ${durationLabel}\n\n特訓完走おめでとうございます！✨\n${bonusLine}引き続きKTMカスタムやソロキューで切磋琢磨していきましょう！\n\n👉 **[教えて先輩！で新たな仲間を探す](${portalUrl})**`,
    color: 0xf59e0b, // Hextechゴールド
    timestamp: new Date().toISOString(),
    footer: {
      text: 'KTM 教えて先輩！マッチング ＆ 自己紹介ハブ',
    },
  };

  // 1. 師匠・弟子の個別案内チャンネルへ祝賀
  if (mentorDiscordId) {
    sendToMemberChannel(mentorDiscordId, { embeds: [embed] }).catch(() => {});
  }
  if (pupilDiscordId) {
    sendToMemberChannel(pupilDiscordId, { embeds: [embed] }).catch(() => {});
  }

  // 2. #🤝師弟募集 チャンネルへ
  await postToMentorshipChannel({
    content: `🎓 **【祝・卒業】** <@${mentorDiscordId}> 先輩 ＆ <@${pupilDiscordId}> 後輩ペアが指導を完走しました！お疲れ様でした！✨`,
    embeds: [embed],
  });
}

/**
 * Discord へのオファー着信速報通知ヘルパー（個別案内チャンネルへの通知 ＋ フォールバック）
 */
async function sendDiscordOfferNotification(
  fromName: string,
  toName: string,
  toDiscordId: string,
  durationLabel: string,
  message: string
) {
  const portalUrl = 'https://my-work-8jbd.vercel.app/mentorship';
  const embed = {
    title: '📩 【教えて先輩！】新たなオファーが届きました！',
    description: `👤 **申請者:** ${fromName}\n🎯 **対象:** ${toName}\n⏱️ **希望コース:** ${durationLabel}\n💬 **メッセージ:**\n> ${message}\n\nポータル画面を開いて [承諾] すると正式にペア結成となります！\n👉 **[ポータルで確認・承諾する](${portalUrl})**`,
    color: 0x3b82f6, // ブルー
    timestamp: new Date().toISOString(),
    footer: {
      text: 'KTM 教えて先輩！マッチング ＆ 自己紹介ハブ',
    },
  };

  // 1. まず相手本人の個別案内チャンネルへ送る
  if (toDiscordId) {
    const dmSuccess = await sendToMemberChannel(toDiscordId, { embeds: [embed] });
    if (dmSuccess) {
      console.log(`[mentorship/matches] Sent offer notification to member channel of ${toDiscordId}`);
      return;
    }
  }

  // 2. 個別案内チャンネルが無い場合は #🤝師弟募集 チャンネルへフォールバック
  await postToMentorshipChannel({
    content: toDiscordId ? `<@${toDiscordId}> 宛てに教えて先輩のオファーが届きました！` : undefined,
    embeds: [embed],
  });
}



/**
 * GET: 成立済みペア一覧 ＆ ログインユーザーの申請一覧（受信/送信）の取得
 */
export async function GET() {
  let myDiscordId: string | undefined = undefined;
  try {
    // 猶予期間（満了後7日）を超過したペアを自動解散して枠を解放
    await autoCloseExpiredMentorshipMatches().catch((err) => {
      console.warn('[mentorship/matches] autoClose warning:', err);
    });

    const session = await getAuthSession();
    myDiscordId = session?.discordId;

    // 1. 成立済み・卒業済みペア一覧 (ACTIVE or COMPLETED)
    const { data: rawMatches } = await supabase
      .from('mentorship_matches')
      .select(`
        *,
        mentor:mentorship_profiles!mentorship_matches_mentor_profile_id_fkey(*),
        pupil:mentorship_profiles!mentorship_matches_pupil_profile_id_fkey(*)
      `)
      .in('status', ['ACTIVE', 'COMPLETED'])
      .order('started_at', { ascending: false });

    // 師弟ペアのカスタム同伴実績（同一match_idでの参加）の集計
    const matchParticipantsMap = new Map<number, Set<string>>(); // match_id -> Set of player keys
    const matchDateMap = new Map<number, Date>(); // match_id -> Date

    try {
      const { data: ptRows } = await fetchAllRows((from, to) =>
        supabase
          .from('ktm_match_participants')
          .select('match_id, discord_id, player_name, created_at')
          .order('id', { ascending: false })
          .range(from, to)
      );

      if (ptRows) {
        for (const row of ptRows) {
          const mId = row.match_id;
          if (!matchParticipantsMap.has(mId)) {
            matchParticipantsMap.set(mId, new Set());
            if (row.created_at) matchDateMap.set(mId, new Date(row.created_at));
          }
          const set = matchParticipantsMap.get(mId)!;
          if (row.discord_id) set.add(row.discord_id);
          if (row.player_name) set.add(row.player_name);
        }
      }
    } catch (ptErr) {
      console.warn('[mentorship/matches] participants fetch warning:', ptErr);
    }

    // メタデータの展開と残り日数・同伴出撃数の計算
    const parsedMatches = (rawMatches || []).map((m: any) => {
      const meta = parseNotesMeta(m.notes);
      const started = m.started_at ? new Date(m.started_at) : new Date(m.created_at);
      const expiresAt = m.completed_at && m.status === 'COMPLETED'
        ? new Date(m.completed_at)
        : new Date(started.getTime() + (meta.durationDays || 14) * 24 * 60 * 60 * 1000);

      const now = new Date();
      const diffTime = expiresAt.getTime() - now.getTime();
      const remainingDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      const isExpired = remainingDays <= 0 && m.status === 'ACTIVE';

      // カスタム同伴試合数の集計
      const mDiscord = m.mentor?.discord_id || m.mentor_discord_id;
      const mName = m.mentor?.player_name;
      const pDiscord = m.pupil?.discord_id || m.pupil_discord_id;
      const pName = m.pupil?.player_name;

      let togetherMatchesCount = 0;
      let latestTogetherDate: Date | null = null;

      if (matchParticipantsMap.size > 0) {
        for (const [matchId, pSet] of matchParticipantsMap.entries()) {
          const mentorPresent = (mDiscord && pSet.has(mDiscord)) || (mName && pSet.has(mName));
          const pupilPresent = (pDiscord && pSet.has(pDiscord)) || (pName && pSet.has(pName));
          if (mentorPresent && pupilPresent) {
            togetherMatchesCount++;
            const matchDate = matchDateMap.get(matchId);
            if (matchDate && (!latestTogetherDate || matchDate > latestTogetherDate)) {
              latestTogetherDate = matchDate;
            }
          }
        }
      }

      let lastTogetherDaysAgo: number | null = null;
      if (latestTogetherDate) {
        lastTogetherDaysAgo = Math.floor((now.getTime() - latestTogetherDate.getTime()) / (24 * 60 * 60 * 1000));
      }

      return {
        ...m,
        meta,
        expiresAt: expiresAt.toISOString(),
        remainingDays,
        isExpired,
        togetherMatchesCount,
        lastTogetherAt: latestTogetherDate ? latestTogetherDate.toISOString() : null,
        lastTogetherDaysAgo,
      };
    });

    // 2. ログインユーザー宛の受信申請 / 送信申請 (PENDING)
    const pendingReceived: any[] = [];
    const pendingSent: any[] = [];

    if (myDiscordId) {
      const { data: pendingData } = await supabase
        .from('mentorship_matches')
        .select(`
          *,
          mentor:mentorship_profiles!mentorship_matches_mentor_profile_id_fkey(*),
          pupil:mentorship_profiles!mentorship_matches_pupil_profile_id_fkey(*)
        `)
        .eq('status', 'PENDING')
        .or(`mentor_discord_id.eq.${myDiscordId},pupil_discord_id.eq.${myDiscordId}`);

      if (pendingData) {
        pendingData.forEach((m: any) => {
          // シークレットお見合い便は通常オファー枠ではなく専用お見合いバナーで処理するため除外
          let isSecret = false;
          try {
            const raw = JSON.parse(m.notes || '{}');
            if (raw.isSecretProposal) isSecret = true;
          } catch (_) {}
          if (isSecret) return;

          const meta = parseNotesMeta(m.notes);
          const item = { ...m, meta };
          if (meta.fromDiscordId === myDiscordId) {
            pendingSent.push(item);
          } else {
            pendingReceived.push(item);
          }
        });
      }
    }

    return NextResponse.json({
      ok: true,
      matches: parsedMatches,
      pendingReceived,
      pendingSent,
      myDiscordId: myDiscordId || null,
      isAdmin: !!session?.isAdmin,
    });
  } catch (err: any) {
    console.error('[mentorship/matches] GET error:', err);
    sendErrorNotification({
      source: 'API',
      path: '/api/mentorship/matches',
      method: 'GET',
      error: err,
      statusCode: 500,
      userId: myDiscordId,
    }).catch(() => {});
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}

/**
 * DELETE: 師弟ペア・申請の削除（管理者専用または本人による申請キャンセル）
 */
export async function DELETE(request: Request) {
  let session: any = null;
  try {
    session = await getAuthSession();
    if (!session) {
      return NextResponse.json({ ok: false, error: '認証が必要です。' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const matchId = searchParams.get('id');

    if (!matchId) {
      return NextResponse.json({ ok: false, error: 'Match IDが必要です。' }, { status: 400 });
    }

    const { data: match, error: mErr } = await supabase
      .from('mentorship_matches')
      .select('*')
      .eq('id', matchId)
      .single();

    if (mErr || !match) {
      return NextResponse.json({ ok: false, error: 'マッチが見つかりません。' }, { status: 404 });
    }

    const isMine = match.mentor_discord_id === session.discordId || match.pupil_discord_id === session.discordId;

    // 管理者または関係者本人のみ削除可能
    if (!session.isAdmin && !isMine) {
      return NextResponse.json({ ok: false, error: '削除権限がありません。' }, { status: 403 });
    }

    // マッチを削除
    const { error } = await supabase
      .from('mentorship_matches')
      .delete()
      .eq('id', matchId);

    if (error) throw error;

    // もしペア中だった場合はプロフィールステータスを OPEN に戻す
    if (match.status === 'ACTIVE') {
      await supabase
        .from('mentorship_profiles')
        .update({ status: 'OPEN' })
        .in('id', [match.mentor_profile_id, match.pupil_profile_id]);
    }

    return NextResponse.json({ ok: true, message: '先輩・後輩ペア/申請を削除しました。' });
  } catch (err: any) {
    console.error('[mentorship/matches] DELETE error:', err);
    sendErrorNotification({
      source: 'API',
      path: '/api/mentorship/matches',
      method: 'DELETE',
      error: err,
      statusCode: 500,
      userId: session?.discordId,
      userName: session?.displayName,
    }).catch(() => {});
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}


/**
 * POST: 師弟マッチング操作 (APPLY / ACCEPT / REJECT / EXTEND / COMPLETE / CANCEL)
 */
export async function POST(request: Request) {
  let session: any = null;
  let body: any = null;
  try {
    session = await getAuthSession();
    body = await request.json();

    // 🤖 Bot/システム連携時のサーバーサイドセッションフォールバック
    if (!session?.discordId && body?.sessionUser?.discordId) {
      const authHeader = (request.headers.get('x-system-key') || '').trim();
      const expectedSystemKey = (process.env.SYSTEM_SYNC_KEY || '').trim();
      const botSecretResult = verifyBotSecret(request);

      // 高価値なサービスロールキーやBotトークンの流用を廃止し、専用SYSTEM_SYNC_KEYまたはBotSecretで検証
      const isAuthorized =
        (expectedSystemKey && authHeader === expectedSystemKey) ||
        botSecretResult.ok;

      if (isAuthorized) {
        session = {
          discordId: body.sessionUser.discordId,
          displayName: body.sessionUser.displayName || body.sessionUser.username || 'DiscordMember',
          username: body.sessionUser.username || 'member',
          isAdmin: false,
        };
      }
    }

    if (!session || !session.discordId) {
      return NextResponse.json(
        { ok: false, error: 'オファーを行うにはDiscordログインが必要です。' },
        { status: 401 }
      );
    }
    const {
      action = 'APPLY',
      targetProfileId,
      matchId,
      message = '',
      durationKey = '30_DAYS',
      commStyle = 'VC_ACTIVE',
      autoRenew = false,
      extendDays,
      reason = '円満解散（スケジュール都合・合意済み）',
    } = body;

    // マッチを操作するのは当事者（師匠・弟子）か管理者だけ（2026-10-19）。以前は誰がどのマッチでも
    // 承諾・卒業・解散・辞退・延長でき、承諾（+300）と卒業（+200）を繰り返して両者にコインを出し続けられた
    const MATCH_ACTIONS = ['EXTEND', 'COMPLETE', 'CANCEL', 'ACCEPT', 'REJECT', 'CREATE_THREAD', 'UPDATE_PROGRESS'];
    if (MATCH_ACTIONS.includes(action) && matchId) {
      const { data: owner } = await supabase
        .from('mentorship_matches')
        .select('mentor_discord_id, pupil_discord_id')
        .eq('id', matchId)
        .maybeSingle();
      if (!owner) {
        return NextResponse.json({ ok: false, error: 'マッチが見つかりません。' }, { status: 404 });
      }
      const isParty = session.discordId === owner.mentor_discord_id || session.discordId === owner.pupil_discord_id;
      if (!isParty && !session.isAdmin) {
        return NextResponse.json({ ok: false, error: 'この先輩・後輩ペアの当事者のみが操作できます。' }, { status: 403 });
      }
    }


    // ==========================================
    // 1. 期間延長 / そのまま実行 (EXTEND)
    // ==========================================
    if (action === 'EXTEND') {
      if (!matchId) {
        return NextResponse.json({ ok: false, error: '対象のマッチIDが必要です。' }, { status: 400 });
      }

      const { data: match, error: mErr } = await supabase
        .from('mentorship_matches')
        .select('*')
        .eq('id', matchId)
        .single();

      if (mErr || !match) {
        return NextResponse.json({ ok: false, error: 'マッチが見つかりません。' }, { status: 404 });
      }

      const currentMeta = parseNotesMeta(match.notes);
      const addDays = extendDays || currentMeta.durationDays || 14;
      const newDurationDays = currentMeta.durationDays + addDays;

      const newMeta: MatchMeta = {
        ...currentMeta,
        durationDays: newDurationDays,
        durationLabel: `🔥 継続中（計${newDurationDays}日間）`,
      };

      await supabase
        .from('mentorship_matches')
        .update({
          notes: JSON.stringify(newMeta),
          status: 'ACTIVE',
        })
        .eq('id', matchId);

      return NextResponse.json({
        ok: true,
        message: `⚡ 先輩・後輩期間を ${addDays} 日間そのまま延長しました！引き続き共闘をお楽しみください。`,
      });
    }

    // ==========================================
    // 2. 卒業・指導完了 (COMPLETE)
    // ==========================================
    if (action === 'COMPLETE') {
      if (!matchId) {
        return NextResponse.json({ ok: false, error: '対象のマッチIDが必要です。' }, { status: 400 });
      }

      const { data: match, error: mErr } = await supabase
        .from('mentorship_matches')
        .select(`
          *,
          mentor:mentorship_profiles!mentorship_matches_mentor_profile_id_fkey(*),
          pupil:mentorship_profiles!mentorship_matches_pupil_profile_id_fkey(*)
        `)
        .eq('id', matchId)
        .single();

      if (mErr || !match) {
        return NextResponse.json({ ok: false, error: 'マッチが見つかりません。' }, { status: 404 });
      }

      // 既に完了済みの場合は二重処理をスキップ
      if (match.status === 'COMPLETED') {
        return NextResponse.json({ ok: true, message: '既に卒業・指導完了済みです。' });
      }

      // 成立中（ACTIVE）のマッチだけを卒業にする。以前は解散・辞退済みのマッチも卒業にでき、そのたびに +200 が出た。
      // 状態の確認と更新を1回の UPDATE で行い、同時に2回押されても片方だけが通る
      const { data: completedRows } = await supabase
        .from('mentorship_matches')
        .update({
          status: 'COMPLETED',
          completed_at: new Date().toISOString(),
        })
        .eq('id', matchId)
        .eq('status', 'ACTIVE')
        .select('id');
      if (!completedRows || completedRows.length === 0) {
        return NextResponse.json({ ok: false, error: '成立中の先輩・後輩ペアだけを卒業にできます。' }, { status: 409 });
      }
      // 卒業ボーナスは成立から一定日数が経っている時だけ（成立してすぐ卒業、を繰り返してコインを得られないように）
      const giveGraduationBonus = isGraduationBonusEligible(match.started_at);

      // プロフィールステータスを OPEN に戻す（再募集・新規ペア結成可能に）
      await supabase
        .from('mentorship_profiles')
        .update({ status: 'OPEN' })
        .in('id', [match.mentor_profile_id, match.pupil_profile_id]);

      // 卒業ボーナス (+200コイン) を両者に付与
      try {
        const mentorPlayer = await findOrCreatePlayer({ discordId: match.mentor_discord_id });
        const pupilPlayer = await findOrCreatePlayer({ discordId: match.pupil_discord_id });
        if (giveGraduationBonus && mentorPlayer) {
          await updatePlayerCoinsAndInventory({
            player: mentorPlayer,
            newCoins: getPlayerCoins(mentorPlayer) + 200,
            reason: 'mentorship_reward',
            reasonMetadata: { kind: 'mentor', matchId: match?.id },
          });
        }
        if (giveGraduationBonus && pupilPlayer) {
          await updatePlayerCoinsAndInventory({
            player: pupilPlayer,
            newCoins: getPlayerCoins(pupilPlayer) + 200,
            reason: 'mentorship_reward',
            reasonMetadata: { kind: 'pupil', matchId: match?.id },
          });
        }
      } catch (coinErr) {
        console.warn('[mentorship/matches] Complete bonus coin warning:', coinErr);
      }

      // Discordへ卒業祝賀アナウンス送信 (#🤝師弟募集 ＆ 双方の個別案内チャンネル)
      const meta = parseNotesMeta(match.notes);
      sendDiscordGraduationAnnounce(
        match.mentor?.player_name || '先輩',
        match.pupil?.player_name || '後輩',
        meta.durationLabel,
        match.mentor_discord_id,
        match.pupil_discord_id,
        giveGraduationBonus
      ).catch(() => {});

      syncMentorshipDashboard().catch(() => {});

      return NextResponse.json({
        ok: true,
        message: giveGraduationBonus
          ? '🎓 先輩・後輩ペアの目標達成・円満卒業が完了しました！(+200コイン獲得)'
          : '🎓 先輩・後輩ペアの卒業が完了しました！（卒業ボーナスは成立から7日以上経ったペアが対象です）',
      });
    }



    // ==========================================
    // 3. 円満解散・リセット (CANCEL / DISBAND)
    // ==========================================
    if (action === 'CANCEL') {
      if (!matchId) {
        return NextResponse.json({ ok: false, error: '対象のマッチIDが必要です。' }, { status: 400 });
      }

      const { data: match, error: mErr } = await supabase
        .from('mentorship_matches')
        .select('*')
        .eq('id', matchId)
        .single();

      if (mErr || !match) {
        return NextResponse.json({ ok: false, error: 'マッチが見つかりません。' }, { status: 404 });
      }

      const currentMeta = parseNotesMeta(match.notes);
      const newMeta: MatchMeta = {
        ...currentMeta,
        cancelReason: reason,
      };

      await supabase
        .from('mentorship_matches')
        .update({
          status: 'CANCELLED',
          completed_at: new Date().toISOString(),
          notes: JSON.stringify(newMeta),
        })
        .eq('id', matchId)
        .in('status', ['PENDING', 'ACTIVE']);

      // プロフィールステータスを OPEN に戻す（即座に再募集可能）
      await supabase
        .from('mentorship_profiles')
        .update({ status: 'OPEN' })
        .in('id', [match.mentor_profile_id, match.pupil_profile_id]);

      syncMentorshipDashboard().catch(() => {});

      return NextResponse.json({
        ok: true,
        message: '🍃 先輩・後輩ペアを円満解散しました。プロフィールが再公開され、新たな相手を探せます。',
      });
    }

    // ==========================================
    // 4. 申請承諾 (ACCEPT)
    // ==========================================
    if (action === 'ACCEPT') {
      if (!matchId) {
        return NextResponse.json({ ok: false, error: '承諾するマッチIDが必要です。' }, { status: 400 });
      }

      const { data: match, error: mErr } = await supabase
        .from('mentorship_matches')
        .select(`
          *,
          mentor:mentorship_profiles!mentorship_matches_mentor_profile_id_fkey(*),
          pupil:mentorship_profiles!mentorship_matches_pupil_profile_id_fkey(*)
        `)
        .eq('id', matchId)
        .single();

      if (mErr || !match) {
        return NextResponse.json({ ok: false, error: '申請が見つかりません。' }, { status: 404 });
      }

      // 既に成立済みの場合は二重処理（多重通知・多重コイン付与）を完全にスキップ
      if (match.status === 'ACTIVE') {
        return NextResponse.json({ ok: true, message: '既に先輩・後輩ペアが成立しています。' });
      }

      // 申請した本人は承諾できない（相手の同意が要る）。承諾できるのは申請中（PENDING）のものだけ。
      // 以前は卒業・解散・辞退済みのマッチも承諾で成立に戻せ、そのたびに成立ボーナスが出た（2026-10-19）
      const applicantId = parseNotesMeta(match.notes)?.fromDiscordId;
      if (applicantId && applicantId === session.discordId && !session.isAdmin) {
        return NextResponse.json({ ok: false, error: '自分が送った申請は承諾できません。相手の承諾を待ってください。' }, { status: 403 });
      }
      const { data: acceptedRows } = await supabase
        .from('mentorship_matches')
        .update({
          status: 'ACTIVE',
          started_at: new Date().toISOString(),
        })
        .eq('id', matchId)
        .eq('status', 'PENDING')
        .select('id');
      if (!acceptedRows || acceptedRows.length === 0) {
        return NextResponse.json({ ok: false, error: 'この申請は既に処理済みです。' }, { status: 409 });
      }
      // 成立ボーナスは同じ師匠・弟子の組み合わせで1回だけ
      const giveFormationBonus = await isFirstPairing(match.mentor_discord_id, match.pupil_discord_id, matchId);

      // 弟子側は1対1専任のため MATCHED に更新
      await supabase
        .from('mentorship_profiles')
        .update({ status: 'MATCHED' })
        .eq('id', match.pupil_profile_id);

      // 師匠側は受入枠上限（max_pupils）をチェック
      const mentorMaxPupils = match.mentor?.max_pupils !== undefined && match.mentor?.max_pupils !== null
        ? match.mentor.max_pupils
        : 3;

      const { count: activeMentorMatchesCount } = await supabase
        .from('mentorship_matches')
        .select('id', { count: 'exact', head: true })
        .eq('mentor_profile_id', match.mentor_profile_id)
        .eq('status', 'ACTIVE');

      const currentMentorActive = activeMentorMatchesCount || 1;
      const newMentorStatus = currentMentorActive >= mentorMaxPupils ? 'MATCHED' : 'OPEN';

      await supabase
        .from('mentorship_profiles')
        .update({ status: newMentorStatus })
        .eq('id', match.mentor_profile_id);

      // 両者に成立ボーナス (+300コイン) を付与
      try {
        const mentorPlayer = await findOrCreatePlayer({ discordId: match.mentor_discord_id });
        const pupilPlayer = await findOrCreatePlayer({ discordId: match.pupil_discord_id });
        if (giveFormationBonus && mentorPlayer) {
          await updatePlayerCoinsAndInventory({
            player: mentorPlayer,
            newCoins: getPlayerCoins(mentorPlayer) + 300,
            reason: 'mentorship_reward',
            reasonMetadata: { kind: 'mentor', matchId: match?.id },
          });
        }
        if (giveFormationBonus && pupilPlayer) {
          await updatePlayerCoinsAndInventory({
            player: pupilPlayer,
            newCoins: getPlayerCoins(pupilPlayer) + 300,
            reason: 'mentorship_reward',
            reasonMetadata: { kind: 'pupil', matchId: match?.id },
          });
        }
      } catch (coinErr) {
        console.warn('[mentorship/matches] Coin reward warning:', coinErr);
      }

      // 🎓 指定のフォーラムチャンネル (1524740558550073496) に専用指導スレッドを作成
      const meta = parseNotesMeta(match.notes);
      let threadResult: { threadId: string; threadUrl: string } | null = null;
      try {
        threadResult = await createMentorshipForumThread({
          mentorName: match.mentor?.player_name || '先輩',
          pupilName: match.pupil?.player_name || '後輩',
          durationLabel: meta.durationLabel,
          mentorDiscordId: match.mentor_discord_id,
          pupilDiscordId: match.pupil_discord_id,
          mentorLanes: Array.isArray(match.mentor?.lanes) ? match.mentor.lanes : [],
          pupilLanes: Array.isArray(match.pupil?.lanes) ? match.pupil.lanes : [],
          commStyle: meta.commStyle,
        });
      } catch (thErr) {
        console.warn('[mentorship/matches] Failed to create mentorship forum thread:', thErr);
      }

      if (threadResult) {
        meta.threadId = threadResult.threadId;
        meta.threadUrl = threadResult.threadUrl;
        await supabase
          .from('mentorship_matches')
          .update({ notes: JSON.stringify(meta) })
          .eq('id', matchId);
      }

      // Discord通知を非同期送信（師匠・弟子の双方の個別案内チャンネル + 募集チャンネル）
      sendDiscordPairAnnounce(
        match.mentor?.player_name || '先輩',
        match.pupil?.player_name || '後輩',
        meta.durationLabel,
        match.mentor_discord_id,
        match.pupil_discord_id,
        threadResult?.threadUrl
      ).catch(() => {});

      syncMentorshipDashboard().catch(() => {});

      return NextResponse.json({
        ok: true,
        message: giveFormationBonus
          ? '先輩・後輩ペアが正式に成立しました！専用指導チャットを作成しました(+300コイン付与)'
          : '先輩・後輩ペアが正式に成立しました！専用指導チャットを作成しました（成立ボーナスは同じペアで1回までです）',
        threadUrl: threadResult?.threadUrl,
      });
    }

    // ==========================================
    // 4.2 弟子カードからワンポチで師匠引き受け (CLAIM_MENTOR)
    // ==========================================
    if (action === 'CLAIM_MENTOR') {
      const pupilProfileId = targetProfileId || body.pupilProfileId;
      if (!pupilProfileId) {
        return NextResponse.json({ ok: false, error: '後輩プロフィールIDが必要です。' }, { status: 400 });
      }

      // 1. 弟子プロフィールの取得
      const { data: pupilProfile, error: pErr } = await supabase
        .from('mentorship_profiles')
        .select('*')
        .eq('id', pupilProfileId)
        .single();

      if (pErr || !pupilProfile) {
        return NextResponse.json({ ok: false, error: '対象の後輩が見つかりません。' }, { status: 404 });
      }

      if (pupilProfile.discord_id === session.discordId) {
        return NextResponse.json({ ok: false, error: '自分自身の後輩カードを引き受けることはできません。' }, { status: 400 });
      }

      // 2. 師匠プロフィールの自動作成（存在しない場合）
      let { data: mentorProfile } = await supabase
        .from('mentorship_profiles')
        .select('*')
        .eq('discord_id', session.discordId)
        .eq('role_type', 'MENTOR')
        .maybeSingle();

      if (!mentorProfile) {
        const myPlayer = await findOrCreatePlayer({
          discordId: session.discordId,
          name: session.displayName || session.username || 'Mentor',
        });
        const { data: createdMentor } = await supabase
          .from('mentorship_profiles')
          .insert({
            player_id: myPlayer?.id || null,
            discord_id: session.discordId,
            player_name: session.displayName || session.username || myPlayer?.name || 'Mentor',
            role_type: 'MENTOR',
            current_rank: myPlayer?.highest_rank || 'UNRANKED',
            status: 'OPEN',
            max_pupils: 3,
            // ⚠️ 2026-09-29 是正: ここは決め打ちの文言だったため、**弟子カードから立候補した
            // 師匠全員がまったく同じ自己紹介文**になり、弟子側は「どんな人が引き受けてくれたのか」
            // が分からなかった（師弟マッチングで最も見られる情報なのに機能していなかった）。
            // 引き受け時のひとこと(message)を書いてもらえた場合はそれを自己紹介に使う。
            // 空欄のときだけ従来の定型文にフォールバックする。
            bio: (message || '').trim()
              ? `${String(message).trim()}\n\n（後輩カードから直接指導を引き受けました）`
              : '後輩カードから直接指導を引き受けました！楽しく上達していきましょう。',
          })
          .select()
          .single();
        mentorProfile = createdMentor;
      }

      // 3. 既存のアクティブペアチェック
      const { data: existingActive } = await supabase
        .from('mentorship_matches')
        .select('id')
        .eq('mentor_profile_id', mentorProfile.id)
        .eq('pupil_profile_id', pupilProfile.id)
        .eq('status', 'ACTIVE')
        .maybeSingle();

      if (existingActive) {
        return NextResponse.json({ ok: true, message: '既に先輩・後輩ペアが成立しています。' });
      }

      const durObj = MENTORSHIP_DURATIONS[durationKey] || MENTORSHIP_DURATIONS['30_DAYS'];
      const meta: MatchMeta = {
        durationKey: durationKey || '30_DAYS',
        durationLabel: durObj.label,
        durationDays: durObj.days,
        commStyle,
        autoRenew: false,
        message: message.trim() || '指導を引き受けました！よろしくお願いします！',
        fromDiscordId: session.discordId,
        progressNotes: '',
        targetRank: pupilProfile.target_rank || '',
      };

      // 4. マッチの直接作成 (ACTIVE)
      const { data: newMatch, error: createErr } = await supabase
        .from('mentorship_matches')
        .insert({
          mentor_profile_id: mentorProfile.id,
          pupil_profile_id: pupilProfile.id,
          mentor_discord_id: session.discordId,
          pupil_discord_id: pupilProfile.discord_id,
          status: 'ACTIVE',
          started_at: new Date().toISOString(),
          notes: JSON.stringify(meta),
        })
        .select()
        .single();

      if (createErr) throw createErr;

      // 弟子側を MATCHED に更新
      await supabase
        .from('mentorship_profiles')
        .update({ status: 'MATCHED' })
        .eq('id', pupilProfile.id);

      // コイン付与 (+300コイン)。同じ師匠・弟子の組み合わせで1回だけ（引き受け → 解散 → 引き受けで何度も出ないように。2026-10-19）
      const giveClaimBonus = await isFirstPairing(session.discordId, pupilProfile.discord_id, newMatch?.id);
      try {
        const [mentorPlayer, pupilPlayer] = await Promise.all([
          findOrCreatePlayer({ discordId: session.discordId }),
          findOrCreatePlayer({ discordId: pupilProfile.discord_id }),
        ]);
        if (giveClaimBonus && mentorPlayer) {
          await updatePlayerCoinsAndInventory({
            player: mentorPlayer,
            newCoins: getPlayerCoins(mentorPlayer) + 300,
            reason: 'mentorship_reward',
            reasonMetadata: { kind: 'mentor', matchId: newMatch?.id },
          });
        }
        if (giveClaimBonus && pupilPlayer) {
          await updatePlayerCoinsAndInventory({
            player: pupilPlayer,
            newCoins: getPlayerCoins(pupilPlayer) + 300,
            reason: 'mentorship_reward',
            reasonMetadata: { kind: 'pupil', matchId: newMatch?.id },
          });
        }
      } catch (cErr) {
        console.warn('[mentorship/matches] Coin bonus error:', cErr);
      }

      // 専用フォーラムスレッドの作成
      let threadResult: { threadId: string; threadUrl: string } | null = null;
      try {
        threadResult = await createMentorshipForumThread({
          mentorName: mentorProfile.player_name || '先輩',
          pupilName: pupilProfile.player_name || '後輩',
          durationLabel: meta.durationLabel,
          mentorDiscordId: session.discordId,
          pupilDiscordId: pupilProfile.discord_id,
          mentorLanes: Array.isArray(mentorProfile.lanes) ? mentorProfile.lanes : [],
          pupilLanes: Array.isArray(pupilProfile.lanes) ? pupilProfile.lanes : [],
          commStyle: meta.commStyle,
        });
      } catch (thErr) {
        console.warn('[mentorship/matches] Thread create error:', thErr);
      }

      if (threadResult) {
        meta.threadId = threadResult.threadId;
        meta.threadUrl = threadResult.threadUrl;
        await supabase
          .from('mentorship_matches')
          .update({ notes: JSON.stringify(meta) })
          .eq('id', newMatch.id);
      }

      // Discord通知
      sendDiscordPairAnnounce(
        mentorProfile.player_name || '先輩',
        pupilProfile.player_name || '後輩',
        meta.durationLabel,
        session.discordId,
        pupilProfile.discord_id,
        threadResult?.threadUrl
      ).catch(() => {});

      syncMentorshipDashboard().catch(() => {});

      return NextResponse.json({
        ok: true,
        message: `🎉 ${pupilProfile.player_name} さんの相談を引き受けました！専用チャットを作成しました(+300🪙)`,
        threadUrl: threadResult?.threadUrl,
        match: newMatch,
      });
    }

    // ==========================================
    // 4.5 専用Discordスレッド作成 (CREATE_THREAD)
    // ==========================================
    if (action === 'CREATE_THREAD') {
      if (!matchId) {
        return NextResponse.json({ ok: false, error: '対象のマッチIDが必要です。' }, { status: 400 });
      }

      const { data: match, error: mErr } = await supabase
        .from('mentorship_matches')
        .select(`
          *,
          mentor:mentorship_profiles!mentorship_matches_mentor_profile_id_fkey(*),
          pupil:mentorship_profiles!mentorship_matches_pupil_profile_id_fkey(*)
        `)
        .eq('id', matchId)
        .single();

      if (mErr || !match) {
        return NextResponse.json({ ok: false, error: 'マッチが見つかりません。' }, { status: 404 });
      }

      const meta = parseNotesMeta(match.notes);
      const threadResult = await createMentorshipForumThread({
        mentorName: match.mentor?.player_name || '先輩',
        pupilName: match.pupil?.player_name || '後輩',
        durationLabel: meta.durationLabel,
        mentorDiscordId: match.mentor_discord_id,
        pupilDiscordId: match.pupil_discord_id,
        mentorLanes: Array.isArray(match.mentor?.lanes) ? match.mentor.lanes : [],
        pupilLanes: Array.isArray(match.pupil?.lanes) ? match.pupil.lanes : [],
        commStyle: meta.commStyle,
      });

      if (!threadResult) {
        return NextResponse.json({ ok: false, error: 'スレッド作成に失敗しました。' }, { status: 500 });
      }

      meta.threadId = threadResult.threadId;
      meta.threadUrl = threadResult.threadUrl;

      await supabase
        .from('mentorship_matches')
        .update({ notes: JSON.stringify(meta) })
        .eq('id', matchId);

      return NextResponse.json({
        ok: true,
        message: '専用指導スレッドを作成しました！',
        threadUrl: threadResult.threadUrl,
      });
    }

    // ==========================================
    // 5. 指導メモ・進捗更新 (UPDATE_PROGRESS)
    // ==========================================
    if (action === 'UPDATE_PROGRESS') {
      if (!matchId) {
        return NextResponse.json({ ok: false, error: '対象のマッチIDが必要です。' }, { status: 400 });
      }

      const { data: match, error: mErr } = await supabase
        .from('mentorship_matches')
        .select('*')
        .eq('id', matchId)
        .single();

      if (mErr || !match) {
        return NextResponse.json({ ok: false, error: 'マッチが見つかりません。' }, { status: 404 });
      }

      // 本人確認 (mentor または pupil または admin)
      const isParticipant =
        match.mentor_discord_id === session.discordId ||
        match.pupil_discord_id === session.discordId ||
        session.isAdmin;

      if (!isParticipant) {
        return NextResponse.json({ ok: false, error: '参加者のみがメモを更新できます。' }, { status: 403 });
      }

      const currentMeta = parseNotesMeta(match.notes);
      const newMeta: MatchMeta = {
        ...currentMeta,
        progressNotes: body.progressNotes !== undefined ? body.progressNotes : currentMeta.progressNotes,
        targetRank: body.targetRank !== undefined ? body.targetRank : currentMeta.targetRank,
      };

      await supabase
        .from('mentorship_matches')
        .update({
          notes: JSON.stringify(newMeta),
        })
        .eq('id', matchId);

      return NextResponse.json({
        ok: true,
        message: '📝 指導メモ・目標進捗を更新しました！',
        meta: newMeta,
      });
    }

    // ==========================================
    // 6. 申請辞退 (REJECT)
    // ==========================================
    if (action === 'REJECT') {
      if (!matchId) {
        return NextResponse.json({ ok: false, error: '辞退するマッチIDが必要です。' }, { status: 400 });
      }

      await supabase
        .from('mentorship_matches')
        .update({ status: 'REJECTED' })
        .eq('id', matchId)
        .eq('status', 'PENDING');

      return NextResponse.json({ ok: true, message: '申請を見送りました。' });
    }

    // ==========================================
    // 6. 申請送信 (APPLY)
    // ==========================================

    if (!targetProfileId) {
      return NextResponse.json({ ok: false, error: '相手のプロフィールIDが必要です。' }, { status: 400 });
    }

    const { data: targetProfile, error: tErr } = await supabase
      .from('mentorship_profiles')
      .select('*')
      .eq('id', targetProfileId)
      .single();

    if (tErr || !targetProfile) {
      return NextResponse.json({ ok: false, error: '対象のプロフィールが見つかりません。' }, { status: 404 });
    }

    if (targetProfile.discord_id === session.discordId) {
      return NextResponse.json({ ok: false, error: '自分自身のカードには申請できません。' }, { status: 400 });
    }

    const myRoleType = targetProfile.role_type === 'PUPIL' ? 'MENTOR' : 'PUPIL';
    let { data: myProfile } = await supabase
      .from('mentorship_profiles')
      .select('*')
      .eq('discord_id', session.discordId)
      .eq('role_type', myRoleType)
      .maybeSingle();

    if (!myProfile) {
      const myPlayer = await findOrCreatePlayer({
        discordId: session.discordId,
        name: session.displayName || session.username || 'Player',
      });
      const { data: createdProfile } = await supabase
        .from('mentorship_profiles')
        .insert({
          player_id: myPlayer?.id || null,
          discord_id: session.discordId,
          player_name: session.displayName || session.username || myPlayer?.name || 'Player',
          role_type: myRoleType,
          current_rank: myPlayer?.highest_rank || 'UNRANKED',
          status: 'OPEN',
        })
        .select()
        .single();
      myProfile = createdProfile;
    }

    const mentorId = targetProfile.role_type === 'MENTOR' ? targetProfile.id : myProfile.id;
    const pupilId = targetProfile.role_type === 'PUPIL' ? targetProfile.id : myProfile.id;
    const mentorDiscord = targetProfile.role_type === 'MENTOR' ? targetProfile.discord_id : session.discordId;
    const pupilDiscord = targetProfile.role_type === 'PUPIL' ? targetProfile.discord_id : session.discordId;

    // 既に PENDING または ACTIVE な関係があるかチェック
    const { data: existingMatch } = await supabase
      .from('mentorship_matches')
      .select('id')
      .eq('mentor_profile_id', mentorId)
      .eq('pupil_profile_id', pupilId)
      .in('status', ['PENDING', 'ACTIVE'])
      .maybeSingle();

    if (existingMatch) {
      return NextResponse.json(
        { ok: false, error: '既に申請中またはペアが成立しています。' },
        { status: 400 }
      );
    }

    const durObj = MENTORSHIP_DURATIONS[durationKey] || MENTORSHIP_DURATIONS['30_DAYS'];
    const notesJson = encodeNotesMeta({
      durationKey: durationKey || '30_DAYS',
      durationLabel: durObj.label,
      durationDays: durObj.days,
      commStyle,
      autoRenew: !!autoRenew,
      message: message.trim() || 'よろしくお願いします！',
      fromDiscordId: session.discordId,
    });

    const { data: match, error: mErr } = await supabase
      .from('mentorship_matches')
      .insert({
        mentor_profile_id: mentorId,
        pupil_profile_id: pupilId,
        mentor_discord_id: mentorDiscord,
        pupil_discord_id: pupilDiscord,
        status: 'PENDING',
        notes: notesJson,
      })
      .select()
      .single();

    if (mErr) throw mErr;

    // Discordへオファー速報を非同期送信（案3）
    sendDiscordOfferNotification(
      session.displayName || session.username || 'メンバー',
      targetProfile.player_name,
      targetProfile.discord_id,
      durObj.label,
      message.trim() || 'よろしくお願いします！'
    ).catch(() => {});

    return NextResponse.json({
      ok: true,
      message: `${targetProfile.player_name} さんへ「${durObj.label}」の申請を送信しました！相手が承諾すると正式にペア結成となります。`,
      match,
    });

  } catch (err: any) {
    console.error('[mentorship/matches] POST error:', err);
    sendErrorNotification({
      source: 'API',
      path: '/api/mentorship/matches',
      method: 'POST',
      error: err,
      statusCode: 500,
      userId: session?.discordId,
      userName: session?.displayName,
      context: {
        body: body || undefined,
      },
    }).catch(() => {});
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}


