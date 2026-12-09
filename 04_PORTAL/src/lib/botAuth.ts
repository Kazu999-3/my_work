/**
 * ktm_bot（Cloudflare Workers）からポータルAPIを叩く経路の認証。
 *
 * ktm_bot の fetchPortalAPI はこれまで一切の認証ヘッダーを送っておらず、
 * riot/match-sync・player/update-lane・player/update-puuid 等が事実上
 * 無認証で誰でも叩ける状態だった（discordIdさえ分かれば任意プレイヤーの
 * データを書き換え可能等）。
 *
 * PORTAL_BOT_SECRET が未設定の間は意図的に fail-open（チェックをスキップ）
 * にしてある。Vercel側とCloudflare Workers側（ktm_bot の env.PORTAL_BOT_SECRET）
 * の両方に同じ値を設定した時点で自動的に有効化される。設定するまでは今と
 * 同じ挙動のまま。
 */
export function verifyBotSecret(req: Request): { ok: boolean; error?: string } {
  const expected = (process.env.PORTAL_BOT_SECRET || '').trim();
  if (!expected) {
    // 2026-12-10: 環境変数欠落時の無認証開放（fail-open）を廃止し、未設定時は必ず拒否する
    console.error('[botAuth] PORTAL_BOT_SECRET is not configured');
    return { ok: false, error: 'PORTAL_BOT_SECRET is not configured' };
  }
  const provided = (req.headers.get('x-bot-secret') || '').trim();
  if (provided && provided === expected) {
    return { ok: true };
  }
  
  // シークレットが不一致、または未送信の場合
  console.warn(`[botAuth] Bot secret mismatch: provided=${provided ? 'PRESENT(length=' + provided.length + ')' : 'MISSING'}, expectedLength=${expected.length}`);
  return { ok: false, error: 'Unauthorized (invalid bot secret)' };
}

/**
 * verifyAdminSessionの代替として使う厳格版。verifyBotSecretと違い、
 * PORTAL_BOT_SECRET未設定時はfail-openせず必ず拒否する
 * （admin/init-mmr・fix-match・adjust-mmr等、管理者専用エンドポイントに
 * Botからの呼び出しを許可する用途のため。ここでfail-openすると、
 * シークレット未設定の間これらのエンドポイントが誰でも呼べる状態になってしまう）。
 */
export function verifyBotSecretStrict(req: Request): { ok: boolean; error?: string } {
  const expected = process.env.PORTAL_BOT_SECRET;
  if (!expected) {
    return { ok: false, error: 'PORTAL_BOT_SECRET is not configured' };
  }
  const provided = req.headers.get('x-bot-secret');
  if (provided !== expected) {
    return { ok: false, error: 'Unauthorized (invalid bot secret)' };
  }
  return { ok: true };
}
