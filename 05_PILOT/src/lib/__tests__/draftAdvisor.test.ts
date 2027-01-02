import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeTeamComposition,
  resolvePoolForRole,
  buildDraftRecommendations,
} from '../draftAdvisor';

test('analyzeTeamComposition - AD偏り・前衛不足・待機中を判定する', () => {
  const empty = analyzeTeamComposition([]);
  assert.equal(empty.summary, 'ピック情報待機中');
  assert.equal(empty.warnings.length, 0);

  const allAd = analyzeTeamComposition(['Talon', 'Graves', 'Yasuo']);
  assert.ok(allAd.adCount >= 2);
  assert.equal(allAd.apCount, 0);
  assert.ok(allAd.warnings.some((w) => w.includes('AP不足')));
});

test('resolvePoolForRole - カスタムプール優先とロール別解決', () => {
  const custom = resolvePoolForRole('MID', ['Ahri', 'Syndra']);
  assert.deepEqual(custom, ['Ahri', 'Syndra']);

  const jgPool = resolvePoolForRole('JG');
  assert.ok(jgPool.length > 0);
  const topPool = resolvePoolForRole('TOP');
  assert.ok(topPool.length > 0);
});

test('buildDraftRecommendations - BAN済み・ピック済みを推薦候補から除外する', () => {
  const result = buildDraftRecommendations({
    myRole: 'JUNGLE',
    allyChampions: ['Jinx', 'Yasuo'],
    enemyChampions: ['LeeSin'],
    bannedChampions: ['JarvanIV', 'Zyra'],
    poolChampions: ['JarvanIV', 'Zyra', 'Lillia', 'Vi', 'LeeSin'],
  });
  const recommendedIds = result.recommendations.map((r) => r.championId);
  assert.ok(!recommendedIds.includes('JarvanIV'), 'BAN済みは除外');
  assert.ok(!recommendedIds.includes('Zyra'), 'BAN済みは除外');
  assert.ok(!recommendedIds.includes('LeeSin'), '敵ピック済みは除外');
  assert.ok(recommendedIds.length > 0, '残りのプールから推薦される');
  assert.ok(result.diagnosis.summary.length > 0);
});
