import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAutoArchiveEligibility,
  computeReviewPriority,
  planAutoDecompose,
  estimateUnknownChampion,
  AUTO_ARCHIVED_TAG,
} from '@/lib/reviewBacklogPolicy';

const NOW = new Date('2026-12-24T00:00:00Z');
const BODY = 'Lv3の02:55スカトル前に先着し、E > AA > QのバーストでHP40%を削る。'.repeat(20);

function row(overrides: Record<string, any> = {}) {
  return {
    id: 1,
    title: 'パッチ26.23対応：ナミの序盤トレード',
    content: BODY,
    tags: [] as string[],
    is_atomic: false,
    analysis_meta: { fact_count: 10 },
    created_at: '2026-08-01T00:00:00Z', // NOWから145日前
    ...overrides,
  };
}

describe('reviewBacklogPolicy（自動アーカイブ判定・SPEC 58）', () => {
  it('90日超かつtriage=skipなら対象（理由はtriage_skipのみ）', () => {
    const res = evaluateAutoArchiveEligibility(row({ analysis_meta: { fact_count: 1 } }), {
      now: NOW,
      currentCalendarPatch: '26.23',
    });
    assert.equal(res.eligible, true);
    assert.deepEqual(res.reasons, ['triage_skip']);
    assert.ok(res.ageDays > 90);
  });

  it('90日超かつ旧パッチなら対象（理由はold_patchのみ）', () => {
    const res = evaluateAutoArchiveEligibility(row({ title: 'パッチ26.1対応：ナミの序盤トレード' }), {
      now: NOW,
      currentCalendarPatch: '26.23',
    });
    assert.equal(res.eligible, true);
    assert.deepEqual(res.reasons, ['old_patch']);
  });

  it('両方に当てはまれば理由が2つ付く', () => {
    const res = evaluateAutoArchiveEligibility(
      row({ title: 'パッチ26.1対応：ナミの序盤トレード', analysis_meta: { fact_count: 1 } }),
      { now: NOW, currentCalendarPatch: '26.23' }
    );
    assert.equal(res.eligible, true);
    assert.deepEqual(res.reasons, ['triage_skip', 'old_patch']);
  });

  it('90日以内は理由があっても対象外（ちょうど90日も対象外）', () => {
    const recent = evaluateAutoArchiveEligibility(
      row({ created_at: '2026-12-01T00:00:00Z', analysis_meta: { fact_count: 1 } }),
      { now: NOW, currentCalendarPatch: '26.23' }
    );
    assert.equal(recent.eligible, false);
    assert.equal(recent.skipReason, 'not_old_enough');

    const exactly90 = evaluateAutoArchiveEligibility(
      row({ created_at: '2026-09-25T00:00:00Z', analysis_meta: { fact_count: 1 } }),
      { now: NOW, currentCalendarPatch: '26.23' }
    );
    assert.equal(exactly90.ageDays, 90);
    assert.equal(exactly90.eligible, false);

    const day91 = evaluateAutoArchiveEligibility(
      row({ created_at: '2026-09-24T00:00:00Z', analysis_meta: { fact_count: 1 } }),
      { now: NOW, currentCalendarPatch: '26.23' }
    );
    assert.equal(day91.ageDays, 91);
    assert.equal(day91.eligible, true);
  });

  it('古くてもtriageがskipでなく旧パッチでもなければ対象外', () => {
    const res = evaluateAutoArchiveEligibility(row(), { now: NOW, currentCalendarPatch: '26.23' });
    assert.equal(res.eligible, false);
    assert.equal(res.skipReason, 'no_archive_reason');
  });

  it('分割知見・アーカイブ済み・削除済みタグは対象外', () => {
    const opts = { now: NOW, currentCalendarPatch: '26.23' };
    assert.equal(
      evaluateAutoArchiveEligibility(row({ is_atomic: true, analysis_meta: { fact_count: 1 } }), opts).skipReason,
      'atomic_item'
    );
    assert.equal(
      evaluateAutoArchiveEligibility(row({ tags: [AUTO_ARCHIVED_TAG], analysis_meta: { fact_count: 1 } }), opts).skipReason,
      'already_archived'
    );
    assert.equal(
      evaluateAutoArchiveEligibility(row({ tags: ['__DELETED__'], analysis_meta: { fact_count: 1 } }), opts).skipReason,
      'superseded_or_deleted'
    );
  });
});

