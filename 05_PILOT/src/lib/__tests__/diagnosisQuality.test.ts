import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { winRateInterval, overallAdequacy, championAdequacy, intervalLabel } from '../diagnosisQuality';

describe('diagnosisQuality', () => {
  it('100戦49勝は区間が50%を跨ぎ断定できない', () => {
    const iv = winRateInterval(100, 49);
    assert.equal(iv.winRate, 49);
    assert.equal(iv.inconclusive, true);
    assert.ok(iv.ciLow !== null && iv.ciLow < 50);
    assert.ok(iv.ciHigh !== null && iv.ciHigh > 50);
  });

  it('100戦65勝は断定できる', () => {
    const iv = winRateInterval(100, 65);
    assert.equal(iv.inconclusive, false);
  });

  it('0戦はデータなし', () => {
    assert.equal(intervalLabel(winRateInterval(0, 0)), 'データなし');
  });

  it('全体50戦未満は参考値と残り試合数を出す', () => {
    const a = overallAdequacy(25);
    assert.equal(a.adequate, false);
    assert.equal(a.remaining, 25);
    assert.match(a.label, /あと25戦/);
  });

  it('全体100戦は診断成立', () => {
    assert.equal(overallAdequacy(100).adequate, true);
  });

  it('チャンピオン20戦未満は参考値', () => {
    assert.match(championAdequacy(11).label, /参考値/);
    assert.equal(championAdequacy(20).adequate, true);
  });
});
