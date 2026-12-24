import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DECOMPOSED_INSIGHT_MIN_CHARS,
  evaluateDecomposedInsightQuality,
  linkInsightTimestamps,
} from '../knowledgeDecompose';

describe('knowledgeDecompose v2', () => {
  it('evaluateDecomposedInsightQuality: 250字未満や具体性のない薄口知見を除外する', () => {
    assert.equal(DECOMPOSED_INSIGHT_MIN_CHARS, 250);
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

    // SPEC 58 §3.6: 250〜349字（旧350字ゲートでは全落ちした実測帯）は通過する
    const midBody =
      'Lv3到達後は02:55のスカトル前に川へ合流し、HP80%以上を保ってガンクかインベードを選ぶ。' +
      '敵ジャングラーが反対側で姿を見せたら即座に敵陣へ入り、青バフとグロンプを奪ってリードを作る。' +
      'Q1命中後はすぐQ2で飛ばず、Eと通常攻撃を2回挟んでHP50%以下まで削ってから仕留める。' +
      'フラッシュが落ちている5分間はリガンクが確定キルラインになるため、視界を取って再訪する。' +
      '逆に味方レーンが押し込まれて主導権がない場合は無理に川へ入らず、自分のキャンプを回してLv4を先に取り、' +
      'オブジェクト湧きの60秒前にリコールを済ませてから合流する方が安定する。';
    assert.ok(midBody.length >= 250 && midBody.length < 350, `midBody=${midBody.length}字`);
    const mid = evaluateDecomposedInsightQuality({
      champion: 'LeeSin',
      title: 'リーシン Lv3 序盤運用（250字台）',
      content: midBody,
    });
    assert.equal(mid.eligible, true);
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
