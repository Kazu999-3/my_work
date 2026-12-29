import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTEGRATE_EXCLUDED_TAGS,
  buildIntegrateBatchTagFilter,
} from '../knowledgeIntegrate';

test('同値分割: buildIntegrateBatchTagFilter は tags IS NULL を残しつつ分解・置換済みタグを除外する', () => {
  const filter = buildIntegrateBatchTagFilter();

  assert.ok(filter.startsWith('tags.is.null,and('), `先頭は tags.is.null,and( であるべき: ${filter}`);
  assert.ok(filter.endsWith(')'), `末尾は ) であるべき: ${filter}`);

  for (const tag of ['__DELETED__', '__MERGED__', '__INTEGRATED__', '__DECOMPOSED__', '__SUPERSEDED__']) {
    assert.ok(
      (INTEGRATE_EXCLUDED_TAGS as readonly string[]).includes(tag),
      `INTEGRATE_EXCLUDED_TAGS に ${tag} が含まれていること`
    );
    assert.ok(
      filter.includes(`tags.not.cs.{${tag}}`),
      `PostgREST フィルタに tags.not.cs.{${tag}} が含まれていること: ${filter}`
    );
  }
});
