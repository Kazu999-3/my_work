import { NextResponse } from 'next/server';

// 2026-12-24 廃止・撤去済み（リプレイ道筋マップ試作API）。
// シェル解禁後にディレクトリごと物理削除（rm -rf 04_PORTAL/src/app/api/replay-paths）。
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ error: 'この機能は廃止されました。' }, { status: 410 });
}
