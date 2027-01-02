import { CONFIG, getPilotUrl } from '../../config.js';
import { notifyAdminError } from '../../utils/alert.js';
import { fetchWithRetry } from '../../utils/api.js';
import { fetchSupabase } from '../../utils/supabase.js';

// ============================================================
// Bot 指示文43: パイロット新着ダイジェストを毎朝 DM で届ける
//
// - 既存の5分間隔 Cron（intro_watch）に相乗りし、JST 06:00〜08:59 の間に実行する。
// - 当日分（JST）の送信が成功済みならスキップ（二重送信防止）。
// - 取得や送信に失敗した場合は error を記録し、JST 09:00 まで次の Cron で再試行する。
// - JST 09:00 を過ぎたらその日は送らない。
// ============================================================

const DIGEST_FETCH_TIMEOUT_MS = 65_000;
const RUNNING_LOCK_WINDOW_MS = 3 * 60 * 1000;
const FEATURED_EMBEDS_PER_MESSAGE = 5;
const FEATURED_MESSAGE_MAX_CHARS = 5500;
const OTHER_EMBED_MAX_DESC = 3600;

/**
 * 指定時刻を JST 基準の時計情報（当日・前日・当日00:00 JSTのUTC ISO）へ変換する
 */
export function getDigestJstClock(now = new Date()) {
  const jstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const jst = new Date(jstMs);
  const year = jst.getUTCFullYear();
  const month = jst.getUTCMonth() + 1;
  const day = jst.getUTCDate();
  const hour = jst.getUTCHours();
  const minute = jst.getUTCMinutes();

  const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  const dayStartIso = new Date(`${dateStr}T00:00:00+09:00`).toISOString();

  const yest = new Date(jstMs - 24 * 60 * 60 * 1000);
  const yYear = yest.getUTCFullYear();
  const yMonth = yest.getUTCMonth() + 1;
  const yDay = yest.getUTCDate();
  const yesterdayDateStr = `${yYear}-${String(yMonth).padStart(2, '0')}-${String(yDay).padStart(2, '0')}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    dateStr,
    timeStr,
    dayStartIso,
    yesterdayDateStr,
  };
}

/**
 * 配信実行枠（JST 06:00〜08:59）かどうかを判定する。
 * 09:00 以降は再試行を打ち切り、その日は送らない。
 */
export function isPilotDigestWindow(jstClock) {
  return jstClock.hour >= 6 && jstClock.hour < 9;
}

/**
 * YYYY-MM-DD を「◯月◯日」表記に変換する（先頭ゼロなし）
 */
export function formatMonthDayJa(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(dateStr || '');
  return `${Number(m[2])}月${Number(m[3])}日`;
}

/**
 * 文字列を安全に指定長へ丸める
 */
function truncateText(text, maxLen) {
  const s = String(text || '').trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(0, maxLen - 1))}…`;
}

/**
 * アイテム一覧を「注目（featured・最大5本）」と「その他（other）」に振り分ける。
 * priority 未付与の旧ペイロードでも全件を注目として安全にフォールバックする。
 */
export function splitDigestItems(items) {
  const list = Array.isArray(items) ? items : [];
  const hasExplicitPriority = list.some(
    (item) => item?.priority === 'featured' || item?.priority === 'other'
  );

  if (!hasExplicitPriority) {
    return {
      featured: list,
      other: [],
    };
  }

  const featured = [];
  const other = [];
  for (const item of list) {
    if (item?.priority === 'featured') {
      featured.push(item);
    } else {
      other.push(item);
    }
  }
  return { featured, other };
}

/**
 * 1つの Discord embed が消費する文字数を見積もる（Discord の 1メッセージ合計6,000字制限ガード用）
 */
function estimateEmbedChars(embed) {
  let total = 0;
  if (embed?.title) total += String(embed.title).length;
  if (embed?.description) total += String(embed.description).length;
  if (embed?.footer?.text) total += String(embed.footer.text).length;
  if (Array.isArray(embed?.fields)) {
    for (const f of embed.fields) {
      if (f?.name) total += String(f.name).length;
      if (f?.value) total += String(f.value).length;
    }
  }
  return total;
}

/**
 * 注目 embed 配列を、1通あたり最大枚数（既定5枚）・合計文字数上限（既定5,500字）以内のバッチに分割する
 */
