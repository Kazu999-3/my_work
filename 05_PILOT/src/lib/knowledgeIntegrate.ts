import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveRosterChampion, resolveRosterChampions } from './championRoster';

export interface IntegrateArticle {
  id: number;
  title: string | null;
  content: string | null;
  raw_content: string | null;
  champion: string | null;
  tags?: string[] | null;
  source_url?: string | null;
  analysis_meta?: {
    facts?: Array<{
      action_trigger?: string | null;
      claim?: string | null;
      reason?: string | null;
      numbers?: string | null;
      ts?: string | null;
      situation_tag?: string | null;
    }>;
  } | null;
}

export const INTEGRATED_TAG = '__INTEGRATED__';

// 2026-12-29: 分解・置換済みの親記事(__DECOMPOSED__, __SUPERSEDED__)を除外しないと、
// 複数チャンピオン名を持つ親記事を3時間おきに再統合し続けて60秒タイムアウト＆DB肥大を起こす。
export const INTEGRATE_EXCLUDED_TAGS = [
  '__DELETED__',
  '__MERGED__',
  INTEGRATED_TAG,
  '__DECOMPOSED__',
  '__SUPERSEDED__',
] as const;

/** PostgREST .or() 用の未統合記事タグ除外フィルタ（tags IS NULL も対象に含める） */
export function buildIntegrateBatchTagFilter(): string {
  const notContains = INTEGRATE_EXCLUDED_TAGS.map((tag) => `tags.not.cs.{${tag}}`).join(',');
  return `tags.is.null,and(${notContains})`;
}

export interface IntegrateResult {
  integrated: number[];
  skippedNoChampion: number[];
  errors: string[];
  champions: string[];
}

/** チャンピオン辞典の strategy に追加するセクションブロックのフォーマット */
export function formatChampionArticleSection(title: string, body: string): string {
  const header = `## 【記事】${title.trim()}`;
  return `${header}\n\n${body.trim()}`;
}

/**
 * 記事丸ごと貼り付けによる教本肥大化を防ぐスリム本文ビルダー。
 * analysis_meta.facts があれば「出典＋各factの判断ルール1行」だけ抽出し、
 * 無ければ元動画ヘッダーと Harvest ノイズを除去して返す。
 */
