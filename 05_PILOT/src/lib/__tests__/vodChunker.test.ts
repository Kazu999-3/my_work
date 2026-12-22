import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSubtitleSegments,
  splitVodIntoChunks,
  evaluateChunkSignal,
  selectChunksForProcessing,
  VOD_BUDGET_CAP_CHUNKS,
} from '../vodChunker';
import {
  InMemoryVodProgressStore,
  recordChunkStatus,
} from '../vodProgressStore';

describe('VOD解析再設計 Phase 1: vodChunker & vodProgressStore', () => {
  it('1時間未満の動画は単一チャンク(chunk-1)として扱われ既存フローと互換を保つ', () => {
    const segs = normalizeSubtitleSegments([
      { startSec: 10, originalText: 'We need to push wave because enemy jungler is bot.', translatedText: '敵JGがボットにいるのでウェーブを押すべき。' },
      { startSec: 1200, originalText: 'Build Black Cleaver if they stack armor.', translatedText: '相手がARを積むなら黒斧をビルドする。' },
    ]);
    const chunks = splitVodIntoChunks(segs, 2400); // 40分
    assert.equal(chunks.length, 1);
    assert.equal(chunks[0].chunkId, 'chunk-1');
    assert.equal(chunks[0].segments.length, 2);
  });

  it('1時間以上の動画は30分ごとに分割され前後2分(120秒)のオーバーラップを持つ', () => {
    const segs = normalizeSubtitleSegments([
      { startSec: 1750, originalText: 'Boundary comment before 30m', translatedText: '30分境界前の解説' },
      { startSec: 1850, originalText: 'Boundary comment after 30m', translatedText: '30分境界後の解説' },
    ]);
    const chunks = splitVodIntoChunks(segs, 4000); // 66分40秒 -> 3チャンク
    assert.equal(chunks.length, 3);
    assert.equal(chunks[0].chunkId, 'chunk-1');
    assert.equal(chunks[0].windowStartSec, 0);
    assert.equal(chunks[0].windowEndSec, 1920); // 1800 + 120
    assert.equal(chunks[1].chunkId, 'chunk-2');
    assert.equal(chunks[1].windowStartSec, 1680); // 1800 - 120
    assert.equal(chunks[1].windowEndSec, 3720); // 3600 + 120
    // 境界付近の字幕は両チャンクのウィンドウに含まれる
    assert.equal(chunks[0].segments.length, 2);
    assert.equal(chunks[1].segments.length, 2);
  });

  it('無言・短文のみのチャンクは足切りされ監査ログが生成される', () => {
    const silentChunk = splitVodIntoChunks(
      normalizeSubtitleSegments([{ startSec: 10, originalText: 'hi', translatedText: 'あ' }]),
      2400
    )[0];
    const res = evaluateChunkSignal(silentChunk, 2400);
    assert.equal(res.passed, false);
    assert.equal(res.auditLog?.reasonCode, 'SILENCE_OR_QUEUE');
    assert.ok(res.auditLog?.representativeTime);
  });

  it('途中再開でcompletedチャンクをスキップし、救済導線でpendingに戻せる', async () => {
    const store = new InMemoryVodProgressStore();
    const videoId = 'test_vid_01';

    await recordChunkStatus(store, {
      videoId,
      chunkId: 'chunk-1',
      status: 'completed',
    });
    await recordChunkStatus(store, {
      videoId,
      chunkId: 'chunk-2',
      status: 'skipped',
      auditLog: {
        reasonCode: 'LOW_CAUSAL_SIGNAL',
        scoreBreakdown: { causalScore: 0, densityScore: 2, timeBaselineScore: 0, totalScore: 2 },
        representativeTime: '30:00',
        snippet: 'テストスニペット',
      },
    });

    const skipped = await store.listSkippedChunks(videoId);
    assert.equal(skipped.length, 1);
    assert.equal(skipped[0].chunkId, 'chunk-2');

    const rescued = await store.rescueSkippedChunk(videoId, 'chunk-2');
    assert.equal(rescued?.status, 'pending');
  });

  it('Budget Cap(最大4チャンク)到達時はbudgetPaused=trueとなり残りがpending保持される', () => {
    const segs = [];
    // 5チャンク分(9000秒)それぞれに十分な因果シグナル付き字幕を配置
    for (let c = 0; c < 5; c++) {
      const base = c * 1800 + 300;
      for (let j = 0; j < 4; j++) {
        segs.push({
          startSec: base + j * 30,
          originalText: `Because we need to control wave if enemy jungler shows bot ${c}-${j}`,
          translatedText: `敵JGがボットに見えた場合はウェーブを管理すべき理由 ${c}-${j}`,
        });
      }
    }
    const chunks = splitVodIntoChunks(normalizeSubtitleSegments(segs), 9000);
    assert.equal(chunks.length, 5);

    const selection = selectChunksForProcessing(chunks, {}, 9000, VOD_BUDGET_CAP_CHUNKS);
    assert.equal(selection.selected.length, 4);
    assert.equal(selection.budgetPaused, true);
    assert.equal(selection.remainingPendingCount, 1);
  });
});
