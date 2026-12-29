/**
 * note有料記事向け「実戦データ根拠ボックス＆無料→有料CTA」生成純粋ロジック
 * - 根拠のない数字は一切捏造せず、coach_analyses の実測値のみを整形する。
 */

export interface NoteEvidenceAnalysisRow {
  champion?: string | null;
  win?: boolean | null;
  kills?: number | null;
  deaths?: number | null;
  assists?: number | null;
  cs_per_min?: number | null;
  vision_per_min?: number | null;
  role?: string | null;
}

export interface NoteEvidenceClipItem {
  title: string;
  url: string;
}

export interface NoteEvidenceSummary {
  scopeLabel: string;
  games: number;
  wins: number;
  losses: number;
  winRate: number;
  avgKda: number;
  avgDeaths: number;
  avgCsPerMin: number | null;
  clips: NoteEvidenceClipItem[];
  markdown: string;
}

/** ドラフトのタイトル・メタから対象チャンピオン名を緩く推定する */
export function inferChampionHintFromDraft(title: string, meta?: Record<string, string>): string {
  const fromMeta = (meta?.champion || meta?.champ || '').trim();
  if (fromMeta) return fromMeta;
  const known: Array<[RegExp, string]> = [
    [/ザイラ|zyra/i, 'Zyra'],
    [/ジャーヴァン|jarvan|j4/i, 'JarvanIV'],
    [/リリア|lillia/i, 'Lillia'],
    [/グレイブス|graves/i, 'Graves'],
    [/アムム|amumu/i, 'Amumu'],
    [/シヴァーナ|shyvana/i, 'Shyvana'],
    [/ノクターン|nocturne/i, 'Nocturne'],
    [/ウーコン|wukong|monkeyking/i, 'MonkeyKing'],
    [/エイトロックス|aatrox/i, 'Aatrox'],
    [/ヴィエゴ|viego/i, 'Viego'],
    [/リー・?シン|leesin/i, 'LeeSin'],
    [/カ＝?ジックス|khazix/i, 'Khazix'],
    [/キンドレッド|kindred/i, 'Kindred'],
    [/シン・?ジャオ|xinzhao/i, 'XinZhao'],
    [/ダリウス|darius/i, 'Darius'],
    [/ジャックス|jax/i, 'Jax'],
    [/フィオラ|fiora/i, 'Fiora'],
    [/ヨリック|yorick/i, 'Yorick'],
  ];
  for (const [re, id] of known) {
    if (re.test(title)) return id;
  }
  return '';
}

/**
 * 実測データ配列から note記事用の「実戦データ根拠ボックス＋有料エリア導入CTA」Markdownを生成する。
 */
export function buildNoteEvidenceBox(params: {
  rows: NoteEvidenceAnalysisRow[];
  championFilter?: string | null;
  clips?: NoteEvidenceClipItem[];
}): NoteEvidenceSummary {
  const champNorm = (params.championFilter || '').trim().toLowerCase();
  const matched = champNorm
    ? (params.rows || []).filter(
        (r) => String(r?.champion || '').trim().toLowerCase() === champNorm
      )
    : params.rows || [];

  const games = matched.length;
  const wins = matched.filter((r) => r?.win === true).length;
  const losses = games - wins;
  const winRate = games > 0 ? Math.round((wins / games) * 1000) / 10 : 0;

  let sumK = 0;
  let sumD = 0;
  let sumA = 0;
  let csSum = 0;
  let csCnt = 0;
  for (const r of matched) {
    sumK += Number(r?.kills || 0);
    sumD += Number(r?.deaths || 0);
    sumA += Number(r?.assists || 0);
    if (r?.cs_per_min != null && Number.isFinite(Number(r.cs_per_min)) && Number(r.cs_per_min) > 0) {
      csSum += Number(r.cs_per_min);
      csCnt += 1;
    }
  }

  const avgKda = games > 0 ? Number(((sumK + sumA) / Math.max(1, sumD)).toFixed(2)) : 0;
  const avgDeaths = games > 0 ? Number((sumD / games).toFixed(1)) : 0;
  const avgCsPerMin = csCnt > 0 ? Number((csSum / csCnt).toFixed(1)) : null;
  const scopeLabel = params.championFilter?.trim() ? `${params.championFilter.trim()} 実戦ログ` : '直近ソロQ全試合ログ';
  const clips = (params.clips || []).slice(0, 2);

  if (games === 0) {
    return {
      scopeLabel,
      games: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      avgKda: 0,
      avgDeaths: 0,
      avgCsPerMin: null,
      clips,
      markdown: `> **📊 実戦データ根拠（${scopeLabel}）**\n> 該当条件の実戦ログがまだ0件です（捏造防止のため数値を省略しています）。`,
    };
  }

  const statLines = [
    `- **検証母数**: ${games}試合（${wins}勝 ${losses}敗 ／ **勝率 ${winRate}%**）`,
    `- **平均KDA**: ${avgKda.toFixed(2)}（平均デス ${avgDeaths}）`,
    ...(avgCsPerMin !== null ? [`- **平均CS/分**: ${avgCsPerMin}`] : []),
  ];

  const clipLines =
    clips.length > 0
      ? [
          '',
          '**🎥 参考実戦・解説クリップ**',
          ...clips.map((c) => `- [${c.title}](${c.url})`),
        ]
      : [];

  const markdown = [
    `> **📊 この記事の実戦データ根拠（${scopeLabel}）**`,
    ...statLines.map((l) => `> ${l}`),
    ...clipLines.map((l) => (l ? `> ${l}` : '>')),
    '',
    '---',
    '### 🔒 ここから先は有料エリアです',
    `上記の **${games}試合（勝率 ${winRate}%）** の実戦データから抽出した「再現できる具体的な判断基準・負けパターン回避チェックリスト・対面別ルート分岐」をすべて公開しています。`,
    '---',
  ].join('\n');

  return {
    scopeLabel,
    games,
    wins,
    losses,
    winRate,
    avgKda,
    avgDeaths,
    avgCsPerMin,
    clips,
    markdown,
  };
}
