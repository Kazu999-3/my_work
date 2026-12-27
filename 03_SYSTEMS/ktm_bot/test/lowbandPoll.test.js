import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { buildLowbandPollMessage } from '../src/handlers/lowbandPoll.js';

// 中初級定着策 施策1（2026-12-27、BOT_DESIGN決定16）
// lowbandPoll有効化（確定・文面は本人承認済み）。
// 施策2（人数不足週の代替メニュー）は保留のため実装・テストとも入れない。

test('LOWBAND_CHAT_CHANNEL_ID が初中級チャットに設定済み', () => {
  assert.equal(CONFIG.LOWBAND_CHAT_CHANNEL_ID, '1486310115110912060');
});

test('仮押さえアンケート文面（承認済み）が組み立てられる', () => {
  const payload = buildLowbandPollMessage({
    targetCount: 8,
    candidates: [
      { key: '2027-01-02', label: '1/2（土） 21:00', userIds: [] },
      { key: '2027-01-09', label: '1/9（土） 21:00', userIds: ['111'] },
    ],
  });
  const embed = payload.embeds[0];
  assert.match(embed.title, /日程仮押さえ/);
  assert.match(embed.description, /中初級帯（1450未満）の人数確認用/);
  assert.match(embed.description, /6〜7名でも運営判断でGO可/);
  assert.equal(embed.fields.length, 2);
});
