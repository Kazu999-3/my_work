import type { SupabaseClient } from '@supabase/supabase-js';
import { callGemini } from './geminiClient';

export interface BlueprintPhase {
  phase: string;
  title: string;
  action: string;
  win_trigger: string;
  badge: string;
}

export interface BlueprintSynthInput {
  myChamp: string;
  enemyChamp: string;
  lane: string;
  currentPatch: string;
  matchupMemo: string | null;
  globalGuide: string | null;
  weaknesses: string | null;
  clearTimes: { my: number | null; enemy: number | null };
  mySpike: string | null;
  enemySpike: string | null;
}

const VALID_PHASE_ARRAY = (arr: unknown): arr is BlueprintPhase[] =>
  Array.isArray(arr) &&
  arr.length === 3 &&
  arr.every(
    (p) =>
      p &&
      typeof p === 'object' &&
      typeof (p as any).phase === 'string' &&
      typeof (p as any).title === 'string' &&
      typeof (p as any).action === 'string' &&
      typeof (p as any).win_trigger === 'string',
  );

/**
 * 2026年最新メタ準拠のレーン別フォールバック（旧リーシュ前提文言を撤去）。
 */
export function getModernFallbackPhasesByLane(lane: string): BlueprintPhase[] {
  const currentLane = (lane || 'JUNGLE').toUpperCase();
  if (currentLane === 'JUNGLE') {
    return [
      {
        phase: 'Phase 1 (Lv1〜3)',
        title: '単独1:28開始・最速Lv3〜4フルクリア',
        action: 'リーシュ不要で1:28に単独スタートし、敵JGの開始サイドを視界・レーナー出遅れから特定しつつ効率よくキャンプを消化する。',
        win_trigger: '02:55スカトル湧き前に主導権あるサイドへ到達',
        badge: '周回 🌲',
      },
      {
        phase: 'Phase 2 (Lv4〜8)',
        title: '02:55スカトル ＆ 初手ガンク/逆サイド交換',
        action: '02:55スカトルと05:00ドラゴン/08:00グラブに合わせ、味方ウェーブが押し込めるサイドで人数有利を作るか逆サイドの敵キャンプを奪う。',
        win_trigger: '初動オブジェクト確保または敵JGとのCS/Lv先行',
        badge: '制圧 ⚡',
      },
      {
        phase: 'Phase 3 (Lv9〜)',
        title: '1コア完成スパイクからの集団戦・オブジェクト掌握',
        action: '1コア完成直後のピークを活かし、ドラゴン・ヘラルド(15:00)・バロン(20:00)の60秒前にリコールして視界と先手位置を取る。',
        win_trigger: '重要オブジェクト獲得と集団戦での役割遂行',
        badge: '掌握 👑',
      },
    ];
  }

  if (currentLane === 'TOP') {
    return [
      {
        phase: 'Phase 1 (Lv1〜2)',
        title: '無理なトレードを避けウェーブ主導権を見極める',
        action: 'Lv1の相性差を確認し、不利ならCSを数体捨てて手前で受ける。有利なら前衛3体からLv2先行を狙う。',
        win_trigger: '自タワー手前で安全にLv3到達またはLv2先行トレード成功',
        badge: '忍耐 🛡️',
      },
      {
        phase: 'Phase 2 (Lv3〜5)',
        title: '敵主要スキルのCD中にショートトレード',
        action: '敵が主力スキルを外した瞬間を見逃さず、スキル1セットを叩き込んで即座に離脱。03:15前後の敵JGガンクを警戒する。',
        win_trigger: '敵のHPを削りリコールまたはFlashを強要',
        badge: '好機 ⚔️',
      },
      {
        phase: 'Phase 3 (Lv6〜)',
        title: 'パワースパイクからオールイン ＆ サイド牽引',
        action: 'Ult習得に合わせてオールインでソロキルを狙い、ミニオンを押し込んでタワープレートとグラブ合流権を確保する。',
        win_trigger: 'タワー主導権の確立またはソロキル獲得',
        badge: '破壊 👑',
      },
    ];
  }

  if (currentLane === 'MID') {
    return [
      {
        phase: 'Phase 1 (Lv1〜2)',
        title: 'スキル射程を活かしてLv2先行プッシュ',
        action: 'ミニオンと敵チャンプを巻き込むスキル配置でウェーブ主導権を奪取。横ステップで敵のハラスを回避する。',
        win_trigger: '敵にCSを取らせず先手合流権を確保',
        badge: '主導権 ⚡',
      },
      {
        phase: 'Phase 2 (Lv3〜5)',
        title: 'ラプター側視界確保 ＆ カウンターハラス',
        action: '敵JGの02:55〜03:30奇襲をケアするワードを置き、敵MIDがスキルを使った直後の隙を狙ってHPを削る。',
        win_trigger: '味方JGのスカトル・グラブ戦へ先手合流',
        badge: '制圧 🎯',
      },
      {
        phase: 'Phase 3 (Lv6〜)',
        title: 'バーストコンボでキルライン形成 ＆ ロテート',
        action: 'Ultを絡めたフルコンボで主導権を握り、プッシュターンでドラゴン・グラブ集団戦へ一番槍で合流する。',
        win_trigger: 'オブジェクト集団戦勝利とミッド1stタワー破壊',
        badge: '勝利 👑',
      },
    ];
  }

  return [
    {
      phase: 'Phase 1 (Lv1〜2)',
      title: '第2ウェーブ前衛3体でのLv2先行争い',
      action: '第1ウェーブを素早く削り、第2ウェーブ前衛3体で最速Lv2を取って前進トレードを仕掛ける。',
      win_trigger: '敵デュオの体力を削りサモナースペルを吐かせる',
      badge: '先制 ⚡',
    },
    {
      phase: 'Phase 2 (Lv3〜5)',
      title: 'リバー視界管理 ＆ 敵JGガンクの徹底回避',
      action: '02:55〜03:30の敵JG初期ガンクを警戒し、リバーの視界を維持して無理な深追いを避ける。',
      win_trigger: '被ガンク死ゼロで安定したファームと素材購入',
      badge: '警戒 🛡️',
    },
    {
      phase: 'Phase 3 (Lv6〜)',
      title: 'ボットタワー破壊からミッドスワップ',
      action: 'Ult習得のオールインまたは味方JGのガンクに合わせて主導権を奪い、ドラゴン確保後にミッドへスワップする。',
      win_trigger: 'ドラゴン確保 ＋ 1stタワー破壊で試合テンポ掌握',
      badge: '制圧 👑',
    },
  ];
}

