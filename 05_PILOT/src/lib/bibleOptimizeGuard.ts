/**
 * 教本・レーンガイド自動最適化の安全ガード＆動画インデックス分離ユーティリティ。
 *
 * LLM による全文再構築時に「既存の動画URL一覧が省略される」「詳細や章立てが欠損する」事故を
 * 構造的に防ぐため、インデックス領域をコード側で分離・温存し、適用前に定量検証を行う。
 */

export interface SplitIndexResult {
  /** インデックスを除いた本文（LLM へ渡す対象） */
  bodyForOptimize: string;
  /** 切り離された既存の動画インデックス見出し＋リスト（存在しなければ空文字） */
  preservedIndexSection: string;
  /** 本文中の新規記事（### 📺 / ## 【記事】等）から抽出した動画エントリ */
  newArticleVideos: { title: string; url: string }[];
}

export interface OptimizationValidationResult {
  ok: boolean;
  reasons: string[];
  metrics: {
    beforeChars: number;
    afterChars: number;
    charRatio: number;
    beforeUrls: number;
    afterUrls: number;
    urlRatio: number;
    beforeTimestamps: number;
    afterTimestamps: number;
    timestampRatio: number;
    beforeTopHeadings: number;
    afterTopHeadings: number;
  };
}

const INDEX_HEADING_RE = /^##\s*(?:\d+\.\s*)?実戦動画・プロ(?:解説|解析)マクロインデックス[^\n]*$/m;
const ARCHIVE_HEADING_RE = /^##\s*(?:\d+\.\s*)?実戦動画・プロ(?:解説|解析)からの最新マクロ知見[^\n]*$/m;
const HARVEST_SECTION_RE = /\n*##\s*🌾?\s*拾い上げ[（(]Harvest[）)][\s\S]*?(?=\n##\s+|$)/gi;
const NEXT_H2_RE = /^##\s+/m;
const URL_RE = /https?:\/\/[^\s)>\]"']+/g;
const TIMESTAMP_RE = /\b\d{1,2}:\d{2}\b/g;

export interface SplitOversizedResult {
  /** 本体部分（最初の未統合記事ブロックより前） */
  baseBody: string;
  /** 未統合記事ブロック群を maxChunkChars 以内に束ねたチャンク配列 */
  articleChunks: string[];
}

/**
 * 末尾に重複した「実戦動画・プロ解説/解析からの最新マクロ知見」見出しを1本化し、
 * ノイズとなっている「拾い上げ（Harvest）」セクションを機械除去する。
 */
