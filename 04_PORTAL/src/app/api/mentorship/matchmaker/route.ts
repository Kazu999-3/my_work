import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import { getAuthSession } from '../../../../lib/authGuard';
import { verifyBotSecret } from '../../../../lib/botAuth';
import { generateSecretMatchmakerPairs, generateSecretMatchmakerBatches, SecretMatchProposal, SecretMatchBatchProposal } from '../../../../lib/mentorshipMatchmaker';
// お見合い便は DM ではなく本人の個別案内チャンネルへ送る（2026-10-20 ユーザー判断）
import { sendToMemberChannel } from '../../../../lib/onboardingChannels';
import { createMentorshipForumThread, syncMentorshipDashboard } from '../../../../lib/discordMentorship';
import { findOrCreatePlayer, getPlayerCoins, updatePlayerCoinsAndInventory } from '../../../../lib/playerCoins';

export const dynamic = 'force-dynamic';

const PORTAL_BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://my-work-8jbd.vercel.app';

// 相性候補リストの閲覧とオファー送信は管理者だけ（2026-10-08: ログインしていれば誰でも
// 候補リストを読めて、Bot経由で任意のメンバーへDMを送れる状態だった）。判定は profiles API と同じ。
function isMatchmakerAdmin(session: { discordId?: string; isAdmin?: boolean } | null): boolean {
  return Boolean(session?.isAdmin || session?.discordId === '697220229964759130');
}

/**
 * お見合いのプロフィールIDを、渡された値が無ければ Discord ID から引き直す。
 * 2026-10-15: 一括送信で画面から届く profileId が空のまま保存され、成立後も埋め直されなかったため、
 * yukizo×けいろんのペアが掲示板に出ず、先輩の弟子数（max_pupils判定）からも漏れていた。
 */
async function resolveProfileId(
  discordId: string | null | undefined,
  roleType: 'MENTOR' | 'PUPIL',
  given?: string | null
): Promise<string | null> {
  if (given) return given;
  if (!discordId) return null;
  const { data } = await supabase
    .from('mentorship_profiles')
    .select('id')
    .eq('discord_id', discordId)
    .eq('role_type', roleType)
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

// 通知の再送制限（BOT_DESIGN.md 決定事項10）
// お見合い便は同一後輩へ48時間以内、未マッチ催促は同一人へ7日以内の再送をサーバー側で止める。
// UI側の48時間警告（SecretMatchmakerModal）だけでは直接APIを叩かれた場合に素通りするため。
const OFFER_RESEND_LIMIT_MS = 48 * 60 * 60 * 1000;
const NUDGE_RESEND_LIMIT_MS = 7 * 24 * 60 * 60 * 1000;

function formatJst(iso: string): string {
  return new Date(iso).toLocaleString('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * 後輩の全マッチ行の notes.proposedAt の最大値（＝その後輩へ最後にお見合い便を送った日時）。
 * 取得に失敗したら例外を投げて送信自体を止める（制限を確認できないまま送らない）。
 */
async function latestProposedAtForPupil(pupilDiscordId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('mentorship_matches')
    .select('notes')
    .eq('pupil_discord_id', pupilDiscordId);
  if (error) throw new Error('再送制限の確認に失敗しました: ' + error.message);

  let latest: string | null = null;
  for (const row of data || []) {
    try {
      const proposedAt = JSON.parse(row.notes || '{}')?.proposedAt;
      if (typeof proposedAt !== 'string') continue;
      const t = new Date(proposedAt).getTime();
      if (isNaN(t)) continue;
      if (!latest || t > new Date(latest).getTime()) latest = proposedAt;
    } catch (_) {}
  }
  return latest;
}

/** 48時間制限に当たる場合は理由文と再送可能日時を、当たらなければ null を返す */
async function offerResendBlock(pupilDiscordId: string, pupilName?: string) {
  const lastOfferedAt = await latestProposedAtForPupil(pupilDiscordId);
  if (!lastOfferedAt) return null;
  const retryAtMs = new Date(lastOfferedAt).getTime() + OFFER_RESEND_LIMIT_MS;
  if (Date.now() >= retryAtMs) return null;
  const retryAt = new Date(retryAtMs).toISOString();
  return {
    lastOfferedAt,
    retryAt,
    reason:
      `${pupilName ? `${pupilName} さんへの` : ''}お見合い便は48時間以内に再送できません` +
      `（前回送信: ${formatJst(lastOfferedAt)}、再送可能: ${formatJst(retryAt)}）`,
  };
}

/**
 * 【後輩ファースト】後輩が「話す」を選んだ際、指名された先輩へリクエストを送信
 */
async function sendMentorRequestDm(params: {
  matchId: string;
  mentorDiscordId: string;
  mentorName: string;
  pupilName: string;
  lane?: string;
  matchScore?: number;
  reasons?: string[];
}) {
  const { matchId, mentorDiscordId, mentorName, pupilName, lane, matchScore, reasons } = params;
  if (!mentorDiscordId) return false;

  const mentorEmbed = {
    title: `🎒 【教えて先輩！】後輩から相談リクエストが届きました！`,
    description:
      `**${mentorName}** さん、いつもありがとうございます！\n` +
      `お見合い便で、後輩の **${pupilName}** さん（${lane || '担当レーン'}）が、\n` +
      `「**${mentorName} 先輩に教えてほしい！**」と相談リクエストを送ってくれました！✨\n\n` +
      (matchScore ? `**🎯 相性スコア**: **${matchScore}%**\n` : '') +
      (reasons && reasons.length > 0 ? `**💡 マッチ理由**:\n${reasons.slice(0, 2).map((r: string) => `・${r}`).join('\n')}\n\n` : '\n') +
      `一度チャットでお話ししてみませんか？\n\n` +
      `🔒 **安心ルール（完全非公開）**:\n` +
      `・**「見送る」を選んでも、相手には一切通知されません。**\n` +
      `・**不要な場合や今回はスキップしたい場合は、遠慮なく下の「🍃 今回は見送る」を押してください！**`,
    color: 0x8b5cf6, // Purple
    footer: {
      text: 'KTM シークレットお見合い便 • 完全ダブルオプトイン・見送り無通知',
    },
  };

  const mentorComponents = [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 1, // Blurple
          label: `🤝 ${pupilName}さんと話す`,
          custom_id: `secret_match_accept:${matchId}`,
        },
        {
          type: 2,
          style: 2, // Grey
          label: '🍃 今回は見送る',
          custom_id: `secret_match_decline:${matchId}`,
        },
      ],
    },
  ];

  try {
    return await sendToMemberChannel(mentorDiscordId, {
      embeds: [mentorEmbed],
      components: mentorComponents,
    });
  } catch (err) {
    console.warn('[sendMentorRequestDm error]:', err);
    return false;
  }
}