export function formatCompactArticleSection(
  title: string,
  body: string,
  sourceUrl?: string | null,
  analysisMeta?: IntegrateArticle['analysis_meta']
): string {
  const safeTitle = title.trim() || '(無題)';
  const url = String(sourceUrl || '').trim();
  const vid = extractYoutubeId(url);
  const facts = Array.isArray(analysisMeta?.facts) ? analysisMeta!.facts.filter(Boolean) : [];

  if (facts.length > 0) {
    const lines: string[] = [];
    if (url) lines.push(`- **出典**: [${safeTitle}](${url})`);
    for (const f of facts.slice(0, 12)) {
      const trig = String(f.action_trigger || f.claim || '').replace(/\s+/g, ' ').trim();
      if (!trig) continue;
      const reason = String(f.reason || '').replace(/\s+/g, ' ').trim();
      const num = String(f.numbers || '').replace(/\s+/g, ' ').trim();
      const ts = String(f.ts || '').trim();
      let tsLink = '';
      if (ts && vid) {
        const parts = ts.split(':').map((n) => parseInt(n, 10));
        const sec = parts.length === 3
          ? parts[0] * 3600 + parts[1] * 60 + parts[2]
          : parts.length === 2
          ? parts[0] * 60 + parts[1]
          : NaN;
        tsLink = Number.isFinite(sec) ? ` [▶ ${ts}](https://youtu.be/${vid}?t=${sec})` : ` [${ts}]`;
      } else if (ts) {
        tsLink = ` [${ts}]`;
      }
      const extras = [num ? `数値: ${num}` : '', reason ? `理由: ${reason}` : ''].filter(Boolean).join(' / ');
      lines.push(`- ${trig}${extras ? `（${extras}）` : ''}${tsLink}`);
    }
    if (lines.length > (url ? 1 : 0)) {
      return lines.join('\n');
    }
  }

  // facts が無い場合はヘッダーと Harvest ノイズだけ機械除去してスリム化
  const cleaned = String(body || '')
    .replace(/^>\s*📺\s*\*\*元動画情報\*\*[\s\S]*?---\s*\n+/g, '')
    .replace(/\n*##\s*🌾?\s*拾い上げ[（(]Harvest[）)][\s\S]*?(?=\n##\s+|$)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const headerLine = url && !cleaned.includes(url) ? `- **出典**: [${safeTitle}](${url})\n\n` : '';
  return `${headerLine}${cleaned}`.trim();
}


const NON_CHAMPION = new Set(['', 'UNKNOWN', 'GENERAL', 'NULL', 'NONE']);

// Supabaseへのfetchが一時的にタイムアウトするとチャンピオン単位で失敗し、
// dict-syncジョブ全体が落ちていた（2026-12-28、Graves/Shyvanaで再現、SPEC 81）。
// タイムアウト・接続系エラーだけ1回再試行する（2回だと60秒上限を超えて関数自体がタイムアウトした、2026-12-28）。
function isTransientFetchError(e: any): boolean {
  const msg = String(e?.message || e || '');
  return /fetch failed|aborted due to timeout|timeout|ECONNRESET|ETIMEDOUT|socket/i.test(msg);
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastErr: any;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (!isTransientFetchError(e) || attempt === 1) throw e;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw lastErr;
}

/** "Ahri, Zed"、"アーリ、ゼド" のような複数指定も含め、実在チャンピオンIDの配列にする */
async function resolveChampions(raw: string | null): Promise<string[]> {
  if (!raw) return [];
  const resolved = await resolveRosterChampions(raw);
  return resolved.filter((id) => !NON_CHAMPION.has(id.toUpperCase()));
}


async function recordRevision(
  sb: SupabaseClient,
  key: string,
  field: string,
  before: string | null,
  after: string,
  sourceTitle: string,
  sourceId?: number | string | null
) {
  if (before === after) return;
  try {
    await sb.from('knowledge_revisions').insert({
      target_type: 'matchup_sentinel',
      target_key: key,
      field,
      before_text: before,
      // 復元は before_text のみ使用。after_text は履歴画面の冒頭確認用に切り詰め、
      // 教本全文の二重保存によるDB肥大を抑える（SPEC 74、2026-12-27）
      after_text: after.slice(0, 500),
      source_title: sourceTitle,
      source_id: sourceId != null ? String(sourceId) : null,
    });
  } catch (e) {
    console.warn('[knowledgeIntegrate] 履歴の保存に失敗:', e);
  }
}

function extractYoutubeId(url: string | null | undefined): string | null {
  const m = String(url || '').match(/(?:youtu\.be\/|[?&]v=)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

/**
 * 統合戦術マスター教本(strategy)に【記事】節を追加、または同じ記事の節を置き換える。
 *
 * 同じ記事かどうかは「見出しのタイトル」だけでなく「動画ID／元URL」でも判定する。
 * 2026-10-04: タイトルだけで判定していたため、英語名→日本語名の翻訳でタイトルが変わった記事が別の節として
 * 二重に追記されていた（19体・20節）。また置き換え範囲を「最初の --- まで」にしていたため本文途中で止まり、
 * 新旧の本文が1つの節に同居していた。節は「次の【記事】見出し」で区切る。
 */
export function upsertArticleSection(strategy: string, title: string, body: string, sourceUrl?: string | null): string {
  const header = `## 【記事】${title}`;
  const section = `${header}\n\n${body}`;
  if (!strategy.trim()) return section;

  const vid = extractYoutubeId(sourceUrl);
  const url = String(sourceUrl || '').trim();
  const isSameArticle = (p: string) => p.startsWith('## 【記事】') && (
    p.split('\n', 1)[0].trim() === header ||
    (!!vid && p.includes(vid)) ||
    (!vid && url.length > 0 && p.includes(url))
  );

  const parts = strategy.split(/\n(?=## 【記事】)/);
  const idx = parts.findIndex(isSameArticle);
  if (idx === -1) return `${strategy}\n\n---\n\n${section}`;

  const trailing = parts[idx].match(/\n\n---\n?$/)?.[0] || '';
  parts[idx] = section + trailing;
  // 同じ記事の節がほかにも残っていれば落とす
  return parts.filter((p, i) => i <= idx || !isSameArticle(p)).join('\n');
}

export async function integrateArticles(sb: SupabaseClient, articles: IntegrateArticle[]): Promise<IntegrateResult> {
  const result: IntegrateResult = { integrated: [], skippedNoChampion: [], errors: [], champions: [] };

  const resolved: { a: IntegrateArticle; champions: string[]; body: string; title: string; sourceUrl: string | null }[] = [];
  for (const a of articles) {
    const champions = await resolveChampions(a.champion);
    if (champions.length === 0) { result.skippedNoChampion.push(a.id); continue; }
    const rawBody = a.content || a.raw_content || '';
    const title = a.title || '(無題)';
    const sourceUrl = a.source_url || null;
    const compactBody = formatCompactArticleSection(title, rawBody, sourceUrl, a.analysis_meta);
    resolved.push({ a, champions, title, body: compactBody, sourceUrl });
  }

  // チャンピオン単位でまとめて1回だけ読み書きする
  const byChampion = new Map<string, { articleId: number; title: string; body: string; sourceUrl: string | null }[]>();
  for (const r of resolved) {
    for (const c of r.champions) {
      byChampion.set(c, [...(byChampion.get(c) || []), { articleId: r.a.id, title: r.title, body: r.body, sourceUrl: r.sourceUrl }]);
    }
  }

  const failedChampions = new Set<string>();
  const CONCURRENCY = 5;
  const championEntries = Array.from(byChampion.entries());

  for (let i = 0; i < championEntries.length; i += CONCURRENCY) {
    const chunk = championEntries.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async ([champion, items]) => {
        try {
          const matchupId = `champ_${champion}_global`;
          const { data: existing, error: selErr } = await withRetry(async () => {
            const r = await sb
              .from('matchup_sentinel').select('strategy, raw_data').eq('matchup_id', matchupId).maybeSingle();
            if (r.error && isTransientFetchError(r.error)) throw r.error;
            return r;
          });
          if (selErr) throw selErr;

          let strategy: string = existing?.strategy || '';
          const perArticleRevisions: { articleId: number; title: string; before: string | null; after: string }[] = [];
          for (const { articleId, title, body, sourceUrl } of items) {
            const prev = perArticleRevisions.length === 0 ? (existing ? existing.strategy || '' : null) : strategy;
            const next = upsertArticleSection(strategy, title, body, sourceUrl);
            if (next !== (prev ?? '')) {
              perArticleRevisions.push({ articleId, title, before: prev, after: next });
            }
            strategy = next;
          }

          const { error: upErr } = await withRetry(async () => {
            const r = await sb.from('matchup_sentinel').upsert({
            matchup_id: matchupId,
            champion,
            enemy: 'GLOBAL',
            strategy,
            raw_data: { ...(existing?.raw_data || {}), source: 'champ_db', role: 'GLOBAL' },
            // 辞典一覧の「更新日」は created_at を見ているため更新時も現在時刻を入れる
            created_at: new Date().toISOString(),
            }, { onConflict: 'matchup_id' });
            if (r.error && isTransientFetchError(r.error)) throw r.error;
            return r;
          });
          if (upErr) throw upErr;

          // 記事単位で source_id を紐付けて履歴保存（1クリック取り消し・ロールバック対応）
          for (const rev of perArticleRevisions) {
            await recordRevision(sb, matchupId, 'strategy', rev.before, rev.after, rev.title, rev.articleId);
          }
          result.champions.push(champion);
        } catch (e: any) {
          failedChampions.add(champion);
          if (result.errors.length < 5) result.errors.push(`${champion}: ${e?.message || e}`);
        }
      })
    );
  }

  // 辞典への追記に成功した記事だけ、notes登録とライブラリからの削除扱いを行う
  const eligibleForNotes = resolved.filter((r) => !r.champions.some((c) => failedChampions.has(c)));
  for (let i = 0; i < eligibleForNotes.length; i += CONCURRENCY) {
    const chunk = eligibleForNotes.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (r) => {
        try {
          await withRetry(async () => {
            const r2 = await sb.from('champion_notes').delete().eq('source_article_id', r.a.id);
            if (r2.error && isTransientFetchError(r2.error)) throw r2.error;
            return r2;
          });
          const { error: insErr } = await withRetry(async () => {
            const r2 = await sb.from('champion_notes').insert(
              r.champions.map((champion) => ({ champion, title: r.title, body: r.body, source: 'article', source_article_id: r.a.id })),
            );
            if (r2.error && isTransientFetchError(r2.error)) throw r2.error;
            return r2;
          });
          if (insErr) throw new Error(`champion_notes: ${insErr.message}`);

          const tags = Array.isArray(r.a.tags) ? r.a.tags : [];
          const { error: tagErr } = await withRetry(async () => {
            const r2 = await sb
              .from('personal_knowledge')
              .update({ review_status: 'approved', tags: tags.includes(INTEGRATED_TAG) ? tags : [...tags, INTEGRATED_TAG] })
              .eq('id', r.a.id);
            if (r2.error && isTransientFetchError(r2.error)) throw r2.error;
            return r2;
          });
          if (tagErr) throw new Error(`personal_knowledge: ${tagErr.message}`);
          result.integrated.push(r.a.id);
        } catch (e: any) {
          if (result.errors.length < 5) result.errors.push(`記事${r.a.id}: ${e?.message || e}`);
        }
      })
    );
  }

  return result;
}