export function chunkFeaturedEmbeds(
  embeds,
  maxPerMessage = FEATURED_EMBEDS_PER_MESSAGE,
  maxTotalChars = FEATURED_MESSAGE_MAX_CHARS
) {
  const list = Array.isArray(embeds) ? embeds : [];
  if (list.length === 0) return [];
  const limitCount = Math.max(1, Math.min(10, Number(maxPerMessage) || FEATURED_EMBEDS_PER_MESSAGE));
  const limitChars = Math.max(1000, Number(maxTotalChars) || FEATURED_MESSAGE_MAX_CHARS);

  const batches = [];
  let current = [];
  let currentChars = 0;

  for (const embed of list) {
    const chars = estimateEmbedChars(embed);
    const wouldExceedCount = current.length >= limitCount;
    const wouldExceedChars = current.length > 0 && currentChars + chars > limitChars;
    if (wouldExceedCount || wouldExceedChars) {
      batches.push(current);
      current = [embed];
      currentChars = chars;
    } else {
      current.push(embed);
      currentChars += chars;
    }
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

/**
 * 1行要約を取り出す（one_liner 優先、無ければ gist の先頭行）
 */
function extractOneLiner(item) {
  const explicit = String(item?.one_liner || '').replace(/\s+/g, ' ').trim();
  if (explicit) return truncateText(explicit, 110);
  const firstLine = String(item?.gist || '')
    .split('\n')
    .map((line) => line.replace(/^[・•\-*]\s*/, '').trim())
    .find((line) => line.length > 0);
  return truncateText(firstLine || '（要点なし）', 110);
}

/**
 * レーン／チャンピオン／対面の短縮ラベルを組み立てる
 */
function formatItemTag(item) {
  const lane = String(item?.lane || '').trim();
  const champ = String(item?.champion || '').trim();
  const enemy = String(item?.enemy_champion || '').trim();
  const champLabel = champ && enemy ? `${champ} vs ${enemy}` : champ;
  if (lane && champLabel) return `${lane} / ${champLabel}`;
  if (lane) return lane;
  if (champLabel) return champLabel;
  return '';
}

/**
 * 出典メタ（チャンネル名・投稿日・解析経路）の短縮ラベルを組み立てる。
 * 取れていない項目は出さない（SPEC 50 改善 2026-12-25）。
 */
export function formatSourceMeta(item) {
  const parts = [];
  const channel = String(item?.channel_name || '').trim();
  if (channel) parts.push(truncateText(channel, 40));
  const published = String(item?.published_at || '').trim();
  if (published) {
    const m = published.match(/^(\d{4})-(\d{2})-(\d{2})/);
    parts.push(m ? `投稿${Number(m[2])}月${Number(m[3])}日` : `投稿${truncateText(published, 20)}`);
  }
  const origin = String(item?.origin_label || '').trim();
  if (origin) parts.push(origin);
  return parts.join(' ｜ ');
}

/**
 * ダイジェスト応答から先頭の見出しメッセージを作成する
 */
export function buildDigestHeaderMessage(payload, fallbackDateStr) {
  const dateLabel = formatMonthDayJa(payload?.date || fallbackDateStr);
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const meta = payload?.meta || {};
  const merged = Number.isFinite(Number(meta.merged)) ? Number(meta.merged) : 0;

  if (items.length === 0) {
    return `${dateLabel}のパイロット新着はありません`;
  }

  const { featured, other } = splitDigestItems(items);
  const parts = [];
  if (featured.length > 0) parts.push(`注目${featured.length}本`);
  if (other.length > 0) {
    parts.push(featured.length > 0 ? `その他${other.length}本` : `新着${other.length}本`);
  }
  const mergeSuffix = merged > 0 ? `（重複統合${merged}本）` : '';
  const knownOmitted = Number.isFinite(Number(meta.known_omitted)) ? Number(meta.known_omitted) : 0;
  const knownSuffix = knownOmitted > 0 ? `（既出${knownOmitted}本除外）` : '';
  return `パイロット新着 ${dateLabel} — ${parts.join('・')}${mergeSuffix}${knownSuffix}`;
}

/**
 * 注目アイテム1件を Discord embed 1件に変換する
 */
export function buildDigestItemEmbed(item) {
  const rawTitle = String(item?.title || '無題の記事').trim();
  const mergedCount = Number(item?.merged_count) || 0;
  const titleWithMerge = mergedCount > 0 ? `${rawTitle}（他${mergedCount}本統合）` : rawTitle;

  const links = [];
  if (item?.article_url) {
    links.push(`[記事を開く](${item.article_url})`);
  }
  if (item?.source_url) {
    links.push(`[元動画を開く](${item.source_url})`);
  }
  // facts の該当時刻リンク（最大3件）
  const evidenceLinks = Array.isArray(item?.evidence_links) ? item.evidence_links.slice(0, 3) : [];
  for (const ev of evidenceLinks) {
    if (ev?.url && ev?.ts) links.push(`[▶ ${ev.ts}](${ev.url})`);
  }

  const featuredReason = String(item?.featured_reason || '').trim();
  const coreTakeaway = String(item?.core_takeaway || '').trim();
  const gist = truncateText(item?.gist || '（要点なし）', 3600);
  let description;
  if (coreTakeaway) {
    const sections = [];
    if (featuredReason) sections.push(`🏷️ **切り口**: ${featuredReason}`);
    sections.push(`📌 **この動画の核心**\n${coreTakeaway}`);
    sections.push(`🎯 **実戦で使える具体ポイント**\n${gist}`);
    description = truncateText(sections.join('\n\n'), 3600);
  } else {
    description = featuredReason
      ? truncateText(`⭐ なぜ注目: ${featuredReason}\n${gist}`, 3600)
      : gist;
  }
  const embed = {
    title: truncateText(titleWithMerge, 256),
    description,
    color: 0x2dd4bf,
  };

  if (item?.article_url) {
    embed.url = item.article_url;
  }
  if (links.length > 0) {
    embed.fields = [
      {
        name: 'リンク',
        value: links.join(' ｜ '),
        inline: false,
      },
    ];
  }
  const tag = formatItemTag(item);
  const sourceMeta = formatSourceMeta(item);
  const footerParts = ['🔥 注目'];
  if (tag) footerParts.push(truncateText(tag, 60));
  if (sourceMeta) footerParts.push(sourceMeta);
  embed.footer = {
    text: truncateText(footerParts.join(' ｜ '), 180),
  };

  return embed;
}

/**
 * 「その他の新着」を1行要約＋リンクのコンパクト一覧 embed 配列にまとめる（長文時は自動分割）
 */
export function buildOtherItemsEmbeds(otherItems) {
  const list = Array.isArray(otherItems) ? otherItems : [];
  if (list.length === 0) return [];

  const lines = list.map((item) => {
    const tag = formatItemTag(item);
    const prefix = tag ? `**[${truncateText(tag, 30)}]** ` : '';
    const title = truncateText(String(item?.title || '無題の記事').trim(), 90);
    const mergedCount = Number(item?.merged_count) || 0;
    const mergeNote = mergedCount > 0 ? `（他${mergedCount}本統合）` : '';
    const oneLiner = extractOneLiner(item);

    const links = [];
    if (item?.article_url) links.push(`[記事](${item.article_url})`);
    if (item?.source_url) links.push(`[動画](${item.source_url})`);
    const linkPart = links.length > 0 ? `（${links.join('｜')}）` : '';
    const sourceMeta = formatSourceMeta(item);
    const sourcePart = sourceMeta ? `［${sourceMeta}］` : '';

    return `・${prefix}**${title}**${mergeNote}\n　${oneLiner} ${linkPart}${sourcePart}`.trimEnd();
  });

  const chunks = [];
  let current = '';
  for (const line of lines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > OTHER_EMBED_MAX_DESC && current) {
      chunks.push(current);
      current = line;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);

  return chunks.map((desc, idx) => ({
    title:
      chunks.length === 1
        ? `📰 その他の新着（${list.length}本）`
        : `📰 その他の新着（${idx + 1}/${chunks.length}）`,
    description: desc,
    color: 0x64748b,
  }));
}

async function recordDigestRun(supabaseFetch, env, row, id = null) {
  try {
    if (id) {
      await supabaseFetch(env, 'bot_cron_runs', `id=eq.${id}`, 'PATCH', row);
      return id;
    }
    const res = await supabaseFetch(env, 'bot_cron_runs', '', 'POST', row);
    return Array.isArray(res) && res[0]?.id ? res[0].id : null;
  } catch (e) {
    console.warn('[PilotDigestDM] bot_cron_runs 記録失敗（処理は続行）:', e?.message || e);
    return null;
  }
}

/**
 * 管理者本人（CONFIG.ADMIN_ID）との DM チャンネルを開いて ID を返す
 */
async function openAdminDmChannel(env, fetchImpl) {
  const res = await fetchImpl('https://discord.com/api/v10/users/@me/channels', {
    method: 'POST',
    headers: {
      Authorization: `Bot ${env.DISCORD_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ recipient_id: CONFIG.ADMIN_ID }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`DMチャンネル作成失敗 (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  if (!data?.id) {
    throw new Error('DMチャンネル作成応答に channel id がありません');
  }
  return data.id;
}

/**
 * DM チャンネルへメッセージを 1 通送信する
 */
async function postDmMessage(env, dmChannelId, body, fetchImpl) {
  const res = await fetchImpl(`https://discord.com/api/v10/channels/${dmChannelId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bot ${env.DISCORD_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`DM送信失敗 (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }
  return res;
}

/**
 * パイロット新着ダイジェスト DM 送信ジョブ本体
 */
export async function runPilotDigestDmJob(env, options = {}) {
  const {
    source = 'cloudflare',
    cron = null,
    mode = null,
    now = new Date(),
    targetDate = null,
    ignoreWindow = false,
    skipDedupe = false,
    recordRun = true,
    fetchImpl = fetchWithRetry,
    supabaseFetch = fetchSupabase,
    notifyError = notifyAdminError,
    timeoutMs = DIGEST_FETCH_TIMEOUT_MS,
  } = options;

  const jst = getDigestJstClock(now);
  if (!ignoreWindow && !isPilotDigestWindow(jst)) {
    return {
      action: 'skipped',
      reason: 'outside_window',
      jstDate: jst.dateStr,
      jstTime: jst.timeStr,
    };
  }

  const digestDate = targetDate || jst.yesterdayDateStr;
  const startedAtMs = Date.now();
  let runId = null;

  try {
    // 二重送信防止: 当日（JST 00:00以降）に成功済みの pilot_digest_dm レコードがあればスキップ
    // ※ 失敗（error）レコードは 09:00 まで再試行するためスキップ対象にしない
    if (!skipDedupe) {
      const existingSuccess = await supabaseFetch(
        env,
        'bot_cron_runs',
        `job=eq.pilot_digest_dm&status=eq.success&started_at=gte.${encodeURIComponent(jst.dayStartIso)}&select=id,status,started_at&limit=1`,
        'GET'
      );
      if (Array.isArray(existingSuccess) && existingSuccess.length > 0) {
        return {
          action: 'skipped',
          reason: 'already_sent_today',
          jstDate: jst.dateStr,
          jstTime: jst.timeStr,
          digestDate,
          existingId: existingSuccess[0]?.id ?? null,
        };
      }

      // 直近3分以内に running 中のジョブがあれば同時重複起動を防ぐ
      const lockSinceIso = new Date(now.getTime() - RUNNING_LOCK_WINDOW_MS).toISOString();
      const existingRunning = await supabaseFetch(
        env,
        'bot_cron_runs',
        `job=eq.pilot_digest_dm&status=eq.running&started_at=gte.${encodeURIComponent(lockSinceIso)}&select=id,started_at&limit=1`,
        'GET'
      );
      if (Array.isArray(existingRunning) && existingRunning.length > 0) {
        return {
          action: 'skipped',
          reason: 'already_running',
          jstDate: jst.dateStr,
          jstTime: jst.timeStr,
          digestDate,
          existingId: existingRunning[0]?.id ?? null,
        };
      }
    }

    if (recordRun) {
      runId = await recordDigestRun(supabaseFetch, env, {
        job: 'pilot_digest_dm',
        source,
        status: 'running',
        cron: cron || null,
        mode: mode || null,
      });
    }

    const secret = (env?.PILOT_DIGEST_SECRET || '').trim();
    if (!secret) {
      throw new Error('PILOT_DIGEST_SECRET が未設定です');
    }
    if (!env?.DISCORD_TOKEN) {
      throw new Error('DISCORD_TOKEN が未設定です');
    }

    const pilotBase = getPilotUrl(env);
    const endpoint = `${pilotBase}/api/digest?date=${encodeURIComponent(digestDate)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let apiRes;
    try {
      apiRes = await fetchImpl(endpoint, {
        method: 'GET',
        headers: {
          'x-digest-secret': secret,
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!apiRes.ok) {
      const errBody = await apiRes.text().catch(() => '');
      throw new Error(`Pilot /api/digest 取得失敗 (HTTP ${apiRes.status}): ${errBody.slice(0, 200)}`);
    }

    const payload = await apiRes.json();
    const items = Array.isArray(payload?.items) ? payload.items : [];

    // 管理者本人（CONFIG.ADMIN_ID）への DM チャンネルを開く
    const dmChannelId = await openAdminDmChannel(env, fetchImpl);

    // 1. 先頭の見出しメッセージ（0件日の場合は「◯月◯日のパイロット新着はありません」の1通のみ）
    const headerContent = buildDigestHeaderMessage(payload, digestDate);
    await postDmMessage(env, dmChannelId, { content: headerContent }, fetchImpl);

    // 2. 注目（featured・最大5本）は複数枚を1通（最大5枚・合計5,500字以内）にまとめて送信
    const { featured, other } = splitDigestItems(items);
    const featuredBatches = chunkFeaturedEmbeds(featured.map((item) => buildDigestItemEmbed(item)));
    for (const embeds of featuredBatches) {
      await postDmMessage(env, dmChannelId, { embeds }, fetchImpl);
    }

    // 3. その他の新着は1行要約＋リンクのコンパクト一覧 embed にまとめて送信（長文時のみ自動分割）
    const otherEmbeds = buildOtherItemsEmbeds(other);
    for (const embed of otherEmbeds) {
      await postDmMessage(env, dmChannelId, { embeds: [embed] }, fetchImpl);
    }

    const durationMs = Date.now() - startedAtMs;
    const detail = {
      jstDate: jst.dateStr,
      jstTime: jst.timeStr,
      digestDate,
      deliveredCount: items.length,
      meta: payload?.meta || null,
      durationMs,
    };

    if (recordRun) {
      await recordDigestRun(
        supabaseFetch,
        env,
        { status: 'success', finished_at: new Date().toISOString(), detail },
        runId
      );
    }

    return { action: 'posted', ...detail };
  } catch (err) {
    const durationMs = Date.now() - startedAtMs;
    const isAbort = err?.name === 'AbortError';
    const errMsg = isAbort
      ? `Pilot /api/digest timed out after ${timeoutMs}ms`
      : String(err?.message || err);

    // 再試行で回復しうる失敗は最終再試行枠（08:55以降）までアラートしない。
    // 設定不備は再試行で直らないため即アラート（指示文47）。
    const isConfigError = /PILOT_DIGEST_SECRET|DISCORD_TOKEN/.test(errMsg) && /未設定/.test(errMsg);
    const isFinalRetryWindow = jst.hour === 8 && jst.minute >= 55;
    const shouldAlert = isConfigError || isFinalRetryWindow || ignoreWindow;

    const detail = {
      jstDate: jst.dateStr,
      jstTime: jst.timeStr,
      digestDate,
      durationMs,
      secretConfigured: Boolean(env?.PILOT_DIGEST_SECRET),
      error: errMsg.slice(0, 500),
      ...(shouldAlert ? {} : { alertSuppressed: 'retry_pending' }),
    };

    if (recordRun) {
      if (runId) {
        await recordDigestRun(
          supabaseFetch,
          env,
          { status: 'error', finished_at: new Date().toISOString(), detail },
          runId
        );
      } else {
        await recordDigestRun(supabaseFetch, env, {
          job: 'pilot_digest_dm',
          source,
          status: 'error',
          cron: cron || null,
          mode: mode || null,
          finished_at: new Date().toISOString(),
          detail,
        });
      }
    }

    if (shouldAlert) {
      // 生の AbortError（"The operation was aborted"）ではなく意味のある文面で通知する
      await notifyError(
        env,
        new Error(`pilot_digest_dm failed: ${errMsg}`, { cause: err }),
        { action: 'pilot_digest_dm', jstDate: jst.dateStr, jstTime: jst.timeStr, digestDate }
      ).catch(() => {});
    }

    return { action: 'error', ...detail };
  }
}
