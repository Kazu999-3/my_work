/**
 * Discord導線短縮の基盤（ボタン + Modal）
 * - #はじめに パネルの「参加登録（IGN・希望レーン）」ボタンとModalペイロードを生成する
 * - 既存の introWatcher.js（手打ち監視）はフォールバックとして維持する
 */

export const ONBOARDING_BUTTON_CUSTOM_ID = 'onboarding_open_modal';
export const ONBOARDING_MODAL_CUSTOM_ID = 'onboarding_submit_modal';

const VALID_LANES = new Set(['TOP', 'JG', 'JUNGLE', 'MID', 'ADC', 'SUP', 'SUPPORT', 'FILL']);

/**
 * #はじめに チャンネル向けのボタンコンポーネントを生成する
 */
export function buildOnboardingEntryComponents() {
  return [
    {
      type: 1, // ActionRow
      components: [
        {
          type: 2, // Button
          style: 1, // Primary
          custom_id: ONBOARDING_BUTTON_CUSTOM_ID,
          label: 'Riot ID・希望レーンを登録',
        },
      ],
    },
  ];
}

/**
 * 参加登録 Modal ペイロードを生成する
 */
export function buildOnboardingModalPayload() {
  return {
    type: 9, // MODAL
    data: {
      custom_id: ONBOARDING_MODAL_CUSTOM_ID,
      title: 'KTM LoL部 参加登録',
      components: [
        {
          type: 1,
          components: [
            {
              type: 4, // TextInput
              custom_id: 'riot_id',
              label: 'Riot ID（例: Player#JP1）',
              style: 1, // Short
              min_length: 3,
              max_length: 40,
              placeholder: 'サモナー名#タグライン',
              required: true,
            },
          ],
        },
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: 'main_lane',
              label: '希望レーン（TOP / JG / MID / ADC / SUP）',
              style: 1,
              min_length: 2,
              max_length: 16,
              placeholder: 'JG',
              required: true,
            },
          ],
        },
      ],
    },
  };
}

/**
 * Modal 送信データを検証・正規化する
 */
export function parseOnboardingModalSubmission(fields) {
  const riotIdRaw = String(fields?.riot_id || '').trim();
  const laneRaw = String(fields?.main_lane || '').trim().toUpperCase();

  if (!riotIdRaw.includes('#')) {
    return {
      ok: false,
      error: 'Riot ID は「名前#タグ」（例: Player#JP1）の形式で入力してください。',
    };
  }

  const [gameName, tagLine] = riotIdRaw.split('#').map((s) => s.trim());
  if (!gameName || !tagLine) {
    return {
      ok: false,
      error: 'Riot ID の名前とタグの両方を入力してください。',
    };
  }

  const normalizedLane =
    laneRaw === 'JUNGLE' ? 'JG' : laneRaw === 'SUPPORT' ? 'SUP' : laneRaw;

  if (!VALID_LANES.has(laneRaw)) {
    return {
      ok: false,
      error: '希望レーンは TOP / JG / MID / ADC / SUP / FILL のいずれかを入力してください。',
    };
  }

  return {
    ok: true,
    riotId: `${gameName}#${tagLine}`,
    gameName,
    tagLine,
    mainLane: normalizedLane,
  };
}

/**
 * introWatcher フォールバック判定:
 * Modal登録済みのユーザーは手打ち監視の対象外とし、未登録ユーザーのみフォールバック対象にする。
 */
export function shouldFallbackToIntroWatcher(memberRecord) {
  if (!memberRecord) return true;
  if (memberRecord.onboarding_completed === true) return false;
  if (memberRecord.riot_id && memberRecord.main_lane) return false;
  return true;
}
