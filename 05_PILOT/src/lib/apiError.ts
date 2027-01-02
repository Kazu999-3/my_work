import { NextResponse } from 'next/server';

export interface ApiErrorOptions {
  /** ユーザー向けに整形済みの安全な日本語エラー（⏳/⚠️始まり等）をそのまま返すか */
  allowSafeJapanese?: boolean;
  /** レスポンスに `success: false` を含めるか */
  includeSuccessFalse?: boolean;
  /** 追加フィールド */
  extra?: Record<string, unknown>;
}

const SAFE_PREFIXES = ['⏳', '⚠️', '❌'];

/**
 * 整形済みの日本語エラーメッセージか簡易判定する。
 * 英語の例外文・スタックトレース・SQL/DB内部エラーは弾き、クライアントには安全な日本語文のみ返す。
 */
export function isSafeUserErrorMessage(message: string): boolean {
  const trimmed = message.trim();
  if (!trimmed || trimmed.length > 220) return false;
  if (SAFE_PREFIXES.some((p) => trimmed.startsWith(p))) return true;
  // 内部エラー・英語スタックらしき語句を含む場合は拒否
  if (/(TypeError|ReferenceError|SyntaxError|ECONN|ETIMEDOUT|ENOTFOUND|PGRST|SQLSTATE|relation |column |duplicate key|violates |fetch failed|Load failed|AbortError)/i.test(trimmed)) {
    return false;
  }
  // 日本語（ひらがな・カタカナ・漢字）を含み、英語エラーの割合が高くなければ安全扱い
  const hasJapanese = /[\u3040-\u30ff\u4e00-\u9faf]/.test(trimmed);
  if (!hasJapanese) return false;
  return true;
}

/**
 * API ルート共通のエラーレスポンス生成ヘルパー。
 * - 生の例外オブジェクトは必ずサーバーログへ出力する。
 * - クライアントには安全な日本語メッセージのみを返す。
 */
export function apiErrorResponse(
  err: unknown,
  fallbackMessage: string,
  status = 500,
  logPrefix = '[api]',
  options: ApiErrorOptions = {},
): NextResponse {
  console.error(logPrefix, err);

  let clientMessage = fallbackMessage;
  if (options.allowSafeJapanese) {
    const raw =
      err instanceof Error
        ? err.message
        : typeof err === 'string'
          ? err
          : '';
    if (raw && isSafeUserErrorMessage(raw)) {
      clientMessage = raw.trim();
    }
  }

  const body: Record<string, unknown> = {
    ...(options.includeSuccessFalse ? { success: false } : {}),
    ...(options.extra || {}),
    error: clientMessage,
  };

  return NextResponse.json(body, { status });
}

/**
 * 部分エラー配列（errors.push等）に入れる安全なメッセージを取り出す。
 * 生の DB/ネットワーク例外文をそのまま配列へ積まないために使う。
 */
export function safeErrorLabel(err: unknown, fallbackMessage: string): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : (err && typeof err === 'object' && 'message' in err ? String((err as any).message ?? '') : '');
  if (raw && isSafeUserErrorMessage(raw)) {
    return raw.trim();
  }
  return fallbackMessage;
}
