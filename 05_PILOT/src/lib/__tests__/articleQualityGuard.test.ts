import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectNumericDirectionMismatch,
  isGenericTopicMismatchedChampion,
} from '../articleQualityGuard';
import {
  evaluateDecomposedInsightQuality,
  buildChildInheritedFacts,
  ensureInsightTimestampLink,
} from '../knowledgeDecompose';
import { evaluateAutoApproveEligibility } from '../autoApproveFilter';

test('detectNumericDirectionMismatch - 実例(ID=45156)の増減矛盾を検出し正常文は通す', () => {
  const bad = detectNumericDirectionMismatch(
    'Wスキルのクールダウンも35-38秒から23-26秒へと増加しています。',
  );
  assert.equal(bad.matched, true);
  assert.ok(bad.excerpt?.includes('増加'));

  const bad2 = detectNumericDirectionMismatch('ダメージが60から80に減少しました。');
  assert.equal(bad2.matched, true);

  const ok1 = detectNumericDirectionMismatch(
    'Wスキルのクールダウンも35-38秒から23-26秒へと短縮されています。',
  );
  assert.equal(ok1.matched, false);

  const ok2 = detectNumericDirectionMismatch('ダメージが60から80へと増加しました。');
  assert.equal(ok2.matched, false);
});

test('isGenericTopicMismatchedChampion - 実例(ID=45162)の汎用動画誤分類を検出し特化記事は通す', () => {
  assert.equal(
    isGenericTopicMismatchedChampion(
      '2027年最新ソロQ撤退戦略：連敗を物理的に遮断しMMRを保護する「勝率固定」バイブル',
      'Ashe',
      'アッシュ',
      [{ subject_champion: 'Ashe' }, { subject_champion: null }, { subject_champion: null }],
    ),
    true,
  );

  // タイトルに日本語名あり → 誤分類ではない
  assert.equal(
    isGenericTopicMismatchedChampion('アッシュ完全攻略：連敗を抜ける立ち回り', 'Ashe', 'アッシュ', []),
    false,
  );

  // facts の過半数が主題チャンプ → 正当な特化記事
  assert.equal(
    isGenericTopicMismatchedChampion(
      '2027年最新ソロQ撤退戦略と立ち回り',
      'Ashe',
      'アッシュ',
      [{ subject_champion: 'Ashe' }, { subject_champion: 'Ashe' }],
    ),
    false,
  );
});

test('evaluateDecomposedInsightQuality - 数値矛盾を含む分解知見を除外する', () => {
  const body =
    'パッチ26.08ではメルのWスキルのクールダウンが35-38秒から23-26秒へと増加しています。' +
    '対面がメルだった場合、Wを使った直後にガンクを合わせるのが基本です。' +
    'Lv6以降はRの反撃があるため、味方JGのCCが入るタイミングまで主要スキルを温存し、サイドレーンで孤立した場面を優先的にキャッチします。' +
    'トレード前には敵のQのダメージ低下も加味して強気にレーン主導権を取りに行き、ドラゴン湧き60秒前にリコールしてテンポを整えましょう。' +
    'さらに中盤の集団戦では敵メルのフラッシュの有無を常に確認し、サイドウェーブを押し込んだ後に視界の暗いブッシュから人数有利を作って仕掛けるのが再現性の高い勝ちパターンです。';
  const res = evaluateDecomposedInsightQuality({
    title: '【パッチ26.08】メル対策',
    content: body,
    champion: 'Mel',
  });
  assert.equal(res.eligible, false);
  assert.ok(res.reason?.startsWith('numeric_contradiction'));
});

test('evaluateAutoApproveEligibility - 数値矛盾・汎用誤分類を自動承認から除外する', () => {
  const numericBad = evaluateAutoApproveEligibility(
    {
      id: 99991,
      title: 'メル パッチ26.08 解説',
      champion: 'Mel',
      content:
        'Wスキルのクールダウンも35-38秒から23-26秒へと増加しています。' + 'Lv3でトレードを仕掛ける。'.repeat(50),
      created_at: new Date().toISOString(),
    },
    'Mel',
  );
  assert.equal(numericBad.eligible, false);
  assert.equal(numericBad.reason, 'numeric_contradiction');

  const genericBad = evaluateAutoApproveEligibility(
    {
      id: 99992,
      title: '2027年最新ソロQ撤退戦略：連敗を物理的に遮断しMMRを保護する',
      champion: 'Ashe',
      content: '2連敗で即終了する撤退ルールがMMR保護に有効です。'.repeat(30),
      analysis_meta: { facts: [{ subject_champion: null }, { subject_champion: null }] },
      created_at: new Date().toISOString(),
    },
    'Ashe',
  );
  assert.equal(genericBad.eligible, false);
  assert.equal(genericBad.reason, 'generic_topic_champ_mismatch');
});

test('buildChildInheritedFacts & ensureInsightTimestampLink - 親facts継承と時刻リンク補完', () => {
  const parentFacts = [
    { subject_champion: 'JarvanIV', enemy_champion: 'Poppy', claim: 'Wを見てからEQする', ts: '04:12', reason: 'EQが止められる' },
    { subject_champion: 'LeeSin', claim: '赤バフスタート', ts: '01:05' },
  ];
  const inherited = buildChildInheritedFacts(parentFacts, {
    champion: 'JarvanIV',
    enemyChampion: 'Poppy',
    title: '【対面対策】J4 vs ポッピー',
  });
  assert.equal(inherited.length, 1);
  assert.equal(inherited[0].ts, '04:12');

  const fallback = buildChildInheritedFacts([], {
    champion: 'Mel',
    title: 'メル対策',
    actionTrigger: 'W使用後23秒間は強気に仕掛ける',
    ts: '06:56',
  });
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].action_trigger, 'W使用後23秒間は強気に仕掛ける');

  const withLink = ensureInsightTimestampLink('本文です。', 'https://www.youtube.com/watch?v=hjnPKQ3AWmo', '06:56');
  assert.ok(withLink.includes('[▶ 06:56](https://youtu.be/hjnPKQ3AWmo?t=416)'));

  const alreadyLinked = ensureInsightTimestampLink('本文 [▶ 01:00](https://youtu.be/hjnPKQ3AWmo?t=60)', 'https://www.youtube.com/watch?v=hjnPKQ3AWmo', '06:56');
  assert.ok(!alreadyLinked.includes('06:56'), '既存リンクあり時は重複付与しない');
});
