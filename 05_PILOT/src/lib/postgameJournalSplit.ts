/**
 * 試合後の感想メモ → AI自動分割＆ノウハウ吸収 純粋ロジック
 * - 自由記述の感想を「対面メモ / 自チャンプ知見 / レーン・マクロ論 / 次戦意識ルール」の4カテゴリへ分割・正規化する。
 */

export type JournalKnowledgeCategory = 'matchup' | 'champion' | 'macro' | 'next_rule';

export interface SplitJournalItem {
  id: string;
  category: JournalKnowledgeCategory;
  title: string;
  content: string;
  champion: string;
  enemyChampion: string;
  lane: 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP' | 'COMMON';
  tags: string[];
  selected: boolean;
}

export const JOURNAL_CATEGORY_META: Record<
  JournalKnowledgeCategory,
  { label: string; destLabel: string; badgeClass: string }
> = {
  matchup: {
    label: '対面対策メモ',
    destLabel: '対面DB（matchup_sentinel）へ追記',
    badgeClass: 'bg-rose-500/20 text-rose-200 border-rose-500/50',
  },
  champion: {
    label: '自チャンプ知見',
    destLabel: '攻略ライブラリ（承認済）へ登録',
    badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-500/50',
  },
  macro: {
    label: 'レーン・マクロ論',
    destLabel: '攻略ライブラリ（共通/レーン）へ登録',
    badgeClass: 'bg-sky-500/20 text-sky-200 border-sky-500/50',
  },
  next_rule: {
    label: '次戦の意識ルール',
    destLabel: '次戦HUD（開幕90秒カード）へ設定',
    badgeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50',
  },
};

const VALID_LANES = new Set(['TOP', 'JG', 'MID', 'ADC', 'SUP', 'COMMON']);

export function normalizeJournalLane(raw?: string | null): SplitJournalItem['lane'] {
  const up = String(raw || '').trim().toUpperCase();
  if (up === 'JUNGLE' || up === 'JG') return 'JG';
  if (up === 'MIDDLE' || up === 'MID') return 'MID';
  if (up === 'BOTTOM' || up === 'BOT' || up === 'ADC') return 'ADC';
  if (up === 'SUPPORT' || up === 'UTILITY' || up === 'SUP') return 'SUP';
  if (up === 'TOP') return 'TOP';
  return VALID_LANES.has(up) ? (up as SplitJournalItem['lane']) : 'COMMON';
}

export function buildJournalSplitPrompt(params: {
  memo: string;
  myChampion?: string | null;
  enemyChampion?: string | null;
  lane?: string | null;
}): string {
  const ctxLines = [
    params.myChampion ? `- 自チャンピオン: ${params.myChampion}` : null,
    params.enemyChampion ? `- 対面チャンピオン: ${params.enemyChampion}` : null,
    params.lane ? `- レーン: ${normalizeJournalLane(params.lane)}` : null,
  ].filter(Boolean);

  return `あなたは League of Legends の戦術ナレッジ編集長です。
プレイヤーが試合直後に書いた感想・反省メモを読み、再利用できる具体的なノウハウ単位に分割し、JSON配列で出力してください。

【試合コンテキスト】
${ctxLines.length > 0 ? ctxLines.join('\n') : '- 未指定（本文から推測してください）'}

【分割カテゴリ（必ず以下の4つのいずれか）】
- "matchup": 特定の自チャンプ vs 対面チャンプに関する立ち回り・警戒・有利不利（champion と enemyChampion を両方埋める）
- "champion": 自チャンプ固有のスキル回し・パワースパイク・ビルド・クリア手順（champion を埋める）
- "macro": レーン共通・JGルート・視界・オブジェクト・集団戦などの汎用マクロ論
- "next_rule": 次の試合ですぐ意識すべき短い行動ルール（1〜2文、60字以内目安。最大1件）

【ルール】
1. 元の感想に書かれていない事実や数値を勝手に捏造しないこと。
2. 抽象的な精神論（「気をつける」「頑張る」）は具体的な行動条件（「〇〇の時は△△する」）へ言い換えること。
3. 最大6件までに絞り、重複しない粒度にまとめること。
4. 出力は JSON 配列のみ（マークダウン説明文不要）。スキーマ:
[
  {
    "category": "matchup" | "champion" | "macro" | "next_rule",
    "title": "短い見出し（25字以内）",
    "content": "再利用できる具体的なノウハウ本文",
    "champion": "英語IDまたは空文字",
    "enemyChampion": "英語IDまたは空文字",
    "lane": "TOP" | "JG" | "MID" | "ADC" | "SUP" | "COMMON",
    "tags": ["タグ1", "タグ2"]
  }
]

【プレイヤーの試合後メモ】
${params.memo.trim()}`;
}

/**
 * Geminiの応答テキストから SplitJournalItem[] を頑丈に抽出・正規化する純粋関数。
 */
export function parseJournalSplitResponse(
  rawText: string,
  defaults: { myChampion?: string | null; enemyChampion?: string | null; lane?: string | null } = {}
): SplitJournalItem[] {
  const cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();

  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  const validCats = new Set<JournalKnowledgeCategory>(['matchup', 'champion', 'macro', 'next_rule']);
  const defaultLane = normalizeJournalLane(defaults.lane);
  const defaultChamp = String(defaults.myChampion || '').trim();
  const defaultEnemy = String(defaults.enemyChampion || '').trim();

  const items: SplitJournalItem[] = [];
  for (let i = 0; i < parsed.length && items.length < 8; i++) {
    const row = parsed[i] as Record<string, unknown> | null;
    if (!row || typeof row !== 'object') continue;
    const rawCat = String(row.category || '').trim() as JournalKnowledgeCategory;
    const category: JournalKnowledgeCategory = validCats.has(rawCat) ? rawCat : 'macro';
    const content = String(row.content || '').trim();
    if (!content) continue;
    const title = String(row.title || '').trim() || content.slice(0, 24);
    const champion = String(row.champion || '').trim() || (category === 'matchup' || category === 'champion' ? defaultChamp : '');
    const enemyChampion = String(row.enemyChampion || '').trim() || (category === 'matchup' ? defaultEnemy : '');
    const lane = row.lane ? normalizeJournalLane(String(row.lane)) : defaultLane;
    const tags = Array.isArray(row.tags)
      ? row.tags.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 5)
      : [];

    items.push({
      id: `journal_${i + 1}`,
      category,
      title: title.slice(0, 60),
      content,
      champion,
      enemyChampion,
      lane,
      tags,
      selected: true,
    });
  }

  return items;
}
