import type { SupabaseClient } from '@supabase/supabase-js';
import { callGeminiWithRetry } from './geminiClient';
import { callHybridLlm } from './ollamaClient';
import { getChampionNameJa } from './championRoster';
import { recordLibraryClaim } from './championFactClaims';

export const FACT_FIELDS = [
  { key: 'strengths', label: '強み' },
  { key: 'weaknesses', label: '弱み' },
  { key: 'power_spikes', label: 'パワースパイク' },
  { key: 'build_runes', label: 'ビルド分岐判断軸（Why & When）' },
  { key: 'pick_recommendation', label: 'ピック判断' },
] as const;

export const CUSTOM_FACT_FIELDS = [
  { key: 'core_combos', label: 'コアコンボ＆操作の極意' },
  { key: 'behind_playbook', label: '劣勢時の立て直し' },
] as const;

export type FactFieldKey = typeof FACT_FIELDS[number]['key'];
export type CustomFactFieldKey = typeof CUSTOM_FACT_FIELDS[number]['key'];

export interface FactFieldDiff {
  key: FactFieldKey;
  label: string;
  before: string;
  after: string;
  isChanged: boolean;
  addedSummary?: string;
}

export interface ChampionFactsMergePreview {
  champion: string;
  championNameJa: string;
  diffs: FactFieldDiff[];
  addedHighlights: string[];
  /** AI生成に失敗した理由。以前は addedHighlights に混ぜて「追記される知見」として表示していた(2026-10-06) */
  error?: string;
}

export interface ChampionFactsMergeResult {
  champion: string;
  success: boolean;
  updatedFields: string[];
  addedHighlights: string[];
  error?: string;
}

/** 既存の champion_facts から主要フィールド＋custom_fields を取得 */
async function getExistingFacts(sb: SupabaseClient, champion: string): Promise<{
  fields: Record<string, string>;
  customFields: Record<string, any>;
}> {
  const { data } = await sb
    .from('champion_facts')
    .select('champion, strengths, weaknesses, power_spikes, build_runes, pick_recommendation, custom_fields')
    .eq('champion', champion)
    .maybeSingle();

  const fields: Record<string, string> = {};
  for (const f of FACT_FIELDS) {
    fields[f.key] = String((data as any)?.[f.key] || '').trim();
  }
  const rawCustom = (data as any)?.custom_fields;
  const customFields: Record<string, any> =
    rawCustom && typeof rawCustom === 'object' && !Array.isArray(rawCustom)
      ? { ...rawCustom }
      : {};
  return { fields, customFields };
}

/** Gemini を呼び出して新記事から既存項目へ重複統合マージしたJSONを取得 */
async function generateMergedFactsJson(
  championNameJa: string,
  existingFacts: Record<string, string>,
  existingCustom: Record<string, any>,
  title: string,
  body: string
): Promise<{
  merged: Record<string, string>;
  mergedCustom: Record<CustomFactFieldKey, string>;
  added: string[];
}> {
  const currentText = [
    ...FACT_FIELDS.map((f) => `【${f.label}】\n${existingFacts[f.key] || '（未記入）'}`),
    ...CUSTOM_FACT_FIELDS.map((f) => {
      const val = existingCustom[f.key];
      const text = Array.isArray(val) ? val.join('\n') : String(val || '').trim();
      return `【${f.label}】\n${text || '（未記入）'}`;
    }),
  ].join('\n\n');

  const prompt = `あなたはLeague of Legendsのトップアナリストです。「${championNameJa}」のチャンピオン辞典の要点項目を、最新の攻略記事の内容から研ぎ澄ませて更新・マージしてください。

【現在の辞典】
${currentText}

【新しい記事: ${title || '無題'}】
${String(body).slice(0, 15000)}

【マージ方針（重要・2027年基準）】:
1. **重複の統合とスリム化**:
   - 既存と新しい記事で同じ意味の記述は**1本に統合**し、同じ強み・弱みの言い換えを延々と積み上げないでください。
   - 各項目は**最大3〜5箇条書き**を目安に、具体的な物理トリガー（秒数・HP%・スキルキー・コア完成）と理由（Why & When）だけを残してください。抽象論（「意識することが大切」等）は削除してください。
2. **ビルド項目の純化**:
   - \`build_runes\` は固定アイテムの羅列ではなく、「いつ2コア目やブーツを変えるか（対AP/対タンク/優勢時メジャイ等）」の**分岐判断軸（Why & When）**に絞ってください。
3. **新設2項目の抽出**:
   - \`core_combos\`: 代表的なスキル操作順・キャンセル・判定仕様（例: \`Flash > AA > E\`）。記事に言及がなければ既存を維持。
   - \`behind_playbook\`: 序盤に崩れた・腐った時の割り切りと立て直し手順。記事に言及がなければ既存を維持。
4. **新規情報が無い項目の不変性**:
   - 記事の中に該当する新情報が無い項目は、既存テキストを**そのまま**返してください。

必ず以下のJSON形式のみを出力してください（Markdownコードブロックは不要）:
{
  "strengths": "...",
  "weaknesses": "...",
  "power_spikes": "...",
  "build_runes": "...",
  "pick_recommendation": "...",
  "core_combos": "...",
  "behind_playbook": "...",
  "added": ["今回更新・統合した具体的な重要知見を1〜5項目"]
}`;

  const raw = await callHybridLlm(prompt, {
    temperature: 0.2,
    maxOutputTokens: 4000,
    responseMimeType: 'application/json',
  });
  let cleaned = (raw || '').trim().replace(/^```[a-z]*\n?/, '').replace(/```$/, '').trim();
  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('AI出力のJSON解析に失敗しました');

  const parsed = JSON.parse(cleaned.slice(s, e + 1));
  const merged: Record<string, string> = {};
  for (const f of FACT_FIELDS) {
    const val = parsed[f.key];
    merged[f.key] = typeof val === 'string' && val.trim() ? val.trim() : existingFacts[f.key];
  }
  const mergedCustom = {} as Record<CustomFactFieldKey, string>;
  for (const cf of CUSTOM_FACT_FIELDS) {
    const prev = existingCustom[cf.key];
    const prevText = Array.isArray(prev) ? prev.join('\n') : String(prev || '').trim();
    const val = parsed[cf.key];
    mergedCustom[cf.key] = typeof val === 'string' && val.trim() ? val.trim() : prevText;
  }
  const added = Array.isArray(parsed.added) ? parsed.added.map(String) : [];

  return { merged, mergedCustom, added };
}

