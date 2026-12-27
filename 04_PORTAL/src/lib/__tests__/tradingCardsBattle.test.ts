import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DECK_ROLES,
  evaluateDeckMember,
  buildCpuOpponentTeam,
  simulateDreamTeamBattle,
  evaluateFantasySettlement,
} from '../tradingCardsBattle';
import type { PlayerCardCatalogItem } from '../tradingCards';

const sampleCatalog: PlayerCardCatalogItem[] = DECK_ROLES.map((role, idx) => ({
  playerId: idx + 1,
  playerName: `選手${role}`,
  mainRole: role,
  highestRank: 'PLATINUM',
  mmr: 1500,
  totalGames: 10,
  winRate: 60,
  avgKda: 3.5,
  atk: 75,
  def: 72,
  spd: 74,
  overall: 74,
  condition: idx === 0 ? 'hot' : 'normal',
  recentWins: 4,
  recentGames: 5,
  signatureChamp: 'Ahri',
}));

test('evaluateDeckMember: レーン一致・レアリティ・Foil・絶好調ボーナスが正しく加算される', () => {
  const matched = evaluateDeckMember(
    'TOP',
    { playerId: 1, playerName: '選手TOP', rarity: 'SSR', isFoil: true },
    sampleCatalog[0]
  );
  const mismatched = evaluateDeckMember(
    'SUP',
    { playerId: 1, playerName: '選手TOP', rarity: 'N', isFoil: false },
    sampleCatalog[0]
  );
  assert.equal(matched.roleMatched, true);
  assert.equal(mismatched.roleMatched, false);
  assert.ok(matched.power > mismatched.power + 15);
});

test('simulateDreamTeamBattle: 5v5オートバトルが3フェーズログ・5レーン結果・報酬を返す', () => {
  const myTeam = DECK_ROLES.map((role, i) =>
    evaluateDeckMember(
      role,
      { playerId: i + 1, playerName: `味方${role}`, rarity: 'UR', isFoil: true },
      sampleCatalog[i]
    )
  );
  const enemyTeam = buildCpuOpponentTeam('easy', sampleCatalog, () => 0.5);
  const res = simulateDreamTeamBattle(myTeam, enemyTeam, 'easy', () => 0.5);
  assert.equal(res.lanes.length, 5);
  assert.equal(res.phases.length, 3);
  assert.equal(res.winner, 'MY');
  assert.equal(res.rewardCoins, 100);
});

test('evaluateFantasySettlement: 勝利(+100)・高KDA(+80)・最多ダメージ(+120)を合算する', () => {
  const { totalCoins, breakdown } = evaluateFantasySettlement(
    ['エース', 'サポート', '欠席者'],
    [
      { player_name: 'エース', mmr_delta: 18, kills: 10, deaths: 2, assists: 6, damage_dealt: 35000 },
      { player_name: 'サポート', mmr_delta: -15, kills: 1, deaths: 1, assists: 12, damage_dealt: 9000 },
    ]
  );
  // エース: 勝利(100) + 高KDA(80) + 最多ダメ(120) = 300
  // サポート: 高KDA(80) = 80
  // 欠席者: 0
  assert.equal(totalCoins, 380);
  assert.equal(breakdown[0].coins, 300);
  assert.equal(breakdown[1].coins, 80);
  assert.equal(breakdown[2].played, false);
});
