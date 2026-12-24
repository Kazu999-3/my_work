import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAutoApproveEligibility } from '@/lib/autoApproveFilter';

const DENSE_BODY = `
# ⚡ 0秒ロード画面チートシート
- 勝ち筋: Lv3 の 02:55 スカトル前にトップ側へ先着し、E > AA > Q のバーストでHP40%を削る。
- 初手ルート: 赤バフ 01:30 → クルーグ 01:55 → ラプター 02:20 → ウルフ 02:40 → スカトル 02:55。
- キルライン: 敵HP55%以下かつフラッシュ落ち（CD300秒）のタイミングで Q > W > E > R で確殺。
- ビルド: 1コア目にフローウォータースタッフ（2250G）を最優先で購入し、スキルヘイスト20を確保。
`.repeat(5);

describe('autoApproveFilter（安全自動承認の判定）', () => {
  it('単一チャンプ・800字以上・密度合格・現行パッチ相当の記事は自動承認対象になる', () => {
    const res = evaluateAutoApproveEligibility(
      {
        id: 1,
        title: 'パッチ26.23対応：ナミの序盤トレード完全ガイド',
        content: DENSE_BODY,
        champion: 'Nami',
        tags: ['LoL攻略'],
        is_atomic: false,
        created_at: '2026-12-10T00:00:00Z',
      },
      'Nami',
      { minLength: 800, excludeOldPatch: true, currentCalendarPatch: '26.23' }
    );
    assert.equal(res.eligible, true);
  });

  it('旧パッチ記事（3パッチ以上前）は安全のため自動承認から除外する', () => {
    const res = evaluateAutoApproveEligibility(
      {
        id: 2,
        title: 'パッチ26.14対応：ナミのE最大化ビルド',
        content: DENSE_BODY,
        champion: 'Nami',
        tags: ['LoL攻略'],
        is_atomic: false,
        created_at: '2026-11-22T00:00:00Z',
      },
      'Nami',
      { minLength: 800, excludeOldPatch: true, currentCalendarPatch: '26.23' }
    );
    assert.equal(res.eligible, false);
    assert.equal(res.reason, 'old_patch');
  });

  it('Unknown・複数チャンピオン・ティアリストタグ・短文・削除済みタグはすべて除外する', () => {
    assert.equal(
      evaluateAutoApproveEligibility(
        { id: 3, title: 'テスト', content: DENSE_BODY, champion: 'Unknown', tags: [], created_at: '2026-12-10T00:00:00Z' },
        null,
        { currentCalendarPatch: '26.23' }
      ).eligible,
      false
    );

    assert.equal(
      evaluateAutoApproveEligibility(
        { id: 4, title: '最強JGティアリスト', content: DENSE_BODY, champion: 'LeeSin', tags: ['複数チャンピオン'], created_at: '2026-12-10T00:00:00Z' },
        'LeeSin',
        { currentCalendarPatch: '26.23' }
      ).reason,
      'multi_champion_tag'
    );

    assert.equal(
      evaluateAutoApproveEligibility(
        { id: 5, title: '短い記事', content: '短い本文です。', champion: 'Nami', tags: [], created_at: '2026-12-10T00:00:00Z' },
        'Nami',
        { minLength: 800, currentCalendarPatch: '26.23' }
      ).reason,
      'too_short'
    );

    assert.equal(
      evaluateAutoApproveEligibility(
        { id: 6, title: '削除済み', content: DENSE_BODY, champion: 'Nami', tags: ['__DELETED__'], created_at: '2026-12-10T00:00:00Z' },
        'Nami',
        { currentCalendarPatch: '26.23' }
      ).reason,
      'superseded_or_deleted'
    );
  });

  it('triage=skip（事実不足）は文字数・密度を通っても自動承認から除外する（SPEC 58）', () => {
    const res = evaluateAutoApproveEligibility(
      {
        id: 7,
        title: 'パッチ26.23対応：ナミの序盤トレード',
        content: DENSE_BODY,
        champion: 'Nami',
        tags: [],
        analysis_meta: { fact_count: 1 },
        created_at: '2026-12-10T00:00:00Z',
      },
      'Nami',
      { minLength: 800, currentCalendarPatch: '26.23' }
    );
    assert.equal(res.eligible, false);
    assert.equal(res.reason, 'triage_skip');
  });

  it('第二パス: 400字以上かつ事実8件以上なら800字未満でも対象になる（SPEC 58）', () => {
    const shortDense = DENSE_BODY.slice(0, DENSE_BODY.length / 5 * 2); // 2ブロック分=530字、文末で終わる
    assert.ok(shortDense.trim().length >= 400 && shortDense.trim().length < 800);
    const res = evaluateAutoApproveEligibility(
      {
        id: 8,
        title: 'パッチ26.23対応：ナミの序盤トレード',
        content: shortDense,
        champion: 'Nami',
        tags: [],
        analysis_meta: { fact_count: 8 },
        created_at: '2026-12-10T00:00:00Z',
      },
      'Nami',
      { minLength: 800, currentCalendarPatch: '26.23' }
    );
    assert.equal(res.eligible, true);
    assert.equal(res.pass, 2);

    // 事実7件では第二パスに入らない
    const res7 = evaluateAutoApproveEligibility(
      {
        id: 9,
        title: 'パッチ26.23対応：ナミの序盤トレード',
        content: shortDense,
        champion: 'Nami',
        tags: [],
        analysis_meta: { fact_count: 7 },
        created_at: '2026-12-10T00:00:00Z',
      },
      'Nami',
      { minLength: 800, currentCalendarPatch: '26.23' }
    );
    assert.equal(res7.eligible, false);
    assert.equal(res7.reason, 'too_short');

    // 400字未満は事実が多くても対象外
    const resShort = evaluateAutoApproveEligibility(
      {
        id: 10,
        title: 'パッチ26.23対応：ナミの序盤トレード',
        content: DENSE_BODY.slice(0, DENSE_BODY.length / 5), // 1ブロック分=264字
        champion: 'Nami',
        tags: [],
        analysis_meta: { fact_count: 12 },
        created_at: '2026-12-10T00:00:00Z',
      },
      'Nami',
      { minLength: 800, currentCalendarPatch: '26.23' }
    );
    assert.equal(resShort.eligible, false);
    assert.equal(resShort.reason, 'too_short');
  });

  it('champion欄がUnknownでも本文検出で1体に特定できていれば対象になる（SPEC 58）', () => {
    const res = evaluateAutoApproveEligibility(
      {
        id: 11,
        title: 'パッチ26.23対応：ナミの序盤トレード完全ガイド',
        content: DENSE_BODY,
        champion: 'Unknown',
        tags: [],
        created_at: '2026-12-10T00:00:00Z',
      },
      'Nami',
      { minLength: 800, currentCalendarPatch: '26.23' }
    );
    assert.equal(res.eligible, true);
    assert.equal(res.pass, 1);
  });
});
