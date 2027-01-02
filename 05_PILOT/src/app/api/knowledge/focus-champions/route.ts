import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import path from 'node:path';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

export const dynamic = 'force-dynamic';

const PILOT_FOCUS_PATH = path.resolve(
  process.cwd(),
  '../03_SYSTEMS/live_subtitle_translator/data/pilot_focus.json',
);

export async function GET() {
  try {
    const raw = await readFile(PILOT_FOCUS_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return NextResponse.json({
      focusChampions: Array.isArray(parsed?.focusChampions) ? parsed.focusChampions : [],
      updatedAt: parsed?.updatedAt || null,
    });
  } catch {
    return NextResponse.json({ focusChampions: [], updatedAt: null });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const focusChampions = Array.isArray(body?.focusChampions)
      ? body.focusChampions.map((c: unknown) => String(c).trim()).filter(Boolean)
      : [];
    const payload = {
      focusChampions,
      updatedAt: new Date().toISOString(),
    };
    await mkdir(path.dirname(PILOT_FOCUS_PATH), { recursive: true });
    await writeFile(PILOT_FOCUS_PATH, `${JSON.stringify(payload, null, 2)}\n`, 'utf-8');
    return NextResponse.json({ success: true, ...payload });
  } catch (err: any) {
    return apiErrorResponse(err, 'pilot_focus.json の書き出しに失敗しました', 500, '[knowledge/focus-champions]');
  }
}
