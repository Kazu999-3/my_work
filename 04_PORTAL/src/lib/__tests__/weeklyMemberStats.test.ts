import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWeeklyMemberStats,
  normalizeMainLane,
  sortWeeklyMemberStats,
} from '../weeklyMemberStats';

test('normalizeMainLane normalizes Riot/alias lane names', () => {
  assert.equal(normalizeMainLane('JUNGLE'), 'JG');
  assert.equal(normalizeMainLane('bot'), 'ADC');
  assert.equal(normalizeMainLane('SUPPORT'), 'SUP');
  assert.equal(normalizeMainLane('MID'), 'MID');
  assert.equal(normalizeMainLane(''), null);
});

test('buildWeeklyMemberStats aggregates 7-day stats and marks no-data members', () => {
  const now = Date.UTC(2026, 11, 20, 0, 0, 0);
  const twoDaysAgo = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
  const tenDaysAgo = new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString();

  const stats = buildWeeklyMemberStats({
    nowMs: now,
    days: 7,
    players: [
      { discord_id: '1', name: 'Alice', mmr: 1520, role_preferences: { primary: 'MID' }, is_active: true },
      { discord_id: '2', name: 'Bob', mmr: 1380, role_preferences: { primary: 'JUNGLE' }, is_active: true },
      { discord_id: '3', name: 'Charlie', mmr: 1200, role_preferences: null, is_active: true },
      { discord_id: '4', name: 'Inactive', mmr: 1000, is_active: false },
    ],
    matches: [
      { id: 'm1', created_at: twoDaysAgo, winning_team: 'BLUE' },
      { id: 'm2', created_at: twoDaysAgo, winning_team: 'RED' },
      { id: 'm_old', created_at: tenDaysAgo, winning_team: 'BLUE' },
    ],
    participants: [
      { match_id: 'm1', player_name: 'Alice', team: 'BLUE', mmr_delta: 25 },
      { match_id: 'm2', player_name: 'Alice', team: 'BLUE', mmr_delta: -5 },
      { match_id: 'm1', player_name: 'Bob', team: 'RED', mmr_delta: -20 },
      { match_id: 'm_old', player_name: 'Charlie', team: 'BLUE', mmr_delta: 30 },
    ],
  });

  assert.equal(stats.length, 4);

  const alice = stats.find((s) => s.name === 'Alice')!;
  assert.equal(alice.isActive, true);
  assert.equal(alice.hasData, true);
  assert.equal(alice.games, 2);
  assert.equal(alice.wins, 1);
  assert.equal(alice.losses, 1);
  assert.equal(alice.winRate, 50);
  assert.equal(alice.mmrDelta, 20);
  assert.equal(alice.startMmr, 1500);
  assert.equal(alice.currentMmr, 1520);
  assert.equal(alice.mainLane, 'MID');

  const bob = stats.find((s) => s.name === 'Bob')!;
  assert.equal(bob.hasData, true);
  assert.equal(bob.games, 1);
  assert.equal(bob.wins, 0);
  assert.equal(bob.losses, 1);
  assert.equal(bob.winRate, 0);
  assert.equal(bob.mmrDelta, -20);
  assert.equal(bob.startMmr, 1400);
  assert.equal(bob.mainLane, 'JG');

  const charlie = stats.find((s) => s.name === 'Charlie')!;
  assert.equal(charlie.hasData, false);
  assert.equal(charlie.games, 0);
  assert.equal(charlie.wins, null);
  assert.equal(charlie.winRate, null);
  assert.equal(charlie.mmrDelta, null);
  assert.equal(charlie.startMmr, null);

  const inactive = stats.find((s) => s.name === 'Inactive')!;
  assert.equal(inactive.isActive, false);
  assert.equal(inactive.hasData, false);
});

test('sortWeeklyMemberStats sorts by mmr_delta_desc and games_desc', () => {
  const rows = [
    { name: 'NoData', discordId: null, currentMmr: 1000, startMmr: null, mmrDelta: null, mainLane: null, games: 0, wins: null, losses: null, winRate: null, hasData: false, isActive: true },
    { name: 'Bob', discordId: null, currentMmr: 1380, startMmr: 1400, mmrDelta: -20, mainLane: 'JG', games: 3, wins: 1, losses: 2, winRate: 33, hasData: true, isActive: true },
    { name: 'Alice', discordId: null, currentMmr: 1520, startMmr: 1500, mmrDelta: 20, mainLane: 'MID', games: 2, wins: 1, losses: 1, winRate: 50, hasData: true, isActive: true },
  ];

  const byDelta = sortWeeklyMemberStats(rows, 'mmr_delta_desc');
  assert.deepEqual(byDelta.map((r) => r.name), ['Alice', 'Bob', 'NoData']);

  const byGames = sortWeeklyMemberStats(rows, 'games_desc');
  assert.deepEqual(byGames.map((r) => r.name), ['Bob', 'Alice', 'NoData']);
});

