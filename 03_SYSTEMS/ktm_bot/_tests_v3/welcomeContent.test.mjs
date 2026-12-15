import test from 'node:test';
import assert from 'node:assert/strict';
import { getWelcomeContent } from '../src/ui/embeds.js';

test('getWelcomeContent: ゴールド以下の方への案内が週末定期カスタムの後ろに含まれ、2000文字以内である', () => {
  const content = getWelcomeContent();
  assert.ok(content.includes('### 🍀 ゴールド以下の方へ'));
  assert.ok(content.includes('上の帯への繰り上げは希望した人だけです。「自分の帯のみ」設定なら繰り上げされません'));

  const customIdx = content.indexOf('### ⚔️ 週末定期カスタム');
  const goldIdx = content.indexOf('### 🍀 ゴールド以下の方へ');
  const promiseIdx = content.indexOf('### 📜 お約束');

  assert.ok(customIdx !== -1 && goldIdx !== -1 && promiseIdx !== -1);
  assert.ok(customIdx < goldIdx && goldIdx < promiseIdx);
  assert.ok(content.length <= 2000, `Discord 2000文字上限超過: ${content.length}`);
});
