import { NextResponse } from 'next/server';
import { verifyAdminSession } from '../../../../lib/adminAuth';
import { supabaseAdmin as supabase } from '../../../../lib/supabaseAdmin';
import { fetchAllRows } from '../../../../lib/fetchAll';
import { summarizeCombinedPromotions, extractOneTimeFollowups } from '../../../../lib/opsCombinedRetention';
import { extractCurrentSatParticipantIds, computeLowerBaseCandidates } from '../../../../lib/opsCombinedCandidates';
import { discordFetch } from '../../../../lib/discordFetch';
import { getLaneFromDiscordRoles } from '../../../../lib/discordRoleSync';

// 管理画面「運営の状況」タブ（2026-10-20）。
// - Bot の定期実行の記録（bot_cron_runs、migration 115/116）
// - 週ごとの数字（試合数・参加人数・初参加・2回目・名簿に入った人）と、来なくなった常連の数
// - 最高ランクとメインレーンの分布（名簿全員 / 直近60日に出場した人）
// 9月以降、初参加した人が2回目に来ていない（9月 5人中0人）ことが分かったため、運営の数字をスマホから見られるようにした。
export const dynamic = 'force-dynamic';

const DAY = 24 * 60 * 60 * 1000;
const JST = 9 * 60 * 60 * 1000;
const WEEKS = 8;
const NIGHT_SHIFT = 6 * 60 * 60 * 1000;

/** JST の月曜 0:00 を週の始まりとして、その週の開始時刻（UTC ミリ秒）を返す */
function weekStartOf(ms: number): number {
  const jst = new Date(ms + JST);
  const dow = (jst.getUTCDay() + 6) % 7; // 月=0 … 日=6
  return Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate() - dow) - JST;
}

function jstDay(ms: number): string {
  return new Date(ms + JST).toISOString().slice(0, 10);
}

const RANK_ORDER = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER', 'UNRANKED'];
const LANE_ORDER = ['TOP', 'JG', 'MID', 'ADC', 'SUP', 'ALL'];

function tierOf(rank: string | null | undefined): string {
  const t = (rank || '').trim().toUpperCase().split(/\s+/)[0];
  return RANK_ORDER.includes(t) ? t : 'UNRANKED';
}

function laneOf(prefs: any): string {
  const l = String(prefs?.primary || '').trim().toUpperCase();
  if (l === 'JUNGLE') return 'JG';
  if (l === 'BOT' || l === 'BOTTOM') return 'ADC';
  if (l === 'SUPPORT') return 'SUP';
  return LANE_ORDER.includes(l) ? l : '未設定';
}

/**
 * Discord のギルドメンバー一覧から discord_id → メインレーン（レーンロール）の対応表を作る（2026-12-27）。
 * DBにロール所持のコピーは無いため、その場で1回引く。取得できない場合は null を返し、
 * 呼び出し側が希望設定の第1希望で代用する。
 */
async function fetchDiscordLaneMap(): Promise<Map<string, string> | null> {
  const token = process.env.DISCORD_BOT_TOKEN;
  const guildId = process.env.DISCORD_GUILD_ID || '1485636149379858567';
  if (!token) return null;
  try {
    const res = await discordFetch(`https://discord.com/api/v10/guilds/${guildId}/members?limit=1000`, {
      headers: { Authorization: `Bot ${token}` },
    });
    if (!res.ok) {
      console.warn(`[ops-summary] Discordメンバー一覧の取得に失敗 (${res.status})。メインレーンは希望設定で代用します`);
      return null;
    }
    const members: Array<{ user?: { id?: string }; roles?: string[] }> = await res.json();
    const map = new Map<string, string>();
    for (const m of members) {
      const id = m.user?.id;
      if (!id) continue;
      const lane = getLaneFromDiscordRoles(m.roles || []);
      if (lane) map.set(id, lane);
    }
    return map;
  } catch (err: any) {
    console.warn('[ops-summary] Discordメンバー一覧の取得で例外。メインレーンは希望設定で代用します:', err?.message);
    return null;
  }
}

function countBy(values: string[], order: string[]) {
  const map = new Map<string, number>();
  for (const v of values) map.set(v, (map.get(v) || 0) + 1);
  const keys = [...order.filter((k) => map.has(k)), ...[...map.keys()].filter((k) => !order.includes(k))];
  return keys.map((key) => ({ key, count: map.get(key) || 0 }));
}

