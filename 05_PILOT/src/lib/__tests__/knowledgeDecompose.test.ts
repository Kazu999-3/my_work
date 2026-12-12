import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateDecomposedInsightQuality,
  linkInsightTimestamps,
} from '../knowledgeDecompose';

describe('knowledgeDecompose v2', () => {
  it('evaluateDecomposedInsightQuality: 350字未満や具体性のない薄口知見を除外する', () => {
    const tooShort = evaluateDecomposedInsightQuality({
      champion: 'LeeSin',
      title: '短い知見',
      content: 'リーシンは序盤が強いのでガンクを狙います。',
    });
    assert.equal(tooShort.eligible, false);
    assert.match(tooShort.reason || '', /too_short/);

    const richBody = [
      '### リーシン Lv3 ガンクとインベード基準 [▶ 02:55](https://youtu.be/abc123def45?t=175)',
      '1周目は赤バフからラプター、グロンプを経由して02:55のスカトル湧き前にLv3へ到達する。HPを80%以上保ったまま川へ合流することが最優先。',
      '敵ジャングラーがBot側でLv3ガンクを見せた瞬間は、即座にトップ側敵ジャングルへ侵入し青バフとグロンプを奪ってリターン差を作る。',
      'コンボはQ1命中後にすぐQ2で飛ばず、Eと通常攻撃を2回挟んでHP50%以下まで削ってからWで離脱ルートを確保しつつQ2で仕留める。',
      '相手のフラッシュが落ちている5分間はミッドへのリガンクが確定キルラインになるため、1コア前のリコールでブーツとロングソードを優先購入する。',
      '中盤15分以降はバロンやドラゴン湧きの60秒前にリコールを済ませ、相手のキャリーに対してRフラッシュ（インセク）で孤立ピックを狙うのが勝ち筋。',
    ].join('\n');

    const rich = evaluateDecomposedInsightQuality({
      champion: 'LeeSin',
      title: 'リーシン Lv3 序盤運用',
      content: richBody,
    });
    assert.equal(rich.eligible, true);
  });

  it('linkInsightTimestamps: [MM:SS] と [実演 MM:SS] を YouTube 秒数リンクに変換し二重変換しない', () => {
    const src = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    const input = '初動は [02:55] にスカトル、次は [実演 10:05] を参照。既済 [▶ 01:00](https://youtu.be/dQw4w9WgXcQ?t=60) は維持。';
    const out = linkInsightTimestamps(input, src);
    assert.equal(
      out,
      '初動は [▶ 02:55](https://youtu.be/dQw4w9WgXcQ?t=175) にスカトル、次は [▶ 10:05](https://youtu.be/dQw4w9WgXcQ?t=605) を参照。既済 [▶ 01:00](https://youtu.be/dQw4w9WgXcQ?t=60) は維持。',
    );
  });
});