/**
 * 共通お見合い回答ハンドラ（Web / Discord Bot 共通）
 * 1. プロフィール更新（弟子: MATCHED / 師匠: 枠数チェック）
 * 2. コイン付与 (+300コイン)
 * 3. 専用スレッド作成 & 双方の個別案内チャンネルへ通知
 * 4. 同一まとめ便の他先輩オファーの自動クリーンアップ
 * 5. 募集ダッシュボード同期
 */
async function executeOfferResponse(params: {
  matchId?: string;
  decision: 'ACCEPT' | 'DECLINE' | 'DECLINE_ALL';
  userDiscordId: string;
}): Promise<{
  ok: boolean;
  status: 'MATCHED' | 'PENDING_PARTNER' | 'DISMISSED' | 'DISMISSED_ALL' | 'ALREADY_ACTIVE';
  isBothAccepted?: boolean;
  threadUrl?: string;
  message?: string;
  error?: string;
  httpStatus?: number;
}> {
  const { matchId, decision, userDiscordId } = params;

  if (!userDiscordId) {
    return { ok: false, error: '認証情報（Discord ID）が見つかりません', httpStatus: 401, status: 'DISMISSED' };
  }

  // 1. 全て見送り (DECLINE_ALL)
  if (decision === 'DECLINE_ALL') {
    const { data: list } = await supabase
      .from('mentorship_matches')
      .select('id, notes, pupil_discord_id')
      .eq('status', 'PENDING')
      .eq('pupil_discord_id', userDiscordId);

    for (const m of list || []) {
      let notes: any = {};
      try { notes = JSON.parse(m.notes || '{}'); } catch (_) {}
      if (!notes.isSecretProposal) continue;
      notes.pupilStatus = 'DECLINED';
      notes.dismissedAt = new Date().toISOString();
      await supabase
        .from('mentorship_matches')
        .update({ status: 'REJECTED', notes: JSON.stringify(notes) })
        .eq('id', m.id);
    }

    return {
      ok: true,
      status: 'DISMISSED_ALL',
      message: 'すべて見送りを記録しました。相手には一切通知されません。',
    };
  }

  // 2. 単一マッチの回答処理
  if (!matchId) {
    return { ok: false, error: 'マッチIDが指定されていません', httpStatus: 400, status: 'DISMISSED' };
  }

  const { data: match, error: mErr } = await supabase
    .from('mentorship_matches')
    .select('*')
    .eq('id', matchId)
    .single();

  if (mErr || !match) {
    return { ok: false, error: '対象のお見合いが見つかりません', httpStatus: 404, status: 'DISMISSED' };
  }

  let notes: any = {};
  try {
    notes = JSON.parse(match.notes || '{}');
  } catch (_) {}

  const isMentor = match.mentor_discord_id === userDiscordId;
  const isPupil = match.pupil_discord_id === userDiscordId;

  if (!isMentor && !isPupil) {
    return { ok: false, error: '回答権限がありません', httpStatus: 403, status: 'DISMISSED' };
  }

  // 既に成立済みの場合のガード
  if (match.status === 'ACTIVE') {
    return {
      ok: true,
      status: 'ALREADY_ACTIVE',
      isBothAccepted: true,
      threadUrl: notes.threadUrl || '',
      message: '既にこの先輩・後輩ペアは成立しています。',
    };
  }

  // 回答できるのはお見合い中（PENDING）のものだけ。以前は卒業・解散・見送り済みのマッチにも「承諾」でき、
  // 成立に戻るたびに成立ボーナス（+300）が出た（2026-10-19）
  if (match.status !== 'PENDING') {
    return { ok: false, error: 'このお見合いは既に終了しています。', httpStatus: 409, status: 'DISMISSED' };
  }

  // 【見送りの場合】
  if (decision === 'DECLINE') {
    if (isMentor) notes.mentorStatus = 'DECLINED';
    if (isPupil) notes.pupilStatus = 'DECLINED';
    notes.dismissedAt = new Date().toISOString();

    await supabase
      .from('mentorship_matches')
      .update({
        status: 'REJECTED',
        notes: JSON.stringify(notes),
      })
      .eq('id', matchId);

    return {
      ok: true,
      status: 'DISMISSED',
      message: '見送りを記録しました。相手には一切通知されません。',
    };
  }

  // 【承諾（話してみたい）の場合】
  if (isMentor) notes.mentorStatus = 'ACCEPTED';
  if (isPupil) notes.pupilStatus = 'ACCEPTED';

  const isBothAccepted = notes.mentorStatus === 'ACCEPTED' && notes.pupilStatus === 'ACCEPTED';

  if (isBothAccepted) {
    // 双方承諾 ➔ マッチング正式成立！
    const updatedNotes = {
      ...notes,
      durationKey: '14_DAYS',
      durationLabel: 'お見合い成立（14日間）',
      commStyle: 'VC_ACTIVE',
      autoRenew: true,
      matchedAt: new Date().toISOString(),
    };

    // 紐づけが抜けていると以降の弟子/師匠ステータス更新が丸ごと飛ぶため、ここで埋め直す
    match.mentor_profile_id = await resolveProfileId(match.mentor_discord_id, 'MENTOR', match.mentor_profile_id);
    match.pupil_profile_id = await resolveProfileId(match.pupil_discord_id, 'PUPIL', match.pupil_profile_id);

    await supabase
      .from('mentorship_matches')
      .update({
        status: 'ACTIVE',
        started_at: new Date().toISOString(),
        notes: JSON.stringify(updatedNotes),
        mentor_profile_id: match.mentor_profile_id,
        pupil_profile_id: match.pupil_profile_id,
      })
      .eq('id', matchId);

    // ①-a 弟子のプロフィールステータスを MATCHED に更新
    if (match.pupil_profile_id) {
      await supabase
        .from('mentorship_profiles')
        .update({ status: 'MATCHED' })
        .eq('id', match.pupil_profile_id);
    }

    // ①-b 師匠の枠数チェックとステータス更新
    if (match.mentor_profile_id) {
      const { data: mentorProf } = await supabase
        .from('mentorship_profiles')
        .select('max_pupils')
        .eq('id', match.mentor_profile_id)
        .single();

      const mentorMaxPupils = mentorProf?.max_pupils ?? 3;
      const { count: activeCount } = await supabase
        .from('mentorship_matches')
        .select('id', { count: 'exact', head: true })
        .eq('mentor_profile_id', match.mentor_profile_id)
        .eq('status', 'ACTIVE');

      const currentActive = activeCount || 1;
      const newMentorStatus = currentActive >= mentorMaxPupils ? 'MATCHED' : 'OPEN';
      await supabase
        .from('mentorship_profiles')
        .update({ status: newMentorStatus })
        .eq('id', match.mentor_profile_id);
    }

    // ①-c 成立ボーナス (+300コイン) を双方に付与（同じ師匠・弟子の組み合わせで1回だけ）
    const { isFirstPairing } = await import('../../../../lib/mentorshipRewards');
    const giveFormationBonus = await isFirstPairing(match.mentor_discord_id, match.pupil_discord_id, matchId);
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
      console.warn('[matchmaker] Bonus coin reward warning:', coinErr);
    }

    // ①-d 専用フォーラムスレッドの作成
    let threadUrl = '';
    try {
      const threadRes = await createMentorshipForumThread({
        mentorName: notes.mentorName || '先輩',
        pupilName: notes.pupilName || '後輩',
        durationLabel: 'お見合い成立（14日間）',
        mentorDiscordId: match.mentor_discord_id,
        pupilDiscordId: match.pupil_discord_id,
        lanes: [notes.lane || 'ALL'],
        commStyle: 'VC_ACTIVE',
      });
      if (threadRes?.threadUrl) {
        threadUrl = threadRes.threadUrl;
        updatedNotes.threadUrl = threadUrl;
        await supabase
          .from('mentorship_matches')
          .update({ notes: JSON.stringify(updatedNotes) })
          .eq('id', matchId);
      }
    } catch (tErr) {
      console.warn('[matchmaker] Failed to create forum thread:', tErr);
    }

    // ①-e 双方の個別案内チャンネルへマッチング成立を通知
    const notifyContent =
      `🎉 **【お見合い成立！】**\n` +
      `双方が「話してみたい」を選択されたため、マッチングが成立しました！✨\n` +
      (threadUrl ? `👉 [専用相談スレッドはこちら](${threadUrl})\n` : '') +
      `お互いに挨拶や質問をしてみてくださいね！\n` +
      `（成立ボーナス **+300コイン** を獲得しました！🪙）`;

    await sendToMemberChannel(match.mentor_discord_id, { content: notifyContent });
    await sendToMemberChannel(match.pupil_discord_id, { content: notifyContent });

    // ①-f 募集ダッシュボード同期
    syncMentorshipDashboard().catch(() => {});

    // ② 同一まとめ便（同一後輩宛て）の他の保留中オファーを自動クリーンアップ
    try {
      const { data: otherOffers } = await supabase
        .from('mentorship_matches')
        .select('id, notes')
        .eq('pupil_discord_id', match.pupil_discord_id)
        .eq('status', 'PENDING')
        .neq('id', matchId);

      for (const other of otherOffers || []) {
        let otherNotes: any = {};
        try { otherNotes = JSON.parse(other.notes || '{}'); } catch (_) {}
        if (!otherNotes.isSecretProposal) continue;

        otherNotes.cancelReason = '同一まとめ便内の他候補とマッチング成立のため終了';
        otherNotes.closedAt = new Date().toISOString();
        await supabase
          .from('mentorship_matches')
          .update({
            status: 'CANCELLED',
            notes: JSON.stringify(otherNotes),
          })
          .eq('id', other.id);
      }
    } catch (cleanupErr) {
      console.warn('[matchmaker] Other offers cleanup warning:', cleanupErr);
    }

    return {
      ok: true,
      status: 'MATCHED',
      isBothAccepted: true,
      threadUrl,
      message: 'お見合いが成立しました！専用スレッドを作成しました。',
    };
  } else {
    // 片方のみ承諾（相手の回答待ち）
    await supabase
      .from('mentorship_matches')
      .update({
        notes: JSON.stringify(notes),
      })
      .eq('id', matchId);

    // 【後輩ファースト】後輩が「話す」を選んだ場合、指名された先輩へリクエストを送信
    if (isPupil && match.mentor_discord_id && notes.mentorStatus !== 'ACCEPTED') {
      await sendMentorRequestDm({
        matchId,
        mentorDiscordId: match.mentor_discord_id,
        mentorName: notes.mentorName || '先輩',
        pupilName: notes.pupilName || '後輩',
        lane: notes.lane,
        matchScore: notes.matchScore,
        reasons: notes.reasons,
      });
    }

    return {
      ok: true,
      status: 'PENDING_PARTNER',
      isBothAccepted: false,
      message: '回答を受け付けました。先輩へ相談リクエストを届けました！',
    };
  }
}

