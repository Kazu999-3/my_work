import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeRecruitMode,
  normalizeRecruitTimeInput,
  defaultMaxForMode,
  isCustomLikeMode,
  parseSmartRecruitInput,
  parseStartTime,
} from '../src/utils/helpers.js';
import {
  RECRUIT_PRESETS,
  buildRecruitEntryPanelPayload,
  buildRecruitSelectPanelPayload,
  buildRecruitTimePickerPayload,
  buildRecruitDetailModal,
  resolveRecruitTimeCode,
  resolveRecruitRankCode,
} from '../src/utils/recruitEntryPanel.js';

test('モード表記ゆれ正規化', () => {
  assert.equal(normalizeRecruitMode('フレックス'), 'フレックス');
  assert.equal(normalizeRecruitMode('flex'), 'フレックス');
  assert.equal(normalizeRecruitMode('フレックスランク'), 'フレックス');
  assert.equal(normalizeRecruitMode('5vs5'), '5vs5');
  assert.equal(normalizeRecruitMode('5v5'), '5vs5');
  assert.equal(normalizeRecruitMode('内戦'), '5vs5');
  assert.equal(normalizeRecruitMode('アラム'), 'ARAM');
  assert.equal(normalizeRecruitMode('カスタム'), 'カスタム');
  assert.equal(normalizeRecruitMode('ノーマル'), 'ノーマル');
  assert.equal(normalizeRecruitMode('不明なもの'), 'ノーマル');
  assert.equal(normalizeRecruitMode('', 'カスタム'), 'カスタム');
});

test('定員既定と10人区分', () => {
  assert.equal(defaultMaxForMode('フレックス'), 5);
  assert.equal(defaultMaxForMode('5vs5'), 10);
  assert.equal(defaultMaxForMode('カスタム'), 10);
  assert.equal(isCustomLikeMode('5vs5'), true);
  assert.equal(isCustomLikeMode('フレックス'), false);
});

test('時刻短縮入力正規化', () => {
  assert.equal(normalizeRecruitTimeInput('2130'), '21:30');
  assert.equal(normalizeRecruitTimeInput('21時半'), '21:30');
  assert.equal(normalizeRecruitTimeInput('21時'), '21:00');
  assert.equal(normalizeRecruitTimeInput('21:00〜'), '21:00');
  assert.equal(normalizeRecruitTimeInput('今から'), '集まり次第');
  assert.equal(normalizeRecruitTimeInput(''), '集まり次第');
  assert.equal(normalizeRecruitTimeInput('明日21時'), '明日21時');
});

test('parseStartTime 21時半', () => {
  const iso = parseStartTime('21時半');
  assert.ok(iso);
  const jst = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  assert.equal(jst.getUTCHours(), 21);
  assert.equal(jst.getUTCMinutes(), 30);
});

test('スマート入力でフレックス・5vs5', () => {
  assert.equal(parseSmartRecruitInput('21時 フレックス').mode, 'フレックス');
  const five = parseSmartRecruitInput('5vs5 21時');
  assert.equal(five.mode, '5vs5');
  assert.equal(five.max, 10);
  assert.equal(parseSmartRecruitInput('', { mode: 'flex' }).mode, 'フレックス');
});

test('プリセット定義は残り、入口パネルはセレクト方式への入口2ボタン', () => {
  assert.equal(RECRUIT_PRESETS.flex.mode, 'フレックス');
  assert.equal(RECRUIT_PRESETS.five_vs_five.mode, '5vs5');
  assert.equal(RECRUIT_PRESETS.five_vs_five.maxCount, 10);
  const ids = buildRecruitEntryPanelPayload().components.flatMap((r) => r.components.map((c) => c.custom_id));
  assert.deepEqual(ids, ['portal_recruit', 'recruit_preset:detail']);
});

