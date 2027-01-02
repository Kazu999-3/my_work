import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLowerBaseCandidates,
  extractCurrentSatParticipantIds,
} from '../opsCombinedCandidates';

test('extractCurrentSatParticipantIds: 直近7日の土曜ログからJOIN/PROXY_ADDの現在参加者を復元する', () => {
  const nowMs = Date.parse('2026-12-19T12:00:00+09:00');
  const logs = [
    { recruitment_type: 'sat', user_id: 'u1', action: 'JOIN', created_at: '2026-12-18T10:00:00Z' },
    { recruitment_type: 'sat', user_id: 'u2', action: 'PROXY_ADD', created_at: '2026-12-18T11:00:00Z' },
    { recruitment_type: 'sat', user_id: 'u2', action: 'LEAVE', created_at: '2026-12-18T12:00:00Z' },
    { recruitment_type: 'sun', user_id: 'u3', action: 'JOIN', created_at: '2026-12-18T12:00:00Z' },
    { recruitment_type: 'sat', user_id: 'u4', action: 'JOIN', created_at: '2026-12-01T12:00:00Z' },
  ];

  const ids = extractCurrentSatParticipantIds(logs, nowMs);
  assert.deepEqual([...ids], ['u1']);
});

test('computeLowerBaseCandidates: 不足レーン(2枠未満)算出し、上位帯未参加者をMMR低い順に最大5名返す', () => {
  const players = [
    // 中初級参加者（TOPが2枠、JGが1枠、MID/ADC/SUPが0枠 → 不足レーンは JG, MID, ADC, SUP）
    { discord_id: 'l1', name: 'Low1', mmr: 1200, role_preferences: { primary: 'TOP', secondary: 'JG' }, is_active: true },
    { discord_id: 'l2', name: 'Low2', mmr: 1250, role_preferences: { primary: 'TOP' }, is_active: true },
    // 上位帯の既参加者（除外）
    { discord_id: 'h_joined', name: 'HighJoined', mmr: 1500, role_preferences: { primary: 'MID' }, allow_lower_support: true, is_active: true },
    // 上位帯の繰り上げNG（除外）
    { discord_id: 'h_ng1', name: 'HighNg1', mmr: 1460, role_preferences: { primary: 'MID' }, allow_lower_support: false, is_active: true },
    { discord_id: 'h_ng2', name: 'HighNg2', mmr: 1470, role_preferences: { primary: 'MID' }, metadata: { tier_promotion_pref: 'never' }, is_active: true },
    // 上位帯の非アクティブ（除外）
    { discord_id: 'h_inactive', name: 'HighInactive', mmr: 1455, role_preferences: { primary: 'MID' }, is_active: false },
    // 上位帯で不足レーン非対応（TOPのみ）（除外）
    { discord_id: 'h_top_only', name: 'HighTopOnly', mmr: 1455, role_preferences: { primary: 'TOP' }, allow_lower_support: true, is_active: true },
    // 上位帯候補（6名いるがMMR低い順に最大5名）
    { discord_id: 'c6', name: 'Cand6', mmr: 1700, role_preferences: { primary: 'SUP' }, allow_lower_support: true, is_active: true },
    { discord_id: 'c2', name: 'Cand2', mmr: 1480, role_preferences: { primary: 'ADC' }, allow_lower_support: null, is_active: true },
    { discord_id: 'c1', name: 'Cand1', mmr: 1450, role_preferences: { primary: 'JUNGLE' }, allow_lower_support: true, is_active: true },
    { discord_id: 'c4', name: 'Cand4', mmr: 1550, role_preferences: { primary: 'ALL' }, allow_lower_support: true, is_active: true },
    { discord_id: 'c3', name: 'Cand3', mmr: 1520, role_preferences: { primary: 'MID' }, allow_lower_support: true, is_active: true },
    { discord_id: 'c5', name: 'Cand5', mmr: 1600, role_preferences: {}, allow_lower_support: true, is_active: true },
  ];

  const currentIds = new Set(['l1', 'l2', 'h_joined']);
  const res = computeLowerBaseCandidates(players, currentIds);

  assert.deepEqual(res.shortageLanes, ['JG', 'MID', 'ADC', 'SUP']);
  assert.equal(res.lowParticipantCount, 2);
  assert.equal(res.candidates.length, 5);
  assert.deepEqual(
    res.candidates.map((c) => ({ name: c.name, mmr: c.mmr })),
    [
      { name: 'Cand1', mmr: 1450 },
      { name: 'Cand2', mmr: 1480 },
      { name: 'Cand3', mmr: 1520 },
      { name: 'Cand4', mmr: 1550 },
      { name: 'Cand5', mmr: 1600 },
    ],
  );
  assert.equal(res.candidates[0].upgradeLabel, '下位支援可');
  assert.equal(res.candidates[1].upgradeLabel, '繰り上げ可(未設定)');
});

test('computeLowerBaseCandidates: 代表MMR<1450でも最高レーンMMR>=1450なら上位候補として扱われる', () => {
  const players = [
    { discord_id: 'l1', name: 'Low1', mmr: 1300, mmr_top: 1320, role_preferences: { primary: 'TOP' }, is_active: true },
    {
      discord_id: 'h_lane',
      name: 'HighLaneCand',
      mmr: 1411,
      mmr_adc: 1499,
      mmr_mid: 1233,
      role_preferences: { primary: 'ADC' },
      allow_lower_support: true,
      is_active: true,
    },
  ];
  const res = computeLowerBaseCandidates(players, new Set(['l1']));
  assert.equal(res.lowParticipantCount, 1);
  assert.deepEqual(
    res.candidates.map((c) => ({ name: c.name, mmr: c.mmr })),
    [{ name: 'HighLaneCand', mmr: 1499 }],
  );
});
