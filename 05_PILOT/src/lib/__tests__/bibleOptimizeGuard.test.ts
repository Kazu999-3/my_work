import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  splitVideoIndexSection,
  reattachVideoIndexSection,
  validateOptimizationQuality,
  dedupeArchiveHeadings,
  splitOversizedBodyForOptimize,
} from '../bibleOptimizeGuard';
import { formatCompactArticleSection } from '../knowledgeIntegrate';

describe('bibleOptimizeGuard（教本最適化の欠損防止）', () => {
  it('動画インデックスを切り離し、最適化後に既存URLと新規記事URLを確実に再結合する', () => {
    const raw = [
      '## 1. 基本思想',
      'テンポが全て。',
      '',
      '## 8. 実戦動画・プロ解説マクロインデックス（Why & When アーカイブ）',
      '- **Agurin流**: [動画リンク](https://www.youtube.com/watch?v=kFpr0yJ_ufo) — 自己完結ファーム',
      '- **Kirei解説**: [動画リンク](https://www.youtube.com/watch?v=py2DsBOWH3U) — スカトル判断',
      '',
      '## 実戦動画・プロ解説からの最新マクロ知見（Why & When アーカイブ）',
      '### 📺 新規Graves解説',
      '> 📺 **元動画情報**: [YouTube](https://www.youtube.com/watch?v=NEWVID12345)',
      '序盤 02:55 でスカトルを争奪する。',
    ].join('\n');

    const split = splitVideoIndexSection(raw);
    assert.ok(!split.bodyForOptimize.includes('kFpr0yJ_ufo'));
    assert.ok(split.bodyForOptimize.includes('新規Graves解説'));
    assert.ok(split.preservedIndexSection.includes('kFpr0yJ_ufo'));
    assert.equal(split.newArticleVideos.length, 1);
    assert.equal(split.newArticleVideos[0].url, 'https://www.youtube.com/watch?v=NEWVID12345');

    // LLM が末尾に空のインデックスを出しても元データを優先して再結合する
    const llmOutput = [
      '## 1. 基本思想',
      'テンポが全て。02:55 スカトル重視。',
      '',
      '## 8. 実戦動画・プロ解説マクロインデックス',
      '- Agurin流: URL省略',
    ].join('\n');

    const merged = reattachVideoIndexSection(llmOutput, split.preservedIndexSection, split.newArticleVideos);
    assert.ok(merged.includes('https://www.youtube.com/watch?v=kFpr0yJ_ufo'));
    assert.ok(merged.includes('https://www.youtube.com/watch?v=py2DsBOWH3U'));
    assert.ok(merged.includes('https://www.youtube.com/watch?v=NEWVID12345'));
    assert.ok(!merged.includes('URL省略'));
    assert.ok(!merged.includes('## 8. 実戦動画'));
    assert.ok(merged.includes('## 実戦動画・プロ解説マクロインデックス'));
  });

  it('URL欠損・文字数不足・時刻大幅減少・章立て欠落を正しく検知して拒否する', () => {
    const before = [
      '## 1. 基本思想',
      '0:55 湧き、2:55 スカトル、5:00 ドラゴン、8:00 グラブ、15:00 ヘラルド。',
      '## 2. 序盤戦術',
      'https://www.youtube.com/watch?v=vid1',
      '## 3. 中盤戦術',
      'https://www.youtube.com/watch?v=vid2',
      'A'.repeat(2000),
    ].join('\n');

    const badAfter = [
      '## 1. 基本思想',
      '短く要約しました。URLも時刻も消えました。',
      'B'.repeat(1300),
    ].join('\n');

    const res = validateOptimizationQuality(before, badAfter);
    assert.equal(res.ok, false);
    assert.ok(res.reasons.some((r) => r.includes('URL欠損')));
    assert.ok(res.reasons.some((r) => r.includes('時刻リンク大幅減少')));
    assert.ok(res.reasons.some((r) => r.includes('主要章立て欠落')));
  });

  it('すべての要素が維持されていれば ok: true を返す', () => {
    const before = [
      '## 1. 基本',
      '02:55 スカトル 05:00 ドラゴン 08:00 グラブ 15:00 ヘラルド 20:00 バロン。',
      '## 2. 序盤',
      'https://www.youtube.com/watch?v=vid1',
      '## 3. 中盤',
      'https://www.youtube.com/watch?v=vid2',
      'あ'.repeat(2000),
    ].join('\n');

    const goodAfter = [
      '## 1. 基本',
      '02:55 スカトル 05:00 ドラゴン 08:00 グラブ 15:00 ヘラルド 20:00 バロン。',
      '## 2. 序盤',
      'https://www.youtube.com/watch?v=vid1',
      '## 3. 中盤',
      'https://www.youtube.com/watch?v=vid2',
      'あ'.repeat(1200),
    ].join('\n');

    const res = validateOptimizationQuality(before, goodAfter);
    assert.equal(res.ok, true, `Expected ok, got reasons: ${res.reasons.join(', ')}`);
  });

  it('重複したアーカイブ見出しを1本化し Harvest 節を除去する', () => {
    const raw = [
      '## 1. 基本',
      'テンポが全て。',
      '',
      '## 🌾 拾い上げ（Harvest）',
      '- 要検証: テスト',
      '',
      '## 実戦動画・プロ解説からの最新マクロ知見（Why & When アーカイブ）',
      '### 📺 動画A',
      '内容A',
      '',
      '## 8. 実戦動画・プロ解析からの最新マクロ知見（Why & When アーカイブ）',
      '### 📺 動画B',
      '内容B',
    ].join('\n');

    const cleaned = dedupeArchiveHeadings(raw);
    assert.ok(!cleaned.includes('拾い上げ'));
    assert.ok(!cleaned.includes('プロ解析'));
    assert.equal(
      (cleaned.match(/実戦動画・プロ解説からの最新マクロ知見/g) || []).length,
      1
    );
    assert.ok(cleaned.includes('動画A') && cleaned.includes('動画B'));
  });

  it('超肥大本文を本体と未統合記事チャンクへ分割し、40,000字超の重複整理を許可する', () => {
    const base = '## 1. 基本\n' + 'あ'.repeat(3000);
    const art1 = '## 【記事】動画1\n' + 'い'.repeat(20000);
    const art2 = '## 【記事】動画2\n' + 'う'.repeat(20000);
    const oversized = [base, art1, art2].join('\n\n');

    const split = splitOversizedBodyForOptimize(oversized, 22000);
    assert.ok(split.baseBody.includes('## 1. 基本'));
    assert.equal(split.articleChunks.length, 2);

    const compressed = [
      '## 1. 基本',
      '## 2. 序盤',
      '## 3. 中盤',
      'え'.repeat(6000),
    ].join('\n');
    const validation = validateOptimizationQuality(oversized, compressed);
    assert.equal(validation.ok, true, `Expected ok for oversized dedupe, got: ${validation.reasons.join(', ')}`);
  });

  it('formatCompactArticleSection は facts ありなら全文コピペせず要点のみ返す', () => {
    const compact = formatCompactArticleSection(
      'ミッドシンジド解説',
      'とても長い元記事全文...'.repeat(200),
      'https://www.youtube.com/watch?v=gV02JLT2aaM',
      {
        facts: [
          {
            action_trigger: 'Lv2で敵がスキルを落としたらFlash>AA>E',
            reason: '基礎ADが高いため',
            numbers: 'Lv2',
            ts: '03:12',
          },
        ],
      }
    );
    assert.ok(compact.includes('Lv2で敵がスキルを落としたらFlash>AA>E'));
    assert.ok(compact.includes('https://youtu.be/gV02JLT2aaM?t=192'));
    assert.ok(!compact.includes('とても長い元記事全文'));
  });
});
