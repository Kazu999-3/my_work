/**
 * 試合分類の閾値較正スクリプト（SPEC 61: docs/specs/61-match-classification-calibration.md）
 *
 * ランクソロ直近N試合を Riot API で再取得し、現行閾値での分類・証拠数値CSV・
 * 証拠数値パーセンタイル・閾値感度表を標準出力へ出す。閾値そのものは変更しない。
 * coach_analyses には証拠数値が保存されていないため、較正はこの再取得が前提。
 *
 * 使い方:
 *   RIOT_API_KEY=<キー> npx tsx scripts/calibrate_match_classification.ts --riot-id "名前#タグ"
 *   --count 100        対象試合数（既定50）
 *   --out file.csv     CSV部分をファイルへ書き出す（表は標準出力のまま）
 *   --batch-pause-sec  バッチ間待機秒（既定65。開発者キーの2分100回制限対策）
 * Riot ID は環境変数 RIOT_ID でも指定できる。キー未設定時は手順を表示して正常終了する。
 */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  fetchPuuidByRiotId,
  fetchRankedSoloMatchIds,
  fetchMatchDetails,
  fetchMatchTimeline,
  RiotRateLimitError,
} from '../src/lib/riot';
import {
  classifyMatchFromMatchData,
  isSelfNotMainCauseOfLoss,
  isSelfCarriedInWin,
  summarizeClassificationDistribution,
  MATCH_CLASSIFICATION_THRESHOLDS,
  classificationLabel,
  type MatchClassificationCategory,
  type MatchClassificationEvidence,
} from '../src/lib/matchClassification';

const BATCH_SIZE = 25;
const REQUEST_DELAY_MS = 150;

const USAGE = `試合分類の閾値較正（SPEC 61）

使い方:
  cd 05_PILOT
  RIOT_API_KEY=<Riot APIキー> npx tsx scripts/calibrate_match_classification.ts --riot-id "名前#タグ"

オプション:
  --riot-id "名前#タグ"   対象プレイヤー（環境変数 RIOT_ID でも可）
  --count N               ランクソロ直近N試合（既定50）
  --out file.csv          1行1試合CSVをファイルへ書き出す（省略時は標準出力）
  --batch-pause-sec N     25件バッチ間の待機秒（既定65）
  --help                  この手順を表示

出力: 分類分布 / 1行1試合CSV / 証拠数値パーセンタイル / 閾値感度表
注意: 閾値は変更しません。結果を見て MATCH_CLASSIFICATION_THRESHOLDS を
      変えるかどうかは、分布と感度表を根拠に判断してください（SPEC 61）。`;

interface CliOptions {
  riotId: string | null;
  count: number;
  out: string | null;
  batchPauseSec: number;
  help: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    riotId: process.env.RIOT_ID?.trim() || null,
    count: 50,
    out: null,
    batchPauseSec: 65,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => argv[++i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--riot-id') opts.riotId = next() ?? null;
    else if (arg === '--count') opts.count = Math.max(1, Math.floor(Number(next())) || 50);
    else if (arg === '--out') opts.out = next() ?? null;
    else if (arg === '--batch-pause-sec') opts.batchPauseSec = Math.max(0, Number(next()) || 0);
    else if (!arg.startsWith('--') && !opts.riotId) opts.riotId = arg;
  }
  return opts;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 429 は Retry-After を尊重して待ってから再試行する（既存関数の短時間リトライで足りない分）。 */
async function withRateLimitWait<T>(label: string, fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof RiotRateLimitError && attempt < 3) {
        const waitSec = Math.min(Math.max(e.retryAfterSec ?? 30, 5), 150);
        console.error(`[calibrate] レート制限 (${label}): ${waitSec}秒待って再試行します`);
        await sleep(waitSec * 1000);
        continue;
      }
      throw e;
    }
  }
}

// ---- 感度分析用のパラメータ化判定 ----
// classifyMatch（matchClassification.ts）の判定ロジックを閾値パラメータ化して複製したもの。
// 現行閾値での再分類が本家分類と全試合一致することを実行時に自己検証する（乖離検知）。
interface ThresholdParams {
  unavoidableTeamGold: number;
  unavoidableOtherLanesGold: number;
  collapseOtherLanesGold: number;
  otherAllyDeaths: number;
  selfDeficitMaxRatio: number;
  freeWinTeamGold: number;
  freeWinOtherLanesGold: number;
  freeWinHighKpPct: number;
  moderateCountsAsTroll: boolean;
}

