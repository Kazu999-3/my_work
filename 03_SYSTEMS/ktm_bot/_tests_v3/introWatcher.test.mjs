import test from 'node:test';
import assert from 'node:assert/strict';
import { hasIntroIdShape } from '../src/handlers/jobs/introWatcher.js';

test('hasIntroIdShape: 半角#・全角＃の両方で LoL ID 形式を検知できる', () => {
  assert.equal(hasIntroIdShape('・LoL ID: 怒髪天を貫く何処へ行く#ラージャン'), true);
  assert.equal(hasIntroIdShape('・LoL ID: くーりゃん＃JP1\n・最高ランク: ゴールド4'), true);
  assert.equal(hasIntroIdShape('くーりゃん ＃ 1234'), true);
});

test('hasIntroIdShape: タグ無し・雑談・非文字列は false を返す', () => {
  assert.equal(hasIntroIdShape('よろしくお願いします！'), false);
  assert.equal(hasIntroIdShape('・LoL ID: くーりゃん\n・最高ランク: シルバー'), false);
  assert.equal(hasIntroIdShape(''), false);
  assert.equal(hasIntroIdShape(null), false);
});