/**
 * GET: お見合い便の候補リストを取得（ペア一覧 ＆ まとめ便バッチ一覧 ＆ ログインユーザー宛てオファー）
 */
export async function GET(req: Request) {
  try {
    const session = await getAuthSession();
    if (!session?.discordId) {
      return NextResponse.json({ error: '認証が必要です' }, { status: 401 });
    }

    const discordId = session.discordId;

    // 1. 自分宛てのアクティブなお見合いオファー（未回答）を全件取得
    const myProposals: any[] = [];
    if (discordId) {
      const { data: incomingList } = await supabase
        .from('mentorship_matches')
        .select('*')
        .eq('status', 'PENDING')
        .or(`mentor_discord_id.eq.${discordId},pupil_discord_id.eq.${discordId}`)
        .order('started_at', { ascending: false });

      if (incomingList && incomingList.length > 0) {
        for (const m of incomingList) {
          try {
            const notes = JSON.parse(m.notes || '{}');
            if (!notes.isSecretProposal) continue;
            const isMentor = m.mentor_discord_id === discordId;
            const myStatus = isMentor ? notes.mentorStatus : notes.pupilStatus;

            // 【後輩ファースト設計】先輩側には、後輩が「話してみたい」を押して指名・承諾（ACCEPTED）した時のみ表示する
            if (isMentor && notes.pupilStatus !== 'ACCEPTED') {
              continue;
            }

            if (myStatus === 'PENDING') {
              myProposals.push({
                matchId: m.id,
                isMentor,
                partnerName: isMentor ? notes.pupilName : notes.mentorName,
                partnerDiscordId: isMentor ? m.pupil_discord_id : m.mentor_discord_id,
                lane: notes.lane,
                matchScore: notes.matchScore,
                reasons: notes.reasons || [],
                proposedAt: notes.proposedAt || m.started_at || null,
              });
            }
          } catch (_) {}
        }
      }
    }

    const myProposal = myProposals.length > 0 ? myProposals[0] : null;

    // 2. 管理者向け相性推薦候補リスト（ペア一覧 ＆ まとめ便バッチ一覧）
    // 管理者以外には自分宛てのオファーだけ返す
    if (!isMatchmakerAdmin(session)) {
      return NextResponse.json({ ok: true, proposals: [], batches: [], myProposal, myProposals });
    }
    const proposals = await generateSecretMatchmakerPairs();
    const batches = await generateSecretMatchmakerBatches();

    // 未マッチ希望者（OPENかつACTIVEなマッチが存在しないメンバー）を抽出
    // last_unmatched_nudge_at は migration 152 で追加。未適用のDBでも一覧自体は出せるよう、
    // 列が無ければその列なしで取り直す（催促済み表示だけ欠ける）。
    const openProfilesQuery = (columns: string) =>
      supabase.from('mentorship_profiles').select(columns).eq('status', 'OPEN');
    const [{ data: openProfilesWithNudge, error: openProfilesError }, { data: activeMatches }] = await Promise.all([
      openProfilesQuery('id, discord_id, role_type, lanes, current_rank, updated_at, created_at, last_unmatched_nudge_at'),
      supabase
        .from('mentorship_matches')
        .select('mentor_discord_id, pupil_discord_id')
        .eq('status', 'ACTIVE'),
    ]);
    let openProfiles: any[] | null = openProfilesWithNudge as any[] | null;
    if (openProfilesError) {
      console.warn('[matchmaker GET] last_unmatched_nudge_at 取得失敗（migration 152 未適用?）:', openProfilesError.message);
      const { data: fallback } = await openProfilesQuery(
        'id, discord_id, role_type, lanes, current_rank, updated_at, created_at'
      );
      openProfiles = fallback as any[] | null;
    }

    const activeMentorIds = new Set((activeMatches || []).map((m: any) => m.mentor_discord_id).filter(Boolean));
    const activePupilIds = new Set((activeMatches || []).map((m: any) => m.pupil_discord_id).filter(Boolean));

    const openDiscordIds = Array.from(
      new Set((openProfiles || []).map((p: any) => p.discord_id).filter(Boolean))
    );
    let nameByDiscordId = new Map<string, string>();
    if (openDiscordIds.length > 0) {
      const { data: players } = await supabase
        .from('ktm_players')
        .select('discord_id, name')
        .in('discord_id', openDiscordIds);
      nameByDiscordId = new Map((players || []).map((pl: any) => [pl.discord_id, pl.name]));
    }

    const unmatchedProfiles = (openProfiles || [])
      .filter((p: any) => {
        if (!p.discord_id) return false;
        return p.role_type === 'MENTOR' ? !activeMentorIds.has(p.discord_id) : !activePupilIds.has(p.discord_id);
      })
      .map((p: any) => ({
        profileId: p.id,
        discordId: p.discord_id,
        name: nameByDiscordId.get(p.discord_id) || p.discord_id,
        roleType: p.role_type as 'MENTOR' | 'PUPIL',
        lanes: Array.isArray(p.lanes) ? p.lanes : [],
        rank: p.current_rank || 'UNRANKED',
        updatedAt: p.updated_at || p.created_at || null,
        lastUnmatchedNudgeAt: p.last_unmatched_nudge_at || null,
      }));

    return NextResponse.json({ ok: true, proposals, batches, unmatchedProfiles, myProposal, myProposals });
  } catch (err: any) {
    console.error('[matchmaker GET] error:', err);
    return NextResponse.json({ error: err.message || '内部エラー' }, { status: 500 });
  }
}

