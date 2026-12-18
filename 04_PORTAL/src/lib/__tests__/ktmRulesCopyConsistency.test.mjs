import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as canonical from '../../../../shared/ktm_rules_copy.mjs';
import * as portalCopy from '../ktm_rules_copy.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('copyConsistency: Portal側コピーが正本 shared/ktm_rules_copy.mjs と完全一致する', () => {
  const canonicalPath = path.resolve(__dirname, '../../../../shared/ktm_rules_copy.mjs');
  const portalPath = path.resolve(__dirname, '../ktm_rules_copy.mjs');

  const canonicalText = fs.readFileSync(canonicalPath, 'utf8');
  const portalText = fs.readFileSync(portalPath, 'utf8');

  assert.equal(portalText, canonicalText, '04_PORTAL/src/lib/ktm_rules_copy.mjs が shared/ktm_rules_copy.mjs と一致していません');
  assert.deepEqual(portalCopy.KTM_RULE_CONSTANTS, canonical.KTM_RULE_CONSTANTS);
  assert.deepEqual(portalCopy.KTM_RULE_COPY, canonical.KTM_RULE_COPY);
});
