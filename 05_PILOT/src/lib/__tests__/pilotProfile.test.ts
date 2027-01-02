import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PILOT_PROFILE,
  PRESET_RIOT_ACCOUNTS,
  getNextPresetRiotId,
  normalizePilotMainRole,
  normalizePilotProfile,
  normalizeRiotIdString,
  togglePresetRiotId,
} from '../pilotProfile';

describe('pilotProfile', () => {
  it('normalizeRiotIdString で名前#タグを正規化し不正値を弾く', () => {
    assert.equal(normalizeRiotIdString('  Kazurin # JP1 '), 'Kazurin#JP1');
    assert.equal(normalizeRiotIdString('InvalidName'), '');
    assert.equal(normalizeRiotIdString('#JP1'), '');
    assert.equal(normalizeRiotIdString('Kazurin#'), '');
  });

  it('normalizePilotMainRole でロール表記ゆれを吸収する', () => {
    assert.equal(normalizePilotMainRole('JUNGLE'), 'JG');
    assert.equal(normalizePilotMainRole('bottom'), 'ADC');
    assert.equal(normalizePilotMainRole('UTILITY'), 'SUP');
    assert.equal(normalizePilotMainRole('unknown'), 'JG');
  });

  it('normalizePilotProfile で重複サブ垢や欠損フィールドを安全に補完する', () => {
    const out = normalizePilotProfile({
      riotId: 'Kazurin#JP1',
      subRiotIds: ['kazurin#jp1', 'Kazu#4036', 'kazu#4036', 'invalid'],
      mainRole: 'MIDDLE',
      poolMode: 'favorites',
      adminMenuVisible: 1,
      onboardedAt: '2026-12-12T10:00:00Z',
    });
    assert.deepEqual(out, {
      riotId: 'Kazurin#JP1',
      subRiotIds: ['Kazu#4036'],
      mainRole: 'MID',
      poolMode: 'favorites',
      adminMenuVisible: true,
      onboardedAt: '2026-12-12T10:00:00Z',
    });
    assert.deepEqual(normalizePilotProfile(null), DEFAULT_PILOT_PROFILE);
  });

  it('togglePresetRiotId / getNextPresetRiotId で2アカウントを確実に往復切替する', () => {
    assert.equal(PRESET_RIOT_ACCOUNTS.length, 2);
    assert.equal(togglePresetRiotId('Kazurin#4036'), 'Kazu#4036');
    assert.equal(togglePresetRiotId('  kazurin#4036  '), 'Kazu#4036');
    assert.equal(togglePresetRiotId('Kazu#4036'), 'Kazurin#4036');
    assert.equal(togglePresetRiotId(''), 'Kazurin#4036');
    assert.equal(togglePresetRiotId('Other#JP1'), 'Kazurin#4036');
    assert.equal(getNextPresetRiotId('Kazurin#4036').shortLabel, 'Kazu');
  });
});
