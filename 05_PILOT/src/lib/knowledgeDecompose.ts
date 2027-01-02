import type { SupabaseClient } from '@supabase/supabase-js';
import { callGemini } from './geminiClient';
import { resolveRosterChampion, resolveRosterChampions, getChampionNameJa } from './championRoster';
import { LaneKey, LANE_CONFIG } from './laneDetector';
import { integrateArticles, IntegrateArticle } from './knowledgeIntegrate';
import { integrateMatchupArticle } from './matchupMemo';
import { detectArticleMatchup } from './matchupDetector';
import { assessArticleDensity } from './articleDensity';
import { detectNumericDirectionMismatch } from './articleQualityGuard';

export interface InheritedFact {
  claim?: string | null;
  action_trigger?: string | null;
  reason?: string | null;
  numbers?: string | null;
  ts?: string | null;
  situation_tag?: string | null;
  subject_champion?: string | null;
  enemy_champion?: string | null;
}

export interface DecomposedInsight {
  champion: string; // チャンピオン英語ID、または 'Unknown'（操作する自チャンピオン）
  championNameJa?: string;
  lane: LaneKey;
  laneLabel?: string;
  title: string;
  content: string;
  tags: string[];
  scope: 'champion_specific' | 'lane_general';
  enemyChampion?: string; // 対面・敵チャンピオン英語ID (例: 'Poppy')
  enemyChampionNameJa?: string;
  situationTag?: string | null;
  actionTrigger?: string | null;
  ts?: string | null;
  inheritedFacts?: InheritedFact[];
  selected?: boolean;
}

export interface DecomposeArticleInput {
  id?: number;
  title: string;
  content: string;
  source_url?: string | null;
  champion?: string | null;
  transcript?: string | null;
  analysis_meta?: any;
}

export interface InsightQualityDecision {
  eligible: boolean;
  reason?: string;
}

/** 子知見品質ゲートの最低文字数（SPEC 58 §3.6: 試行実測162〜331字・中央240字前後を受け350→250） */
export const DECOMPOSED_INSIGHT_MIN_CHARS = 250;

/**
 * 分解後の子知見（DecomposedInsight）を教本へ自動統合してよいか判定する個別 Quality Gate。
 * ティアリスト等で15秒だけ触れられた薄い言及が教本・対面DBを汚すのを防ぐ。
 */
export function evaluateDecomposedInsightQuality(
  insight: Pick<DecomposedInsight, 'title' | 'content' | 'champion'>,
  minChars: number = DECOMPOSED_INSIGHT_MIN_CHARS,
): InsightQualityDecision {
  const body = String(insight.content || '').trim();
  if (body.length < minChars) {
    return { eligible: false, reason: `too_short (${body.length} < ${minChars})` };
  }
  const numCheck = detectNumericDirectionMismatch(body);
  if (numCheck.matched) {
    return { eligible: false, reason: `numeric_contradiction (${numCheck.excerpt || ''})` };
  }
  const density = assessArticleDensity(body);
  if (density.level === 'thin') {
    return { eligible: false, reason: 'thin_density' };
  }
  return { eligible: true };
}

/**
 * 親記事の facts から対象子知見（champion / enemyChampion）に関連する事実を最大6件抽出する。
 * 該当なしの場合は子知見自身の actionTrigger / situationTag / ts から1件の fact を生成して返す。
 */
