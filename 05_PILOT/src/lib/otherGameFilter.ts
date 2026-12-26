// 別ゲーム（TFT等）記事の判定（SPEC 63）。
// 2026-12-26 に TFT 記事 #40489 が自動分解で LoL 教本へ統合された再発防止。
// チャンピオン名・チャンネルが LoL と重なり混入しやすい Riot 系＋MOBA/オートチェス近縁だけを対象にする。
// 判定はタイトルとタグのみ（本文中の言及では弾かない）。
// Python 側 scripts/video_filter.py と同じ判定表を持つ。片方だけ直さないこと。

export interface OtherGameDetection {
  /** 表示用のゲーム名（例: 'TFT'） */
  game: string;
  /** ヒットしたキーワード */
  keyword: string;
}

// 部分一致でよいもの（日本語・複数単語の固有名詞）
const OTHER_GAME_KEYWORDS: { game: string; keywords: string[] }[] = [
  {
    // "teamfight" 単体は LoL の集団戦用語なので入れない
    game: 'TFT',
    keywords: [
      'teamfight tactics',
      'チームファイトタクティクス',
      'チームファイト・タクティクス',
      'オートチェス',
      'auto chess',
    ],
  },
  { game: 'Wild Rift', keywords: ['wild rift', 'wildrift', 'ワイルドリフト', 'ワイリフ'] },
  { game: 'Valorant', keywords: ['valorant', 'ヴァロラント', 'バロラント'] },
  { game: 'Legends of Runeterra', keywords: ['legends of runeterra', 'ルーンテラ'] },
  { game: '2XKO', keywords: ['2xko'] },
  { game: 'Mobile Legends', keywords: ['mobile legends', 'モバイルレジェンド', 'モバレジェ'] },
  { game: 'Honor of Kings', keywords: ['honor of kings', 'オナーオブキングス'] },
  { game: 'Pokémon Unite', keywords: ['pokemon unite', 'ポケモンユナイト', 'ポケユナ'] },
  { game: 'Arena of Valor', keywords: ['arena of valor', '伝説対決'] },
];

// 単語境界が要る略称（別単語の一部では弾かない。"smite" は LoL のスペル名と同名のため入れない）。
// Python 側と揃えるため ASCII 英数字だけを境界にする（「TFT攻略」も弾く）。
const OTHER_GAME_WORD_PATTERNS: { game: string; pattern: RegExp }[] = [
  { game: 'TFT', pattern: /(?<![a-z0-9_])tft(?![a-z0-9_])/ },
  { game: 'Dota', pattern: /(?<![a-z0-9_])dota(?![a-z0-9_])/ },
];

/** タイトルが別ゲームのものなら検出結果を返す。違えば null */
export function detectOtherGameTitle(title: string | null | undefined): OtherGameDetection | null {
  if (!title) return null;
  const lower = title.toLowerCase();
  for (const { game, keywords } of OTHER_GAME_KEYWORDS) {
    for (const kw of keywords) {
      if (lower.includes(kw)) return { game, keyword: kw };
    }
  }
  for (const { game, pattern } of OTHER_GAME_WORD_PATTERNS) {
    const m = lower.match(pattern);
    if (m) return { game, keyword: m[0] };
  }
  return null;
}

/** 記事（タイトル＋タグ）が別ゲームのものなら検出結果を返す。違えば null */
export function detectOtherGameArticle(row: {
  title?: string | null;
  tags?: string[] | null;
} | null | undefined): OtherGameDetection | null {
  if (!row) return null;
  const byTitle = detectOtherGameTitle(row.title);
  if (byTitle) return byTitle;
  const tags = Array.isArray(row.tags) ? row.tags : [];
  for (const tag of tags) {
    const byTag = detectOtherGameTitle(tag);
    if (byTag) return byTag;
  }
  return null;
}
