// ============================================================================
// AUTO-GENERATED FROM packages/shared/src/lib/__tests__/mapCoordinates.test.ts
// このファイルを直接編集しないでください。
// 修正は packages/shared/src/lib/__tests__/mapCoordinates.test.ts を編集後、npm run sync:shared を実行してください。
// ============================================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getAreaName, classifyJungleTerritory, analyzeSpatialContext } from '../mapCoordinates';

describe('mapCoordinates', () => {
  it('RED側(200)で赤バフ西側(6105,11243)はバロンピット誤爆せず自陣赤バフ付近ジャングルと判定する', () => {
    const pos = { x: 6105, y: 11243 };
    const area = getAreaName(pos, 200);
    assert.match(area, /自陣赤バフ付近ジャングル/);
    assert.doesNotMatch(area, /バロン/);

    const terr = classifyJungleTerritory(pos, 200);
    assert.equal(terr.territory, 'MY_JUNGLE');
    assert.equal(terr.campName, '赤バフ付近');
  });

  it('BLUE側(100)から同じ座標(6105,11243)を見ると敵陣赤バフ付近ジャングルと判定する', () => {
    const pos = { x: 6105, y: 11243 };
    const area = getAreaName(pos, 100);
    assert.match(area, /敵陣赤バフ付近ジャングル/);

    const terr = classifyJungleTerritory(pos, 100);
    assert.equal(terr.territory, 'ENEMY_JUNGLE');
  });

  it('バロンピット内(5000,10450)とドラゴンピット内(9850,4400)は正しくピット判定する', () => {
    assert.match(getAreaName({ x: 5000, y: 10450 }, 200), /バロン\/グラブピット/);
    assert.match(getAreaName({ x: 9850, y: 4400 }, 100), /ドラゴンピット/);
    assert.equal(classifyJungleTerritory({ x: 5000, y: 10450 }, 200).territory, null);
  });

  it('analyzeSpatialContextが自陣ジャングル判定フラグ isInMyJungle を正確に返す', () => {
    const ctx = analyzeSpatialContext({
      eventPos: { x: 6105, y: 11243 },
      myParticipantId: 7,
      myTeamId: 200,
      allParticipantsPositions: [
        { participantId: 7, teamId: 200, pos: { x: 6105, y: 11243 } },
        { participantId: 6, teamId: 200, pos: { x: 5500, y: 12000 } },
        { participantId: 2, teamId: 100, pos: { x: 6000, y: 11000 } },
      ],
    });
    assert.equal(ctx.isInMyJungle, true);
    assert.equal(ctx.isInEnemyJungle, false);
    assert.equal(ctx.alliesCountNearby, 1);
    assert.equal(ctx.enemiesCountNearby, 1);
  });
});