/**
 * POST: お見合いオファーの送信・回答処理
 */
export async function POST(req: Request) {
  try {
    const isBotAuth = verifyBotSecret(req).ok;
    const session = isBotAuth ? null : await getAuthSession();
    if (!isBotAuth && !session?.discordId) {
      return NextResponse.json({ error: '認証が必要です' }, { status: 401 });
    }

    const body = await req.json();
    const { action } = body;

    if ((action === 'SEND_OFFER' || action === 'SEND_BATCH_OFFER' || action === 'NUDGE_UNMATCHED') && !isMatchmakerAdmin(session)) {
      return NextResponse.json({ error: 'この操作は管理者のみ実行できます。' }, { status: 403 });
    }

    // 0. Botからの回答処理（Discordボタン押下時）
    if (action === 'RESPOND_OFFER_BOT') {
      if (!isBotAuth) {
        return NextResponse.json({ error: 'Bot認証が必要です' }, { status: 401 });
      }

      const { matchId, decision, userDiscordId } = body;
      const result = await executeOfferResponse({
        matchId,
        decision,
        userDiscordId,
      });

      if (!result.ok) {
        return NextResponse.json({ error: result.error || '処理に失敗しました' }, { status: result.httpStatus || 400 });
      }

      return NextResponse.json(result);
    }

    // 1. オファー送信 (管理者操作またはテスト送信)
    if (action === 'SEND_OFFER') {
      const { proposal, sendToPupil = true, sendToMentor = true } = body;
      if (!proposal || !proposal.mentor || !proposal.pupil) {
        return NextResponse.json({ error: '無効なペアデータです' }, { status: 400 });
      }

      const mentorDiscordId = proposal.mentor.discordId;
      const pupilDiscordId = proposal.pupil.discordId;

      // 同一後輩への48時間以内の再送はサーバー側で拒否（決定事項10）
      const resendBlock = pupilDiscordId
        ? await offerResendBlock(pupilDiscordId, proposal.pupil.name)
        : null;
      if (resendBlock) {
        return NextResponse.json(
          {
            ok: false,
            error: resendBlock.reason,
            code: 'OFFER_RESEND_LIMIT',
            pupilName: proposal.pupil.name,
            lastOfferedAt: resendBlock.lastOfferedAt,
            retryAt: resendBlock.retryAt,
          },
          { status: 409 }
        );
      }

      // 既存のオファーをチェック
      const { data: existing } = await supabase
        .from('mentorship_matches')
        .select('*')
        .eq('mentor_discord_id', mentorDiscordId)
        .eq('pupil_discord_id', pupilDiscordId)
        .maybeSingle();

      const initialNotes = {
        isSecretProposal: true,
        mentorStatus: 'PENDING',
        pupilStatus: 'PENDING',
        proposedAt: new Date().toISOString(),
        matchScore: proposal.matchScore,
        reasons: proposal.reasons,
        mentorName: proposal.mentor.name,
        pupilName: proposal.pupil.name,
        lane: proposal.mentor.lanes?.[0] || proposal.pupil.primaryLane,
      };

      let matchId = existing?.id;
      const mentorProfileId = await resolveProfileId(mentorDiscordId, 'MENTOR', existing?.mentor_profile_id || proposal.mentor.profileId);
      const pupilProfileId = await resolveProfileId(pupilDiscordId, 'PUPIL', existing?.pupil_profile_id || proposal.pupil.profileId);

      if (existing) {
        // 既存更新
        const { error: updErr } = await supabase
          .from('mentorship_matches')
          .update({
            status: 'PENDING',
            notes: JSON.stringify(initialNotes),
            mentor_profile_id: mentorProfileId,
            pupil_profile_id: pupilProfileId,
          })
          .eq('id', existing.id);

        if (updErr) {
          console.error('[SEND_OFFER update error]:', updErr);
          return NextResponse.json({ error: 'DB更新に失敗しました: ' + updErr.message }, { status: 500 });
        }
      } else {
        // 新規作成
        const { data: inserted, error: insErr } = await supabase
          .from('mentorship_matches')
          .insert({
            mentor_profile_id: mentorProfileId,
            pupil_profile_id: pupilProfileId,
            mentor_discord_id: mentorDiscordId,
            pupil_discord_id: pupilDiscordId,
            status: 'PENDING',
            notes: JSON.stringify(initialNotes),
            started_at: new Date().toISOString(),
          })
          .select('id')
          .single();

        if (insErr) {
          console.error('[SEND_OFFER insert error]:', insErr);
          return NextResponse.json({ error: 'DB保存に失敗しました: ' + insErr.message }, { status: 500 });
        }
        matchId = inserted.id;
      }

      // 後輩の個別案内チャンネルへ送信
      let pupilDmSent = false;
      if (sendToPupil && pupilDiscordId) {
        const pupilEmbed = {
          title: `🎒 【教えて先輩！】あなたへのお見合い便が届きました`,
          description:
            `こんにちは、**${proposal.pupil.name}** さん！\n` +
            `ポータル名簿のレーン情報をもとに、ぴったりの先輩をご紹介します！✨\n\n` +
            `**👤 おすすめの先輩**: **${proposal.mentor.name}** さん (${proposal.mentor.rank}${proposal.mentor.tierLabel ? ` / ${proposal.mentor.tierLabel}` : ''})\n` +
            `**🛡️ レーン**: \`${proposal.mentor.lanes.join('/')}\`\n` +
            `**🎯 相性スコア**: **${proposal.matchScore}%**\n` +
            `**💡 おすすめ理由**:\n` +
            proposal.reasons.map((r: string) => `・${r}`).join('\n') +
            `\n\n---\n` +
            `少しコツを聞いてみたり、質問してみたいですか？\n` +
            `👉 **[Webポータルでお見合いに回答する](${PORTAL_BASE_URL}/mentorship)**\n\n` +
            `🔒 **安心ルール（完全非公開）**:\n` +
            `・**「見送る」を選んでも、相手には一切通知されません。**\n` +
            `・**不要な場合や今回はスキップしたい場合は、遠慮なく下の「🍃 今回は見送る」を押してください！**\n` +
            `双方が「話してみたい」を選んだ時だけ、静かに専用チャットが作成されます。`,
          color: 0x10b981, // Emerald
          footer: {
            text: 'KTM シークレットお見合い便 • 完全ダブルオプトイン・見送り無通知',
          },
        };

        const pupilComponents = [
          {
            type: 1,
            components: [
              {
                type: 2,
                style: 3, // Green
                label: `🤝 ${proposal.mentor.name}先輩と話す`,
                custom_id: `secret_match_accept:${matchId}`,
              },
              {
                type: 2,
                style: 2, // Grey
                label: '🍃 今回は見送る',
                custom_id: `secret_match_decline:${matchId}`,
              },
              {
                type: 2,
                style: 5, // Link
                label: '🌐 ポータルで見る',
                url: `${PORTAL_BASE_URL}/mentorship`,
              },
            ],
          },
        ];

        pupilDmSent = await sendToMemberChannel(pupilDiscordId, {
          embeds: [pupilEmbed],
          components: pupilComponents,
        });
      }

      // 【後輩ファースト】先輩へは後輩が「話す」を選択した時点でリクエストを送信するため、初期送信は行わない
      const mentorDmSent = false;

      return NextResponse.json({
        ok: true,
        matchId,
        pupilDmSent,
        mentorDmSent,
      });
    }

    // 1-b. 複数候補まとめ便の送信 (パターンA: 後輩宛てに上位2〜3名の先輩を並列提示)
    if (action === 'SEND_BATCH_OFFER') {
      const { batch } = body;
      if (!batch || !batch.pupil || !batch.mentors || batch.mentors.length === 0) {
        return NextResponse.json({ error: '無効なバッチデータです' }, { status: 400 });
      }

      const pupil = batch.pupil;
      const mentors = batch.mentors;
      const createdMatches: Array<{ matchId: string; mentor: any }> = [];

      // 同一後輩への48時間以内の再送はスキップし、スキップ者と理由をレスポンスに含める（決定事項10）
      const skipped: Array<{
        discordId: string;
        name: string;
        reason: string;
        lastOfferedAt: string;
        retryAt: string;
      }> = [];
      const batchResendBlock = pupil.discordId
        ? await offerResendBlock(pupil.discordId, pupil.name)
        : null;
      if (batchResendBlock) {
        skipped.push({
          discordId: pupil.discordId,
          name: pupil.name,
          reason: batchResendBlock.reason,
          lastOfferedAt: batchResendBlock.lastOfferedAt,
          retryAt: batchResendBlock.retryAt,
        });
        return NextResponse.json({
          ok: true,
          pupilDmSent: false,
          matchCount: 0,
          skipped,
        });
      }

      for (const mentor of mentors) {
        const mentorDiscordId = mentor.discordId;
        const pupilDiscordId = pupil.discordId;

        const { data: existing } = await supabase
          .from('mentorship_matches')
          .select('*')
          .eq('mentor_discord_id', mentorDiscordId)
          .eq('pupil_discord_id', pupilDiscordId)
          .maybeSingle();

        const initialNotes = {
          isSecretProposal: true,
          mentorStatus: 'PENDING',
          pupilStatus: 'PENDING',
          proposedAt: new Date().toISOString(),
          matchScore: mentor.matchScore,
          reasons: mentor.reasons,
          mentorName: mentor.name,
          pupilName: pupil.name,
          lane: mentor.lanes?.[0] || pupil.primaryLane,
        };

        let matchId = existing?.id;
        const mentorProfileId = await resolveProfileId(mentorDiscordId, 'MENTOR', existing?.mentor_profile_id || mentor.profileId);
        const pupilProfileId = await resolveProfileId(pupilDiscordId, 'PUPIL', existing?.pupil_profile_id || pupil.profileId);
        if (existing) {
          const { error: updErr } = await supabase
            .from('mentorship_matches')
            .update({
              status: 'PENDING',
              notes: JSON.stringify(initialNotes),
              mentor_profile_id: mentorProfileId,
              pupil_profile_id: pupilProfileId,
            })
            .eq('id', existing.id);
          if (updErr) {
            console.error('[SEND_BATCH_OFFER update error]:', updErr);
          }
        } else {
          const { data: inserted, error: insErr } = await supabase
            .from('mentorship_matches')
            .insert({
              mentor_profile_id: mentorProfileId,
              pupil_profile_id: pupilProfileId,
              mentor_discord_id: mentorDiscordId,
              pupil_discord_id: pupilDiscordId,
              status: 'PENDING',
              notes: JSON.stringify(initialNotes),
              started_at: new Date().toISOString(),
            })
            .select('id')
            .single();

          if (insErr) {
            console.error('[SEND_BATCH_OFFER insert error]:', insErr);
          } else if (inserted) {
            matchId = inserted.id;
          }
        }

        if (matchId) {
          createdMatches.push({ matchId, mentor });
        }
      }

      if (createdMatches.length === 0) {
        return NextResponse.json({ error: 'マッチング情報の保存に失敗しました' }, { status: 500 });
      }

      // 後輩宛ての案内の作成（パターンA: 2〜3名並列Embed）
      let pupilDmSent = false;
      if (pupil.discordId && createdMatches.length > 0) {
        const mentorBlocks = createdMatches.map((cm, idx) => {
          const numIcons = ['①', '②', '③'];
          const num = numIcons[idx] || `${idx + 1}.`;
          const m = cm.mentor;
          const champs = m.champions?.length > 0 ? `🛡️ **得意**: ${m.champions.slice(0, 4).join(', ')}\n` : '';
          const reasons = m.reasons?.map((r: string) => `・${r}`).join('\n');
          return (
            `━━━━━━━━━━━━━━━━━━━━\n` +
            `**${num} ${m.name} 先輩** (${m.lanes.join('/')} / ${m.rank}${m.tierLabel ? ` / ${m.tierLabel}` : ''}) ★相性 **${m.matchScore}%**\n` +
            champs +
            `💡 **相性理由**:\n${reasons}`
          );
        }).join('\n\n');

        const pupilEmbed = {
          title: `🎒 【教えて先輩！】あなたへのお見合い便が届きました`,
          description:
            `こんにちは、**${pupil.name}** さん！\n` +
            `ポータルの名簿データに合わせて、今週相談に乗ってくれる先輩を**${createdMatches.length}名**ご紹介します！✨\n\n` +
            mentorBlocks +
            `\n\n━━━━━━━━━━━━━━━━━━━━\n` +
            `🔒 **安心ルール（完全非公開）**:\n` +
            `・**「見送る」を押しても、相手には一切通知されません。**\n` +
            `・**不要な場合や今回はスキップしたい場合は、遠慮なく下の「🍃 今回はすべて見送る」を押してください！**\n` +
            `・気になる先輩がいたら、下のボタンからワンタップで繋がれます！`,
          color: 0x10b981, // Emerald
          footer: {
            text: 'KTM シークレットお見合い便 • 完全ダブルオプトイン・見送り無通知',
          },
        };

        // ボタンの生成
        const mentorButtons = createdMatches.map((cm, idx) => {
          const numIcons = ['①', '②', '③'];
          const num = numIcons[idx] || `${idx + 1}`;
          return {
            type: 2, // Button
            style: 3, // Green (Success)
            label: `🤝 ${num} ${cm.mentor.name}先輩と話す`,
            custom_id: `secret_match_accept:${cm.matchId}`,
          };
        });

        const actionRow2 = {
          type: 1,
          components: [
            {
              type: 2,
              style: 2, // Grey
              label: '🍃 今回はすべて見送る',
              custom_id: `secret_match_decline_all:${pupil.discordId}`,
            },
            {
              type: 2,
              style: 5, // Link
              label: '🌐 ポータルで見る',
              url: `${PORTAL_BASE_URL}/mentorship`,
            },
          ],
        };

        pupilDmSent = await sendToMemberChannel(pupil.discordId, {
          embeds: [pupilEmbed],
          components: [
            { type: 1, components: mentorButtons },
            actionRow2,
          ],
        });
      }

      // 【後輩ファースト】先輩へは後輩が「話す」を選択した時点でリクエストを送信するため、初期一斉送信は行わない

      return NextResponse.json({
        ok: true,
        pupilDmSent,
        matchCount: createdMatches.length,
        skipped,
      });
    }

    // 1-c. 未マッチ希望者への声かけ送信（個別案内チャンネルへ通知）
    if (action === 'NUDGE_UNMATCHED') {
      const { targets } = body as {
        targets?: Array<{ discordId: string; name: string; roleType: 'MENTOR' | 'PUPIL' }>;
      };
      if (!Array.isArray(targets) || targets.length === 0) {
        return NextResponse.json({ error: '声かけ対象が指定されていません' }, { status: 400 });
      }

      // 同一人（プロフィール）への7日以内の催促はスキップ（決定事項10）。
      // 判定・記録は mentorship_profiles.last_unmatched_nudge_at（migration 152）。
      // 列が無いDB（未適用）では制限なしで送る従来動作に落とし、送信自体は止めない。
      const profileByKey = new Map<string, { id: string; lastNudgedAt: string | null }>();
      const targetDiscordIds = Array.from(new Set(targets.map((t) => t?.discordId).filter(Boolean)));
      if (targetDiscordIds.length > 0) {
        const { data: profiles, error: profilesError } = await supabase
          .from('mentorship_profiles')
          .select('id, discord_id, role_type, last_unmatched_nudge_at')
          .in('discord_id', targetDiscordIds);
        if (profilesError) {
          console.warn('[NUDGE_UNMATCHED] last_unmatched_nudge_at 取得失敗（migration 152 未適用?）:', profilesError.message);
        } else {
          for (const p of profiles || []) {
            profileByKey.set(`${p.discord_id}:${p.role_type}`, {
              id: p.id,
              lastNudgedAt: p.last_unmatched_nudge_at || null,
            });
          }
        }
      }

      let sentCount = 0;
      const failedNames: string[] = [];
      const skipped: Array<{
        discordId: string;
        name: string;
        reason: string;
        lastNudgedAt: string;
        retryAt: string;
      }> = [];

      for (const target of targets) {
        if (!target?.discordId) continue;

        const profile = profileByKey.get(`${target.discordId}:${target.roleType}`);
        if (profile?.lastNudgedAt) {
          const retryAtMs = new Date(profile.lastNudgedAt).getTime() + NUDGE_RESEND_LIMIT_MS;
          if (!isNaN(retryAtMs) && Date.now() < retryAtMs) {
            const retryAt = new Date(retryAtMs).toISOString();
            skipped.push({
              discordId: target.discordId,
              name: target.name || target.discordId,
              reason:
                `${target.name || target.discordId} さんへの催促は7日以内に再送できません` +
                `（前回催促: ${formatJst(profile.lastNudgedAt)}、再送可能: ${formatJst(retryAt)}）`,
              lastNudgedAt: profile.lastNudgedAt,
              retryAt,
            });
            continue;
          }
        }
        const isMentor = target.roleType === 'MENTOR';
        const embed = {
          title: isMentor
            ? '🎓 【教えて先輩！】後輩が先輩のサポートを待っています！'
            : '🎒 【教えて先輩！】マッチングのご案内',
          description: isMentor
            ? `いつもありがとうございます、**${target.name}** さん！\n` +
              `現在、指導を受けたい後輩がマッチングを待っています。\n` +
              `お時間のある時にポータルで後輩一覧を覗いてみてください！✨`
            : `こんにちは、**${target.name}** さん！\n` +
              `現在、教えて先輩！で先輩とのマッチングをお待ちいただいています。\n` +
              `希望レーンや自己紹介を更新すると、より相性の良い先輩と出会いやすくなります！✨`,
          color: isMentor ? 0x6366f1 : 0x10b981,
          footer: {
            text: 'KTM 教えて先輩！ • 未マッチ希望者への定期ご案内',
          },
        };

        const components = [
          {
            type: 1,
            components: [
              {
                type: 2,
                style: 5,
                label: '🌐 教えて先輩掲示板を開く',
                url: `${PORTAL_BASE_URL}/mentorship`,
              },
            ],
          },
        ];

        const ok = await sendToMemberChannel(target.discordId, {
          embeds: [embed],
          components,
        });
        if (ok) {
          sentCount += 1;
          // 送信成功後に最終催促日時を更新（同一リクエスト内の重複対象もこれで弾く）
          const sentAt = new Date().toISOString();
          if (profile) {
            profile.lastNudgedAt = sentAt;
            const { error: updErr } = await supabase
              .from('mentorship_profiles')
              .update({ last_unmatched_nudge_at: sentAt })
              .eq('id', profile.id);
            if (updErr) {
              console.warn('[NUDGE_UNMATCHED] last_unmatched_nudge_at 更新失敗:', updErr.message);
            }
          }
        } else {
          failedNames.push(target.name || target.discordId);
        }
      }

      return NextResponse.json({
        ok: true,
        sentCount,
        totalCount: targets.length,
        failedNames,
        skippedNames: skipped.map((s) => s.name),
        skipped,
      });
    }

    // 2. オファーへの回答（承諾 / 見送り / 全て見送り）
    if (action === 'RESPOND_OFFER') {
      const { matchId, decision } = body; // decision: 'ACCEPT' | 'DECLINE' | 'DECLINE_ALL'
      const userDiscordId = session?.discordId;
      if (!userDiscordId) {
        return NextResponse.json({ error: '認証が必要です' }, { status: 401 });
      }

      const result = await executeOfferResponse({
        matchId,
        decision,
        userDiscordId,
      });

      if (!result.ok) {
        return NextResponse.json({ error: result.error || '処理に失敗しました' }, { status: result.httpStatus || 400 });
      }

      return NextResponse.json(result);
    }

    return NextResponse.json({ error: '不明なアクションです' }, { status: 400 });
  } catch (err: any) {
    console.error('[matchmaker POST] error:', err);
    return NextResponse.json({ error: err.message || '内部エラー' }, { status: 500 });
  }
}
