export const RETRYABLE_TASK_TYPES = new Set([
  'resolve_youtube_channel',
  'resolve_youtube_playlist',
  'youtube_channel_monitor',
  'reddit_scout',
  'lol_trend_collect',
  'dict_synthesizer',
  'champion_trend',
]);

const TRANSIENT_ERROR_PATTERNS = [
  /429/,
  /resource_exhausted/i,
  /rate\s*limit/i,
  /quota/i,
  /timeout/i,
  /timed\s*out/i,
  /タイムアウト/,
  /時間制限/,
  /過負荷/,
  /temporarily\s*unavailable/i,
  /502|503|504/,
  /econnreset|etimedout|eai_again|enotfound/i,
  /fetch\s*failed/i,
  /connection\s*(?:reset|refused|closed)/i,
];

const PERMANENT_ERROR_PATTERNS = [
  /字幕なし|no\s*transcript/i,
  /404|not\s*found/i,
  /invalid\s*url|不正なURL/i,
  /unauthorized|401|403/i,
];

/**
 * edge_tasks のエラー文言が「再試行で回復しうる一時エラー」かを判定する。
 * 恒久エラー（字幕なし・404・認証エラー等）は除外し、無限リトライを防ぐ。
 */
export function isTransientTaskError(errorText: string | null | undefined): boolean {
  const txt = String(errorText || '').trim();
  if (!txt) return false;
  if (PERMANENT_ERROR_PATTERNS.some((re) => re.test(txt))) {
    return false;
  }
  return TRANSIENT_ERROR_PATTERNS.some((re) => re.test(txt));
}
