import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNoteEvidenceBox, inferChampionHintFromDraft } from '../noteEvidenceBox';

test('noteEvidenceBox: 実測ログから勝率・KDA・CS/分と有料CTA枠を正確に生成する', () => {
  const res = buildNoteEvidenceBox({
    championFilter: 'Zyra',
    rows: [
      { champion: 'Zyra', win: true, kills: 8, deaths: 2, assists: 10, cs_per_min: 7.2 },
      { champion: 'Zyra', win: true, kills: 6, deaths: 4, assists: 8, cs_per_min: 6.8 },
      { champion: 'Amumu', win: false, kills: 1, deaths: 7, assists: 5, cs_per_min: 5.0 },
    ],
    clips: [{ title: 'ザイラ序盤フルクリア解説', url: 'https://youtu.be/abc?t=120' }],
  });

  assert.equal(res.games, 2);
  assert.equal(res.wins, 2);
  assert.equal(res.winRate, 100);
  assert.equal(res.avgDeaths, 3.0);
  assert.equal(res.avgCsPerMin, 7.0);
  assert.match(res.markdown, /2試合（2勝 0敗 ／ \*\*勝率 100%\*\*\）/);
  assert.match(res.markdown, /ここから先は有料エリアです/);
  assert.match(res.markdown, /https:\/\/youtu\.be\/abc\?t=120/);
});

test('noteEvidenceBox: 0件のときは数値を捏造せず安全文言を返す', () => {
  const res = buildNoteEvidenceBox({ championFilter: 'Teemo', rows: [] });
  assert.equal(res.games, 0);
  assert.match(res.markdown, /0件/);
});

test('inferChampionHintFromDraft: タイトルから主力チャンプIDを推定する', () => {
  assert.equal(inferChampionHintFromDraft('味方ガチャを破壊するザイラJG完全ガイド'), 'Zyra');
  assert.equal(inferChampionHintFromDraft('パッチ26.x リリアのテンポ論'), 'Lillia');
});
