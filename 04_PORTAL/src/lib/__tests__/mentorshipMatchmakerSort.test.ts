import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPupilPastMentorshipCounts,
  sortSecretMatchProposals,
  sortSecretMatchBatches,
  type SecretMatchProposal,
  type SecretMatchBatchProposal,
} from '../mentorshipMatchmaker';

function makeProposal(overrides: {
  id: string;
  discordId?: string;
  isRegistered?: boolean;
  hasLearnRole?: boolean;
  hasPastMentorship?: boolean;
  pastMentorshipCount?: number;
  matchScore?: number;
  offerStatus?: SecretMatchProposal['offerStatus'];
}): SecretMatchProposal {
  return {
    id: overrides.id,
    mentor: {
      profileId: 'mentor-1',
      discordId: 'mentor-discord-1',
      name: '先輩A',
      rank: 'PLATINUM',
      lanes: ['MID'],
      champions: [],
    },
    pupil: {
      discordId: overrides.discordId ?? overrides.id,
      name: overrides.id,
      rank: 'SILVER',
      primaryLane: 'MID',
      isRegistered: overrides.isRegistered ?? false,
      hasLearnRole: overrides.hasLearnRole ?? false,
      hasPastMentorship: overrides.hasPastMentorship ?? false,
      pastMentorshipCount: overrides.pastMentorshipCount ?? (overrides.hasPastMentorship ? 1 : 0),
    },
    matchScore: overrides.matchScore ?? 80,
    reasons: [],
    offerStatus: overrides.offerStatus ?? 'NONE',
  };
}

function makeBatch(overrides: {
  id: string;
  isRegistered?: boolean;
  hasLearnRole?: boolean;
  hasPastMentorship?: boolean;
  pastMentorshipCount?: number;
  hasDeclined?: boolean;
  maxScore?: number;
  mentorOfferStatus?: string;
}): SecretMatchBatchProposal {
  return {
    pupil: {
      discordId: overrides.id,
      name: overrides.id,
      rank: 'SILVER',
      primaryLane: 'MID',
      isRegistered: overrides.isRegistered ?? false,
      hasLearnRole: overrides.hasLearnRole ?? false,
      hasPastMentorship: overrides.hasPastMentorship ?? false,
      pastMentorshipCount: overrides.pastMentorshipCount ?? (overrides.hasPastMentorship ? 1 : 0),
    },
    hasDeclined: overrides.hasDeclined ?? false,
    mentors: [
      {
        profileId: 'mentor-1',
        discordId: 'mentor-discord-1',
        name: '先輩A',
        rank: 'PLATINUM',
        lanes: ['MID'],
        champions: [],
        matchScore: overrides.maxScore ?? 80,
        reasons: [],
        offerStatus: overrides.mentorOfferStatus ?? 'NONE',
      },
    ],
  };
}

// ── 同値分割: 参加済みステータス vs 非参加ステータス ──
test('buildPupilPastMentorshipCounts: ACTIVE/COMPLETED/CANCELLED のみ参加回数に集計し PENDING/REJECTED は除外する', () => {
  const counts = buildPupilPastMentorshipCounts([
    { pupil_discord_id: 'u1', status: 'COMPLETED' },
    { pupil_discord_id: 'u1', status: 'CANCELLED' },
    { pupil_discord_id: 'u2', status: 'ACTIVE' },
    { pupil_discord_id: 'u3', status: 'PENDING' },
    { pupil_discord_id: 'u3', status: 'REJECTED' },
    { pupil_discord_id: 'u4', status: 'DISMISSED' },
    { pupil_discord_id: ' u5 ', status: 'completed' }, // 前後空白・小文字揺れ
  ]);

  assert.equal(counts.get('u1'), 2);
  assert.equal(counts.get('u2'), 1);
  assert.equal(counts.get('u3'), undefined);
  assert.equal(counts.get('u4'), undefined);
  assert.equal(counts.get('u5'), 1);
});

// ── 境界値分析: 空配列・null・空ID ──
test('buildPupilPastMentorshipCounts: null・空配列・空IDでも安全に空Mapを返す', () => {
  assert.equal(buildPupilPastMentorshipCounts(null).size, 0);
  assert.equal(buildPupilPastMentorshipCounts([]).size, 0);
  assert.equal(
    buildPupilPastMentorshipCounts([
      { pupil_discord_id: '', status: 'COMPLETED' },
      { pupil_discord_id: '   ', status: 'CANCELLED' },
      { pupil_discord_id: null, status: 'ACTIVE' },
      { pupil_discord_id: 'u1', status: null },
    ]).size,
    0
  );
});

