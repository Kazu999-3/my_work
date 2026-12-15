import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIntroMessage } from '../onboardingProcessor';

test('parseIntroMessage: 全角＃を含む LoL ID を半角#に正規化して抽出できる', () => {
  const content = [
    '・LoL ID: くーりゃん＃JP1',
    '・最高ランク: ゴールド2',
    '・得意なレーン2つ: mid、sup',
    '・カスタムNGレーン（2つまで）: jg',
  ].join('\n');

  const parsed = parseIntroMessage(content);
  assert.ok(parsed);
  assert.equal(parsed.ign, 'くーりゃん#JP1');
  assert.equal(parsed.gameName, 'くーりゃん');
  assert.equal(parsed.tagLine, 'JP1');
  assert.equal(parsed.mainLane, 'MID');
  assert.equal(parsed.subLane, 'SUP');
  assert.equal(parsed.ngLane1, 'JG');
  assert.equal(parsed.rawSelfIntro, content);
});

test('parseIntroMessage: 1番・2番得意なレーンが別行のテンプレートでも両方抽出できる', () => {
  const content = [
    '・LoL ID: 怒髪天を貫く何処へ行く#ラージャン',
    '・最高ランク:ブロンズ4',
    '・１番得意なレーン:adc',
    '・２番得意なレーン:top',
    '・カスタムNGレーン（2つまで）:Jg',
  ].join('\n');

  const parsed = parseIntroMessage(content);
  assert.ok(parsed);
  assert.equal(parsed.ign, '怒髪天を貫く何処へ行く#ラージャン');
  assert.equal(parsed.mainLane, 'ADC');
  assert.equal(parsed.subLane, 'TOP');
  assert.equal(parsed.ngLane1, 'JG');
});

test('parseIntroMessage: LoL ID（#タグ）が無い場合は null を返す', () => {
  assert.equal(parseIntroMessage('はじめまして！よろしくお願いします！'), null);
  assert.equal(parseIntroMessage('・LoL ID: タグなしプレイヤー'), null);
});
