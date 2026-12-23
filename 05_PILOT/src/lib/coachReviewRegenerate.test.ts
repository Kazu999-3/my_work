import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRegenerateMatchId, formatRegeneratedAnalysis } from './coachReviewRegenerate';
import type { PostGameReviewResult } from './coachPostGame';

test('parseRegenerateMatchId: matchId と match_id の両方を受け付ける', () => {
  assert.deepEqual(parseRegenerateMatchId({ matchId: 'JP1_123456' }), {
    ok: true,
    matchId: 'JP1_123456',
  });
  assert.deepEqual(parseRegenerateMatchId({ match_id: ' JP1_999 ' }), {
    ok: true,
    matchId: 'JP1_999',
  });
});

test('parseRegenerateMatchId: 空文字や不正な文字を拒否する', () => {
  const empty = parseRegenerateMatchId({});
  assert.equal(empty.ok, false);

  const blank = parseRegenerateMatchId({ match_id: '   ' });
  assert.equal(blank.ok, false);

  const invalid = parseRegenerateMatchId({ matchId: 'JP1_123; DROP TABLE' });
  assert.equal(invalid.ok, false);
});

test('formatRegeneratedAnalysis: PostGameReviewResult を画面表示用に整形する', () => {
  const mockReview: PostGameReviewResult = {
    result: {
      win: true,
      champion: 'Ahri',
      enemyChampion: 'Syndra',
      role: 'MIDDLE',
      queueId: 420,
      kda: '8/2/6',
      kdaRatio: '7.00',
      csPerMin: '7.5',
      visionPerMin: '1.10',
      damage: 25000,
      gameDuration: '28分',
    },
    weaknesses: ['序盤のウェーブ管理'],
    deathTimeline: [],
    advice: 'テスト講評',
    focus: 'CS7.0以上',
    focusAchieved: true,
    matchId: 'JP1_555555',
    champion: 'Ahri',
  };

  const formatted = formatRegeneratedAnalysis(mockReview, '2026-12-23T02:00:00.000Z');
  assert.equal(formatted.matchId, 'JP1_555555');
  assert.equal(formatted.queueId, 420);
  assert.equal(formatted.win, true);
  assert.equal(formatted.champion, 'Ahri');
  assert.equal(formatted.enemyChampion, 'Syndra');
  assert.equal(formatted.kda, '8/2/6');
  assert.equal(formatted.advice, 'テスト講評');
  assert.equal(formatted.createdAt, '2026-12-23T02:00:00.000Z');
});
