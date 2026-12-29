import test from 'node:test';
import assert from 'node:assert/strict';
import { getWelcomeContent } from '../src/ui/embeds.js';

test('getWelcomeContent: 最初の手順・週末カスタム・MMR帯分けと繰り上げ・お約束が簡潔に収まっている', () => {
  const content = getWelcomeContent();
  assert.ok(content.includes('**🚀 最初にやること**'));
  assert.ok(content.includes('**⚔️ 週末カスタム（土日 21:00〜）**'));
  assert.ok(content.includes('内部MMR 1450基準で帯分け'));
  assert.ok(content.includes('初期設定は「人数不足時の繰り上げ可」'));
  assert.ok(content.includes('**📜 お約束**'));
  assert.ok(!content.includes('心地よい熱狂'), '冒頭ポエムが除去されていること');

  const firstIdx = content.indexOf('**🚀 最初にやること**');
  const customIdx = content.indexOf('**⚔️ 週末カスタム');
  const promiseIdx = content.indexOf('**📜 お約束**');

  assert.ok(firstIdx !== -1 && customIdx !== -1 && promiseIdx !== -1);
  assert.ok(firstIdx < customIdx && customIdx < promiseIdx);
  assert.ok(content.length <= 400, `簡潔さ上限(400文字)を超過: ${content.length}`);
});
