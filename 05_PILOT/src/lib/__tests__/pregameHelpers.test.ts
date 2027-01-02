import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  extractKeyMatchupPoints,
  extractPersonalMatchupMemos,
  stripPersonalMatchupMemos,
  isMatchupErrorLine,
  buildScanRiotIds,
  shouldRunPregamePolling,
  PREGAME_POLL_INTERVAL_MS,
  getEarlyJunglePlan,
  evaluateGankLanes,
  getChampionGankProfile,
  getEnemyJgAlertTiming,
  getMyBuildSummary,
  getRelatedIntelArticles,
  assignParticipantsToLanes,
  registerChampionDetails,
} from '../../app/pregame/_pregame/pregameHelpers';
import { formatMatchupMemoEntry, PERSONAL_MEMO_LABEL } from '../matchupMemo';

// 単体テスト時はローカル辞書を読み込んでキャッシュへ登録（本番クライアントはAPI経由で1体ずつ取得）
const testDetailMapPath = path.resolve(process.cwd(), 'src/data/champions_detail_map.json');
if (fs.existsSync(testDetailMapPath)) {
  const fullMap = JSON.parse(fs.readFileSync(testDetailMapPath, 'utf8'));
  registerChampionDetails(fullMap);
}

test('extractKeyMatchupPoints - extracts up to 3 priority items', () => {
  const points = extractKeyMatchupPoints('JarvanIV', 'LeeSin', '・Lv3タイマンは回避する\n・スカトル視界を先取する\n・味方寄りを待つ\n・4点目は無視');
  assert.equal(points.length, 3);
  assert.ok(points[0].includes('Lv3タイマン'));
  assert.ok(points[1].includes('スカトル視界'));
  assert.ok(points[2].includes('味方寄り'));
});

test('extractKeyMatchupPoints - fallback when empty', () => {
  const points = extractKeyMatchupPoints('NonExistent1', 'NonExistent2', '');
  assert.equal(points.length, 1);
  assert.ok(points[0].includes('対面固有の登録メモはありません'));
});

test('getEarlyJunglePlan - returns plan object with summary and steps', () => {
  const plan = getEarlyJunglePlan('JarvanIV', 'LeeSin', 195, 205);
  assert.ok(plan.planType);
  assert.ok(plan.badge);
  assert.ok(plan.summary);
  assert.ok(plan.steps.length >= 3);
});

test('champion_gank_dict - spot-checks DDragon en_US mechanical classification for key champions', () => {
  // ハードCCあり・移動手段あり（エンゲージ系）
  const leona = getChampionGankProfile('Leona');
  assert.ok(leona, 'Leona should exist in dict');
  assert.equal(leona.hasHardCC, true);
  assert.equal(leona.hasMobility, true);
  assert.ok(leona.hardCC.some((c) => c.includes('スタン')));

  // ハードCCあり・移動手段なし（ベタ足メイジ／ADC）
  const malzahar = getChampionGankProfile('Malzahar');
  assert.ok(malzahar);
  assert.equal(malzahar.hasHardCC, true);
  assert.equal(malzahar.hasMobility, false);
  assert.ok(malzahar.hardCC.some((c) => c.includes('サプレッション')));

  const jinx = getChampionGankProfile('Jinx');
  assert.ok(jinx);
  assert.equal(jinx.hasHardCC, true);
  assert.equal(jinx.hasMobility, false);
  assert.ok(jinx.hardCC.some((c) => c.includes('スネア')));

  // ハードCCなし・移動手段あり（ブリンク/ダッシュ持ち）
  const ezreal = getChampionGankProfile('Ezreal');
  assert.ok(ezreal);
  assert.equal(ezreal.hasHardCC, false);
  assert.equal(ezreal.hasMobility, true);
  assert.ok(ezreal.mobility.some((m) => m.includes('ブリンク')));

  const zed = getChampionGankProfile('Zed');
  assert.ok(zed);
  assert.equal(zed.hasHardCC, false);
  assert.equal(zed.hasMobility, true);
  assert.ok(zed.mobility.some((m) => m.includes('ダッシュ')));

  // ハードCCなし・移動手段なし
  const sivir = getChampionGankProfile('Sivir');
  assert.ok(sivir);
  assert.equal(sivir.hasHardCC, false);
  assert.equal(sivir.hasMobility, false);

  const kogmaw = getChampionGankProfile('KogMaw');
  assert.ok(kogmaw);
  assert.equal(kogmaw.hasHardCC, false);
  assert.equal(kogmaw.hasSoftCC, true);
  assert.equal(kogmaw.hasMobility, false);

  // チャーム・睡眠
  const ahri = getChampionGankProfile('Ahri');
  assert.ok(ahri);
  assert.equal(ahri.hasHardCC, true);
  assert.equal(ahri.hasMobility, true);
  assert.ok(ahri.hardCC.some((c) => c.includes('チャーム')));

  const lillia = getChampionGankProfile('Lillia');
  assert.ok(lillia);
  assert.equal(lillia.hasHardCC, true);
  assert.ok(lillia.hardCC.some((c) => c.includes('睡眠')));
});