export function buildChildInheritedFacts(
  parentFacts: unknown,
  insight: Pick<DecomposedInsight, 'champion' | 'enemyChampion' | 'title' | 'actionTrigger' | 'situationTag' | 'ts'>,
): InheritedFact[] {
  const champLower = String(insight.champion || '').trim().toLowerCase();
  const enemyLower = String(insight.enemyChampion || '').trim().toLowerCase();
  const matched: InheritedFact[] = [];

  if (Array.isArray(parentFacts) && champLower && champLower !== 'unknown') {
    for (const raw of parentFacts) {
      if (!raw || typeof raw !== 'object') continue;
      const f = raw as InheritedFact;
      const subj = String(f.subject_champion || '').trim().toLowerCase();
      const enemy = String(f.enemy_champion || '').trim().toLowerCase();
      const champMatch = subj === champLower || (enemyLower && enemy === enemyLower && subj === champLower);
      if (champMatch) {
        matched.push({
          claim: f.claim || null,
          action_trigger: f.action_trigger || null,
          reason: f.reason || null,
          numbers: f.numbers || null,
          ts: f.ts || null,
          situation_tag: f.situation_tag || null,
          subject_champion: f.subject_champion || null,
          enemy_champion: f.enemy_champion || null,
        });
      }
      if (matched.length >= 6) break;
    }
  }

  if (matched.length > 0) return matched;

  if (insight.actionTrigger || insight.ts || insight.situationTag) {
    return [
      {
        claim: insight.title || null,
        action_trigger: insight.actionTrigger || null,
        ts: insight.ts || null,
        situation_tag: insight.situationTag || null,
        subject_champion: insight.champion !== 'Unknown' ? insight.champion : null,
        enemy_champion: insight.enemyChampion || null,
      },
    ];
  }

  return [];
}

/**
 * 本文内に時刻リンクが無い場合、代表時刻（ts）と元動画URLがあれば末尾に再生リンクを補完する。
 */
export function ensureInsightTimestampLink(
  content: string,
  sourceUrl?: string | null,
  fallbackTs?: string | null,
): string {
  const linked = linkInsightTimestamps(content, sourceUrl);
  if (!sourceUrl || !fallbackTs) return linked;
  if (/\[▶\s*\d+:\d+|youtu\.be\/|youtube\.com\/watch\?[^\s)]*t=\d+/i.test(linked)) {
    return linked;
  }
  const cleanTs = String(fallbackTs).trim();
  if (!/^\d{1,2}:\d{2}(?::\d{2})?$/.test(cleanTs)) return linked;
  const suffix = linkInsightTimestamps(`[実演 ${cleanTs}]`, sourceUrl);
  return suffix === `[実演 ${cleanTs}]` ? linked : `${linked}\n\n${suffix}`;
}

/**
 * 分解知見本文内の [MM:SS] / [実演 MM:SS] を YouTube 秒数指定リンクへ変換する。
 */
export function linkInsightTimestamps(content: string, sourceUrl?: string | null): string {
  if (!content || !sourceUrl) return content;
  const m = sourceUrl.match(/(?:v=|youtu\.be\/|shorts\/)([a-zA-Z0-9_-]{11})/);
  if (!m) return content;
  const vid = m[1];
  return content.replace(/(?<!▶ )\[(?:実演\s*)?(\d{1,2}:\d{2}(?::\d{2})?)\](?!\()/g, (_full, ts: string) => {
    const parts = ts.split(':').map((p) => Number(p));
    const sec = parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0] * 3600 + parts[1] * 60 + parts[2];
    return `[▶ ${ts}](https://youtu.be/${vid}?t=${sec})`;
  });
}

/**
 * ティアリストやパッチまとめ記事から、各チャンピオン固有の戦術や
 * レーン一般マクロの知見を漏れなくAIで分解・抽出する。
 * 対面対策（カウンター知見）では、操作側（自チャンプ）と敵側（対面チャンプ）を厳密に分離する。
 */
