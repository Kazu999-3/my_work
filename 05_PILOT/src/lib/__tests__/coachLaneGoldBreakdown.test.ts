import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLaneGoldBreakdownBlock,
  deriveLowInvolvementAction,
  normalizeLaneGoldDiffs,
  type LaneGoldDiff,
} from '../coachLaneGoldBreakdown';

// 2026-12-23グウェンJG戦相当（他4レーン合計+4,816G・自分対面-1,122G・KP9%）。
// レーン内訳の個別値はテスト用の仮値で、合計だけ実試合に合わせている。
const GWEN_GAME_LANES: LaneGoldDiff[] = [
  { role: 'TOP', ally: '味方TOP', enemy: '敵TOP', diff: 1800, isMe: false },
  { role: 'JG', ally: 'グウェン', enemy: 'キンドレッド', diff: -1122, isMe: true },
  { role: 'MID', ally: '味方MID', enemy: '敵MID', diff: 1500, isMe: false },
  { role: 'ADC', ally: '味方ADC', enemy: '敵ADC', diff: 1000, isMe: false },
  { role: 'SUP', ally: '味方SUP', enemy: '敵SUP', diff: 516, isMe: false },
];

describe('buildLaneGoldBreakdownBlock', () => {
  it('全レーン取得時はTOP/JG/MID/ADC/SUP順に内訳を出す', () => {
    const block = buildLaneGoldBreakdownBlock([...GWEN_GAME_LANES].reverse(), 15);
    assert.match(block, /15分時点のレーン別ゴールド差/);
    const order = ['TOP:', 'JG:', 'MID:', 'ADC:', 'SUP:'].map((r) => block.indexOf(r));
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    assert.match(block, /JG: グウェン（自分） vs キンドレッド -1,122G/);
    assert.match(block, /TOP: 味方TOP vs 敵TOP \+1,800G/);
    assert.doesNotMatch(block, /データなし/);
  });

  it('一部欠損時は取れた分と欠けたレーン名を併記する', () => {
    const partial = GWEN_GAME_LANES.filter((l) => l.role !== 'SUP');
    const block = buildLaneGoldBreakdownBlock(partial, 15);
    assert.match(block, /ADC: 味方ADC vs 敵ADC \+1,000G/);
    assert.match(block, /SUP: データなし/);
  });

  it('全欠損時はデータなしと明記し、勝っていたレーンを断定しない', () => {
    for (const empty of [[], null, undefined]) {
      const block = buildLaneGoldBreakdownBlock(empty, null);
      assert.match(block, /データなし/);
      assert.match(block, /断定しません/);
    }
  });

  it('15分前に終わった試合は実際の計測分を表示する', () => {
    const block = buildLaneGoldBreakdownBlock(GWEN_GAME_LANES, 13);
    assert.match(block, /13分時点のレーン別ゴールド差/);
  });
});

describe('normalizeLaneGoldDiffs', () => {
  it('表記ゆれを正規化し、重複レーンと不正な数値を除外する', () => {
    const normalized = normalizeLaneGoldDiffs([
      { role: 'MIDDLE', ally: 'A', enemy: 'B', diff: 100.6, isMe: false },
      { role: 'MID', ally: 'C', enemy: 'D', diff: 999, isMe: false },
      { role: 'UTILITY', ally: 'E', enemy: 'F', diff: Number.NaN, isMe: false },
      { role: 'UNKNOWN', ally: 'G', enemy: 'H', diff: 100, isMe: false },
    ]);
    assert.equal(normalized.length, 1);
    assert.equal(normalized[0].role, 'MID');
    assert.equal(normalized[0].diff, 101);
  });
});

describe('deriveLowInvolvementAction', () => {
  it('低関与（KP9%）でリードしている側がある場合は最もリードした側への合流を返す', () => {
    const action = deriveLowInvolvementAction({
      laneGold: GWEN_GAME_LANES,
      minute: 15,
      killParticipationPct: 9,
    });
    assert.ok(action);
    // TOP側+1,800 > BOT側+1,516（ADC+SUP） > MID側+1,500
    assert.match(action.action, /TOP側に寄せて合流する（KP9%）/);
    assert.match(action.why, /15分時点でTOP側が\+1,800Gリード/);
  });

  it('BOT側はADC+SUP合算で判定する', () => {
    const lanes: LaneGoldDiff[] = [
      { role: 'TOP', ally: '味方TOP', enemy: '敵TOP', diff: 300, isMe: false },
      { role: 'JG', ally: '自分', enemy: '敵JG', diff: -500, isMe: true },
      { role: 'MID', ally: '味方MID', enemy: '敵MID', diff: -200, isMe: false },
      { role: 'ADC', ally: '味方ADC', enemy: '敵ADC', diff: 900, isMe: false },
      { role: 'SUP', ally: '味方SUP', enemy: '敵SUP', diff: 600, isMe: false },
    ];
    const action = deriveLowInvolvementAction({ laneGold: lanes, minute: 15, killParticipationPct: 25 });
    assert.ok(action);
    assert.match(action.action, /BOT側に寄せて合流する/);
    assert.match(action.why, /BOT側が\+1,500Gリード（ADC .* \+900G \/ SUP .* \+600G）/);
  });

  it('KPが閾値（40%）を超える場合は追加しない', () => {
    assert.equal(
      deriveLowInvolvementAction({ laneGold: GWEN_GAME_LANES, minute: 15, killParticipationPct: 41 }),
      null,
    );
    assert.ok(
      deriveLowInvolvementAction({ laneGold: GWEN_GAME_LANES, minute: 15, killParticipationPct: 40 }),
    );
  });

  it('KP不明の場合は低関与と断定せず追加しない', () => {
    assert.equal(
      deriveLowInvolvementAction({ laneGold: GWEN_GAME_LANES, minute: 15, killParticipationPct: null }),
      null,
    );
    assert.equal(
      deriveLowInvolvementAction({ laneGold: GWEN_GAME_LANES, minute: 15, killParticipationPct: undefined }),
      null,
    );
  });

  it('リードしている側が無い場合は合流先を断定せず追加しない', () => {
    const losing: LaneGoldDiff[] = GWEN_GAME_LANES.map((l) => ({ ...l, diff: -Math.abs(l.diff) }));
    assert.equal(
      deriveLowInvolvementAction({ laneGold: losing, minute: 15, killParticipationPct: 9 }),
      null,
    );
  });

  it('内訳が取れない場合は追加しない', () => {
    assert.equal(
      deriveLowInvolvementAction({ laneGold: [], minute: null, killParticipationPct: 9 }),
      null,
    );
  });

  it('自分がJGでない場合はJG側も合流先候補になる', () => {
    const lanes: LaneGoldDiff[] = [
      { role: 'TOP', ally: '味方TOP', enemy: '敵TOP', diff: 100, isMe: false },
      { role: 'JG', ally: '味方JG', enemy: '敵JG', diff: 2000, isMe: false },
      { role: 'MID', ally: '自分', enemy: '敵MID', diff: -800, isMe: true },
      { role: 'ADC', ally: '味方ADC', enemy: '敵ADC', diff: 50, isMe: false },
      { role: 'SUP', ally: '味方SUP', enemy: '敵SUP', diff: 50, isMe: false },
    ];
    const action = deriveLowInvolvementAction({ laneGold: lanes, minute: 15, killParticipationPct: 20 });
    assert.ok(action);
    assert.match(action.action, /JG側に寄せて合流する/);
  });
});
