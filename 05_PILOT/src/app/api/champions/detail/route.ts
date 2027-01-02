import { NextRequest, NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import type { ChampionDetail } from '@/app/_champions/types';
import { apiErrorResponse } from '@/lib/apiError';

export const dynamic = 'force-dynamic';

// 49.88MB の単一SSoT辞書をサーバーメモリに1回だけ読み込み、クライアントJSへのバンドルを回避する（Egress 0MB）
let cachedMap: Record<string, ChampionDetail> | null = null;
let cachedLowerIndex: Map<string, string> | null = null;

function getDetailMap(): {
  map: Record<string, ChampionDetail>;
  lowerIndex: Map<string, string>;
} {
  if (!cachedMap || !cachedLowerIndex) {
    const filePath = path.resolve(process.cwd(), 'src/data/champions_detail_map.json');
    const raw = fs.readFileSync(filePath, 'utf8');
    cachedMap = JSON.parse(raw) as Record<string, ChampionDetail>;
    cachedLowerIndex = new Map<string, string>();
    for (const key of Object.keys(cachedMap)) {
      cachedLowerIndex.set(key.toLowerCase(), key);
    }
  }
  return { map: cachedMap, lowerIndex: cachedLowerIndex };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = req.nextUrl;
    const rawId = searchParams.get('id') || '';
    const rawIds = searchParams.get('ids') || '';

    const requested = [
      ...rawId.split(','),
      ...rawIds.split(','),
    ]
      .map((s) => s.trim())
      .filter(Boolean);

    const uniqueIds = Array.from(new Set(requested)).slice(0, 10);
    if (uniqueIds.length === 0) {
      return NextResponse.json({ details: {} }, { status: 200 });
    }

    const { map, lowerIndex } = getDetailMap();
    const details: Record<string, ChampionDetail> = {};

    for (const id of uniqueIds) {
      const canonical = map[id] ? id : lowerIndex.get(id.toLowerCase());
      if (canonical && map[canonical]) {
        details[canonical] = map[canonical];
      }
    }

    return NextResponse.json(
      { details },
      {
        headers: {
          'Cache-Control': 'private, max-age=300',
        },
      },
    );
  } catch (err: unknown) {
    return apiErrorResponse(err, 'チャンピオン詳細データの取得に失敗しました。', 500, '[api/champions/detail]');
  }
}
