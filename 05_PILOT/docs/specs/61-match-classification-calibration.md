# SPEC 61: 試合分類の閾値較正（手段整備）

## 目的
試合分類（拾い勝ち / 不可抗力負け / 勝負試合）の閾値 `MATCH_CLASSIFICATION_THRESHOLDS`
（`src/lib/matchClassification.ts`）を、推測ではなく実試合データの分布で較正できる手段を整備する。
本SPECの範囲は「較正を実行できる状態にすること」まで。較正そのもの（実データ取得・閾値変更）は
認証情報と本人の判断が要るため含まない。閾値は本SPECでは一切変更しない。

## 現状
- 分類は決定的判定で、閾値は `MATCH_CLASSIFICATION_THRESHOLDS` に集約済み。
  現行値: 15分チームG差 ±3500 / 他4レーンG差 ±3000（崩壊併用も -3000）/
  15分他味方デス 8回 / 自分対面G差ガード -1500 / 拾い勝ち自分ガード 0G・KP40%・与ダメ割合15%。
  これらは既存基準（`REVIEW_GROUNDING_THRESHOLDS` / `coachTrends` 等）との整合で決めた値であり、
  実試合分布での較正は未実施。
- `coach_analyses` には証拠数値（15分チームG差・他レーンG差・自分対面G差・他味方デス数・
  KP・与ダメ割合・事故検知severity）が保存されていない。保存されているのは
  `death_timeline`（JSONB）内の各デスイベントに付けた分類カテゴリタグのみ
  （`coachPostGame.ts`、スキーマ変更なしで引き継ぐための暫定方式）。
  そのため蓄積行だけでは閾値を変えた場合の再分類（感度分析）ができず、
  較正には Riot API で match + timeline を再取得するしかない。
- `coach_analyses` の既存カラム（migration 10 / 34 / 85 / 143）:
  `puuid, match_id, queue_id, champion, role, enemy_champion, win, kills, deaths, assists,
  kda_ratio, cs_per_min, vision_per_min, death_timeline, weaknesses, focus, focus_achieved,
  advice, notes, notes_updated_at, created_at`。証拠数値を入れる専用カラムはない。
  `death_timeline` JSONB への相乗りは技術的には可能だが、デス0回の試合では
  イベントが無く証拠が残らない・デスイベントの意味が汚れるため採用しない（未決参照）。

## 較正手順
スクリプト `scripts/calibrate_match_classification.ts`（新規）で実行する。

```
cd 05_PILOT
RIOT_API_KEY=<キー> npx tsx scripts/calibrate_match_classification.ts --riot-id "名前#タグ"
# 件数変更: --count 100（既定50）/ CSVをファイルへ: --out calibration.csv
# Riot ID は環境変数 RIOT_ID でも可。キー未設定時は手順を表示して正常終了する。
```

処理の流れ:
1. `fetchPuuidByRiotId`（`src/lib/riot.ts`）で PUUID 取得。
2. `fetchRankedSoloMatchIds(puuid, apiKey, count)` でランクソロ（queue 420）の直近試合ID取得（既定50件）。
3. 25件バッチで `fetchMatchDetails` + `fetchMatchTimeline` を取得し、
   `classifyMatchFromMatchData` で現行閾値の分類と証拠数値を算出する。
   レート制限は既存関数の Retry-After 尊重（`fetchWithRateLimitRetry` / `riotFetchJson`）に委ね、
   バッチ間には待機を入れる。429で取得できなかった試合は件数を明示して除外する（黙って欠落させない）。
4. 標準出力へ以下を出す:
   - 1行1試合のCSV（match_id・勝敗・分類・証拠数値・事故severity・タイムライン有無）。
   - 証拠数値のパーセンタイル（p10/p25/p50/p75/p90、n、欠損数。G差系は勝敗別も併記）。
   - 閾値感度表（下記観点ごとに、分類件数・割合・現行からの変更試合数）。
   - 現行閾値での分類分布（`summarizeClassificationDistribution`）。