export async function GET(req: Request) {
  const auth = await verifyAdminSession(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error || 'Unauthorized' }, { status: 401 });

  try {
    const now = Date.now();
    const sevenDaysAgoIso = new Date(now - 7 * DAY).toISOString();
    const [runsRes, playersRes, partsRes, matchesRes, recruitRes, satLogsRes, combinedLogsRes, discordLaneMap] = await Promise.all([
      supabase
        .from('bot_cron_runs')
        .select('id, job, source, status, detail, started_at, finished_at')
        .not('job', 'like', 'noop%')
        .order('started_at', { ascending: false })
        .limit(30),
      supabase.from('ktm_players').select('discord_id, name, mmr, mmr_top, mmr_jg, mmr_mid, mmr_adc, mmr_sup, allow_lower_support, highest_rank, role_preferences, created_at, metadata, is_active'),
      // 出場記録は1,000件を超えているため分けて読む。出場記録の created_at は記録を作り直すと変わるため、日付は試合側を使う
      fetchAllRows((from, to) =>
        supabase.from('ktm_match_participants').select('player_name, match_id').order('id').range(from, to)
      ),
      fetchAllRows((from, to) => supabase.from('ktm_matches').select('id, created_at').order('id').range(from, to)),
      // カスタム募集の参加・辞退の記録（Bot が書く。以前は 05 の管理画面でしか見られなかった）
      supabase
        .from('recruitment_activity_logs')
        .select('id, recruitment_type, user_id, user_name, action, style, created_at')
        .order('created_at', { ascending: false })
        .limit(40),
      // 直近7日間の土曜募集ログ（40件上限による取りこぼしを防ぐため別クエリで期間指定取得）
      supabase
        .from('recruitment_activity_logs')
        .select('recruitment_type, user_id, action, created_at')
        .in('recruitment_type', ['sat', 'periodic_sat'])
        .gte('created_at', sevenDaysAgoIso)
        .order('created_at', { ascending: true }),
      // 合同卓繰り上げ参加者とその後4週間以内の再参加表明を追跡するため、COMBINED_PROMOTE と JOIN を取得
      supabase
        .from('recruitment_activity_logs')
        .select('id, user_id, user_name, action, message_id, created_at')
        .in('action', ['COMBINED_PROMOTE', 'JOIN'])
        .order('created_at', { ascending: false })
        .limit(1000),
      // メインレーンは Discord のレーンロールから取得（2026-12-27）。失敗時は null で希望設定に代用
      fetchDiscordLaneMap(),
    ]);
    if (playersRes.error) throw playersRes.error;
    if (partsRes.error) throw partsRes.error;
    if (matchesRes.error) throw matchesRes.error;

    const players = playersRes.data || [];
    const matchAt = new Map((matchesRes.data || []).map((m: any) => [m.id, new Date(m.created_at).getTime()]));
    // 試合の日時が分かる出場記録だけを、試合の古い順に並べる
    const parts = ((partsRes.data || []) as any[])
      .filter((p) => matchAt.has(p.match_id))
      // カスタムは21時に始まり0時をまたぐため、朝6時までの試合は前日の夜として数える（同じ夜が2日に数えられないように）
      .map((p) => ({ ...p, at: (matchAt.get(p.match_id) as number) - NIGHT_SHIFT }))
      .sort((a, b) => a.at - b.at);

    // 人ごとの出場日（JST の日付）。同じ日の複数試合は1日として数える
    const daysOf = new Map<string, string[]>();
    for (const p of parts) {
      if (!p.player_name) continue;
      const d = jstDay(p.at);
      const list = daysOf.get(p.player_name) || [];
      if (list[list.length - 1] !== d) list.push(d);
      daysOf.set(p.player_name, list);
    }
    const dayMs = (d: string) => Date.parse(`${d}T00:00:00+09:00`);

    // 週ごとの数字
    const thisWeek = weekStartOf(now);
    const weeks = Array.from({ length: WEEKS }, (_, i) => {
      const start = thisWeek - (WEEKS - 1 - i) * 7 * DAY;
      return { start, end: start + 7 * DAY, label: jstDay(start).slice(5).replace('-', '/'), matches: new Set<string>(), people: new Set<string>(), firstTime: 0, secondTime: 0, joined: 0 };
    });
    const weekIdx = (ms: number) => weeks.findIndex((w) => ms >= w.start && ms < w.end);

    for (const p of parts) {
      const i = weekIdx(p.at);
      if (i < 0) continue;
      weeks[i].matches.add(p.match_id);
      if (p.player_name) weeks[i].people.add(p.player_name);
    }
    for (const days of daysOf.values()) {
      const i1 = weekIdx(dayMs(days[0]));
      if (i1 >= 0) weeks[i1].firstTime += 1;
      if (days[1]) {
        const i2 = weekIdx(dayMs(days[1]));
        if (i2 >= 0) weeks[i2].secondTime += 1;
      }
    }
    for (const pl of players as any[]) {
      const joined = pl.metadata?.joined_at || pl.created_at;
      const i = joined ? weekIdx(new Date(joined).getTime()) : -1;
      if (i >= 0) weeks[i].joined += 1;
    }

    // 初参加した人がその後来たか（月ごと、直近6か月）
    const monthly = new Map<string, { firstTime: number; cameBack: number }>();
    const sixMonthsAgo = now - 183 * DAY;
    for (const days of daysOf.values()) {
      if (dayMs(days[0]) < sixMonthsAgo) continue;
      const m = days[0].slice(0, 7);
      const row = monthly.get(m) || { firstTime: 0, cameBack: 0 };
      row.firstTime += 1;
      if (days.length >= 2) row.cameBack += 1;
      monthly.set(m, row);
    }

    // アクティブな名簿メンバーの名前（退会者・非アクティブ者を除外するため）
    const activePlayerNames = new Set(
      (players as any[]).filter((p) => p.is_active !== false).map((p) => p.name)
    );

    // 来なくなった常連: 3日以上出場し、最後の出場から30日以上（現在アクティブなメンバーのみ）
    const lapsed = [...daysOf.entries()]
      .filter(([name, days]) => activePlayerNames.has(name) && days.length >= 3 && now - dayMs(days[days.length - 1]) >= 30 * DAY)
      .map(([name, days]) => ({ name, days: days.length, lastDay: days[days.length - 1] }))
      .sort((a, b) => b.lastDay.localeCompare(a.lastDay));

    // 初参加1回きりの早期フォロー対象（14〜28日未参加）
    const oneTimeFollowups = extractOneTimeFollowups(daysOf, activePlayerNames, now);

    // 中初級ベース合同卓の上位帯候補提示
    const currentSatParticipantIds = extractCurrentSatParticipantIds(satLogsRes.error ? [] : satLogsRes.data || [], now);
    const lowerBaseCandidates = computeLowerBaseCandidates(players as any[], currentSatParticipantIds);

    // 分布（名簿全員 / 直近60日に出場した人）
    const activeNames = new Set(
      [...daysOf.entries()].filter(([, days]) => now - dayMs(days[days.length - 1]) < 60 * DAY).map(([name]) => name)
    );
    // メインレーンの取得元: Discord のレーンロール（2026-12-27 本人指示）。
    // ロールが付いていない人・サーバーにいない人・Discord ID が無い人は「未設定」。
    // Discord取得自体に失敗した場合のみ、希望設定の第1希望で代用する。
    const laneOfPlayer = (p: any): string => {
      if (!discordLaneMap) return laneOf(p.role_preferences);
      const id = p.discord_id ? String(p.discord_id).trim() : '';
      return (id && discordLaneMap.get(id)) || '未設定';
    };
    const dist = (list: any[]) => ({
      total: list.length,
      rank: countBy(list.map((p) => tierOf(p.highest_rank)), RANK_ORDER),
      lane: countBy(list.map((p) => laneOfPlayer(p)), [...LANE_ORDER, '未設定']),
      // レーン×ランクのクロス集計（2026-12-27）。定義は上の分布と同一（メインレーン×最高ランク）。
      // 「プラチナJGが少ない」のような特定ランク×レーンの薄さを見るため。
      // 集計値は全ティア分を返し、表示列（ランクなし＋アイアン〜ダイヤモンド）は画面側で絞る。
      cross: [...LANE_ORDER, '未設定'].map((lane) => {
        const counts: Record<string, number> = {};
        for (const p of list) {
          if (laneOfPlayer(p) !== lane) continue;
          const tier = tierOf(p.highest_rank);
          counts[tier] = (counts[tier] || 0) + 1;
        }
        return { lane, counts };
      }),
    });

    return NextResponse.json({
      botRuns: runsRes.error ? [] : runsRes.data || [],
      botRunsError: runsRes.error?.message || null,
      recruitLogs: recruitRes.error ? [] : recruitRes.data || [],
      weeks: weeks.map((w) => ({
        label: w.label,
        matches: w.matches.size,
        people: w.people.size,
        firstTime: w.firstTime,
        secondTime: w.secondTime,
        joined: w.joined,
      })),
      monthly: [...monthly.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, v]) => ({ month, ...v })),
      lapsed,
      oneTimeFollowups,
      distribution: {
        // メインレーンの取得元（discord=レーンロール / prefs=取得失敗時の希望設定代用）
        laneSource: discordLaneMap ? 'discord' : 'prefs',
        all: dist(players),
        active: dist((players as any[]).filter((p) => activeNames.has(p.name))),
      },
      combinedPromotions: combinedLogsRes.error
        ? { total: 0, rejoinedCount: 0, retentionPct: 0, items: [] }
        : summarizeCombinedPromotions(combinedLogsRes.data || []),
      lowerBaseCandidates,
    });
  } catch (err: any) {
    console.error('[ops-summary] error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
