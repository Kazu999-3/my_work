import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  KTM_RULE_CONSTANTS,
  KTM_RULE_COPY,
  buildKtmRuleCopy,
} from '../../../../shared/ktm_rules_copy.mjs';

const REPO_ROOT = path.resolve(process.cwd(), '..');

const TARGET_FILES = [
  'shared/ktm_rules_copy.mjs',
  '04_PORTAL/src/lib/onboardingProcessor.ts',
  '04_PORTAL/src/app/guide/tabs/GuideQuickStartTab.tsx',
  '04_PORTAL/src/app/guide/tabs/GuideRulesTab.tsx',
  '04_PORTAL/src/app/guide/tabs/GuidePortalTab.tsx',
  '04_PORTAL/src/app/guide/tabs/GuideBotTab.tsx',
  '04_PORTAL/src/app/player/PlayerSettingsPanel.tsx',
  '03_SYSTEMS/ktm_bot/src/ui/embeds.js',
  '03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js',
  '03_SYSTEMS/ktm_bot/src/handlers/jobs/periodicCards.js',
  '03_SYSTEMS/ktm_bot/src/handlers/buttons/periodicRecruit.js',
  '03_SYSTEMS/ktm_bot/src/handlers/commands.js',
  '03_SYSTEMS/ktm_bot/src/utils/recruitmentStatus.js',
];

const FORBIDDEN_PHRASES = [
  '希望者だけ',
  '希望した人だけ',
  'ペナルティなし',
  'ペナルティはありません',
  '全員出場',
  '同じくらいのランク同士',
  '同レベル同士',
];

// 正当な例外（過去仕様の明示や別機能固有の記述など）
const ALLOWED_EXCEPTIONS: Array<{ file: string; phrase: string; reason: string }> = [
  // 例: { file: '04_PORTAL/src/app/mentorship/MentorshipGuidelinesModal.tsx', phrase: 'ペナルティ等はありません', reason: 'メンターシップ円満解散固有の仕様' }
];

test('buildKtmRuleCopy: 定数を変更すると文面が自動で追随する', () => {
  const custom = buildKtmRuleCopy({
    ...KTM_RULE_CONSTANTS,
    TIER_BOUNDARY_MMR: 1600,
    LANE_PROTECT_MMR_DIFF: 250,
    DECISION_TIME_JST: '20:30',
    CAPACITY_PER_LOBBY: 12,
    ROTATION_THRESHOLD: 13,
  } as unknown as typeof KTM_RULE_CONSTANTS);

  assert.ok(custom.onboardingTierLines[0].includes('1600'));
  assert.ok(custom.onboardingTierLines[2].includes('250'));
  assert.ok(custom.periodicFooterText.includes('1600'));
  assert.ok(custom.guideDecision2000Summary.includes('20:30'));
  assert.ok(custom.guideParticipationTitle.includes('12人以上'));
  assert.ok(custom.guideParticipationTitle.includes('13人以上'));

  // デフォルト正本にも定数値が含まれていること
  assert.ok(KTM_RULE_COPY.periodicFooterText.includes(String(KTM_RULE_CONSTANTS.TIER_BOUNDARY_MMR)));
});

test('台帳対象ファイルに禁止表現が含まれていないこと', () => {
  const violations: string[] = [];

  for (const relPath of TARGET_FILES) {
    const absPath = path.join(REPO_ROOT, relPath);
    if (!fs.existsSync(absPath)) continue;
    const content = fs.readFileSync(absPath, 'utf-8');
    const lines = content.split(/\r?\n/);

    lines.forEach((line, idx) => {
      for (const phrase of FORBIDDEN_PHRASES) {
        if (!line.includes(phrase)) continue;
        const isAllowed = ALLOWED_EXCEPTIONS.some(
          (ex) => ex.file === relPath && ex.phrase === phrase
        );
        if (!isAllowed) {
          violations.push(`${relPath}:${idx + 1} に禁止表現「${phrase}」を検出: ${line.trim()}`);
        }
      }
    });
  }

  assert.deepEqual(violations, [], `禁止表現が検出されました:\n${violations.join('\n')}`);
});