感度表の再分類は、証拠数値に対して判定ロジックをパラメータ化して再実行する方式。
現行閾値で再分類した結果が `classifyMatchFromMatchData` の分類と全試合一致することを
スクリプト内で自己検証し、不一致があれば件数を警告表示する（ロジック複製の乖離検知）。

## 本人PCでの実行手順（2026-12-24 追記）

### 前提
- リポジトリを最新化してから実行する（`最新を取り込む.bat`）。対象は `05_PILOT` フォルダ。
- Node.js が入っていること。`tsx` は `05_PILOT/package.json` の依存に入っていないため、
  初回だけ `npx` が自動取得する（ネット接続が必要。2回目以降はキャッシュで動く）。
- Riot API キーが要る。**スクリプトは `.env.local` を読まない**ので、実行するターミナルに
  環境変数 `RIOT_API_KEY` として渡す。キーはチャット・コミット・ファイルに貼らない
  （ターミナルを閉じれば消える渡し方にする）。
- Riot ID は `--riot-id "名前#タグ"` か環境変数 `RIOT_ID`。`#タグ` を省くと `JP1` 扱いになる。
- 課金は発生しない（Riot API の通常利用枠。開発者キーは「2分間に100回」制限があり、
  スクリプト側で25件バッチ＋65秒待機＋429時の Retry-After 待機で吸収する）。

### コマンド（Windows PowerShell）
```powershell
cd <リポジトリ>\05_PILOT
$env:RIOT_API_KEY = "<キー>"
npx tsx scripts/calibrate_match_classification.ts --riot-id "名前#タグ" --out calibration.csv > calibration-report.txt
```
- 進捗ログは画面（標準エラー）に出て、レポート本体だけが `calibration-report.txt` に残る。
  CSV（1行1試合）は `calibration.csv` に出る。どちらも結果を貼って共有できる形。
- 件数を増やす場合は `--count 100` を付ける（既定50）。所要時間の目安:
  50試合＝API約102回＋バッチ待機65秒×1回で数分、100試合＝待機65秒×3回でやや長め。
- コマンドプロンプトの場合は `set RIOT_API_KEY=<キー>` してから同じ `npx` 行を実行する。
- キーや Riot ID が未設定のまま実行すると、APIを叩かず手順だけ表示して正常終了する
  （2026-12-24 にキーなし・`--help`・キーだけ設定の3通りで正常終了を確認済み）。

### 出力の見方（上から順に）
1. **冒頭行**: 取得できた試合数。`取得失敗 N件` や `タイムライン欠損 N件` が出ていたら、
   その分は母数から外れている（欠損試合は勝負試合扱い）。失敗が多い場合はキーの期限切れや
   レート制限を疑い、時間を置いて再実行する。
2. **現行閾値での分類分布**: 拾い勝ち／不可抗力負け／勝負試合の件数と割合、勝敗内訳。
   割合そのものを目標値（例: 30/30/40）に合わせにいかない。
3. **CSV（1行1試合）**: `category` と証拠数値（15分チームG差・他4レーンG差・自分対面G差・
   15分他味方デス・KP・与ダメ割合・事故severity）。分類が感覚と違う試合はここで特定し、
   `match_id` から実際の試合を思い出して妥当か確認する。
4. **証拠数値パーセンタイル**: p10〜p90 と欠損数。現行閾値（チームG差±3500・他レーン±3000・
   他味方デス8・自分ガード-1500）が分布のどの位置にあるかを見る。閾値が p10 より外側なら
   ほぼ発火しない、p50 付近なら半分の試合が境界をまたぐ、という読み方をする。
5. **閾値感度表**: 閾値を1つだけ動かした場合の分類分布と「現行から変更 N試合」。
   変更が0〜1試合ならその閾値は境界が脆くない。変更が多い閾値は、CSVで対象試合を特定して
   個別に妥当性を見る。先頭の **自己検証が「全試合一致」** であることが前提で、
   不一致警告が出たら感度表は使わず、まず判定ロジックの乖離を直す。

