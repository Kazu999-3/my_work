import test from 'node:test';
import assert from 'node:assert/strict';
import { apiErrorResponse, isSafeUserErrorMessage, safeErrorLabel } from '../apiError';

test('isSafeUserErrorMessage - 英語例外や内部DBエラーを拒否し日本語メッセージを許可する', () => {
  assert.equal(isSafeUserErrorMessage('TypeError: fetch failed'), false);
  assert.equal(isSafeUserErrorMessage('duplicate key value violates unique constraint'), false);
  assert.equal(isSafeUserErrorMessage('PGRST116: JSON object requested'), false);
  assert.equal(isSafeUserErrorMessage('relation "foo" does not exist'), false);
  assert.equal(isSafeUserErrorMessage(''), false);

  assert.equal(isSafeUserErrorMessage('⏳ Gemini APIの1日上限に達しました'), true);
  assert.equal(isSafeUserErrorMessage('⚠️ サーバーが一時的に混雑しています'), true);
  assert.equal(isSafeUserErrorMessage('対象データが見つかりません。'), true);
});

test('apiErrorResponse - 生の例外メッセージをクライアントへ返さずフォールバックを返す', async () => {
  const origErr = console.error;
  console.error = () => {};
  try {
    const res = apiErrorResponse(new Error('secret db password leak'), '処理に失敗しました。', 500, '[test]');
    assert.equal(res.status, 500);
    const json = await res.json();
    assert.equal(json.error, '処理に失敗しました。');
    assert.equal(json.success, undefined);

    const res2 = apiErrorResponse(new Error('⏳ 利用制限中です'), '失敗', 429, '[test]', {
      allowSafeJapanese: true,
      includeSuccessFalse: true,
    });
    assert.equal(res2.status, 429);
    const json2 = await res2.json();
    assert.equal(json2.success, false);
    assert.equal(json2.error, '⏳ 利用制限中です');
  } finally {
    console.error = origErr;
  }
});

test('safeErrorLabel - 安全な日本語のみ通し、生英語エラーは置換する', () => {
  assert.equal(safeErrorLabel(new Error('column x does not exist'), '保存失敗'), '保存失敗');
  assert.equal(safeErrorLabel(new Error('保存上限に達しました'), '保存失敗'), '保存上限に達しました');
});
