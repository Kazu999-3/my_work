import test from 'node:test';
import assert from 'node:assert/strict';
import {
  executeLotteryDraw,
  isWithinLotteryCooldown,
  LOTTERY_LAST_DRAW_KEY,
} from '../lotteryEngine';

function createMockDb(options: { lastDrawAt?: string | null; players?: any[] }) {
  const upserts: Array<{ table: string; payload: any }> = [];
  let playersSelectCount = 0;

  const db = {
    from(table: string) {
      if (table === 'ktm_settings') {
        return {
          select() {
            return {
              eq(_col: string, key: string) {
                return {
                  async maybeSingle() {
                    if (key === LOTTERY_LAST_DRAW_KEY && options.lastDrawAt) {
                      return { data: { value: { lastDrawAt: options.lastDrawAt } }, error: null };
                    }
                    return { data: null, error: null };
                  },
                };
              },
            };
          },
          async upsert(payload: any) {
            upserts.push({ table, payload });
            return { data: [payload], error: null };
          },
        };
      }
      if (table === 'ktm_players') {
        return {
          async select() {
            playersSelectCount += 1;
            return { data: options.players ?? [], error: null };
          },
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };

  return {
    db,
    upserts,
    getPlayersSelectCount: () => playersSelectCount,
  };
}

test('isWithinLotteryCooldown: 6日未満は true、6日以上または未設定は false', () => {
  const now = new Date('2026-12-13T22:00:00+09:00');
  assert.equal(isWithinLotteryCooldown(null, now), false);
  assert.equal(isWithinLotteryCooldown(undefined, now), false);
  // 5時間前 -> ガード対象
  assert.equal(isWithinLotteryCooldown('2026-12-13T17:00:00+09:00', now), true);
  // 5日23時間59分前 -> ガード対象
  assert.equal(isWithinLotteryCooldown('2026-12-07T22:01:00+09:00', now), true);
  // ちょうど6日前 -> 通過
  assert.equal(isWithinLotteryCooldown('2026-12-07T22:00:00+09:00', now), false);
  // 7日前 -> 通過
  assert.equal(isWithinLotteryCooldown('2026-12-06T22:00:00+09:00', now), false);
});

test('executeLotteryDraw: 前回抽選から6日未満なら早期リターンし、チケット消費・発表投稿を行わない', async () => {
  const { db, upserts, getPlayersSelectCount } = createMockDb({
    lastDrawAt: '2026-12-13T22:00:00+09:00',
    players: [
      { id: 1, name: 'TestPlayer', coins: 500, inventory: [{ id: 'lottery_ticket' }] },
    ],
  });

  let consumeCalls = 0;
  let notifyCalls = 0;

  // 遅延した GitHub スケジュールが6時間後に発火した想定
  const result = await executeLotteryDraw({
    now: new Date('2026-12-14T04:00:00+09:00'),
    db,
    getJackpotPoolFn: async () => ({
      amount: 12000,
      lastWinner: null,
      lastPayout: 0,
      lastWonAt: null,
    }),
    consumeInventoryItemsFn: async () => {
      consumeCalls += 1;
      return 1;
    },
    sendShopNotificationFn: async () => {
      notifyCalls += 1;
      return true;
    },
  });

  assert.equal(result.success, true);
  assert.equal(result.skipped, true);
  assert.match(result.message ?? '', /Skipped lottery draw/);
  assert.equal(result.totalTickets, 0);
  assert.equal(result.totalParticipants, 0);
  assert.equal(result.nextJackpotAmount, 12000);
  assert.equal(getPlayersSelectCount(), 0);
  assert.equal(consumeCalls, 0);
  assert.equal(notifyCalls, 0);
  assert.equal(upserts.length, 0);
});

test('executeLotteryDraw: 前回抽選から6日以上経過していれば抽選を実行し lastDrawAt を更新する', async () => {
  const { db, upserts, getPlayersSelectCount } = createMockDb({
    lastDrawAt: '2026-12-06T22:00:00+09:00',
    players: [],
  });

  let notifyCalls = 0;
  const drawTime = new Date('2026-12-13T22:00:00+09:00');

  const result = await executeLotteryDraw({
    now: drawTime,
    db,
    getJackpotPoolFn: async () => ({
      amount: 5000,
      lastWinner: null,
      lastPayout: 0,
      lastWonAt: null,
    }),
    sendShopNotificationFn: async () => {
      notifyCalls += 1;
      return true;
    },
  });

  assert.equal(result.success, true);
  assert.equal(result.skipped, undefined);
  assert.equal(getPlayersSelectCount(), 1);
  assert.equal(notifyCalls, 1);
  assert.equal(upserts.length, 1);
  assert.equal(upserts[0].payload.key, LOTTERY_LAST_DRAW_KEY);
  assert.equal(upserts[0].payload.value.lastDrawAt, drawTime.toISOString());
});
