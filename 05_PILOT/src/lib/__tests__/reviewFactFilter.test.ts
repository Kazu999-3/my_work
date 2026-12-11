import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isReadableJapaneseFact, partitionReadableFacts } from '@/app/admin/review/_review/factFilter';

describe('review factFilter（英語オウム返しゴミ除外）', () => {
  it('日本語を含むLoL戦術事実は有効と判定する', () => {
    assert.equal(
      isReadableJapaneseFact({
        category: 'build',
        claim: 'フローウォータースタッフを最優先で購入する',
        condition: null,
        reason: null,
        numbers: null,
        ts: '02:15',
        uncertain: false,
      }),
      true
    );

    // 英語の専門用語が混ざっていても日本語が2文字以上あれば有効
    assert.equal(
      isReadableJapaneseFact({
        category: 'skill',
        claim: 'Lv3でBotガンク',
        condition: null,
        reason: null,
        numbers: null,
        ts: null,
        uncertain: false,
      }),
      true
    );
  });

  it('英語のみのプロンプトオウム返しは無効と判定する', () => {
    assert.equal(
      isReadableJapaneseFact({
        category: 'mindset',
        claim: "Player's judgment on wave management, recall timing, skill usage order, item selection, and face-to-face trading conditions",
        condition: null,
        reason: null,
        numbers: null,
        ts: null,
        uncertain: false,
      }),
      false
    );

    assert.equal(
      isReadableJapaneseFact({
        category: 'build',
        claim: "Player's item selection reasoning",
        condition: null,
        reason: null,
        numbers: null,
        ts: null,
        uncertain: false,
      }),
      false
    );
  });

  it('混在配列から有効な日本語事実と除外件数を正確に分離する', () => {
    const res = partitionReadableFacts([
      { category: 'build', claim: "Player's item selection reasoning", condition: null, reason: null, numbers: null, ts: null, uncertain: false },
      { category: 'skill', claim: 'Eを付与した味方のAAにQを重ねる', condition: null, reason: null, numbers: null, ts: '04:10', uncertain: false },
      { category: 'macro', claim: "Player's teamfight strategy and rationale", condition: null, reason: null, numbers: null, ts: null, uncertain: false },
    ]);
    assert.equal(res.readable.length, 1);
    assert.ok(res.readable[0].claim?.includes('Eを付与した味方'));
    assert.equal(res.hiddenCount, 2);
  });

  it('空配列・null・undefinedでも安全に空結果を返す', () => {
    assert.deepEqual(partitionReadableFacts(null), { readable: [], hiddenCount: 0 });
    assert.deepEqual(partitionReadableFacts(undefined), { readable: [], hiddenCount: 0 });
    assert.deepEqual(partitionReadableFacts([]), { readable: [], hiddenCount: 0 });
  });
});
