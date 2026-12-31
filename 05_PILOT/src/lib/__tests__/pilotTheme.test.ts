import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveInitialTheme,
  PILOT_THEME_STORAGE_KEY,
} from '../usePilotTheme';

test('pilotTheme - defaults to light mode and only selects dark explicitly', () => {
  assert.equal(PILOT_THEME_STORAGE_KEY, 'pilot_theme');
  assert.equal(resolveInitialTheme(undefined), 'light');
  assert.equal(resolveInitialTheme(null), 'light');
  assert.equal(resolveInitialTheme(''), 'light');
  assert.equal(resolveInitialTheme('light'), 'light');
  assert.equal(resolveInitialTheme('unexpected'), 'light');
  assert.equal(resolveInitialTheme('dark'), 'dark');
});
