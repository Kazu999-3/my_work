import test from 'node:test';
import assert from 'node:assert/strict';
import { stripInvisibleChars, isNormalSrQueue, NORMAL_SR_QUEUE_IDS } from '../riot';

test('stripInvisibleChars - コピペ混入の不可視文字・BOM・前後空白を除去し通常文字は残す', () => {
  assert.equal(stripInvisibleChars('\u2066Veylith\u2069#\u2066Sae\u2069'), 'Veylith#Sae');
  assert.equal(stripInvisibleChars('\uFEFF\u200BKazurin\u200E '), 'Kazurin');
  assert.equal(stripInvisibleChars('  Kazu#4036\u200F  '), 'Kazu#4036');
  assert.equal(stripInvisibleChars('日本語名前#JP1'), '日本語名前#JP1');
});

test('isNormalSrQueue - サモナーズリフトのノーマル系キューIDのみ true を返す', () => {
  for (const id of NORMAL_SR_QUEUE_IDS) {
    assert.equal(isNormalSrQueue(id), true, `queueId=${id} は true`);
  }
  assert.equal(isNormalSrQueue(400), true);
  assert.equal(isNormalSrQueue(430), true);
  assert.equal(isNormalSrQueue(480), true);
  assert.equal(isNormalSrQueue(490), true);

  assert.equal(isNormalSrQueue(420), false); // ソロQ
  assert.equal(isNormalSrQueue(440), false); // フレックス
  assert.equal(isNormalSrQueue(450), false); // ARAM
  assert.equal(isNormalSrQueue(0), false);
  assert.equal(isNormalSrQueue(null), false);
  assert.equal(isNormalSrQueue(undefined), false);
});
