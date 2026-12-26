# KTM ルール文面台帳（Copy Ledger）

正本ファイル: `shared/ktm_rules_copy.mjs`（型定義: `shared/ktm_rules_copy.d.ts`）
最終確認日: 2026-12-18

| 種別 | 場所 | 文面要旨 | 根拠仕様 | 最終確認日 |
| --- | --- | --- | --- | --- |
| 正本 | `shared/ktm_rules_copy.mjs` | MMR境界(1450)・繰り上げ初期値(`fill_only`)・対面保護目安(200)・判定時刻(20:00)・交代制(11人〜)の定数と正本文面 | SPEC 46 実態仕様 | 2026-12-18 |
| Portal | `04_PORTAL/src/lib/onboardingProcessor.ts` | 個別案内welcome文（MMR 1450基準・初期設定fill_only・合同卓時MMR差200目安） | `KTM_RULE_COPY.onboardingTierLines` | 2026-12-18 |
| Portal | `04_PORTAL/src/app/guide/tabs/GuideQuickStartTab.tsx` | 初心者向けクイックスタート（繰り上げ初期値・帯分け・辞退時の優先権リセット） | `KTM_RULE_COPY` / SPEC 46 | 2026-12-18 |
| Portal | `04_PORTAL/src/app/guide/tabs/GuideRulesTab.tsx` | 公式ルールブック（11人以上交代制・MMR1450基準・20:00帯/合同卓判定） | `KTM_RULE_COPY.guideParticipation*` / `guideDecision2000Summary` | 2026-12-18 |
| Portal | `04_PORTAL/src/app/guide/tabs/GuidePortalTab.tsx` | ポータル機能ガイド（合同卓判定の正確な説明） | `KTM_RULE_COPY.guidePortalCombinedLobbyNote` | 2026-12-18 |
| Portal | `04_PORTAL/src/app/guide/tabs/GuideBotTab.tsx` | Botコマンド・自動通知ガイド | SPEC 46 | 2026-12-18 |
| Portal | `04_PORTAL/src/app/player/PlayerSettingsPanel.tsx` | マイページ設定説明（`fill_only` 初期値 / `never` 自分の帯のみ） | `KTM_RULE_CONSTANTS` | 2026-12-18 |
| Portal | `04_PORTAL/src/app/balancer/_parts/*` | バランサー帯・対面保護の説明 | SPEC 46 | 2026-12-18 |
| Portal | `04_PORTAL/src/app/mentorship/*` | 先輩・後輩ハブのガイドライン（円満解散時のペナルティなし記載はメンターシップ固有仕様であり定期カスタム辞退とは無関係） | メンターシップ仕様 | 2026-12-18 |
| Portal | `04_PORTAL/src/app/page.tsx` | トップページの定期カスタム案内 | SPEC 46 | 2026-12-18 |
| Bot | `03_SYSTEMS/ktm_bot/src/ui/embeds.js` | `getWelcomeContent`・`PERIODIC_FOOTER_TEXT`・募集カード文面 | `KTM_RULE_COPY.botWelcomeRuleLine` / `periodicFooterText` | 2026-12-18 |
| Bot | `03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js` | 19:30助っ人募集・20:00開催判定・20:30最終判定（SPEC 48）・繰り上げDM（辞退時の優先権リセット注記）・リマインド | `KTM_RULE_COPY.upgradeDmDeclineNote` | 2026-12-26 |
| Bot | `03_SYSTEMS/ktm_bot/src/handlers/jobs/periodicCards.js` | 定期カスタム募集カード生成・帯分け表示 | SPEC 46 | 2026-12-18 |
| Bot | `03_SYSTEMS/ktm_bot/src/handlers/buttons/periodicRecruit.js` | 参加ボタン押下時のephemeral応答 | SPEC 46 | 2026-12-18 |
| Bot | `03_SYSTEMS/ktm_bot/src/handlers/commands.js` | スラッシュコマンド応答文面 | SPEC 46 | 2026-12-18 |
| Bot | `03_SYSTEMS/ktm_bot/src/utils/recruitmentStatus.js` | 募集ステータスバナー文面 | SPEC 46 | 2026-12-18 |
| Discord | `#はじめに` | サーバー案内・ルール概要（実物確認・Bot/手動運用対象） | SPEC 46 | 2026-12-18 |
| Discord | `#連絡板`（2026-10-08, 10-17, 11-25, 12-16） | 過去お知らせ（廃止・更新印対象。実投稿は手動/別途運用） | SPEC 46 | 2026-12-18 |
| Discord | `#定期カスタム` トピック / `#募集` 入口パネル / Bot説明文 | チャンネルトピック・入口パネル・Bot概要 | SPEC 46 | 2026-12-18 |