/**
 * 教本・対面メモ・パワースパイク・クリア速度差から、その対面専用の3フェーズ設計図を合成＆キャッシュする。
 */
export async function synthesizeMatchupBlueprint(
  sb: SupabaseClient | null,
  input: BlueprintSynthInput,
): Promise<{ phases: BlueprintPhase[]; isGeneric: boolean; cached: boolean }> {
  const cacheKey = `blueprint_cache:${input.myChamp}_${input.enemyChamp}_${input.lane}`;

  if (sb) {
    try {
      const { data: cacheRow } = await sb
        .from('ktm_settings')
        .select('value')
        .eq('key', cacheKey)
        .maybeSingle();
      const val = cacheRow?.value;
      if (val && val.patch === input.currentPatch && VALID_PHASE_ARRAY(val.phases)) {
        return { phases: val.phases, isGeneric: false, cached: true };
      }
    } catch {}
  }

  const hasEnoughIntel = Boolean(
    input.matchupMemo || input.globalGuide || input.mySpike || input.enemySpike || input.clearTimes.my,
  );
  if (!hasEnoughIntel) {
    return { phases: getModernFallbackPhasesByLane(input.lane), isGeneric: true, cached: false };
  }

  const clearLine =
    input.clearTimes.my || input.clearTimes.enemy
      ? `フルクリア参考: 自=${input.clearTimes.my ? `${input.clearTimes.my}秒` : '不明'} / 敵=${input.clearTimes.enemy ? `${input.clearTimes.enemy}秒` : '不明'}`
      : '';

  const prompt = `あなたはLoLのプロコーチです。以下の実戦データに基づき、「${input.myChamp} vs ${input.enemyChamp} (${input.lane})」専用の3フェーズ試合前設計図をJSONで作成してください。

【参照データ (Patch ${input.currentPatch})】
${clearLine}
${input.mySpike ? `自チャンプ強み時間帯:\n${input.mySpike}` : ''}
${input.enemySpike ? `敵チャンプ強み時間帯:\n${input.enemySpike}` : ''}
${input.weaknesses ? `自チャンプ注意点:\n${input.weaknesses.slice(0, 400)}` : ''}
${input.matchupMemo ? `対面特化メモ:\n${input.matchupMemo.slice(0, 900)}` : ''}
${input.globalGuide ? `統合教本抜粋:\n${input.globalGuide.slice(0, 700)}` : ''}

【厳守ルール】
- 2026年最新メタ前提（JGはリーシュ不要で1:28単独開始・02:55スカトル・05:00ドラゴン・08:00グラブ）。
- 抽象論（「意識する」「状況に応じて」）は禁止。具体的なスキル名・秒数・レベル差を書くこと。
- 以下のJSON形式のみ出力:
{
  "phases": [
    { "phase": "Phase 1 (Lv1〜3)", "title": "25字以内の見出し", "action": "具体的行動と理由(90字以内)", "win_trigger": "達成条件(35字以内)", "badge": "忍耐 🛡️ または 主導権 ⚡ 等" },
    { "phase": "Phase 2 (Lv4〜8)", "title": "25字以内の見出し", "action": "具体的行動と理由(90字以内)", "win_trigger": "達成条件(35字以内)", "badge": "制圧 🎯 または 好機 ⚔️ 等" },
    { "phase": "Phase 3 (Lv9〜)", "title": "25字以内の見出し", "action": "具体的行動と理由(90字以内)", "win_trigger": "達成条件(35字以内)", "badge": "掌握 👑 等" }
  ]
}`;

  try {
    const resText = await callGemini(prompt, {
      model: 'gemini-3.5-flash',
      temperature: 0.2,
      maxOutputTokens: 1500,
      responseMimeType: 'application/json',
      timeoutMs: 25000,
    });
    const cleaned = resText.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    if (VALID_PHASE_ARRAY(parsed?.phases)) {
      if (sb) {
        void Promise.resolve(
          sb
            .from('ktm_settings')
            .upsert(
              {
                key: cacheKey,
                value: { patch: input.currentPatch, phases: parsed.phases },
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'key' },
            ),
        ).catch(() => {});
      }
      return { phases: parsed.phases, isGeneric: false, cached: false };
    }
  } catch (e) {
    console.warn('[matchupBlueprintSynthesizer] 動的合成失敗のためフォールバック:', e);
  }

  return { phases: getModernFallbackPhasesByLane(input.lane), isGeneric: true, cached: false };
}
