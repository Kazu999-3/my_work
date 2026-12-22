import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runVodAnalysisPipeline, toKnowledgeCard } from '../vodPipeline';
import type { ExtractedVodInsight } from '../vodPhase2';

describe('vodPipeline (Phase 1 -> Phase 2 -> Phase 3a)', () => {
  it('Phase 1 チャンク分割・足切りから Phase 2 境界重複統合・KnowledgeCard 変換まで一気通貫で実行できる', async () => {
    const rawSegments = [
      {
        startSec: 120,
        originalText: 'Because enemy jungler started topside, we should ward river at 2:45.',
        translatedText: '相手JGがトップ側スタートなので2:45にリバーへワードを置くべき。',
      },
      {
        startSec: 240,
        originalText: 'If we push wave 3, we have priority for scuttle.',
        translatedText: '3ウェーブ目を押し切ればスカトルの主導権が取れる。',
      },
      {
        startSec: 300,
        originalText: 'We need to reset before dragon spawns so we have item advantage.',
        translatedText: 'ドラゴン湧き前にリコールしてアイテム差を作る必要がある。',
      },
    ];

    const result = await runVodAnalysisPipeline({
      videoId: 'vid-pipeline-1',
      rawSegments,
      context: { championId: 'JarvanIV', role: 'JUNGLE' },
      nowIso: '2026-12-23T00:00:00.000Z',
      extractChunk: async (chunk, prompt) => {
        assert.ok(prompt.includes('JarvanIV'));
        assert.ok(prompt.includes('ORIG:'));
        const item1: ExtractedVodInsight = {
          id: 'ins-1',
          videoId: 'vid-pipeline-1',
          chunkId: chunk.chunkId,
          category: 'decision_reason',
          championId: 'JarvanIV',
          enemyChampionId: null,
          role: 'JUNGLE',
          situationTag: 'gank_response',
          targetEntities: ['River_Ward'],
          timestampSec: 120,
          timestampLabel: '02:00',
          ruleSummary: '相手JGトップスタート時は2:45にリバーワード',
          condition: '相手JGがトップ側スタートの場合',
          exception: null,
          actionTrigger: '2:45前にリバーへワードを置く',
          confidenceScore: 0.85,
        };
        const item2: ExtractedVodInsight = {
          ...item1,
          id: 'ins-2',
          timestampSec: 150,
          timestampLabel: '02:30',
          condition: '相手JGがトップ側スタートかつボットに主導権がある場合',
        };
        return [item1, item2];
      },
    });

    assert.equal(result.rawInsights.length, 2);
    assert.equal(result.mergedInsights.length, 1);
    assert.equal(result.knowledgeCards.length, 1);
    assert.equal(result.knowledgeCards[0].id, 'kc-ins-2');
    assert.equal(result.knowledgeCards[0].timePhase, 'early');
    assert.equal(result.knowledgeCards[0].status, 'active');
  });

  it('toKnowledgeCard は時刻に応じて timePhase を正しく設定する', () => {
    const base = {
      id: 'x',
      videoId: 'v',
      chunkId: 'c0',
      category: 'build' as const,
      championId: 'Ahri',
      enemyChampionId: null,
      role: 'MID' as const,
      situationTag: 'build_choice' as const,
      targetEntities: ['Zhonyas'],
      timestampSec: 1600,
      timestampLabel: '26:40',
      ruleSummary: 'ゾーニャを2コアで積む',
      condition: '相手アサシンが育っている時',
      exception: null,
      actionTrigger: '2コア目にゾーニャを検討',
      confidenceScore: 0.9,
      mergedFromIds: ['x'],
      supplementalConditions: [],
    };
    const card = toKnowledgeCard(base, '2026-12-23T00:00:00.000Z');
    assert.equal(card.timePhase, 'late');
    assert.equal(card.metrics.confidenceScore, 0.9);
  });
});