describe('computeReviewPriority（優先度ソート・SPEC 58）', () => {
  it('triage＞鮮度＞経過日数の順で効き、下位軸が上位軸を逆転させない', () => {
    const approveFresh = computeReviewPriority({ triage: 'approve', freshness: 'fresh', created_at: '2026-12-24T00:00:00Z', now: NOW });
    const checkFreshOld = computeReviewPriority({ triage: 'check', freshness: 'fresh', created_at: '2026-08-01T00:00:00Z', now: NOW });
    const skipStaleOld = computeReviewPriority({ triage: 'skip', freshness: 'stale', created_at: '2026-08-01T00:00:00Z', now: NOW });
    assert.ok(approveFresh > checkFreshOld);
    assert.ok(checkFreshOld > skipStaleOld);

    // 経過日数は上限40: approve×stale×古い(340) < approve×moderate×新しい(350)
    const approveStaleOld = computeReviewPriority({ triage: 'approve', freshness: 'stale', created_at: '2026-08-01T00:00:00Z', now: NOW });
    const approveModerateNew = computeReviewPriority({ triage: 'approve', freshness: 'moderate', created_at: '2026-12-24T00:00:00Z', now: NOW });
    assert.equal(approveStaleOld, 340);
    assert.ok(approveStaleOld < approveModerateNew);

    // 同条件では古い方が先
    const older = computeReviewPriority({ triage: 'check', freshness: 'moderate', created_at: '2026-12-01T00:00:00Z', now: NOW });
    const newer = computeReviewPriority({ triage: 'check', freshness: 'moderate', created_at: '2026-12-20T00:00:00Z', now: NOW });
    assert.ok(older > newer);
  });
});

const LONG_BODY = BODY.repeat(2); // 800字超（第一パス）
const GENERIC_TITLE = 'パッチ26.23対応：序盤の立ち回りまとめ';

function multiRow(overrides: Record<string, any> = {}) {
  return row({ title: GENERIC_TITLE, content: LONG_BODY, champion: 'Unknown', ...overrides });
}

describe('planAutoDecompose（複数チャンプ自動分解の対象判定・分解案・SPEC 58 §3.6）', () => {
  it('champion欄が複数指定なら対象になり、分解先が欄指定の2体になる', () => {
    const res = planAutoDecompose(multiRow({ champion: 'Nami, Lulu' }), { currentCalendarPatch: '26.23' });
    assert.equal(res.eligible, true);
    assert.equal(res.pass, 1);
    assert.deepEqual(res.champions.map((c) => c.id), ['Nami', 'Lulu']);
    assert.deepEqual(res.champions.map((c) => c.nameJa), ['ナミ', 'ルル']);
    assert.ok(res.champions.every((c) => c.sources.includes('column')));
  });

  it('champion欄の日本語名指定もIDに正規化される', () => {
    const res = planAutoDecompose(multiRow({ champion: 'ナミ、ルル' }), { currentCalendarPatch: '26.23' });
    assert.equal(res.eligible, true);
    assert.deepEqual(res.champions.map((c) => c.id), ['Nami', 'Lulu']);
  });

  it('ティアリストタグ＋タイトル検出3体なら対象になり、分解先は検出順に並ぶ', () => {
    const res = planAutoDecompose(
      multiRow({ title: 'パッチ26.23 サポート ティアリスト ナミ ルル ラックス', tags: ['ティアリスト'] }),
      { currentCalendarPatch: '26.23' }
    );
    assert.equal(res.eligible, true);
    assert.deepEqual(res.champions.map((c) => c.id), ['Nami', 'Lulu', 'Lux']);
    assert.ok(res.champions.every((c) => c.sources.includes('title_summary')));
  });

  it('抽出事実の主語から分解先を特定し、対面チャンプは分解先に含めない', () => {
    const facts = [
      { subject_champion: 'ナミ', enemy_champion: 'ラックス', claim: 'a' },
      { subject_champion: 'ナミ', enemy_champion: 'ラックス', claim: 'b' },
      { subject_champion: 'ナミ', claim: 'c' },
      { subject_champion: 'ルル', claim: 'd' },
      { subject_champion: 'ルル', claim: 'e' },
    ];
    const res = planAutoDecompose(
      multiRow({ tags: ['複数チャンピオン'], analysis_meta: { fact_count: 10, facts } }),
      { currentCalendarPatch: '26.23' }
    );
    assert.equal(res.eligible, true);
    assert.deepEqual(
      res.champions.map((c) => [c.id, c.factCount]),
      [['Nami', 3], ['Lulu', 2]]
    );
  });

  it('単一チャンプ確定記事は対象外（not_multi_champion）', () => {
    const res = planAutoDecompose(multiRow({ champion: 'Nami' }), { currentCalendarPatch: '26.23' });
    assert.equal(res.eligible, false);
    assert.equal(res.skipReason, 'not_multi_champion');
    assert.equal(res.isMultiChampion, false);
  });

  it('複数指定でも分解先を2体以上特定できなければ対象外', () => {
    const res = planAutoDecompose(multiRow({ champion: 'Nami', tags: ['複数チャンピオン'] }), {
      currentCalendarPatch: '26.23',
    });
    assert.equal(res.eligible, false);
    assert.equal(res.skipReason, 'multi_champions_unidentified');
    assert.equal(res.champions.length, 1);
  });

  it('品質ゲート: triage=skip・文字数不足・旧パッチは対象外、第二パスは対象', () => {
    const opts = { currentCalendarPatch: '26.23' };
    const skip = planAutoDecompose(
      multiRow({ champion: 'Nami, Lulu', content: BODY, analysis_meta: { fact_count: 1 } }),
      opts
    );
    assert.equal(skip.skipReason, 'triage_skip');

    const tooShort = planAutoDecompose(multiRow({ champion: 'Nami, Lulu', content: BODY.repeat(1).slice(0, 369) + '。' }), opts);
    assert.equal(tooShort.eligible, false);
    assert.equal(tooShort.skipReason, 'too_short');

    const secondPass = planAutoDecompose(multiRow({ champion: 'Nami, Lulu', content: BODY.slice(0, 600) + '。' }), opts);
    assert.equal(secondPass.eligible, true);
    assert.equal(secondPass.pass, 2);

    const oldPatch = planAutoDecompose(
      multiRow({ champion: 'Nami, Lulu', title: 'パッチ26.1対応：序盤の立ち回りまとめ' }),
      opts
    );
    assert.equal(oldPatch.skipReason, 'old_patch');
    const oldPatchAllowed = planAutoDecompose(
      multiRow({ champion: 'Nami, Lulu', title: 'パッチ26.1対応：序盤の立ち回りまとめ' }),
      { ...opts, excludeOldPatch: false }
    );
    assert.equal(oldPatchAllowed.eligible, true);
  });

  it('分割知見・アーカイブ済み・分解済みタグは対象外', () => {
    const opts = { currentCalendarPatch: '26.23' };
    assert.equal(planAutoDecompose(multiRow({ champion: 'Nami, Lulu', is_atomic: true }), opts).skipReason, 'atomic_item');
    assert.equal(
      planAutoDecompose(multiRow({ champion: 'Nami, Lulu', tags: [AUTO_ARCHIVED_TAG] }), opts).skipReason,
      'already_archived'
    );
    assert.equal(
      planAutoDecompose(multiRow({ champion: 'Nami, Lulu', tags: ['__DECOMPOSED__'] }), opts).skipReason,
      'superseded_or_deleted'
    );
  });
});