// ── 同値分割: 個別ペア一覧の優先度順 ──
test('sortSecretMatchProposals: 未参加 > 参加歴あり > 成立済み > 見送り済み の順で並び、参加歴ありは登録済みでも未参加より後ろになる', () => {
  const input: SecretMatchProposal[] = [
    makeProposal({ id: 'declined_new', isRegistered: true, hasPastMentorship: false, matchScore: 98, offerStatus: 'DECLINED' }),
    makeProposal({ id: 'past_registered_high', isRegistered: true, hasLearnRole: true, hasPastMentorship: true, matchScore: 95 }),
    makeProposal({ id: 'matched_active', isRegistered: true, hasPastMentorship: false, matchScore: 95, offerStatus: 'ACTIVE' }),
    makeProposal({ id: 'past_unregistered', isRegistered: false, hasPastMentorship: true, matchScore: 90 }),
    makeProposal({ id: 'new_unregistered_low', isRegistered: false, hasPastMentorship: false, matchScore: 65 }),
    makeProposal({ id: 'new_registered', isRegistered: true, hasPastMentorship: false, matchScore: 70 }),
    makeProposal({ id: 'new_unregistered_learn', isRegistered: false, hasLearnRole: true, hasPastMentorship: false, matchScore: 60 }),
  ];

  const sorted = sortSecretMatchProposals(input);
  assert.deepEqual(
    sorted.map((p) => p.id),
    [
      'new_registered',
      'new_unregistered_learn',
      'new_unregistered_low',
      'past_registered_high',
      'past_unregistered',
      'matched_active',
      'declined_new',
    ]
  );
});

// ── 同値分割: まとめ便一覧の優先度順 ──
test('sortSecretMatchBatches: 未参加 > 参加歴あり > 成立済み > 見送り済み の順で並び、元の配列を破壊しない', () => {
  const input: SecretMatchBatchProposal[] = [
    makeBatch({ id: 'declined_batch', isRegistered: true, hasDeclined: true, maxScore: 98 }),
    makeBatch({ id: 'past_registered', isRegistered: true, hasLearnRole: true, hasPastMentorship: true, maxScore: 95 }),
    makeBatch({ id: 'all_matched', isRegistered: true, mentorOfferStatus: 'ACTIVE', maxScore: 95 }),
    makeBatch({ id: 'past_unregistered', isRegistered: false, hasPastMentorship: true, maxScore: 85 }),
    makeBatch({ id: 'new_unregistered', isRegistered: false, hasPastMentorship: false, maxScore: 65 }),
    makeBatch({ id: 'new_registered', isRegistered: true, hasPastMentorship: false, maxScore: 75 }),
  ];

  const originalIds = input.map((b) => b.pupil.discordId);
  const sorted = sortSecretMatchBatches(input);

  assert.deepEqual(input.map((b) => b.pupil.discordId), originalIds, '元の配列を変更しないこと');
  assert.deepEqual(
    sorted.map((b) => b.pupil.discordId),
    [
      'new_registered',
      'new_unregistered',
      'past_registered',
      'past_unregistered',
      'all_matched',
      'declined_batch',
    ]
  );
});

// ── 境界値分析: 全員参加済み同士では登録済み・教わりたい・スコア順が保たれる ──
test('sortSecretMatchBatches: 全員参加済みのときは登録済み > 教わりたい > スコア降順で並ぶ', () => {
  const input: SecretMatchBatchProposal[] = [
    makeBatch({ id: 'past_low', hasPastMentorship: true, maxScore: 60 }),
    makeBatch({ id: 'past_high', hasPastMentorship: true, maxScore: 90 }),
    makeBatch({ id: 'past_learn', hasPastMentorship: true, hasLearnRole: true, maxScore: 70 }),
    makeBatch({ id: 'past_reg', hasPastMentorship: true, isRegistered: true, maxScore: 65 }),
  ];

  const sorted = sortSecretMatchBatches(input);
  assert.deepEqual(
    sorted.map((b) => b.pupil.discordId),
    ['past_reg', 'past_learn', 'past_high', 'past_low']
  );
});
