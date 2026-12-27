// ============================================================================
// AUTO-GENERATED FROM packages/shared/src/lib/notificationScope.ts
// このファイルを直接編集しないでください。
// 修正は packages/shared/src/lib/notificationScope.ts を編集後、npm run sync:shared を実行してください。
// ============================================================================

// 通知ベルの振り分け（2026-10-08）。admin_notifications は 04_PORTAL と 05_PILOT で同じテーブルを使うため、
// 種類（type）で 04_PORTAL 向けを決め、それ以外は 05_PILOT に出す。
//
// 04（内戦・ポータル）に出すもの:
//   balancer_accuracy     チーム分けの予測精度アラート（lib/balancer.ts）
//   portal_boundary_error ポータル画面のエラー（/api/health）
// 05 に出すもの（それ以外すべて）:
//   coach_review / dict_review / patch_update / system_health（Discordへ送れなかった日だけ）/ edge_task など
export const PORTAL_NOTIFICATION_TYPES = ['balancer_accuracy', 'portal_boundary_error'] as const;

/** supabase-js の .not('type', 'in', ...) に渡すフィルタ文字列 */
export const PORTAL_TYPES_FILTER = `(${PORTAL_NOTIFICATION_TYPES.join(',')})`;
