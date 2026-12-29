import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseIntroMessage,
  isGoldOrBelowRank,
  buildOnboardingWelcomeText,
} from '../onboardingProcessor';

test('parseIntroMessage: 全角＃を含む LoL ID を半角#に正規化して抽出できる', () => {
  const content = [
    '・LoL ID: くーりゃん＃JP1',
    '・最高ランク: ゴールド2',
    '・得意なレーン2つ: mid、sup',
    '・カスタムNGレーン（2つまで）: jg',
  ].join('\n');

  const parsed = parseIntroMessage(content);
  assert.ok(parsed);
  assert.equal(parsed.ign, 'くーりゃん#JP1');
  assert.equal(parsed.gameName, 'くーりゃん');
  assert.equal(parsed.tagLine, 'JP1');
  assert.equal(parsed.mainLane, 'MID');
  assert.equal(parsed.subLane, 'SUP');
  assert.equal(parsed.ngLane1, 'JG');
  assert.equal(parsed.rawSelfIntro, content);
});

test('parseIntroMessage: 1番・2番得意なレーンが別行のテンプレートでも両方抽出できる', () => {
  const content = [
    '・LoL ID: 怒髪天を貫く何処へ行く#ラージャン',
    '・最高ランク:ブロンズ4',
    '・１番得意なレーン:adc',
    '・２番得意なレーン:top',
    '・カスタムNGレーン（2つまで）:Jg',
  ].join('\n');

  const parsed = parseIntroMessage(content);
  assert.ok(parsed);
  assert.equal(parsed.ign, '怒髪天を貫く何処へ行く#ラージャン');
  assert.equal(parsed.mainLane, 'ADC');
  assert.equal(parsed.subLane, 'TOP');
  assert.equal(parsed.ngLane1, 'JG');
});

test('parseIntroMessage: LoL ID（#タグ）が無い場合は null を返す', () => {
  assert.equal(parseIntroMessage('はじめまして！よろしくお願いします！'), null);
  assert.equal(parseIntroMessage('・LoL ID: タグなしプレイヤー'), null);
});

test('isGoldOrBelowRank: ゴールド以下は true、プラチナ以上は false を返す', () => {
  for (const tier of ['UNRANKED', 'IRON', 'BRONZE', 'SILVER', 'GOLD', 'GOLD I', null, '']) {
    assert.equal(isGoldOrBelowRank(tier), true, `${String(tier)} should be true`);
  }
  for (const tier of ['PLATINUM', 'PLATINUM IV', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER']) {
    assert.equal(isGoldOrBelowRank(tier), false, `${tier} should be false`);
  }
});

test('buildOnboardingWelcomeText: 最低限3ブロックで簡潔に組み立てられ、NG未設定やサブなしでも崩れない', () => {
  const withNg = buildOnboardingWelcomeText({
    discordId: '123456789012345678',
    ign: 'TestPlayer#JP1',
    rankDisplay: 'GOLD II',
    mainLane: 'MID',
    subLane: 'SUP',
    ngLanes: 'JG',
  });

  assert.ok(withNg.includes('<@123456789012345678>'));
  assert.ok(withNg.includes('・ID：`TestPlayer#JP1`（GOLD II）'));
  assert.ok(withNg.includes('・レーン：`MID` / `SUP`（NG：`JG`）'));
  assert.ok(withNg.includes('<#1528646515533287497>'));
  // 初回に不要な長文ルール（内部MMRや繰り上げ説明）が含まれないこと
  assert.ok(!withNg.includes('内部MMR'));
  assert.ok(!withNg.includes('繰り上げ'));
  assert.ok(withNg.length <= 350, `expected concise text <= 350 chars, got ${withNg.length}`);

  const withoutNgAndSub = buildOnboardingWelcomeText({
    discordId: '987654321098765432',
    ign: 'SoloPlayer#JP1',
    rankDisplay: 'PLATINUM IV',
    mainLane: 'TOP',
    subLane: '-',
    ngLanes: '',
  });

  assert.ok(withoutNgAndSub.includes('・レーン：`TOP`'));
  assert.ok(!withoutNgAndSub.includes('（NG：'));
  assert.ok(!withoutNgAndSub.includes(' / '));
  assert.ok(withoutNgAndSub.length <= 350);
});

test('parseIntroMessage: 運営の ignOverride 補完で #タグ欠損メッセージからレーン・ランクを維持して抽出できる', () => {
  const content = [
    '・LoL ID: タグ忘れプレイヤー',
    '・最高ランク: シルバー2',
    '・得意なレーン2つ: top、jg',
    '・カスタムNGレーン（2つまで）: adc',
  ].join('\n');

  // 通常パースは null
  assert.equal(parseIntroMessage(content), null);

  // 全角＃を含む ignOverride でも正規化されてレーン・NG・ランクが維持される
  const overridden = parseIntroMessage(content, 'タグ忘れプレイヤー＃JP1');
  assert.ok(overridden);
  assert.equal(overridden.ign, 'タグ忘れプレイヤー#JP1');
  assert.equal(overridden.gameName, 'タグ忘れプレイヤー');
  assert.equal(overridden.tagLine, 'JP1');
  assert.equal(overridden.mainLane, 'TOP');
  assert.equal(overridden.subLane, 'JG');
  assert.equal(overridden.ngLane1, 'ADC');
  assert.equal(overridden.declaredRank, 'シルバー2');

  // 不正な形式（#なし）の ignOverride は安全に null を返す
  assert.equal(parseIntroMessage(content, 'タグなしのまま'), null);
});
