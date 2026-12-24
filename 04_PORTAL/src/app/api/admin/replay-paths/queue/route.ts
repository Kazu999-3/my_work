import { NextResponse } from 'next/server';

// 2026-12-24 廃止・撤去済み（リプレイ道筋キューAPI）。
// シェル解禁後にディレクトリごと物理削除（rm -rf 04_PORTAL/src/app/api/admin/replay-paths）。
export const dynamic = 'force-dynamic';

export async function POST() {
  return NextResponse.json({ error: 'この機能は廃止されました。' }, { status: 410 });
}

export async function DELETE() {
  return NextResponse.json({ error: 'この機能は廃止されました。' }, { status: 410 });
}