### 閾値判断の進め方
1. まず50試合で実行し、自己検証の一致・取得失敗・欠損を確認する。
2. 感度表で「変更試合数」が多い観点だけ、CSVから対象試合を抜き出して個別確認する。
   数試合の入れ替わりだけで結論を出さない（50試合では割合の誤差が大きい）。
3. 判断が割れる場合は `--count 100` で再実行するか、日を置いて再実行して分布の安定を見る。
4. 据え置く場合も変える場合も、根拠（分布・感度表・確認した試合）を本SPECの完了条件の下に追記する。
5. 変える場合は `src/lib/matchClassification.ts` の `MATCH_CLASSIFICATION_THRESHOLDS` のみを変更し、
   `npm test`（`matchClassification.test.ts` を含む）を通してから本番表示を確認する。
   表示文言側に閾値の数値を直書きしない。

## 感度分析の観点
各観点は「その閾値だけを動かしたら分類が何試合変わるか」を見る。割合を 30/30/40 へ
合わせにいくための表ではなく、閾値付近に試合が密集していないか（境界の脆さ）と、
動かした場合にどの試合が入れ替わるかを確認するための表。

| 観点 | バリエーション |
|---|---|
| チーム/他レーンG差 | ±500緩める（3500→3000, 3000→2500）/ 現行 / ±500厳しく（3500→4000, 3000→3500）。不可抗力・拾い勝ち・崩壊併用の各G差閾値を同方向に動かす |
| 15分他味方デス | 6 / 8（現行）/ 10 |
| 自分ガード（不可抗力除外） | -1000 / -1500（現行）/ -2000 |
| 事故検知 moderate | moderateも事故扱い（現行）/ moderate除外（severeのみ事故扱い） |

判断時の注意:
- 50試合では割合の標準誤差が大きく、数試合の入れ替わりで結論を出さない。
  閾値変更を検討する場合は件数を増やす（`--count`）か、複数回実行して分布の安定を見る。
- 分類が変わる試合はCSVで特定できるので、変更候補の試合を個別に確認してから判断する。
- 閾値を変える場合は `MATCH_CLASSIFICATION_THRESHOLDS` のみを変更し、
  根拠（分布・感度表・対象試合）を本SPECへ追記する。表示文言側に数値を直書きしない。

## 完了条件
- [x] 本SPECが存在し、目的・現状・手順・観点・未決が記録されている
- [x] `scripts/calibrate_match_classification.ts` が存在し、キー未設定時に手順を表示して正常終了する
- [ ] 実キーで50試合を実行し、CSV・パーセンタイル・感度表が出力されることを確認する
      （認証情報が要るため本人の実行待ち。自己検証の不一致が0件であること）
- [ ] 出力を見て閾値を据え置く／変えるを本人が判断し、結果を本SPECへ追記する

## 未決事項（勝手に決めない）
- `coach_analyses` へ証拠数値を保存するカラム追加（migrationは `04_PORTAL/supabase/migrations/` 側）。
  追加するなら候補: `match_classification` text / `team_gold_diff_15m` int /
  `other_lanes_gold_diff_15m` int / `self_gold_diff_15m` int /
  `early_ally_non_self_deaths_15m` int / `self_kp_pct` int / `self_damage_share_pct` int /
  `ally_troll_severity` text / `enemy_troll_severity` text / `snapshot_minute` int。
  まとめて `classification_evidence` jsonb 1カラムにする案もある。
  保存できれば今後は再取得なしで感度分析でき、`death_timeline` へのカテゴリ相乗りも廃止できる。
  実施可否・形式は親（本人）判断。本SPECでは migration を作らない。
- 較正の母集団（直近50試合で足りるか、フレックス混在を許すか）。現行スクリプトはランクソロのみ。
- `PILOT_DESIGN.md` 側の旧文言・閾値未掲載との食い違いは、設計書統合時に親が直す（本SPECでは触らない）。
