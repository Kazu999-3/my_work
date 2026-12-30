import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// SPEC 82: coach_analyses に存在しない列（match_classification / timing_comparison）を
// select すると PostgREST エラーで API 全体が500になり、試合後タブにエラー帯が出続けた。
// 列をDBへ追加するマイグレーションと書き込みが揃うまで、select に含めないことを固定する。
// npm test は 05_PILOT ルートから実行される前提
const readRoute = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

function selectStrings(source: string): string[] {
  const matches = source.matchAll(/\.select\(\s*'([^']*)'\s*\)/g);
  return [...matches].map((m) => m[1]);
}

test('coach/reviews の select に存在しない列を含めない', () => {
  const source = readRoute('src/app/api/coach/reviews/route.ts');
  const columns = source.match(/COACH_(?:HISTORY|TRENDS)_COLUMNS =\s*\n?\s*'([^']*)'/g) || [];
  assert.equal(columns.length, 2);
  for (const line of columns) {
    assert.ok(!line.includes('match_classification'), line);
    assert.ok(!line.includes('timing_comparison'), line);
  }
});

test('overlay/coach-bridge の coach_analyses select に存在しない列を含めない', () => {
  const source = readRoute('src/app/api/overlay/coach-bridge/route.ts');
  for (const sel of selectStrings(source)) {
    assert.ok(!sel.includes('match_classification'), sel);
    assert.ok(!sel.includes('timing_comparison'), sel);
  }
});
