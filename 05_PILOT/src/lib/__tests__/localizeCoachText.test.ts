import test from 'node:test';
import assert from 'node:assert/strict';
import { localizeCoachText } from '../localizeCoachText';

test('localizeCoachText: 英語指標・ランク表記・チャンピオン名を日本語化する', () => {
  const input =
    'キル関与率: 現在 43%（Emerald IV平均 51.5%）。Vision/minを上げてControl Wardを購入し、Gwen・Sylas・Elise・Jinx・Zeriに対処しよう。';
  const out = localizeCoachText(input);
  assert.ok(out.includes('エメラルドIV平均'), out);
  assert.ok(out.includes('視界スコア/分'), out);
  assert.ok(out.includes('コントロールワード'), out);
  assert.ok(out.includes('グウェン'), out);
  assert.ok(out.includes('サイラス'), out);
  assert.ok(out.includes('エリス'), out);
  assert.ok(out.includes('ジンクス'), out);
  assert.ok(out.includes('ゼリ'), out);
  assert.equal(out.includes('Emerald IV'), false);
  assert.equal(out.includes('Vision/min'), false);
  assert.equal(out.includes('Control Ward'), false);
});

test('localizeCoachText: URL内部の英語文字列は破壊しない', () => {
  const input = '詳細は https://example.com/Elise/Gwen/ControlWard を参照（Elise対策）。';
  const out = localizeCoachText(input);
  assert.ok(out.includes('https://example.com/Elise/Gwen/ControlWard'), out);
  assert.ok(out.includes('（エリス対策）'), out);
});
