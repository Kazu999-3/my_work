> 📦 **過去ログアーカイブ（2026-12-23以前・32,606行）は [logs_archive/DAILY_LOG_archive_2026_until_1223.md](file:///d:/my_work/02_FACTORY/logs_archive/DAILY_LOG_archive_2026_until_1223.md) に1行も削らず退避済み**（2026-12-28実施）。
> 本ファイルには直近のログのみを保持し、肥大化したら月次で logs_archive/ へ退避すること。

## 📅 2027-01-02（土）

### 🍀 【ktm_bot】土曜カスタム開催確定時の「中初級ベース」強調表示を全導線へ実装

- **背景**: ユーザー要望「土曜カスタムで開催が決定したタイミングで中級ベースだったらもう少し強調して表示できるようにしてほしい」を受け、募集カードバナー・チャンネルトピック・17:00リマインド・参加ボタンでの10名到達瞬間・20:00/20:30/観戦合流の開催確定告知すべてで「🍀【中初級ベース】」と緑色ハイライト Embed（中初級最優先＆上位オフレーン調整）を表示するようにした。
- **変更ファイル（明示7ファイル）**:
  - [`03_SYSTEMS/ktm_bot/src/utils/recruitmentStatus.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/utils/recruitmentStatus.js): `buildLowerBandConfirmedEmbed()` を新設し、`buildDayBanner()` の `low?.isReady` / `COMBINED_LOWER` / `COMBINED_MATCH2_LOWER` 見出しを `✅ 🍀 **【中初級ベース】...**` ＋引用サブ行に強調。
  - [`03_SYSTEMS/ktm_bot/src/utils/periodicChannelTopic.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/utils/periodicChannelTopic.js): 20:00判定前後とも `✅ 🍀 土曜21:00カスタム【中初級ベース】合同1卓開催確定！` を表示。
  - [`03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js): 17:00リマインド・20:00/20:30開催確定告知（中初級帯単独・合同1卓・第2戦〜）に `🍀【中初級ベース】` 見出しと `buildLowerBandConfirmedEmbed` を追加。
  - [`03_SYSTEMS/ktm_bot/src/handlers/buttons/periodicRecruit.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/buttons/periodicRecruit.js): `join_periodic` で未確定→中初級ベース/中初級帯単独確定に変わった瞬間の強調返信（二重投稿防止付き）と、`spectator_accept` 確定時の強調 Embed 添付を追加。
  - [`03_SYSTEMS/ktm_bot/_tests_v3/periodicCardUi.test.mjs`](file:///d:/my_work/03_SYSTEMS/ktm_bot/_tests_v3/periodicCardUi.test.mjs): 強調バナー・トピック・`buildLowerBandConfirmedEmbed` のテストを更新・追加。
  - [`03_SYSTEMS/ktm_bot/scripts/dry_run_recruitment_status.mjs`](file:///d:/my_work/03_SYSTEMS/ktm_bot/scripts/dry_run_recruitment_status.mjs): 新仕様（中初級ベース優先・最高レーンMMR基準・強調バナー）へ同期。
  - [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md): 本記録を追記。
- **検証結果**:
  - `node --check`（変更6ファイル全OK） / `npx wrangler deploy --dry-run`（582.28 KiB, gzip 127.26 KiB）OK。
  - `node --test _tests_v3/periodicCardUi.test.mjs _tests_v3/discordRedesignPhase1.test.mjs _tests_v3/combinedProtection.test.mjs tests/bot_bugfixes.test.mjs`: **全パス（exit 0）**。
  - `npm run dryrun:recruitment`: **全ケース不変条件クリア（exit 0）**。
- **再利用可能な3行ナレッジ**:
  1. `eventNotify.js` の二重投稿防止や20:30最終判定置換は `本日20:00 判定` の完全一致に依存しているため、強調装飾は絵文字や末尾追記で行い既存キー文字列を壊さない。
  2. 参加ボタンでの10名到達即時通知は、10人⇄9人の出入りで連投されないよう直近15件から `【${def.shortName}：中初級` を重複チェックしてから返信する。
  3. 仕様変更時は `scripts/dry_run_recruitment_status.mjs` も同時更新しておくと GitHub Actions `bot-syntax` ジョブの取りこぼしを防げる。
- `[要検証]`: 次回の土曜カスタムで10名到達時・20:00判定時に緑色ハイライト Embed 付きの強調告知が投稿されること。
- `[継続ウォッチ]`: なし。
- `[発信候補]`: なし。

### 🛠️ 【04_PORTAL】チーム分けページ（`/balancer`）全面ブラッシュアップ（不具合修正＋引き算UI＋当日時短機能）

- **背景**: ユーザーから「ポータルのチーム分けページに何か改善案とかある？」「全部いれて」の依頼を受け、現行コードとユーザビリティ憲章（`04_usability_rules.md`）・最高レーンMMR 1450基準の統一状態と照合し、不具合4点＋副次バグ1点、引き算UI3点、当日時短機能3点、およびブラウザ検証で検出されたUI崩れ3点を一括実装・検証した。
- **変更内容**:
  - **不具合・仕様ズレ修正**:
    1. 一括操作（Discord募集反映・全員ON/OFF・構成復元）を `applyBulkRosterUpdate`（`usePlayerRoster.ts` / `BalancerHeader.tsx`）に統合し、`localStorage` 即時保存＋変更分のみDB自動同期へ修正。
    2. 格差診断 `diagnoseMmrGaps`（`diagnosis.ts` / `GapDiagnosisPanel.tsx`）で見学固定（`is_spectator_fixed`）を除外し、最高レーンMMR（`getPlayerBandMmr`）基準へ統一。
    3. モバイルカード（`PlayerListTable.tsx`）へ「上位帯/中初級帯バッジ」と `(最高XXXX)` を追加し、詳細展開のレーン別MMRが `mmr_top..mmr_sup` からも表示されるよう修正。
    4. 手動スワップ `applyManualSwap` / `swapWholeTeams`（`teams.ts`）をディープコピー化（元案不変保護）、`BalanceResultModal.tsx` の旧 `'シルバー'` 判定を `effectiveTable?.band` 基準へ統一。
  - **引き算UI・ファーストビュー改善**:
    5. `page.tsx` 最上部へ `BalancerHeader` を引き上げ、`UsageGuide`・`ExperienceSummary`・`MatchingGlossary` はリスト下部へ折りたたみ集約。`TodayCustomStatsBar` と `BalancerStadiumView`（ライトUI統一）のAI戦術ブリーフィングを初期折りたたみへ変更。
    6. `PlayerListTable.tsx` の重複ボタン（「参加中だけ／参加予定」）を整理してフィルターをスリム2段化。
    7. 標準 `confirm()` を廃止し、ページ側は `ConfirmDialog`、結果モーダルのDiscord送信はインライン2ステップ確認へ統一。モーダル最下部の重複「陣営入替」ボタンを削除。
  - **開催当日の時短機能**:
    8. `laneSummary.ts` を新設し、`BalancerHeader.tsx` に「第1希望内訳」バー（0人不足・3人以上集中を強調）を追加。
    9. 参加希望11人以上時のみ、名前横に `🔰初参加優先` / `🎟️待機優先+N` 例外バッジを表示。
    10. 結果モーダルヘッダーに「入替リセット」（`useResultSwap.tsx`）と「再抽選」ボタンを追加。
  - **ブラウザ検証で見つかったUI微調整3点**:
    - `BackToTop.tsx`: `/balancer` のスマホ幅で下部クイックアクションバーと重なっていたため `hidden md:flex md:bottom-20 right-5` へ変更（PCのみ退避表示）。
    - `BalancerHeader.tsx`: 人数バッジの末尾1文字改行防止（`whitespace-nowrap`）。
    - `BalanceResultModal.tsx`: PC結果モーダル右上ヘッダーの「再抽選・陣営入替・閉じる」を1段収まりへ調整。
- **検証結果**:
  - `04_PORTAL`: `npx tsc --noEmit` **0エラー** / `npm test` **297 pass / 0 fail**（新規9件 `balancerUxImprovements.test.ts` 含む） / `npm run build` **59/59 成功**。
  - ブラウザ実機検証（`localhost:3104/balancer`、DB書込・Discord実送信なし）: PC 1280px・スマホ 390px ともに主要操作・重なり解消・横はみ出しなし・コンソール/ネットワークエラー（4xx/5xx）0件を確認。
- **再利用可能な3行ナレッジ**:
  1. 一括チェック変更を `setPlayers` だけで済ませるとリロード巻き戻りが起きるため、`localStorage` 即時保存＋変更行のみ `dirtyPlayerIdsRef` 経由でDB同期する専用ハンドラを通す。
  2. スワップ等の結果編集で元案へ戻す機能を持たせる場合、配列・選手オブジェクトのシャローコピーでは `currentRole` が書き換わるためディープコピーでイミュータブル性を保つ。
  3. 下部スティッキーバーを持つ画面では、共通の `BackToTop` ボタンをスマホ幅で非表示（`hidden md:flex`）にすると誤タップと重なりを構造的に防げる。
- `[要検証]`: デプロイ後の実運用で、Discord募集反映後のリロード保持・11人以上時の待機優先バッジ視認性・入替リセットの手触りを確認する。
- `[継続ウォッチ]`: PC幅（1280px・サイドバー展開時）の参加者テーブル右端列の横スクロール量は、今後の列整理候補として注視する。
- `[発信候補]`: なし（ポータルUX改善）。

### 🍀 【04_PORTAL】中初級ベース合同卓を「中初級最優先・上級NG後回し」へ刷新

- **背景**: ユーザー方針「中級者が楽しめるのを最優先に上級者のNGレーンとかは後回しで対面決まるようにしてほしい」を受け、中初級ベース合同卓（`forceOffroleForLowerBand`）において中初級者の希望レーン獲得・本人NG厳守・近い対面MMRマッチを最優先とし、上級サポーター（`ALL` 設定含む）のNGレーンは最初から後回し（`+25,000` の軽微ペナルティのみ）で配置されるように改修した。
- **変更ファイル（明示4ファイル）**:
  - [`04_PORTAL/src/app/api/balancer/route.ts`](file:///d:/my_work/04_PORTAL/src/app/api/balancer/route.ts): `forceOffroleForLowerBand` 時に `isUpperSupporter: true` を付与（`ALL` 設定の `ジャクシマス`・`こんぺいず` も漏れなく対象化）。
  - [`04_PORTAL/src/lib/balancer.ts`](file:///d:/my_work/04_PORTAL/src/lib/balancer.ts): `isUpperSup` 判定を導入し、`greedyAssign`・`evaluateTeamPermutations` で上級サポーターのNG/オフレーン除外のハードブロックを撤廃（NGは `+25,000` のみに軽減・`mainCount`/`ngCount` 集計対象外）。中初級者の第1希望ボーナス強化（常連も `-60,000`）・オフロール抑制と、中初級者対面への連続2乗ペナルティ（`laneMmrDiff^2 * 3.5`）およびレポート文言 `🔄 【中初級優先・対面調整】` を追加。
  - [`04_PORTAL/src/lib/__tests__/balancer.test.ts`](file:///d:/my_work/04_PORTAL/src/lib/__tests__/balancer.test.ts): 中初級8名全員の第1希望獲得（テストA）・不要時は上級者NGも回避（テストB）・180pt差より20pt差の好対面を作るために上級者NG後回し（テストC）を追加。
  - [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md): 本記録を追記。
- **検証結果**:
  - `04_PORTAL`: `npx tsc --noEmit` **0エラー** / `npm test` **297 pass / 0 fail** / `npm run build` **59/59 成功**。
- **再利用可能な3行ナレッジ**:
  1. `ALL` 設定の上級者は `offroleExcluded` が空になるため、`api/balancer/route.ts` から `isUpperSupporter: true` を明示付与しないと中初級ベース時の上位サポーター扱いが漏れる。
  2. 上級者のNGを「最初からハード除外せず `+25,000` の軽微ペナルティ」に落とし、中初級者の第1希望（`-60,000`〜`-100,000`）と対面MMR差2乗ペナルティ（`diff^2 * 3.5`）を組み合わせると、必要な時だけ自然に上級者NGが後回しになる。
  3. テストで全員同値MMR＋`searchDepth: 5` にすると偏った分割5件だけしか探索されないため、ロール構成を検証するテストではペア別MMRや `searchDepth: 35` を指定する。
- `[要検証]`: 本番デプロイ後の今夜の中初級ベース合同卓で、中初級メンバーが希望レーン・近い対面MMRで組まれ、必要に応じて上級者NGが後回しになること。
- `[継続ウォッチ]`: なし。
- `[発信候補]`: なし。

### 🔄 【04_PORTAL】MMRミスマッチ回避のためなら本人NGを条件付き緩和する2段階探索を追加

- **背景**: ユーザー方針「他にマッチするMMRがないのであれば本人のNGを貫通させてもいい」を受け、通常時は本人NGを厳守しつつ、本人NGを守ると「対面MMR差250以上（または `allowHigher=false` で差200以上）」や「初参加者の希望外れ」が残る場合に限り、NG緩和を解禁して実力差の小さい対面を組めるようにした。
- **変更ファイル（明示3ファイル）**:
  - [`04_PORTAL/src/lib/balancer.ts`](file:///d:/my_work/04_PORTAL/src/lib/balancer.ts): `collectCandidates(includeNgPermutations)` を導入。通常パスでミスマッチ＋初参加希望外れが0件なら即終了し、1件以上ある場合のみNG緩和パスを実行。実際に件数が改善した場合のみ緩和候補を採用（上位サポーター・柔軟層を優先緩和、下位帯初心者NGは保護）し、`balanceReport` へ `🔄 【対面MMRマッチ優先（NG緩和）】` を追記。
  - [`04_PORTAL/src/lib/__tests__/balancer.test.ts`](file:///d:/my_work/04_PORTAL/src/lib/__tests__/balancer.test.ts): NG貫通でMMRマッチするケースと、貫通してもミスマッチ数が減らない場合は無駄に貫通しないケースの2件を追加。
  - [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md): 本記録を追記。
- **検証結果**:
  - `04_PORTAL`: `npx tsc --noEmit` **0エラー** / `npm test` **295 pass / 0 fail** / `npm run build` **59/59 成功**。
- **再利用可能な3行ナレッジ**:
  1. 本人NG緩和を「通常パスでミスマッチ/初参加希望外れが残った時だけ再探索し、件数が減らなければ元の厳守案へ戻す」形にすると、通常時のNG厳守と計算コストゼロを保ちつつ極端な格差対面だけを防げる。
  2. NG緩和時のペナルティを「上位サポーター（30万）＜柔軟層（34万）＜通常（40万）＜こだわり（90万）＜下位初心者（250万）」と段階化することで、譲歩しやすい人から順にNGを緩められる。
  3. 緩和候補を採用する際は `minRelaxedBad` でフィルタし、`listB`/`listC` にも `ngViolationCount` 昇順を入れることで、案B・案Cで不要なNG貫通が増えるのを防げる。
- `[要検証]`: 本番バランサーで極端なMMR偏りがある回に、NG緩和とレポート表示が意図通り動くこと。
- `[継続ウォッチ]`: なし。
- `[発信候補]`: なし。

### 🛡️ 【04_PORTAL】オフレーン除外による本人NG貫通バグ修正（案1：本人NG絶対保護＋段階緩和）＆ ごりさんNG整合統一

- **背景**: 中初級ベース合同卓で上位帯にオフレーン除外（`forceOffroleForLowerBand`）がかかる際、`ng1`/`ng2` の2枠へ上書きマージしていたため、たみやさん（除外2＋本人NG2）やエマさん（除外1＋本人NG2）で本人NGが押し出されて貫通するバグがあった。また、ごりさんの `ng_roles`（`["JG","SUP"]`）と `ng_lane_1`/`ng_lane_2`（`SUP` のみ）が乖離していたため最新側へ統一した。
- **変更ファイル（明示5ファイル）**:
  - [`04_PORTAL/src/lib/balancer.ts`](file:///d:/my_work/04_PORTAL/src/lib/balancer.ts): `Player.offroleExcluded` を新設し、`greedyAssign` と `evaluateTeamPermutations` で本人NG（`ng1`/`ng2`）と分離。4段階カスケード（`strict` → `relax_secondary` → `relax_all` → 最終フォールバック `allowNg`）により本人NGを絶対保護しつつオフレーン除外を第2希望側から段階緩和する仕様へ改修。
  - [`04_PORTAL/src/app/api/balancer/route.ts`](file:///d:/my_work/04_PORTAL/src/app/api/balancer/route.ts): `ng1`/`ng2` への上書きマージを廃止し、オフレーン除外は `offroleExcluded` へ分離して渡すよう修正。
  - [`04_PORTAL/src/app/ktm-admin/_admin/useAdminRoster.ts`](file:///d:/my_work/04_PORTAL/src/app/ktm-admin/_admin/useAdminRoster.ts): 管理画面での `ng_lane_1`/`ng_lane_2` 更新時に `role_preferences.ng_roles` も同時更新するよう同期追加。
  - [`04_PORTAL/src/lib/__tests__/balancer.test.ts`](file:///d:/my_work/04_PORTAL/src/lib/__tests__/balancer.test.ts): 本人NG2枠＋オフレーン除外2枠の厳守テストと、固定枠競合時の段階緩和（第2希望のみ緩和）テストを2件追加。
  - [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md): 本記録を追記。
- **DB実データ整合（ごりさん）**: マイページ保存時は `ng_roles` と `ng_lane_1/2` を同時更新するため、後から管理/バランサー表で `ng_lane_2` が消された状態（`ng_lane_1='SUP'`, `ng_lane_2=null`）が最新。`role_preferences.ng_roles` を `["SUP"]` に統一済み。
- **検証結果**:
  - `04_PORTAL`: `npx tsc --noEmit` **0エラー** / `npm test` **293 pass / 0 fail** / `npm run build` **59/59 成功**。
- **再利用可能な3行ナレッジ**:
  1. 本人のNG制約（`ng1`/`ng2`）と一時的なルール制約（`offroleExcluded`）は同じフィールドへ混ぜず分離することで、枠数上限による押し出し貫通と緩和優先順位の制御を両立できる。
  2. 管理画面とマイページで同じ設定を別カラム（`ng_lane_1/2` と `role_preferences.ng_roles`）に持つ場合は、両方の保存経路で同期更新しないと後から片方だけ取り残される。
  3. 複数パス緩和（`strict` → `relax_secondary` → `relax_all`）とソフトペナルティを組み合わせると、緩和不要な分割が存在する限り制約を壊さず、詰まった時だけ安全に第2希望から緩められる。
- `[要検証]`: デプロイ後のバランサー実行で、たみやさん・エマさんの本人NGが貫通しないこと。
- `[継続ウォッチ]`: なし。
- `[発信候補]`: なし。

### ⚖️ 【04_PORTAL / ktm_bot】合同1卓を「人数比に関わらず中初級ベース（`COMBINED_LOWER`）優先」へ変更

- **背景**: 2027-01-02 土曜カスタムの参加者構成（上位6名・中初級5名）において、従来の「人数が多い帯をベース」では上位ベースが選ばれて低レート・初参加者がベンチへ回る逆転が起きていたため、合同1卓時は人数比に関わらず **常に中初級ベース（`COMBINED_LOWER`）を自動優先** するよう統一した。
- **変更ファイル（明示6ファイル）**:
  - [`04_PORTAL/src/lib/balancer/tierBand.ts`](file:///d:/my_work/04_PORTAL/src/lib/balancer/tierBand.ts): `buildTierBandLobbies()` で `upperNative.length >= 10`（`UPPER_ONLY`）／`lowerNative.length >= 10`（`LOWER_ONLY`）を先に判定した上で、合同1卓は人数比に関わらず `lowerReady && lowerNative.length > 0` を最優先（`COMBINED_LOWER`）に統一。
  - [`04_PORTAL/src/lib/__tests__/tierBand.test.ts`](file:///d:/my_work/04_PORTAL/src/lib/__tests__/tierBand.test.ts): 上位多ケース（6+4）の期待値更新と、今夜相当（上位6+中初級5）で中初級5名全員＋上位低い順5名が選ばれるテストを追加。
  - [`03_SYSTEMS/ktm_bot/src/utils/recruitmentStatus.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/utils/recruitmentStatus.js): `evaluateCombinedStatus()` の `m1`・`m2`・`bestBase` を人数比に関わらず中初級ベース優先へ変更。
  - [`03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js): 観戦枠への参加依頼（`useLower`）も `lowerReach` 優先へ統一。
  - [`03_SYSTEMS/ktm_bot/_tests_v3/periodicCardUi.test.mjs`](file:///d:/my_work/03_SYSTEMS/ktm_bot/_tests_v3/periodicCardUi.test.mjs): 募集中見込み・確定時・20:00判定後トピックの期待値を中初級ベース優先に更新。
  - [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md): 本記録を追記。
- **検証結果**:
  - `04_PORTAL`: `npx tsc --noEmit` **0エラー** / `npm test` **291 pass / 0 fail** / `npm run build` **59/59 成功**。
  - `ktm_bot`: 変更2ファイルの `node --check` OK / `node --test _tests_v3/periodicCardUi.test.mjs _tests_v3/combinedProtection.test.mjs` **14 pass / 0 fail**。
- **再利用可能な3行ナレッジ**:
  1. 合同1卓で `lowerReady` を無条件に優先すると、`upperNative >= 10 && lowerNative === 0` のときに `!lowerReady` が false になり「中初級0名＋上位10名」の誤判定が起きるため、`upperNative.length >= 10`／`lowerNative.length >= 10` の単独判定と `lowerNative.length > 0` ガードが必須。
  2. 合同1卓を常に中初級ベース優先にすると、上位帯＞中初級帯の日でも中初級全員＋初参加枠が守られ、上位帯の最高MMR側が1戦目ベンチ（補充枠はオフレーン制限）に回る。
  3. 手動で上位ベースを組む場合は `TableSplitPanel` の「この帯を選ぶ」から従来通り選択可能。
- `[要検証]`: 今夜（1/2 土曜 21:00〜）のバランサー実行で、中初級5名全員＋上位低い順5名（ジャクシマスさん1戦目ベンチ）が自動選出されること。
- `[継続ウォッチ]`: なし。
- `[発信候補]`: なし（カスタム帯分け運用改善）。

### 🎯 【04_PORTAL / ktm_bot】帯分け基準を「代表MMR 1450」→「最高レーンMMR 1450」へ統一（土曜カードランクアイコン含む）

- **背景**: ユーザーからカスタムの上級帯と中級の境目見直し相談を受け、本番DB実測（直近60日アクティブ32名）で代表MMRと最高レーンMMRを比較。`MaNo(1469)`〜`Tele(1446)` 間に 23pt の自然な断層があり、アクティブ上位が `8名 → 13名` に増え得意レーン格差も防げる **「最高レーンMMR 1450 基準（＋土曜募集カードのランクアイコンも最高レーンMMRへ統一）」** が採用された。
- **変更内容**:
  - **Portal (`04_PORTAL`)**:
    - `src/lib/balancer/tierBand.ts`: `getPlayerBandMmr()` を追加し、帯振り分け・繰り上げ/補充ソート・格下参加の完全オフレーン判定（`1550+`）をすべて最高レーンMMR基準に変更。
    - `src/app/api/balancer/route.ts`, `src/app/balancer/page.tsx`, `src/app/balancer/_parts/PlayerListTable.tsx`, `src/app/balancer/_parts/TableSplitPanel.tsx`: `getPlayerBandMmr()` 参照へ統一し、`TableSplitPanel` の表示値も最高レーンMMR（ツールチップに総合MMR併記）に更新。
    - `src/lib/opsCombinedCandidates.ts`, `src/app/api/admin/ops-summary/route.ts`: `getCandidateBandMmr()` 追加と `mmr_top..mmr_sup` の select 追加。
    - `shared/ktm_rules_copy.mjs` & `04_PORTAL/src/lib/ktm_rules_copy.mjs` および関連UI文言（`page.tsx`, `BalancerHeader.tsx`, `PageSections.tsx`, `leaderboard/page.tsx`, `player/[id]/page.tsx`, `GuidePortalTab.tsx`）を「最高レーンMMR 1450」基準に統一。
  - **Bot (`03_SYSTEMS/ktm_bot`)**:
    - `src/utils/ktmRank.js`: `getBandMmr()` 追加（全レーン未設定時は代表MMR、それも無ければ `null`）。
    - `src/utils/recruitmentLedger.js`, `src/utils/recruitmentStatus.js`, `src/handlers/buttons/periodicRecruit.js`, `src/handlers/lowbandPoll.js`: 土曜の帯判定・ランクアイコン・`上の帯NG` 判定・合同卓ソート・案内文を最高レーンMMR基準に統一（日曜・都度募集は代表MMR維持）。
  - **テスト追加**: `tierBand.test.ts`, `opsCombinedCandidates.test.ts`, `combinedProtection.test.mjs`。
- **検証結果**:
  - `04_PORTAL`: `npx tsc --noEmit` **0エラー** / `npm test` **281 pass / 0 fail** / `ktmRulesCopyConsistency.test.mjs` **1 pass / 0 fail** / `npm run build` **59/59 成功**。
  - `ktm_bot`: 変更対象5ファイルの `node --check` 全OK / `node --test _tests_v3/*.test.mjs` **55 pass / 2 fail**（失敗2件は今回無関係の既存 `adhocRecruitUi.test.mjs`・`recruitAutoJoin.test.mjs`）。
- **再利用可能な3行ナレッジ**:
  1. `getHighestLaneMmr()` は全レーン未設定時に `0` を返すため、帯判定には代表MMRへフォールバックして未設定時 `null` を返す `getBandMmr()` を分けると安全。
  2. 帯分け基準を最高レーンMMRに変えるときは、土曜募集カードのランクアイコンも同時に揃えるとロビー分けとアイコン強さの違和感が消える。
  3. 2027-01-02時点の実測では最高レーンMMR `1450` に 23pt の断層（`MaNo 1469` / `Tele 1446`）があり、完全オフレーン制限（`1550+`）も現役トップ3名に自然にかかる。
- `[要検証]`: デプロイ後の次回土曜募集カードで、`こんぺいず`・`sutaro`・`mel21` 等が上位帯ロビー・最高レーン相当アイコンで表示されることを確認する。
- `[継続ウォッチ]`: 既存で落ちている `adhocRecruitUi.test.mjs` / `recruitAutoJoin.test.mjs` の2件は別タスクで整備する。
- `[発信候補]`: なし（内部帯分け運用改善）。

### 🔁 【第2フェーズ追加バッチ（18:08 JST）】`Nidalee` 完了（`38,774 → 7,449字`）・残り18体は日次上限(429)で安全中断

- **背景**: ユーザー指示「`残りも今進めよう`」を受け、25,000字超の残り19体を前半8体→後半11体の2段で実行。`Nidalee` 完了後に全上位モデル（`3.8-flash` / `3-flash-preview` / `3.7-flash` / `3.5-flash`）が429/503枯渇したため `Garen` 時点で安全中断した（DB破損ゼロ）。
- **完了（1 / 19 体）**:
  - `Nidalee`: `38,774 → 7,449字`（JSON: `7,452字`）/ URL `52→52` / `Harvest 22→0` / `2026 1→0` / 未統合 `22→0` / 時刻 `78→26` / `facts` 7項目更新 / `hasDup7: false` / `coreCombos`・`behindPlaybook`: `true`（`gemini-3-flash-preview` + `3.5-flash-lite`、`knowledge_revisions` 退避済み）。
- **未処理残り（18体・次回 17:05 JST リセット後）**:
  - 30,000字超（7体）: `Rengar, Diana, Aatrox, Taliyah, Garen, Sion, Hecarim`
  - 25,000〜29,999字（11体）: `Ambessa, Jax, Ahri, Syndra, Tristana, Caitlyn, Nami, Gwen, Cassiopeia, Sylas, Jinx`
- **静的キャッシュ同期・検証（全緑）**:
  - `compile_champions.mjs --force-sync --force-supabase`: **`champions_detail_map.json` `45.58 MB → 45.43 MB`**、`統合本文 (enemy=GLOBAL) 取得成功: 173 件`。
  - `05_PILOT`: `npx tsc --noEmit` **0エラー** / `npm test` **475 pass / 0 fail / 1 skipped** / `npm run build` **31 / 31 ページ成功（Zero Egress 0MB）**。
- **変更ファイル（明示3ファイル）**: [`05_PILOT/src/data/champions_detail_map.json`](file:///d:/my_work/05_PILOT/src/data/champions_detail_map.json), [`05_PILOT/src/data/champions_summary.json`](file:///d:/my_work/05_PILOT/src/data/champions_summary.json), [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md)。
- **累計実績**: **22体 ＋ 全6レーン攻略** の2027年再構築完了。

### ✅ 【17:05 JST タイマー完走】肥大チャンピオン辞典 上位12体（12/12）＋ 未承認旧記事5件（5/5）再構築・`champions_detail_map.json` 45.58MB達成

- **背景**: 17:05 JST の定期タイマー発火に伴い、Gemini 無料枠リセット後の予約タスク1（肥大辞典上位12体）およびタスク3（未承認旧記事5件）を順番に実行し、静的キャッシュ同期・フル検証まで全勝完走した。
- **タスク1：チャンピオン辞典 上位12体 Before / After（12 / 12 更新成功・全件 `knowledge_revisions` 退避済み・URL 100% 温存・`Harvest 0`・アタカン `0`・未統合 `0`・`facts` 7項目全更新・`hasDup7: false`）**:
  | チャンピオン | 文字数 (Before → After) | URL | Harvest | アタカン | 2026 | 未統合 | JSON長 | モデル |
  | --- | --- | :---: | :---: | :---: | :---: | :---: | :---: | --- |
  | `Graves` | `68,669 → 10,822` | `103→103` | `37→0` | `0→0` | `14→6` | `36→0` | `10,825` | `3-flash-preview` |
  | `MasterYi` | `68,982 → 11,424` | `102→102` | `54→0` | `1→0` | `18→7` | `43→0` | `11,427` | `3-flash-preview` |
  | `LeeSin` | `60,441 → 8,523` | `81→81` | `26→0` | `0→0` | `22→9` | `32→0` | `8,526` | `3-flash-preview` |
  | `Talon` | `59,126 → 9,600` | `77→77` | `30→0` | `1→0` | `9→4` | `40→0` | `9,603` | `3-flash-preview` |
  | `Viego` | `57,062 → 13,131` | `69→69` | `18→0` | `0→0` | `12→5` | `28→0` | `13,134` | `3.8-flash` |
  | `Chogath` | `56,790 → 8,602` | `78→78` | `32→0` | `1→0` | `17→6` | `41→0` | `8,606` | `3-flash-preview` |
  | `Shaco` | `44,462 → 7,646` | `70→70` | `27→0` | `0→0` | `4→2` | `24→0` | `7,649` | `3-flash-preview` |
  | `Kindred` | `43,735 → 7,945` | `26→26` | `12→0` | `0→0` | `0→0` | `18→0` | `7,948` | `3-flash-preview` |
  | `Ekko` | `43,536 → 7,975` | `62→62` | `24→0` | `0→0` | `13→5` | `31→0` | `7,978` | `3-flash-preview` |
  | `Nocturne` | `42,241 → 14,266` | `54→54` | `19→0` | `0→0` | `15→7` | `25→0` | `14,271` | `3.8-flash` |
  | `Volibear` | `42,633 → 11,212` | `63→63` | `18→0` | `1→0` | `11→4` | `23→0` | `11,216` | `3.8-flash` |
  | `Aphelios` | `40,253 → 6,576` | `41→41` | `26→0` | `0→0` | `9→3` | `14→0` | `6,579` | `3-flash-preview` |
- **タスク3：未承認旧記事5件 Before / After（5 / 5 成功・失敗0・クォータ中断0）**:
  - `#44025 → #45162`: `1,327 → 2,198字` / `3.1-flash-lite → gemini-3-flash-preview` / `facts 4 → 12`（非攻略退避せず2027年版ソロQ撤退戦略として再解析成功）
  - `#44016 → #45163`: `1,550 → 1,792字` / `3.1-flash-lite → gemini-3-flash-preview` / `facts 4 → 4`
  - `#43994 → #45164`: `1,326 → 1,963字` / `3.1-flash-lite → gemini-3-flash-preview` / `facts 4 → 6`
  - `#43971 → #45165`: `881 → 804字` / `3.1-flash-lite → gemini-3.5-flash-lite` / `facts 1 → 1`
  - `#43898 → #45166`: `997 → 846字` / `3.1-flash-lite → gemini-3.5-flash-lite` / `facts 4 → 4`
- **静的キャッシュ同期・フル検証（全緑）**:
  - `compile_champions.mjs --force-sync --force-supabase`: **19秒・エラー0**、**`champions_detail_map.json` `49.88 MB → 45.58 MB`（-4.30 MB）**、`統合本文 (enemy=GLOBAL) 取得成功: 173 件`（重複0件）。
  - `05_PILOT`: `npx tsc --noEmit` **0エラー** / `npm test` **458 pass / 0 fail / 1 skipped** / `npm run build` **30 / 30 ページ成功（Zero Egress 0MB）**。
- **変更ファイル（明示4ファイル）**: [`05_PILOT/src/data/champions_detail_map.json`](file:///d:/my_work/05_PILOT/src/data/champions_detail_map.json), [`05_PILOT/src/data/champions_summary.json`](file:///d:/my_work/05_PILOT/src/data/champions_summary.json), [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md), [`02_FACTORY/TODO.md`](file:///d:/my_work/02_FACTORY/TODO.md)。
- **再利用可能な3行ナレッジ**:
  1. 17:00 JST リセット直後であれば、`gemini-3.8-flash`（混雑時503/タイムアウト）と `gemini-3-flash-preview`（高速安定）の多段切替で12体＋記事5件を1回も中断せず完走できる。
  2. 上位12体を2027年7章構成へ再構築すると、`champions_detail_map.json` は **`49.88 MB → 45.58 MB`（-4.30 MB）** までスリム化され、ビルドも2.8秒台で軽快に回る。
  3. 累計 **21体（初回6体＋Zyra/Elise/Khazix＋今回12体）＋ 全6レーン攻略** の2027年再構築が完了した。
- `[継続ウォッチ]`: 残りの25,000〜40,000字未満の肥大化チャンピオン（18体前後）と直近60日未承認旧記事（約348件）は、日次リセット後の小ロットバッチで段階的に進める。

### 📊 【05_PILOT / scripts】チャンピオン辞典へ「自分の実測勝率」表示 ＆ Lolalyticsメタ定期更新スクリプト組み込み（17:10 JST）

**概要**:
チャンピオン辞典の勝率表示（Lolalytics Emerald+ 30日基準）に自分のソロQ実測勝率を添えて表示するようにし、同梱 `lolalytics_lane_meta.json` の鮮度停止（2026-11-10止まり）を週次自動更新へ組み込んだ。

1. **Lolalytics メタ定期更新スクリプト（`scripts/update_lolalytics_meta.py` / `.github/workflows/knowledge-weekly-optimize.yml`）**:
   - DataDragon + Lolalytics `ep=tier` API（`lane` パラメータ別5レーン取得）から `05_PILOT/src/data/lolalytics_lane_meta.json`（424件）と `ktm_settings.lolalytics_lane_meta_stats` を更新するスクリプトを新設。
   - 手元で実測実行し、`2026-11-10` ➔ `2027-01-02`（424件）へ最新化。週次ワークフローにも組み込み済み。
2. **自分のチャンピオン別勝率表示（`myChampionStats.ts` ＋ `myChampionStats.test.ts` / `api/pilot/settings/route.ts` / `usePilotSettings.ts` / `ChampionListView.tsx` / `ChampionHeroBanner.tsx`）**:
   - `soloq_match_history`（直近500戦）からチャンピオン別の試合数・勝敗・勝率を集計し、辞典一覧カードへ `自分 60%(6/10)`、詳細画面バナーへ `自分: 60.0% (6勝4敗)` を添えて表示。
3. **検証結果**:
   - `05_PILOT`: 単体テスト 456/456 合格、`npx tsc --noEmit` エラー 0、`npm run build` 成功（Egress 0MB）。

**再利用可能な3行ナレッジ**:
1. Lolalytics `ep=tier` API は `lane` パラメータを付けないと `tier` ブロックが返らないため、5レーン（`top`/`jungle`/`middle`/`bottom`/`support`）を個別に取得してマージする必要がある。
2. 辞典一覧に自分の勝率を添える場合、別APIを新しく増やさず `/api/pilot/settings` に直近500戦の `champion, win` 集計を相乗りさせるとネットワーク往復が増えない。
3. 自分の勝率表示も `winRateStyle.ts` の 50% 基準（緑/赤）を共通利用することで全画面の色分け一貫性を保てる。

- `[要検証]`: デプロイ後の本番辞典一覧・詳細画面で、世界統計勝率の横に「自分 ○○% (○/○)」が表示されること。
- `[継続ウォッチ]`: 週次の `knowledge-weekly-optimize.yml` で `lolalytics_lane_meta.json` が自動更新され続けること。
- `[発信候補]`: なし（辞典UX・データ鮮度改善）。

### 🔁 【05_PILOT UI改善】2アカウント（`Kazurin#4036` ⇄ `Kazu#4036`）を全画面1クリック切替に統一

- **背景**: ユーザーから「パイロットのユーザーID2つ切り替え不要にしたい。合算というよりかはボタン1つで切り替えにしてほしい」との要望を受け、入力し直しや画面ごとのズレを無くし、どの画面にいても1タップで往復切替できる構成へ改修した。
- **変更ファイル（明示7ファイル）**:
  - [`05_PILOT/src/lib/pilotProfile.ts`](file:///d:/my_work/05_PILOT/src/lib/pilotProfile.ts): `PRESET_RIOT_ACCOUNTS` / `RIOT_ID_CHANGED_EVENT` / `COACH_RIOT_ID_STORAGE_KEY` / `getNextPresetRiotId` / `togglePresetRiotId` / `broadcastRiotIdChange` を追加。
  - [`05_PILOT/src/components/GlobalNavbar.tsx`](file:///d:/my_work/05_PILOT/src/components/GlobalNavbar.tsx): ヘッダー右端に **`⇄ Kazurin` / `⇄ Kazu`** の1クリック切替ボタンを追加（`localStorage`・`profile`・カスタムイベント・`storage` イベントと即時同期）。
  - [`05_PILOT/src/app/coach/riotIdContext.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/riotIdContext.tsx): 2ボタン並びを **`⇄ {次のID} に切替` の1ボタン** へ整理し、ヘッダー切替と即時連動。
  - [`05_PILOT/src/app/coach/_analyzer/AnalyzerSearchPanel.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/_analyzer/AnalyzerSearchPanel.tsx): 候補に `Kazu#4036 (ノーマル)` を追加。
  - [`05_PILOT/src/app/pregame/_pregame/PregameBriefClient.tsx`](file:///d:/my_work/05_PILOT/src/app/pregame/_pregame/PregameBriefClient.tsx): `RIOT_ID_CHANGED_EVENT` / `storage` 購読を追加して1クリック切替に即時追従。
  - [`05_PILOT/src/lib/__tests__/pilotProfile.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/pilotProfile.test.ts): プリセット往復切替（小文字・空文字・別ID含む）の単体テストを追加。
  - [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md): 本記録を追記。
- **検証結果（全緑）**:
  - `05_PILOT`: `npx tsc --noEmit` **0エラー** / `npm test` **453 / 453 パス（fail 0）** / `npm run build` **30 / 30 ページ成功（Zero Egress 0MB）**。
- **再利用可能な3行ナレッジ**:
  1. 同一タブ内の複数コンポーネント間で `localStorage` を同期したい場合、ネイティブの `storage` イベントは発火しないため、`CustomEvent`（`broadcastRiotIdChange`）と併用すると全画面が即座に揃う。
  2. 2アカウントを日常的に行き来する場合は、ヘッダー固定位置に「押すたび交互切替」の1ボタンだけ置くと、合算によるデータ混在を避けつつ入力・視線移動を最小化できる。
  3. コーチの `/coach` の `PostGameTab` は `key={activeRiotId}` を持っているため、ID切替時に前アカウントの表示残留が構造的に起きない。
- `[要検証]`: デプロイ後に PC / スマホ両方でヘッダーの切替ボタンを押し、`/coach`（試合後・成績の分析）と `/pregame` が即座に切り替わり、1段レイアウトが崩れないか実機確認する。

### 📬 【DMダイジェスト品質改善】要約の3重オウム返し・同一動画重複を解消し「核心＋具体ポイント」構成へ刷新

- **背景**: ユーザーから「DMに届く記事の要約の質が悪くて同じことの繰り返し」「もっと要約だけで為になる動画だと分かるようにしてほしい」とのフィードバックを受け、直近5日分の `daily_digests` 実データと生成・配信コードを点検した。
- **特定した根本原因4点**:
  1. 1カード内で `title` → `⭐ なぜ注目` → `gist` が同じ内容の3重オウム返しになっていた。
  2. 同一 `source_url`（分解子記事など）の事前集約・過去14日URL突合が無く、同日連発・連日再配信が発生していた（例：12/31エリス3連発、12/28→12/29デス後TOP5再配信）。
  3. 1つの主張を `・条件→ / ・行動→ / ・理由→` の3行に引き伸ばす水増しや、雑談・除外文言（「解説なしのため除外」等）の `items` 誤混入が起きていた。
  4. 148件など大量解析日の `maxOutputTokens: 8192` では `finishReason=MAX_TOKENS` による JSON 途中切断リスクがあった。
- **変更ファイル（明示6ファイル）**:
  - [`05_PILOT/src/lib/dailyDigest.ts`](file:///d:/my_work/05_PILOT/src/lib/dailyDigest.ts): `core_takeaway` / `source_url` 型拡張、`normalizeSourceKey` / `stripVideoInfoHeader` / `prepareDigestCandidates` / `isAccidentalOmissionText` 追加、4要素役割分担プロンプト刷新、同一チャンピオン `featured` 重複抑止、`maxOutputTokens: 16384`＋出力スリム化指示。
  - [`05_PILOT/src/app/api/digest/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/digest/route.ts): `pastItems` へ `source_url` を追加して過去14日同一動画URLの機械的除外を有効化。
  - [`05_PILOT/src/lib/__tests__/dailyDigest.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/dailyDigest.test.ts): URL正規化・ヘッダー除去・事前既出除外・事前統合・誤混入ガード・同チャンプ重複抑止テストを追加。
  - [`03_SYSTEMS/ktm_bot/src/handlers/jobs/pilotDigestDm.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/jobs/pilotDigestDm.js): `extractOneLiner` 上限 `80→110` 拡張、`core_takeaway` あり時の新フォーマット（`🏷️ 切り口` / `📌 この動画の核心` / `🎯 実戦で使える具体ポイント`）＋旧ペイロード後方互換。
  - [`03_SYSTEMS/ktm_bot/_tests_v3/pilotDigestDm.test.mjs`](file:///d:/my_work/03_SYSTEMS/ktm_bot/_tests_v3/pilotDigestDm.test.mjs): 新フォーマット描画テストを追加。
  - [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md): 本記録を追記。
- **検証 ＆ 実データドライラン結果（DB書込・DM実送信なし）**:
  - `05_PILOT`: `npx tsc --noEmit` **0エラー** / `npm test` **452 / 452 パス（fail 0）**。
  - `ktm_bot`: `node --test _tests_v3/pilotDigestDm.test.mjs` **7 / 7 パス（fail 0）**。
  - `2027-01-01` 実データ事前重複遮断: 適格 `148件` → 過去14日同一動画URL既出除外 **`1件`**（`#44969` シンジド）＋当日同一動画URL事前統合 **`83件`** → LLM投入候補 **`64件`（-57%）**。
  - 上位3モデル（`3.8-flash` / `3.7-flash` / `3-flash-preview`）が無料枠429のため `gemini-3.5-flash-lite` フォールバックで完走（初回 `8192` では `MAX_TOKENS` 切断→`16384`＋出力スリム化で完走、`delivered 64 + merged 83 + omitted 1 = total 148`）。
- **再利用可能な3行ナレッジ**:
  1. `2027-01-01` の適格148件のうち **83件（56%）は当日同一動画URLの重複記事** だったため、LLM投入前のURL正規化グルーピングだけで入力量と重複ノイズを半減できる。
  2. 多件数日の JSON 出力で `core_takeaway` 等を追加すると `maxOutputTokens: 8192` では `finishReason=MAX_TOKENS` で途中切断される。`16384` 化と `other` の `gist` 短縮指示で回避できる。
  3. プロンプトのJSON出力例に実在データ（今回ならボリベア）を入れると軽量モデルが例文に引っ張られるため、次回改善時は架空または一般化した例に差し替えるのが望ましい。
- `[要検証]`: 17:00 JST 以降の上位モデル回復後、明朝以降の配信で `other` の足切り厳格さ（`3.5-flash-lite` では59本残った点）と新カードの見やすさを実機DMで確認する。
- `[発信候補]`: 動画要約を「切り口ラベル／勘違いvs正解の核心／場面別1行アクション」の3層に分けたらAIのオウム返しが消えた設計メモ。

### 🛡️ 【タスク1〜4実行結果】`note_draft` お断り文20体一括掃除・Dependabot #133（`minimatch`）解消・API枯渇分は安全中断

- **背景**: ユーザー承認「`1,2,3,4全部して`」を受け、API消費ゼロの②・④を先行実行したうえで、①肥大チャンピオン辞典上位12体、③未承認旧記事5件を順次実行した。
- **タスク別実測結果**:
  1. **タスク2（`champion_facts.note_draft` AIお断り文掃除）: ✅ 完了（`20 → 0件`）**
     - `Ambessa, Aphelios, Velkoz, Sion, Ziggs, Aurora, Evelynn, Kindred, Taric, Nocturne, Naafiri, Leona, Sylas, Vayne, TahmKench, Bard, Tryndamere, Zeri, Karthus, Kennen` の20体を `knowledge_revisions` 退避のうえ空文字化。再取得で残存 **0件** を確認。
  2. **タスク4（GitHub Dependabot #133 / `04_PORTAL` `minimatch` 脆弱性）: ✅ 完了**
     - [`04_PORTAL/package.json`](file:///d:/my_work/04_PORTAL/package.json) の `overrides.minimatch` を `^11.0.1 → ^11.0.25` へ引き上げ、`npm install` で全件 **`minimatch@11.0.33`** へ更新。
     - 検証: `npm audit --omit=dev` **0 vulnerabilities** / `npx tsc --noEmit` **0エラー** / `npm test` **278 / 278 パス（fail 0）**。
     - （別件メモ: devDependencies 側に `js-yaml` の high 1件が残っているがスコープ外のため未変更。）
  3. **タスク1（肥大辞典上位12体再構築）: ⏸ 安全中断（DB未変更）**
     - 太平洋時間0時（**17:00 JST**）リセット前のため、`gemini-3.8-flash` / `3-flash-preview` / `3.7-flash` が日次429、`gemini-3.5-flash` が `Graves/MasterYi/LeeSin` で503→`Talon` で429となり `quota_stopped: true` で安全中断。
     - 未処理12体: `Graves, MasterYi, LeeSin, Talon, Viego, Chogath, Shaco, Kindred, Ekko, Nocturne, Volibear, Aphelios`。
  4. **タスク3（未承認旧記事5件再生成）: ⏸ 品質保護のため見送り**
     - 上位モデル枯渇状態で回すと `3.5-flash-lite` での低品質再生成になるため未実行（17:00 JST リセット後に再実行）。
- **静的キャッシュ同期・フル検証（全緑）**:
  - `compile_champions.mjs --force-sync --force-supabase`: **`統合本文 (enemy=GLOBAL) 取得成功: 173 件`（全173体・重複0件）**、`champions_detail_map.json` **`49.88 MB`**（50MB未満維持）。
  - `05_PILOT`: `npx tsc --noEmit` **0エラー** / `npm test` **448 / 448 パス** / `npm run build` **30 / 30 ページ成功（Zero Egress 0MB）**。
- **変更ファイル（明示6ファイル）**: [`04_PORTAL/package.json`](file:///d:/my_work/04_PORTAL/package.json), [`04_PORTAL/package-lock.json`](file:///d:/my_work/04_PORTAL/package-lock.json), [`05_PILOT/src/data/champions_detail_map.json`](file:///d:/my_work/05_PILOT/src/data/champions_detail_map.json), [`05_PILOT/src/data/champions_summary.json`](file:///d:/my_work/05_PILOT/src/data/champions_summary.json), [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md), [`02_FACTORY/TODO.md`](file:///d:/my_work/02_FACTORY/TODO.md)。
- **追加対応（2027-01-02 00:53 JST）**:
  - [`04_PORTAL/package.json`](file:///d:/my_work/04_PORTAL/package.json) に `overrides.js-yaml: "^4.3.3"` を追加して `GHSA-2xrw-5p2q-h55j`（High）を解消。`npm ls js-yaml` → **`js-yaml@4.3.3`**、`npm audit` → **`found 0 vulnerabilities`（完全ゼロ件）**、`npx tsc --noEmit` **0エラー**、`npm test` **278 / 278 パス**。
  - 本日 **17:05 JST** 発火のワンショットタイマーを設定し、タスク1（肥大辞典上位12体）＋タスク3（未承認旧記事5件）＋静的キャッシュ同期を予約済み。
- `[要検証]`: 17:00 JST 以降のクォータ回復後にタスク1（上位12体）とタスク3（未承認旧記事5件・`#44025` の `_handle_non_instructional` 挙動確認含む）を再実行する。

## 📅 2027-01-01（金）

### ✅ 【第2フェーズ残り完走（17:05 JST タイマー発火）】`Zyra`・`Elise`・`Khazix`正規行＋全6レーン攻略2027年再構築・`champions_detail_map.json` 49.34MB達成

- **背景**: 17:05 JST の定期タイマー発火を受け、Gemini 無料枠回復後の第2フェーズ残り対象（チャンピオン辞典3体 `Zyra, Elise, Khazix` ＋ 全6レーン攻略 `JG, TOP, ADC, COMMON, MID, SUP`）を2027年仕様で再構築し、静的キャッシュ同期・50MB未満化・フル検証まで完走した。途中で `matchup_sentinel(GLOBAL)` の重複行3件（`Sion`, `Graves`, `Khazix`）を発見し、[`rebuild_guides_2027.py`](file:///d:/my_work/scripts/rebuild_guides_2027.py) を正規/最長行優先選択（`pick_canonical_global_row`）へ修正して `Khazix` 正規行（`224564` / 73,625字）も再構築した。
- **チャンピオン辞典3体 Before / After（全件 `knowledge_revisions` 退避済み・`hasDup7: false`・`facts` 7項目更新）**:
  | チャンピオン | 文字数 (Before → After) | URL温存 | Harvest | 2026 | 未統合記事 | 使用モデル |
  | --- | --- | --- | --- | --- | --- | --- |
  | `Zyra` | `44,631 → 13,159`（JSON: `13,163`） | `79→79` | `23→0` | `6→1` | `24→0` | `gemini-3.8-flash` / `3.5-flash-lite` |
  | `Elise` | `87,961 → 11,145`（JSON: `11,151`） | `98→98` | `51→0` | `3→1` | `56→0` | `gemini-3-flash-preview` / `3.5-flash-lite` |
  | `Khazix`（正規行 `224564`） | `73,625 → 10,276`（JSON: `10,279`） | `76→76` | `34→0` | `2→1` | `37→0` | `gemini-3-flash-preview` / `3.5-flash-lite` |
  ※副次的に初回実行時に旧重複行 `221138`（`champ_KhaZix_global`）が `161 → 2,947字` へ更新されたが、`champions_detail_map.json` は `id` 昇順で正規行 `224564`（`10,279字`）を採用済み。
- **全6レーン攻略 Before / After（6 / 6 完走・全件 `gemini-3-flash-preview`・URL 100% 温存）**:
  | レーン | 文字数 (Before → After) | URL温存 | Harvest | 2026 | 時刻数 |
  | --- | --- | --- | --- | --- | --- |
  | `JG` | `106,846 → 10,020` | `75→75` | `2→0` | `19→1` | `92→20` |
  | `TOP` | `34,511 → 8,546` | `29→29` | `0→0` | `8→5` | `6→8` |
  | `ADC` | `30,829 → 6,057` | `25→25` | `0→0` | `6→3` | `18→19` |
  | `COMMON` | `29,132 → 6,865` | `18→18` | `0→0` | `5→1` | `6→9` |
  | `MID` | `24,170 → 9,790` | `42→42` | `0→0` | `7→4` | `15→9` |
  | `SUP` | `12,011 → 6,350` | `11→11` | `0→0` | `6→2` | `9→18` |
- **検証結果（全件通過）**:
  - `compile_champions.mjs --force-sync --force-supabase`: **18秒・エラー0**、`champions_detail_map.json` **`50.08 MB → 49.34 MB`（GitHub推奨 50.00 MB 未満クリア）**。
  - `05_PILOT`: `npx tsc --noEmit` **0エラー** / `npm test` **448 / 448 パス（fail 0）** / `npm run build` **30 / 30 ページ成功（Zero Egress 0MB）**。
  - Python: `py_compile` EXIT 0 / `unittest`（3ファイル）**45 / 45 パス（0.333s）**。
- **変更ファイル（明示6ファイル）**: [`scripts/rebuild_guides_2027.py`](file:///d:/my_work/scripts/rebuild_guides_2027.py), [`scripts/test_rebuild_guides_2027.py`](file:///d:/my_work/scripts/test_rebuild_guides_2027.py), [`05_PILOT/src/data/champions_detail_map.json`](file:///d:/my_work/05_PILOT/src/data/champions_detail_map.json), [`05_PILOT/src/data/champions_summary.json`](file:///d:/my_work/05_PILOT/src/data/champions_summary.json), [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md), [`02_FACTORY/TODO.md`](file:///d:/my_work/02_FACTORY/TODO.md)。
- **再利用可能な3行ナレッジ**:
  1. `matchup_sentinel(enemy=GLOBAL)` には過去に表記揺れ由来の重複行（`Sion` `id=238412` / `Graves` `id=222866` / `Khazix` `id=221138`）が混在しており、`limit=1` で取ると短い重複行を誤更新する。必ず `matchup_id == champ_{id}_global` または最長行を優先選択する。
  2. `JG` 攻略（10.6万字）や `Elise`（8.7万字）・`Khazix`（7.3万字）は `gemini-3-flash-preview` 1発統合で 1万〜1.3万字へ綺麗に重複解消でき、`URL 100%` と `Harvest 0` を同時に達成できる。
  3. 肥大上位2〜3体をスリム化するだけで `champions_detail_map.json` は `50.08 MB → 49.34 MB` と GitHub 推奨上限（50.00 MB）を下回る。
- `[要検証]`: `matchup_sentinel(GLOBAL)` の重複ゴミ行3件（`Sion` `id=238412` 596字 / `Graves` `id=222866` 1,795字 / `Khazix` `id=221138` 2,947字）はユーザー確認のうえ削除整理する。
- **✅ 追記（2027-01-01 17:55 JST）**: ユーザー承認（`y`）により上記3行を `knowledge_revisions` 退避後に安全削除完了（**176 → 173件・重複 0件**・正規3行 `62249` / `3382` / `224564` 残存確認済み）。

### 🚀 【第2フェーズ仕上げ（クォータ消費ゼロ）】辞典6体の静的キャッシュ本番反映・178MB→50MB軽量化・見出し重複＆`#44025`クラッシュ修正

- **背景**: Gemini無料枠の日次20回上限（17:00 JST 頃回復）を待つ間に、API消費ゼロで完結できる①再構築済み6体の静的キャッシュ本番反映、②6体すべてに出ていた末尾見出し重複番号（`## 7. 実戦動画...`）根絶、③`Zyra` 向けユニーク時刻判定適正化、④`#44025` で発生した `reanalyze_article.py` の `NonInstructionalVideo` 未捕捉クラッシュ修正を実施した。同期作業の途中で **`compile_champions.mjs` の `Promise.all` 負荷スパイク＆`globalGuide.sections`（未使用27.4M文字）による `178.07 MB` OOM 爆発** という重大地雷を発見し、あわせて根本解消した。
- **変更・更新ファイル一覧（明示10ファイル）**:
  1. [`scripts/rebuild_guides_2027.py`](file:///d:/my_work/scripts/rebuild_guides_2027.py) & [`scripts/test_rebuild_guides_2027.py`](file:///d:/my_work/scripts/test_rebuild_guides_2027.py): `reattach_video_index_section` で退避インデックスの古い章番号（`## 7. ` 等）を除去し、ユニーク時刻判定の分岐を `effective_before_chars >= 30000` へ適正化（`Zyra` 対応）。テスト2件追加。
  2. [`05_PILOT/src/lib/bibleOptimizeGuard.ts`](file:///d:/my_work/05_PILOT/src/lib/bibleOptimizeGuard.ts) & [`05_PILOT/src/lib/__tests__/bibleOptimizeGuard.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/bibleOptimizeGuard.test.ts): `reattachVideoIndexSection` でも古い章番号を除去。検証アサーション追加。
  3. [`scripts/reanalyze_article.py`](file:///d:/my_work/scripts/reanalyze_article.py) & [`scripts/test_video_article_quality.py`](file:///d:/my_work/scripts/test_video_article_quality.py): `_handle_non_instructional()` を切り出し、`except ValueError` 内映像フォールバックで `except yw.NonInstructionalVideo: raise` になっていた未捕捉クラッシュを修正。テスト追加。
  4. [`05_PILOT/scripts/compile_champions.mjs`](file:///d:/my_work/05_PILOT/scripts/compile_champions.mjs): `Promise.all` 一斉発射を逐次 `await`＋25件分割＋`queryWithRetry`＋失敗時キャッシュ温存へ改修。さらに `matchup_sentinel(GLOBAL)` の `select` から完全未使用かつ27.4M文字超の `raw_data`（`globalGuide.sections`）を除外。
  5. [`05_PILOT/src/data/champions_detail_map.json`](file:///d:/my_work/05_PILOT/src/data/champions_detail_map.json) & [`05_PILOT/src/data/champions_summary.json`](file:///d:/my_work/05_PILOT/src/data/champions_summary.json): 本番同期完了（**178.07 MB → 50.08 MB（-128 MB）**・`globalGuide` 176件・実測ビルド300件反映）。
  6. [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md): 本記録を追記。
- **本番DB更新**: `Belveth, Lillia, JarvanIV, Shyvana, MonkeyKing, Vi` の6体すべてで `## 7. 実戦動画...` → `## 実戦動画...` へ正規化（全件 `knowledge_revisions` 退避済み）。
- **検証結果（全件通過）**:
  - `compile_champions.mjs --force-sync --force-supabase`: **14秒・エラー0**（全176件 `globalGuide`・300件実測ビルド同期、`champions_detail_map.json` **50.08 MB**）。
  - 6体実値確認: `Belveth`(12,565字) / `Lillia`(11,939字) / `JarvanIV`(11,547字) / `Shyvana`(10,312字) / `MonkeyKing`(8,939字) / `Vi`(5,651字) — 全件 `hasDup7: false` / `coreCombos: true` / `behindPlaybook: true`。
  - `05_PILOT`: `npx tsc --noEmit` **0エラー** / `npm test` **448 / 448 パス（fail 0・OOM ゼロ）** / `npm run build` **30 / 30 ページ成功（Zero Egress 0MB）**。
  - Python: `py_compile` EXIT 0 / `unittest`（3ファイル）**44 / 44 パス（0.286s）**。
- **再利用可能な3行ナレッジ**:
  1. `matchup_sentinel(GLOBAL)` の `raw_data.customFields`（27.4M文字）はUI完全未使用で、静的JSONに入れると178MBへ膨張し V8 `Zone Allocation OOM` と GitHub 100MB制限の両方に直撃する。必要列だけ `select` するだけで14秒同期＆50MBへ収まる。
  2. Supabase Micro枠では `Promise.all` での大テーブル一斉読み＋RPC連打が `statement timeout` / 一時 `521` を引き起こす。逐次取得＋25件分割＋リトライ＋失敗時キャッシュ温存が鉄則。
  3. Pythonの同一 `try` 内にある別 `except` ブロックから `raise` しても同じレベルの `except` には入らない。フォールバック内の共通例外は必ずヘルパー関数へ切り出して呼ぶ。
- `[要検証]`: 17:00 JST 以降のクォータ回復後、`Zyra`（再構築）および全6レーン攻略（`JG,TOP,ADC,COMMON,MID,SUP`）を実行し、`compile_champions.mjs --force-sync --force-supabase` で再度画面へ反映する。

### 🧱 【第2フェーズ実行（順番: 2 → 3 → 1）】チャンピオン辞典6/7体再構築・未承認旧記事4/5件再生成・全6レーンはクォータ安全中断

- **背景**: 第1フェーズ（`77c52fab`）に続き、ユーザー指示「`2,3,1の順で`」に沿って本番データ再構築を実行した。途中で無料枠日次上限（`limit: 20`、`gemini-3.8-flash`/`3.7-flash`/`3.5-flash` 枯渇・回復目安 17:00 JST）が判明したため、①`gemini-3-flash-preview` の多段フォールバック追加、②ローカル1発統合化（2段圧縮の閾値を120,000字へ引き上げ・`BIBLE_MODELS`/`FACTS_MODELS` 分離）、③`validate_optimization` のノイズ除去後正味文字数基準化＆大規模重複整理のユニーク時刻判定を実装し、`knowledge_revisions` 退避＋品質ガード厳守のもと実行した。
- **変更・作成ファイル一覧（明示7ファイル）**:
  1. [`05_PILOT/src/lib/geminiClient.ts`](file:///d:/my_work/05_PILOT/src/lib/geminiClient.ts): `FALLBACK_MODELS` を `3.8-flash → 3.7-flash → 3-flash-preview → 3.5-flash-lite` 優先へ更新。
  2. [`scripts/youtube_worker.py`](file:///d:/my_work/scripts/youtube_worker.py): `GEMINI_FALLBACK_MODELS` に `gemini-3-flash-preview` を追加。
  3. [`scripts/test_video_article_quality.py`](file:///d:/my_work/scripts/test_video_article_quality.py): フォールバック順期待配列を同期。
  4. [`scripts/batch_reanalyze_old_articles.py`](file:///d:/my_work/scripts/batch_reanalyze_old_articles.py): `NEW_MODELS` に `gemini-3-flash-preview` を追加。
  5. [`scripts/rebuild_guides_2027.py`](file:///d:/my_work/scripts/rebuild_guides_2027.py)（新設）: 2027年7章再構築・レーン攻略再構築スクリプト（`knowledge_revisions` 必須退避・品質ガード・`## 🌾 拾い上げ` 表記揺れ除去・脱落URL機械補完・`note_draft` AIお断り文自動掃除・`_DAILY_EXHAUSTED_MODELS` スキップ）。
  6. [`scripts/test_rebuild_guides_2027.py`](file:///d:/my_work/scripts/test_rebuild_guides_2027.py)（新設）: 単体テスト11件。
  7. [`02_FACTORY/DAILY_LOG.md`](file:///d:/my_work/02_FACTORY/DAILY_LOG.md): 本記録を追記。
- **実測結果（① チャンピオン辞典7体 → ② 未承認旧記事5件 → ③ 全6レーン攻略）**:
  - **① チャンピオン辞典（6/7体 更新成功・DB破損ゼロ）** ※使用モデル: 本文 `gemini-3-flash-preview` / 要点7項目 `gemini-3.5-flash-lite`:
    | チャンピオン | 文字数 (Before→After) | URL温存 | Harvest | アタカン | 2026 | 未統合記事 | facts / 備考 |
    | --- | --- | --- | --- | --- | --- | --- | --- |
    | `Belveth` | `102,429 → 12,565` | `148→148` | `60→0` | `3→0` | `27→9` | `58→0` | `7項目` + `note_draft`お断り文掃除 |
    | `Lillia` | `95,926 → 11,939` | `127→127` | `44→0` | `1→0` | `10→3` | `58→0` | `7項目` |
    | `JarvanIV` | `89,641 → 11,546` | `110→110` | `43→0` | `1→0` | `17→5` | `56→0` | `7項目` |
    | `Shyvana` | `87,396 → 10,312` | `99→99` | `51→0` | `0→0` | `11→3` | `53→0` | `7項目` |
    | `MonkeyKing` | `64,798 → 8,939` | `74→74` | `34→0` | `0→0` | `13→3` | `30→0` | `7項目` |
    | `Vi` | `28,805 → 5,651` | `22→22` | `10→0` | `1→0` | `4→2` | `20→0` | `7項目` |
    | `Zyra` | 未更新（安全停止） | `79`保持 | 元のまま | 元のまま | 元のまま | 元のまま | `時刻リンク大幅減少 (105→19)` で中止 |
  - **② 未承認旧記事5件小ロット再生成（4/5件 成功・失敗1件）**:
    - `#44858 → #45012`: `1,223→1,944字` / `3.1-flash-lite → gemini-3-flash-preview` / `facts 4→6`
    - `#44053 → #45013`: `1,499→3,146字` / `3.1-flash-lite → gemini-3-flash-preview` / `facts 5→18`
    - `#44023 → #45020`: `604→556字` / `3.1-flash-lite → gemini-3.5-flash-lite` / `facts 1→1`
    - `#44019 → #45021`: `1,448→2,329字` / `3.1-flash-lite → gemini-3.5-flash-lite` / `facts 4→5`
    - `#44025`: 失敗（`reanalyze_article.py:234`）
  - **③ 全6レーン攻略（`JG,TOP,ADC,COMMON,MID,SUP`）**: `JG` 開始時点で全上位モデル（`3.8-flash`/`3-flash-preview`/`3.7-flash`/`3.5-flash`）が日次20回上限(429)到達のため、品質保護で**安全中断（DB未変更・回復目安 17:00 JST 頃）**。
- **検証結果**:
  - `05_PILOT`: `npx tsc --noEmit` **0エラー** / `npm test` **448 / 448 パス（fail 0）**
  - Python: `py_compile`（5ファイル）EXIT 0 / `unittest`（3ファイル）**41 / 41 パス（0.298s）**
- **再利用可能な3行ナレッジ**:
  1. 無料枠の `gemini-3.8-flash` と `3.7-flash` は同一の日次20回枠を共有しているが、`gemini-3-flash-preview` は別枠で生きており 1M入力/長文1発統合に使える。
  2. 2段分割圧縮を `3.5-flash-lite` で回すと動画実演時刻（`[実演 59:51]` 等）が99%近く消滅するが、上位モデル1発統合＋`BIBLE_MODELS`/`FACTS_MODELS` 分離にすると品質維持と枠節約を両立できる。
  3. 品質検証の文字数比を「生テキスト（`元動画情報` ヘッダー重複や `Harvest` 込み）」で測ると正当な整理が誤拒否されるため、ノイズ除去後の正味文字数基準＋URL/実演時刻の厳格チェックが有効。
- `[要検証]`: 17:00 JST のクォータ回復後に①残り `Zyra`（再構築）と③全6レーン攻略（`JG,TOP,ADC,COMMON,MID,SUP`）を実行し、必要に応じて `05_PILOT` の静的キャッシュ（`compile_champions.mjs --force-sync`）を同期する。また `#44023`/`#44019` の `3.5-flash-lite` 版と `#44025` の失敗原因を確認する。
- `[継続ウォッチ]`: 1チャンプあたり上位モデル1コールに抑えても無料枠は日次20回×2枠のため、176体の段階再構築は優先度順バッチで日次配分する。

### 🏗️ 【第1フェーズ完了】チャンピオン辞典刷新・レーン別攻略2027年化＆超肥大分割対応・既存記事優先再生成バッチ新設

- **背景**: 本番DB監査で①チャンピオン辞典の統合バイブル肥大化（Belveth 96,873字・30,000字超27体）・重複追記・`BibleTab` 内の他タブ再掲、②レーン別攻略（特に JG 99,576字・アーカイブ章3重重複・`Harvest` 混入・暗色ハードコード・二重章番号）、③現役YouTube旧品質記事1,499件の存在が判明。ユーザー承認（文字数固定なし・重複とノイズのみ除去・要点とバイブルの2層分離）のもと、仕組み・UI・バッチを一式刷新した。
- **変更・作成ファイル一覧**:
  1. [`05_PILOT/docs/PILOT_DESIGN.md`](file:///d:/my_work/05_PILOT/docs/PILOT_DESIGN.md): 新4タブ構成・要点5枠＋7章バイブル・レーン別攻略仕様を先行更新。
  2. [`05_PILOT/src/lib/bibleOptimizeGuard.ts`](file:///d:/my_work/05_PILOT/src/lib/bibleOptimizeGuard.ts): `dedupeArchiveHeadings()`（重複アーカイブ見出し1本化＆`Harvest` 除去）、`splitOversizedBodyForOptimize()`（9万字超の分割）、40,000字超の重複整理を許可する `validateOptimizationQuality()` を実装。
  3. [`05_PILOT/src/lib/championFactsMerge.ts`](file:///d:/my_work/05_PILOT/src/lib/championFactsMerge.ts): 「一文字も消さない追記」を改め、重複統合＆最大3〜5箇条書きマージへ刷新。`custom_fields` に新設2項目（`core_combos` / `behind_playbook`）を追加保存。
  4. [`05_PILOT/src/lib/knowledgeIntegrate.ts`](file:///d:/my_work/05_PILOT/src/lib/knowledgeIntegrate.ts) & [`05_PILOT/src/app/api/knowledge/integrate/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/knowledge/integrate/route.ts): `formatCompactArticleSection()` 新設。`facts` がある記事は全文コピペせず「出典＋1行判断ルール」のみ追記し、無い記事もヘッダー・`Harvest` を機械除去。
  5. [`05_PILOT/src/lib/laneGuideIntegrate.ts`](file:///d:/my_work/05_PILOT/src/lib/laneGuideIntegrate.ts): レーンガイド追記を2027年基準・5〜10行凝縮（`maxOutputTokens: 1200`）へスリム化し、`解説`/`解析` 表記揺れの重複見出し新設を防止。
  6. [`05_PILOT/src/app/api/champions/optimize/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/champions/optimize/route.ts) & [`05_PILOT/src/app/api/lane-guides/optimize/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/lane-guides/optimize/route.ts): **文字数固定を撤廃**、2027年シーズン（Season 17 / Patch 27.x）基準へ更新、35,000字超（JG 10万字 / Belveth 9.6万字等）の2段分割最適化を実装。
  7. チャンピオン辞典UI（[`types.ts`](file:///d:/my_work/05_PILOT/src/app/_champions/types.ts), [`compile_champions.mjs`](file:///d:/my_work/05_PILOT/scripts/compile_champions.mjs), [`DetailTabsNav.tsx`](file:///d:/my_work/05_PILOT/src/app/_champions/DetailTabsNav.tsx), [`PickGuideCard.tsx`](file:///d:/my_work/05_PILOT/src/app/_champions/PickGuideCard.tsx), [`page.tsx`](file:///d:/my_work/05_PILOT/src/app/page.tsx), [`BuildTab.tsx`](file:///d:/my_work/05_PILOT/src/app/_champions/BuildTab.tsx), [`BibleTab.tsx`](file:///d:/my_work/05_PILOT/src/app/_champions/BibleTab.tsx), [`LibraryTab.tsx`](file:///d:/my_work/05_PILOT/src/app/_champions/LibraryTab.tsx)）:
     - タブ名称刷新（`ビルド・ルーン` / `対面・ピック` / `戦術バイブル` / `元記事・動画`、`?t=` 後方互換）。
     - ヒーロー直下を極薄 `⚡ 0秒チートシート` 化、ビルドタブに「ビルド分岐の判断軸」追加。
     - `BibleTab` の重複再掲2枠・生原文ダンプ・JG決め打ち7項目枠を撤去し、最上部に「要点5枠カード（勝ち筋・弱み/NG・スパイク/初動・コアコンボ・劣勢立て直し）」＋Knowledge Card＋7章バイブルへ整理。
  8. レーン別攻略UI（[`lane-guides/page.tsx`](file:///d:/my_work/05_PILOT/src/app/lane-guides/page.tsx), [`LaneGuideOptimizeModal.tsx`](file:///d:/my_work/05_PILOT/src/app/lane-guides/_parts/LaneGuideOptimizeModal.tsx)）: 暗色ハードコード解消（ライトモード対応）、二重章番号（`第1章：1. 〜`）除去、冗長 `PageGuide`・重複注記の引き算。
  9. [`scripts/batch_reanalyze_old_articles.py`](file:///d:/my_work/scripts/batch_reanalyze_old_articles.py) & [`scripts/test_batch_reanalyze.py`](file:///d:/my_work/scripts/test_batch_reanalyze.py)（新設）: `3.1-flash-lite` → `video-v1` → その他旧世代の優先順・上限付き・429安全中断対応バッチと単体テスト。
  10. [`05_PILOT/src/lib/__tests__/bibleOptimizeGuard.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/bibleOptimizeGuard.test.ts): 重複見出し整理・超肥大分割・`formatCompactArticleSection` テスト3件を追加。
- **検証結果（全件通過）**:
  - `05_PILOT`: `npx tsc --noEmit` **0エラー** / `npm test` **448 / 448 パス（fail 0）** / `npm run build` **30 / 30 ページ成功（Zero Egress 0MB）**
  - Python: `py_compile` EXIT 0 / `unittest` **36 / 36 パス（0.333s）** / `batch_reanalyze_old_articles.py --dry-run --limit 10` 本番候補10件正常抽出。
- **再利用可能な3行ナレッジ**:
  1. バイブルやレーン攻略の最適化は「文字数の下限/一律上限」を設けず、「重複統合・ノイズ（`Harvest`/旧仕様）除去・固有ルール全温存」を目的にする方が水増しも欠損も防げる。
  2. 試合前30秒の視認性と深掘り情報の厚みを両立するには、「要点5枠カード（短く速く）」と「章別バイブル（濃く深く）」を明確に2層分離し、他タブの再掲を削る。
  3. 9万字超の超肥大テキストをAI最適化に通す時は、本体と未統合記事チャンクを先に分割圧縮してから最終統合する2段パスにすると出力上限パンクを避けられる。
- `[要検証]`: 第2フェーズとして①全6レーン攻略（JG 10万字含む）の2027年再構築、②肥大化上位チャンプ辞典の再構築、③直近60日未承認旧記事の小ロット再生成（`--limit 5` 等）を順次実行する。

### ✅ 【自動承認フック有効化 ＆ 再解析ヘッダータイトル同期】＋ 既存記事・レーン別攻略の実態監査

- **背景**: 改善後の実データ比較（`#44969` シンジド / `#44968` Ekko / `#44922` 雑談自動除外）の品質確認を受け、ユーザー承認により①解析完了直後の自動承認フック（`dryRun: False`）を有効化、②再解析時に旧記事ヘッダーの誤訳タイトルが残る問題を修正した。あわせて「既存記事の再生成」「レーン別攻略の見直し」に向けた本番DB監査を実施した。
- **変更ファイル一覧**:
  1. [`scripts/youtube_worker.py`](file:///d:/my_work/scripts/youtube_worker.py): `_trigger_pilot_auto_approve()` の `auto_pass` ペイロードへ `"dryRun": False` を明示追加（プレビュー止まりを解消し良質記事を即時承認・統合）。
  2. [`scripts/reanalyze_article.py`](file:///d:/my_work/scripts/reanalyze_article.py): `sync_meta_header_title()` を新設し、再解析版の作成時に `元動画情報` ヘッダー内の `動画タイトル` 行も新版タイトル（先頭 `[旧] ` 除去）へ同期。
  3. [`scripts/test_video_article_quality.py`](file:///d:/my_work/scripts/test_video_article_quality.py): `sync_meta_header_title` と `"dryRun": False` の確認テスト2件を追加。
- **検証結果**:
  - `py -m py_compile`（3ファイル）: **EXIT 0**
  - `py -m unittest`（新設＋`test_resource_guard`＋`test_hybrid_extract`＋`test_ingest_knowledge_cards`）: **46 / 46 パス（0.378s）**
- **本番実態監査（次フェーズ計画用）**:
  - 現役YouTube親記事（削除・旧保管除く）に旧品質記事が計 **1,499件**（未承認 438件: `3.1-flash-lite` 233 / `video-v1` 152 / その他旧 53、承認済み 1,061件: `3.1-flash-lite` 495 / `video-v1` 218 / その他旧 348）。
  - `lane_guides` 全6件: JG **99,576字**（未統合動画37本・アーカイブ章3重重複・`Harvest` 2箇所・`2026` 表記15箇所）、TOP 31,596字（10本）、ADC 28,472字（8本）、COMMON 27,152字（8本）、MID 21,552字（4本）、SUP 10,157字（0本）。
- `[要検証]`: 次回 `youtube_worker.py` 実稼働時の `[即時連鎖] 自動承認・教本統合` ログで、`dryRun: False` による実承認・統合動作を確認する。
- `[発信候補]`: ユーザー承認後に①優先順位付き既存記事再生成バッチ（`batch_reanalyze_old_articles.py`）、②レーン別攻略（`laneGuideIntegrate.ts` / `optimize/route.ts` / `lane-guides` UI・JG 10万字の圧縮再構築）に着手する。

### 🔁 【多段Geminiモデルフォールバック ＆ 429/503/タイムアウト即時切替 ＆ 実データ3本再解析テスト全完走】

- **障害原因**:
  1. `gemini-3.5-flash` が内部マップ先（`gemini-3.6-flash`）の **無料枠日次20回上限（429、`retryDelay: 32195s`）** に到達し、他の空きモデル（`gemini-3.8-flash`・`gemini-3.7-flash`・`gemini-3.5-flash-lite`・`gemini-3-flash-preview`）が `200 OK` で生きていたのに停止していた。
  2. `youtube_worker.py` の `gemini_analyze_video()` が `model` 引数を受け取らず常に `VIDEO_MODEL` 固定で、`reanalyze_article.py` からのモデル切替が効いていなかった。
  3. `article_pipeline.py` の `_is_quota_error()` に `503` / `UNAVAILABLE` が無く、また `call_gemini_json()` が単一モデル429時にグローバルポーズを書いてしまい、さらに `timeout=240` で応答待ちハングしていた。
- **変更ファイル一覧**:
  1. [`scripts/article_pipeline.py`](file:///d:/my_work/scripts/article_pipeline.py): `is_daily_quota_error()` 新設、`_is_quota_error()` に `503`/`UNAVAILABLE`/`high demand`/`overloaded` 追加、`GEMINI_HTTP_TIMEOUT_SEC`（既定90秒）導入、日次429・503連続・タイムアウト連続時はグローバルポーズを書かず `GeminiQuotaError` で即上位の多段フォールバックへ渡すよう修正、`ignore_quota_pause` 引数伝播と抽出完了ログ追加。
  2. [`scripts/llm_fallback_adapter.py`](file:///d:/my_work/scripts/llm_fallback_adapter.py): `call_extract_facts_hybrid()` に `ignore_quota_pause` を追加伝播。
  3. [`scripts/youtube_worker.py`](file:///d:/my_work/scripts/youtube_worker.py): `DEFAULT_GEMINI_MODEL = "gemini-3.8-flash"` ＆ `GEMINI_FALLBACK_MODELS = ("gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite")`、`build_model_fallback_chain()` 新設。`gemini_analyze_video()` の `model` 引数対応と字幕・映像双方の多段切替、日次429時の即時切替を実装。
  4. [`scripts/reanalyze_article.py`](file:///d:/my_work/scripts/reanalyze_article.py): `fallback_pool` を `yw.build_model_fallback_chain(yw.GEMINI_MODEL)` へ統一し、映像解析呼び出し2箇所へ `model=model` を明示渡し、`generate_article()` へ `ignore_quota_pause=True` を伝播。
  5. [`scripts/test_video_article_quality.py`](file:///d:/my_work/scripts/test_video_article_quality.py): `build_model_fallback_chain`・`is_daily_quota_error`・`_is_quota_error("503 UNAVAILABLE")`・`model=model` 確認テストを追加。
- **検証結果（全件通過）**:
  - `py -m py_compile`（5ファイル）: **EXIT 0**
  - `py -m unittest`（新設＋`test_resource_guard`＋`test_hybrid_extract`＋`test_ingest_knowledge_cards`）: **44 / 44 パス（0.362s）**
  - **実データ3本の再解析 Before / After（全3本完走）**:
    1. **`#44922`（容姿雑談・`video-v1`）**: `NonInstructionalVideo` で検知し、`__DELETED__` / `非攻略自動除外` へ自動退避完了（入力2,862 / 出力198トークン）。
    2. **`#44921` → `#44968`（Ekko ダークシール8スタック）**: `gemini-3.8-flash`（1分8秒）。`video-v1` → **`video-v2-facts-2027`**、`Harvest` 節消滅、`facts` `0→1`（`numbers=1`）、`role=UNKNOWN`（汎用ビルド知識のため無理な推定をしない正常挙動）。
    3. **`#44918` → `#44969`（英語解説「旧：ミッドシングド」）**: `gemini-3.8-flash`（1分9秒）。**`yt_gV02JLT2aaM.en-orig.vtt` 採用**、タイトル **`ミッドシングド` → `ミッドシンジド`**、文字数 **`1,326→2,933字（2.21倍）`**、`facts` **`4→5`（`convert_fact` 5/5=100%）**。
- **再利用可能な3行ナレッジ**:
  1. 無料枠の単一モデル依存（日次20回上限）は、下位モデルが枯渇しても別世代 Flash モデルが生きていることが多いため、多段フォールバックチェーンと「日次429の即時切替」をセットで組むと稼働率が劇的に上がる。
  2. REST 呼び出しの `urlopen(timeout=240)` はハング時に丸ごと処理時間を食い潰すため、既定90秒＋503/タイムアウト2回目で即次モデルへ渡す構成が安定する。
  3. 多段フォールバックを使う時は、低層の共通関数でグローバルポーズファイル（`gemini_quota_pause.json`）を書かず、全モデルが枯渇した最上位だけ書き込むことで「1モデルの429で全モデル巻き添え停止」を防げる。
- `[要検証]`: ユーザー判断後、良質記事の即時自動承認フック（`_trigger_pilot_auto_approve` への `dryRun: false` 付与）を有効化する。
- `[継続ウォッチ]`: 現行 `gemini-3.8-flash` を最優先とした日次429発生頻度と、`reanalyze_article` で元動画タイトルヘッダーに残る旧誤訳表記の扱い。

### 🚀 【動画解析→記事生成 第2弾品質改善】`facts` チャンプ正規化・明示ロール補完・Whisper時刻修正・2027年メタ更新・再解析字幕再取得

- **背景**: 第1弾（`5783d0f8`）に続き、`knowledge_cards` 変換時の27.5%脱落・Whisper時刻欠落バグ＆30,000字頭切り・2026年メタ定数陳腐化・再解析時の旧翻訳字幕再利用を解消した。なお解析完了直後の自動承認フック（`dryRun: false`）は、実データ品質をユーザーが確認してから有効化する方針のため今回は未変更。
- **変更ファイル一覧**:
  1. [`scripts/article_pipeline.py`](file:///d:/my_work/scripts/article_pipeline.py):
     - `PROMPT_VERSION` を `2stage-v5-coach-2027` へ、`CURRENT_SEASON_META_NOTE` を Season 17 / Patch 27.x（スカトル02:55・ドラゴン05:00・グラブ08:00〜14:45・ヘラルド15:00〜19:45・バロン20:00・Faelights廃止・ロールクエスト調整）へ更新。
     - `has_timestamps()` / `_TS_LINE_RE` / `_extract_ts_range()` を Whisper の `[MM:SS --> MM:SS]` 形式にも対応。
     - `_normalize_fact_champion()` を追加し、`_clean_facts()` 内で `subject_champion` / `enemy_champion` を公式DDragon IDへ正規化。
     - `infer_explicit_role()` を追加（タイトル・タグに明示ロールが1種類のみ出現した場合だけ補完し、複数混在は `UNKNOWN` のまま誤帰属を回避）。英字境界に `(?<![a-zA-Z0-9])` を使い `TOP/MID対策` 等の日本語隣接表記にも対応。
  2. [`scripts/youtube_worker.py`](file:///d:/my_work/scripts/youtube_worker.py):
     - `check_video_freshness()` の年判定を `dt.year < now.year - 1` へ変更し、年またぎ（2027-01-01 時点の 2026-12-31 動画）での誤 `[旧]` 化を防止。
     - `VIDEO_PROMPT_VERSION` を `video-v2-facts-2027` へ更新し、`build_video_analysis_meta()` へ `infer_explicit_role()` を統合。
     - Whisper 取得後の `transcript = text[:30000]` 頭切りを撤去し、長尺チャンク分割へ全文を渡すよう変更。
  3. [`scripts/reanalyze_article.py`](file:///d:/my_work/scripts/reanalyze_article.py):
     - `should_refetch_transcript()` を新設（`refetch_transcript` 明示指定、保存字幕なし、旧モデル `gemini-3.1-flash-lite` 生成、英語タイトル×日本語仮名字幕の自動翻訳疑いを検知して字幕を再取得）。
     - `clean_reanalyze`（旧記述引きずり防止）および `force_video`（`video-v1` 記事の `video-v2` 再解析）オプションを追加。
  4. [`scripts/test_video_article_quality.py`](file:///d:/my_work/scripts/test_video_article_quality.py): 第2弾6テストを追加。
- **検証結果**:
  - `py -m py_compile`（4ファイル）: **EXIT 0**
  - `py -m unittest`（新設＋`test_resource_guard`＋`test_hybrid_extract`＋`test_ingest_knowledge_cards`）: **42 / 42 パス（0.256s）**
  - **本番新規記事2本の実測確認**（第1弾 `5783d0f8` 反映直後に常駐 `youtube_worker.py` が自動生成）:
    - `#44960`（Belveth）: `gemini-3.5-flash`、**2,823字**、`facts=7`、`numbers=3`、`convert_fact` **7 / 7 成功（100%）**
    - `#44961`（Shaco）: **英語原文字幕取得**、`gemini-3.5-flash`、**2,895字**、`facts=6`、`numbers=2`、`convert_fact` **6 / 6 成功（100%）**
    - （旧 `3.1-flash-lite` 平均1,418字から **約2倍の密度**・カード変換 **13 / 13 = 100%** へ向上）
  - 手動再解析3本（`#44918`, `#44921`, `#44922`）は現在 Gemini API 側が一時的な `503 UNAVAILABLE (high demand)` 過負荷＆応答待ちとなったため、無理打ちを避けて見送り。
- **再利用可能な3行ナレッジ**:
  1. Python正規表現の `\b` は日本語文字と英字の境目（例: `MID対策`）で単語境界にならないため、英字ロール・キーワード照合は `(?<![a-zA-Z0-9])...(?![a-zA-Z0-9])` を使うと誤爆・取りこぼしを防げる。
  2. 年またぎ鮮度判定を `dt.year < 2026` のような固定値にすると、翌年1月に前年末の動画まで一斉に `[旧]` 化するため `dt.year < now.year - 1` と日数基準で判定する。
  3. 既存記事の再解析テストがAPIの503過負荷で詰まった際は連打せず、直近の本番自動生成記事の実測値で品質効果を確認したうえで時間を置いて再実行する方が枠と時間を守れる。
- `[要検証]`: Gemini API の503混雑が落ち着いたタイミングで、手動再解析3本（`#44918` 英語解説、`#44921` Ekko `video-v1`→`video-v2`、`#44922` 容姿雑談の自動除外）を実行して Before / After を確認する。
- `[継続ウォッチ]`: ユーザー確認後に `_trigger_pilot_auto_approve` への `dryRun: false` 付与（良質記事の即時自動承認・統合有効化）を判断する。

### 🎯 【動画解析→記事生成 第1弾品質改善】英語原文字幕優先・禁止モデル自動補正・映像解析 `video-v2` 構造化＆雑談除外

- **背景**: 本番DB直近100本のYouTube由来記事を実測したところ、①海外動画で壊れたYouTube自動翻訳 `.ja.vtt` を最優先（91/92本がja）、②環境変数残骸で禁止モデル `gemini-3.1-flash-lite` が58本を処理、③映像解析（`video-v1`・41本）で `facts` 0件＆容姿雑談等の空記事素通り＆`Harvest` ノイズが発生、という3大課題が判明した。
- **変更・作成ファイル一覧**:
  1. [`scripts/youtube_worker.py`](file:///d:/my_work/scripts/youtube_worker.py):
     - `select_best_subtitle_file()` 新設＆ `--sub-langs ja-orig,en-orig,en,ja` 化（`ja-orig` > `en-orig` > `en` > `ja` 優先で海外動画の機械翻訳崩壊を回避）。
     - `resolve_gemini_model()` 新設（環境変数に `gemini-3.1-flash-lite` / `gemini-2.5-flash` が残っていても警告ログ付きで `gemini-3.5-flash` へ自動補正）。
     - `VIDEO_PROMPT` / `SHORTS_PROMPT` を `video-v2-facts-2026` へ刷新：`## 🌾 拾い上げ（Harvest）` を廃止し、`is_lol_instructional`・`non_instructional_reason`・`role`・`facts`（固定10語彙 `situation_tag` / 1行 `action_trigger` 付き）を出力スキーマへ追加。
     - `detect_non_instructional_video()` / `build_video_analysis_meta()` / `_merge_video_facts()` / `NonInstructionalVideo` 例外を新設。雑談・非攻略動画は保存せず `youtube_queue` を `manually_closed`（`[スキップ: 非攻略・雑談動画]`）で安全に閉じ、チャンク解析時も `facts` を重複排除統合する。
  2. [`scripts/article_pipeline.py`](file:///d:/my_work/scripts/article_pipeline.py): `build_extract_prompt` / `build_write_prompt` に英語原文字幕（`en-orig` / `en`）入力時の公式表記統一ルール（`Singed→シンジド` 等）を追記。
  3. [`scripts/reanalyze_article.py`](file:///d:/my_work/scripts/reanalyze_article.py): モデル優先順を `yw.GEMINI_MODEL` 先頭へ統一して `gemini-3.1-flash-lite` を除外。映像解析フォールバック時に `video-v2` の `analysis_meta` を `video-v1` で上書きしないよう修正し、`NonInstructionalVideo` 時は `__DELETED__` / `非攻略自動除外` で退避。
  4. [`scripts/llm_fallback_adapter.py`](file:///d:/my_work/scripts/llm_fallback_adapter.py): Ollama向け出力JSONスキーマ例へ `situation_tag`（固定10語彙）・`action_trigger`・`subject_champion`・`enemy_champion` を同期。
  5. [`scripts/test_video_article_quality.py`](file:///d:/my_work/scripts/test_video_article_quality.py)（新設）: 字幕優先順・禁止モデル自動補正・`video-v2` → `ingest_knowledge_cards.convert_fact` 結合・雑談除外・プロンプト＆アダプタ同期を検証する16テストを追加。
- **検証結果**:
  - `py -m py_compile`（5ファイル）: **EXIT 0**
  - `py -m unittest`（新設＋`test_resource_guard`＋`test_hybrid_extract`＋`test_ingest_knowledge_cards`）: **36 / 36 パス（0.004s）**。テスト実行時にも環境変数の `gemini-3.1-flash-lite` が `gemini-3.5-flash` へ自動補正される警告ログを実機確認。
- **再利用可能な3行ナレッジ**:
  1. 海外YouTube動画で `ja` を無条件に優先すると自動翻訳の壊れた日本語字幕だけを読むことになるため、`ja-orig > en-orig > en > ja` の順で原文字幕を優先し、LLM側に公式用語で日本語化させる方が圧倒的に正確。
  2. 環境変数の旧モデル残骸（`.env` 等）はコード変更だけでは気づきにくいため、ワーカー入口に `resolve_gemini_model()` のような禁止モデル自動補正ガードを置くと再発を構造的に防げる。
  3. 映像解析経路にも字幕ルートと同一の `analysis_meta`（`facts`・`role`・固定10語彙 `situation_tag`）を持たせることで、承認画面の要点表示・`knowledge_cards` 変換・雑談ゴミ動画スキップを一括で有効化できる。
- `[要検証]`: 次回 `youtube_worker.py` 実稼働時の新規記事で、①英語動画の `📝 字幕採用: ...en-orig.vtt` ログと固有名詞精度、②`video-v2-facts-2026` 記事の `facts` 件数とカード変換通過率、③雑談動画の `manually_closed` 自動スキップ動作を確認する。
- `[継続ウォッチ]`: 環境変数側の `GEMINI_MODEL` 自体は未編集のため、次回の環境点検時に `gemini-3.5-flash` へ直接揃えるか判断する。
- `[発信候補]`: 第2弾（`facts` 内チャンピオンID自動正規化・Whisper時刻認識バグ修正・2027年メタ定数更新＆即時自動承認 `dryRun: false` 見直し）の着手可否。

### 📝 【`/admin/review` 本文切り捨て解消】見出しだけで切れていた「本文の冒頭抜粋」を整形付き全文表示へ改善

- **背景**: 記事承認画面の「本文の冒頭抜粋」が `line-clamp-6`（一覧は `line-clamp-5`）で切れており、`## 🎬 この動画の種類`・`### ルール1` 等の見出ししか見えず判断できなかった。
- **変更ファイル**:
  1. [`05_PILOT/src/app/admin/review/_review/ReviewFocusCard.tsx`](file:///d:/my_work/05_PILOT/src/app/admin/review/_review/ReviewFocusCard.tsx): 簡易Markdown整形表示（見出し・箇条書き・太字）を導入し、字幕事実0件時は `line-clamp-6` を撤去して最初から全文スクロール表示（「枠を広げて全文表示」切替付き・重複`<details>`撤去）へ改善。字幕事実あり時も折りたたみ本文を整形表示化。
  2. [`05_PILOT/src/app/admin/review/_review/ReviewItemCard.tsx`](file:///d:/my_work/05_PILOT/src/app/admin/review/_review/ReviewItemCard.tsx): 一覧カードの `line-clamp-5` を `max-h-72 overflow-y-auto` に変更し、最初から中身をスクロール読了可能にした。
- **検証結果**: `npx tsc --noEmit` 0エラー / `npm test` **445 / 445 パス（fail 0）** / `npm run build` **30 / 30 成功**（Zero Egress 0MB）。

### 🛠️ 【PCデーモン・統合ランチャー `[2]` 起動不全修復 ＆ スタートアップ統合 ＆ GitHub Issue 6件クローズ】

- **障害原因**:
  1. [`scripts/run_supervisor_silent.vbs`](file:///d:/my_work/scripts/run_supervisor_silent.vbs) が UTF-8（LF）の日本語コメントを含んでいたため、Windows Script Host（cp932解釈）で改行が文字化けに飲み込まれ、`WshShell.Run` 行がコメントアウトされてサイレント終了していた。
  2. スタートアップに `Sovereign_Edge_Worker.lnk`・`Sovereign_HUD_Overlay.lnk`・`Sovereign_Supervisor.lnk` が重複登録されており、`edge_worker.log` が `[Errno 13] Permission denied` で競合して Edge Worker の起動が失敗していた（Issue #81: 2.3日停止・キュー39本滞留）。
  3. 過去の定期ジョブ失敗 Issue（#80, #79, #78, #77, #62）はすでに直近2回実行がすべて `success` 復旧済みで未クローズのまま残っていた。
- **変更・対処一覧**:
  1. [`scripts/run_supervisor_silent.vbs`](file:///d:/my_work/scripts/run_supervisor_silent.vbs): 日本語コメント・絵文字を廃止し純粋 ASCII＋CRLF へ修正。
  2. [`scripts/sovereign_launcher.ps1`](file:///d:/my_work/scripts/sovereign_launcher.ps1): `[2] フル稼働モード` で既存残骸を掃除後、VBS を経由せず CIM（`Win32_Process Create`）で `sovereign_supervisor.py` を直接起動し、2秒後に実稼働状態を確認して成功／失敗を表示するよう改善（BOM付きUTF-8維持）。
  3. [`scripts/sovereign_supervisor.py`](file:///d:/my_work/scripts/sovereign_supervisor.py): `log_file` の `PermissionError` 時に `_fallback.log`（不可なら `DEVNULL`）へ退避して必ず子プロセスを起動するロック耐性を追加。
  4. [`scripts/check_daemons.py`](file:///d:/my_work/scripts/check_daemons.py): `sovereign_supervisor.py` / `ktm_match_watcher.mjs` / `run_webview_hud.py` および `logs/supervisor.log`・`00_LOGS/webview_hud.log` の現行構成へ同期。
  5. スタートアップ整理（個別承認済み）: 重複していた `Sovereign_Edge_Worker.lnk`・`Sovereign_HUD_Overlay.lnk` を削除し、`Sovereign_Supervisor.lnk` 1本へ統合。
  6. GitHub Issue 整理: 実稼働復旧を確認して #81、直近連続成功確認済みの #80・#79・#78・#77・#62 をすべてコメント付きでクローズ（open Issue 0件化）。
- **検証結果**:
  - `py_compile`（`sovereign_supervisor.py` / `check_daemons.py`）: EXIT 0
  - PowerShell 構文チェック（`sovereign_launcher.ps1`）: エラー 0件、BOM `239,187,191` 維持
  - 実起動確認（`check_daemons.py` / 2027-01-01 06:38 JST）: Supervisor・Edge Worker・Match Watcher・HUD Overlay v3.0 がすべて `[OK] 稼働中`、ハートビート監視スレッド開始および `edge_tasks` 実行開始を確認。
- **再利用可能な3行ナレッジ**:
  1. Windows の `.vbs` ファイルに UTF-8（LF）の日本語コメントや絵文字を書くと、cp932解釈で改行が消えて後続コードが丸ごとコメントアウトされる（エラー0でサイレント失敗する）。VBScript は必ず ASCII＋CRLF のみで書く。
  2. 統合ランチャーや管理スクリプトは「起動コマンドを投げた＝成功」とせず、数秒後の実プロセス確認結果をそのまま表示すると無言停止の事故を防げる。
  3. 常駐監視を Supervisor に一本化したら、スタートアップの個別 `.lnk` も同時整理し、さらにログファイル競合時は `_fallback.log` へ退避する防御を入れておくと二重起動・権限ロックで動画解析が止まらない。

### ⚡ 【05_PILOT 記事の承認（`/admin/review`）高速化】1枚ずつ回すモード・チャンプ適用即承認・自動補充・上部2段整理

- **背景**: 記事の承認をさらに手軽に回したいという要望を受け、ボトルネック（縦長一覧のスクロール負荷、チャンプ適用後の即時承認ロック不具合、10件消化後の手動更新、上部ボタン9個混在）を解消した。
- **変更・作成ファイル一覧**:
  1. [`05_PILOT/docs/PILOT_DESIGN.md`](file:///d:/my_work/05_PILOT/docs/PILOT_DESIGN.md): 1枚モード・見送り候補一括却下・編集後即承認・自動補充の仕様を先行反映。
  2. [`05_PILOT/src/app/admin/review/_review/reviewQuickHelpers.ts`](file:///d:/my_work/05_PILOT/src/app/admin/review/_review/reviewQuickHelpers.ts)（新設）＆ [`reviewQuickHelpers.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/reviewQuickHelpers.test.ts)（新設）: `resolveEffectiveChampion`・`canQuickApproveItem`・`rotateDeferredItem`・`shouldAutoRefillAfterRemoval` の純粋関数と単体テスト4件を追加。
  3. [`05_PILOT/src/app/admin/review/_review/ReviewFocusCard.tsx`](file:///d:/my_work/05_PILOT/src/app/admin/review/_review/ReviewFocusCard.tsx)（新設）: 1件に集中できる「1枚ずつ回す」カード（進捗・鮮度・AI判定・統合先＆1タップ候補適用・要点最大5件・折りたたみ本文・下部3大ボタン `却下[X]` / `後回し[S]` / `承認[A]`）。
  4. [`05_PILOT/src/app/admin/review/_review/ReviewItemCard.tsx`](file:///d:/my_work/05_PILOT/src/app/admin/review/_review/ReviewItemCard.tsx): 即時承認ボタンの有効判定を `item.champion` 直接参照から編集後を含む `canQuickApproveItem()` へ修正。
  5. [`05_PILOT/src/app/admin/review/_review/ReviewControlBar.tsx`](file:///d:/my_work/05_PILOT/src/app/admin/review/_review/ReviewControlBar.tsx): 1段目に「一覧／1枚ずつ回す」切替＋おまかせ一括処理（自動承認／自動分解／見送り候補一括却下／古い記事保管）、2段目に絞り込みフィルター（見送り候補追加）へ整理。
  6. [`05_PILOT/src/app/admin/review/page.tsx`](file:///d:/my_work/05_PILOT/src/app/admin/review/page.tsx): 既定 `'list'` のまま1枚モード切替、`S`キー後回し（DB非変更で末尾移動）、10件消化かつ残件あり時の1回自動補充（無限ループ防止ガード付き）、見送り候補一括却下（件数・先頭タイトル確認付き）を統合。
- **検証結果**:
  - `npx tsc --noEmit`: **0エラー**
  - `npm test`: **445 / 445 パス（fail 0）**
  - `npm run build`: **30 / 30 ページ成功**（Zero Egress 0MB）
- **再利用可能な3行ナレッジ**:
  1. 審査UIで「一覧モード」を既定に保ちつつ「1枚ずつ回す」モードを切り分けられるようにすると、既存操作感を壊さずに連続審査のテンポだけを上げられる。
  2. 編集フォームの値（`edit.champion`）と元データ（`item.champion`）で承認可否判定がズレていると、「1タップ適用したのにボタンが押せない」死にUIが生まれるため、共通純粋関数で一元判定するのが安全。
  3. 消化完了時の自動補充は `removeFromList` 内でのみペンディングフラグを立て、発火直後に倒す設計にすれば、フィルター結果0件や通信失敗時の無限ループを防げる。
- `[要検証]`: 本番 `/admin/review` で「1枚ずつ回す」モード切替・後回し（`S`）・チャンプ適用直後の即時承認・10件消化後の自動補充・見送り候補一括却下確認ダイアログを実機確認する。

### 🎨 【05_PILOT UI/UX全面刷新】ライトモード基調＋切替スイッチ・文字サイズ底上げ・A/B/Cナビ再編・よく使う4画面の引き算＆移動

- **背景**: オーナーの実利用実態（「暗くて見にくい」「動画解析・記事承認・辞典・コーチを普段一番使う」「不要な説明文や二重ナビで画面上部が潰れている」）に合わせて、デザイン基盤・ナビ構成・主要4画面のレイアウトを抜本的に整理した。
- **変更・作成ファイル一覧**:
  1. [`05_PILOT/docs/PILOT_DESIGN.md`](file:///d:/my_work/05_PILOT/docs/PILOT_DESIGN.md): ライトモード基調＋ソフトダーク切替仕様、文字12px以上底上げ、A/B/Cナビ再編、各画面引き算ルールを先行反映。
  2. [`05_PILOT/src/lib/usePilotTheme.ts`](file:///d:/my_work/05_PILOT/src/lib/usePilotTheme.ts)（新設）＆ [`pilotTheme.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/pilotTheme.test.ts)（新設）: `localStorage['pilot_theme']` 保存・タブ間同期・`/overlay` 分離保護付きテーマフックと単体テスト。
  3. [`05_PILOT/src/app/layout.tsx`](file:///d:/my_work/05_PILOT/src/app/layout.tsx)、[`globals.css`](file:///d:/my_work/05_PILOT/src/app/globals.css)、[`overlay/page.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/page.tsx): 明るいライトモード基調（白カード×`#f4f6f9`背景×濃色文字）とソフトダーク切替（`#111827`）、初回ちらつき防止スクリプト、ソリッドボタン・白背景文字コントラスト保護、文字サイズ底上げ（`9〜10px`→`12px` / `11px`→`13px`）、`/overlay` の透過ダーク固定ガードを実装。
  4. [`05_PILOT/src/components/GlobalNavbar.tsx`](file:///d:/my_work/05_PILOT/src/components/GlobalNavbar.tsx)、[`SiteFooter.tsx`](file:///d:/my_work/05_PILOT/src/components/SiteFooter.tsx)、[`PageGuide.tsx`](file:///d:/my_work/05_PILOT/src/components/PageGuide.tsx)、[`AdminNavHeader.tsx`](file:///d:/my_work/05_PILOT/src/components/AdminNavHeader.tsx):
     - A（上段4つ）: 辞典・YouTube解析・記事の承認・コーチ ／ B（その他＞試合・知識 6画面） ／ C（その他＞メンテナンス 3画面・折りたたみ）。
     - ヘッダーへ ☀️/🌙 テーマ切替を追加し、冗長な「ログイン中」文字・説明ボックスを撤去。
     - フッターを極薄1行化、`PageGuide` を既定折りたたみ化。メイン昇格した `/admin/youtube`・`/admin/review` の二重ナビ・長い説明文・`PageGuide` を撤去してタイトル1行化。
  5. [`05_PILOT/src/app/admin/youtube/page.tsx`](file:///d:/my_work/05_PILOT/src/app/admin/youtube/page.tsx)＆[`QueueTab.tsx`](file:///d:/my_work/05_PILOT/src/app/admin/youtube/QueueTab.tsx): URL追加フォームを一覧底からタブ直下（最上部）へ移動。
  6. [`05_PILOT/src/app/admin/review/page.tsx`](file:///d:/my_work/05_PILOT/src/app/admin/review/page.tsx): 内訳ボード・最近の自動承認履歴を既定1行折りたたみにしてファーストビューに記事カードを表示。
  7. [`05_PILOT/src/app/coach/page.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/page.tsx): 上部の説明文・無料表記・`PageGuide`・重複リンクを引き算し、タイトル＋試合前リンク1つ＋3タブへ整理。
  8. [`05_PILOT/src/app/page.tsx`](file:///d:/my_work/05_PILOT/src/app/page.tsx)＆[`ChampionListView.tsx`](file:///d:/my_work/05_PILOT/src/app/_champions/ChampionListView.tsx): 一覧上部の `PageGuide` 撤去、ハードコード暗色背景統一、カード間隔・余白を拡大。
- **検証結果**:
  - `npx tsc --noEmit`: **0エラー**
  - `npm test`: **441 / 441 パス（fail 0）**
  - `npm run build`: **30 / 30 ページ成功**（Zero Egress 0MB）
  - ブラウザ自動検証は Chrome DevTools リモートデバッグ接続が2回タイムアウトしたため未完了（ユーザー承認により先に本番反映して目視確認する方針）。
- **再利用可能な3行ナレッジ**:
  1. Tailwind v4 の `--color-zinc-*` / `--color-amber-*` 等を `html:not(.dark)` スコープで再定義し、`/overlay` に `data-overlay-page="true"` ガードを敷くことで、数百ファイルの個別クラス書き換えなしに全画面ライト基調化と透過HUD保護を両立できる。
  2. ライトモード化時は「通常面の `.text-white` 濃色化」と「ソリッド濃色ボタン（`.bg-amber-500` 等）配下の `.text-white` / `.text-zinc-950` 純白固定」を対で定義するのが必須。
  3. 毎日開く画面（YouTube解析・記事承認）を上段ナビへ昇格した際は、既存の管理用2段目ナビや長い説明・`PageGuide` を同時に削るとファーストビューの密度と操作速度が劇的に改善する。
- `[要検証]`: Vercel本番反映後、PC・スマホ（390px）の両方でライトモード／ソフトダークモードのコントラスト（白地白文字・バッジ視認性）、ヘッダーの1段収まり、`/overlay` の透過ダーク維持を目視確認し、違和感があれば即調整する。

### 🧹 【05_PILOT 初期サンプル撤去（3画面）＆ `/pregame` Riot ID 複数登録・自動スキャン対応】

- **背景**: `/pregame`（試合前の要点）の初期サンプル（`JarvanIV vs LeeSin`・サンプルレーン顔ぶれ）や他画面の勝手な見本表示を廃止したいという要望、および複数アカウント（メイン＋サブ垢）を登録してライブ試合を自動検出したい要望に対応。
- **変更・作成ファイル一覧**:
  1. [`05_PILOT/docs/PILOT_DESIGN.md`](file:///d:/my_work/05_PILOT/docs/PILOT_DESIGN.md): 初期サンプル撤去（`/` 対面チェッカー・`/pregame`・`/coach`）と `/pregame` の複数 Riot ID 登録・順次自動検出仕様を先行反映。
  2. [`05_PILOT/src/app/pregame/_pregame/pregameHelpers.ts`](file:///d:/my_work/05_PILOT/src/app/pregame/_pregame/pregameHelpers.ts) ＆ [`PregameBriefClient.tsx`](file:///d:/my_work/05_PILOT/src/app/pregame/_pregame/PregameBriefClient.tsx):
     - 初期サンプル対面（`JarvanIV vs LeeSin`）・サンプルレーン顔ぶれを廃止し、未選択時は待機・手動選択案内のみ表示。
     - 既存の `pilotProfile.subRiotIds`（`localStorage` ＋ `/api/pilot/settings` DB同期）を活用したサブアカウント追加・削除・メイン切替UIを実装。
     - `buildScanRiotIds()` と複数ID対応 `shouldRunPregamePolling()` を追加し、手動検出・30秒自動ポーリングで全登録アカウントを順次チェックして試合中のアカウントを自動採用・表示する仕組みを実装。
  3. [`05_PILOT/src/app/coach/page.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/page.tsx) ＆ [`MatchupBlueprintCard.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/MatchupBlueprintCard.tsx): URL指定が無いときの勝手な代表対面（見本表示中）を廃止し、自キャラ・相手を選ぶまで未選択ガイドを表示する形へ変更（「定番対面」ボタンは維持）。
  4. [`05_PILOT/src/app/_champions/MatchupPicker.tsx`](file:///d:/my_work/05_PILOT/src/app/_champions/MatchupPicker.tsx): 初期値 `LeeSin` サンプル表示を廃止し、未選択から相手JGを選ぶ形へ変更。
  5. [`05_PILOT/src/lib/__tests__/pregameHelpers.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/pregameHelpers.test.ts): `buildScanRiotIds` の重複除去・不正形式スキップ・サブID単独ポーリング稼働テストを追加。
- **検証結果**:
  - `npx tsc --noEmit`: **0エラー**
  - `npm test`: **440 / 440 パス（fail 0）**
  - `npm run build`: **30 / 30 ページ成功**（Zero Egress 0MB）
- **再利用可能な3行ナレッジ**:
  1. 個人向けコックピットでは「画面が空にならないための初期サンプル」が逆に実戦データとの誤認・ノイズになりやすいため、未選択ガイド＋任意ショートカット（定番対面ボタン）の方がノイズが少ない。
  2. 複数 Riot ID スキャンは `pilotProfile.subRiotIds` の既存DB同期枠をそのまま流用することで、マイグレーション不要かつ端末間同期ありで最小コスト実装できた。
  3. サブID登録済みならメインID未設定でも自動ポーリングを回せるよう `buildScanRiotIds()` 経由で一括判定するとエッジケースの漏れを防げる。
- `[要検証]`: デプロイ後の `/pregame` でメイン＋サブ垢を登録し、サブ垢で試合を開始した際に自動検出・アカウント名表示・ミッション連携が意図通り動くか実機確認する。

## 📅 2026-12-31（水）

### 🎯 【2027年パイロット再設計 Step 1〜2（Phase A）】設計書先行更新・シーズン定数＆ロール正規化集約・HUDリコール＆ギブ推奨ブレーキ＋通知音実装

- **背景**: 2027年に向けた `05_PILOT` の再設計を「①データ循環のムダ解消」「②勝つ・上手くなるための情報の質」の2視点で総点検。クイズ系（詰将棋・3秒ドリル）は不採用、柱1（インプット基盤）は現状維持と確定し、柱2（HUD行動トリガー＋1秒ログ）と柱3（試合後出口統一＋連戦ブレーキ＋効果測定）および保守性5点へ集中する方針を決定。まずは設計書更新＋Phase A（保守基盤＋HUD行動トリガー＆音声通知）を実装した。
- **変更・作成ファイル一覧**:
  1. [`05_PILOT/docs/PILOT_DESIGN.md`](file:///d:/my_work/05_PILOT/docs/PILOT_DESIGN.md) ＆ [`.agent/DECISIONS_DEFERRED.md`](file:///d:/my_work/.agent/DECISIONS_DEFERRED.md): 2027年パイロット再設計（Phase A〜C・保守性5点）および見送り決定（詰将棋・3秒ドリル・柱1現状維持）を先行記録。
  2. [`05_PILOT/src/lib/seasonConstants.ts`](file:///d:/my_work/05_PILOT/src/lib/seasonConstants.ts)（新設）＆ [`05_PILOT/src/lib/roleNormalizer.ts`](file:///d:/my_work/05_PILOT/src/lib/roleNormalizer.ts)（新設）＆ [`05_PILOT/src/lib/hudOverlayMetrics.ts`](file:///d:/my_work/05_PILOT/src/lib/hudOverlayMetrics.ts): 2027年シーズン環境定数・行動トリガー閾値を単一正本化し、全レイヤーのロール表記ゆれ正規化モジュールを新設。
  3. [`05_PILOT/src/lib/hudActionAdvisor.ts`](file:///d:/my_work/05_PILOT/src/lib/hudActionAdvisor.ts)（新設）＆ [`05_PILOT/src/lib/hudSoundNotifier.ts`](file:///d:/my_work/05_PILOT/src/lib/hudSoundNotifier.ts)（新設）: リコールタイミング通知（ドラ/バロン60〜75秒前かつ700G+またはピンク未所持／通常時1,200G+）、オブジェクトギブ推奨ブレーキ（確定4条件＋ソウル/エルダー/バロン警告トーン）、および45秒クールダウン付きSE/短文音声通知を純粋関数＋ブラウザヘルパーで実装。
  4. [`05_PILOT/src/lib/overlayHudPrefs.ts`](file:///d:/my_work/05_PILOT/src/lib/overlayHudPrefs.ts)、[`HudCustomizePanel.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/HudCustomizePanel.tsx)、[`MinimalFocusHud.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/MinimalFocusHud.tsx)、[`RightCompactDockHud.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/RightCompactDockHud.tsx)、[`overlay/page.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/page.tsx): 行動トリガー1行バナー・`OFF / SEのみ / SE＋音声` 切替・テスト再生ボタンをHUDへ統合。
  5. [`05_PILOT/src/lib/__tests__/hudActionAdvisor.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/hudActionAdvisor.test.ts)（新設）: ロール正規化・リコール通知・ギブ推奨4条件・ソウル/バロン警告・ドラゴン集計・クールダウンの単体テスト10件を追加。
- **検証結果**:
  - `npx tsc --noEmit`: **0エラー**
  - `npm test`: **423 / 423 パス（fail 0）**
  - `npm run build`: **30 / 30 ページ成功**（Zero Egress 0MB）
- **再利用可能な3行ナレッジ**:
  1. オブジェクトのギブ判断は「APIで取れない位置・ウェーブ」を推測せず、確定4条件（序盤ドラ×総G差・未消費G・敵JG Lv差・サイド劣勢）＋ソウル/バロン時は警告トーンへ落とす設計にすると誤爆を防げる。
  2. HUDのSE/音声通知はレンダー内直呼びを避け、専用ブリッジコンポーネントの `useEffect`＋45秒クールダウン管理へ分離するとReact 19再レンダリング下でも二重再生しない。
  3. 湧き時間・バフ秒数・行動トリガー閾値を `seasonConstants.ts` へ集約しておくことで、2027年新シーズン改定時の修正漏れとテスト乖離を構造的に防げる。
- `[要検証]`: 実機HUD（`run_webview_hud.bat`）で `OFF / SEのみ / SE＋音声` の音量バランスと、ドラ60〜75秒前リコール通知・ギブ推奨バナーの視認性を確認する。
- `[継続ウォッチ]`: 続けて Phase B（1秒粒度ログ・ロード画面自動ブリーフ・試合後答え合わせ）と Phase C（試合後出口統一・連戦ブレーキ・効果測定・掃除）へ進む。

### 📡 【2027年パイロット再設計 Step 3（Phase B）】HUD 1秒粒度ログ・開幕90秒自動ブリーフ・試合後答え合わせカード実装

- **背景**: Phase A で実装した行動トリガー（リコール通知・ギブ推奨ブレーキ）を「出しっぱなし」にせず、試合中の1秒粒度データ（デス直前HP%・未消費G・通知遵守/無視）を記録して試合後に答え合わせし、さらに直近5戦の再発傾向を次戦HUDの開幕90秒自動ブリーフへ還流させるループを接続した。
- **変更・作成ファイル一覧**:
  1. [`05_PILOT/src/lib/hudSessionLog.ts`](file:///d:/my_work/05_PILOT/src/lib/hudSessionLog.ts)（新設）＆ [`05_PILOT/src/app/api/overlay/session-logs/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/overlay/session-logs/route.ts)（新設）: `HudSessionRecorder`（デス直前15秒リングバッファからHP%・1,000G+抱え落ち記録、リコール/ギブ通知の60秒以内遵守・無視デス判定）、`sanitizeHudSessionLog` 型バリデータ、`computeHudFiveMatchEffect`（直近5戦ビフォーアフター効果測定＆再発警告生成）を実装。
  2. [`05_PILOT/src/lib/hudOpeningBrief.ts`](file:///d:/my_work/05_PILOT/src/lib/hudOpeningBrief.ts)（新設）: 軽量 `champion_gank_dict.json` のみを用いて3レーンガンク優先度（狙い目／普通／危険）を0ms算出（50MB辞書バンドル混入を回避）。
  3. [`05_PILOT/src/app/api/overlay/live-client-data/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/overlay/live-client-data/route.ts) ＆ [`03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.py): `activePlayer` に `currentHealth` / `maxHealth` を追加。
  4. [`05_PILOT/src/app/api/overlay/coach-bridge/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/overlay/coach-bridge/route.ts)、[`MinimalFocusHud.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/MinimalFocusHud.tsx)、[`overlay/page.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/page.tsx): 開幕90秒自動ブリーフへ「3レーンガンク優先度」と「直近5戦HUD再発警告」を自動表示し、試合終了検知時に1秒粒度ログをローカル＆サーバーへ自動保存。
  5. [`05_PILOT/src/app/coach/HudSessionReviewCard.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/HudSessionReviewCard.tsx)（新設）＆ [`PostGameTab.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/PostGameTab.tsx): 試合後タブに「HUD 1秒ログ答え合わせ ＆ 直近5戦の癖チェック」カードを配備。
  6. [`05_PILOT/src/lib/__tests__/hudSessionLog.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/hudSessionLog.test.ts)（新設）: 単体テスト6件追加。
- **検証結果**:
  - `py -m py_compile run_webview_hud.py`: 通過
  - `npx tsc --noEmit`: **0エラー**
  - `npm test`: **429 / 429 パス（fail 0）**
  - `npm run build`: **30 / 30 ページ成功**（Zero Egress 0MB）
- `[継続ウォッチ]`: 残るは Step 4（Phase C：不可抗力負け初期折りたたみ・試合後出口2本化・試合後1タップ連戦ブレーキ・`src/proxy.ts` の `/tools/*` 残骸撤去）。

### 🏁 【2027年パイロット再設計 Step 4（Phase C）】不可抗力負け初期折りたたみ・試合後出口2本化・連戦LP溶かしブレーキ実装

- **背景**: 2027年パイロット再設計の最終仕上げとして、試合後タブのメンタル消耗・入力分散・惰性連戦LP溶かしを防ぐ3機能と残骸点検を完了した。
- **変更・作成ファイル一覧**:
  1. [`05_PILOT/src/lib/sessionBrake.ts`](file:///d:/my_work/05_PILOT/src/lib/sessionBrake.ts)（新設）＆ [`05_PILOT/src/app/coach/PostGameReadyCheckCard.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/PostGameReadyCheckCard.tsx)（新設）: 試合後1タップ状態チェック（`🔥集中OK / 😐普通 / 🛑休憩・疲れ`）× 直近連敗数 × 2連敗後実測勝率から次戦GO／15分・30分休憩クールダウンタイマーを提案する連戦ブレーキを配備。
  2. [`05_PILOT/src/app/coach/CoachReviewPanel.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/CoachReviewPanel.tsx): 不可抗力負け（`unavoidable_loss`）を初期折りたたみ（`hideUnavoidable = true`）とし、勝負試合を前面表示。ワンタップで展開・折りたたみ切替可。
  3. [`05_PILOT/src/app/coach/PostGameReflectionForm.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/PostGameReflectionForm.tsx): 前面を「① 対面メモ（`/pregame`・開幕90秒HUDへ直結）」と「② 次の試合の1課題（HUD常駐＆ミッション根拠）」の2本へスリム化し、補足反省・5段階メンタルを初期折りたたみへ収納。
  4. [`05_PILOT/src/app/coach/PostGameTab.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/PostGameTab.tsx): 連戦ブレーキカードを「① 今の課題」直上へ配置。
  5. [`05_PILOT/src/lib/__tests__/sessionBrake.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/sessionBrake.test.ts)（新設）: 連戦ブレーキの境界値テスト3件を追加。
  6. 残骸確認: `05_PILOT` 配下の `public/tools`・`src/app/tools` 0件および [`src/proxy.ts`](file:///d:/my_work/05_PILOT/src/proxy.ts) からの `/tools/*` 除外撤去済みを実コード確認。
- **検証結果**:
  - `npx tsc --noEmit`: **0エラー**
  - `npm test`: **432 / 432 パス（fail 0）**（Phase A〜C 合計19テスト新規追加）
  - `npm run build`: **30 / 30 ページ成功**（Zero Egress 0MB）
- **再利用可能な3行ナレッジ**:
  1. 自動振り返りの一覧で不可抗力負けを初期折りたたみ＋勝負試合優先展開にするだけで、敗戦直後のメンタル消耗とノイズを劇的に減らせる。
  2. APIで取れない「今の疲労感」を1タップ選択にして実測の連敗数・2連敗後勝率と掛け合わせることで、感情に流された連戦LP溶かしを客観的に止められる。
  3. 試合後フォームの前面を「対面メモ」と「次戦の1課題」の2本に絞ることで、入力の迷いが消え、試合前(`/pregame`)・試合中(`/overlay`)への還流率が上がる。
- `[要検証]`: 本番実画面確認（1920px幅）で `/overlay`（通知音セレクター・テスト再生・ギブ/リコールトグル）および `/coach?tab=postgame`（連戦ブレーキ＆30分タイマー・HUD答え合わせカード・不可抗力負け1件折りたたみ・出口2本化フォーム）の表示・動作OKを確認済み。残確認はスマホ390px幅の横スクロール有無と実戦HUD（`run_webview_hud.bat`）での音・1秒ログ記録の味見。

## 📅 2026-12-30（火）

### 🎮 【Sovereign HUD v3.0 実機修正】最前面64bitバグ修復・ホバー自動クリック可・Tab連動撤去・重複情報削除

- **背景**: 実戦テストで「HUDがゲームの裏側へ回る」「Tab押下中のみクリック可は操作しづらい・Tab連動自体不要」「ゲーム内ですぐ分かる情報（使用キャラ・ゲーム時間・KDA・所持G）は不要」とのフィードバックを受け、即座に原因特定と引き算改修を実施。
- **主な変更ファイル**:
  1. [`03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.py):
     - 64bit Windows で `ctypes` の `argtypes` 未設定により `SetWindowPos(hwnd, -1, ...)` が失敗（戻り値 `0`）していた最前面バグを、`wintypes.HWND` 明示定義で修正（実ウィンドウで戻り値 `1` 確認済み）。
     - `WS_EX_NOACTIVATE`＋`SWP_FRAMECHANGED` を付与してクリック時のフォーカス奪取・裏回りを防止。
     - `Tab` 監視を撤去し、`pywebview` `js_api`（`set_interactive_rects`）＋`GetCursorPos`/`GetWindowRect`（DPI比率正規化）による**ホバー自動クリック可**へ刷新（HUDパネル上のみクリック可・ゲーム画面は常に100%貫通）。
     - ログ出力先を `00_LOGS/webview_hud.log`（`parents[4]`）へ修正。
  2. [`05_PILOT/src/app/overlay/page.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/page.tsx): `tabHeld` 連動を撤去し、ネイティブ透過モード時に `.pointer-events-auto` 矩形を自動同期する処理を追加。
  3. [`05_PILOT/src/app/overlay/_overlay/RightCompactDockHud.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/RightCompactDockHud.tsx) ＆ [`MinimalFocusHud.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/MinimalFocusHud.tsx): ゲーム内重複情報・自分F/ワード/ミッション達成率を削除し、ドラ/エルダー/バロンをアイコン＋タイマーのみへ圧縮。「主導権・G差・敵5人サモスペ&ULT」を敵チャンプアイコン付き縦5行へ統合、文章系を下部1ボックスへ集約のうえ、ドック幅336px・文字11〜13px拡大＆全文折り返し表示へ視認性改善。
- **検証結果**:
  - Python: `py_compile` 通過、実ウィンドウ `_ensure_topmost`＝`True`、DPI 100%/125% ホバー判定アサート通過（`PYTHON_HOVER_VERIFY_OK`）。
  - `05_PILOT`: `npx tsc --noEmit` 0エラー、`npm test` **413 / 413 パス（fail 0）**、`npm run build` **30 / 30 ページ成功**（Zero Egress 0MB）。
- **再利用可能な3行ナレッジ**:
  1. 64bit Python の `ctypes` で `user32.SetWindowPos(hwnd, -1, ...)` を `argtypes` 未設定のまま呼ぶと `-1` が 32bit ゼロ拡張されて無効ハンドル扱いになり最前面化がサイレント失敗（戻り値 `0`）する。必ず `wintypes.HWND` を明示する。
  2. 全画面透過オーバーレイで「ゲームは常に貫通・HUDボタンだけ普通にクリック可」を実現するには、`WS_EX_NOACTIVATE`＋DOM の `.pointer-events-auto` 矩形を `GetWindowRect` 比率で DPI 正規化して `GetCursorPos` と照合するホバー自動貫通が最適解。
  3. 試合中HUDは「ゲーム標準UIにすでに出ている情報（時計・自チャンプ・KDA・所持G）」を削るだけで視認性と専有面積が一気に改善する。
- `[要検証]`: 本番反映＋HUD再起動後、残る右端ドック項目のうちさらに不要なものがないか実戦確認する。

### 🎮 【Sovereign HUD v3.0 右端ドック全項目復活・透過・Tab操作刷新】パターンB×Cハイブリッド完成＆全項目フル表示化

- **背景**: 試合中の画面散らかり解消のため「普段は上端極細1行・`Tab`押下中（または`F10`）で右端1列ドック展開」へ再設計。さらに半透明シースルー化・`Tab`押下中の自動クリック可（`F9`不要）・敵5人サモスペ2種＋ULT管理・日本語クライアント用アイコン正規化・ドラゴン初回湧き後の「湧き中」表示修正・削っていた全項目（1コア残G・戦況ヒント・次戦ルール・対面の傾向・自分F/ワード手動計測・ミッション達成率・開幕スカウター・トリンケット/視界警告）の復活を実施。
- **主な変更ファイル**:
  1. [`05_PILOT/src/app/overlay/_overlay/RightCompactDockHud.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/RightCompactDockHud.tsx) ＆ [`05_PILOT/src/app/overlay/page.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/page.tsx): パターンB×Cハイブリッド＋半透明化＋削っていた全項目を右端コンパクト1列ドックへ全復活（最新コミット `e2d5a078`）。
  2. [`05_PILOT/src/lib/hudOverlayMetrics.ts`](file:///d:/my_work/05_PILOT/src/lib/hudOverlayMetrics.ts): ドラゴン/バロン初回湧き後に未討伐のとき「データなし」ではなく「湧き中」と表示するよう修正（`33e28844`）。
  3. [`03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.py): `Tab`押下中の自動マウス貫通OFF、敵サモスペ取得、軽量診断ログ（`00_LOGS/webview_hud.log`）、`PILOT_SECRET_TOKEN` の `#` URLエンコード対応を実装。
  4. [`scripts/sovereign_launcher.ps1`](file:///d:/my_work/scripts/sovereign_launcher.ps1) ＆ [`Sovereign_Launcher.bat`](file:///d:/my_work/Sovereign_Launcher.bat): PowerShell化（BOM付きUTF-8）で文字化け根絶＆`[1]`ゲーム集中モード⇔`[2]`フル稼働モードの1発切替対応。
- **検証結果（`e2d5a078`）**:
  - `npx tsc --noEmit`: 0エラー / `npm test`: **413 / 413 パス（fail 0）** / `npm run build`: **30 / 30 ページ成功**（Zero Egress 0MB） / `master` へ push 済み。
- **再利用可能な3行ナレッジ**:
  1. 日本語LoLクライアントの Live Client Data API は `championName` を日本語名で返すため、`getChampIcon()` 前に `normalizeChampionName()` で英語 DDragon ID へ正規化＋`unoptimized` 指定が必須。
  2. Windows の `cmd.exe` バッチに UTF-8（LF）や4バイト絵文字を書くと構文崩壊して即時終了・文字化けする。PowerShell（BOM付きUTF-8）＋ASCII 2行 `.bat` ラッパー構成にすれば安定する。
  3. URLクエリに `#` を含む合言葉（`PILOT_SECRET_TOKEN`）をそのまま渡すとフラグメント扱いになり認証が通らないため、`urllib.parse.quote(token, safe="")` が必須。
- `[要検証]`: 次回試合でランチャー `[1]` から HUD v3.0 を再起動し、右端ドックの全項目表示から「不要な項目」を実機ベースで選定・削ぎ落とす。
- `[継続ウォッチ]`: 試合後に `00_LOGS/webview_hud.log` で Tab連動・敵サモスペ・ドラゴン「湧き中」表示が狙い通り動いているか確認。
- `[発信候補]`: 「LoL自作透過オーバーレイを『普段1行・Tab時だけ右端展開』のB×Cハイブリッドに刷新した設計メモ」。

## 📅 2026-12-29（月）

### 🌍 【音声翻訳ツール・Twitch生配信最適化】英語(Kirei)＆ドイツ語(Agurin)自動対応・遅延短縮・重複除去・誤認識補正

- **背景**: 本来の用途である Twitch リアルタイム配信視聴（Coach Kirei＝英語 / Agurin＝ドイツ語）向けに、CPU 8コア（i7-11700）最適化・多言語自動判定・チャンク境界の重複単語除去・定番LoL聞き間違い補正を実装。
- **変更ファイル一覧**:
  1. [`03_SYSTEMS/live_subtitle_translator/server.py`](file:///d:/my_work/03_SYSTEMS/live_subtitle_translator/server.py): `merge_with_overlap_dedup()`（チャンク境界の重複単語自動除去）、`fix_whisper_lol_typos()`（`beat here`→`B tier`・`Hygrim`→`Hecarim`・`sold 1v1`→`solid 1v1` 等）、動的文脈プロンプト引き継ぎ（末尾8語）、多言語自動判定（`language=None` / `source_lang=auto`）を実装。
  2. [`03_SYSTEMS/live_subtitle_translator/config.json`](file:///d:/my_work/03_SYSTEMS/live_subtitle_translator/config.json): `cpu_threads: 8`、`beam_size: 1`、`language: null`、`source_lang: "auto"`、`min_chunk: 1.2s / max_chunk: 2.8s / trailing_silence: 0.25s` へ最適化。
  3. [`03_SYSTEMS/live_subtitle_translator/test_glossary.py`](file:///d:/my_work/03_SYSTEMS/live_subtitle_translator/test_glossary.py): 重複単語除去・誤認識補正テストを追加。
- **検証結果**:
  - `test_glossary.py`: **7 / 7 パス（OK）**
  - ドイツ語実訳（Agurin想定）: `"Ich muss jetzt Baron machen, sonst verlieren wir das Game."` → **「今すぐ バロン をやらなければ、試合に負けてしまいます。」**、`"Wir haben Bot Priority, also kann ich den Dragon einfach holen."` → **「ボット主導権 があるので、ドラゴン を入手できます。」**。

### 🎙️ 【音声翻訳ツール・案B＋YouTube字幕直取り】Google翻訳＋LoL辞書保護 ＆ YouTube英語字幕ハイブリッド化

- **背景**: Argos Translate の翻訳品質および CPU版 Whisper `small` の誤認識（`Pantheon`→`Pentium` 等）が YouTube 自動翻訳に劣るため、APIキー不要で YouTube 自動翻訳を超える構成（Google翻訳＋LoL用語辞書保護＋YouTube英語字幕直取り）へ刷新。
- **変更ファイル一覧**:
  1. [`03_SYSTEMS/live_subtitle_translator/server.py`](file:///d:/my_work/03_SYSTEMS/live_subtitle_translator/server.py) ＆ [`config.json`](file:///d:/my_work/03_SYSTEMS/live_subtitle_translator/config.json): `engine: "google"`（無料Google翻訳＋`ZXQ001` LoL辞書保護＋256件LRUキャッシュ＋オフライン時Argos自動フォールバック）を追加。さらに `source: "youtube_caption"` を直近8秒以内に受信中は Whisper 音声推論を自動スキップし、CPU負荷ゼロ・二重表示ゼロでシームレスに切替（字幕なし配信では自動でWhisper復帰）。
  2. [`03_SYSTEMS/live_subtitle_translator/extension/content.js`](file:///d:/my_work/03_SYSTEMS/live_subtitle_translator/extension/content.js)、[`background.js`](file:///d:/my_work/03_SYSTEMS/live_subtitle_translator/extension/background.js)、[`offscreen.js`](file:///d:/my_work/03_SYSTEMS/live_subtitle_translator/extension/offscreen.js): YouTube プレイヤーの `.ytp-caption-segment` を `MutationObserver`＋220msデバウンスで監視し、英語字幕をそのまま WebSocket 経由で `translate_text` 送信する仕組みを追加。
- **検証結果**:
  - `test_glossary.py`: **5 / 5 パス**、`node --check`（拡張JS 3本）すべて通過。
  - Google翻訳＋LoL辞書実測: `"Why is Pantheon B tier? This champion is very slow at clearing, he has a solid 1v1."` → **「パンテオン が B 層なのはなぜですか?このチャンピオンはクリアが非常に遅いですが、1対1はしっかりしています。」**、`"Zyra used Stranglethorns near Baron and stole Dragon Soul."` → **「ザイラはバロンの近くで茨の絞首台を使用し、ドラゴンソウルを盗みました。」**。

### 🎙️ 【音声翻訳ツール品質修復】`<<G001>>` プレースホルダ崩壊・一般語誤爆の根絶 ＆ Whisper配信用語強化

- **背景**: ライブ字幕翻訳ツール（`03_SYSTEMS/live_subtitle_translator/`）の翻訳品質が著しく劣化していたため、直近ログ（`subtitle_logs.jsonl`）と `server.py` を実測調査。12/24の辞書統合（`7bcfa8b3`）で `data/lol_dictionary.json`（1,128件・スキル名865件含む）が `re.IGNORECASE` で無差別に `<<G001>>` 化され、Argos Translate 内部で `<<` が `《` 等へ壊れて構文解析ごと崩壊していたことを特定・修正。
- **変更ファイル一覧**:
  1. [`03_SYSTEMS/live_subtitle_translator/server.py`](file:///d:/my_work/03_SYSTEMS/live_subtitle_translator/server.py): プレースホルダ形式を記号なしの `ZXQ001` へ変更（旧 `<<G001>>` / `《G001》` 復元互換も維持）、一般英単語・ランク名の `PRE_PLACEHOLDER_BLOCKLIST` 除外、および1語スキル名の大文字始まり限定マッチを導入。
  2. [`03_SYSTEMS/live_subtitle_translator/config.json`](file:///d:/my_work/03_SYSTEMS/live_subtitle_translator/config.json): Whisper の `initial_prompt` へ配信頻出語（`S/A/B/C/D tier, low elo, buff, nerf, OTP, Riot Games` 等）を追加し、`beam_size: 2 → 3`、`chunk_duration_sec: 3.2 → 4.0` へ最適化。
  3. [`03_SYSTEMS/live_subtitle_translator/glossary.json`](file:///d:/my_work/03_SYSTEMS/live_subtitle_translator/glossary.json): `post_replacements` に頻出誤訳補正（`ローエロ`→`低レート`、`リオットゲーム`→`Riot Games` 等）を追加。
  4. [`03_SYSTEMS/live_subtitle_translator/test_glossary.py`](file:///d:/my_work/03_SYSTEMS/live_subtitle_translator/test_glossary.py): 一般英単語非破壊テストと `ZXQ001` 復元テストを追加。
- **検証結果（Argos Translate 実測）**:
  - `unittest test_glossary`: **5 / 5 パス（OK）**
  - 実訳改善: `"Udyr has always been a very solid low elo champ."` → **「つまり、ウディアは、常に非常に堅実な低レートチャンプでした。」**（修正前: 「常に非常に固体の低い elo チャンプだった。」）、`<<`→`《` 残存ゴミ **0件**。
- **再利用可能な3行ナレッジ**:
  1. Argos Translate（OpenNMT系）に `<<G001>>` のような山括弧記号を混ぜると `《` 等へ分割・変換されて文全体の構文と語義（`solid`→固体）まで崩れる。記号なしの英数字トークン（`ZXQ001`）にするだけで訳質が大幅に改善する。
  2. 大規模辞書（1,000件超・スキル名含む）を翻訳前置換へそのまま流すと一般英単語（`games`, `platinum`, `phase` 等）に誤爆するため、一般語ブロックリスト＋1語スキル名の大文字始まり限定が必須。
  3. Whisper の誤認識（`B tier`→`beat here`、`buff`→`birth`）は翻訳側で救えないため、`initial_prompt` への頻出ドメイン語彙追加と `beam_size` 調整を先に行うのが最も効く。

### 🎮 【Sovereign HUD v3.0 大幅強化】ドラフトアドバイス（カウンター×シナジー）・バロン/エルダーバフ残時間・4指標パフォーマンス・スコアボードG差を追加

- **背景**: ユーザー要望に基づき、自作透過オーバーレイ（`05_PILOT/src/app/overlay/` ＋ `03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.py`）に未実装だった4機能を追加。
- **変更・作成ファイル一覧**:
  1. [`05_PILOT/src/lib/hudOverlayMetrics.ts`](file:///d:/my_work/05_PILOT/src/lib/hudOverlayMetrics.ts): バロンバフ(180秒)・エルダーバフ(150秒)残り時間＆取得側判定（`computeObjectiveBuffRemaining`）、エルダー次出現(360秒)対応、キル関与率（`computeKillParticipation`）、実効GPM（`computeEffectiveGoldPerMin`）、スコアボードのチーム総G差＆レーン別対面G差（`computeScoreboardGoldDiff`）を追加。
  2. [`05_PILOT/src/lib/draftAdvisor.ts`](file:///d:/my_work/05_PILOT/src/lib/draftAdvisor.ts)（新設）＆ [`05_PILOT/src/app/api/overlay/draft-advice/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/overlay/draft-advice/route.ts)（新設）: 味方構成バランス診断（AD/AP・前衛・エンゲージ・CC）、対面カウンター評価、味方シナジー評価（ノックアップ連携・AOEコンボ・属性補完等）、および `matchup_sentinel` 対面メモ統合による推奨ピックTOP3算出を実装。
  3. [`05_PILOT/src/app/overlay/_overlay/DraftAdvisorHud.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/DraftAdvisorHud.tsx)（新設）、[`MinimalFocusHud.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/MinimalFocusHud.tsx)、[`overlay/page.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/page.tsx)、[`overlayNativeBridge.ts`](file:///d:/my_work/05_PILOT/src/lib/overlayNativeBridge.ts)、[`overlayHudPrefs.ts`](file:///d:/my_work/05_PILOT/src/lib/overlayHudPrefs.ts)、[`live-client-data/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/overlay/live-client-data/route.ts): 4指標マイクロバー（CS/分・G/分・KP%・視界/分＋デス）、チーム＆レーン別G差、バロン/エルダーバフ残時間バッジ＆プログレスバー、ピック画面ドラフトHUD（手動プレビュー含む）を統合。
  4. [`03_SYSTEMS/v2_CORE/_LOL/overlay/lcu_champ_select.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/lcu_champ_select.py)（新設）＆ [`run_webview_hud.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.py): LCU `lockfile` 読み取り（GET専用）によるチャンプセレクト自動検知、`itemGold` 集計、`--mock-draft` モードを追加。
  5. [`05_PILOT/src/lib/__tests__/overlayDraftAndMetrics.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/overlayDraftAndMetrics.test.ts)（新設）＆ 既存テスト2本更新。
- **検証結果**:
  - `05_PILOT`: `npx tsc --noEmit` 0エラー、`npm test` **412 / 412 パス（fail 0）**、`npm run build` **30 / 30 ページ成功**（Zero Egress 0MB）、`supabaseAdmin` バンドル混入 **0件**。
  - Python: `py -m py_compile` 通過、`itemGold`（3633G）＆ LCU チャンプセレクト変換アサート通過（`PYTHON_ASSERT_OK`）。
- **再利用可能な3行ナレッジ**:
  1. Riot Live Client Data API は敵の手持ちゴールドを返さないため、各プレイヤーの `items[].price * count` をローカル側（`run_webview_hud.py` / `live-client-data`）で合算して `itemGold` として渡すと、DDragon辞書ロード無しで0ms・正確なスコアボードG差を出せる。
  2. ドラフトアドバイスは「構成不足（AD/AP・前衛・開戦）」＋「対面カウンター」＋「味方シナジー（ノックアップ/AOE連携）」の3軸を分離して理由タグを返すと、ピック画面の残り数秒でも直感的に即断できる。
  3. `overlayHudPrefs` のように `normalizeOverlayHudPrefs()` がデフォルト値をベースにマージする設計にしておくと、新トグル項目を追加しても既存ユーザーの `localStorage` 設定を壊さない。
- `[要検証]`: 実機の LoL クライアントで `run_webview_hud.bat`（または `--mock` / `--mock-draft`）を起動し、ピック画面自動切替と試合中の4指標バー・G差・バフ残時間の視認性を確認する。

### 🧠 【X投稿9件精査 ＆ あんちゃん・みゅーさん共有知見の反映】AI臭除去スキル補強 ＆ 漂流防止・モード分離ルール追記

- **背景**: ユーザー共有のX投稿9件（Google OSS 20選、Muse圧縮ボケ対策、T3 Code、multi-agent-account-manager、エージェント会議室、テンペ氏のMuse裏技5選、AI臭除去プロンプト、gemini-api-cli、Reddit発Muse自己改善7ルール）をブラウザで全件取得し、既存運用（`NEXUS_INDEX`・`SHARED_SKILLS`・`DECISIONS_DEFERRED`）と照合のうえ、重複や外部ツール大量導入を避けて実戦エッセンスのみを取り込んだ。
- **変更ファイル一覧**:
  1. [`02_FACTORY/03_ASSETS/muse_autonomous_loop_and_audit_guide.md`](file:///d:/my_work/02_FACTORY/03_ASSETS/muse_autonomous_loop_and_audit_guide.md): セクション7「思考の漂流防止・役割モード分離 ＆ 暴走ブレーキ」を追加（理由なき方針変更＝漂流の禁止、書記モード／創作モード分離、取り消せない出力前の他人目線セルフチェック、暴走防止の末尾1行＆ミニアプリ逆質問、非同期発注3点セット）。
  2. [`.agent/skills/ai-smell-removal/SKILL.md`](file:///d:/my_work/.agent/skills/ai-smell-removal/SKILL.md): 「AIモデル別の癖とワンポイント追加指示（Claude/Gemini/ChatGPT）」を追記。
  3. [`.agent/skills/SHARED_SKILLS.md`](file:///d:/my_work/.agent/skills/SHARED_SKILLS.md): `ai-smell-removal` の内容要約と最終同期日を `2026-12-29` へ更新。
- **決定事項・捨てた案**:
  - Google関連OSS 20選の一括導入・別AIラッパーアプリ（T3 Code / multi-agent-account-manager）・圧縮ボケ対策スタンプは見送り（`DECISIONS_DEFERRED.md` の外部スキル大量導入見送り方針、および既存の部屋替え＋4点引き継ぎ・`/swarm` 運用と重複するため）。
- **再利用可能な3行ナレッジ**:
  1. 事実確認（書記モード：出典のみ引用し創作ゼロ）と文体調整（創作モード：表現のみ担当し事実主張ゼロ）を明示的に分けると、ハルシネーションと文章の固さを同時に防げる。
  2. 以前の立場・推奨案から変更する際は原因と重みを明示し、理由のない変更を「漂流」として禁じることで長期セッションや複数AI間のブレを抑えられる。
  3. AI臭除去の仕上げはモデル別の癖（Gemini＝箇条書き過多→段落のみで書く、Claude＝固さ→Slack温度感で書く）に応じた1行指示を添えると精度が一段上がる。

### 🤝 【シークレットお見合い便】師弟参加歴ありの弟子を表示後回し化 ＆ 参加歴バッジ追加

- **背景**: シークレットお見合い便の候補一覧で、過去に一度「教えて先輩（師弟マッチング）」へ参加したことがある弟子（卒業・期間満了解散含む）が未参加の弟子より上位に表示されていたため、未参加の弟子候補を優先して案内できるよう並び順を刷新。
- **決定事項・変更ファイル**:
  1. [`04_PORTAL/src/lib/mentorshipMatchmaker.ts`](file:///d:/my_work/04_PORTAL/src/lib/mentorshipMatchmaker.ts): `PARTICIPATED_MENTORSHIP_STATUSES`（`ACTIVE` / `COMPLETED` / `CANCELLED`）、`buildPupilPastMentorshipCounts()`、`sortSecretMatchProposals()`、`sortSecretMatchBatches()` を純粋関数として切り出し、まとめ便・個別ペア一覧の両方で「未参加の弟子 → 師弟参加歴ありの弟子 → 成立済み → 見送り済み」の順へ統一（掲示板登録済みの参加歴あり弟子も未参加より後ろへ配置）。
  2. [`04_PORTAL/src/app/mentorship/SecretMatchmakerModal.tsx`](file:///d:/my_work/04_PORTAL/src/app/mentorship/SecretMatchmakerModal.tsx): まとめ便・個別ペア一覧の後輩ヘッダーに `🎓 参加歴あり`（2回以上は回数付き）バッジを追加し、ヘッダー注記を新優先順位へ更新。
  3. [`04_PORTAL/src/lib/__tests__/mentorshipMatchmakerSort.test.ts`](file:///d:/my_work/04_PORTAL/src/lib/__tests__/mentorshipMatchmakerSort.test.ts)（新設）: 同値分割・境界値分析による単体テスト5件を追加。
- **検証・本番実データ確認結果**:
  - `04_PORTAL`: `npx tsc --noEmit` 通過、`npm test` **289 / 289 パス（fail 0）**、`npm run build` 成功（60/60ページ）、`supabaseAdmin` バンドル混入 **0件**。
  - 本番実データ検証（`generateSecretMatchmakerBatches()` 全56名）: 1〜49位＝未参加49名、50〜55位＝参加歴あり6名、56位＝見送り1名（`orderValid: true`）。
- **再利用可能な3行ナレッジ**:
  1. 師弟マッチングの「一度参加した弟子」判定は `mentorship_profiles.status` ではなく `mentorship_matches.status`（`ACTIVE` / `COMPLETED` / `CANCELLED`）で集計しないと、卒業・解散で `OPEN` へ戻った弟子やプロフィール未登録の参加歴を取りこぼす。
  2. ソート関数（`sortSecretMatchProposals` / `sortSecretMatchBatches`）を DB 依存処理から純粋関数として分離しておくと、同値分割・境界値テストを数ミリ秒で回せて回帰を防げる。
  3. 並び順を変えたときは UI 側にも「なぜ後ろにいるのか」を示す短いバッジ（`🎓 参加歴あり`）を添えると、管理画面での納得感と誤認防止につながる。

### 🧠 【05_PILOT 試合後感想AI分割 ＆ 04_PORTAL 発表Embed整理】感想メモを4種ノウハウへ自動仕分け ＆ Discord重複Embed削除

- **実施内容**:
  1. **04_PORTAL 案1スリム化**: [`04_PORTAL/src/app/api/discord/route.ts`](file:///d:/my_work/04_PORTAL/src/app/api/discord/route.ts) から重複していた2枚目の紫Embed（`⚔️ 対戦データ`）を撤去し、1枚目メインカード末尾の2行要約（`✨ 試合前の注目ポイント`）のみへ集約（チャット肥大化を防止）。
  2. **05_PILOT 試合後感想→AI自動分割＆ノウハウ吸収**:
     - [`postgameJournalSplit.ts`](file:///d:/my_work/05_PILOT/src/lib/postgameJournalSplit.ts) / [`postgameJournalSplit.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/postgameJournalSplit.test.ts): 自由記述の感想を `matchup` / `champion` / `macro` / `next_rule` の4カテゴリへ分割・正規化する純粋ロジック＆テスト。
     - [`/api/coach/journal-split`](file:///d:/my_work/05_PILOT/src/app/api/coach/journal-split/route.ts): `preview`（Gemini分割）＆ `save`（対面→`matchup_sentinel`追記、自チャンプ/マクロ→`personal_knowledge`即承認保存、次戦ルール→`pilot_next_match_rule`で次戦HUDへ連動）。
     - [`PostGameJournalCard.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/PostGameJournalCard.tsx) ＆ [`PostGameTab.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/PostGameTab.tsx): 試合後タブに自由記述→AI分割プレビュー（チェック・文言微修正可）→1クリック保存パネルを組み込み。
- **検証結果**:
  - `04_PORTAL`: `tsc` 0エラー / `npm test` **278/278** / `build` **59/59** / 混入 **0件**。
  - `05_PILOT`: `tsc` 0エラー / `npm test` **406/406** / `build` **30/30**（Zero Egress 0MB）/ 混入 **0件**。

### 🚀 【Portal ＆ Pilot コア5機能一括強化】案1・3・4・5・6を実装・全テスト＆ビルド通過

- **実施内容**:
  1. **案1（04_PORTAL バランサー発表2行ハイライト）**: [`04_PORTAL/src/app/api/discord/route.ts`](file:///d:/my_work/04_PORTAL/src/app/api/discord/route.ts) の1枚目メインEmbed（本日のマッチアップ）にも、注目対決＋名コンビの2行要約（`✨ 試合前の注目ポイント`）を自動追記。
  2. **案3（04_PORTAL カルテ今月の成長ハイライト）**: [`monthlyGrowth.ts`](file:///d:/my_work/04_PORTAL/src/lib/monthlyGrowth.ts) / [`monthlyGrowth.test.ts`](file:///d:/my_work/04_PORTAL/src/lib/__tests__/monthlyGrowth.test.ts) / [`MonthlyGrowthHighlightCard.tsx`](file:///d:/my_work/04_PORTAL/src/app/player/%5Bid%5D/_parts/MonthlyGrowthHighlightCard.tsx) を新設し、[`player/[id]/page.tsx`](file:///d:/my_work/04_PORTAL/src/app/player/%5Bid%5D/page.tsx) にMMR以外のポジティブ伸びしろ（デス減少・KDA上昇・勝率UP・主力好調・ベスト試合）を最大3枠表示（追加DBクエリ0）。
  3. **案4（05_PILOT ミス集→HUD v3.0開幕90秒カード連動）**: [`overlayCoachBridge.ts`](file:///d:/my_work/05_PILOT/src/lib/overlayCoachBridge.ts) に `extractRecentMistakeFocus()` を追加し、[`coach-bridge/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/overlay/coach-bridge/route.ts) → [`overlay/page.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/page.tsx) → [`MinimalFocusHud.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/MinimalFocusHud.tsx) で直近悪質デス最多パターンを次戦HUD開幕90秒ブリーフに自動バトン渡し。
  4. **案5（05_PILOT 記事レビュー主力18体×高鮮度優先モード）**: [`getReviewBacklog.ts`](file:///d:/my_work/05_PILOT/src/app/api/knowledge/review/_handlers/getReviewBacklog.ts) ＆ [`ReviewControlBar.tsx`](file:///d:/my_work/05_PILOT/src/app/admin/review/_review/ReviewControlBar.tsx) に `quality=core_fresh`（主力18体×高鮮度×薄記事除外×優先度順）ワンクリックボタンを追加。
  5. **案6（05_PILOT note実戦データ根拠ボックス自動生成）**: [`noteEvidenceBox.ts`](file:///d:/my_work/05_PILOT/src/lib/noteEvidenceBox.ts) / [`noteEvidenceBox.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/noteEvidenceBox.test.ts) / [`/api/note/evidence-box`](file:///d:/my_work/05_PILOT/src/app/api/note/evidence-box/route.ts) / [`NoteEvidenceBoxPanel.tsx`](file:///d:/my_work/05_PILOT/src/app/note/_note/NoteEvidenceBoxPanel.tsx) を新設し、[`note/page.tsx`](file:///d:/my_work/05_PILOT/src/app/note/page.tsx) から実測勝率・KDA・CS/分・動画リンク＋有料CTA枠を1クリックコピー可能に。
- **検証結果**:
  - `04_PORTAL`: `tsc --noEmit` 通過、`npm test` **278/278 パス**、`npm run build` **59/59 成功**、`supabaseAdmin` 混入 **0件**。
  - `05_PILOT`: `tsc --noEmit` 通過、`npm test` **404/404 パス**、`npm run build` **30/30 成功**（Zero Egress 0MB）、`supabaseAdmin` 混入 **0件**。

### ✂️ 【04_PORTAL `/compare` 試作撤去】Phase 1 MVP実機味見で早期見切り・没理由を固定化

- **背景**: 12/24仕様書 Phase 1（`/compare` お題ルーレット3ラウンド同卓ディーラー戦）を対戦テーブルUIへ刷新して実機味見した結果、「このゲーム自体が面白くない」との率直な評価に基づき、Phase 2（ガチャ300枚・アイテム・+10強化）へ進む前に早期撤退・コード撤去を実施。
- **没理由（[`DECISIONS_DEFERRED.md`](file:///d:/my_work/.agent/DECISIONS_DEFERRED.md) へ固定）**:
  1. 能力差（最大10）に対してランダム調子ボーナス（+0/+8/+18）が大きく、駆け引きより運ゲー感が勝ってしまう。
  2. 同卓でも実質CPUとの個別対戦で他プレイヤーとの絡みが薄く、既存カジノと体験が被る。
  3. オリジナル名の数値比べは、KTMの「仲間とLoLカスタムを楽しむ」熱量と噛み合いにくい。
- **実施内容**:
  - 削除（9ファイル）：`src/app/compare/*`（3ファイル）、`src/app/api/compare/*`（3ファイル）、`src/lib/compareGame.ts`・`compareServer.ts`・`compareGame.test.ts`。
  - 過去ログ互換：`coinLedger.ts` の `compare_*` 3種は型のみ維持。DB 5テーブルはRLS有効・権限剥奪のまま非破壊残置。
- **再利用可能な3行ナレッジ**:
  1. MVP（Phase 1）でまず1ゲームの核だけを触って「面白くない」と見切れたことで、Phase 2・3（ガチャ・強化・演出）の大きな開発・保守コストを丸ごと節約できた。
  2. コイン消費は「小銭を溶かす別ゲーや着せ替え」ではなく、「貯めた成果（大型ゴール）」として設計する方がコミュニティの本質的な動機と噛み合う。
  3. 試作撤去時は「なぜ面白くなかったか（没理由）」を `DECISIONS_DEFERRED.md` に残すことで、将来似たミニゲームを再提案・再実装するループを構造的に防げる。
- `[継続ウォッチ]`: コインの「貯めた成果」本命2本柱（①季節/月1の少額リアル景品応募枠 3,000〜5,000🪙・月3口上限、②特別体験チケット：特注20戦フル診断カルテ／神試合ハイライト記事化）は [`TODO.md`](file:///d:/my_work/02_FACTORY/TODO.md) へ記録して温存（着せ替え・称号・共同ゲージ・投げ銭・蛇口締めは不採用）。

### 🧹 【04_PORTAL 旧トレカ撤去】12/24仕様（`/compare`）へ一本化するため旧トレカ14ファイルを削除

- **背景**: ユーザー判断（選択肢B）に基づき、12/28に実装された旧KTMデジタルトレカ（`/casino?tab=cards`・`/api/cards/*`）のコード一式を撤去し、12/24仕様（`/compare`）へ一本化。
- **実施内容**:
  - 削除（14ファイル）：`CardsTab.tsx` / `CardsBattlePanel.tsx` / `CardsFantasyPanel.tsx`、`tradingCards.ts` / `tradingCardsBattle.ts` / `tradingCardsServer.ts`、単体テスト2本、`api/cards/*` 6本。
  - 参照解除：`casino/page.tsx`・`CasinoTabNav.tsx`・`casino/_casino/types.ts` から `cards` タブを完全除去（`coinLedger.ts` の旧理由4種は過去ログ互換のため型のみ維持）。
  - DB 3テーブル（`ktm_user_cards` / `ktm_user_decks` / `ktm_fantasy_entries`）は破壊的DROPを避け、RLS有効・権限剥奪のまま非破壊残置。
  - 設計書・台帳同期：`PORTAL_DESIGN.md`・`DECISIONS_DEFERRED.md`・`coin-consumption-system-spec-2026-12-24.md` を最新状態へ更新。

### 🎲 【コイン消費システム Phase 1 MVP】お題ルーレット式 3ラウンド同卓ディーラー戦（`/compare` ＆ `/compare/[id]`）を管理者限定で実装

- **背景**: [`coin-consumption-system-spec-2026-12-24.md`](file:///d:/my_work/02_FACTORY/03_ASSETS/coin-consumption-system-spec-2026-12-24.md) の8章経済パラメータ確定に続き、既存カジノ非破壊で独立した最小プロトタイプ（Phase 1）を構築。
- **変更・作成ファイル一覧**:
  1. [`04_PORTAL/supabase/migrations/156_compare_phase1.sql`](file:///d:/my_work/04_PORTAL/supabase/migrations/156_compare_phase1.sql)（本番適用済み）: 仕様書4テーブル（`compare_stat_snapshots` / `compare_tables` / `compare_table_secrets` / `compare_table_entries`）＋二重決済防止レシート（`compare_coin_receipts`）＋ `FOR UPDATE` 行ロック付き冪等決済RPC（`compare_adjust_coins_idempotent`）。全テーブルRLS有効・`anon`/`authenticated` 全権限剥奪。
  2. [`04_PORTAL/src/lib/compareGame.ts`](file:///d:/my_work/04_PORTAL/src/lib/compareGame.ts) ＆ [`compareGame.test.ts`](file:///d:/my_work/04_PORTAL/src/lib/__tests__/compareGame.test.ts): ポジティブ6項目・オリジナル12キャラ・無料レンタル3種・調子ボーナス（+0/+8/+18）・同値ディーラー勝ち・途中判断（安全撤退30% / 2-0ストレート宣言+50%）・精算額計算の純粋ロジック＆境界値テスト6件（`COMPARE_ADMIN_ONLY = true`）。
  3. [`04_PORTAL/src/lib/compareServer.ts`](file:///d:/my_work/04_PORTAL/src/lib/compareServer.ts) ＆ [`coinLedger.ts`](file:///d:/my_work/04_PORTAL/src/lib/coinLedger.ts): 管理者ガード・冪等RPCラッパー・期限超過時の自動進行/自動決着（Lazy Resolve）・決着後のディーラー伏せ札削除（`compare_table_secrets` DELETE）。
  4. API 3本: [`/api/compare/tables`](file:///d:/my_work/04_PORTAL/src/app/api/compare/tables/route.ts)・[`/api/compare/tables/[id]`](file:///d:/my_work/04_PORTAL/src/app/api/compare/tables/[id]/route.ts)・[`/api/compare/tables/[id]/action`](file:///d:/my_work/04_PORTAL/src/app/api/compare/tables/[id]/action/route.ts)。
  5. テキストMVP 2画面: [`/compare`](file:///d:/my_work/04_PORTAL/src/app/compare/page.tsx)（ロビー）＆ [`/compare/[id]`](file:///d:/my_work/04_PORTAL/src/app/compare/[id]/page.tsx)（卓画面・2秒ポーリング同期・締切カウントダウン）。
- **検証結果**:
  - `04_PORTAL`: `npx tsc --noEmit` 通過、`npm test` **284 / 284 パス（fail 0）**、`npm run build` 成功（60/60ページ生成）、`.next/static/chunks/*.js` の `supabaseAdmin` 混入 **0件**。
  - 本番DB: 新設5テーブルすべて `rls_enabled = true` 実測確認済み。
- `[要検証]`: デプロイ後、管理者アカウントで `/compare` を2タブで開き、1人即開始・同卓参加・締切自動進行・安全撤退／2-0ストレート宣言・二重決済防止を実機確認する。

### 🪙 【コイン消費システム仕様書】12/24設計書と12/28実装の乖離特定 ＆ 本番DB実測による経済パラメータ確定

- **背景**: 管理者限定プレビュー中の `/casino?tab=cards`（12/28実装・選手トレカ）と、12/24策定の正本仕様書（[`coin-consumption-system-spec-2026-12-24.md`](file:///d:/my_work/02_FACTORY/03_ASSETS/coin-consumption-system-spec-2026-12-24.md)）の設計差を突き合わせ、仕様書8章の経済パラメータを本番DB実測値ベースで確定。
- **判明した実測値（2026-12-29 / `ktm_players`・`coin_transactions`）**:
  - 総流通残高 **265,121コイン**（全97名中96名所持／中央値 1,600／最大 39,692／上位5名で39.5%・上位10名で49.0%／10,000+帯 4名で98,087）。
  - 直近28日アクティブ層（29〜30名）：保有合計 **141,479コイン**（中央値 2,800）、1人あたり基礎収入中央値 **181/週**、全体純増 **+11,206/週**（56日平均 +10,173/週）。
- **決定事項・変更ファイル**:
  - [`02_FACTORY/03_ASSETS/coin-consumption-system-spec-2026-12-24.md`](file:///d:/my_work/02_FACTORY/03_ASSETS/coin-consumption-system-spec-2026-12-24.md): 1章の実測注記と8章（確定経済パラメータ：第1弾300枚ボックス目標2ヶ月・300コイン/1枚・1日3枚/週10枚上限、アイテム150コイン、+1〜+10強化テーブル、標準卓50〜300/特化卓200〜1,000）を更新。
  - 既存の管理者限定トレカ（`/casino?tab=cards`）は `DECISIONS_DEFERRED.md` に沿って `CARDS_ADMIN_ONLY = true` のまま温存し、`/compare` 稼働時に正式撤去を判断する方針に決定。
- **再利用可能な3行ナレッジ**:
  1. 在庫固定シリアルボックス（300枚等）を導入する際、残高上位の偏在（最大3.9万コイン）を実測せずに単価だけ決めると1名による初日買い占め事故が起きるため、1日/週あたりの購入個数上限が必須。
  2. コイン消費システムの設計時は「平均残高」ではなく「アクティブ層中央値（2,800・週収181）」と「上位10%（7,367〜39,692）」の二極を分けて、入口価格とやり込み吸収口（+7〜+10強化）を分離すると初中級者も萎えない。
  3. 別セッションで策定された仕様書がリモートのみにある場合は、`git fetch` ＋ `git show origin/master:<path>` で未コミット変更を壊さずに内容を先に照合できる。
- `[要検証]`: 12/24仕様書 Phase 1（DB 4テーブル＋冪等決済RPC＋`/compare` 最小プロトタイプ）の着手タイミングと実装承認。

### ✂️ 【ktm_bot 案内・通知3箇所】ウェルカムパネル・未登録案内・合同卓DMを最低限＆改行重視へ刷新

- **背景**: 個別案内初回メッセージのスリム化に続き、メンバーが目にする主要Bot通知3箇所（サーバー入口ウェルカムパネル、未登録者が募集ボタンを押した時の案内、合同卓の繰り上げ／見送りDM）も「読む気を削がない分量・改行で見やすい構成」へ統一（コミット `11635e68`）。
- **変更ファイル**:
  1. [`03_SYSTEMS/ktm_bot/src/ui/embeds.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/ui/embeds.js): `getWelcomeContent()` から冒頭のポエムや冗長な細則を削り、最初の手順3つ・週末カスタム（土日＋内部MMR 1450帯分け・繰り上げ初期設定）・お約束・下部ボタン誘導の約230文字へ圧縮（定数参照維持）。
  2. [`03_SYSTEMS/ktm_bot/src/handlers/buttons/recruitCard.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/buttons/recruitCard.js): `sendOnboardingIfNeeded()` を未登録時（`#自己紹介` 一本化）とレーン未設定時（`/lane` またはマイページ）の2分岐へ整理し、迷わない3〜4行構成へ短縮。
  3. [`03_SYSTEMS/ktm_bot/src/handlers/jobs/_eventNotify/combinedDmNotifier.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/jobs/_eventNotify/combinedDmNotifier.js): 繰り上げ／見送りDMを「1行目で結論＋空行＋箇条書き2行」へ刷新し、旧表記「上の帯NG」を定数参照の「自分の帯のみ」へ統一。
  4. [`03_SYSTEMS/ktm_bot/_tests_v3/welcomeContent.test.mjs`](file:///d:/my_work/03_SYSTEMS/ktm_bot/_tests_v3/welcomeContent.test.mjs) ＆ [`combinedProtection.test.mjs`](file:///d:/my_work/03_SYSTEMS/ktm_bot/_tests_v3/combinedProtection.test.mjs): 新文面に合わせてテスト更新。
- **検証結果**:
  - `ktm_bot`: `welcomeContent.test.mjs` パス、`combinedProtection.test.mjs` 全5件パス。
  - `04_PORTAL`: `copyConsistency.test.ts` **2 / 2 パス**（禁止表現ゼロ・定数追随OK）。
- **再利用可能な3行ナレッジ**:
  1. Discord Embed では `###` 見出しより `**太字見出し**` ＋短い1行箇条書きのほうがスマホでの縦スクロール負荷が半分以下に減る。
  2. ウェルカム案内は「情緒的キャッチコピー」を削る代わりに「MMR帯分け・繰り上げ初期設定」など実務で必要な1行を残すと、短さと安心感を両立できる。
  3. 未登録者への督促案内は複数手段を並べるより「未登録なら自己紹介だけ／登録済みならレーン設定だけ」と状態別に1本道にしたほうが完了率が上がる。

### 🩺 【毎朝の健康診断 異常完全解消】分解済み親記事の無限再統合ループ遮断 ＆ `VACUUM FULL` で -87.5MB 回収（全14項目 ✅ 異常なし）

- **背景**: 2026-12-29 06:26 JST の健康診断（Issue `#61`）および 07:19 JST の `KTM Cloud Worker` で検出された異常（`dict-sync` 60秒タイムアウト、承認済み未統合記事 145→148件、DB容量 389MB/500MB・上限到達まで約26日）を実測調査し、根本原因を修正・本番検証まで完了。
- **実測で判明した真因**:
  1. 未統合扱いだった **148件中148件（100%）が分解・置換済みの親記事（`__DECOMPOSED__`・`__SUPERSEDED__` タグ付き）** で、純粋な未統合記事は **0件**。`integrate/route.ts` と `production_health_report.py` の2箇所でこれらタグの除外が漏れており、最大11体分のチャンピオン名を持つ親記事を3時間おきに再統合し続けて60秒タイムアウトとDB肥大を引き起こしていた。
  2. `matchup_sentinel`（物理 81.5MB / 実データ 36.1MB）と `knowledge_revisions`（物理 78.9MB / 実データ 50.5MB）に大量のデッドTOAST領域が滞留しており、`VACUUM_TARGET_TABLES` に最大の肥大源である `public.matchup_sentinel` が入っていなかった。
  3. 今朝 FAIL だった `CI（型・lint・テスト）` は 10:11 JST 以降の直近実行で既に `success` 復旧済み。
- **変更・作成ファイル一覧**（コミット `214f480e`）:
  1. [`05_PILOT/src/lib/knowledgeIntegrate.ts`](file:///d:/my_work/05_PILOT/src/lib/knowledgeIntegrate.ts) ＆ [`05_PILOT/src/app/api/knowledge/integrate/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/knowledge/integrate/route.ts): `INTEGRATE_EXCLUDED_TAGS` と `buildIntegrateBatchTagFilter()` を導入し、`__DECOMPOSED__`・`__SUPERSEDED__` をバッチ対象から除外。
  2. [`05_PILOT/src/lib/__tests__/knowledgeIntegrateFilter.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/knowledgeIntegrateFilter.test.ts)（新設）: PostgREST 除外フィルタの単体テスト追加。
  3. [`scripts/production_health_report.py`](file:///d:/my_work/scripts/production_health_report.py) ＆ [`scripts/tests/test_health_report_db_size.py`](file:///d:/my_work/scripts/tests/test_health_report_db_size.py): `check_integration_backlog()` に `__MERGED__`・`__DECOMPOSED__`・`__SUPERSEDED__` 除外を追加、`VACUUM_TARGET_TABLES` に `public.matchup_sentinel` を追加、単体テスト追加。
- **検証・本番実測結果**:
  - `05_PILOT`: `npx tsc --noEmit` 通過、`npm test` **400 / 400 パス（fail 0）**、`npm run build` 成功（30/30ページ・Zero Egress 0MB）、`npm run check:shared` 36ファイル一致。
  - Python: `py_compile` 通過、`unittest` **12 / 12 パス**。
  - 本番 `KTM Cloud Worker (dict-sync)`（Run `52447556555`）: **5秒で成功**（タイムアウト完全解消）。
  - 本番 `Daily Health Report (vacuum=true)`（Run `52447610942`）:
    - `VACUUM FULL`: `239.5MB → 152.0MB`（**-87.5MB 回収**／`matchup_sentinel` 81.5→38.2MB, `knowledge_revisions` 78.9→55.3MB, `champion_build_samples` 65.8→48.7MB）。
    - **DB容量**: `389MB (78%)` → **`302MB / 500MB（60% / 前日比 -85.9MB / 増加ペース -2.0MB/日）`**。
    - **辞典への統合**: **`未統合の承認済み記事 0件（同期完了）`**。
    - **定期ワークフロー（16本）**: **`直近の実行はすべて成功`**。
    - Discord `#エラーログ` 送信結果: **`🩺 毎朝の健康診断: ✅ 異常なし`**（全14項目 ✅ OK）。
- **再利用可能な3行ナレッジ**:
  1. 記事分解（`__DECOMPOSED__`・`__SUPERSEDED__`）を導入した場合、レビュー系だけでなく「下流バッチ（辞典統合）」と「監視クエリ（健康診断）」の除外タグ定数も同時に揃えないと無限リトライと誤警報の温床になる。
  2. 長文テキストを頻繁に UPDATE するテーブル（`matchup_sentinel` 等）はテーブル本体より TOAST 領域が数倍に膨らむため、`pg_total_relation_size` と `sum(pg_column_size(t.*))` の差分で物理肥大を実測すると `VACUUM FULL` の対象漏れを一発で特定できる。
  3. 健康診断を全項目グリーンへ復旧するときは、「コード反映（Vercel READY）→ 失敗していた定期WFの再実行（`dict-sync`）→ 健康診断（`vacuum=true`）」の順で実行すると、その場で全項目の正常化と `#エラーログ` 通知まで一気通貫で証明できる。

### ✂️ 【04_PORTAL 個別案内】サーバー参加時の初回歓迎メッセージを最低限3ブロックへスリム化

- **背景**: 自己紹介完了時に自動作成される個別案内チャンネルの初回チャットが最大14行・約550文字（内部MMR 1450・繰り上げ設定・合同卓・対面保護・ロール一覧等を含む）と長大で、初参加者が読む気を失う状態だったため、読みやすさ最優先の最低限構成へ刷新。
- **変更ファイル**:
  1. [`04_PORTAL/src/lib/onboardingProcessor.ts`](file:///d:/my_work/04_PORTAL/src/lib/onboardingProcessor.ts): `buildOnboardingWelcomeText()` を「挨拶／登録内容（ID・ランク・レーン・NG有無）／次やること（募集ボタン＋下部ボタン誘導＋質問先）」の約200文字・3ブロック構成へ簡潔化（ランク帯による長文差し込み・ロール一覧・重複リンクを撤去）。
  2. [`04_PORTAL/src/lib/__tests__/onboardingParse.test.ts`](file:///d:/my_work/04_PORTAL/src/lib/__tests__/onboardingParse.test.ts): 新構成（350文字以内・NG未設定/サブなし時の余計な表記抑止・専門用語非混入）の単体テストへ更新。
- **決定事項・捨てた案**:
  - 帯分け（MMR 1450）・繰り上げ・対面保護などの細則を初回チャットに残す案 → 下部ボタン（マイページ／初心者・機能ガイド）に集約済みのため撤去し、初回は「まずカスタムに参加できること」だけに集中させた。
- **検証結果**:
  - `04_PORTAL`: `npx tsc --noEmit` 通過、`npm test` **278 / 278 パス（fail 0）**。
- **再利用可能な3行ナレッジ**:
  1. 初回オンボーディング文面は「下部ボタン（マイページ／ガイド）で読める細則」を本文に重複させないだけで6割以上スリム化でき、スマホ1画面に収まる。
  2. 任意の項目（NGレーン・サブレーン）が未設定のときは「なし（変更は〜）」と書くのではなく表示自体を省くほうがノイズが減り読みやすい。
  3. `copyConsistency.test.ts` が `onboardingProcessor.ts` を禁止表現チェック対象に含めているため、文面刷新後も全テスト実行で一貫性を機械担保できる。

### 🛠️ 【04_PORTAL 管理画面】未処理自己紹介の手動オンボーディング実行（LoL ID 補完）を追加

- **背景**: `#📝自己紹介` で `#タグ` 忘れや入力形式崩れにより自動オンボーディングが止まった際、本人の編集を待たずに運営側だけで管理画面（`/ktm-admin`「個別案内」タブ）から正しい `名前#タグ` を補完し、名簿登録・ロール付与・個別案内チャンネル作成・元投稿へ `✅` 付与まで既存パイプラインのまま一発実行できるようにした。
- **変更・作成ファイル一覧**:
  1. [`04_PORTAL/src/lib/onboardingProcessor.ts`](file:///d:/my_work/04_PORTAL/src/lib/onboardingProcessor.ts): `parseRiotIdOverride()`・`parseIntroMessage(content, ignOverride?)`・`processIntroMessageById()` を追加。元メッセージ本文の希望レーン・NGレーン・自己申告ランクを維持したまま Riot ID のみ運営補完可能に拡張。
  2. [`04_PORTAL/src/app/api/onboarding/process-intro/route.ts`](file:///d:/my_work/04_PORTAL/src/app/api/onboarding/process-intro/route.ts): `GET` プレビューへ本文・表示名を追加、`POST` に単発 `messageId`＋`ignOverride` ルートを追加（管理者セッション検証済み・`after()` で MMR リビルド実行）。
  3. [`04_PORTAL/src/app/ktm-admin/_admin/ManualIntroOnboardingCard.tsx`](file:///d:/my_work/04_PORTAL/src/app/ktm-admin/_admin/ManualIntroOnboardingCard.tsx)（新設）＆ [`OnboardingChannelsPanel.tsx`](file:///d:/my_work/04_PORTAL/src/app/ktm-admin/OnboardingChannelsPanel.tsx): 「個別案内」タブ上部へ未処理自己紹介一覧＋LoL ID補完入力＋ワンクリック実行パネルを組み込み。
  4. [`04_PORTAL/src/lib/__tests__/onboardingParse.test.ts`](file:///d:/my_work/04_PORTAL/src/lib/__tests__/onboardingParse.test.ts): `#タグ` 欠損本文への `ignOverride` 補完・全角 `＃` 正規化・不正形式拒否の単体テストを追加。
- **検証結果**:
  - `04_PORTAL`: `npx tsc --noEmit` 通過、`npm test` **278 / 278 パス（fail 0）**、`npm run build` 成功（59/59ページ生成）、`.next/static/chunks/*.js` の `supabaseAdmin` 混入 **0件**。
- **再利用可能な3行ナレッジ**:
  1. 既存の `parseIntroMessage()` に任意の `ignOverride` 引数を足すだけで、レーン・NG・自己申告ランク抽出やロール付与・個別部屋作成・`✅` 付与の既存パイプラインを100%再利用できる。
  2. 管理画面から直接 `/api/onboarding/process-intro` を呼ぶ際も、既存の `authorizeRequest()`（`verifyAdminSession` 含む）が入口を保護しているため二重実装せずに安全性を保てる。
  3. 1,100行超の `OnboardingChannelsPanel.tsx` に直接フォームを書かず `_admin/ManualIntroOnboardingCard.tsx` へ分離することで、モノリス化と `supabaseAdmin` バンドル混入の両方を防げる。

### 🚀 【Sovereign HUD v3.0 常駐切替】`sovereign_supervisor.py` の自動起動を旧 PyQt6 から WebView2 v3.0（`--stealth`）へ移行

- **背景**: Sovereign HUD v3.0（WebView2 透過・マウス貫通・説明付きON/OFFカスタマイズ）の実機味見が完了したため、統合スーパバイザーの自動起動対象を旧 PyQt6（`run_overlay.py --stealth`）から WebView2 v3.0（`run_webview_hud.py --stealth`）へ正式切替。
- **変更ファイル一覧**:
  1. [`03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.py):
     - `--stealth` オプションと純粋関数 `compute_stealth_transition()` を追加（普段のPC作業中は完全非表示で待機 → 試合開始検知で自動最前面＋マウス貫通表示 → 試合終了5回連続未検出で自動格納。試合外でも `F8` でいつでも手動表示/非表示可能）。
     - `pythonw.exe`（`sys.stdout is None`）および Windows cp932 ロケールでの `print()` クラッシュ防止ガードを追加。
  2. [`scripts/sovereign_supervisor.py`](file:///d:/my_work/scripts/sovereign_supervisor.py):
     - 3番目の管理対象を `HUD Overlay (Sovereign HUD v3.0)`（`run_webview_hud.py --stealth`）へ切り替え。
- **検証結果**:
  - `py_compile` 通過、ステルス状態遷移境界値テスト（6ケース：`STEALTH_TRANSITION_TESTS_OK`）通過。
  - `sovereign_supervisor.py` を新コードで再起動（PID `2872`）し、`run_webview_hud.py --stealth`（PID `24056`）および `ktm_match_watcher.mjs`（PID `16288`）の常駐稼働を `logs/supervisor.log` とプロセス一覧で実測確認。
- **再利用可能な3行ナレッジ**:
  1. WebView2 透過HUDをスーパバイザー常駐にする際は、`--stealth` で初期 `SW_HIDE` にしておかないと普段のPC作業中も待機ピルが画面上端に出続けて邪魔になる。
  2. ステルス自動表示の判定を「前回まで非試合中 → 試合開始」のエッジ遷移にすると、試合中にユーザーが手動 `F8` で隠した直後に1秒ポーリングで勝手に再表示されてしまう事故を防げる。
  3. PowerShell で自前の常駐プロセスを停止する際、`CommandLine -match` にスクリプト名を使うと自分の PowerShell 自身も一致するため `$_.ProcessId -ne $PID` の除外が必須。

### 🎛️ 【Sovereign HUD v3.0】表示項目の説明付きON/OFFカスタマイズ設定パネル実装

- **背景**: Sovereign HUD v3.0（WebView2 透過HUD・スッキリ表示/ぜんぶ表示）において、各HUD要素が何の表示かを1行説明で見ながら個別に ON/OFF 選択・保存し、戦闘中の視界ノイズを好みに合わせて即調整できるカスタマイズ機能を追加。
- **変更・作成ファイル一覧**:
  1. [`05_PILOT/src/lib/overlayHudPrefs.ts`](file:///d:/my_work/05_PILOT/src/lib/overlayHudPrefs.ts)（新設）: 設定スキーマ（起動デフォルトモード＋スッキリ表示14項目＋ぜんぶ表示7項目＝計21トグル）、各要素の1行説明カタログ（SSoT）、戦闘集中プリセット、`localStorage` 永続化・破損JSON耐性、`resolveInitialFocusMode()` / `filterMinimalHudByPrefs()` 純粋関数。
  2. [`05_PILOT/src/app/overlay/_overlay/HudCustomizePanel.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/HudCustomizePanel.tsx)（新設）: 待機画面用の埋め込みパネル（`embedded`）と、試合中HUD／ネイティブ待機ピルの歯車ボタンから開閉するポップオーバー（`popover`、Esc閉じ・即時保存フィードバック付き）の共通コンポーネント。
  3. [`05_PILOT/src/app/overlay/_overlay/MinimalFocusHud.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/MinimalFocusHud.tsx): `filterMinimalHudByPrefs()` 適用によるチャンプ/KDA・ゴールド・マイクロバー3本・短バッジ6種・自動展開カード3種の個別ON/OFF反映、上端バー右端へ歯車ボタン追加。
  4. [`05_PILOT/src/app/overlay/page.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/page.tsx): 初期ロード時の `defaultMode` 反映、待機画面（通常＆ネイティブピル）と試合中（Focus/Full両方）への設定UI結線、Fullモード主要7パネルの個別ON/OFF対応。
  5. [`05_PILOT/src/lib/__tests__/overlayHudPrefs.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/overlayHudPrefs.test.ts)（新設）: 破損JSON耐性・起動モード境界値・個別OFFフィルタ・全項目の説明整合性テスト（4件）。
- **決定事項・捨てた案**:
  - 保存先はユーザー判断で **`localStorage` のみ** を採用（`/api/pilot/settings` DB同期は今回見送り。Zero Egress・最速反映を優先し、パネル末尾にブラウザ／WebView2別保存の注記を明記）。
- **検証結果**:
  - `05_PILOT`: `npx tsc --noEmit` 通過、`npm test` **399 / 399 パス（fail 0）**、`npm run build` 成功（Zero Egress 0MB・30/30ページ生成）、`.next/static/chunks/*.js` の `supabaseAdmin` 混入 **0件**。
- **再利用可能な3行ナレッジ**:
  1. 表示ON/OFF設定のキー定義と「日本語ラベル＋1行説明」を1つのカタログ配列（SSoT）にまとめると、UI描画・全ON/OFF・テスト整合性検証のズレが構造的に起きなくなる。
  2. 透過オーバーレイのカスタマイズUIは、待機画面の `embedded` と試合中歯車ボタンの `popover` を同一コンポーネントの `variant` 切替にすると保守コストが半減する。
  3. 既存の純粋判定関数（`evaluateMinimalHudState`）を直接汚さず、後段に純粋フィルタ（`filterMinimalHudByPrefs`）を噛ませると既存テストを1行も壊さず安全にカスタマイズ層を重ねられる。
- `[要検証]`: デプロイ後に `run_webview_hud.bat --mock`（WebView2透過）で `F9` 操作モード→歯車ボタン→トグル切替が即反映され、再起動後も `localStorage` から復元されるか実機確認する。実機味見OK後に `scripts/sovereign_supervisor.py` の旧 PyQt6 → WebView2 切替を判断する。

## 📅 2026-12-28（日）

### 🧹 【年末大掃除4連発】05_PILOT 401ゼロ化・supervisor.log ローテーション実測・巨大モノリス解体 Step 3-④・ルール月次棚卸し

- **実施内容**:
  1. **`05_PILOT` 本番一括検証 ＆ `/login` 401ノイズ完全ゼロ化**:
     - `05_PILOT` 本番（`ktm-pilot.vercel.app`）を PC 1280px / スマホ 390px で一括実測し、`supabaseAdmin` クライアント混入 **0件** を確認。
     - `/login` で `GlobalNavbar` が非表示判定前に `usePilotProfile()` を呼び出し毎回 `401 /api/pilot/settings` を出していた原因を特定。[`usePilotProfile.ts`](file:///d:/my_work/05_PILOT/src/lib/usePilotProfile.ts) に `enabled` オプションを追加し、[`GlobalNavbar.tsx`](file:///d:/my_work/05_PILOT/src/components/GlobalNavbar.tsx) で `/login`・`/overlay` 時はフェッチ抑止。
  2. **`logs/supervisor.log`（81.07MB）の自動ローテーション発火確認**:
     - 旧プロセス（12/27起動）を停止し新コードで再起動。即座に `supervisor.log.1`（83,028 KB）へローテートされ、新規 `supervisor.log`（0.97 KB）で正常稼働を確認。
  3. **巨大モノリス解体 Step 3-④（計544行スリム化）**:
     - [`04_PORTAL/src/app/ktm-admin/MatchHistoryPanel.tsx`](file:///d:/my_work/04_PORTAL/src/app/ktm-admin/MatchHistoryPanel.tsx)（1,574行 → 1,185行 / -389行）：`_parts/MatchHistoryCells.tsx`（MMR内訳・ダメージバー・スペル・アイテム）および `_parts/MatchEditModal.tsx`（試合編集モーダル）へ分離。
     - [`05_PILOT/src/app/admin/review/page.tsx`](file:///d:/my_work/05_PILOT/src/app/admin/review/page.tsx)（1,609行 → 1,454行 / -155行）：`_review/ReviewBulkActionBar.tsx`（一括操作バー＆操作ガイドポップアップ）へ分離。
  4. **年末ルール月次棚卸し（`07_operational_hygiene.md` 準拠）**:
     - `GEMINI.md`（上限60行・8割48行以内クリア）および `.agent/rules/` 全14本を実測集計し、統合・`trigger` 補完候補をユーザーへ提示（勝手な削除なし）。
- **検証結果**:
  - `04_PORTAL`: `npx tsc --noEmit` 通過、`npm test` **277 / 277 パス**、`npm run build` 成功（59/59ページ）。
  - `05_PILOT`: `npx tsc --noEmit` 通過、`npm test` **395 / 395 パス**、`npm run build` 成功（Zero Egress 0MB・30/30ページ）、`/login` ローカル実測（1280px / 390px）`consoleErrorCount: 0`・`http4xx5xxCount: 0`・`overflowPx: 0`。

### 🛡️ 【04_PORTAL 3バグ根本解消＆ブラウザ自動検証】`supabaseAdmin` クライアント混入0件化・`/festival/pick` 重なり解消・`/leaderboard` 1280px幅実測完了

- **背景**: 本番ブラウザ検証で検出された3点（全画面の `[supabaseAdmin]` コンソール出力、`/festival/pick` 375pxでの戻るボタン重なり、`/leaderboard` 1280pxの総合列見切れ）のうち、コミット `84ea734c` の一次対処に残っていた「`supabaseAdmin` のクライアントバンドル混入経路（81経路・境界エッジ10箇所）」を根本遮断し、PC 1280px / スマホ 390px・375px で機械実測・目視検証を完了。
- **変更・作成ファイル一覧**:
  1. **未ログイン時 401 コンソールノイズの完全解消（3ファイル）**:
     - [`04_PORTAL/src/app/balancer/page.tsx`](file:///d:/my_work/04_PORTAL/src/app/balancer/page.tsx): `currentUser?.isAdmin` が真のときのみ `/api/auth/verify` を呼び、`TodayCustomStatsBar` へ `enabled={Boolean(currentUser)}` を渡すよう変更。
     - [`04_PORTAL/src/app/balancer/_parts/TodayCustomStatsBar.tsx`](file:///d:/my_work/04_PORTAL/src/app/balancer/_parts/TodayCustomStatsBar.tsx): `enabled` が `false`（未ログイン）のときは `/api/balancer/today-stats` をフェッチせず即座に `null` を返すようガード。
     - [`04_PORTAL/src/app/mentorship/MentorshipHubPanel.tsx`](file:///d:/my_work/04_PORTAL/src/app/mentorship/MentorshipHubPanel.tsx): `myDiscordId` 確定後（ログイン済み）のみ `/api/mentorship/matchmaker` を呼ぶよう分離。
     - 実測結果: `/balancer`・`/mentorship`（PC 1280px / スマホ 390px）すべて `consoleErrorCount: 0`・`http4xx5xxCount: 0`・`overflowPx: 0`。
  2. **クライアント安全データモジュール3本を分離新設**（サーバー側からは後方互換 re-export を維持）:
     - [`04_PORTAL/src/lib/partyRulesData.ts`](file:///d:/my_work/04_PORTAL/src/lib/partyRulesData.ts)（`PartyChaosRule`, `DEFAULT_PARTY_RULES` ← `partyRules.ts` より分離）
     - [`04_PORTAL/src/lib/sundayFestivalThemeData.ts`](file:///d:/my_work/04_PORTAL/src/lib/sundayFestivalThemeData.ts)（`SundayFestivalTheme`, `DEFAULT_SUNDAY_THEMES` ← `sundayFestivalTheme.ts` より分離）
     - [`04_PORTAL/src/lib/rankTiers.ts`](file:///d:/my_work/04_PORTAL/src/lib/rankTiers.ts)（`RANK_TIERS`, `getRankTier` ← `periodicCustomCard.ts` より分離）
  2. **クライアント側 import 遮断（10ファイル）**:
     - 値 import の3ファイル（`AramRotationPanel.tsx`, `SundayThemeModal.tsx`, `OnboardingChannelsPanel.tsx`）を上記クライアント安全モジュールへ切替。
     - 型のみ参照の7ファイル（`useFestivalStorage.ts`, `KtmSlotGame.tsx`, `MentorshipCard.tsx`, `MentorshipHubPanel.tsx`, `MentorshipProfileModal.tsx`, `MentorshipRequestModal.tsx`, `SecretMatchmakerModal.tsx`）を `import type` へ統一。
- **検証結果**:
  - 依存グラフ解析: クライアント → `supabaseAdmin.ts` 到達経路 **81件 → 0件**。
  - `04_PORTAL`: `npx tsc --noEmit` 通過、`npm test` **277 / 277 パス（fail 0）**、`npm run build` 成功（59/59ページ生成）、`.next/static/chunks/*.js` 内 `supabaseAdmin` 検出数 **0件**。
  - ブラウザ自動検証（ローカル本番サーバー `next start` / Playwright）:
    - 全検証画面（`/`, `/festival/pick`, `/leaderboard?tab=winrate`, `/balancer`, `/casino`, `/mentorship`）で `[supabaseAdmin]` エラー **0件**・ページ例外 **0件**・5xx **0件**・横はみ出し **0px**。
    - `/festival/pick`（375px / 390px / 1280px）: フローティング戻るボタン **0件**・サブナビ重なり **なし**。
    - `/leaderboard?tab=winrate`（1280px）: テーブル幅 `878px / 878px`・横スクロール **0px**・右端「総合勝率」列見切れ **0px**（390pxはカード表示で横はみ出し 0px）。
- **再利用可能な3行ナレッジ**:
  1. `supabaseAdmin` のようなサーバー専用クライアントを import する `lib/*.ts` にフロント共有の定数（`DEFAULT_*`）や純粋関数を同居させると、クライアントコンポーネントからの1行の値 import でサーバーモジュール全体がバンドルへ引きずり込まれる。
  2. APIルート（`route.ts`）から型だけ借りる場合でも `import type` を付けないと依存グラフにサーバー側が混入するため、型専用 import の徹底が不可欠。
  3. ビルド後の `.next/static/chunks/*.js` に対する文字列検査（`HITS=0`）を完了条件に含めると、バンドル混入の再発を機械的に100%防げる。

### 📚 【運用・ナレッジ統合】X投稿15件トリアージ ＆ デジタル庁DS-930等のS級知見をガイド統合

- **背景**: ユーザー共有の X 投稿15件（Antigravity / Claude Code / Skills / デザイン / デジタル庁 DS-930）を全件取得・精査し、既存導入済み・重複・一括導入リスクを除外した上でS級エッセンスのみを抽出した。
- **更新ファイル**:
  1. [`02_FACTORY/03_ASSETS/muse_autonomous_loop_and_audit_guide.md`](file:///d:/my_work/02_FACTORY/03_ASSETS/muse_autonomous_loop_and_audit_guide.md): 第6章（DS-930の「同じ直し方2回失敗で巻き戻し」・強調指示NG＆権限物理ロック・Microsoft Skills由来の仮想読者モニター/元資料照合・思考フレーム指定）を追記。
  2. [`02_FACTORY/03_ASSETS/antigravity_parallel_and_remote_guide.md`](file:///d:/my_work/02_FACTORY/03_ASSETS/antigravity_parallel_and_remote_guide.md): 第6章（Antigravityスマホ起点運用・DS-930停止ルール・厳選デザイン参照 `Departure Mono`/`Flexoki`/`langextract`）を追記。
- **捨てた案**:
  - X投稿で紹介された 20〜3,900個の外部 `SKILL.md` 集を一括インストールする案 → `07_operational_hygiene.md` の8割運転原則に反しコンテキスト汚染・サプライチェーンリスクが高いため不採用。エッセンスのみ統合。
- `[要検証]`: 次回みゅーさんとのセッションで `muse_autonomous_loop_and_audit_guide.md` 第6章（特に DS-930 の2回失敗停止ルールと `.claude/settings.json` 物理ロック）の取り込み可否を相談する。

### 🧱 【巨大モノリス解体 Step 3-③】`ktm_bot/eventNotify.js`（1,646行）＆ `04_PORTAL/MentorshipHubPanel.tsx`（2,078行）の非破壊分割

- **背景**: BotとPortalでそれぞれ最大の保守ボトルネックになっていた2ファイルを、挙動・export・UIを一切変えずに責務別モジュールへ分割。
- **変更・作成ファイル一覧**:
  1. **`03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js`**（1,646行 → 1,014行、全29 exportを後方互換 `re-export` 維持）:
     - [`_eventNotify/checkDecisions.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/jobs/_eventNotify/checkDecisions.js)（330行）：開催判定・ヘルプ募集・代替メニュー変換の純粋関数群
     - [`_eventNotify/combinedDmNotifier.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/jobs/_eventNotify/combinedDmNotifier.js)（370行）：合同卓 昇格・除外・フォローアップDM送信群
  2. **`04_PORTAL/src/app/mentorship/MentorshipHubPanel.tsx`**（2,078行 → 1,652行）:
     - [`_components/ProposalInboxBanner.tsx`](file:///d:/my_work/04_PORTAL/src/app/mentorship/_components/ProposalInboxBanner.tsx)：お見合い便バナー＆候補カードリスト
     - [`_components/RecommendedBuddiesSection.tsx`](file:///d:/my_work/04_PORTAL/src/app/mentorship/_components/RecommendedBuddiesSection.tsx)：AI相性マッチング・おすすめバディセクション
     - [`_components/MentorshipConfirmModals.tsx`](file:///d:/my_work/04_PORTAL/src/app/mentorship/_components/MentorshipConfirmModals.tsx)：先輩引き受け・円満解散・承諾/延長の3確認モーダル
- **検証結果**:
  - `ktm_bot`: `combinedProtection.test.mjs` 等 関連テスト **5 / 5 パス（fail 0）**、ESM export 29件確認。
  - `04_PORTAL`: `npx tsc --noEmit` 通過、`npm test` **277 / 277 パス（fail 0）**、`npm run build` 成功（59/59ページ生成）。
- **再利用可能な3行ナレッジ**:
  1. Bot の巨大ハンドラを分割する際は、元ファイルから全関数を `re-export` することで既存の呼び出し元・テストを1行も書き換えずに完全後方互換を保てる。
  2. 大型UIコンポーネントの分割は「独立したモーダル群」「条件表示バナー」「独立セクション」から切り出すと、state の持ち上げコスト最小で一気に400行以上スリム化できる。
  3. JSファイル分割時は、実行時 `ReferenceError` を防ぐためテストで実際に全分岐を踏みつつ import 漏れを機械検証することが必須。

### 🧱 【巨大モノリス解体 Step 3-②】`05_PILOT` `api/knowledge/review/route.ts`（2,217行 → 34行＋責務別5モジュールへ非破壊分割）

- **背景**: リポジトリ内APIで最大の `api/knowledge/review/route.ts`（2,217行）に `GET` 一覧取得と13種の `POST` アクションが混在していた保守ボトルネックを、挙動を1ミリも変えずに責務別ハンドラへ分割。
- **変更・作成ファイル一覧**:
  1. [`route.ts`](file:///d:/my_work/05_PILOT/src/app/api/knowledge/review/route.ts): **2,217行 → 34行** の薄いディスパッチャへスリム化。
  2. [`_handlers/reviewHelpers.ts`](file:///d:/my_work/05_PILOT/src/app/api/knowledge/review/_handlers/reviewHelpers.ts)（83行）: 共通定数・Zero Egressキャッシュ（`reviewCache` / `invalidateReviewCache`）・再解析進行中ID/除外判定ヘルパー。
  3. [`_handlers/getReviewBacklog.ts`](file:///d:/my_work/05_PILOT/src/app/api/knowledge/review/_handlers/getReviewBacklog.ts)（612行）: `GET` 承認待ち一覧・フィルタ・ソート・キャッシュ制御。
  4. [`_handlers/decomposeActions.ts`](file:///d:/my_work/05_PILOT/src/app/api/knowledge/review/_handlers/decomposeActions.ts)（464行）: 分解系4アクション（`decompose_preview` / `decompose_save` / `decompose_auto` / `auto_decompose`）。
  5. [`_handlers/autoBatchActions.ts`](file:///d:/my_work/05_PILOT/src/app/api/knowledge/review/_handlers/autoBatchActions.ts)（614行）: 自動承認・アーカイブ系4アクション（`rollback_auto` / `auto_pass` / `auto_archive` / `restore_archive`）。
  6. [`_handlers/singleReviewActions.ts`](file:///d:/my_work/05_PILOT/src/app/api/knowledge/review/_handlers/singleReviewActions.ts)（569行）: 個別審査・再解析・却下・承認本体（`preview` / `reanalyze` / `discard_reanalysis` / `reject` / `approve`）。
- **検証結果**:
  - `05_PILOT`: `npx tsc --noEmit` 通過、`npm test` **395 / 395 パス（fail 0）**、`npm run build` 成功（Zero Egress 0MB、30/30ページ生成）。
- **再利用可能な3行ナレッジ**:
  1. Next.js の巨大 `route.ts` を `_handlers/` へ切り出す際、Supabaseクライアント引数を `any` ではなく `NonNullable<typeof supabase>` で渡すと型推論が完全に維持される。
  2. インメモリキャッシュをモジュール内 `let` 変数から共有オブジェクト（`reviewCache`）へ昇格させるだけで、`GET` と `POST` 各アクションを安全に別ファイル化できる。
  3. 行範囲を厳密に特定してスクリプトで決定論的に切り出すことで、2,000行超のAPIでも手作業コピペ由来のデグレをゼロに抑えられる。

### 🎯 【Sovereign HUD v3.0 引き算UI】F1周辺視野マイクロバー × WeakAuras条件発火短バッジ × LCKコンテクスト展開

- **背景**: `?native=1` 透過オーバーレイ起動時にも通常ブラウザと同じ左右パネル・複数行バナーが常時表示され、戦闘中の視界ノイズになっていた課題を解決。既存のフル表示モードを非破壊維持したまま、戦闘中の画面占有を極限まで削る「フォーカス（引き算）モード」を実装。
- **変更・作成ファイル一覧**:
  1. [`05_PILOT/src/lib/overlayNativeBridge.ts`](file:///d:/my_work/05_PILOT/src/lib/overlayNativeBridge.ts): 純粋関数 `evaluateMinimalHudState()` を新設（F1式3マイクロバー：CS/視界/デス、WeakAuras式条件発火短バッジ：`BUY`/`PINK 0/1`/`黄→赤`/`視界停滞`/`🐉`/`👾`、LCK式状態・時間ゲート展開：`shop`・`objective`・`opening`・`none`）。
  2. [`05_PILOT/src/app/overlay/_overlay/MinimalFocusHud.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/_overlay/MinimalFocusHud.tsx): 引き算UI専用コンポーネントを独立ファイルへ分離（`overlay/page.tsx` の肥大化防止）。
  3. [`05_PILOT/src/app/overlay/page.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/page.tsx): `?native=1` 起動時はデフォルトで引き算モード、`[F]` キー／ボタンでいつでもフル表示と相互切替できるよう結線。
  4. [`05_PILOT/src/lib/__tests__/overlayNativeBridge.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/overlayNativeBridge.test.ts): 開幕90秒境界・通常戦闘中完全格納（`activeDrawer='none'`）・オブジェクト60秒前境界・買い物優先展開＆4バッジ同時発火の境界値テストを追加。
- **検証結果**:
  - `05_PILOT`: `npx tsc --noEmit` 通過、`npm test` **395 / 395 パス（fail 0）**、`npm run build` 成功（Zero Egress 0MB、30/30ページ生成）。
- **再利用可能な3行ナレッジ**:
  1. 戦闘中HUDは「常時表示する極細テレメトリ」と「条件成立時だけ1枚出るコンテクストカード」を純粋関数（`activeDrawer`）で分離すると、視覚ノイズ管理と境界値テストが劇的に楽になる。
  2. 大規模な `page.tsx` に新モードを足す際は、専用サブコンポーネント（`_overlay/MinimalFocusHud.tsx`）へ切り出すことで、既存UIを壊さずモノリス化も防げる。
  3. `?native=1` デフォルトON＋`[F]` キートグルにすることで、透過シェル利用時は即座にノイズレス、通常ブラウザ確認時はフル表示と使い分けられる。
- `[要検証]`: `run_webview_hud.bat`（`--mock` または実戦）で、通常戦闘中に上端1行＋マイクロバー3本だけになり、開幕90秒・デス/1300G・ドラゴン60秒前のみカードが自動展開されるか実機確認する。

### ✂️ 【全プロジェクト横断リサーチ Step 2】04_PORTAL 不要API 6本撤去・ルート16.8MB PDF/旧文書退避・v2_CORE残骸整理

- **背景**: Step 1（12.48GB削除・DAILY_LOG分割・AUTOMATION_MAP同期）に続き、裏取りで誤爆リスクゼロを確認した `04_PORTAL` 残骸API・ルート直下の肥大PDF/旧文書・`v2_CORE` 廃止資産を整理。
- **変更・実施内容**:
  1. **`04_PORTAL` 不要API 6本削除（計457行削減）**: `api/champions/favorite`, `api/champions/primary-roles`, `api/lol/sync-match-feedback`, `api/tasks/status`, `api/admin/health`, `api/cron/soloq-trends` および空の親ディレクトリ（`api/lol`, `api/tasks`）を削除。
  2. **ルート直下の巨大PDF・旧メモ5本を非破壊退避**: `コピー～ LOLの教科書圧縮済み.pdf`（16.8MB）、`HANDOVER_CLAUDE.md`、`CLEANUP_AUDIT.md`、`KTM_実装検討メモ.md`、`KTM_改善バックログ.md` を `99_ARCHIVE/docs_archive/`（`.gitignore`対象）へ移動し git 追跡から分離。
  3. **`03_SYSTEMS/v2_CORE` 残骸整理**: 廃止済みの `sovereign_sync.py` を `99_ARCHIVE/cleanup_20261228/` へ退避、空ディレクトリ `agents/`・`_MONETIZE/` を削除。
- **残した理由（裏取り結果）**:
  - `.github/workflows/ktm-bot-sync-oneoff.yml` は Bot パネル・説明文・突発再オープンの現役手動同期WFだったため維持。
  - `/api/auth/discord/callback`・`/api/auth/login`（廃止明示スタブ）・`/api/mentorship/reviews`（404吸収スタブ）・`/api/coach/custom` も現役・保護用途のため維持。
- **検証結果**:
  - `04_PORTAL`: `npm run build` 成功（59/59ページ生成）、`npx tsc --noEmit` 通過、`npm test` **277 / 277 パス（fail 0）**。
  - ルート: `npm run check:shared` **正本18ファイル × 2アプリ＝36ファイル一致**。
- **再利用可能な3行ナレッジ**:
  1. Next.js の API ルートを削除した直後は `.next/types/validator.ts` に旧ルート参照が残るため、`.next/types` を消してから `next build` → `tsc --noEmit` の順で検証する。
  2. ワークフロー名に `oneoff` と付いていても現役の手動運用ユーティリティであることがあるため、削除前に必ず中身を1行目から裏取りする。
  3. 退避先を `.gitignore` 済みの `99_ARCHIVE/` にすると、ローカルに原本を100%残したまま git 追跡とリポジトリ肥大だけを安全に引き算できる。

### 🧹 【全プロジェクト横断リサーチ ＆ Step 1 即効ダイエット】12.48GB 解放・DAILY_LOG 97.5% 軽量化・AUTOMATION_MAP 実態同期

- **背景**: 全プロジェクト（`04_PORTAL` / `05_PILOT` / `03_SYSTEMS` / GitHub Actions 27本 / 運用基盤）を横断して改善点・引き算ポイントを実測調査し、見送り決定の固定化と最優先の Step 1（即効ダイエット）を実施。
- **変更・実施内容**:
  1. **見送り決定の固定化**（[`DECISIONS_DEFERRED.md`](file:///d:/my_work/.agent/DECISIONS_DEFERRED.md)）: `04_PORTAL` トレカAPI 6本（`/api/cards/*`）および `05_PILOT` `champions_detail_map.json`（50.57MB）はユーザー判断により「現状維持（残す）」として記録。
  2. **ローカル一時ゴミ3フォルダ削除（合計 12,480.29 MB 解放）**: `scratch/whisper_temp/`（11,481.55 MB）、`scripts/matches/`（520.44 MB）、`99_ARCHIVE/scratch/temp_audio/`（478.30 MB）を削除し存在ゼロを確認。
  3. **ログ自動ローテーション導入**（[`scripts/sovereign_supervisor.py`](file:///d:/my_work/scripts/sovereign_supervisor.py)）: `MAX_LOG_BYTES = 5MB` の `_rotate_log_if_needed()` を実装（`py_compile` および一時ファイル単体テスト `ROTATION_TEST_OK` 合格）。
  4. **DAILY_LOG 非破壊アーカイブ分割**: 33,084行（3.69 MB）のうち2026-12-23以前の32,606行を [`logs_archive/DAILY_LOG_archive_2026_until_1223.md`](file:///d:/my_work/02_FACTORY/logs_archive/DAILY_LOG_archive_2026_until_1223.md) へ1行の欠損なく退避（行数一致 `478 + 32606 == 33084` 検証済）。現行 `DAILY_LOG.md` を **93.2 KB（97.5%削減）** へ軽量化。
  5. **AUTOMATION_MAP 実態同期**（[`02_FACTORY/AUTOMATION_MAP.md`](file:///d:/my_work/02_FACTORY/AUTOMATION_MAP.md)）: 9/30時点の陳腐化マップを、現行の GitHub Actions 27本（定期16・Push3・手動8）、Vercel Cron空化、Cloudflare Worker 5分統合Cron、統合スーパバイザーの実態へ全面更新。
- **再利用可能な3行ナレッジ**:
  1. セッション開始時に自動読込する `DAILY_LOG.md` が数MBまで膨らむとコンテキスト効率が落ちるため、月次で `logs_archive/` へ非破壊退避して直近分のみに保つのが有効。
  2. `sovereign_supervisor.py` のように `open(..., "a")` で常駐追記するログは、必ずサイズ上限ローテーションを入れないと数十〜数百MBへ肥大し続ける。
  3. 自動化マップは手動運用だと数ヶ月で実態と乖離するため、PowerShell/Python でワークフロー定義から機械抽出して再検証できるコマンドを冒頭に添えておくと保守が壊れない。
- `[要検証]`: 次回 `sovereign_supervisor.py` 再起動時に `logs/supervisor.log`（現在79MB）が `.1` へローテートされて新規軽量ログへ切り替わるか確認する。
- `[継続ウォッチ]`: 残る引き算候補（`04_PORTAL` 参照ゼロAPI 9本、ワンオフWF `ktm-bot-sync-oneoff.yml`、ルート直下の16.8MB PDF・旧メモ群、HUD v3.0実機味見後のPyQt6撤去）。

### 🎬 【05_PILOT MVP】再生時刻付きミス集［大］（設計書先行 × 二段構え決定論的照合 × 評価ログ連動）

- **背景**: 自分の実戦死亡シーン（`coach_analyses.death_timeline` および単発試合 `VodReviewPointsCard`）と、ライブラリ動画の同状況解説箇所（再生時刻 `?t=` リンク）を対にして振り返り効率を高める MVP を設計書先行で構築。本番DB実測（`knowledge_cards` 9件・2体のみ / `personal_knowledge` 時刻リンク付き 1,306件 / `coach_analyses` `death_timeline` 付き 138件 / `knowledge_card_feedback` 0件）に基づき、LLM追加コスト0の二段構え照合を採用した。
- **変更・作成ファイル一覧**:
  1. [`05_PILOT/docs/PILOT_DESIGN.md`](file:///d:/my_work/05_PILOT/docs/PILOT_DESIGN.md): 「3.7 再生時刻付きミス集（MVP）」および「5.2 `/api/coach/mistake-clips`」を先行追記。
  2. [`05_PILOT/src/lib/mistakeClips.ts`](file:///d:/my_work/05_PILOT/src/lib/mistakeClips.ts) ＋ [`mistakeClips.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/mistakeClips.test.ts): 悪質デス優先抽出（孤立・序盤・連続・不利状況）、Markdown時刻リンク抽出（5秒未満・メタ行除外）、`knowledge_cards` 優先→`personal_knowledge` 補完の二段構え照合（閾値未満0件非表示）、`VodReviewPoint` 変換の純粋関数＆単体テスト。
  3. [`05_PILOT/src/app/api/coach/mistake-clips/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/coach/mistake-clips/route.ts): 横断ミス集モード（`?summoner=&limit=`）と単発VOD連動モード（`?mode=vod&champion=&role=`）を1本に統合（5分メモリキャッシュで Supabase Egress 抑制）。
  4. [`05_PILOT/src/app/coach/MistakeClipsCard.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/MistakeClipsCard.tsx) ＋ [`PostGameTab.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/PostGameTab.tsx): 試合後タブに横断ミス集カードを新設（初期5件＋もっと見る、状況フィルタ、`Knowledge Card` 由来への「刺さった／既知／ズレた」評価ボタン連動、深掘りジャンプ）。
  5. [`05_PILOT/src/app/coach/VodReviewPointsCard.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/VodReviewPointsCard.tsx) ＋ [`PostGameDeepAnalyticsDashboard.tsx`](file:///d:/my_work/05_PILOT/src/app/coach/PostGameDeepAnalyticsDashboard.tsx): 単発試合のVOD検証ポイント各行下に同状況の解説動画時刻リンク（最大2件）＋評価ボタンを連動。
- **捨てた案**:
  - `knowledge_cards` のみを参照する案 → 本番実測が9件・2体（Zeri / Renekton）のみのため99%の試合で0件になり実用性が立たないため不採用。`personal_knowledge` の `[▶ MM:SS]` 付き1,306件を第2補完ソースとして併用しつつソースバッジで明確に区別する方式を選択。
- **検証結果**:
  - `05_PILOT`: `npx tsc --noEmit` 通過、`npm test` **394 / 394 パス**（`mistakeClips.test.ts` 5/5含む）、`npm run build` 成功（`/api/coach/mistake-clips` 生成確認）。
- **再利用可能な3行ナレッジ**:
  1. 新機能の設計前に本番DBのテーブル別実件数（`knowledge_cards` 9件 vs `personal_knowledge` 時刻付き1,306件）を実測することで、0件空振りを防ぐ二段構え設計に即決できた。
  2. 横断画面と単発画面で照合ロジックを単一の純粋関数（`matchClipsForContext`）＋単一API（`mode=cross|vod`）に寄せると、5分メモリキャッシュも共有でき Egress と保守コストを同時に抑えられる。
  3. 既存の `POST /api/knowledge-cards/feedback` を新UIへそのまま配線することで、未蓄積（0件）だった評価ログの収集導線を増やしつつ SPEC 62 の30件到達を早められる。
- `[要検証]`: デプロイ後、`/coach?tab=postgame` の「再生時刻付きミス集」カードと単発試合VODタブで、PC幅・375pxスマホ幅の表示、YouTube `?t=` ジャンプ、および評価ボタン保存を実機確認する。
- `[継続ウォッチ]`: 今後 `knowledge_cards` が増えた際に第1優先ソースのヒット率がどう伸びるか、および `knowledge_card_feedback` が30件に到達するタイミング。
- `[発信候補]`: 「自分のLoL死亡シーンと解説動画の該当秒数をLLMコスト0で自動マッチングする仕組み」の設計ノート。

### ✨ 【Sovereign HUD v3.0】Edge WebView2 透過・マウス貫通ランチャー × React/Tailwind プロ級UI刷新

- **背景**: 現行 PyQt6 HUD の描画・CPU制約と二重管理を解消し、Windows 標準の Edge WebView2（`pywebview` 導入済みを確認）上で `05_PILOT` の React/Tailwind UI を透過・最前面・戦闘中マウス貫通（`WS_EX_TRANSPARENT`）で直接描画する次世代構成へアップグレード（将来 Tauri v2 で `.exe` 化する際も UI は1行も書き直し不要）。
- **変更・作成ファイル一覧**:
  1. [`05_PILOT/src/lib/overlayNativeBridge.ts`](file:///d:/my_work/05_PILOT/src/lib/overlayNativeBridge.ts) / [`overlayNativeBridge.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/overlayNativeBridge.test.ts): `?native=1` 判定および Zar.gg式リコール買い物・Blitz式視界/トリンケット警告の純粋関数＆境界値テスト。
  2. [`05_PILOT/src/app/overlay/page.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/page.tsx): `?native=1` 完全透過モード（極小ガラス待機ピル）、JS Bridge 受信（`window.__SOVEREIGN_RECEIVE_LIVE_DATA__` で本番URLのままローカル `127.0.0.1:2999` 描画可能）、等幅数字（`tabular-nums`）、Lucide SVG 統一、Zar.gg/Blitz 警告ピルを統合。
  3. [`03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.py) / [`run_webview_hud.bat`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/run_webview_hud.bat): WebView2 透過・最前面・Win32 マウス貫通・`F8`（表示切替）/`F9`（操作モード切替）・裏スレッド `127.0.0.1:2999` 注入ランチャー（既存 PyQt6 版は非破壊温存）。
  4. [`test_pilot_coach_bridge.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/test_pilot_coach_bridge.py) / [`PILOT_DESIGN.md`](file:///d:/my_work/05_PILOT/docs/PILOT_DESIGN.md): Win32 貫通ビット演算・LiveData 互換変換テスト追加および設計書同期。
- **検証結果**:
  - `05_PILOT`: `npx tsc --noEmit` 通過、HUD系単体テスト **7 / 7 パス**。
  - `Python`: `py_compile` 通過、`test_pilot_coach_bridge.py` **8 / 8 パス**。
- **再利用可能な3行ナレッジ**:
  - Windows には Edge WebView2 Runtime が標準搭載されているため、Rust/MSVC 環境が無くても `pywebview`＋Win32 `WS_EX_TRANSPARENT` だけで React/Tailwind 製の透過・マウス貫通HUDを即座に動かせる。
  - ローカルランチャーが裏スレッドで `127.0.0.1:2999` を取得して `evaluate_js` で本番 React ページへ注入する構成にすると、ローカルの `npm run dev` を起動し忘れても常に最新UIが動く。
  - `?native=1` モードと通常ブラウザモードを分離することで、透過シェル上では画面を塞がない極小ピル、通常ブラウザでは従来の詳細ガイド＆プレビューを両立できる。
- `[要検証]`: `run_webview_hud.bat`（または `run_webview_hud.py --mock`）を起動し、ガラス透過・最前面表示・`F8`表示切替・`F9`マウス貫通切替を実機確認する。

### 🧱 【基盤リファクタ完結】`04_PORTAL` ⇔ `05_PILOT` 共通パッケージ化 Wave 2b（`championKitTactics.ts`・`riot.ts`＋テスト1件統合）

- **背景**: 残りの純粋・外部API系ファイルを精査し、全リポジトリ再帰検索の結果 `championKitTactics.ts`（620行）が両アプリの `/api/analyzer/deep-intel` から現役参照されていることを確認（削除せず SSoT 化へ方針転換）。`riot.ts` は Pilot 最新版に Portal の `AbortSignal.timeout(10_000)` 7箇所と `prefer-const` 修正を統合し、共通パッケージ化を完結させた（累計：正本18ファイル × 2アプリ＝36ファイル同期）。
- **変更ファイル一覧**:
  1. [`packages/shared/src/lib/championKitTactics.ts`](file:///d:/my_work/packages/shared/src/lib/championKitTactics.ts): 完全一致620行を SSoT 化。
  2. [`packages/shared/src/lib/riot.ts`](file:///d:/my_work/packages/shared/src/lib/riot.ts) ＋ [`riotRateLimit.test.ts`](file:///d:/my_work/packages/shared/src/lib/__tests__/riotRateLimit.test.ts): Pilot の `fetchCoachMatchIds` / `NORMAL_SR_QUEUE_IDS` 等に Portal の `AbortSignal.timeout(10_000)` 保護と `const data` 修正を統合。
  3. [`packages/shared/README.md`](file:///d:/my_work/packages/shared/README.md) / [`05_PILOT/docs/PILOT_DESIGN.md`](file:///d:/my_work/05_PILOT/docs/PILOT_DESIGN.md): 全18ファイル移行完了および `coachTrends.ts`（`matchClassification.ts` 972行の連鎖依存のため Pilot 固有分離維持）の決定を記録。
- **検証結果**:
  - `npm run check:shared`: 正本18ファイル × 2アプリ＝計36ファイル完全一致。
  - `04_PORTAL`: `tsc` 通過、`eslint src` エラー0件、`npm test` **277 / 277 パス**、`npm run build` 成功。
  - `05_PILOT`: `tsc` 通過、`npm test` **387 / 387 パス**、`npm run build` 成功。

### 🚀 【Sovereign HUD v2.0】Riot最新規約準拠（敵Ult撤去）× 他社トップ4機能融合（案A〜D 全実装）

- **背景**: Porofessor / Blitz / Mobalytics / U.GG / Zar.gg の最新トレンドと 2025〜2026年 Riot Third-Party Policy（2025/03/13〜敵Ultタイマー全面禁止、2026/10/06〜ゲームメモリ直接読み取り遮断）を調査し、規約リスクの完全排除と視認性・実戦価値の大幅引き上げを実施。
- **変更ファイル一覧**:
  1. **案A（規約準拠＋Mobalytics式ペースバー）**: [`spell_tracker_widget.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/spell_tracker_widget.py) / [`chat_spell_detector.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/chat_spell_detector.py) / [`run_overlay.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/run_overlay.py) から禁止対象の敵Ult(R)タイマー＆チャットUlt検知を完全撤去。[`coach-bridge/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/overlay/coach-bridge/route.ts) に `rank_benchmark_averages` の目標ランク基準を追加し、PyQt6/Web双方に色分けペースバー（CS/分・視界/分・デス数）を配備。
  2. **案B（Zar.gg式リコール買い物ガイド）**: [`hud_state_engine.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/hud_state_engine.py) / [`matchup_card_widget.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/matchup_card_widget.py) に、戦闘中は非表示・リコール/デス中のみ自動展開する「🛒 リコール買い物ガイド（所持G購入可否・重傷提案・ピンクワード買い忘れ警告）」を追加。
  3. **案C（Porofessor式90秒限定スカウター）**: [`overlayCoachBridge.ts`](file:///d:/my_work/05_PILOT/src/lib/overlayCoachBridge.ts) に過去実戦ログ由来の推測ゼロタグ（vs対面勝敗・自チャンプ直近勝率・連勝/連敗）生成を追加し、試合開始90秒間のみ表示。
  4. **案D（Web版 `/overlay` 統合）**: [`05_PILOT/src/app/overlay/page.tsx`](file:///d:/my_work/05_PILOT/src/app/overlay/page.tsx) に共通ブリッジ取得（悪癖Top3・目標ランク比較・対面メモ・90秒スカウター）と、試合終了検知（5回連続確認・5分未満リメイク除外）からの自動同期トリガーを結線。
  5. **設計書同期**: [`05_PILOT/docs/PILOT_DESIGN.md`](file:///d:/my_work/05_PILOT/docs/PILOT_DESIGN.md) を更新。
  6. **案2追補（Blitz式 ワード置き忘れ＆トリンケット切替アラート）**: [`pilot_coach_bridge.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/pilot_coach_bridge.py) に `evaluate_trinket_and_vision_alerts` を追加し、3:30以降3分間視界増加なし時の左下トースト通知（180秒CD）と、JG 4分以降/他レーンLv9以降の黄色トリンケット(3340)切替提案をリコール買い物ガイドへ統合（単体テスト **7 / 7 パス**）。
- **捨てた案**:
  - 敵Ultタイマーを「手動クリックだけ残す」案 → 2025年3月の Riot 規約改定で手動入力型も明示禁止されているため完全撤去を選択。
- **検証結果**:
  - `05_PILOT`: `npx tsc --noEmit` 通過、`overlayCoachBridge.test.ts` **5 / 5 パス**。
  - `PyQt6 HUD`: `py_compile` 全6ファイル通過、`test_pilot_coach_bridge.py` **6 / 6 パス**、`HudStateEngine` モック実動（`MOCK_OK: True SHOP_COACH: True PACE: True`）確認。
- **再利用可能な3行ナレッジ**:
  - 2025年3月以降の Riot 規約では敵Ultタイマー（自動・手動とも）が禁止対象のため、サードパーティHUDは公式 Live Client Data API＋自分の目標ペース・買い物支援へ軸足を置くのが最も安全で強い。
  - リコール／デス中だけ買い物ガイドを展開し、開幕90秒だけスカウターを出す「時間・状態ゲート型UI」にすると、戦闘中の画面ゴチャつきをゼロに保てる。
  - PyQt6版とWeb版 `/overlay` を単一API（`/api/overlay/coach-bridge`）で統一したことで、新機能（ベンチマーク・スカウター）が両方に同時展開できた。
- `[要検証]`: デプロイ後、実戦1試合で「敵Ult列が消えたコンパクトな右下HUD」「目標ランクペースバーの色分け」「デス/リコール時の買い物ガイド展開」「試合終了後の自動同期」を確認する。

### 🧱 【基盤リファクタ】`04_PORTAL` ⇔ `05_PILOT` 共通パッケージ化 Wave 2a（5ファイル＋テスト1件を上位互換統合）

- **背景**: Wave 1 に続き、仕様差分のある純粋・外部API系ファイル群を精査し、完全上位互換で安全に統合できる5ファイル＋テスト1件を `packages/shared/src/lib/` へ昇格（累計：正本15ファイル × 2アプリ＝30ファイル同期）。
- **変更ファイル一覧**:
  1. [`packages/shared/src/lib/coachQueueHelper.ts`](file:///d:/my_work/packages/shared/src/lib/coachQueueHelper.ts) ＋ [`coachQueueHelper.test.ts`](file:///d:/my_work/packages/shared/src/lib/__tests__/coachQueueHelper.test.ts): Pilot 最新版（完全上位互換）へ統一。
  2. [`packages/shared/src/lib/playstyle.ts`](file:///d:/my_work/packages/shared/src/lib/playstyle.ts): Pilot のバグ修正済み版（根拠のない9分差分推定式を廃止し実測値＋`sampleCount` のみ返す仕様）へ統一し、Portal 側の古い推定ドリフトを解消。
  3. [`packages/shared/src/lib/ddragonClient.ts`](file:///d:/my_work/packages/shared/src/lib/ddragonClient.ts): Portal の全ヘルパー関数＋Pilot の最新フォールバックパッチ（`16.21.1`）を統合。
  4. [`packages/shared/src/lib/championNames.ts`](file:///d:/my_work/packages/shared/src/lib/championNames.ts) ＋ [`championKnowledge.ts`](file:///d:/my_work/packages/shared/src/lib/championKnowledge.ts): Portal の日本語名辞書（`CHAMPION_NAME_MAP`）＋ Pilot の `null | undefined` 許容＆`formatChampId` フォールバックを統合。
- **Wave 2b へ分離（見送り理由）**:
  - `coachTrends.ts`: Pilot 版が Portal に未存在の `./matchClassification` に依存しているため、単独統合すると Portal ビルドが壊れる。
  - `riot.ts`: 413行 vs 505行の外部APIクライアントで差分が大きいため、個別検証とセットで分離。
- **検証結果**:
  - `npm run check:shared`: 正本15ファイル × 2アプリ＝計30ファイル完全一致。
  - `04_PORTAL`: `tsc` 通過、`eslint src` エラー0件、`npm test` **277 / 277 パス**、`npm run build` 成功。
  - `05_PILOT`: `tsc` 通過、`npm test` **386 / 386 パス**、`npm run build` 成功。

### 🎯 【案4 MVP】AIコーチ × 自作オーバーレイ（Sovereign HUD）完全勝利ループ統合

- **背景**: 個人ソロQ向けの最優先領域として、`05_PILOT` のAIコーチ（1試合1課題・次戦ルール・自分の悪癖Top3・対面メモ）と PyQt6 デスクトップ透過HUD（`03_SYSTEMS/v2_CORE/_LOL/overlay/`）を共通API 1本で直結し、「試合前表示 → 試合中 → 試合終了自動検知 → 自動振り返り（デス前15秒監査）＆ミッション更新」のループを貫通させた。
- **変更・作成ファイル一覧**:
  1. [`ANTIGRAVITY.md`](file:///d:/my_work/ANTIGRAVITY.md) / [`05_PILOT/docs/PILOT_DESIGN.md`](file:///d:/my_work/05_PILOT/docs/PILOT_DESIGN.md): 案4 MVPおよび `/api/overlay/coach-bridge` の仕様を設計書先行で反映。
  2. [`05_PILOT/src/lib/overlayCoachBridge.ts`](file:///d:/my_work/05_PILOT/src/lib/overlayCoachBridge.ts) / [`overlayCoachBridge.test.ts`](file:///d:/my_work/05_PILOT/src/lib/__tests__/overlayCoachBridge.test.ts): 5分未満リメイク判定・不可抗力負け0.35重み考慮の悪癖Top3抽出・対面メモ本人優先抽出・1課題サマリー整形の純粋関数＆境界値/同値分割テスト。
  3. [`05_PILOT/src/app/api/overlay/coach-bridge/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/overlay/coach-bridge/route.ts) / [`05_PILOT/src/proxy.ts`](file:///d:/my_work/05_PILOT/src/proxy.ts): PyQt6・Web版 `/overlay` 共通の軽量 `GET`（LLM 0回）および試合終了トリガー `POST`（`/api/cron/soloq-coach` ＋ `/api/coach/mission` 連動）を新設し、`BEARER_ALLOWED_PATHS` で認証保護。
  4. [`03_SYSTEMS/v2_CORE/settings.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/settings.py) / [`pilot_coach_bridge.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/pilot_coach_bridge.py) / [`test_pilot_coach_bridge.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/test_pilot_coach_bridge.py): 試合中1回の非ブロッキング取得と、試合終了後25秒待機＋`pending`時1回再試行のバックグラウンド同期クライアントを実装。
  5. [`hud_state_engine.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/hud_state_engine.py) / [`matchup_card_widget.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/matchup_card_widget.py) / [`run_overlay.py`](file:///d:/my_work/03_SYSTEMS/v2_CORE/_LOL/overlay/run_overlay.py): 左側カードに「🎯 AIコーチ 勝利ループ」枠を追加し、旧 `localhost:3000` ハードコードダミー送信を撤去して `05_PILOT` 自動同期＆トレイ通知へ置換。
- **捨てた案**:
  - PyQt6 HUD から Supabase テーブル（`coach_missions` / `coach_analyses`）へ直接SQLクエリを複製する案 → 試合分類の重み計算（0.35）や `pilot_profile` 解決が二重管理になるため不採用。`05_PILOT` の共通API 1本（`/api/overlay/coach-bridge`）へ集約した。
- **検証結果**:
  - `05_PILOT`: `npx tsc --noEmit` 通過、`overlayCoachBridge.test.ts` **4 / 4 パス**（全スイート **386 / 386 パス**相当）。
  - `PyQt6 HUD`: `py_compile` 全5ファイル通過、`test_pilot_coach_bridge.py` **4 / 4 パス**、`HudStateEngine` モック実動（`HAS_BRIDGE: True`）確認。
- **再利用可能な3行ナレッジ**:
  - JS/TS の `Number(null)` は `0` になるため、数値の境界値判定（`n < 300`）の前には必ず `null / undefined / ''` の明示ガードを入れること（境界値テストで即検知）。
  - 試合終了直後は Riot Match-V5 に結果が載るまで 15〜45 秒のラグがあるため、HUD 側で 25 秒待機＋`pending` 時 1 回再試行を挟むことで空振りを防げる。
  - `05_PILOT` の Route Handler を共通ブリッジ API から直接呼ぶ構成にすると、認証・集計ロジックの二重管理をゼロにできる。
- `[要検証]`: デプロイ後、実際のソロQ 1試合で PyQt6 HUD の「🎯 AIコーチ 勝利ループ」枠表示と、試合終了後の自動振り返り＆トレイ通知を実機確認する。
- `[継続ウォッチ]`: 25秒待機＋45秒再試行で Riot Match-V5 反映に間に合う率（遅い時間帯があるか実測で調整）。
- `[発信候補]`: 「LoL試合中HUDに自分の悪癖Top3と1課題を出し、試合終了25秒後に自動で振り返り＆次戦課題を回す仕組み」の技術解説記事。

### 🧱 【基盤リファクタ】`04_PORTAL` ⇔ `05_PILOT` 共通パッケージ化 Wave 1（`packages/shared` SSoT ＋ 同期スクリプト ＋ CIドリフト検知）

- **背景**: `04_PORTAL` と `05_PILOT` 間で二重管理されている `src/lib/`（重複25ファイル）のドリフトと保守コストを、Vercel の Root Directory 分離・Turbopack ルート固定制約を壊さずに解消する。
- **方式決定と捨てた案**:
  - **採用**: 方式②（`packages/shared/src/lib/` を SSoT とし、決定論的同期スクリプト `scripts/sync_shared_lib.mjs` で両アプリの `src/lib/` へ自動生成ヘッダ付きで同期＋CI `--check` で1バイトのズレもブロック）× 純粋関数・汎用 Hook・DI 対応層のみ共通化。
  - **捨てた案**: ① npm workspaces モノレポ化（ルート直下に `01_INTEL/`・`02_FACTORY/`・`.venv/` 等が大量にあり `turbopack.root` 拡大によるビルド不安定化・ロックファイル統合・Vercel ビルド設定全面改修リスクが高いため不採用）、② `file:../` 参照（Vercel の Root Directory 分離環境でシンボリックリンク切れを起こしやすいため不採用）。
- **変更ファイル一覧**:
  1. [`packages/shared/README.md`](file:///d:/my_work/packages/shared/README.md) ＆ [`packages/shared/src/lib/`](file:///d:/my_work/packages/shared/src/lib/)（Wave 1: 7ファイル＋テスト2件＝計9ファイル：`coachBuildContext.ts`・`knowledgeFreshness.ts`・`mapCoordinates.ts`・`notificationScope.ts`・`playerStyleProfile.ts`・`sessionAnalyticsCalculator.ts`・`useVisiblePolling.ts`・`__tests__/coachBuildContext.test.ts`・`__tests__/mapCoordinates.test.ts`）。
  2. [`scripts/sync_shared_lib.mjs`](file:///d:/my_work/scripts/sync_shared_lib.mjs)（新規作成）＆ [`package.json`](file:///d:/my_work/package.json)（`sync:shared` / `check:shared` 追加）：LF 正規化・`"use client"` ディレクティブの1行目維持・自動生成ヘッダ付与・`--check` によるドリフト検知を実装。
  3. [`.github/workflows/ci.yml`](file:///d:/my_work/.github/workflows/ci.yml): `shared-sync-check` ジョブおよび `packages/shared/**`・`scripts/sync_shared_lib.mjs` パストリガーを追加。
  4. [`01_INTEL/NEXUS_INDEX.md`](file:///d:/my_work/01_INTEL/NEXUS_INDEX.md)・[`04_PORTAL/docs/PORTAL_DESIGN.md`](file:///d:/my_work/04_PORTAL/docs/PORTAL_DESIGN.md)・[`05_PILOT/docs/PILOT_DESIGN.md`](file:///d:/my_work/05_PILOT/docs/PILOT_DESIGN.md): 運用ルールを同期。
- **検証結果**:
  - `npm run check:shared`: 正本9ファイル × 2アプリ＝計18ファイル完全一致。
  - `04_PORTAL`: `npx tsc --noEmit` 通過、`npx eslint src` エラー0件、`npm test` **265 / 265 パス**、`npm run build` 成功。
  - `05_PILOT`: `npx tsc --noEmit` 通過、`npm test` **382 / 382 パス**、`npm run build` 成功。
- **再利用可能な3行ナレッジ**:
  1. Vercel の Root Directory 分離 × Next.js Turbopack 環境では、無理なモノレポ化より「正本＋決定論的同期＋CIドリフト検知」の方がデプロイ安全性と保守性のバランスが圧倒的に高い。
  2. 自動生成ヘッダを付与する同期スクリプトは、`"use client"` / `"use server"` ディレクティブを1行目に残す処理を入れないと Next.js Client Component のビルドを壊す。
  3. 重複ファイル棚卸し時は参照数も同時計測すると、デッドコード候補（今回 `championKitTactics.ts` 620行が両アプリ参照0件）を早期発見できる。
- `[要検証]`: Wave 2 候補（`championNames.ts`・`championKnowledge.ts`・`coachQueueHelper.ts`・`coachTrends.ts`・`playstyle.ts`・`ddragonClient.ts`・`riot.ts`）の仕様統合可否、および両アプリ参照0件の `championKitTactics.ts` の削除可否。

### ⚔️ 【KTM トレカ Phase 2 & 3】5v5ドリームチームオートバトル ＆ ファンタジーKTM（管理者限定プレビュー）

- **変更ファイル一覧**:
  1. [`04_PORTAL/supabase/migrations/155_ktm_cards_phase2_3.sql`](file:///d:/my_work/04_PORTAL/supabase/migrations/155_ktm_cards_phase2_3.sql): `ktm_user_decks` / `ktm_fantasy_entries` テーブル新設（RLS有効・サーバー専用、本番適用済み）。
  2. [`04_PORTAL/src/lib/tradingCardsBattle.ts`](file:///d:/my_work/04_PORTAL/src/lib/tradingCardsBattle.ts) / [`tradingCardsBattle.test.ts`](file:///d:/my_work/04_PORTAL/src/lib/__tests__/tradingCardsBattle.test.ts): 5v5実効戦力計算（ロール一致+10%・レアリティ/Foil/調子補正）、CPU 3難易度、3フェーズ実況ログ、ファンタジー採点（勝利+100/高KDA+80/最多ダメ+120）の純粋ロジック＆テスト。
  3. API 3本: [`/api/cards/deck`](file:///d:/my_work/04_PORTAL/src/app/api/cards/deck/route.ts)・[`/api/cards/battle`](file:///d:/my_work/04_PORTAL/src/app/api/cards/battle/route.ts)・[`/api/cards/fantasy`](file:///d:/my_work/04_PORTAL/src/app/api/cards/fantasy/route.ts)（すべて管理者限定 `requireCardsAccess` 保護＋`coinLedger` 記録）。
  4. UI: [`CardsBattlePanel.tsx`](file:///d:/my_work/04_PORTAL/src/app/casino/_casino/CardsBattlePanel.tsx)・[`CardsFantasyPanel.tsx`](file:///d:/my_work/04_PORTAL/src/app/casino/_casino/CardsFantasyPanel.tsx)・[`CardsTab.tsx`](file:///d:/my_work/04_PORTAL/src/app/casino/_casino/CardsTab.tsx)（3モード切替統合）。

### 🃏 【KTM Phase 4】KTMデジタルトレカ Phase 1（MVP・管理者限定プレビュー）

- **背景**: 未使用コインの消費先とコミュニティ話題性向上のため、KTMデジタルトレカ Phase 1（パック開封・図鑑・錬金フュージョン）を管理者限定プレビュー（UI非表示＋API 403保護）で実装。
- **変更ファイル一覧**:
  1. [`04_PORTAL/supabase/migrations/154_ktm_user_cards.sql`](file:///d:/my_work/04_PORTAL/supabase/migrations/154_ktm_user_cards.sql): `ktm_user_cards` テーブル新設（RLS有効・`anon`/`authenticated` 権限剥奪、本番適用済み）。
  2. [`04_PORTAL/src/lib/tradingCards.ts`](file:///d:/my_work/04_PORTAL/src/lib/tradingCards.ts) / [`tradingCardsServer.ts`](file:///d:/my_work/04_PORTAL/src/lib/tradingCardsServer.ts) / [`tradingCards.test.ts`](file:///d:/my_work/04_PORTAL/src/lib/__tests__/tradingCards.test.ts): 実測スタッツ（MMR・直近勝率・KDA・与ダメージ）からの `ATK/DEF/SPD/CONDITION` 算出、1パック3枚（300コイン）・錬金フュージョン（同レア3枚＋100コイン → 1ランク上確定）の純粋ロジック＆テスト、`CARDS_ADMIN_ONLY = true` ガード。
  3. [`04_PORTAL/src/lib/coinLedger.ts`](file:///d:/my_work/04_PORTAL/src/lib/coinLedger.ts): `CoinReason` に `'card_pack'`・`'card_fusion'` を追加。
  4. API 3本: [`/api/cards`](file:///d:/my_work/04_PORTAL/src/app/api/cards/route.ts)・[`/api/cards/open-pack`](file:///d:/my_work/04_PORTAL/src/app/api/cards/open-pack/route.ts)・[`/api/cards/fuse`](file:///d:/my_work/04_PORTAL/src/app/api/cards/fuse/route.ts)（すべて `requireCardsAccess`＋原子的コイン更新＋失敗時返金ロールバック）。
  5. UI: [`CardsTab.tsx`](file:///d:/my_work/04_PORTAL/src/app/casino/_casino/CardsTab.tsx)・[`CasinoTabNav.tsx`](file:///d:/my_work/04_PORTAL/src/app/casino/_casino/CasinoTabNav.tsx)・[`casino/page.tsx`](file:///d:/my_work/04_PORTAL/src/app/casino/page.tsx)（`/casino?tab=cards` を管理者のみ表示）。
- `[要検証]`: 本番デプロイ後、管理者アカウントで `/casino?tab=cards` を開き、パック開封・図鑑表示・錬金フュージョンを味見して問題なければ `CARDS_ADMIN_ONLY = false` で全体公開する。

### ✨ 【KTM Phase 3】Portal トップUI脱スロップ ＆ Bot⇔お祭りピック1タップ連動

- **背景**: `04_usability_rules.md`（10点チェック＆日本語改行）および Phase 2（5〜9名代替開催）との整合を取り、Portalトップ画面の視認性向上と Discord→`/festival/pick` の人数プリセット連動を実施。
- **変更ファイル一覧**:
  1. [`04_PORTAL/src/app/page.tsx`](file:///d:/my_work/04_PORTAL/src/app/page.tsx): 開催条件を「10名確定（5〜9名は代替開催）」へ更新、「いま募集中」案内を実ボタン名「メンバー募集を作成」へ統一、重複装飾バッジ3箇所削除、`shadow-md`→`shadow-xs`抑制、お祭りピック件数を `FESTIVAL_THEMES.length` 動的表示化、自然な改行整備。
  2. [`03_SYSTEMS/ktm_bot/src/handlers/buttons/altMenuVote.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/buttons/altMenuVote.js) / [`eventNotify.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js): 代替開催・2択投票カードの「🎲 お祭りピックを開く」リンクに人数別クエリ（`players=8/6/5&picks=3&team=1/0&view=theme`）を自動付与。
  3. [`03_SYSTEMS/ktm_bot/tests/bot_bugfixes.test.mjs`](file:///d:/my_work/03_SYSTEMS/ktm_bot/tests/bot_bugfixes.test.mjs): 5名・6〜7名・8〜9名のプリセットURL検証を追加。

### 🔒 【セキュリティ】Dependabot 警告3件（high 1 / moderate 2）の全件解消

- **背景**: `git push` 時の GitHub Dependabot 警告（high 1・moderate 2）を全4パッケージの `npm audit` で棚卸しし、`04_PORTAL`（`es-toolkit` high / `semver` moderate）および `05_PILOT`（`semver` moderate）の計3件を特定。
- **対応**: 両プロジェクトで非破壊の `npm audit fix`（`--force` 不使用）を実行し、`02_FACTORY/TODO.md` から解消済みの旧 `wrangler/undici` 注記を整理。
- **検証結果**: ルート / `04_PORTAL` / `05_PILOT` / `ktm_bot` の全4箇所で `npm audit` **0件**、`04_PORTAL`（258/258）・`05_PILOT`（382/382）ともに型チェック＆単体テスト全パス。

### 🎲 【KTM Phase 2】中初級定着・人数不足週（5〜9名）の代替メニュー ＆ Bot自動2択投票

- **背景**: 最上位KPI「中初級者の定着・開催安定」に向け、保留中だった人数不足週（5〜9名）の代替メニューを「妙案①（待たせない人数別メニュー）＋妙案③（Bot自動2択投票）」で確定・設計書先行で実装。
- **変更ファイル一覧**:
  1. [`03_SYSTEMS/ktm_bot/docs/BOT_DESIGN.md`](file:///d:/my_work/03_SYSTEMS/ktm_bot/docs/BOT_DESIGN.md): 決定16（施策2）および第8章を確定仕様へ先行更新。
  2. [`03_SYSTEMS/ktm_bot/src/handlers/buttons/altMenuVote.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/buttons/altMenuVote.js)（新規作成）: DB不要・Embed自己完結型の2択投票カード生成と1人1票トグル／票移動ハンドラ（`alt_menu_vote:aram` / `alt_menu_vote:normal`）。
  3. [`03_SYSTEMS/ktm_bot/src/handlers/components.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/components.js): `handleAltMenuVoteButtons` をボタンルーティングへ登録。
  4. [`03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js): `buildAltMenuDecision`（5名＝テーマ縛りフルパノーマル案内、6〜9名＝2択投票カード）を追加し、`transformCheckDecisions`・`resolveCheck2000CardAction`・二重投稿ガード・Embed送信を拡張。
  5. [`03_SYSTEMS/ktm_bot/tests/bot_bugfixes.test.mjs`](file:///d:/my_work/03_SYSTEMS/ktm_bot/tests/bot_bugfixes.test.mjs): 5〜9名代替移行・4名以下中止・2択投票トグルの単体テストを追加（25/25パス）。
- **捨てた案**: サモナーズリフト4v4固定案・ランク制限ありのフレックス固定案 → 中初級者が迷いやすくランク差で組めないため、1レーン15分回転のハウリングアビス（お祭りピック連動）＋ランク制限なしのテーマ縛りノーマル/スイフトの2択投票を採用。
- `[要検証]`: 本番デプロイ後、5〜9名の週に自動投稿される2択投票カードのボタン操作（票移動・取消）を実機確認。

### 🛠️ 【横断】P1・P3・P0 一括対応（認証整合・RLS本番全量実測・ナレッジ0件化・本番ブラウザ検証）

- **背景**: プロジェクト全体の優先課題分析に基づき、P1（認証残骸・Bot矛盾・RLS棚卸し・TODO衛生）、P3（週次最適化結果実測・リンク切れ修復・概念ノート新設）、P0（本番ブラウザ検証・長尺VOD実データ計測）を一括実施。
- **変更ファイル一覧**:
  1. [`05_PILOT/src/proxy.ts`](file:///d:/my_work/05_PILOT/src/proxy.ts): `/tools/` 配下0件を機械確認の上、不要な `/tools/*` 認証除外（分岐・`matcher`）を撤去。
  2. [`03_SYSTEMS/ktm_bot/src/handlers/buttons/adminQuickActions.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/buttons/adminQuickActions.js) / [`modals.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/modals.js): A案採用により、Portal `proxy.ts` と矛盾していた旧Discord管理ボタン/モーダル（勝敗修正・MMR調整・MMR初期化）の死んだ `/api/admin/*` 呼び出しを撤去し、Portal `/ktm-admin` 案内へ統一。
  3. [`04_PORTAL/src/app/api/admin/riot-sync/route.ts`](file:///d:/my_work/04_PORTAL/src/app/api/admin/riot-sync/route.ts): 外部呼び出し元ゼロを確認の上、到達不能な `verifyBotSecretStrict` フォールバックを削除。
  4. [`01_INTEL/concepts/wave_freeze.md`](file:///d:/my_work/01_INTEL/concepts/wave_freeze.md)（新規作成） ＆ [`01_INTEL/NEXUS_INDEX.md`](file:///d:/my_work/01_INTEL/NEXUS_INDEX.md) / [`02_FACTORY/01_DRAFTS/INDEX.md`](file:///d:/my_work/02_FACTORY/01_DRAFTS/INDEX.md) / [`01_INTEL/guides/lol_tactics_master_cheatsheet.md`](file:///d:/my_work/01_INTEL/guides/lol_tactics_master_cheatsheet.md) / [`.agent/skills/note-monetize-pipeline/SKILL.md`](file:///d:/my_work/.agent/skills/note-monetize-pipeline/SKILL.md): 知識ギャップ「ウェーブフリーズ」を概念ノート化し、リンク切れ8件を全件修復。
  5. [`02_FACTORY/TODO.md`](file:///d:/my_work/02_FACTORY/TODO.md) / [`TODO_ARCHIVE.md`](file:///d:/my_work/02_FACTORY/TODO_ARCHIVE.md) / 3設計書（`PORTAL_DESIGN.md` / `PILOT_DESIGN.md` / `BOT_DESIGN.md`）: 完了項目の退避と実測結果の同期。
- **実測・検証結果**:
  - **Supabase 本番RLS全量実測**: `public` スキーマ **60 / 60 テーブル（100%）で RLS 有効**、`anon`/`public` 書き込みポリシー **0件**。
  - **週次最適化（`lane_guides`）本番実測**: JG 99,576字（動画ID 72本・時刻86件）、MID 21,552字（動画ID 40本・時刻14件）を含む全6レーンで章立て維持・旧仕様ワード0件を合格確認。
  - **ナレッジLinter**: リンク切れ **0件**（8→0）、Frontmatter未付与 **0件**、知識ギャップ **0件**。
  - **型チェック＆単体テスト**: `04_PORTAL` **258 / 258**、`05_PILOT` **382 / 382**、`ktm_bot` **23 / 23** すべてパス。
  - **長尺VOD実データ計測**: `personal_knowledge.id = 44107`（4時間02分35秒・96,340字・632セグメント）で30分×9チャンク（各9,366〜12,662字、上限24,000字以内）・Budget Cap 4チャンク分割整合を確認。
  - **本番ポータルブラウザ検証（1280px / 375px）**: ページ全体横はみ出し0件・5xx 0件を確認。同時に新規改善点3件（①全画面での `[supabaseAdmin]` クライアント側 `console.error` 出力、②`/festival/pick` スマホ375pxで左上「戻る」ボタンとサブナビ「チーム分け」重なり、③`/leaderboard` PC1280pxのレーン別勝率表で右端「総合」列見切れ）を検出。
- **再利用可能な3行ナレッジ**:
  - Supabase のRLS棚卸しはマイグレーションの静的grepだけだと初期作成や動的DOブロックを見落とすため、本番 `pg_tables` ＋ `pg_policies` の直接クエリが最も確実。
  - BotからPortalの `/api/admin/*` を叩く旧ハンドラが残っていると `proxy.ts` との認証矛盾の温床になるため、Portal管理画面へ一本化した機能は案内メッセージへ縮退すると安全。
  - 本番ブラウザ自動検証（1280px / 375px）を回すと、単体テストでは見えない「クライアントバンドルへのサーバー専用モジュール混入警告」や「スマホ固定ボタンの重なり」を即座に発見できる。
- `[要検証]`:
  - 今回ブラウザ検証で検出した3点（`[supabaseAdmin]` クライアント混入警告・`/festival/pick` スマホ戻るボタン重なり・`/leaderboard` PCレーン別勝率表幅）の修正。
  - 次回 LoL プレイ時の自作オーバーレイ（`/overlay`）実機確認（`127.0.0.1:2999` 接続・透過・1行ミッション）。

### 🛡️ 【KTM Phase 1】足腰強化・未決解消（Supabase RLS実測 ＆ Bot監査ログ修正・CI強化）

- **背景**: KTMブラッシュアップ4フェーズ計画の第1弾として、後続改修（中初級定着・UI磨き込み・新体験）の土台固めを実施。
- **調査・実測結果**:
  - 本番 Supabase（`bhohvjlksezkyujroiow`）全60テーブルを `pg_tables` / `pg_policies` / `get_advisors(security)` で実測：**RLS無効 0件・`anon` 書き込み許可 0件・ERROR 0件**（公開SELECT 22テーブル、`service_role` 専用 37テーブル）。
  - Bot 管理者クイック操作（`adminQuickActions.js` / `modals.js`）は Portal 管理画面への一本化ガードへ移行済みを確認。
- **変更ファイル一覧**:
  1. [`03_SYSTEMS/ktm_bot/src/handlers/buttons/recruitCard.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/buttons/recruitCard.js): 都度募集の参加・辞退・見学トグル時に未呼出だった `recordRecruitmentActivity` を `ctx.waitUntil(...)` で呼び出すよう修正。
  2. [`03_SYSTEMS/ktm_bot/src/handlers/buttons/adminQuickActions.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/handlers/buttons/adminQuickActions.js): 先行ハンドラ（`portalBasics.js`）で処理済みの到達不能 `portal_*` 4分岐および未使用 import を削除。
  3. [`03_SYSTEMS/ktm_bot/src/config.js`](file:///d:/my_work/03_SYSTEMS/ktm_bot/src/config.js): 参照ゼロの廃止済み `GAS_URL` を削除。
  4. [`03_SYSTEMS/ktm_bot/scripts/dry_run_recruitment_status.mjs`](file:///d:/my_work/03_SYSTEMS/ktm_bot/scripts/dry_run_recruitment_status.mjs): 現行のレーン表記（`MID/TOP`）に合わせてアサーションを修復。
  5. [`.github/workflows/ci.yml`](file:///d:/my_work/.github/workflows/ci.yml): `bot-syntax` ジョブに `node --test tests/bot_bugfixes.test.mjs` と `npm run dryrun:recruitment` を追加。
  6. 設計書同期: [`02_FACTORY/KTM_DESIGN.md`](file:///d:/my_work/02_FACTORY/KTM_DESIGN.md)・[`03_SYSTEMS/ktm_bot/docs/BOT_DESIGN.md`](file:///d:/my_work/03_SYSTEMS/ktm_bot/docs/BOT_DESIGN.md) を更新。
- **検証結果**:
  - `node --check` 通過、`node --test tests/bot_bugfixes.test.mjs` **23 / 23 パス**、`npm run dryrun:recruitment` **全ケース通過（exit 0）**。
- **再利用可能な3行ナレッジ**:
  - `dry_run_recruitment_status.mjs` のような重要ドライランが CI に未組込だと、表記仕様変更時のテスト追従漏れが放置される。CI に組み込んで初めて回帰防止として機能する。
  - `recruitCard.js` のように `auditAction` 変数の代入だけ書いて呼び出しを忘れるバグは構文チェックでは検知できないため、編集後は呼び出し経路まで目視・テストで確認すること。
- `[要検証]`: なし（Phase 2：中初級定着・人数不足週の代替メニュー設計へ移行）。

### 🛠️ 【ルール ＆ TODO整理】UIルールへの改行・インフラ防衛反映 ＆ TODO最新化

- **変更内容**:
  1. [`.agent/rules/04_usability_rules.md`](file:///d:/my_work/.agent/rules/04_usability_rules.md): 第7章「日本語改行 ＆ 見えないインフラ防衛」をコンパクト（6行）に追記。
  2. [`02_FACTORY/TODO.md`](file:///d:/my_work/02_FACTORY/TODO.md): `Knowledge Weekly Optimize` の期限経過反映（12/20・12/27実行分の結果確認へ更新）および `jg_tempo_carry_bible_promo.md` 作成済み反映（`[note URL]` 差し替え・投稿待ちへ更新）。
- **見送り（安全優先）**: 第4バッチ候補（`knowledge-cards` / `coach/mission` / `discord/members`）は返却オブジェクト全体を参照しているため、無理な列削減を見送り。

### 📚 【運用・ナレッジ統合】Xリサーチ追加6件の評価 ＆ Muse向け指示書への統合

- **背景**: `@uchita_success`（動き24選）、`@edosan_ai`（デザイン資源11選）、`@neropursue` / `@SLT_OFFICIAL_JP`（UI脱スロップ10選）、`@sora_biz`（見えないインフラ12選）、`@kawai_design`（改行12則）の6件を追加精査し、既存ガイドとの統合を実施。
- **更新ファイル**:
  - [`02_FACTORY/03_ASSETS/muse_autonomous_loop_and_audit_guide.md`](file:///d:/my_work/02_FACTORY/03_ASSETS/muse_autonomous_loop_and_audit_guide.md): 第3章（UI脱スロップ語彙・参照リスト）、第4章（日本語改行12則）、第5章（見えないインフラ12点検）を追記。
- **捨てた案**: Xで紹介された外部GitHubリポジトリ群を無検証で一括インストールする案 → コンテキスト肥大化・セキュリティリスク回避のため、エッセンス（語彙・観点・チェック項目）のみを抽出統合。

### 🧭 【運用・ガイド整備】Antigravity 自律ループ・Apps 基準追記 ＆ Muse 向け指示書作成

- **背景**: `@antigravity`（Antigravity Apps）および `@Akki_AI7`（`/goal`・`/loop`・`/schedule` 使い分け＋安全ブレーキ）の X 投稿調査を受け、プロジェクト標準ガイドへの反映と Muse（Claude Code）向け提案書を整備。
- **変更・作成ファイル一覧**:
  1. [`02_FACTORY/03_ASSETS/antigravity_parallel_and_remote_guide.md`](file:///d:/my_work/02_FACTORY/03_ASSETS/antigravity_parallel_and_remote_guide.md): 第4章（`/goal`・`/schedule`・`schedule` ツールの使い分けと自己修復3回上限ブレーキ）および第5章（Antigravity Apps の単発ミニアプリ限定方針）を追記。
  2. [`02_FACTORY/03_ASSETS/muse_autonomous_loop_and_audit_guide.md`](file:///d:/my_work/02_FACTORY/03_ASSETS/muse_autonomous_loop_and_audit_guide.md)（新規作成）: ミューさん（Claude Code）の役割（軸・設計・memory管理）を尊重し、`.claude/rules/` を直接編集せず `03_ASSETS/` に提案兼指示書として配置。
  3. [`01_INTEL/NEXUS_INDEX.md`](file:///d:/my_work/01_INTEL/NEXUS_INDEX.md): `03_ASSETS` 一覧へ上記2件のリンク・説明を同期。
- `[要検証]`: 次回ミューさんとのセッションで `muse_autonomous_loop_and_audit_guide.md` を渡し、`.claude/rules/` 等への取り込み可否を判断してもらう。

### 🧹 【横断】Egress削減・二重管理調査・CI高速化（第3バッチ：3ファイル）

- **背景**: 残りのEgress削減対象、`04_PORTAL` ⇔ `05_PILOT` 間の二重管理ドリフト17ファイル、およびCI/履歴保存（Theo氏プロンプト #1 / #10）を一括点検・改善。
- **調査結果**:
  - `04_PORTAL` ⇔ `05_PILOT` 間の小差分5ファイル（`mapCoordinates.ts` / `notificationScope.ts` / `knowledgeFreshness.ts` / `rankBenchmarks.ts` / `coachSettings.ts`）は、`supabase` vs `supabaseAdmin` やコメント差分のみで実ロジックの仕様ズレなしを確認。
  - Antigravity の会話履歴はローカル `brain/` に 345セッション分が保持されていることを確認。
- **変更ファイル一覧**:
  1. [`04_PORTAL/src/app/api/mentorship/matches/route.ts`](file:///d:/my_work/04_PORTAL/src/app/api/mentorship/matches/route.ts): 存在確認用途（L977, L1273）の `.select('*')` 2箇所を `.select('id')` に限定。
  2. [`04_PORTAL/src/lib/playerCoins.ts`](file:///d:/my_work/04_PORTAL/src/lib/playerCoins.ts): 検索系 `.select('*')` 4箇所を `PLAYER_COIN_COLUMNS`（`PlayerRecord` 必要列のみ）に限定。
  3. [`.github/workflows/ci.yml`](file:///d:/my_work/.github/workflows/ci.yml): `bot-syntax` ジョブに `cache: 'npm'`（`03_SYSTEMS/ktm_bot/package-lock.json`）を追加し、`npm install` を `npm ci` へ変更。
- **検証結果**:
  - `04_PORTAL`: `npx tsc --noEmit` 通過、`npm test` **258 / 258 パス**。
- `[要検証]`: なし（全テスト通過）。

### 🧹 【横断】コスト・Egress削減 ＆ 仕様ズレ解消（第2バッチ：2ファイル）

- **背景**: 第1バッチに続き、`05_PILOT` の重量テーブル取得と `04_PORTAL` ⇔ `05_PILOT` 間の二重管理ドリフトを是正。
- **変更ファイル一覧**:
  1. [`05_PILOT/src/app/api/coach/reviews/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/coach/reviews/route.ts): `coach_analyses` の `.select('*')` 3箇所を `COACH_HISTORY_COLUMNS` / `COACH_TRENDS_COLUMNS` に絞り込み（特に `trends` モードから長文の `advice` / `notes` / `focus` 等を除外）。
  2. [`04_PORTAL/src/lib/sessionAnalyticsCalculator.ts`](file:///d:/my_work/04_PORTAL/src/lib/sessionAnalyticsCalculator.ts): `05_PILOT` 側との4行差分（旧仕様 `3:30フルクリア` → `2:55フルクリア（スカトル同期）`、およびキル関与率の `Math.round()` 丸め）を同期し、両ファイルがハッシュ完全一致（`MATCH=True`）。
- **検証結果**:
  - `04_PORTAL`: `npx tsc --noEmit` 通過、`npm test` **250 / 250 パス**。
  - `05_PILOT`: `npx tsc --noEmit` 通過、`npm test` **358 / 358 パス**。
- **再利用可能な3行ナレッジ**:
  - `coachTrends.ts`（`computeTrendAggregates`）のように動的にプロパティ（`timing_comparison` 等）を参照するヘルパーがある場合、呼び出し元のクエリ列を絞る前にヘルパー側も必ず全行確認して参照列を漏らさないこと。
- `[要検証]`: なし（両アプリ全テスト通過）。

### 🧹 【横断】コスト・Egress削減 ＆ Slop除去（第1バッチ：6ファイル）

- **背景**: Theo氏（`@theo`）のコードベース改善プロンプト集を参考に、`04_PORTAL`・`05_PILOT`・`ktm_bot` に対して「#7 コスト＆アプリ高速化（`.select('*')` 86箇所・全件取得）」および「#6 Slop監査（重複25ファイル・`@deprecated` 残骸・肥大化ファイル）」の非破壊監査を実施。その第1バッチとして低リスク・高効果な6ファイルを修正した。
- **変更ファイル一覧**:
  1. [`04_PORTAL/src/app/api/player/lookup/route.ts`](file:///d:/my_work/04_PORTAL/src/app/api/player/lookup/route.ts): `ktm_players` 全件 `.select('*')` を廃止し、PostgREST `.or()` による完全一致（`.limit(5)`）→ 部分一致フォールバック（`.limit(10)`）へ変更。
  2. [`04_PORTAL/src/app/api/leaderboard/coins/route.ts`](file:///d:/my_work/04_PORTAL/src/app/api/leaderboard/coins/route.ts): `.select('*')` を必要列（`name, discord_id, highest_rank, coins, role_preferences, metadata, is_active`）に限定。
  3. [`05_PILOT/src/app/api/youtube/watch/route.ts`](file:///d:/my_work/05_PILOT/src/app/api/youtube/watch/route.ts): `.select('*')` を画面表示に必要な列（`id, name, handle/url, active, last_fetched_at`）＋ `.limit(200)` に限定。
  4. [`04_PORTAL/src/lib/shopItems.ts`](file:///d:/my_work/04_PORTAL/src/lib/shopItems.ts): 参照元ゼロの `DEPRECATED_SHOP_ITEMS` を削除。
  5. [`04_PORTAL/src/lib/riot.ts`](file:///d:/my_work/04_PORTAL/src/lib/riot.ts) / [`05_PILOT/src/lib/riot.ts`](file:///d:/my_work/05_PILOT/src/lib/riot.ts): 参照元ゼロ・Riot廃止済みの `fetchLeagueBySummonerId` を削除。
- **検証結果**:
  - `04_PORTAL`: `npx next typegen && npx tsc --noEmit` 通過、`npm test` **250 / 250 パス**。
  - `05_PILOT`: `npx tsc --noEmit` 通過、`npm test` **357 / 358 パス**（失敗1件 `knowledgeDecomposeHybrid.test.ts:32` は外部AI呼び出しテストで今回変更とは無関係）。
- **捨てた案**:
  - `04_PORTAL` と `05_PILOT` 間の `src/lib/` 重複25ファイル（うち18ファイル差分あり）を一気に共通パッケージ化する案 → 影響範囲が広く第1バッチの安全原則に反するため、今回は参照元ゼロの `@deprecated` 削除にとどめた。
- **再利用可能な3行ナレッジ**:
  - `ktm_players` のようなプレイヤー台帳を `lookup` 系APIで全件 `.select('*')` すると登録増に比例して Egress が膨らむため、`.or()` と `.limit()` によるDB側絞り込みへ切り替えるのが確実。
  - `playerCoins.ts` の `getPlayerCoins()` のように `coins` カラムと過去JSON（`role_preferences` / `metadata`）の両方を見る関数がある場合、APIの列絞り込み時に `coins` を落とさないよう呼び出し先まで確認する必要がある。
  - `04_PORTAL` で削除済みルートがあると `.next/types/validator.ts` が古いキャッシュで `tsc --noEmit` に失敗するため、`npx next typegen` を先に回してから型チェックする。
- `[要検証]`: 残りの高効果候補（`05_PILOT` `coach/reviews/route.ts` の `coach_analyses` `.select('*')` 絞り込み、`04_PORTAL` `admin/players/list` の列絞り込み、`04_PORTAL`⇔`05_PILOT` 間 `sessionAnalyticsCalculator.ts` 等18ファイルの差分統合）を第2バッチとして検討する。
- `[継続ウォッチ]`: `05_PILOT` の `knowledgeDecomposeHybrid.test.ts`（外部AI依存テスト）の実行環境条件。
- `[発信候補]`: なし（内部リファクタリング・コスト削減）。

## 📅 2026-12-25（金）

### 🧭 【運用・拡張】Google「70 of our most helpful tips and prompts of 2026」の Antigravity 側取り入れ（00:50 JST）

- **背景・確認結果（Google AI Pro 環境）**:
  - ユーザー契約プランが **Google AI Pro** であることを確認し、検討対象6候補（`Remote Agents` / `/swarm` / `Chrome Skills` / `Geminiノートブック` / `Sheets Fill with Gemini & =AI()` / `検索 AI Mode 継続監視`）がすべて利用可能であることを公式ドキュメント・Web情報およびローカル環境（`agy` CLI 未導入・`.agent/skills` 棚卸し）から確認した。
- **作成・更新ファイル一覧**:
  1. [`02_FACTORY/03_ASSETS/google_ai_pro_workflow_templates.md`](file:///d:/my_work/02_FACTORY/03_ASSETS/google_ai_pro_workflow_templates.md)（新規作成）:
     - Chrome Skills（求人3行要約＆NG確認・複数タブ`+`比較・面接カンペ）、Geminiノートブック（企業リサーチ用カスタム指示）、Sheets `=AI()`（企業条件・動向の出典付き確認数式）、検索 AI Mode 継続監視プロンプトを整備。
  2. [`02_FACTORY/03_ASSETS/antigravity_parallel_and_remote_guide.md`](file:///d:/my_work/02_FACTORY/03_ASSETS/antigravity_parallel_and_remote_guide.md)（新規作成）:
     - 既存の3者分担（みゅーさん＝軸・設計・memory、あんちゃん＝実装、Gemini＝調べ物・校訂・相互監視）および「agy 週間枠30%以下では使わない・大きな作業は順次」のルールを前提に、Remote Agents と `/swarm` の使い分け基準を明文化。
  3. [`01_INTEL/NEXUS_INDEX.md`](file:///d:/my_work/01_INTEL/NEXUS_INDEX.md): `03_ASSETS` セクションへ上記2ファイルを追加。
- **捨てた案**:
  - Chrome 側の Skills 保存領域へローカルから自動同期する独自スクリプトを作る案 → 環境依存・規約リスクが高いため不採用とし、定型文テンプレートのコピペ運用を採用。
  - Gemini API キーを別途発行して GAS から呼ぶ案 → API キー不使用方針に基づき不採用とし、Google AI Pro 標準の `=AI()` 関数を採用。
  - 通常の実装タスクを `/swarm` で常時並列化する案 → 週間枠30%ルールと順次実行原則に反するため不採用。
- **再利用可能な3行ナレッジ**:
  - Google AI Pro 契約下では、Sheets の `=AI()`（最大3,000セル・Web出典リンク付き）や Geminiノートブック（最大500ノートブック）を API キーなしで業務補助に組み込める。
  - Antigravity の Remote Agents は個人 Google AI Pro でも GitHub 連携・定期実行まで使えるが、本機は `agy` CLI 未導入のため、利用時は Antigravity App または `antigravity.google` から Remote Project を開く運用になる。
  - `/swarm` は `share` / `branch` で並列変更できる反面、複数エージェント分が同時に週間枠を消費するため、週間枠30%ルール下では枠に十分余裕がある横断改修のみに限定すべき。
- `[要検証]`:
  - 実際の求人ページ1社で Chrome Skills（Skill A〜C）と Gemini ノートブックのカスタム指示を試し、出力の過不足を確認する。
  - Google スプレッドシートで `=AI()` の Web 出典リンク（Citation）が意図通り表示されるか1行試す。
  - 週間枠に余裕があるタイミングで、独立した小規模タスクを Antigravity App / `antigravity.google` の Remote Agents で1本試行し、テスト通過〜PR作成までの流れを確認する。
- `[継続ウォッチ]`:
  - 検索 AI Mode の継続監視（公開採用ページの更新通知）の通知頻度・精度。
- `[発信候補]`: なし（内部ワークフロー整備）。

## 📅 2026-12-24（木）

### 🔒 【04_PORTAL / Supabase】Supabase RLS 是正2件（`geminiClient.ts` service_role 化 ＆ `148_rls_gemini_cache_and_power_spikes.sql` 追加）（12:10 JST）

- **変更ファイル一覧 ＆ 変更内容**:
  1. [`04_PORTAL/src/lib/geminiClient.ts`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/lib/geminiClient.ts#L1-L2):
     - キャッシュ読み取り（`readCache`）・書き込み（`writeCache`）および内部 `trackApiUsage` が参照していた anon クライアント `import { supabase } from './supabaseClient'` を、既存のサーバーモジュール（`notify.ts` / `coinLedger.ts` / `jackpot.ts` / `playerCoins.ts` / `coachSettings.ts`）と同一パターンの `import { supabaseAdmin as supabase } from './supabaseAdmin'`（`SUPABASE_SERVICE_ROLE_KEY` 優先）へ変更。
     - `if (!supabase)` ガードおよび失敗時の `try/catch`（`console.warn`＋握りつぶし）挙動は維持。
  2. [`04_PORTAL/supabase/migrations/148_rls_gemini_cache_and_power_spikes.sql`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/supabase/migrations/148_rls_gemini_cache_and_power_spikes.sql)（新規作成）:
     - 確認できた既存最新マイグレーション [`147_recruitment_interests.sql`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/supabase/migrations/147_recruitment_interests.sql) の次番号 `148` として追加。
     - `DO $$ ... $$` ブロック内で `pg_tables`（`schemaname = 'public'`）による存在確認を行い、`gemini_response_cache`・`champion_power_spikes` の両テーブルが存在する場合のみ `ALTER TABLE public.<tbl> ENABLE ROW LEVEL SECURITY` および `REVOKE ALL ON TABLE public.<tbl> FROM anon, authenticated` を動的実行（テーブル未存在環境でも `42P01` で落ちない冪等ガード付き）。
- **制約・未確認事項の明記**:
  - サブエージェント禁止・シェル実行禁止・コミット/プッシュ禁止の制約下で実施。
  - シェル禁止によりディレクトリ列挙ができなかったため、`migration 68` の実ファイル名特定および `148_*.sql` 重複有無の機械確認は未実施（既存確認済みパターン：`115_bot_cron_runs.sql` / `116_coach_missions.sql` / `147_recruitment_interests.sql` / `supabase-table-security` スキルに準拠）。
- **捨てた案**:
  - `geminiClient.ts` で `supabase`（anon）を残したまま `supabaseAdmin` を別名追加する案 → 同ファイル内の未使用内部関数 `trackApiUsage`（`api_usage_logs`）も含めサーバー専用モジュール（`crypto` 使用）であり、既存 `04_PORTAL/src/lib/` 5ファイルがすべて `import { supabaseAdmin as supabase } from './supabaseAdmin'` で統一されているため既存パターンへ統一する案を採用。
  - マイグレーションで `ALTER TABLE IF EXISTS` と生の `REVOKE ALL` を並べる案 → PostgreSQL の `REVOKE` 文には `IF EXISTS` 構文がなくテーブル不在環境で `42P01` 失敗停止（`scripts/migrate.mjs` の `ALREADY_EXISTS` 対象外）となるため、`DO $$` ＋ `pg_tables` 存在チェック ＋ `EXECUTE format(...)` 方式を採用。
- **再利用可能な3行ナレッジ**:
  - `04_PORTAL/src/lib/` のサーバー専用モジュールは `import { supabaseAdmin as supabase } from './supabaseAdmin'` で統一されており、この1行差し替えで RLS 適用後の全クエリを最小差分で service_role 優先へ移行できる。
  - PostgreSQL の `REVOKE ALL ON TABLE` には `IF EXISTS` 構文が無いため、テーブル不在環境でも落ちないマイグレーションを書くには `DO $$` 内で `pg_tables` 存在確認＋`EXECUTE format(...)` を使うのが安全かつ冪等。
  - `05_PILOT/src/lib/supabaseClient.ts` は既に `SUPABASE_SERVICE_ROLE_KEY` 優先のため、`champion_power_spikes` を `REVOKE ALL FROM anon, authenticated` しても `05_PILOT` の `/api/lol/matchup-blueprint` は正常動作する。
- `[要検証]`: シェル解禁後に以下を実施して実値確認すること：
  - `ls 04_PORTAL/supabase/migrations/14* 04_PORTAL/supabase/migrations/68*` で `148` の番号重複がないこと、および `migration 68` の実ファイル（既存ポリシー `DROP POLICY` 有無など）と書き方に齟齬がないことを照合する。
  - `cd 04_PORTAL && npx tsc --noEmit && npm test`
  - `python3 .claude/skills/supabase-migration-lint/scripts/check_migration_safety.py 04_PORTAL/supabase/migrations/148_rls_gemini_cache_and_power_spikes.sql`
  - マイグレーション適用後、本番 Supabase で両テーブルの `pg_tables.rowsecurity = true`、不要ポリシー残存なし、および `04_PORTAL` Gemini キャッシュ読み書き正常動作を確認する。
- `[継続ウォッチ]`: `04_PORTAL/docs/PORTAL_DESIGN.md` 第8.2節の「Supabase 全テーブルの網羅棚卸し ＆ RLSポリシー一覧化」と連動し、他にも anon 開放が残る内部テーブルがないかシェル解禁後に全量監査する。
- `[発信候補]`: なし（内部セキュリティ・RLS是正）。

### ✅ 【横断】判断確定済み7件の一括実装 ＆ 設計書同期（03:15 JST）

- **実施内容**:
  - サブエージェント禁止・シェル禁止・コミット/プッシュ禁止・カジノ供給は保留（未着手）の制約下で、判断確定済み7件を実コード・テスト・設計書（`PORTAL_DESIGN.md` / `PILOT_DESIGN.md` / `BOT_DESIGN.md` / `KTM_DESIGN.md` / `TODO.md`）へ一括反映した。
  - **1. 格下サポート（現行実装へ仕様コメント・UIフラグ・Bot判定を統一）**:
    - [`04_PORTAL/src/lib/balancer/tierBand.ts`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/lib/balancer/tierBand.ts#L1-L15): 冒頭仕様コメントを「フラグ設定に関係なく上位帯全員を中初級帯補充候補、オフレーン制限（`NON_PRIMARY` / `STRICT_OFFROLE`）維持」へ統一。
    - [`04_PORTAL/src/app/balancer/page.tsx`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/balancer/page.tsx#L73-L79): `forceOffroleForLowerBand` の `Boolean(p.allow_lower_support)` 依存を撤去し、中初級帯へ入る上位帯全員へオフレーン制限が確実に適用されるよう統一（確認ダイアログ文言も更新）。
    - UIフラグ撤去・文言統一: [`PlayerListTable.tsx`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/balancer/_parts/PlayerListTable.tsx)（`🔽 サポ可` バッジ・`🔽 中初級サポ許可` チェックボックス撤去）、[`TableSplitPanel.tsx`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/balancer/_parts/TableSplitPanel.tsx)、[`PageSections.tsx`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/balancer/_parts/PageSections.tsx)、[`PlayerTableDesktop.tsx`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/ktm-admin/_admin/PlayerTableDesktop.tsx)（`初中級サポ` 列撤去・`colSpan` 9→8修正）、[`ktm-admin/page.tsx`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/ktm-admin/page.tsx)。
    - Bot 側統一: [`recruitmentStatus.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/utils/recruitmentStatus.js#L549-L561)（`evaluateCombinedStatus`）・[`eventNotify.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js#L934-L936)（`specForLower`）の `allow_lower_support` 絞り込みを撤去し、[`dry_run_recruitment_status.mjs`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/scripts/dry_run_recruitment_status.mjs) および [`bot_bugfixes.test.mjs`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/tests/bot_bugfixes.test.mjs) を統一仕様へ更新。
  - **2. 自己紹介取り込み（維持確定・設計書記録）**:
    - `/api/onboarding/process-intro`・管理画面手動取り込み・Bot `intro_watch` を `/welcome` 登録ボタンのフォールバックとして残す決定を [`PORTAL_DESIGN.md`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/docs/PORTAL_DESIGN.md) 第7章・第8章および [`KTM_DESIGN.md`](file:///home/hatch/workspace/ktm-clean/02_FACTORY/KTM_DESIGN.md) 第5章・第6章へ記録。
  - **3. `REMAKE_SEC`（5分＝300秒を正としてコメント修正）**:
    - [`05_PILOT/src/app/api/coach/mission/route.ts`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/app/api/coach/mission/route.ts#L21-L22) のコメント「3分未満」を「5分（300秒）未満の試合（リメイク・極端な早期終了）は判定に使わない」へ修正し、[`PILOT_DESIGN.md`](file:///home/hatch/workspace/ktm-clean/05_PILOT/docs/PILOT_DESIGN.md) へ確定反映。
  - **4. 連敗集計UI（スタッツ分析タブへ移設）**:
    - [`05_PILOT/src/app/coach/LossStreakStatsCard.tsx`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/app/coach/LossStreakStatsCard.tsx) を新設し、現役の「同一セッション内の連敗別勝率（95%信頼区間・Wilson区間）」と「連敗ストッパー安全装置（2連敗15分 / 3連敗以上30分タイマー）」を独立コンポーネント化。
    - [`StatsAnalyzerTab.tsx`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/app/coach/StatsAnalyzerTab.tsx)（`/coach?tab=analyzer`）へ常時配置し、旧自己記録折りたたみ内の [`MySoloQDashboard.tsx`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/app/coach/MySoloQDashboard.tsx) から重複ブロックを除去して移設案内リンクを追加。
  - **5. Bot Cron 統合（5分毎相乗りへ1本化し4枠を解放）**:
    - [`03_SYSTEMS/ktm_bot/wrangler.toml`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/wrangler.toml) の `[triggers] crons` を `"*/5 * * * *"` の1本へ統合（Workers Free 5本上限のうち4枠を解放）。
    - [`03_SYSTEMS/ktm_bot/src/handlers/scheduled.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/scheduled.js) に `PERIODIC_CUSTOM_PIGGYBACK_JOBS` / `runPeriodicCustomPiggybackJob` / `runAllPeriodicCustomPiggybackJobs` を追加し、水12:00（`weekly_recruit`）・金19:00＆土日17:00（`event_notify`）・土日20:00（`check_2000`）を JST 10分窓＋`bot_cron_runs` 当日冪等（`status=in.(running,success)` スキップ、`error` 時のみ次ティック再試行）＋`pg_cron` 保険/見張り互換の個別記録付きで `*/5` 相乗りへ配線。回帰テストを [`bot_bugfixes.test.mjs`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/tests/bot_bugfixes.test.mjs) に追加。
  - **6. 裏方API移設（ポータル側裏方ジョブをパイロットへ移設）**:
    - `05_PILOT` 側へ [`knowledgeFreshness.ts`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/lib/knowledgeFreshness.ts)・[`adminNotify.ts`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/lib/adminNotify.ts)・[`/api/cron/freshness-check`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/app/api/cron/freshness-check/route.ts)・[`/api/cron/soloq-trends`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/app/api/cron/soloq-trends/route.ts)・[`/api/push/notify-admin`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/app/api/push/notify-admin/route.ts) を新設し、[`05_PILOT/src/proxy.ts`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/proxy.ts) の `BEARER_ALLOWED_PATHS`（`PILOT_SECRET_TOKEN` / `CRON_SECRET` / `SUPABASE_SERVICE_ROLE_KEY` 定数時間比較、および `/api/push/notify-admin` 移行互換 `x-bot-secret`）へ登録。
    - 全呼び出し元を `05_PILOT` へ切替：Bot [`config.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/config.js)（`getPilotUrl` 新設）・[`pilotDigestDm.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/jobs/pilotDigestDm.js)・[`scheduled.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/scheduled.js)（`runCoachDailyJob` → `05_PILOT /api/cron/soloq-coach`）、[`.github/workflows/portal-weekly-crons.yml`](file:///home/hatch/workspace/ktm-clean/.github/workflows/portal-weekly-crons.yml)（`freshness-check` / `soloq-trends` → `05_PILOT`）、[`.github/workflows/edge-cloud-worker.yml`](file:///home/hatch/workspace/ktm-clean/.github/workflows/edge-cloud-worker.yml)・[`scripts/edge_cloud_worker.py`](file:///home/hatch/workspace/ktm-clean/scripts/edge_cloud_worker.py)・[`03_SYSTEMS/v2_CORE/_LOL/herald.py`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/v2_CORE/_LOL/herald.py)（ワーカー通知 → `05_PILOT /api/push/notify-admin`）。既存移設済みの `soloq-coach-poll.yml`・`soloq-history-sync.yml` も含め4系統すべて `05_PILOT` 完結を確認し、旧04ルート4件には移設済み注記を付与、[`TODO.md`](file:///home/hatch/workspace/ktm-clean/02_FACTORY/TODO.md) を同期。
  - **7. リプレイ道筋（ルート・メニュー・パネル撤去）**:
    - [`Sidebar.tsx`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/components/Sidebar.tsx) から `replay-paths` 項目削除、[`ktm-admin/page.tsx`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/ktm-admin/page.tsx) から `paths` タブと `ReplayPathsPanel` 参照を全撤去。
    - シェル禁止のため物理ファイル削除の代替として、[`replay-paths/page.tsx`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/replay-paths/page.tsx) を `notFound()` 化、[`api/replay-paths/route.ts`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/api/replay-paths/route.ts)・[`api/admin/replay-paths/queue/route.ts`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/api/admin/replay-paths/queue/route.ts) を `410 Gone` 化、[`ReplayPathsPanel.tsx`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/ktm-admin/ReplayPathsPanel.tsx) を未使用空スタブへ縮退。
- **捨てた案**:
  - 格下サポートを `allow_lower_support` フラグ必須へ巻き戻す案 → バランサー本体（`tierBand.ts`）が既に上位全員候補＋オフレーン制限で実運用されており、フラグ管理の運用負担が増えるため現行実装へ統一する案を採用。
  - `04_PORTAL` 側の旧裏方APIルート（`soloq-coach` / `soloq-trends` / `freshness-check` / `push/notify-admin`）を即座に410化する案 → ローカル `.env` やデプロイ時間差による一時的な通知欠落を防ぐため、全呼び出し元を `05_PILOT` へ切り替えた上で旧04ルートは移設済み注記付きで互換残置する案を採用。
  - Bot の `*/5` 相乗り冪等ガードで `status` を問わず当日レコードがあればスキップする案 → 12:00 ティックで一時エラーになった場合に 12:05 ティックで自動救済できなくなるため、`status=in.(running,success)` のみスキップする方式を採用。
- **再利用可能な3行ナレッジ**:
  - バランサー仕様（フラグ廃止＋上位全員補充候補）を統一するときは、UIバッジや `tierBand.ts` だけでなく、APIペイロードの `forceOffroleForLowerBand` 計算と Bot 側 `recruitmentStatus.js` / `eventNotify.js` まで横串で揃えないと、オフレーン制限漏れや合同卓判定ズレが残る。
  - Cloudflare Cron を `*/5` の1本へ相乗り統合する際は、各ジョブを独立 `try/catch` と `bot_cron_runs` の個別 `job` 名記録（`running`/`success` 冪等）で包むことで、既存の `pg_cron` 保険・見張り機構を無改造のまま維持しつつ Cron 枠を解放できる。
  - 複数環境（Bot / GitHub Actions / ローカルPython）が叩く裏方APIを別アプリへ移設するときは、移行先ゲート（`05_PILOT/src/proxy.ts`）側で新旧トークン（`PILOT_SECRET_TOKEN` / `CRON_SECRET` / `SERVICE_ROLE_KEY` / `x-bot-secret`）を定数時間比較で並列受理すると、シークレット設定タイミングのズレによる無停止障害を防げる。
- `[要検証]`: シェル解禁後に以下を実行し全パス＆不要ファイル物理削除を完了すること：
  - リプレイ道筋の物理ファイル削除: `rm -rf 04_PORTAL/src/app/replay-paths 04_PORTAL/src/app/api/replay-paths 04_PORTAL/src/app/api/admin/replay-paths 04_PORTAL/src/app/ktm-admin/ReplayPathsPanel.tsx`
  - Portal 検証: `cd 04_PORTAL && npx tsc --noEmit && npm test`
  - Pilot 検証: `cd 05_PILOT && npx tsc --noEmit && npm test`
  - Bot 検証: `cd 03_SYSTEMS/ktm_bot && node --check src/config.js src/handlers/scheduled.js src/handlers/jobs/pilotDigestDm.js src/handlers/jobs/eventNotify.js src/utils/recruitmentStatus.js && npm run dryrun:recruitment && node --test tests/bot_bugfixes.test.mjs && npx wrangler deploy --dry-run --outdir=/tmp/bot_bundle`
  - Python 構文検証: `python3 -m py_compile scripts/edge_cloud_worker.py 03_SYSTEMS/v2_CORE/_LOL/herald.py`
- `[継続ウォッチ]`: カジノ・コイン供給バランスの見直しは保留（今回未変更）。また `05_PILOT` の Vercel 環境変数に `CRON_SECRET` / `PORTAL_BOT_SECRET`（または各呼び出し元の `PILOT_SECRET_TOKEN`）が揃っているかデプロイ時に確認し、完全移行後に旧 `04_PORTAL` 側裏方4ルートの撤去を検討する。
- `[発信候補]`: なし（システム横断の仕様統一・アーキテクチャ整理）。

### 🛠️ 【横断】判断不要のバグ修正9項目（Portal / Pilot / Bot）の一括対応 ＆ 設計書同期（02:55 JST）

- **実施内容**:
  - 範囲限定（判断不要の9項目＋該当設計書＋回帰テスト＋本ログのみ）・サブエージェント禁止・シェル禁止・コミット/プッシュ禁止の制約下で、ポータル・パイロット・Bot の全9項目を一括修正・棚卸しした（判断が必要な8領域：格下サポート・自己紹介取り込み・`REMAKE_SEC`・連敗UI・cron・カジノ・裏方移設・リプレイ削除には一切未着手）。
  - **ポータル（`04_PORTAL`）**:
    1. **ログアウト時 `admin_session` 同時破棄（[`logout/route.ts`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/api/auth/logout/route.ts)）**: `USER_SESSION_COOKIE`（`ktm_user_session`）と `ADMIN_SESSION_COOKIE`（`admin_session`）の両方を `cookieStore.delete` および `maxAge: 0`（`httpOnly: true`, `sameSite: 'lax'`, 本番 `secure: true`, `path: '/'`）で同時破棄するよう修正（相対パスインポート厳守）。
    2. **`/api/push/subscribe` 管理者認証必須化（[`push/subscribe/route.ts`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/src/app/api/push/subscribe/route.ts)）**: `scope` をトリム正規化し、`"general"` 以外の特権スコープ（`"admin"` 等）指定時は `verifyAdminSession(req)` を必須化、未認証時は `401` 拒否へ是正。
    3. **SPEC 01 ファイルパス特定 ＆ 設計書突合（[`PORTAL_DESIGN.md`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/docs/PORTAL_DESIGN.md)）**: 正本パスを [`04_PORTAL/docs/specs/01-numbers-and-labels-SPEC.md`](file:///home/hatch/workspace/ktm-clean/04_PORTAL/docs/specs/01-numbers-and-labels-SPEC.md) と特定し実コードと全4課題突合（①`rewards.ts` SSoT 定数化済※`GuidePortalTab.tsx` L167 に `+600pt` 1箇所残存を注記、②`roleUtils.ts` `JG` 統一済、③`MatchHistoryPanel.tsx` 初期50件/+50件一致、④`championMetadata.ts` 全173体確定）。項目1〜3の反映と第8.2節の未決整理を実施。
  - **パイロット（`05_PILOT`）**:
    4. **`hud.lastSeenIso` 誤参照修正（[`api/system/status/route.ts`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/app/api/system/status/route.ts#L47-L53)）**: `workerRow?.updated_at || null` → `hudRow?.updated_at || null` へ修正。
    5. **`note_drafts` 未生成修正（[`compile_champions.mjs`](file:///home/hatch/workspace/ktm-clean/05_PILOT/scripts/compile_champions.mjs#L384-L404)・[`compile_note_drafts.mjs`](file:///home/hatch/workspace/ktm-clean/05_PILOT/scripts/compile_note_drafts.mjs#L23-L35)）**: `main()` 冒頭（`syncCurrentPatch()` 直後、Zero Egress 早期 `return` より前）へ `runCompileNoteDraftsSafe()` を配置し、事前生成済みキャッシュ存在時や早期 `return` 時でも Egress 0MB のまま `note_drafts.json` が毎回生成されるよう修正（重複呼出を除去し、`DRAFTS_DIR` 不在時フォールバックでも `public/data/note_drafts.json` へ同時出力するよう統一）。
    6. **`/tools/*` 棚卸し ＆ 設計書更新（[`PILOT_DESIGN.md`](file:///home/hatch/workspace/ktm-clean/05_PILOT/docs/PILOT_DESIGN.md)）**: `DAILY_LOG.md`（2026-11-15）より `05_PILOT/src/proxy.ts` の `/tools/*` 除外は削除済み `05_PILOT/public/tools/career-tracker.html` の残骸であることを特定。`05_PILOT` 内の候補ファイル不在・ナビ参照ゼロを確認（`logic-simulator.html` は `04_PORTAL` 側のみ）し、シェル解禁後の `find 05_PILOT -path '*/tools*'` 機械確認→`proxy.ts` 除外撤去の方針および項目4・5の解消を設計書へ反映。
  - **Bot（`03_SYSTEMS/ktm_bot`）**:
    7. **`/ranking` 全件取得化（[`ranking.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/ranking.js#L18-L24)）**: `ktm_players` の `limit=50` を撤去し `fetchSupabaseAll` へ変更（98名中51位以下の中初級層脱落を解消）。
    8. **`secret_match_*` の Deferred 化（[`registrationMentorship.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/buttons/registrationMentorship.js#L250-L317)）**: 3分岐（`accept`/`decline_all`/`decline`）を同期 `type: 7` 成功断定から Deferred（`type: 6`）へ統一。`fetchPortalAPI` 成功確定後のみ `patchInteractionResponse` で結果反映（成立時はスレッドURL表示）＆ボタン撤去、失敗時はボタン温存＋本人 Ephemeral 通知＋`notifyAdminError` を送信。
    9. **URL解決 ＆ タイムアウト統一**: `executeMentorshipClaim`（[`components.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/components.js#L79-L137)）を `fetchPortalAPI` へ統一し、[`ranking.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/ranking.js)・[`bet.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/bet.js)・[`embeds.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/ui/embeds.js)（`createRecruitButtons(metadata, portalUrl)` ＆ 全呼出元 `commands.js`/`components.js`/`modals.js`/`adminQuickActions.js`/`recruitCard.js`/`periodicRecruit.js`/`recruitEntryPanel.js`/`maintenance.js`）を `getPortalUrl(env)` へ統一。さらに生 `fetch()` 抜け箇所全件（`api.js`, `discordRoles.js`, `alert.js`, `periodicChannelTopic.js`, `introWatcher.js`, `index.js`, `commands.js`, `adminQuickActions.js`, `recruitCard.js`, `periodicRecruit.js`）へ `AbortSignal.timeout` を付与。[`BOT_DESIGN.md`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/docs/BOT_DESIGN.md) 同期および [`tests/bot_bugfixes.test.mjs`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/tests/bot_bugfixes.test.mjs) への回帰テスト追記を実施。
- **捨てた案**:
  - `05_PILOT/src/proxy.ts` から今すぐ `/tools/` 除外コードまで削除する案 → シェル禁止環境ではディレクトリ機械走査による0件証明ができず、想定外の静的ファイルが隠れていた場合に破損するリスクがあるため不採用とし、今回は根拠付き棚卸しと設計書反映にとどめた。
  - `05_PILOT/scripts/compile_champions.mjs` の各早期 `return` 直前（4箇所）へ `compileNoteDrafts()` を個別コピー配置する案 → 将来の早期 `return` 追加時に再発するため、`syncCurrentPatch()` と同じ `main()` 冒頭へ1箇所集約する案を採用。
  - `/api/push/subscribe` で `scope === 'admin'` のみを厳密一致ガードする案 → 大文字・前後空白や将来の特権スコープ抜け道を塞ぐため、`scope` トリム後の `requestedScope !== 'general'` で統一的に `verifyAdminSession(req)` を要求する案を採用。
- **再利用可能な3行ナレッジ**:
  - Zero Egress ガードのように冒頭で早期 `return` するビルド前処理スクリプトに、Supabase 非依存のローカル生成処理（`compileNoteDrafts` 等）を末尾配置すると常にスキップされるため、ローカル完結処理は必ず早期 `return` より前の冒頭に集約すべき。
  - Discord Interaction ボタンで外部 API を呼ぶ場合、同期 `type: 7` で成功断定＆ボタン撤去すると失敗時に再試行不能になるため、`type: 6`（Deferred）→ 成否確認 → 成功時のみ `PATCH` でボタン撤去、失敗時はボタン温存＋Ephemeral 通知＋管理者アラートを標準型とする。
  - URL 解決ヘルパー（`getPortalUrl(env)`）や API ラッパー（`fetchPortalAPI`）を導入した際は、ボタン用リンク生成や単発 `fetch()` の例外箇所が残らないよう横串で統一しておくと、ステージング切替や上流ハング耐性が崩れない。
- `[要検証]`: シェル解禁後に以下を実行し全パスを確認すること：
  - `cd 04_PORTAL && npx tsc --noEmit`
  - `cd 05_PILOT && npm run compile:note && node scripts/compile_champions.mjs && npx tsc --noEmit && npm test`
  - `find 05_PILOT -path '*/tools*'`（0件確認後に `05_PILOT/src/proxy.ts` から `/tools/` 認証除外を撤去）
  - `cd 03_SYSTEMS/ktm_bot && node --check src/index.js src/handlers/ranking.js src/handlers/bet.js src/handlers/components.js src/handlers/commands.js src/handlers/modals.js src/handlers/buttons/registrationMentorship.js src/handlers/buttons/adminQuickActions.js src/handlers/buttons/recruitCard.js src/handlers/buttons/periodicRecruit.js src/handlers/jobs/introWatcher.js src/handlers/jobs/maintenance.js src/ui/embeds.js src/utils/api.js src/utils/discordRoles.js src/utils/alert.js src/utils/periodicChannelTopic.js src/utils/recruitEntryPanel.js && node --test tests/bot_bugfixes.test.mjs && npx wrangler deploy --dry-run --outdir=/tmp/bot_bundle`
- `[継続ウォッチ]`: `04_PORTAL/src/app/guide/tabs/GuidePortalTab.tsx` L167 の「カスタム勝利時+600ptへ爆増」表記（SPEC 01 突合で検出した軽微残存1箇所）を次回のガイド文言整理時に `コイン` 表記へ揃えるか確認する。
- `[発信候補]`: なし（内部バグ修正・セキュリティ是正・設計書同期のため）。

### 🛠️ 【03_SYSTEMS/ktm_bot】Bot確定バグ6件の一括修正 ＆ 回帰テスト追加（02:35 JST）

- **実施内容**:
  - 範囲限定（`03_SYSTEMS/ktm_bot` のみ）・サブエージェント禁止・シェル禁止・コミット/プッシュ禁止の制約下で、[`BOT_DESIGN.md`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/docs/BOT_DESIGN.md) 第8章の確定バグ6件を修正し、ドライラン検証の拡張およびユニットテストを新設した。
  - 1. **未定義変数 `now` 参照の修正（[`eventNotify.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js#L1125-L1135)）**:
    - `checkCustomStatusAt2000()` 末尾の `syncPeriodicChannelTopic(env, { summaries: [summary], force: true, now })` で未定義変数 `now` が同期 `ReferenceError` を投げていた箇所を `now: new Date()` へ修正（`nowJst` ではなく UTC エポック基準の通常 `Date` を渡し二重+9h加算を防止）。
  - 2. **`isAllCancelled` 誤クローズの修正（[`eventNotify.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js#L36-L46)）**:
    - `!d.isReady` 短絡判定を廃止し、純粋関数 `resolveCheck2000CardAction(decisions)` を追加。全決定が `type === 'CANCEL'` の場合のみ `'close'`（カード締切）、1つでも `isReady === true` があれば `'redraw_confirmed'`（LoL ID表示再描画）、`SPECTATOR_REQUEST` / `HELP_RECRUIT` 等の継続募集状態や空配列は `'keep_open'` として誤クローズおよび未確定時IGN表示を防止。
  - 3. **月曜締切と水曜前回カード削除の競合解消（[`periodicCards.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/jobs/periodicCards.js#L136-L250)・[`scheduled.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/scheduled.js#L597-L666)）**:
    - `periodicCards.js` に `isPeriodicCardEmbed` / `filterOpenPeriodicCards` / `filterStalePeriodicCards` / `closeOpenPeriodicCards` を追加し、`closePeriodicCard(env, channelId, messageId, existingMessage)` を既存メッセージ受領・DB冪等同期対応に拡張。
    - `scheduled.js` の月曜 09:00〜09:09 相乗り枠および `weekly_report` 分岐の自前 `PATCH`（DB 未更新＆フィルタ前4件切り捨て）を `closeOpenPeriodicCards(env)` へ統一し、月曜時点で確実に Discord クローズ＋DB `recruitments.status = 'closed'` 化されるよう修正。
    - 水曜 12:00 の `closePreviousPeriodicRecruitments()` を `filterStalePeriodicCards(recent, targets)` へ切り替え、`isClosedCard(m)` による過去週カード除外を撤廃（月曜締切済み・土日20:00中止済みの先週カードも確実に物理削除＋DBクローズ、今週分日付ラベルを持つカードは保持）。
  - 4. **`spectator_accept` カードID誤参照の修正（[`eventNotify.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js#L18-L25)・[`periodicRecruit.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/buttons/periodicRecruit.js#L298-L558)）**:
    - `buildSpectatorAcceptCustomId(dayKey, lobbyKey, cardMessageId)` で 20:00 観戦依頼ボタンの `custom_id` 末尾へ親定期募集カードID（`summary.messageId`）を埋め込むよう変更（ロビー別・合同1卓の両経路）。
    - `resolveTargetCardMessageId({ customIdCardId, message })` を追加し、埋め込みID → Embed付き本体カードID → 返信通知の `message_reference.message_id`（旧ボタン後方互換）の順で対象カードを解決。カード未特定・Embed欠損・`isClosedCard(msg)` ガードおよびエラー時 `notifyAdminError`＋Ephemeral 通知を追加。
  - 5. **`HELP_RECRUIT` カードID誤参照の修正（[`eventNotify.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/jobs/eventNotify.js#L27-L34)・[`periodicRecruit.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/buttons/periodicRecruit.js#L560-L635)）**:
    - `buildHelpRecruitCustomId(joinPrefix, cardMessageId)` で 20:00 助っ人急募ボタンに `${joinPrefix}:single:${cardMessageId}` を生成（ロビー別・合同1卓の両経路）。
    - `join_periodic` ハンドラ側も `resolveTargetCardMessageId` で親定期募集カード本体を解決し、`isLegacyPeriodicCard(msg)` / `isClosedCard(msg)` ガードを追加。別メッセージ（助っ人急募通知）経由でエントリーした場合は完了 Ephemeral フィードバックを返すよう改善。
  - 6. **`proxy_add_submit` DB未同期の修正（[`periodicRecruit.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/buttons/periodicRecruit.js#L315-L330)・[`periodicRecruit.js`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/src/handlers/buttons/periodicRecruit.js#L1055-L1200)）**:
    - `selectProxyAddTargets(targetUserIds, existingJoinedIds, maxCount)` を追加。DB駆動時は `getRecruitmentByMessageId` → `fetchActiveParticipants` → 追加対象ごとに `recordParticipant(..., { style: 'full', dayKey: 'all', lobby: 'all', primaryLane: null })` を実行し、`rebuildAdhocMetadataFromDb` で最新状態を再構築してカード `PATCH` するよう修正（次回ボタン押下での代理追加者消失を解消）。
    - 監査ログ `PROXY_ADD` を実際に追加されたメンバーのみへ絞り込み、0名追加時の Ephemeral 通知、および代理追加による満員成立時の報酬API・DB `closed` 化（ノーマル/ARAM）・確定メンション・末尾パネル再投稿まで整合。
  - 7. **テスト追加・更新**:
    - 既存ドライラン [`dry_run_recruitment_status.mjs`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/scripts/dry_run_recruitment_status.mjs) にセクション8（確定バグ6件の回帰検証）を追加。
    - `node:test` 単体・結合テスト [`tests/bot_bugfixes.test.mjs`](file:///home/hatch/workspace/ktm-clean/03_SYSTEMS/ktm_bot/tests/bot_bugfixes.test.mjs) を新規作成（6件すべての純粋ロジック＋`fetch` スタブ経由の非同期ハンドラ挙動検証）。
- **捨てた案**:
  - `HELP_RECRUIT` や `spectator_accept` をカード本体への URL リンクボタンのみへ退行させる案 → 20:00 通知からワンタップで第1戦へ合流できる体験を損なうため不採用とし、`custom_id` へのカードID埋め込み＋旧ボタン `message_reference` フォールバック＋`isClosedCard` ガードでワンタップ体験を維持したまま根治した。
  - 月曜 09:00 締切で過去カードを物理削除する案 → 月曜に週末の結果・参加者を振り返る視認性が失われるため、月曜は `closePeriodicCard()` で灰色化＆DB `closed` 化にとどめ、翌水曜 12:00 の新カード投稿時に過去週カードを物理削除する既存ライフサイクルを正しく成立させる方式を採用。
- **再利用可能な3行ナレッジ**:
  - 返信通知など別メッセージへ本体カード操作ボタンを載せる場合、ハンドラで `interaction.message.id` を決め打ちすると 100% 誤参照するため、`custom_id` へのカードID埋め込み＋`embeds.length > 0` 判定＋`message_reference.message_id` フォールバックの3段解決＋`isClosedCard` ガードをセットで入れるべき。
  - 前段ジョブ（月曜締切）と後段ジョブ（水曜削除）が同じカードへ作用するときは、後段の対象抽出に前段が付与した状態フラグ（`isClosedCard`）の除外条件を入れず、週次識別子（今週分の日付ラベル保持）で切り分けるのが安全。
  - DB 台帳を SSoT とする募集カードでは、通常参加だけでなく代理追加（`proxy_add_submit`）などの補助導線も必ず `recordParticipant` → `rebuildAdhocMetadataFromDb` を通さないと、次回操作時に静かにロールバックされる。
- `[要検証]`: シェル解禁後に `cd 03_SYSTEMS/ktm_bot && node --check src/handlers/jobs/eventNotify.js src/handlers/jobs/periodicCards.js src/handlers/scheduled.js src/handlers/buttons/periodicRecruit.js && npm run dryrun:recruitment && node --test tests/bot_bugfixes.test.mjs` および `npx wrangler deploy --dry-run --outdir=/tmp/bot_bundle` を実行して全検証パスを確認する。
- `[継続ウォッチ]`: `BOT_DESIGN.md` 第8章の残り中優先度バグ（`/ranking` の `ktm_players` `limit=50`、`secret_match_*` の Deferred 化、`getPortalUrl(env)` / 生 `fetch` タイムアウト統一）を次バッチで対応し、設計書第8章のステータスも合わせて更新する。
- `[発信候補]`: なし（Bot 内部確定バグ修正のため）。

### 🧪 【05_PILOT】`matchClassification.test.ts` テスト失敗（`actual -1300 expected -200`）の修正（00:05 JST）

- **実施内容**:
  - 範囲限定・サブエージェント禁止・シェル禁止・コミット/プッシュ禁止の制約下で、[`matchClassification.test.ts`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/lib/__tests__/matchClassification.test.ts) のテストケース「Match-V5のmatch+timelineからextractTeamGoldDiffsAtMinuteとclassifyMatchFromMatchDataが一貫動作する」の失敗（`selfGoldDiff`: `actual -1300 expected -200`）を実コードと突合して原因特定・修正した。
  - **実装 vs テストの判断（実装が正しく、テスト側ヘルパーのバグ）**:
    - 実装側 [`matchClassification.ts`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/lib/matchClassification.ts#L498-L506) の `extractTeamGoldDiffsAtMinute` は `p.teamPosition || p.individualPosition || p.lane` の優先順位でレーンを解決している。これは Riot Match-V5 生データ（SUP でも `lane: 'BOTTOM'` になるため確定ロールの `teamPosition` 優先が必須）および [`laneDiffAnalyzer.ts`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/lib/laneDiffAnalyzer.ts#L102-L103)・[`riot.ts`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/lib/riot.ts#L334-L341) の標準仕様と完全に一致しており、実装が正しい。
    - 一方、テスト側 [`matchClassification.test.ts`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/lib/__tests__/matchClassification.test.ts#L26-L52) の `makeParticipant` ヘルパーが `lane: 'JUNGLE'` と `teamPosition: 'JUNGLE'` の両方を固定デフォルトで持っていたため、テスト内で `lane` のみ（`TOP`/`MIDDLE`/`BOTTOM`/`UTILITY`）を上書きした参加者全員に `teamPosition: 'JUNGLE'` が残留していた。その結果、敵対面の検索で先頭の敵（`participantId: 6` `e-top`, `totalGold: 4700`）が誤って `JUNGLE` として一致し、`3400 - 4700 = -1300`（本来は `e-jg` `3600` との差 `-200`）になっていた。
  - **修正内容**:
    - [`matchClassification.test.ts`](file:///home/hatch/workspace/ktm-clean/05_PILOT/src/lib/__tests__/matchClassification.test.ts#L26-L52) の `makeParticipant` を修正し、`teamPosition` が未指定の場合は `lane`（または既定 `'JUNGLE'`）へ自動追従するように変更（`teamPosition` 明示指定・`undefined` 指定も尊重）。これにより対象テストおよび同ファイル内の他テストケース（`TOP` レーン指定のトロール検知等）のフィクスチャ矛盾も一括解消した。
- **捨てた案**:
  - 実装側 `extractTeamGoldDiffsAtMinute` の優先順位を `lane` 優先へ変える案 → Riot Match-V5 生データでは ADC/SUP の両方に `lane: 'BOTTOM'` が入るため本番で対面誤認バグを生むので不採用。
- **再利用可能な3行ナレッジ**:
  - Match-V5 のテスト用フィクスチャ生成関数で `lane` と `teamPosition` のような相関フィールドに固定デフォルトを両方置くと、片方だけ上書きしたテストで優先度の高い旧デフォルト値が残留して意図しない誤マッチを起こす。
  - 相関フィールドを持つテストビルダーでは、明示指定がない従属フィールド（`teamPosition`）を主フィールド（`lane`）から導出する設計にすべき。
  - Riot Match-V5 のロール解決は `teamPosition || individualPosition || lane` が全モジュール共通の正解（生データの `lane` 座標推定より確定ロール `teamPosition` を優先し、フラット形式では `lane` へフォールバック）。
- `[要検証]`: シェル解禁後に `cd 05_PILOT && npm test` を実行し、`matchClassification.test.ts` の全テスト通過（特に `selfGoldDiff === -200` / `otherLanesGoldDiff === -3750`）を実値確認する。
- `[継続ウォッチ]`: なし。
- `[発信候補]`: なし（単体テストフィクスチャ修正）。


---

### 🛠️ 【05_PILOT】基盤・品質・性能の8項目横断修正・改善（2027-01-02 17:30 JST）

- **実施内容**（ユーザー「1〜8まで対応して」指示）:
  1. **本番Cron移設漏れ修正**: `05_PILOT/src/app/api/cron/freshness-check/route.ts` と `05_PILOT/src/app/api/push/notify-admin/route.ts` を `05_PILOT` へ正式配備し、廃止済み `soloq-trends` を `.github/workflows/portal-weekly-crons.yml` および `05_PILOT/src/proxy.ts` から除去。
  2. **Geminiモデル直指定5箇所の撤去**: `live-match/route.ts`, `deep-intel/route.ts`, `coach/ask/route.ts`, `coachPostGame.ts`, `matchupBlueprintSynthesizer.ts` から旧/429頻発モデルの直指定を外し、`geminiClient.ts` の `FALLBACK_MODELS` 優先順に統一。
  3. **49.88MB `champions_detail_map.json` のクライアント直import解消**: ファイル自体は単一SSoTのまま維持し、サーバーAPI `/api/champions/detail` を新設。`MatchupTab.tsx` は軽量 `champions_summary.json` へ、`useChampionDetailData.ts` / `pregameHelpers.ts` / `PregameBriefClient.tsx` はAPI＋キャッシュ経由へ移行（`page.tsx` に `detailLoading` 表示追加）。
  4. **API生エラー返却の一括是正**: `src/lib/apiError.ts`（`apiErrorResponse` / `isSafeUserErrorMessage` / `safeErrorLabel`）と単体テスト `apiError.test.ts` を新設し、API 57ファイル・89箇所＋`?.message` 8箇所の生エラー返却をログ記録＋安全な日本語レスポンスへ統一。
  5. **テストの実Gemini呼び出し隔離**: `knowledgeDecomposeHybrid.test.ts` の実APIテストを `RUN_LIVE_GEMINI_TESTS=1` オプトインに変更し、`npm test` の無料枠消費・タイムアウト遅延を解消。
  6. **ログアウトUI追加**: `GlobalNavbar.tsx`（PCドロップダウン／スマホドロワー）に確認付きログアウトボタンを追加し、`/api/auth/logout` へ接続。
  7. **1,000件上限＆タイムアウト補強**: `ops-dashboard/route.ts`（`tasks24h`, `pendingQueueRows`）と `scout-champion/route.ts`（`queueData`）へ `.limit(5000)` を付与し、`championRoster.ts` / `coachPostGame.ts` / `knowledgeCard.ts` / `nextMatchRule.ts` / `usePilotProfile.ts` の `fetch` に `AbortSignal.timeout` を追加。
  8. **アカウント別プロファイル注入＆設計書同期**: `coachPostGame.ts` の `getPlayerStylePromptContext()` を `Kazurin` 時のみ注入へ修正。`PILOT_DESIGN.md` の `/tools/*` 解消・`/api/champions/detail`・第8章決定19を同期。
- **捨てた案**:
  - `champions_detail_map.json` の分割・git除外 → `DECISIONS_DEFERRED.md` で見送り決定済みのため、単一SSoTのままサーバーAPI配信でクライアントバンドルのみ解消。
  - `04_PORTAL` 側の互換ルート（`freshness-check` / `push/notify-admin`）削除 → 非破壊方針のため残置。
- **再利用可能な3行ナレッジ**:
  - `champions_detail_map.json` のような巨大単一SSoT辞書はファイルを割らなくても、サーバーAPI1本（モジュールメモリキャッシュ）を挟むだけでクライアントバンドルから0件にできる。
  - `callGemini(prompt, { model })` に古いモデルを直指定すると `FALLBACK_MODELS` の最新優先順を先頭から潰して429率を悪化させるため、原則オプション省略で共通順に従わせる。
  - 実APIを叩くテストが1本混ざるだけで `npm test` 全体の速度と無料枠を食いつぶすため、`RUN_LIVE_*_TESTS=1` の明示オプトインで隔離する。
- `[要検証]`: デプロイ後に `/`・`/pregame` の詳細表示速度とログアウト動作、次回月曜Cronの `freshness-check` 200 OK を実測確認する。
- `[継続ウォッチ]`: `/api/knowledge/focus-champions` はローカル翻訳ツール用フックとして残置中。
- `[発信候補]`: なし（内部品質・性能改善）。

### 🛡️ 【横断】Dependabot脆弱性2件解消 ＆ 05_PILOT仕上げ3件対応（2027-01-02 17:35 JST）

- **実施内容**:
  1. **Dependabot高脆弱性2件（#138/#139）解消**（`1db07953`）: `03_SYSTEMS/ktm_bot/package.json` の `overrides` に `"ws": ">=8.23.4"` を追加して lockfile 更新（`wrangler` の破壊的ダウングレード回避）。`npm audit` 0 vulnerabilities、`dryrun:recruitment`・`wrangler deploy --dry-run` 全パス。
  2. **重いAPI 2本に `maxDuration = 60` 追加**: `knowledge/ingest/route.ts`・`soloq/recent-matches/route.ts`。
  3. **外部リンク `rel="noopener noreferrer"` 統一（4箇所）**: `ArticleDetailModal.tsx`・`ChampionHeroBanner.tsx`・`LolalyticsMatchupCard.tsx`・`KnowledgeIngestModal.tsx`。
  4. **ログ整理 ＆ 共通 `loading.tsx` 新設**: `geminiClient.ts`・`ingest/route.ts`・`ollamaClient.ts`・`getReviewBacklog.ts` の `console.log` 6箇所を `console.info` へ整理し、`05_PILOT/src/app/loading.tsx` を新設。
- **再利用可能な3行ナレッジ**:
  - `wrangler` の推移的依存（`miniflare -> ws`）の脆弱性は `npm audit fix --force` ではなく `package.json` の `overrides` でピン留めすると破壊的変更を回避できる。
  - Gemini や Riot 詳細取得ループを伴う API ルートは `export const maxDuration = 60;` を明示しておくと Vercel デフォルトタイムアウト事故を防げる。
  - ルート共通の `loading.tsx` を1枚置くだけで、App Router 全画面の遷移時体感待ち時間を軽減できる。
- `[要検証]`: GitHub Dependabot 画面で `#138`・`#139` が再スキャン後にクローズされたことを確認する。
- `[継続ウォッチ]`: なし。
- `[発信候補]`: なし。

### 🔌 【05_PILOT】エラー通知の05完結化・自動更新5件整理・本番疎通確認（2027-01-02 17:40 JST）

- **実施内容**:
  1. `05_PILOT/src/app/api/logs/error/route.ts` を新設し、`error.tsx` と `instrumentation.ts` を `05_PILOT` 完結（`admin_notifications`＋`DISCORD_PILOT_WEBHOOK_URL` 直結）へ移行。`instrumentation.ts` は Webhook 未配信時のみ旧ポータルへフォールバック。
  2. ローカルに残っていた正規の自動更新データ5件（`opgg_lane_meta.json`, `note_drafts.json`, `lol_dictionary.json`, `KNOWLEDGE_LINT_REPORT.md`, `champion_update_queue.json`）を別コミットで整理し、作業ツリーをクリーン化（未追跡 `logs/` は除外）。
  3. 本番 `https://ktm-pilot.vercel.app` へ `/login`・`/api/champions/detail`・`/api/cron/freshness-check`・`/api/push/notify-admin`・`/api/logs/error` の疎通確認を実施。
- **再利用可能な3行ナレッジ**:
  - `instrumentation.ts` からサーバー専用モジュールを呼ぶ際は `NEXT_RUNTIME === 'nodejs'` ガード内で動的 `import()` すると Edge バンドル境界エラーを防げる。
  - 同一オリジンの `/api/logs/error` へ切り替えることで `no-cors` / `text/plain` のハックが不要になり、`credentials: 'include'` でセッション保護下に置ける。
  - `git status` の自動更新ファイルは機能コミットと分けてコミットするとレビュー・履歴追跡が綺麗になる。
- `[要検証]`: なし（本番疎通結果はチャット報告参照）。
- `[継続ウォッチ]`: なし。
- `[発信候補]`: なし。

### 🧹 【05_PILOT】robots.ts・大型lib単体テスト5本・DBバッチ化（2027-01-02 17:45 JST）

- **実施内容**:
  1. `05_PILOT/src/app/robots.ts` を新設（`Disallow: /` で不要なクローラー負荷を防止）。
  2. 大型コアロジック5ファイルの純粋関数単体テストを新設：`riotHelpers.test.ts`・`tempoMetrics.test.ts`・`draftAdvisor.test.ts`・`postgameJgMetrics.test.ts`・`sessionAnalyticsCalculator.test.ts`。
  3. ループ内直列 Supabase クエリをバッチ化・並列化：`dict-health/verify/route.ts`（`bulk_enqueue_stale` を既存SELECT1回＋バッチINSERT、`bulk_verify` を10件チャンク `Promise.all`）、`tasks/retry-all/route.ts`（バッチINSERT＋`safeErrorLabel` 安全化）、`tasks/auto-retry/route.ts`（バッチINSERT）。
- **再利用可能な3行ナレッジ**:
  - バッチ `INSERT` が一意制約等で失敗した場合だけ個別 `INSERT` へフォールバックする構成にすると、通常時の高速化と部分成功の安全性を両立できる。
  - `proxy.ts` で `robots.txt` を除外していても実ファイル（`src/app/robots.ts`）が無いと404を返すため、個人コックピットでは `Disallow: /` を明示する。
  - 大型 `lib` でも外部I/Oに依存しない純粋関数から小さくテストを張ることで、リファクタ時の安全網を低コストで増やせる。
- `[要検証]`: デプロイ後に `https://ktm-pilot.vercel.app/robots.txt` が `200` で `Disallow: /` を返すことを確認する。
- `[継続ウォッチ]`: なし。
- `[発信候補]`: なし。

### 🎬 【動画解析・記事作成】禁止モデル撤去・旧URL削除・サブフォルダ対応（2027-01-02 17:55 JST）

- **実施内容**:
  1. `scripts/champion_researcher.py`: 既定モデルを `gemini-3.8-flash` へ更新し、禁止モデル（`gemini-3.1-flash-lite` / `gemini-2.5-flash`）除外＋多段フォールバックを導入。
  2. `scripts/extract_video_tactics.py`: `candidate_models` から禁止モデルを撤去し、最新優先順（`gemini-3.8-flash` → `3.7-flash` → `3-flash-preview` → `3.5-flash-lite`）へ統一。
  3. `scripts/youtube_worker.py`: 未使用の旧ポータルURL変数 `portal_url` を撤去。
  4. `05_PILOT/scripts/compile_note_drafts.mjs`: サブフォルダ（`vending_packs/` 等）の `.md` も再帰収集する `collectMarkdownFiles` を追加。
  5. あわせて `05_PILOT` の記事作成周り（`/api/knowledge/ingest`・`/api/knowledge/review`・`article_pipeline.py`・`reanalyze_article.py`・`/note`）を追点検し、モデル優先順・タイムアウト・エラー処理・キュー実測（直近100件 100/100 completed）とも正常であることを確認。
- **再利用可能な3行ナレッジ**:
  - 補助Pythonスクリプトはメインの `youtube_worker.py` のモデル更新から取り残されやすいため、定期点検で `gemini-` 文字列を横断grepすると禁止モデル残存を早期発見できる。
  - `compile_note_drafts.mjs` のように直下のみを読むスクリプトは `vending_packs/` 等の派生フォルダがUIから漏れるため、再帰走査＋相対パスIDにしておくと取りこぼしがない。
- `[要検証]`: なし。
- `[継続ウォッチ]`: 1時間超長尺アーカイブでのチャンク分割パイプラインE2E試行（`PILOT_DESIGN.md` 第9章）。
- `[発信候補]`: なし。

### 🛡️ 【品質向上・自動承認安全弁】数値矛盾・汎用誤分類の機械ゲート整備（2027-01-02 18:05 JST）

- **実施内容**:
  1. `05_PILOT/src/lib/articleQualityGuard.ts` を新設（`detectNumericDirectionMismatch` / `isGenericTopicMismatchedChampion`）。直近実例 `ID=45156`（増減矛盾）・`ID=45162`（汎用メンタル動画の `Ashe` 誤分類）を機械的にブロック。
  2. `05_PILOT/src/lib/knowledgeDecompose.ts`: プロンプトを「条件→行動→理由」の実戦文体・数値増減整合・字幕誤変換補正へ刷新し、品質ゲートに数値矛盾チェックを追加。`saveDecomposedInsights` で `analysis_meta`（`situation_tag` / `action_trigger` / `parent_id`）を継承保存。
  3. `05_PILOT/src/lib/autoApproveFilter.ts`: 将来の完全自動承認向けに数値矛盾・汎用テーマ誤分類の2ガードを追加。
  4. `scripts/article_pipeline.py`: 汎用テーマ誤分類の自動補正関数 `should_reset_generic_champion` と抽出プロンプト2ルールを追加。
  5. `05_PILOT/src/app/api/knowledge/ingest/route.ts`: 手動取り込みプロンプトを2027年基準・根拠限定・数値整合・実戦文体へ底上げ。
  6. `articleQualityGuard.test.ts`（TS）と `test_should_reset_generic_champion`（Python）を追加。
- **再利用可能な3行ナレッジ**:
  - 自動承認を拡大する前は、プロンプト改善だけでなく「大小関係の逆転」「汎用タイトル×単発チャンプ」のような決定論的機械ゲートを同じ関数で分解・自動承認の両方に張るべき。
  - 分解時に親記事の `situation_tag` / `action_trigger` を `analysis_meta` へ継承すると、将来のHUD・コーチ連動の素材ロスを防げる。
- `[要検証]`: 次回の動画解析・自動承認ログで `numeric_contradiction` / `generic_topic_champ_mismatch` の誤爆がないか確認する。
- `[継続ウォッチ]`: 1時間超長尺アーカイブでのチャンク分割パイプラインE2E試行。
- `[発信候補]`: なし。

### 🔁 【第2ラウンド品質向上】生成時自己検品 ＆ 分解記事facts/時刻継承（2027-01-02 18:10 JST）

- **実測レビュー結果（直近50件）**:
  - 最新 `v5`（6件）：逃げ言葉 0件、壊れた時刻 0件、英語タイトル 0件、`facts` 付与率 100%、時刻リンク率 100%（`ID=45164` の中身も実戦的で高水準）。
  - 発見した構造穴：① `article_pipeline.py` の生成時検品に数値増減矛盾チェックが無かった点、② 分解記事44件すべてで時刻リンク＆`analysis_meta.facts` が空になり教本スリム統合が効いていなかった点。
- **実施内容**:
  1. `scripts/article_pipeline.py`: `detect_numeric_direction_mismatch` を追加し、`_check_article_quality` でDB保存前に最大3回の自己修復リトライへ回すよう強化。
  2. `05_PILOT/src/lib/knowledgeDecompose.ts`: `buildChildInheritedFacts`・`ensureInsightTimestampLink` を追加し、親 `facts` の自動継承（最大6件・無ければ自身から1件）＋時刻リンク欠落時の自動補完＋`analysis_meta.facts` 永続化を実装。
  3. Python・TS 双方に単体テストを追加。
- **再利用可能な3行ナレッジ**:
  - 事後の承認フィルタだけでなく、生成時の品質検証（`_check_article_quality`）にも同じ決定論的ルールを入れると「保存前にAIが自分で直してくる」自己修復ループが回る。
  - 分解記事にも `analysis_meta.facts` を持たせると、`knowledgeIntegrate.ts` のスリム統合（出典＋1行ルール＋時刻リンク）がそのまま効いて教本肥大化も防げる。
- `[要検証]`: なし。
- `[継続ウォッチ]`: 次回生成バッチでの分解記事 `facts_count` と時刻リンク付与率を定点観測。
- `[発信候補]`: なし。
