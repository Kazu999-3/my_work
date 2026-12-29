import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseIntroMessage,
  isGoldOrBelowRank,
  buildOnboardingWelcomeText,
} from '../onboardingProcessor';
import { KTM_RULE_COPY } from '../../../../shared/ktm_rules_copy.mjs';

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

test('buildOnboardingWelcomeText: ゴールド以下のみ中初級帯の3行が「次の一歩」の後ろに差し込まれる', () => {
  const baseParams = {
    discordId: '123456789012345678',
    ign: 'TestPlayer#JP1',
    mainLane: 'MID',
    subLane: 'SUP',
    ngLine: '・**カスタムNGレーン**: `JG`（チーム分け時にこのレーンへ配置されません）',
    mypageUrl: 'https://my-work-8jbd.vercel.app/mypage',
  };

  const goldText = buildOnboardingWelcomeText({
    ...baseParams,
    rankTier: 'GOLD',
    rankDisplay: 'GOLD II',
    grantedRoles: ['`🔰 初参加`', '`ゴールド`', '`MID`', '`SUP`', '`🔔 募集通知`'],
  });
  for (const line of KTM_RULE_COPY.onboardingTierLines) {
    assert.ok(goldText.includes(line), `goldText should include: ${line}`);
  }
  assert.ok(goldText.indexOf(KTM_RULE_COPY.onboardingTierLines[0]) > goldText.indexOf('初めてでも大丈夫です'));
  assert.ok(goldText.indexOf('📋 **登録内容**') > goldText.indexOf(KTM_RULE_COPY.onboardingTierLines[2]));
  assert.ok(goldText.length <= 2000);

  const platText = buildOnboardingWelcomeText({
    ...baseParams,
    rankTier: 'PLATINUM',
    rankDisplay: 'PLATINUM IV',
    grantedRoles: ['`🔰 初参加`', '`プラチナ`', '`MID`', '`SUP`', '`🔔 募集通知`'],
  });
  assert.ok(!platText.includes(KTM_RULE_COPY.onboardingTierLines[0]));
  assert.ok(platText.length <= 2000);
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
