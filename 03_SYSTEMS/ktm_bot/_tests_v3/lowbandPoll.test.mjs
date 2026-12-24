import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildUpcomingSaturdayCandidates,
  parseDateCandidates,
  togglePollVote,
  buildLowbandPollMessage,
  buildLowbandChannelIntroMessage,
} from '../src/handlers/lowbandPoll.js';
import { validateCommandDefinitions, COMMAND_DEFINITIONS } from '../src/commandDefinitions.js';

test('COMMAND_DEFINITIONS: 現行8コマンド定義が Discord 制約を満たす（/tip は2026-12-24停止）', () => {
  assert.equal(COMMAND_DEFINITIONS.length, 8);
  assert.ok(!COMMAND_DEFINITIONS.some((d) => d.name === 'tip'));
  assert.doesNotThrow(() => validateCommandDefinitions(COMMAND_DEFINITIONS));
});

test('buildUpcomingSaturdayCandidates & parseDateCandidates: 候補日を正しく生成・パースする', () => {
  // 2026-12-18 (金) 12:00 JST = 03:00 UTC → 次の土曜は 12/19, 12/26, 1/2
  const friMs = Date.parse('2026-12-18T03:00:00Z');
  const auto = buildUpcomingSaturdayCandidates(friMs, 3);
  assert.deepEqual(auto.map((c) => c.key), ['2026-12-19', '2026-12-26', '2027-01-02']);

  const manual = parseDateCandidates('12/28, 1/4, 1/11', friMs);
  assert.deepEqual(manual.map((c) => c.key), ['2026-12-28', '2027-01-04', '2027-01-11']);
});

test('togglePollVote & buildLowbandPollMessage: 仮押さえのトグルと8名目標表示・確定後一斉参加ボタンが機能する', () => {
  let poll = {
    pollId: 'p1',
    targetCount: 8,
    candidates: [
      { key: '2026-12-26', label: '12/26(土) 21:00', userIds: [] },
      { key: '2027-01-02', label: '1/2(土) 21:00', userIds: [] },
    ],
    decidedKey: null,
  };

  const r1 = togglePollVote(poll, '2026-12-26', 'u1');
  assert.equal(r1.found, true);
  assert.equal(r1.toggledOn, true);
  assert.deepEqual(r1.poll.candidates[0].userIds, ['u1']);

  // 同じユーザーが再押下すると解除される
  const r2 = togglePollVote(r1.poll, '2026-12-26', 'u1');
  assert.equal(r2.toggledOn, false);
  assert.deepEqual(r2.poll.candidates[0].userIds, []);

  // 未確定時は運営用確定ボタンが出る
  const beforeMsg = buildLowbandPollMessage(r1.poll);
  assert.equal(beforeMsg.components[1].components[0].custom_id, 'lowband_poll:confirm_best');

  // 確定後はトグルボタンが無効化され、一斉参加ボタンが出る
  const decidedPoll = { ...r1.poll, decidedKey: '2026-12-26' };
  const afterMsg = buildLowbandPollMessage(decidedPoll);
  assert.equal(afterMsg.components[0].components[0].disabled, true);
  assert.equal(afterMsg.components[1].components[0].custom_id, 'lowband_poll:quick_join_sat');

  // 案内文に要望受付と馴染みにくさへのフォローが含まれること
  const intro = buildLowbandChannelIntroMessage();
  assert.ok(intro.content.includes('要望・相談もいつでも受け付けています'));
  assert.ok(intro.content.includes('馴染みにくい環境'));
});
