import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveCoachPlayedAt, type CoachMatchDetails } from '../coachPlayedAt';

function makeMockSupabase(
  rows: Array<{ match_id: string; game_start_timestamp: string | number | null }>,
): SupabaseClient {
  return {
    from: () => ({
      select: () => ({
        in: async (_col: string, ids: string[]) => ({
          data: rows.filter((r) => ids.includes(r.match_id)),
          error: null,
        }),
      }),
    }),
  } as unknown as SupabaseClient;
}

function makeDetail(
  matchId: string,
  gameStartTimestamp: number,
  queueId: number,
): CoachMatchDetails {
  return {
    matchId,
    gameDuration: 1800,
    gameStartTimestamp,
    queueId,
    participants: [],
  };
}

test('resolveCoachPlayedAt: soloq_match_history を優先し不足分のみ fetchDetails で補完する', async () => {
  const ts1 = Date.parse('2026-12-27T10:00:00.000Z');
  const ts2 = Date.parse('2026-12-28T15:30:00.000Z');
  const supabase = makeMockSupabase([
    { match_id: 'JP1_SOLO_1', game_start_timestamp: '2026-12-27T10:00:00.000Z' },
    { match_id: 'JP1_SOLO_2', game_start_timestamp: ts1 },
  ]);

  const fetchedIds: string[] = [];
  const res = await resolveCoachPlayedAt({
    supabase,
    matchIds: ['JP1_SOLO_1', 'JP1_SOLO_2', 'JP1_FLEX_1', 'JP1_SOLO_1'],
    apiKey: 'dummy-key',
    fetchDetails: async (id) => {
      fetchedIds.push(id);
      if (id === 'JP1_FLEX_1') return makeDetail(id, ts2, 440);
      return null;
    },
  });

  assert.deepEqual(fetchedIds, ['JP1_FLEX_1']);
  assert.equal(res.playedAtByMatchId.get('JP1_SOLO_1'), '2026-12-27T10:00:00.000Z');
  assert.equal(res.playedAtByMatchId.get('JP1_SOLO_2'), '2026-12-27T10:00:00.000Z');
  assert.equal(res.playedAtByMatchId.get('JP1_FLEX_1'), '2026-12-28T15:30:00.000Z');
  assert.equal(res.soloHistoryMatchIds.has('JP1_SOLO_1'), true);
  assert.equal(res.soloHistoryMatchIds.has('JP1_SOLO_2'), true);
  assert.equal(res.soloHistoryMatchIds.has('JP1_FLEX_1'), false);
  assert.equal(res.resolvedQueueByMatchId.get('JP1_FLEX_1'), 440);
  assert.equal(res.matchDetailsByMatchId.get('JP1_FLEX_1')?.matchId, 'JP1_FLEX_1');
});

test('resolveCoachPlayedAt: 最大15件上限・同時取得5件チャンク・個別失敗を握って続行する', async () => {
  const supabase = makeMockSupabase([]);
  const matchIds = Array.from({ length: 18 }, (_, i) => `JP1_M${i + 1}`);
  const baseTs = Date.parse('2026-12-20T00:00:00.000Z');

  let inFlight = 0;
  let maxInFlight = 0;
  const calledIds: string[] = [];

  const res = await resolveCoachPlayedAt({
    supabase,
    matchIds,
    apiKey: 'dummy-key',
    fetchDetails: async (id) => {
      calledIds.push(id);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight -= 1;

      if (id === 'JP1_M3') {
        throw new Error('transient riot api error');
      }
      if (id === 'JP1_M7') {
        return null;
      }
      const idx = Number(id.replace('JP1_M', ''));
      return makeDetail(id, baseTs + idx * 60_000, 400);
    },
  });

  // 上限15件まで、かつ同時取得は5件以内
  assert.equal(calledIds.length, 15);
  assert.ok(maxInFlight <= 5, `maxInFlight=${maxInFlight} should be <= 5`);

  // 個別失敗の2件と上限超過の3件は未取得、残る13件は解決済み
  assert.equal(res.playedAtByMatchId.size, 13);
  assert.equal(res.playedAtByMatchId.has('JP1_M3'), false);
  assert.equal(res.playedAtByMatchId.has('JP1_M7'), false);
  assert.equal(res.playedAtByMatchId.has('JP1_M16'), false);
  assert.equal(res.playedAtByMatchId.get('JP1_M1'), new Date(baseTs + 60_000).toISOString());
  assert.equal(res.resolvedQueueByMatchId.get('JP1_M1'), 400);
});