test('evaluateGankLanes - applies simple SPEC 26 rules (target / danger / normal / BOT combined / unknown)', () => {
  const lanes = evaluateGankLanes([
    // 狙い目: 味方ハードCCあり(Lux) × 敵移動手段なし(KogMaw)
    { lane: 'TOP', ally: 'Lux', enemy: 'KogMaw' },
    // 危険: 味方ハードCCなし(Sivir) × 敵移動手段あり(Ezreal)
    { lane: 'MID', ally: 'Sivir', enemy: 'Ezreal' },
    // 普通: 味方ハードCCあり(Ahri) × 敵移動手段あり(Zed)
    { lane: 'BOT', ally: 'Sivir', allySup: 'Leona', enemy: 'KogMaw', enemySup: 'Nautilus' },
  ]);

  assert.equal(lanes.length, 3);

  // TOP: 狙い目
  assert.equal(lanes[0].status, '狙い目');
  assert.equal(lanes[0].statusColor, 'green');
  assert.ok(lanes[0].reason.includes('味方ハードCCあり'));
  assert.ok(lanes[0].reason.includes('移動手段なし'));
  assert.equal(lanes[0].missingDataNotes.length, 0);

  // MID: 危険
  assert.equal(lanes[1].status, '危険');
  assert.equal(lanes[1].statusColor, 'red');
  assert.ok(lanes[1].reason.includes('味方ハードCCなし'));
  assert.ok(lanes[1].reason.includes('敵移動手段あり'));

  // BOT 2人合算: 味方Sivir(CC無)+Leona(CC有) → ハードCC有り、敵KogMaw(移動無)+Nautilus(移動無) → 移動無し ⇒ 狙い目
  assert.equal(lanes[2].status, '狙い目');
  assert.equal(lanes[2].statusColor, 'green');
  assert.deepEqual(lanes[2].allyChamps, ['Sivir', 'Leona']);
  assert.deepEqual(lanes[2].enemyChamps, ['KogMaw', 'Nautilus']);
});

test('evaluateGankLanes - BOT combined mobility makes lane normal or danger, unknown returns missing data', () => {
  const lanes = evaluateGankLanes([
    // 普通（両方あり）: Ahri(CC有) vs Zed(移動有)
    { lane: 'TOP', ally: 'Ahri', enemy: 'Zed', enemyParticipant: { isTilted: true, consecutiveLosses: 3 } },
    // 普通（両方なし）: Sivir(CC無) vs KogMaw(移動無)
    { lane: 'MID', ally: 'Sivir', enemy: 'KogMaw' },
    // BOT 2人合算: 味方Sivir(CC無)+KogMaw(CC無) vs 敵Jinx(移動無)+Ezreal(移動有) → 危険
    { lane: 'BOT', ally: 'Sivir', allySup: 'KogMaw', enemy: 'Jinx', enemySup: 'Ezreal' },
  ]);

  assert.equal(lanes[0].status, '普通');
  assert.equal(lanes[0].statusColor, 'yellow');
  assert.ok(lanes[0].reason.includes('3連敗中'));

  assert.equal(lanes[1].status, '普通');
  assert.equal(lanes[1].statusColor, 'yellow');

  assert.equal(lanes[2].status, '危険');
  assert.equal(lanes[2].statusColor, 'red');

  // 辞書未登録チャンピオンは「データ不足（未判定）」
  const unknownLane = evaluateGankLanes([
    { lane: 'TOP', ally: 'UnknownChampXYZ', enemy: 'KogMaw' },
  ]);
  assert.equal(unknownLane[0].status, 'データ不足（未判定）');
  assert.equal(unknownLane[0].statusColor, 'gray');
  assert.ok(unknownLane[0].missingDataNotes.length > 0);
});

test('getRelatedIntelArticles - staged fallback with stageLabel (pair -> enemy -> self)', () => {
  // Zyra vs JarvanIV（SPEC 26 で例示された組み合わせ）で段階フォールバックが機能しラベルが付くこと
  const items = getRelatedIntelArticles('Zyra', 'JarvanIV');
  assert.ok(items.length > 0, 'Should find fallback articles/videos for Zyra vs JarvanIV');
  for (const it of items) {
    assert.ok(['pair', 'enemy', 'self'].includes(it.matchStage));
    assert.ok(['対面特化', '敵JG関連', '自チャンプ関連'].includes(it.stageLabel));
  }

  // 両方未登録のダミーなら空配列（汎用案内フォールバック）
  const empty = getRelatedIntelArticles('NonExistentA', 'NonExistentB');
  assert.equal(empty.length, 0);
});

