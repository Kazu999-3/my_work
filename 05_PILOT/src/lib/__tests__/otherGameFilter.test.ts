import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { detectOtherGameTitle, detectOtherGameArticle } from '@/lib/otherGameFilter';
import { evaluateAutoApproveEligibility } from '@/lib/autoApproveFilter';
import { evaluateAutoArchiveEligibility, planAutoDecompose } from '@/lib/reviewBacklogPolicy';

// SPEC 63: #40489「【TFT Season 18】…」が自動分解でLoL教本へ統合された再発防止
describe('otherGameFilter（別ゲーム判定・SPEC 63）', () => {
  it('TFT等別ゲームのタイトルを検出する', () => {
    const cases: [string, string][] = [
      ['【TFT Season 18】全シナジー・特性完全網羅！最強戦術バイブル', 'TFT'],
      ['TFT攻略 初心者向け構成ガイド', 'TFT'],
      ['Teamfight Tactics Set 18 Tier List Guide', 'TFT'],
      ['チームファイトタクティクス シーズン18解説', 'TFT'],
      ['【Wild Rift】アーリ完全攻略', 'Wild Rift'],
      ['VALORANT エイム講座', 'Valorant'],
      ['【ヴァロラント】立ち回り解説', 'Valorant'],
      ['Legends of Runeterra デッキガイド', 'Legends of Runeterra'],
      ['Dota 2 ジャングル講座', 'Dota'],
      ['モバレジェ ヒーロー解説', 'Mobile Legends'],
      ['ポケモンユナイト 立ち回り講座', 'Pokémon Unite'],
    ];
    for (const [title, game] of cases) {
      assert.equal(detectOtherGameTitle(title)?.game, game, title);
    }
  });

  it('LoL用語は誤判定しない', () => {
    for (const title of [
      'How to NEVER Lose Teamfights as AKALI | Complete Guide', // teamfight単体は集団戦
      '【LoL】チームファイトの勝ち方 徹底解説',
      'Smiteの使い方 ジャングル講座', // LoLのサモナースペル名
      'バロンの取り方とバロンバフの活かし方', // バロラントではない
      'Ahri Full Guide - How to Play Mid Lane',
      'パッチ26.23対応：ナミの序盤トレード',
    ]) {
      assert.equal(detectOtherGameTitle(title), null, title);
    }
    assert.equal(detectOtherGameTitle(''), null);
    assert.equal(detectOtherGameTitle(null), null);
  });

  it('タグでも検出する（本文は見ない）', () => {
    assert.equal(
      detectOtherGameArticle({ title: 'シナジー完全網羅', tags: ['TFT', 'ティアリスト'] })?.game,
      'TFT'
    );
    assert.equal(detectOtherGameArticle({ title: 'アーリ解説', tags: ['ミッド'] }), null);
    assert.equal(detectOtherGameArticle(null), null);
  });
});

const BODY = 'Lv3の02:55スカトル前に先着し、E > AA > QのバーストでHP40%を削る。'.repeat(20);
const TFT_ROW = {
  id: 40489,
  title: '【TFT Season 18】全シナジー・特性完全網羅！最強戦術バイブル',
  content: BODY,
  champion: 'KogMaw, Zyra, Rengar',
  tags: ['ティアリスト'],
  is_atomic: false,
  analysis_meta: { fact_count: 10 },
  created_at: '2026-12-20T00:00:00Z',
};

describe('別ゲーム記事の自動経路除外（SPEC 63）', () => {
  it('オートパス対象にならない（other_game）', () => {
    const res = evaluateAutoApproveEligibility(TFT_ROW, 'KogMaw');
    assert.equal(res.eligible, false);
    assert.equal(res.reason, 'other_game');
  });

  it('自動分解対象にならない（other_game）', () => {
    const res = planAutoDecompose(TFT_ROW, { currentCalendarPatch: '26.23' });
    assert.equal(res.eligible, false);
    assert.equal(res.skipReason, 'other_game');
  });

  it('自動アーカイブは日数問わず対象になる（other_game）', () => {
    const res = evaluateAutoArchiveEligibility(TFT_ROW, {
      now: new Date('2026-12-26T00:00:00Z'), // 作成6日後。90日未満でも対象
      currentCalendarPatch: '26.23',
    });
    assert.equal(res.eligible, true);
    assert.deepEqual(res.reasons, ['other_game']);
  });

  it('分割知見・アーカイブ済みの別ゲーム記事はアーカイブ対象外のまま', () => {
    const atomic = evaluateAutoArchiveEligibility({ ...TFT_ROW, is_atomic: true });
    assert.equal(atomic.eligible, false);
    const archived = evaluateAutoArchiveEligibility({
      ...TFT_ROW,
      tags: ['__AUTO_ARCHIVED__'],
    });
    assert.equal(archived.eligible, false);
  });
});