test('セレクト方式パネル: 3セレクト＋作成/細かく設定、初期選択と状態保持', () => {
  // JST 19:00 = UTC 10:00（定刻は全て未来）
  const now = new Date('2026-12-27T10:00:00Z');
  const payload = buildRecruitSelectPanelPayload({}, now);
  assert.equal(payload.flags, 64);
  const [modeSel, timeSel, rankSel] = payload.components.slice(0, 3).map((r) => r.components[0]);
  assert.deepEqual(modeSel.options.map((o) => o.value), ['normal_now', 'flex', 'aram', 'custom', 'five_vs_five']);
  assert.deepEqual(timeSel.options.map((o) => o.value), ['asap', 'plus30', 'plus60', '2000', '2100', '2130', '2200', '2300']);
  assert.deepEqual(rankSel.options.map((o) => o.value), ['none', 'gold']);
  // 初期選択: ノーマル / 集まり次第 / 不問
  assert.equal(modeSel.options.find((o) => o.default).value, 'normal_now');
  assert.equal(timeSel.options.find((o) => o.default).value, 'asap');
  assert.equal(rankSel.options.find((o) => o.default).value, 'none');
  const buttons = payload.components[3].components;
  assert.deepEqual(buttons.map((b) => b.custom_id), [
    'recruit_sel_create:normal_now:asap:none',
    'recruit_sel_detail:normal_now:asap:none',
  ]);

  // 選択状態は custom_id に保持され、default 表示も追随する
  const picked = buildRecruitSelectPanelPayload({ modeKey: 'flex', timeCode: '2130', rankCode: 'gold' }, now);
  const [m2, t2, r2] = picked.components.slice(0, 3).map((r) => r.components[0]);
  assert.equal(m2.custom_id, 'recruit_sel_mode:2130:gold');
  assert.equal(t2.custom_id, 'recruit_sel_time:flex:gold');
  assert.equal(r2.custom_id, 'recruit_sel_rank:flex:2130');
  assert.equal(m2.options.find((o) => o.default).value, 'flex');
  assert.equal(t2.options.find((o) => o.default).value, '2130');
  assert.equal(r2.options.find((o) => o.default).value, 'gold');
  assert.equal(picked.components[3].components[0].custom_id, 'recruit_sel_create:flex:2130:gold');
});

test('セレクト方式パネル: 過ぎた定刻は除外され、選択中でも集まり次第へ戻る', () => {
  // JST 21:45 = UTC 12:45
  const now = new Date('2026-12-27T12:45:00Z');
  const payload = buildRecruitSelectPanelPayload({ modeKey: 'custom', timeCode: '2100', rankCode: 'none' }, now);
  const timeSel = payload.components[1].components[0];
  assert.deepEqual(timeSel.options.map((o) => o.value), ['asap', 'plus30', 'plus60', '2200', '2300']);
  assert.equal(timeSel.options.find((o) => o.default).value, 'asap');
  assert.equal(payload.components[3].components[0].custom_id, 'recruit_sel_create:custom:asap:none');
});

test('ランク条件コード解決（ゴールド以下は条件として保存）', () => {
  assert.equal(resolveRecruitRankCode('gold'), 'ゴールド以下歓迎');
  assert.equal(resolveRecruitRankCode('none'), '');
  assert.equal(resolveRecruitRankCode('unknown'), '');
});

test('時刻ピッカー: 相対ボタンと過ぎた定刻の除外', () => {
  // JST 20:45 = UTC 11:45
  const now = new Date('2026-12-27T11:45:00Z');
  const payload = buildRecruitTimePickerPayload('flex', now);
  const ids = payload.components.flatMap((r) => r.components.map((c) => c.custom_id));
  assert.ok(ids.includes('recruit_time:flex:plus30'));
  assert.ok(ids.includes('recruit_time:flex:plus60'));
  assert.ok(!ids.includes('recruit_time:flex:2000'));
  assert.ok(ids.includes('recruit_time:flex:2100'));
  for (const row of payload.components) assert.ok(row.components.length <= 5);
});

test('resolveRecruitTimeCode 相対計算', () => {
  const now = new Date('2026-12-27T11:45:00Z'); // JST 20:45
  assert.equal(resolveRecruitTimeCode('plus30', now), '21:15');
  assert.equal(resolveRecruitTimeCode('plus60', now), '21:45');
  assert.equal(resolveRecruitTimeCode('2130', now), '21:30');
  assert.equal(resolveRecruitTimeCode('asap', now), '集まり次第');
});

test('詳細Modal初期値', () => {
  const modal = buildRecruitDetailModal(RECRUIT_PRESETS.flex);
  const byId = Object.fromEntries(
    modal.components.map((r) => [r.components[0].custom_id, r.components[0]]),
  );
  assert.equal(byId.mode.value, 'フレックス');
  assert.equal(byId.time.value, '集まり次第');
  assert.equal(byId.max.value, '5');
  const plain = buildRecruitDetailModal();
  const plainById = Object.fromEntries(
    plain.components.map((r) => [r.components[0].custom_id, r.components[0]]),
  );
  assert.equal(plainById.mode.value, 'ノーマル');
  assert.equal(plainById.max.value, undefined);
});