export async function decomposeArticle(article: DecomposeArticleInput): Promise<DecomposedInsight[]> {
  const title = article.title || '無題';
  const content = (article.content || '').trim();

  if (content.length < 100) {
    throw new Error('記事の本文が短すぎるため、ナレッジ分解を実行できません');
  }

  // 親記事のメインチャンピオン推定（コンテキスト補強）
  let parentChamp = article.champion || '';
  if (!parentChamp || parentChamp === 'Unknown') {
    const parentMatchup = await detectArticleMatchup({ title, content });
    if (parentMatchup.myChampion) {
      parentChamp = parentMatchup.myChampion;
    }
  }
  const resolvedParentChamp = parentChamp ? await resolveRosterChampion(parentChamp) : null;
  const parentChampNameJa = resolvedParentChamp ? await getChampionNameJa(resolvedParentChamp) : null;

  // 一次情報（元字幕 transcript と抽出済み facts）があれば参照コンテキストとして同時供給する
  const rawTranscript = typeof article.transcript === 'string' ? article.transcript.trim() : '';
  const rawFacts = Array.isArray(article.analysis_meta?.facts) ? article.analysis_meta.facts : [];
  const factsText =
    rawFacts.length > 0
      ? rawFacts
          .slice(0, 25)
          .map((f: any, idx: number) => {
            const subj = f.subject_champion ? `[${f.subject_champion}${f.enemy_champion ? ` vs ${f.enemy_champion}` : ''}] ` : '';
            const ts = f.ts ? `[${f.ts}] ` : '';
            const num = f.numbers ? ` (数値: ${f.numbers})` : '';
            const rsn = f.reason ? ` / 理由: ${f.reason}` : '';
            return `${idx + 1}. ${ts}${subj}${f.claim || ''}${num}${rsn}`;
          })
          .join('\n')
      : '';

  const primaryEvidenceBlock = [
    factsText ? `\n【一次事実リスト（字幕から抽出済み）】\n${factsText}` : '',
    rawTranscript ? `\n【一次情報：元動画の時刻付き字幕（抜粋）】\n${rawTranscript.slice(0, 12000)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = `あなたはLeague of Legends (LoL) のトッププロコーチ兼データアナリストAIです。
以下の入力記事（パッチ解説、ティアリスト、動画まとめ等）および一次情報（抽出事実・元字幕）には、複数のチャンピオンやレーンに関する戦術・調整知見が含まれています。
この内容を精査し、【チャンピオンごと】および【レーン一般マクロごと】に独立したナレッジ（分割知見 / Atomic Insights）へ漏れなく分解・抽出してください。

【対象記事: ${title}】
${parentChampNameJa ? `【記事の主役チャンピオン: ${parentChampNameJa} (${resolvedParentChamp})】\n` : ''}${content.slice(0, primaryEvidenceBlock ? 8000 : 15000)}
${primaryEvidenceBlock}

【抽出・分解の絶対ルール】:
1. **主語（自チャンプ）と対面（敵チャンプ）の厳密な分離**:
   - 立ち回りや対策知見を抽出する際、「操作する自チャンピオン（プレイヤー側）」を必ず champion に指定してください。
   - 対面相手やカウンター対象（例: ○○への立ち回り、対面○○、○○対策、○○のエンゲージを阻害する相手）が出てきた場合は、その相手を enemyChampion に指定してください。
   - ⚠️ **絶対に敵チャンピオンを champion に設定してはいけません！**
     【正誤例】:
     ジャーヴァンIV解説記事内で「ポッピーに対する立ち回り（ポッピーのWでEQを阻害される対策）」を抽出する場合:
     ❌ 誤り: champion: "Poppy", enemyChampion: null
     ⭕ 正解: champion: "JarvanIV" (操作側), enemyChampion: "Poppy" (対面相手), title: "【対面対策】ジャーヴァンIV vs ポッピーの立ち回り"
   - 記事全体の主役（${parentChampNameJa || '自チャンプ'}）がいる場合、その主役が戦う敵への対策知見は champion を必ずその主役にしてください。

2. **複数チャンピオンの完全網羅**:
   - 記事内で言及されている各チャンピオンについて、個別の知見として必ず1つずつ独立して抽出してください。
   - パッチの変更点（バフ・ナーフ）、具体的なスキル・コンボ、立ち回り、アイテム・ルーン、有利・不利な対面、集団戦の役割などを具体的に記述してください。

3. **アイテム・全体マクロの抽出（該当する場合）**:
   - 特定チャンピオンに限らないアイテム調整や、レーン全体のメタがあれば、scope="lane_general", champion="Unknown" として抽出してください。

4. **文体・数値整合・字幕誤変換補正・分量（厳守）**:
   - 各知見の content は **400字以上**で記述してください。短い要約や一言メモは品質ゲートで除外されます。
   - **硬い論文調禁止**: 「〜が極めて重要となる」「〜べきである」のような冗長な前置き・論文調は禁止し、**「条件（いつ）→ 行動（何をする）→ 理由（なぜ）」**を軸にした2027年最新のキレある実戦文体で書いてください。
   - **数値の増減整合（最重要）**: 「AからBへ増加/上昇/延長」と書く時は必ず A < B、「AからBへ減少/低下/短縮/半減」と書く時は必ず A > B であることを厳密確認してください。矛盾がある数値は書かないでください。
   - **自動字幕の誤変換補正**: 明らかに文脈に合わない聞き間違い（例: タゲ切り文脈の「リクエスト」等）はそのまま転記せず、意味が通る表現へ直すか省略してください。
   - **時刻・トリガー継承**: 一次情報に [MM:SS] の時刻がある場合は本文内にも [MM:SS] を残してください。
   - 入力記事・一次情報に根拠がない内容は創作しないでください。根拠が薄く400字に届かない話題は、無理に独立した知見にせず、関連する知見へ統合してください。

5. **出力フォーマット**:
   必ず以下のJSONフォーマットのみを返却してください（Markdownのコードブロック等は含めない、純粋なJSON）。

{
  "insights": [
    {
      "champion": "操作する自チャンピオン英名 (例: JarvanIV, Mordekaiser。一般論の場合は 'Unknown')",
      "enemyChampion": "対面・敵チャンピオン英名 (例: Poppy, Sylas。対面対策知見の場合のみ指定、それ以外は null)",
      "scope": "champion_specific または lane_general",
      "targetLane": "TOP または JG または MID または ADC または SUP または COMMON",
      "title": "具体的でわかりやすい日本語タイトル (例: 【対面対策】ジャーヴァンIV vs ポッピーの立ち回り)",
      "content": "詳細なMarkdown戦術本文・400字以上 (条件→行動→理由、具体的な数値・タイミング・例外、[MM:SS]時刻)",
      "situationTag": "関連する状況タグ1語（無ければ null）",
      "actionTrigger": "試合中に即発動できる1行の行動トリガー（改行なし、無ければ null）",
      "ts": "元字幕の代表時刻（MM:SS または H:MM:SS、無ければ null）",
      "tags": ["Patch26.20", "JG", "JarvanIV", "vs_Poppy"]
    }
  ]
}`;

  // 指示文14: 知見分解は高品質・ロール誤認防止のため常にGemini APIを使用（Ollamaバイパス）
  const resText = await callGemini(prompt, {
    temperature: 0.2,
    maxOutputTokens: 6000,
    responseMimeType: 'application/json',
  });

  let rawJson: { insights?: any[] } = {};
  try {
    const cleaned = resText.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    rawJson = JSON.parse(cleaned);
  } catch (e) {
    const m = resText.match(/\{[\s\S]*\}/);
    if (m) {
      try { rawJson = JSON.parse(m[0]); } catch {}
    }
  }

  const rawInsights = Array.isArray(rawJson.insights) ? rawJson.insights : [];
  if (rawInsights.length === 0) {
    throw new Error('AIによるナレッジ分解結果が取得できませんでした');
  }

  // チャンピオンID正規化 ＆ 対面スワップ補正 ＆ 日本語名の付与
  const formatted: DecomposedInsight[] = [];
  for (const item of rawInsights) {
    let champId = 'Unknown';
    if (item.champion && item.champion !== 'Unknown') {
      const resolved = await resolveRosterChampion(item.champion);
      if (resolved) champId = resolved;
    }

    let enemyChampId: string | undefined = undefined;
    if (item.enemyChampion && item.enemyChampion !== 'Unknown' && item.enemyChampion !== 'null') {
      const resolvedEnemy = await resolveRosterChampion(item.enemyChampion);
      if (resolvedEnemy) enemyChampId = resolvedEnemy;
    }

    // 🛡️ フェイルセーフ補正:
    // タイトルが「〇〇への立ち回り」「〇〇対策」であり、AIが誤って敵チャンプを champion に設定している場合、
    // 親チャンプ（または本文から検出された自チャンプ）と自動スワップする
    const titleText = String(item.title || '');
    const contentText = String(item.content || '');
    const isCounterTitle = /(?:への立ち回り|対策|への対処|vs\s+)/i.test(titleText);

    if (isCounterTitle && resolvedParentChamp && champId !== resolvedParentChamp) {
      // 親チャンプがジャーヴァンIVなのに、分解知見の champion がポッピーになっているパターン
      const enemyCandidate = champId;
      champId = resolvedParentChamp;
      enemyChampId = enemyCandidate;
    } else if (!enemyChampId && isCounterTitle) {
      // enemyChampion が空だがタイトルから敵を検出できる場合
      const detected = await detectArticleMatchup({ title: titleText, content: contentText, champion: champId });
      if (detected.enemyChampion) {
        enemyChampId = detected.enemyChampion;
      }
    }

    const champNameJa = champId !== 'Unknown' ? await getChampionNameJa(champId) : undefined;
    const enemyNameJa = enemyChampId ? await getChampionNameJa(enemyChampId) : undefined;

    const lane: LaneKey = (['TOP', 'JG', 'MID', 'ADC', 'SUP', 'COMMON'].includes(item.targetLane)
      ? item.targetLane
      : 'COMMON') as LaneKey;

    const situationTag = typeof item.situationTag === 'string' && item.situationTag.trim() ? item.situationTag.trim() : null;
    const actionTrigger = typeof item.actionTrigger === 'string' && item.actionTrigger.trim() ? item.actionTrigger.trim().replace(/\r?\n/g, ' ') : null;
    const itemTs = typeof item.ts === 'string' && item.ts.trim() ? item.ts.trim() : null;
    const insightTitle = item.title || `${champNameJa || champId} 戦術知見`;
    const inheritedFacts = buildChildInheritedFacts(rawFacts, {
      champion: champId,
      enemyChampion: enemyChampId,
      title: insightTitle,
      actionTrigger,
      situationTag,
      ts: itemTs,
    });
    const fallbackTs = itemTs || inheritedFacts.find((f) => f.ts)?.ts || null;

    formatted.push({
      champion: champId,
      championNameJa: champNameJa,
      enemyChampion: enemyChampId,
      enemyChampionNameJa: enemyNameJa,
      lane,
      laneLabel: LANE_CONFIG[lane]?.label || lane,
      title: insightTitle,
      content: ensureInsightTimestampLink((item.content || '').trim(), article.source_url, fallbackTs),
      tags: Array.isArray(item.tags) ? item.tags : ['LoL攻略'],
      scope: item.scope === 'lane_general' ? 'lane_general' : 'champion_specific',
      situationTag,
      actionTrigger,
      ts: fallbackTs,
      inheritedFacts,
      selected: true,
    });
  }

  return formatted;
}

/**
 * 分解された知見群を Supabase の personal_knowledge テーブルへ保存し、
 * 各チャンピオン教本・対面DB・辞典項目・レーンガイドへ直接承認・統合する（2026-10-28改修）
 */
/** 保存された子知見の明細（SPEC 58 §3.7: 実行結果で中身を確認できるようにする） */
export interface SavedChildInsight {
  id: number;
  title: string;
  champion: string;
  championNameJa?: string;
  enemyChampion?: string;
  enemyChampionNameJa?: string;
  lane: string;
  content: string;
  length: number;
}

/** 品質ゲートで除外された子知見の明細（何が捨てられたかも見せる） */
export interface SkippedChildInsight {
  title: string;
  champion: string;
  championNameJa?: string;
  reason: string;
  length: number;
  excerpt: string;
}

export async function saveDecomposedInsights(
  sb: SupabaseClient,
  parentArticleId: number,
  insights: DecomposedInsight[],
  sourceUrl?: string | null,
  opts: { autoApprove?: boolean; extraTags?: string[] } = { autoApprove: true }
): Promise<{
  count: number;
  savedIds: number[];
  integratedChamps: string[];
  integratedMatchups: string[];
  skippedLowQuality: number;
  children: SavedChildInsight[];
  skippedChildren: SkippedChildInsight[];
}> {
  if (insights.length === 0) {
    return { count: 0, savedIds: [], integratedChamps: [], integratedMatchups: [], skippedLowQuality: 0, children: [], skippedChildren: [] };
  }

  const shouldApprove = opts.autoApprove !== false;

  // 0. 個別 Quality Gate（自動承認時は薄い一言言及を教本統合から除外）
  let filteredInsights = insights;
  let skippedLowQuality = 0;
  const skippedChildren: SkippedChildInsight[] = [];
  if (shouldApprove) {
    const passed: DecomposedInsight[] = [];
    for (const item of insights) {
      const q = evaluateDecomposedInsightQuality(item);
      if (q.eligible) {
        passed.push(item);
      } else {
        skippedLowQuality++;
        skippedChildren.push({
          title: item.title || '(無題)',
          champion: item.champion,
          championNameJa: item.championNameJa,
          reason: q.reason || 'low_quality',
          length: String(item.content || '').trim().length,
          excerpt: String(item.content || '').trim().slice(0, 100),
        });
        console.info(`[saveDecomposedInsights] 薄口知見をスキップ (${item.champion} / ${item.title}): ${q.reason}`);
      }
    }
    filteredInsights = passed;
  }

  if (filteredInsights.length === 0) {
    return { count: 0, savedIds: [], integratedChamps: [], integratedMatchups: [], skippedLowQuality, children: [], skippedChildren };
  }

  // 1. 事前重複チェック: DB既存タイトル ＆ バッチ内タイトルの一意化
  const candidateTitles = filteredInsights.map((i) => (i.title || '無題知見').trim());
  let existingTitles = new Set<string>();
  try {
    const { data: existingRows } = await sb
      .from('personal_knowledge')
      .select('title')
      .in('title', candidateTitles);
    if (existingRows) {
      existingTitles = new Set(existingRows.map((r: { title: string }) => r.title));
    }
  } catch (err) {
    console.warn('[saveDecomposedInsights] 既存タイトル取得警告:', err);
  }

  const usedTitles = new Set<string>();
  const uniqueInsights = filteredInsights.map((insight) => {
    const baseTitle = (insight.title || `${insight.championNameJa || insight.champion} 戦術知見`).trim();
    let currentTitle = baseTitle;

    // 既にDBに存在するか、同一バッチ内で重複している場合は連番を付与
    if (existingTitles.has(currentTitle) || usedTitles.has(currentTitle)) {
      let suffixNum = 2;
      while (existingTitles.has(`${baseTitle} (${suffixNum})`) || usedTitles.has(`${baseTitle} (${suffixNum})`)) {
        suffixNum++;
      }
      currentTitle = `${baseTitle} (${suffixNum})`;
    }
    usedTitles.add(currentTitle);

    return {
      ...insight,
      title: currentTitle,
    };
  });

  // 2. 万が一のユニーク制約エラー（23505 / personal_knowledge_title_key）防止用自動リトライ
  let savedRows: IntegrateArticle[] = [];
  let insertError: any = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    const records = uniqueInsights.map((insight, idx) => {
      let titleToUse = insight.title;
      if (attempt > 0) {
        titleToUse = `${insight.title} [#${parentArticleId}-${idx + 1}-${Date.now().toString(36).slice(-4)}]`;
        insight.title = titleToUse;
      }
      const tagsToUse = [...(insight.tags || []), ...(opts.extraTags || [])];
      if (insight.enemyChampion) {
        tagsToUse.push(`vs_${insight.enemyChampion}`);
      }
      if (shouldApprove) {
        tagsToUse.push('__INTEGRATED__');
      }

      return {
        title: titleToUse,
        content: insight.content,
        raw_content: insight.content,
        source_url: sourceUrl || null,
        genre: 'LoL攻略',
        tags: Array.from(new Set(tagsToUse)),
        champion: insight.champion === 'Unknown' ? 'Unknown' : insight.champion,
        parent_id: parentArticleId,
        is_atomic: true,
        review_status: shouldApprove ? 'approved' : 'pending',
        analysis_meta: {
          source: 'decomposed',
          parent_id: parentArticleId,
          situation_tag: insight.situationTag || null,
          action_trigger: insight.actionTrigger || null,
          facts: Array.isArray(insight.inheritedFacts) ? insight.inheritedFacts : [],
          facts_count: Array.isArray(insight.inheritedFacts) ? insight.inheritedFacts.length : 0,
        },
      };
    });

    const { data, error } = await sb
      .from('personal_knowledge')
      .insert(records)
      .select('id, title, content, raw_content, champion, tags, source_url');

    if (!error && data) {
      savedRows = data as IntegrateArticle[];
      insertError = null;
      break;
    }

    insertError = error;
    if (error?.message?.includes('personal_knowledge_title_key') || error?.code === '23505') {
      console.warn(`[saveDecomposedInsights] タイトル重複エラー検知、サフィックスを付与してリトライ (試行 ${attempt + 1}/3):`, error.message);
      continue;
    } else {
      break;
    }
  }

  if (insertError) {
    throw new Error(`分割知見の保存に失敗しました: ${insertError.message}`);
  }

  const savedIds = savedRows.map((r) => r.id);
  const integratedChamps: string[] = [];
  const integratedMatchups: string[] = [];

  // 直接承認・統合（autoApprove）の実行
  if (shouldApprove && savedRows.length > 0) {
    try {
      // 1. チャンピオン総合教本（matchup_sentinel & strategy）へ統合
      const champRes = await integrateArticles(sb, savedRows);
      if (champRes.champions?.length > 0) {
        integratedChamps.push(...champRes.champions);
      }

      // 2. ⚔️ 対面DB（matchup_sentinel の myChamp_vs_enemy 行）への自動直接統合
      for (let i = 0; i < uniqueInsights.length; i++) {
        const item = uniqueInsights[i];
        if (item.champion && item.champion !== 'Unknown' && item.enemyChampion) {
          try {
            const matchRes = await integrateMatchupArticle({
              myChampion: item.champion,
              enemyChampion: item.enemyChampion,
              title: item.title,
              content: item.content,
              lane: item.lane,
              sourceUrl,
            });
            if (matchRes.ok) {
              const label = `${item.champion} vs ${item.enemyChampion}`;
              integratedMatchups.push(label);
            }
          } catch (mErr) {
            console.warn(`[saveDecomposedInsights] 対面DB統合エラー (${item.champion} vs ${item.enemyChampion}):`, mErr);
          }
        }
      }
    } catch (intErr) {
      console.warn('[saveDecomposedInsights] 教本・対面DBへの直接統合処理で一部警告:', intErr);
    }
  }

  // 親記事のタグに __DECOMPOSED__, __SUPERSEDED__ をマークし、review_status を完了('approved')へ更新
  try {
    const { data: parent, error: fetchErr } = await sb
      .from('personal_knowledge')
      .select('tags')
      .eq('id', parentArticleId)
      .maybeSingle();

    if (fetchErr) {
      console.warn('[saveDecomposedInsights] 親記事タグ取得エラー:', fetchErr);
    }

    const parentTags = Array.isArray(parent?.tags) ? parent.tags : [];
    const newTags = Array.from(new Set([...parentTags, '__DECOMPOSED__', '__SUPERSEDED__']));
    const { error: updateErr } = await sb
      .from('personal_knowledge')
      .update({
        tags: newTags,
        review_status: 'approved',
      })
      .eq('id', parentArticleId);

    if (updateErr) {
      console.error('[saveDecomposedInsights] 親記事のステータス更新失敗:', updateErr);
    }
  } catch (err) {
    console.warn('[saveDecomposedInsights] 親記事タグ・ステータス更新スキップ:', err);
  }

  // 保存行と子知見をタイトルで対応付け、実行結果に中身を出せる明細にする（SPEC 58 §3.7）
  const savedIdByTitle = new Map(savedRows.map((r) => [r.title, r.id]));
  const children: SavedChildInsight[] = uniqueInsights.map((item) => ({
    id: savedIdByTitle.get(item.title) ?? 0,
    title: item.title,
    champion: item.champion,
    championNameJa: item.championNameJa,
    enemyChampion: item.enemyChampion,
    enemyChampionNameJa: item.enemyChampionNameJa,
    lane: item.lane,
    content: item.content,
    length: String(item.content || '').trim().length,
  }));

  return {
    count: savedIds.length,
    savedIds,
    integratedChamps: Array.from(new Set(integratedChamps)),
    integratedMatchups: Array.from(new Set(integratedMatchups)),
    skippedLowQuality,
    children,
    skippedChildren,
  };
}