const T = MATCH_CLASSIFICATION_THRESHOLDS;
export const BASE_PARAMS: ThresholdParams = {
  unavoidableTeamGold: T.UNAVOIDABLE_LOSS_TEAM_GOLD_DIFF,
  unavoidableOtherLanesGold: T.UNAVOIDABLE_LOSS_OTHER_LANES_GOLD_DIFF,
  collapseOtherLanesGold: T.UNAVOIDABLE_LOSS_COLLAPSE_OTHER_LANES_GOLD,
  otherAllyDeaths: T.UNAVOIDABLE_LOSS_OTHER_ALLY_DEATHS_15M,
  selfDeficitMaxRatio: T.UNAVOIDABLE_LOSS_SELF_DEFICIT_MAX_RATIO_TO_OTHER,
  freeWinTeamGold: T.FREE_WIN_TEAM_GOLD_DIFF,
  freeWinOtherLanesGold: T.FREE_WIN_OTHER_LANES_GOLD_DIFF,
  freeWinHighKpPct: T.FREE_WIN_HIGH_KP_PCT,
  moderateCountsAsTroll: true,
};

export function classifyWithParams(
  ev: MatchClassificationEvidence,
  p: ThresholdParams,
): MatchClassificationCategory {
  const allyTroll =
    ev.allyTrollDetected && (p.moderateCountsAsTroll || ev.allyTrollSeverity === 'severe');
  const enemyTroll =
    ev.enemyTrollDetected && (p.moderateCountsAsTroll || ev.enemyTrollSeverity === 'severe');
  const team = ev.teamGoldDiff15m;
  const other = ev.otherLanesGoldDiff15m;
  const self = ev.selfGoldDiff15m;

  if (!ev.win) {
    const selfNotMainCause = isSelfNotMainCauseOfLoss(self, other, p.selfDeficitMaxRatio);
    if (allyTroll) return 'unavoidable_loss';
    if (
      team != null &&
      team <= p.unavoidableTeamGold &&
      (other == null || other <= p.unavoidableOtherLanesGold) &&
      selfNotMainCause
    ) {
      return 'unavoidable_loss';
    }
    if (
      other != null &&
      other <= p.collapseOtherLanesGold &&
      ev.earlyAllyNonSelfDeaths15m != null &&
      ev.earlyAllyNonSelfDeaths15m >= p.otherAllyDeaths &&
      selfNotMainCause
    ) {
      return 'unavoidable_loss';
    }
    return 'contested';
  }

  if (enemyTroll) return 'free_win';
  const otherLanesDominated =
    team != null && team >= p.freeWinTeamGold && other != null && other >= p.freeWinOtherLanesGold;
  const selfWasCarried = isSelfCarriedInWin(
    self,
    ev.selfKillParticipationPct,
    ev.selfDamageSharePct,
    p.freeWinHighKpPct,
  );
  return otherLanesDominated && selfWasCarried ? 'free_win' : 'contested';
}

interface Variant {
  label: string;
  params: ThresholdParams;
}