test('getEnemyJgAlertTiming - retrieves alert spikes and key skills', () => {
  const alert = getEnemyJgAlertTiming('LeeSin');
  assert.ok(alert.spikes.length > 0);
  assert.ok(alert.invadeRisk);
  assert.ok(Array.isArray(alert.keySkills));
});

test('getMyBuildSummary - retrieves first core, runes, and skill order', () => {
  const build = getMyBuildSummary('JarvanIV');
  assert.ok(build.firstCore);
  assert.ok(build.runes);
  assert.ok(build.skillOrder);
});

test('assignParticipantsToLanes - properly separates ally and enemy roster', () => {
  const roster = [
    { champion: 'JarvanIV', isEnemy: false, isJungle: true },
    { champion: 'Darius', isEnemy: false, isJungle: false },
    { champion: 'Ahri', isEnemy: false, isJungle: false },
    { champion: 'Jinx', isEnemy: false, isJungle: false },
    { champion: 'Thresh', isEnemy: false, isJungle: false },
    { champion: 'LeeSin', isEnemy: true, isJungle: true },
    { champion: 'Aatrox', isEnemy: true, isJungle: false },
    { champion: 'Zed', isEnemy: true, isJungle: false },
    { champion: 'Lucian', isEnemy: true, isJungle: false },
    { champion: 'Nautilus', isEnemy: true, isJungle: false },
  ];

  const preferredRoles = {
    Darius: 'TOP',
    Ahri: 'MID',
    Jinx: 'BOT',
    Thresh: 'SUP',
    Aatrox: 'TOP',
    Zed: 'MID',
    Lucian: 'BOT',
    Nautilus: 'SUP',
  };

  const { ally, enemy } = assignParticipantsToLanes(roster, preferredRoles);
  assert.equal(ally.JG, 'JarvanIV');
  assert.equal(ally.TOP, 'Darius');
  assert.equal(ally.MID, 'Ahri');
  assert.equal(ally.BOT, 'Jinx');
  assert.equal(ally.SUP, 'Thresh');

  assert.equal(enemy.JG, 'LeeSin');
  assert.equal(enemy.TOP, 'Aatrox');
  assert.equal(enemy.MID, 'Zed');
  assert.equal(enemy.BOT, 'Lucian');
  assert.equal(enemy.SUP, 'Nautilus');
});

test('extractPersonalMatchupMemos - returns empty array when no personal memos exist', () => {
  assert.deepEqual(extractPersonalMatchupMemos(null), []);
  assert.deepEqual(extractPersonalMatchupMemos(''), []);
  const onlyLegacy = [
    '・Lv3のスカトルは無理に争わない',
    '',
    '【試合後の振り返り (2026/8/20)】',
    'フラッシュ無しで入って負けた',
  ].join('\n');
  assert.deepEqual(extractPersonalMatchupMemos(onlyLegacy), []);
});

test('extractPersonalMatchupMemos - extracts latest up to 2 personal memos and keeps generic points separate', () => {
  const strategy = [
    '・序盤は逆サイドフルクリアでLv4先着を狙う',
    '',
    '【試合後の振り返り (2026/8/20)】',
    '旧振り返りメモ（これは本人のメモ枠には混ぜない）',
    '',
    formatMatchupMemoEntry(PERSONAL_MEMO_LABEL, '2026/11/30', '1件目の古いメモ：赤バフ直後のインベード警戒'),
    '',
    formatMatchupMemoEntry(PERSONAL_MEMO_LABEL, '2026/12/1', '2件目のメモ：相手がボット見えたら即ヘラルド'),
    '',
    '---',
    '',
    '## 【記事】JarvanIV vs LeeSin 解説',
    '記事本文の対策テキスト',
    '',
    formatMatchupMemoEntry(PERSONAL_MEMO_LABEL, '2026/12/2', '3件目の最新メモ：Lv6前の2v2はMID寄り確認してから'),
  ].join('\n');

  const memos = extractPersonalMatchupMemos(strategy, 2);
  assert.equal(memos.length, 2);
  assert.equal(memos[0].date, '2026/12/2');
  assert.ok(memos[0].text.includes('3件目の最新メモ'));
  assert.equal(memos[1].date, '2026/12/1');
  assert.ok(memos[1].text.includes('2件目のメモ'));

  // 汎用要点3点には「本人のメモ」が混入しないこと
  const stripped = stripPersonalMatchupMemos(strategy);
  assert.ok(!stripped.includes('1件目の古いメモ'));
  assert.ok(!stripped.includes('2件目のメモ'));
  assert.ok(!stripped.includes('3件目の最新メモ'));
  assert.ok(stripped.includes('序盤は逆サイドフルクリア'));

  const genericPoints = extractKeyMatchupPoints('JarvanIV', 'LeeSin', strategy);
  assert.ok(genericPoints.length > 0 && genericPoints.length <= 3);
  assert.ok(genericPoints.every((p) => !p.includes('最新メモ') && !p.includes('2件目のメモ') && !p.includes('古いメモ')));
});

