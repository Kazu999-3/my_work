import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildOverlayMissionLine } from '../overlayMission';
import type { KnowledgeCard } from '../knowledgeCard';

const sampleCard: KnowledgeCard = {
  id: 'kc-1',
  category: 'decision_reason',
  championId: 'JarvanIV',
  enemyChampionId: null,
  role: 'JUNGLE',
  situationTag: 'gank_response',
  targetEntities: [],
  timePhase: 'early',
  ruleSummary: '相手JGがトップ側ならボット側でアクション',
  condition: '相手JGがトップに見えた時',
  exception: null,
  actionTrigger: '相手JGがトップに見えたらドラゴンかボットダイブを狙う',
  source: {
    videoId: 'v1',
    timestampSec: 180,
    timestampLabel: '03:00',
  },
  metrics: {
    confidenceScore: 0.8,
    helpfulCount: 1,
    missCount: 0,
    knownCount: 0,
    recurrenceBeforeRate: null,
    recurrenceAfterRate: null,
    effectiveScore: 0.7,
  },
  status: 'active',
  updatedAt: '2026-12-23T00:00:00.000Z',
};

describe('overlayMission', () => {
  it('KnowledgeCard の actionTrigger を最優先で1行返す', () => {
    const line = buildOverlayMissionLine({
      pinnedCard: sampleCard,
      missionActionRule: 'CSを毎分7.0以上維持する',
      nextRule: {
        id: 'low_gold_recall',
        title: 'リコール',
        actionRule: '1300G溜まったら即リコール',
        triggerEvidence: 'test',
        savedAt: '2026-12-23T00:00:00.000Z',
      },
    });
    assert.equal(line, '相手JGがトップに見えたらドラゴンかボットダイブを狙う');
  });

  it('KnowledgeCard がない場合は missionActionRule にフォールバックする', () => {
    const line = buildOverlayMissionLine({
      pinnedCard: null,
      missionActionRule: 'CSを毎分7.0以上維持する',
    });
    assert.equal(line, 'CSを毎分7.0以上維持する');
  });

  it('いずれのデータもない場合は null を返す（出さない勇気）', () => {
    const line = buildOverlayMissionLine({
      pinnedCard: null,
      missionActionRule: null,
      nextRule: null,
    });
    assert.equal(line, null);
  });

  it('60文字を超える場合は1行用に省略記号付きでトリミングする', () => {
    const longRule = 'あ'.repeat(70);
    const line = buildOverlayMissionLine({
      missionActionRule: longRule,
    });
    assert.ok(line !== null);
    assert.equal(line.length, 60);
    assert.ok(line.endsWith('…'));
  });
});