/** 項目マージのプレビュー（DB書き込みなし） */
export async function previewChampionFactsMerge(
  sb: SupabaseClient,
  champion: string,
  title: string,
  body: string
): Promise<ChampionFactsMergePreview> {
  const champNameJa = await getChampionNameJa(champion);
  const { fields: existing, customFields: existingCustom } = await getExistingFacts(sb, champion);

  try {
    const { merged, added } = await generateMergedFactsJson(champNameJa, existing, existingCustom, title, body);
    const diffs: FactFieldDiff[] = FACT_FIELDS.map((f) => {
      const before = existing[f.key] || '';
      const after = merged[f.key] || before;
      const isChanged = before.trim() !== after.trim();
      return {
        key: f.key,
        label: f.label,
        before,
        after,
        isChanged,
      };
    });

    return {
      champion,
      championNameJa: champNameJa,
      diffs,
      addedHighlights: added,
    };
  } catch (e: any) {
    console.warn(`[championFactsMerge] プレビュー生成失敗 (${champion}):`, e.message);
    // フォールバック: 既存をそのまま返す
    return {
      champion,
      championNameJa: champNameJa,
      diffs: FACT_FIELDS.map((f) => ({
        key: f.key,
        label: f.label,
        before: existing[f.key] || '',
        after: existing[f.key] || '',
        isChanged: false,
      })),
      addedHighlights: [],
      error: e.message || String(e),
    };
  }
}

/** 実際に champion_facts をマージ更新し、knowledge_revisions に履歴を保存する */
export async function executeChampionFactsMerge(
  sb: SupabaseClient,
  champion: string,
  title: string,
  body: string,
  articleId?: number | null,
  overrideFacts?: Partial<Record<FactFieldKey, string>>
): Promise<ChampionFactsMergeResult> {
  const champNameJa = await getChampionNameJa(champion);
  const { fields: existing, customFields: existingCustom } = await getExistingFacts(sb, champion);

  try {
    let merged: Record<string, string> = {};
    let mergedCustom: Record<CustomFactFieldKey, string> | null = null;
    let added: string[] = [];

    if (overrideFacts && Object.keys(overrideFacts).length > 0) {
      // ユーザーがプレビュー画面で修正した文面があればそれを採用
      merged = { ...existing, ...overrideFacts };
    } else {
      const res = await generateMergedFactsJson(champNameJa, existing, existingCustom, title, body);
      merged = res.merged;
      mergedCustom = res.mergedCustom;
      added = res.added;
    }

    const nextCustomFields: Record<string, any> = { ...existingCustom };
    if (mergedCustom) {
      for (const cf of CUSTOM_FACT_FIELDS) {
        if (mergedCustom[cf.key]) {
          nextCustomFields[cf.key] = mergedCustom[cf.key];
        }
      }
    }

    const payload: Record<string, any> = {
      champion,
      updated_at: new Date().toISOString(),
      auto_updated_at: new Date().toISOString(),
      source_summary: `記事統合 (${title})`,
      ...(Object.keys(nextCustomFields).length > 0 ? { custom_fields: nextCustomFields } : {}),
    };

    const updatedFields: string[] = [];

    for (const f of FACT_FIELDS) {
      const afterVal = merged[f.key]?.trim() || '';
      const beforeVal = existing[f.key]?.trim() || '';
      payload[f.key] = afterVal || beforeVal;

      if (afterVal && afterVal !== beforeVal) {
        updatedFields.push(f.key);
      }
    }

    // 1. champion_facts テーブルを upsert
    const { error: upErr } = await sb
      .from('champion_facts')
      .upsert(payload, { onConflict: 'champion' });
    if (upErr) throw upErr;

    // 2. 変更があった項目ごとに knowledge_revisions に履歴を記録
    for (const fieldKey of updatedFields) {
      try {
        await sb.from('knowledge_revisions').insert({
          target_type: 'champion_fact',
          target_key: champion,
          field: fieldKey,
          before_text: existing[fieldKey] || null,
          after_text: payload[fieldKey],
          source_title: title,
          source_id: articleId ? String(articleId) : null,
        });
      } catch (revErr) {
        console.warn(`[championFactsMerge] 履歴記録失敗 (${fieldKey}):`, revErr);
      }
      // 足された部分を出典付きで champion_fact_claims にも残す（2026-10-07）
      await recordLibraryClaim(sb, {
        champion,
        field: fieldKey,
        before: existing[fieldKey] || null,
        after: payload[fieldKey],
        articleId: articleId ?? null,
        sourceTitle: title,
      });
    }

    return {
      champion,
      success: true,
      updatedFields,
      addedHighlights: added,
    };
  } catch (err: any) {
    console.error(`[championFactsMerge] マージ実行失敗 (${champion}):`, err);
    return {
      champion,
      success: false,
      updatedFields: [],
      addedHighlights: [],
      error: err?.message || String(err),
    };
  }
}