test('extractKeyMatchupPoints - personal-memo-only strategy falls back to generic profile without mixing', () => {
  const onlyPersonal = formatMatchupMemoEntry(PERSONAL_MEMO_LABEL, '2026/12/2', '自分だけの極秘メモ');
  const memos = extractPersonalMatchupMemos(onlyPersonal, 2);
  assert.equal(memos.length, 1);
  assert.equal(memos[0].text, '自分だけの極秘メモ');

  const genericPoints = extractKeyMatchupPoints('JarvanIV', 'LeeSin', onlyPersonal);
  assert.ok(genericPoints.length > 0);
  assert.ok(genericPoints.every((p) => !p.includes('自分だけの極秘メモ')));
});

test('isMatchupErrorLine & extractKeyMatchupPoints - filters out analysis error texts (SPEC 33)', () => {
  assert.equal(isMatchupErrorLine('❌ 分析中に一時的なエラーが発生した。次はもっとうまくやってみせるよ。'), true);
  assert.equal(isMatchupErrorLine('分析中に一時的なエラーが発生した。次はもっとうまくやってみせるよ。'), true);
  assert.equal(isMatchupErrorLine('情報不足のため判断できません'), true);
  assert.equal(isMatchupErrorLine('Lv3スカトルは無理に争わず逆サイドのフルクリアを優先する'), false);

  const points = extractKeyMatchupPoints(
    'Zyra',
    'XinZhao',
    '❌ 分析中に一時的なエラーが発生した。次はもっとうまくやってみせるよ。',
  );
  assert.ok(points.length > 0);
  assert.ok(points.every((p) => !p.includes('分析中に一時的なエラーが発生した')));
});

test('shouldRunPregamePolling - obeys SPEC 35 conditions (30s interval, stop on live/hidden/paused/unregistered)', () => {
  assert.equal(PREGAME_POLL_INTERVAL_MS, 30_000);

  // 全条件OKならポーリング稼働
  assert.equal(
    shouldRunPregamePolling({
      riotIdLoaded: true,
      riotId: 'Player#JP1',
      isLiveActive: false,
      pollingEnabled: true,
      isTabHidden: false,
    }),
    true,
  );

  // Riot ID 未登録時は回さない
  assert.equal(
    shouldRunPregamePolling({
      riotIdLoaded: true,
      riotId: '',
      isLiveActive: false,
      pollingEnabled: true,
      isTabHidden: false,
    }),
    false,
  );

  // ライブ検出済みなら停止
  assert.equal(
    shouldRunPregamePolling({
      riotIdLoaded: true,
      riotId: 'Player#JP1',
      isLiveActive: true,
      pollingEnabled: true,
      isTabHidden: false,
    }),
    false,
  );

  // タブ非表示なら停止
  assert.equal(
    shouldRunPregamePolling({
      riotIdLoaded: true,
      riotId: 'Player#JP1',
      isLiveActive: false,
      pollingEnabled: true,
      isTabHidden: true,
    }),
    false,
  );

  // ユーザーが止めた場合は停止
  assert.equal(
    shouldRunPregamePolling({
      riotIdLoaded: true,
      riotId: 'Player#JP1',
      isLiveActive: false,
      pollingEnabled: false,
      isTabHidden: false,
    }),
    false,
  );

  // メイン未設定でもサブRiot IDがあればポーリング稼働
  assert.equal(
    shouldRunPregamePolling({
      riotIdLoaded: true,
      riotId: '',
      subRiotIds: ['SubAcc#JP1'],
      isLiveActive: false,
      pollingEnabled: true,
      isTabHidden: false,
    }),
    true,
  );
});

test('buildScanRiotIds - deduplicates case-insensitively and ignores invalid IDs', () => {
  assert.deepEqual(
    buildScanRiotIds('Main#JP1', ['Sub1#JP1', 'main#jp1', 'invalid-no-tag', '  Sub2#KR1  ', 'sub1#jp1']),
    ['Main#JP1', 'Sub1#JP1', 'Sub2#KR1'],
  );
  assert.deepEqual(buildScanRiotIds('', ['SubOnly#JP1']), ['SubOnly#JP1']);
  assert.deepEqual(buildScanRiotIds('', []), []);
});