export function dedupeArchiveHeadings(markdown: string): string {
  let text = String(markdown || '').replace(HARVEST_SECTION_RE, '').trim();
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let seenArchiveHeading = false;

  for (const line of lines) {
    if (ARCHIVE_HEADING_RE.test(line.trim())) {
      if (seenArchiveHeading) {
        continue;
      }
      seenArchiveHeading = true;
      out.push('## 実戦動画・プロ解説からの最新マクロ知見（Why & When アーカイブ）');
      continue;
    }
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * 超肥大本文（9万字超など）を「本体」と「未統合記事チャンク配列」へ安全に分割する。
 * maxChunkChars 以下なら分割せず { baseBody: markdown, articleChunks: [] } を返す。
 */
export function splitOversizedBodyForOptimize(
  markdown: string,
  maxChunkChars = 28000
): SplitOversizedResult {
  const src = String(markdown || '').trim();
  if (src.length <= maxChunkChars) {
    return { baseBody: src, articleChunks: [] };
  }

  const parts = src.split(/\n(?=##\s*【記事】|###\s*📺)/);
  if (parts.length <= 1) {
    // 記事境界が無い超長文の場合は単純に段落境界でチャンク化
    const paragraphs = src.split(/\n\n+/);
    const baseLines: string[] = [];
    const chunks: string[] = [];
    let cur = '';
    let baseDone = false;
    for (const p of paragraphs) {
      if (!baseDone && baseLines.join('\n\n').length + p.length <= maxChunkChars) {
        baseLines.push(p);
        continue;
      }
      baseDone = true;
      if (cur && cur.length + p.length + 2 > maxChunkChars) {
        chunks.push(cur);
        cur = p;
      } else {
        cur = cur ? `${cur}\n\n${p}` : p;
      }
    }
    if (cur) chunks.push(cur);
    return { baseBody: baseLines.join('\n\n').trim(), articleChunks: chunks };
  }

  const baseBody = parts[0].trim();
  const articleBlocks = parts.slice(1).map((b) => b.trim()).filter(Boolean);
  const articleChunks: string[] = [];
  let current = '';

  for (const block of articleBlocks) {
    const safeBlock = block.length > maxChunkChars ? block.slice(0, maxChunkChars) : block;
    if (current && current.length + safeBlock.length + 2 > maxChunkChars) {
      articleChunks.push(current);
      current = safeBlock;
    } else {
      current = current ? `${current}\n\n${safeBlock}` : safeBlock;
    }
  }
  if (current) articleChunks.push(current);

  return { baseBody, articleChunks };
}

function extractUniqueUrls(text: string): string[] {
  return Array.from(new Set(text.match(URL_RE) || []));
}

/**
 * 本文中の「実戦動画・プロ解説マクロインデックス」セクションを切り離す。
 * その後に続く新規追加記事セクション（## 実戦動画...最新マクロ知見 や ## 【記事】...）は
 * LLM が統合できるよう bodyForOptimize 側に残し、動画タイトルと URL も抽出しておく。
 */
export function splitVideoIndexSection(markdown: string): SplitIndexResult {
  const src = String(markdown || '').trim();
  const match = INDEX_HEADING_RE.exec(src);

  let bodyForOptimize = src;
  let preservedIndexSection = '';

  if (match) {
    const startIdx = match.index;
    const afterHeadingIdx = startIdx + match[0].length;
    const rest = src.slice(afterHeadingIdx);
    const nextH2 = NEXT_H2_RE.exec(rest);
    const endIdx = nextH2 ? afterHeadingIdx + nextH2.index : src.length;

    preservedIndexSection = src.slice(startIdx, endIdx).trim();
    const beforePart = src.slice(0, startIdx).trimEnd();
    const afterPart = src.slice(endIdx).trimStart();
    bodyForOptimize = [beforePart, afterPart].filter(Boolean).join('\n\n');
  }

  // 新規記事（### 📺 タイトル や ## 【記事】タイトル）に含まれる動画URLを抽出
  const newArticleVideos: { title: string; url: string }[] = [];
  const seenUrls = new Set<string>(extractUniqueUrls(preservedIndexSection));
  const articleBlocks = bodyForOptimize.split(/\n(?=##\s*【記事】|###\s*📺)/);

  for (const block of articleBlocks) {
    const headerMatch = block.match(/^(?:##\s*【記事】|###\s*📺)\s*(.+)$/m);
    if (!headerMatch) continue;
    const title = headerMatch[1].trim();
    const urls = extractUniqueUrls(block);
    const ytUrl = urls.find((u) => u.includes('youtube.com/watch') || u.includes('youtu.be/')) || urls[0];
    if (ytUrl && !seenUrls.has(ytUrl)) {
      seenUrls.add(ytUrl);
      newArticleVideos.push({ title, url: ytUrl });
    }
  }

  return { bodyForOptimize, preservedIndexSection, newArticleVideos };
}

/**
 * LLM が返した最適化済み本文に、切り離した動画インデックスと新規動画リンクを再結合する。
 * LLM 側が重複して空のインデックス見出しを生成していた場合は末尾の該当見出しを除去して差し替える。
 */
export function reattachVideoIndexSection(
  optimizedBody: string,
  preservedIndexSection: string,
  newArticleVideos: { title: string; url: string }[]
): string {
  let body = String(optimizedBody || '').trim();

  // LLM が自前で空・省略版のインデックス見出しを末尾に出した場合は除去して元データを優先する
  if (preservedIndexSection) {
    const llmIdxMatch = INDEX_HEADING_RE.exec(body);
    if (llmIdxMatch) {
      const rest = body.slice(llmIdxMatch.index + llmIdxMatch[0].length);
      const nextH2 = NEXT_H2_RE.exec(rest);
      const endIdx = nextH2 ? llmIdxMatch.index + llmIdxMatch[0].length + nextH2.index : body.length;
      const beforePart = body.slice(0, llmIdxMatch.index).trimEnd();
      const afterPart = body.slice(endIdx).trimStart();
      body = [beforePart, afterPart].filter(Boolean).join('\n\n');
    }
  }

  let indexBlock = preservedIndexSection
    ? preservedIndexSection.replace(
        /^##\s*\d+\.\s*(実戦動画・プロ(?:解説|解析)マクロインデックス)/m,
        '## $1'
      )
    : preservedIndexSection;
  if (newArticleVideos.length > 0) {
    const appendedLines = newArticleVideos.map((v) => `- **[${v.title}](${v.url})**`);
    if (indexBlock) {
      indexBlock = `${indexBlock}\n${appendedLines.join('\n')}`;
    } else {
      indexBlock = `## 実戦動画・プロ解説マクロインデックス\n\n${appendedLines.join('\n')}`;
    }
  }

  return [body, indexBlock].filter(Boolean).join('\n\n');
}

/**
 * 最適化前後のテキストを比較し、大事な要素（文字数・URL・時刻表記・章立て）が
 * 欠損していないかを機械的に判定する。
 */
export function validateOptimizationQuality(
  before: string,
  after: string,
  options: {
    minChars?: number;
    minLengthRatio?: number;
    minUrlRatio?: number;
    minTimestampRatio?: number;
  } = {}
): OptimizationValidationResult {
  const b = String(before || '').trim();
  const a = String(after || '').trim();
  const minChars = options.minChars ?? 1200;
  const minLengthRatio = options.minLengthRatio ?? 0.25;
  const minUrlRatio = options.minUrlRatio ?? 0.95;
  const minTimestampRatio = options.minTimestampRatio ?? 0.3;

  const beforeUrls = extractUniqueUrls(b);
  const afterUrls = extractUniqueUrls(a);
  const beforeTimestamps = (b.match(TIMESTAMP_RE) || []).length;
  const afterTimestamps = (a.match(TIMESTAMP_RE) || []).length;
  const beforeTopHeadings = (b.match(/^##\s+\d+\./gm) || []).length;
  const afterTopHeadings = (a.match(/^##\s+\d+\./gm) || []).length;

  const charRatio = b.length > 0 ? a.length / b.length : 1;
  const urlRatio = beforeUrls.length > 0 ? afterUrls.length / beforeUrls.length : 1;
  const timestampRatio = beforeTimestamps > 0 ? afterTimestamps / beforeTimestamps : 1;

  const reasons: string[] = [];
  // 超肥大データ（未統合記事が大量重複した 40,000字超）では正当な重複整理が
  // minLengthRatio で拒否されないよう、最低文字数下限ベースで判定する
  const requiredMinChars = b.length >= 40000
    ? Math.max(minChars, 4000)
    : Math.max(minChars, Math.floor(b.length * minLengthRatio));
  if (!a || a.length < requiredMinChars) {
    reasons.push(`文字数不足 (${b.length} -> ${a.length}, ${(charRatio * 100).toFixed(1)}%)`);
  }
  if (beforeUrls.length > 0 && urlRatio < minUrlRatio) {
    reasons.push(`URL欠損 (${beforeUrls.length} -> ${afterUrls.length}, ${(urlRatio * 100).toFixed(1)}%)`);
  }
  if (beforeTimestamps >= 5 && timestampRatio < minTimestampRatio) {
    reasons.push(`時刻リンク大幅減少 (${beforeTimestamps} -> ${afterTimestamps})`);
  }
  if (beforeTopHeadings >= 3 && afterTopHeadings < Math.min(3, beforeTopHeadings)) {
    reasons.push(`主要章立て欠落 (${beforeTopHeadings} -> ${afterTopHeadings})`);
  }

  return {
    ok: reasons.length === 0,
    reasons,
    metrics: {
      beforeChars: b.length,
      afterChars: a.length,
      charRatio,
      beforeUrls: beforeUrls.length,
      afterUrls: afterUrls.length,
      urlRatio,
      beforeTimestamps,
      afterTimestamps,
      timestampRatio,
      beforeTopHeadings,
      afterTopHeadings,
    },
  };
}