describe('estimateUnknownChampion（未特定記事の推定・SPEC 58 §3.6）', () => {
  const opts = { currentCalendarPatch: '26.23' };

  it('主語事実が1体に寄っていれば1体推定になり、オートパス品質も判定する', () => {
    const facts = [
      { subject_champion: 'ナミ', claim: 'a' },
      { subject_champion: 'ナミ', claim: 'b' },
      { subject_champion: 'ナミ', claim: 'c' },
      { subject_champion: 'ナミ', claim: 'd' },
      { subject_champion: 'ルル', claim: 'e' },
    ];
    const res = estimateUnknownChampion(
      multiRow({ analysis_meta: { fact_count: 10, facts } }),
      opts
    );
    assert.equal(res.isUnknown, true);
    assert.equal(res.classification, 'single_candidate');
    assert.equal(res.candidates[0].id, 'Nami');
    assert.equal(res.candidates[0].factCount, 4);
    assert.equal(res.autoPassReady, true);
  });

  it('主語事実が2体に分かれれば複数候補になる', () => {
    const facts = [
      { subject_champion: 'ナミ', claim: 'a' },
      { subject_champion: 'ナミ', claim: 'b' },
      { subject_champion: 'ルル', claim: 'c' },
      { subject_champion: 'ルル', claim: 'd' },
    ];
    const res = estimateUnknownChampion(multiRow({ analysis_meta: { fact_count: 10, facts } }), opts);
    assert.equal(res.isUnknown, true);
    assert.equal(res.classification, 'multi_candidate');
    assert.equal(res.autoPassReady, undefined);
  });

  it('本文言及が1体に寄っていれば1体推定になる（要約にはチャンプ名を出さない）', () => {
    const intro = '序盤のレーン戦では、ウェーブの押し引きと視界の取り方で主導権が決まる。'.repeat(10);
    const mentions = 'ナミのQは相手の前進に合わせて置くと当てやすい。'.repeat(6) + 'ルルは味方への付与が中心になる。';
    const res = estimateUnknownChampion(
      multiRow({ content: `${intro}\n\n${mentions}\n\n${LONG_BODY}` }),
      opts
    );
    assert.equal(res.isUnknown, true);
    assert.equal(res.classification, 'single_candidate');
    assert.equal(res.candidates[0].id, 'Nami');
    assert.ok(res.candidates[0].mentionCount >= 6);
  });

  it('材料がなければ推定不可', () => {
    const res = estimateUnknownChampion(multiRow(), opts);
    assert.equal(res.isUnknown, true);
    assert.equal(res.classification, 'unidentified');
    assert.deepEqual(res.candidates, []);
  });

  it('タイトルで特定できる記事・欄が有効な記事・複数記事は未特定ではない', () => {
    assert.equal(
      estimateUnknownChampion(multiRow({ title: 'パッチ26.23対応：ナミの序盤トレード' }), opts).isUnknown,
      false
    );
    assert.equal(estimateUnknownChampion(multiRow({ champion: 'Nami' }), opts).isUnknown, false);
    assert.equal(estimateUnknownChampion(multiRow({ champion: 'Nami, Lulu' }), opts).isUnknown, false);
    assert.equal(
      estimateUnknownChampion(multiRow({ tags: ['複数チャンピオン'] }), opts).isUnknown,
      false
    );
  });
});