function buildVariants(): Variant[] {
  const shiftGold = (delta: number): ThresholdParams => ({
    ...BASE_PARAMS,
    unavoidableTeamGold: BASE_PARAMS.unavoidableTeamGold + delta,
    unavoidableOtherLanesGold: BASE_PARAMS.unavoidableOtherLanesGold + delta,
    collapseOtherLanesGold: BASE_PARAMS.collapseOtherLanesGold + delta,
    freeWinTeamGold: BASE_PARAMS.freeWinTeamGold - delta,
    freeWinOtherLanesGold: BASE_PARAMS.freeWinOtherLanesGold - delta,
  });
  return [
    { label: '現行閾値', params: BASE_PARAMS },
    {
      label: `チーム/他レーンG差 ±500緩める (不可抗力${BASE_PARAMS.unavoidableTeamGold}→${BASE_PARAMS.unavoidableTeamGold + 500}, 拾い勝ち${BASE_PARAMS.freeWinTeamGold}→${BASE_PARAMS.freeWinTeamGold - 500}, 他レーン±${BASE_PARAMS.freeWinOtherLanesGold}→±${BASE_PARAMS.freeWinOtherLanesGold - 500})`,
      params: shiftGold(500),
    },
    {
      label: `チーム/他レーンG差 ±500厳しく (不可抗力${BASE_PARAMS.unavoidableTeamGold}→${BASE_PARAMS.unavoidableTeamGold - 500}, 拾い勝ち${BASE_PARAMS.freeWinTeamGold}→${BASE_PARAMS.freeWinTeamGold + 500}, 他レーン±${BASE_PARAMS.freeWinOtherLanesGold}→±${BASE_PARAMS.freeWinOtherLanesGold + 500})`,
      params: shiftGold(-500),
    },
    { label: '他味方デス閾値 6 (現行8)', params: { ...BASE_PARAMS, otherAllyDeaths: 6 } },
    { label: '他味方デス閾値 10 (現行8)', params: { ...BASE_PARAMS, otherAllyDeaths: 10 } },
    {
      label: `自己ガード割合 0.5 (現行${BASE_PARAMS.selfDeficitMaxRatio.toFixed(2)})`,
      params: { ...BASE_PARAMS, selfDeficitMaxRatio: 0.5 },
    },
    {
      label: `自己ガード割合 0.8 (現行${BASE_PARAMS.selfDeficitMaxRatio.toFixed(2)})`,
      params: { ...BASE_PARAMS, selfDeficitMaxRatio: 0.8 },
    },
    {
      label: `高関与KP ${BASE_PARAMS.freeWinHighKpPct - 5}% (現行${BASE_PARAMS.freeWinHighKpPct}%)`,
      params: { ...BASE_PARAMS, freeWinHighKpPct: BASE_PARAMS.freeWinHighKpPct - 5 },
    },
    {
      label: `高関与KP ${BASE_PARAMS.freeWinHighKpPct + 5}% (現行${BASE_PARAMS.freeWinHighKpPct}%)`,
      params: { ...BASE_PARAMS, freeWinHighKpPct: BASE_PARAMS.freeWinHighKpPct + 5 },
    },
    { label: '事故moderate除外 (severeのみ)', params: { ...BASE_PARAMS, moderateCountsAsTroll: false } },
  ];
}

// ---- 集計ヘルパー ----
interface MatchRow {
  matchId: string;
  gameStartIso: string;
  champion: string;
  role: string;
  category: MatchClassificationCategory;
  evidence: MatchClassificationEvidence;
}

