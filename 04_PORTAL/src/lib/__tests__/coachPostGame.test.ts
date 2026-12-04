import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVisionComparisonBlock,
  POST_GAME_GROUNDING_RULES,
} from '../coachPostGame';
import { getPlayerStylePromptContext } from '../playerStyleProfile';

describe('Pilot 指示文45: coachPostGame 視界比較と根拠なし断定防止', () => {
  it('buildVisionComparisonBlock: 対面JGとの視界4指標と差分が正確に出力される（ノクターン戦相当）', () => {
    const block = buildVisionComparisonBlock(
      {
        championName: 'Zyra',
        visionScore: 77,
        wardsPlaced: 14,
        wardsKilled: 21,
        visionWardsBoughtInGame: 10,
      },
      {
        championName: 'Nocturne',
        visionScore: 55,
        wardsPlaced: 13,
        wardsKilled: 8,
        visionWardsBoughtInGame: 11,
      },
      48.4,
      true
    );

    assert.match(block, /視界スコア: 自分\(Zyra\) 77 \(1\.59\/分\) vs 敵JG\(Nocturne\) 55 \(1\.14\/分\) \[差 \+22\]/);
    assert.match(block, /ワード設置数: 自分 14本 vs 敵JG 13本 \[差 \+1\]/);
    assert.match(block, /ワード破壊数: 自分 21本 vs 敵JG 8本 \[差 \+13\]/);
    assert.match(block, /コントロールワード購入数: 自分 10本 vs 敵JG 11本 \[差 -1\]/);
    assert.match(block, /ワードの設置場所.*データは存在しない/);
  });

  it('buildVisionComparisonBlock: 対面データなし・試合時間0の境界値でも安全に動作する', () => {
    const block = buildVisionComparisonBlock(
      {
        championName: 'Zyra',
        visionScore: 0,
        wardsPlaced: 0,
        wardsKilled: 0,
        visionWardsBoughtInGame: 0,
      },
      null,
      0,
      false
    );

    assert.match(block, /視界スコア: 自分\(Zyra\) 0 \(0\.00\/分\)（対面データなし）/);
    assert.match(block, /ワード設置数: 自分 0本（対面データなし）/);
    assert.match(block, /ワード破壊数: 自分 0本（対面データなし）/);
    assert.match(block, /コントロールワード購入数: 自分 0本（対面データなし）/);
  });

  it('POST_GAME_GROUNDING_RULES: 事実全般の断定禁止・データ不在テーマの不採用・実数値根拠が明記されている', () => {
    assert.match(POST_GAME_GROUNDING_RULES, /入力データに無い事実全般を断定しない/);
    assert.match(POST_GAME_GROUNDING_RULES, /ワードの設置場所/);
    assert.match(POST_GAME_GROUNDING_RULES, /ディープワード/);
    assert.match(POST_GAME_GROUNDING_RULES, /改善アクション・次戦アクション/);
    assert.match(POST_GAME_GROUNDING_RULES, /データなし/);
    assert.match(POST_GAME_GROUNDING_RULES, /視界データ（試合データの実測）/);
    assert.match(POST_GAME_GROUNDING_RULES, /チーム状況/);
  });

  it('getPlayerStylePromptContext: 視界の固定比率やディープワード強制アクションを含まない', () => {
    const ctx = getPlayerStylePromptContext();
    assert.doesNotMatch(ctx, /視界の76%/);
    assert.doesNotMatch(ctx, /敵陣ディープ視界/);
    assert.doesNotMatch(ctx, /必ず「1周目ファーム完了後/);
  });
});