test('buildWeeklyMemberStats filters to NORMAL matches and matches by discord_id or lowercase name', () => {
  const now = Date.UTC(2026, 11, 20, 0, 0, 0);
  const oneDayAgo = new Date(now - 24 * 60 * 60 * 1000).toISOString();

  const stats = buildWeeklyMemberStats({
    nowMs: now,
    days: 7,
    players: [
      { discord_id: 'd1', name: 'Alice', mmr: 1500, is_active: true },
      { discord_id: 'd2', name: 'Bob', mmr: 1400, is_active: true },
    ],
    matches: [
      { id: 'm_normal', created_at: oneDayAgo, winning_team: 'BLUE', match_type: 'NORMAL' },
      { id: 'm_null', created_at: oneDayAgo, winning_team: 'RED', match_type: null },
      { id: 'm_event', created_at: oneDayAgo, winning_team: 'BLUE', match_type: 'EVENT' },
      { id: 'm_tourney', created_at: oneDayAgo, winning_team: 'BLUE', match_type: 'TOURNAMENT' },
    ],
    participants: [
      // Alice: discord_id で名寄せ（名前が違っていても一致） + EVENT/TOURNAMENT は除外
      { match_id: 'm_normal', player_name: 'OldAlice', player_discord_id: 'd1', team: 'BLUE', mmr_delta: 20 },
      { match_id: 'm_event', player_name: 'Alice', player_discord_id: 'd1', team: 'BLUE', mmr_delta: 50 },
      { match_id: 'm_tourney', player_name: 'Alice', player_discord_id: 'd1', team: 'BLUE', mmr_delta: 50 },
      // Bob: player_discord_id なし → 小文字フォールバックで名寄せ
      { match_id: 'm_null', player_name: 'bob', player_discord_id: null, team: 'RED', mmr_delta: 15 },
    ],
  });

  const alice = stats.find((s) => s.name === 'Alice')!;
  assert.equal(alice.games, 1);
  assert.equal(alice.wins, 1);
  assert.equal(alice.mmrDelta, 20);

  const bob = stats.find((s) => s.name === 'Bob')!;
  assert.equal(bob.games, 1);
  assert.equal(bob.wins, 1);
  assert.equal(bob.mmrDelta, 15);
});

test('buildWeeklyMemberStats includes inactive members and aggregates their 90-day stats', () => {
  const now = Date.UTC(2026, 11, 20, 0, 0, 0);
  const sixtyDaysAgo = new Date(now - 60 * 24 * 60 * 60 * 1000).toISOString();

  const stats = buildWeeklyMemberStats({
    nowMs: now,
    days: 90,
    players: [
      { discord_id: 'd1', name: 'ActiveUser', mmr: 1500, is_active: true },
      { discord_id: 'd2', name: 'InactiveWithGames', mmr: 1320, is_active: false },
      { discord_id: 'd3', name: 'InactiveNoGames', mmr: 1100, is_active: false },
    ],
    matches: [
      { id: 'm60', created_at: sixtyDaysAgo, winning_team: 'BLUE', match_type: 'NORMAL' },
    ],
    participants: [
      { match_id: 'm60', player_name: 'InactiveWithGames', player_discord_id: 'd2', team: 'BLUE', mmr_delta: 20 },
    ],
  });

  assert.equal(stats.length, 3);

  const active = stats.find((s) => s.name === 'ActiveUser')!;
  assert.equal(active.isActive, true);
  assert.equal(active.hasData, false);

  const inactiveWithGames = stats.find((s) => s.name === 'InactiveWithGames')!;
  assert.equal(inactiveWithGames.isActive, false);
  assert.equal(inactiveWithGames.hasData, true);
  assert.equal(inactiveWithGames.games, 1);
  assert.equal(inactiveWithGames.wins, 1);
  assert.equal(inactiveWithGames.mmrDelta, 20);
  assert.equal(inactiveWithGames.startMmr, 1300);

  const inactiveNoGames = stats.find((s) => s.name === 'InactiveNoGames')!;
  assert.equal(inactiveNoGames.isActive, false);
  assert.equal(inactiveNoGames.hasData, false);
});