function percentile(sorted: number[], q: number): number {
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function percentileLine(label: string, values: (number | null)[]): string {
  const nums = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const missing = values.length - nums.length;
  if (nums.length === 0) return `${label}: データなし (欠損${missing})`;
  const sorted = [...nums].sort((a, b) => a - b);
  const fmt = (q: number) => Math.round(percentile(sorted, q)).toLocaleString();
  return (
    `${label}: n=${nums.length} 欠損=${missing} ` +
    `p10=${fmt(0.1)} p25=${fmt(0.25)} p50=${fmt(0.5)} p75=${fmt(0.75)} p90=${fmt(0.9)}`
  );
}

function csvCell(v: string | number | boolean | null): string {
  if (v == null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsv(rows: MatchRow[]): string {
  const header = [
    'match_id', 'game_start_iso', 'champion', 'role', 'win', 'category', 'label',
    'snapshot_minute', 'team_gold_diff_15m', 'other_lanes_gold_diff_15m',
    'self_gold_diff_15m', 'early_ally_non_self_deaths_15m', 'self_kp_pct',
    'self_damage_share_pct', 'ally_troll_severity', 'enemy_troll_severity',
    'has_timeline_data',
  ].join(',');
  const lines = rows.map((r) => {
    const ev = r.evidence;
    return [
      r.matchId, r.gameStartIso, r.champion, r.role, ev.win, r.category,
      classificationLabel(r.category, r.evidence.win).label, ev.snapshotMinute,
      ev.teamGoldDiff15m, ev.otherLanesGoldDiff15m, ev.selfGoldDiff15m,
      ev.earlyAllyNonSelfDeaths15m, ev.selfKillParticipationPct,
      ev.selfDamageSharePct, ev.allyTrollSeverity, ev.enemyTrollSeverity,
      ev.hasTimelineData,
    ].map(csvCell).join(',');
  });
  return [header, ...lines].join('\n');
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const apiKey = process.env.RIOT_API_KEY?.trim();

  if (opts.help || !apiKey || !opts.riotId) {
    if (!opts.help) {
      const missing = [!apiKey && 'RIOT_API_KEY', !opts.riotId && 'Riot ID (--riot-id / RIOT_ID)']
        .filter(Boolean)
        .join(' と ');
      console.log(`${missing} が未設定のため、較正は実行せず手順だけ表示します。\n`);
    }
    console.log(USAGE);
    return;
  }

  const hashIdx = opts.riotId.lastIndexOf('#');
  const gameName = hashIdx > 0 ? opts.riotId.slice(0, hashIdx) : opts.riotId;
  const tagLine = hashIdx > 0 ? opts.riotId.slice(hashIdx + 1) : 'JP1';

  console.error(`[calibrate] ${gameName}#${tagLine} のランクソロ直近${opts.count}試合を取得します`);
  const puuid = await withRateLimitWait('Riot ID検索', () =>
    fetchPuuidByRiotId(gameName, tagLine, apiKey),
  );
  const matchIds = await withRateLimitWait('試合ID一覧', () =>
    fetchRankedSoloMatchIds(puuid, apiKey, opts.count),
  );
  if (matchIds.length === 0) {
    console.log('ランクソロの試合が取得できませんでした（0件）。Riot IDとキーを確認してください。');
    return;
  }
  console.error(`[calibrate] 試合ID ${matchIds.length}件。${BATCH_SIZE}件バッチで詳細+タイムラインを取得します`);

  const rows: MatchRow[] = [];
  const failedIds: string[] = [];
  for (let start = 0; start < matchIds.length; start += BATCH_SIZE) {
    if (start > 0 && opts.batchPauseSec > 0) {
      console.error(`[calibrate] レート制限対策で${opts.batchPauseSec}秒待機します`);
      await sleep(opts.batchPauseSec * 1000);
    }
    const batch = matchIds.slice(start, start + BATCH_SIZE);
    for (const matchId of batch) {
      try {
        const match = await withRateLimitWait(`試合詳細 ${matchId}`, () =>
          fetchMatchDetails(matchId, apiKey),
        );
        await sleep(REQUEST_DELAY_MS);
        const timeline = await withRateLimitWait(`タイムライン ${matchId}`, () =>
          fetchMatchTimeline(matchId, apiKey),
        ).catch((e) => {
          console.error(`[calibrate] タイムライン取得失敗 ${matchId}: ${e instanceof Error ? e.message : e}（タイムラインなしで分類）`);
          return null;
        });
        const result = classifyMatchFromMatchData({ match, timeline, myPuuid: puuid });
        const me = match.participants.find((p) => p.puuid === puuid);
        rows.push({
          matchId,
          gameStartIso: match.gameStartTimestamp
            ? new Date(match.gameStartTimestamp).toISOString()
            : '',
          champion: me?.championName ?? '',
          role: me?.lane ?? '',
          category: result.category,
          evidence: result.evidence,
        });
      } catch (e) {
        failedIds.push(matchId);
        console.error(`[calibrate] 取得失敗 ${matchId}: ${e instanceof Error ? e.message : e}`);
      }
      await sleep(REQUEST_DELAY_MS);
    }
    console.error(`[calibrate] ${Math.min(start + BATCH_SIZE, matchIds.length)}/${matchIds.length}件処理済み`);
  }

  // ---- 出力 ----
  const out: string[] = [];
  out.push(`# 試合分類 閾値較正レポート（${gameName}#${tagLine} / ランクソロ直近${matchIds.length}試合中 ${rows.length}試合取得）`);
  if (failedIds.length > 0) {
    out.push(`取得失敗 ${failedIds.length}件（除外）: ${failedIds.join(', ')}`);
  }
  const noTimeline = rows.filter((r) => !r.evidence.hasTimelineData).length;
  if (noTimeline > 0) out.push(`タイムライン欠損 ${noTimeline}件（勝負試合扱い・G差なし）`);
  out.push('');
  out.push('## 現行閾値での分類分布');
  out.push(summarizeClassificationDistribution(rows).summaryLine);
  const wins = rows.filter((r) => r.evidence.win).length;
  out.push(`勝敗内訳: ${wins}勝 ${rows.length - wins}敗`);
  out.push('');

  const csv = buildCsv(rows);
  if (opts.out) {
    writeFileSync(opts.out, csv + '\n', 'utf8');
    out.push(`## CSV（1行1試合）→ ${opts.out} へ書き出し済み`);
  } else {
    out.push('## CSV（1行1試合）');
    out.push(csv);
  }
  out.push('');

  out.push('## 証拠数値パーセンタイル');
  const evs = rows.map((r) => r.evidence);
  const winEvs = evs.filter((e) => e.win);
  const lossEvs = evs.filter((e) => !e.win);
  out.push(percentileLine('15分チームG差（全試合）', evs.map((e) => e.teamGoldDiff15m)));
  out.push(percentileLine('15分チームG差（勝利）', winEvs.map((e) => e.teamGoldDiff15m)));
  out.push(percentileLine('15分チームG差（敗北）', lossEvs.map((e) => e.teamGoldDiff15m)));
  out.push(percentileLine('他4レーンG差（全試合）', evs.map((e) => e.otherLanesGoldDiff15m)));
  out.push(percentileLine('他4レーンG差（勝利）', winEvs.map((e) => e.otherLanesGoldDiff15m)));
  out.push(percentileLine('他4レーンG差（敗北）', lossEvs.map((e) => e.otherLanesGoldDiff15m)));
  out.push(percentileLine('自分対面G差（全試合）', evs.map((e) => e.selfGoldDiff15m)));
  out.push(percentileLine('15分他味方デス数（全試合）', evs.map((e) => e.earlyAllyNonSelfDeaths15m)));
  out.push(percentileLine('15分他味方デス数（敗北）', lossEvs.map((e) => e.earlyAllyNonSelfDeaths15m)));
  out.push(percentileLine('KP%（全試合）', evs.map((e) => e.selfKillParticipationPct)));
  out.push(percentileLine('与ダメ割合%（全試合）', evs.map((e) => e.selfDamageSharePct)));
  const sevCount = (list: MatchClassificationEvidence[], side: 'ally' | 'enemy') => {
    const key = side === 'ally' ? 'allyTrollSeverity' : 'enemyTrollSeverity';
    const severe = list.filter((e) => e[key] === 'severe').length;
    const moderate = list.filter((e) => e[key] === 'moderate').length;
    return `severe=${severe} moderate=${moderate} none=${list.length - severe - moderate}`;
  };
  out.push(`味方事故severity: ${sevCount(evs, 'ally')}`);
  out.push(`敵事故severity: ${sevCount(evs, 'enemy')}`);
  out.push('');

  out.push('## 閾値感度表（その閾値だけを動かした場合の分類）');
  const baselineCats = rows.map((r) => classifyWithParams(r.evidence, BASE_PARAMS));
  const mismatches = rows.filter((r, i) => baselineCats[i] !== r.category).length;
  out.push(
    mismatches === 0
      ? `自己検証: 現行閾値での再分類が本家分類と全${rows.length}試合一致`
      : `⚠️ 自己検証: 再分類が本家分類と${mismatches}試合不一致（判定ロジックの乖離。感度表は参考値）`,
  );
  for (const variant of buildVariants()) {
    const cats = rows.map((r) => classifyWithParams(r.evidence, variant.params));
    const dist = summarizeClassificationDistribution(cats.map((category, i) => ({ category, win: rows[i].evidence.win })));
    const changed = cats.filter((c, i) => c !== baselineCats[i]).length;
    out.push(`- ${variant.label}: ${dist.summaryLine} / 現行から変更 ${changed}試合`);
  }
  out.push('');
  out.push('判断メモ: 割合を30/30/40へ合わせにいかず、境界付近の密集と変更対象試合（CSVで特定）を');
  out.push('確認してから閾値変更を判断すること。手順・観点の詳細は SPEC 61 参照。');

  console.log(out.join('\n'));
}

// 直接実行時のみ走らせる（判定ロジックの検証テストから import できるように）
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`[calibrate] 実行エラー: ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
  });
}
