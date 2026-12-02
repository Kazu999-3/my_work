import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MY_POOL_CHAMPIONS,
  selectTopDifficultJgCounters,
  aggregatePersonalMatchupRecord,
  extractCounterTacticsAndMemos,
  findSentinelStrategyForPair,
  type DDragonChampEntry,
  type LolalyticsCounterRaw,
} from '../mypoolCounters';

describe('mypoolCounters (Pilot 指示文32)', () => {
  it('固定プール6体が正しく定義されており、ウーコンのLolalyticsスラッグがwukongである', () => {
    assert.equal(MY_POOL_CHAMPIONS.length, 6);
    assert.deepEqual(
      MY_POOL_CHAMPIONS.map((c) => c.id),
      ['Zyra', 'MonkeyKing', 'JarvanIV', 'Lillia', 'Shyvana', 'Vi'],
    );
    const wukong = MY_POOL_CHAMPIONS.find((c) => c.id === 'MonkeyKing');
    assert.equal(wukong?.lolalyticsSlug, 'wukong');
  });

  it('selectTopDifficultJgCounters: 敵JG・80戦以上のみを勝率低い順でトップ3抽出する', () => {
    const champByKey = new Map<number, DDragonChampEntry>([
      [1, { id: 'Viego', key: 1, name: 'ヴィエゴ' }],
      [2, { id: 'Belveth', key: 2, name: 'ベル＝ヴェス' }],
      [3, { id: 'Kindred', key: 3, name: 'キンドレッド' }],
      [4, { id: 'Ekko', key: 4, name: 'エコー' }],
      [5, { id: 'Darius', key: 5, name: 'ダリウス' }],
      [6, { id: 'Nidalee', key: 6, name: 'ニダリー' }],
    ]);

    const raw: Record<string, LolalyticsCounterRaw> = {
      '1': { cid: 1, vsWr: 47.2, n: 500, defaultLane: 'jungle' },
      '2': { cid: 2, vsWr: 44.1, n: 320, defaultLane: 'jungle' },
      '3': { cid: 3, vsWr: 45.8, n: 210, defaultLane: 'jungle' },
      '4': { cid: 4, vsWr: 48.5, n: 410, defaultLane: 'jungle' },
      // TOPレーンは除外
      '5': { cid: 5, vsWr: 30.0, n: 1000, defaultLane: 'top' },
      // サンプル80未満は除外
      '6': { cid: 6, vsWr: 35.0, n: 50, defaultLane: 'jungle' },
    };

    const top3 = selectTopDifficultJgCounters(raw, champByKey, 3);
    assert.equal(top3.length, 3);
    assert.deepEqual(
      top3.map((x) => ({ id: x.enemyId, wr: x.winRate, games: x.games })),
      [
        { id: 'Belveth', wr: 44.1, games: 320 },
        { id: 'Kindred', wr: 45.8, games: 210 },
        { id: 'Viego', wr: 47.2, games: 500 },
      ],
    );
  });

  it('selectTopDifficultJgCounters: データなし時は推測で埋めず空配列を返す', () => {
    assert.deepEqual(selectTopDifficultJgCounters(null, new Map(), 3), []);
    assert.deepEqual(selectTopDifficultJgCounters({}, new Map(), 3), []);
  });

  it('aggregatePersonalMatchupRecord: ソロ(420/null)とフレックス(440)を混ぜずに別集計し表記ゆれも吸収する', () => {
    const wukong = MY_POOL_CHAMPIONS.find((c) => c.id === 'MonkeyKing')!;
    const rows = [
      { champion: 'MonkeyKing', enemy_champion: 'Viego', win: true, queue_id: 420 },
      { champion: 'Wukong', enemy_champion: 'Viego', win: false, queue_id: null }, // 旧ソロ行
      { champion: 'MonkeyKing', enemy_champion: 'Viego', win: true, queue_id: 440 }, // フレックス
      { champion: 'MonkeyKing', enemy_champion: 'Belveth', win: false, queue_id: 420 }, // 別対面
      { champion: 'Zyra', enemy_champion: 'Viego', win: true, queue_id: 420 }, // 別自チャンプ
    ];

    const rec = aggregatePersonalMatchupRecord(rows, wukong, 'Viego', 'ヴィエゴ');
    assert.deepEqual(rec.solo, { wins: 1, losses: 1, games: 2 });
    assert.deepEqual(rec.flex, { wins: 1, losses: 0, games: 1 });
    assert.equal(rec.totalGames, 3);

    const noData = aggregatePersonalMatchupRecord(rows, wukong, 'Kindred', 'キンドレッド');
    assert.equal(noData.totalGames, 0);
  });

  it('extractCounterTacticsAndMemos: 汎用要点と本人のメモを分離し、未登録時はデータ不足を返す', () => {
    const strategy = [
      '【対面要点】',
      '- Lv3スカトルは無理に争わず逆サイドのフルクリアを優先する',
      '- 敵のRが見えてから自分のEを温存してカウンターする',
      '',
      '【本人のメモ (2026-12-01)】',
      '1周目のラプター裏ワードを置くと序盤のインベードを防げた',
    ].join('\n');

    const extracted = extractCounterTacticsAndMemos(strategy);
    assert.equal(extracted.hasSentinelData, true);
    assert.equal(extracted.tacticPoints.length, 2);
    assert.ok(!extracted.tacticPoints.some((p) => p.includes('ラプター裏ワード')));
    assert.equal(extracted.personalMemos.length, 1);
    assert.equal(extracted.personalMemos[0].date, '2026-12-01');
    assert.ok(extracted.personalMemos[0].text.includes('ラプター裏ワード'));

    const empty = extractCounterTacticsAndMemos(null);
    assert.equal(empty.hasSentinelData, false);
    assert.equal(empty.tacticPoints.length, 0);
    assert.equal(empty.personalMemos.length, 0);
  });

  it('extractCounterTacticsAndMemos: 分析エラー文言のみのエントリはデータ不足扱いになり、正常な要点は除外しない (SPEC 33)', () => {
    const onlyErrorWithIcon = extractCounterTacticsAndMemos(
      '❌ 分析中に一時的なエラーが発生した。次はもっとうまくやってみせるよ。',
    );
    assert.equal(onlyErrorWithIcon.hasSentinelData, false);
    assert.deepEqual(onlyErrorWithIcon.tacticPoints, []);

    const onlyErrorPlain = extractCounterTacticsAndMemos(
      '分析中に一時的なエラーが発生した。次はもっとうまくやってみせるよ。',
    );
    assert.equal(onlyErrorPlain.hasSentinelData, false);
    assert.deepEqual(onlyErrorPlain.tacticPoints, []);

    const mixedWithValid = extractCounterTacticsAndMemos([
      '❌ 分析中に一時的なエラーが発生した。次はもっとうまくやってみせるよ。',
      '- 序盤のシン・ジャオのLv3インベードを警戒し、対角スタートを選ぶ',
      '【本人のメモ (2026-12-02)】',
      'Eを温存して突進に合わせて止めると勝てた',
    ].join('\n'));
    assert.equal(mixedWithValid.hasSentinelData, true);
    assert.deepEqual(mixedWithValid.tacticPoints, [
      '序盤のシン・ジャオのLv3インベードを警戒し、対角スタートを選ぶ',
    ]);
    assert.equal(mixedWithValid.personalMemos.length, 1);
  });

  it('findSentinelStrategyForPair: 該当ペアのstrategyを表記ゆれ込みで見つける', () => {
    const j4 = MY_POOL_CHAMPIONS.find((c) => c.id === 'JarvanIV')!;
    const rows = [
      { champion: 'JarvanIV', enemy: 'Kindred', strategy: '序盤のマーク管理を徹底する' },
    ];
    assert.equal(findSentinelStrategyForPair(rows, j4, 'Kindred', 'キンドレッド'), '序盤のマーク管理を徹底する');
    assert.equal(findSentinelStrategyForPair(rows, j4, 'Ekko', 'エコー'), null);
  });
});
