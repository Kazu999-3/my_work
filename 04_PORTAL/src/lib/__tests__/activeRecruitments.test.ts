import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActiveRecruitments,
  formatStartLabel,
  isStaleRecruitment,
} from '../activeRecruitments';

const NOW = new Date('2026-12-27T11:00:00Z'); // JST 20:00

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'r1',
    discord_message_id: '111',
    discord_channel_id: '222',
    owner_discord_id: 'owner1',
    mode: 'フレックス',
    max_count: 5,
    start_at: '2026-12-27T12:00:00Z', // JST 21:00
    created_at: '2026-12-27T10:30:00Z',
    ...overrides,
  } as never;
}

test('期限切れ判定（開始+3時間）', () => {
  assert.equal(isStaleRecruitment(row(), NOW), false);
  assert.equal(
    isStaleRecruitment(row({ start_at: '2026-12-27T07:59:00Z' }), NOW),
    true,
  );
  // start_at なしは投稿時刻基準
  assert.equal(
    isStaleRecruitment(row({ start_at: null, created_at: '2026-12-27T07:00:00Z' }), NOW),
    true,
  );
});

test('開始予定ラベル', () => {
  assert.equal(formatStartLabel('2026-12-27T12:00:00Z', NOW), '今日 21:00〜');
  assert.equal(formatStartLabel('2026-12-28T12:30:00Z', NOW), '12/28 21:30〜');
  assert.equal(formatStartLabel(null, NOW), '集まり次第');
});

test('リスト構築: 定期除外・人数集計・リンク', () => {
  const rows = [
    row(),
    row({ id: 'r2', mode: '定期カスタム' }),
    row({ id: 'r3', mode: '5vs5', max_count: 10, start_at: null }),
  ];
  const parts = [
    { recruitment_id: 'r1', discord_id: 'owner1', user_name: 'かずき', style: 'full', is_cancelled: false },
    { recruitment_id: 'r1', discord_id: 'a', user_name: 'A', style: 'full', is_cancelled: false },
    { recruitment_id: 'r1', discord_id: 'b', user_name: 'B', style: 'spectator', is_cancelled: false },
    { recruitment_id: 'r1', discord_id: 'c', user_name: 'C', style: 'full', is_cancelled: true },
  ];
  const list = buildActiveRecruitments(rows as never, parts as never, NOW);
  assert.equal(list.length, 2);
  assert.equal(list[0].mode, 'フレックス');
  assert.equal(list[0].joinedCount, 2);
  assert.equal(list[0].spectatorCount, 1);
  assert.equal(list[0].ownerName, 'かずき');
  assert.equal(list[0].messageUrl, 'https://discord.com/channels/1485636149379858567/222/111');
  assert.equal(list[1].startLabel, '集まり次第');
  assert.equal(list[1].maxCount, 10);
});
