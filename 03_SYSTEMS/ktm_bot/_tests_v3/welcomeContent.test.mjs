import test from 'node:test';
import assert from 'node:assert/strict';
import { getWelcomeContent } from '../src/ui/embeds.js';

test('getWelcomeContent: 帯分け・繰り上げについての案内が週末定期カスタムの後ろに含まれ、2000文字以内である', () => {
  const content = getWelcomeContent();
  assert.ok(content.includes('### 🍀 帯分け・繰り上げについて'));
  assert.ok(content.includes('帯分けは内部MMR 1450 基準、初期設定は「人数不足時の繰り上げ可」です'));

  const customIdx = content.indexOf('### ⚔️ 週末定期カスタム');
  const goldIdx = content.indexOf('### 🍀 帯分け・繰り上げについて');
  const promiseIdx = content.indexOf('### 📜 お約束');

  assert.ok(customIdx !== -1 && goldIdx !== -1 && promiseIdx !== -1);
  assert.ok(customIdx < goldIdx && goldIdx < promiseIdx);
  assert.ok(content.length <= 2000, `Discord 2000文字上限超過: ${content.length}`);
});
