import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { supabase } from '@/lib/supabaseClient';
import { normalizePilotProfile, type PilotProfile } from '@/lib/pilotProfile';
import { aggregateMyChampionWinRates, type MyChampionWinRate } from '@/lib/myChampionStats';
import { apiErrorResponse } from '@/lib/apiError';

export async function GET() {
  try {
    if (!supabase) {
      return NextResponse.json({
        success: false,
        error: 'Supabaseクライアントが未初期化です',
        favorites: [],
        itemDict: {},
        laneRoles: {},
      }, { status: 500 });
    }

    // 1. ktm_settings からお気に入り、アイテム辞書、Lolalyticsメタ、次戦ルール、プロファイルを取得
    const { data: settingsData, error: settingsError } = await supabase
      .from('ktm_settings')
      .select('key, value')
      .in('key', ['pilot_fav_champions', 'pilot_item_dict', 'lolalytics_lane_meta_stats', 'opgg_lane_meta_stats', 'pilot_next_match_rule', 'pilot_highres_history', 'pilot_profile']);

    if (settingsError) {
      console.warn('ktm_settings 取得エラー:', settingsError);
    }

    let favorites: string[] = [];
    let itemDict: Record<string, string> = {};
    let laneMeta: any = null;
    let nextMatchRule: any = null;
    let highResHistory: any[] = [];
    let profile: PilotProfile | null = null;

    if (settingsData) {
      for (const row of settingsData) {
        if (row.key === 'pilot_fav_champions' && Array.isArray(row.value)) {
          favorites = row.value;
        } else if (row.key === 'pilot_item_dict' && row.value && typeof row.value === 'object') {
          itemDict = row.value;
        } else if ((row.key === 'lolalytics_lane_meta_stats' || row.key === 'opgg_lane_meta_stats') && row.value && typeof row.value === 'object') {
          laneMeta = row.value;
        } else if (row.key === 'pilot_next_match_rule' && row.value && typeof row.value === 'object') {
          nextMatchRule = row.value;
        } else if (row.key === 'pilot_highres_history' && Array.isArray(row.value)) {
          highResHistory = row.value;
        } else if (row.key === 'pilot_profile' && row.value && typeof row.value === 'object') {
          profile = normalizePilotProfile(row.value);
        }
      }
    }

    // 2. champion_lane_roles からレーン所属設定を取得
    const { data: laneData, error: laneError } = await supabase
      .from('champion_lane_roles')
      .select('champion, role, rank')
      .order('rank', { ascending: true });

    if (laneError) {
      console.warn('champion_lane_roles 取得エラー:', laneError);
    }

    const laneRoles: Record<string, string[]> = {};
    if (laneData) {
      for (const row of laneData) {
        if (!laneRoles[row.champion]) {
          laneRoles[row.champion] = [];
        }
        const role = row.role === 'ADC' ? 'ADC' : row.role;
        if (!laneRoles[row.champion].includes(role)) {
          laneRoles[row.champion].push(role);
        }
      }
    }

    if (!laneMeta) {
      try {
        const localPath = path.resolve(process.cwd(), 'src/data/lolalytics_lane_meta.json');
        if (fs.existsSync(localPath)) {
          laneMeta = JSON.parse(fs.readFileSync(localPath, 'utf-8'));
        }
      } catch {}
    }

    // 3. 自分のチャンピオン別勝率（soloq_match_history 直近500戦）
    let myWinRates: Record<string, MyChampionWinRate> = {};
    try {
      const { data: matchRows } = await supabase
        .from('soloq_match_history')
        .select('champion, win')
        .order('game_start_timestamp', { ascending: false })
        .limit(500);
      myWinRates = aggregateMyChampionWinRates(matchRows || []);
    } catch (e) {
      console.warn('myWinRates 集計スキップ:', e);
    }

    return NextResponse.json({
      success: true,
      favorites,
      itemDict,
      laneRoles,
      laneMeta,
      opggMeta: laneMeta, // 互換性のため維持
      myWinRates,
      nextMatchRule,
      highResHistory,
      profile,
    });
  } catch (err: any) {
    console.error('pilot/settings GET エラー:', err);
    return NextResponse.json({
      success: false,
      error: err.message || '設定の取得に失敗しました',
      favorites: [],
      itemDict: {},
      laneRoles: {},
    }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    if (!supabase) {
      return NextResponse.json({ success: false, error: 'Supabaseクライアントが未初期化です' }, { status: 500 });
    }

    const body = await req.json();
    const { key, value } = body;

    if (!key) {
      return NextResponse.json({ success: false, error: 'keyが指定されていません' }, { status: 400 });
    }

    // お気に入り設定の更新
    if (key === 'favorites' || key === 'pilot_fav_champions') {
      const favList = Array.isArray(value) ? value : [];
      const { error } = await supabase
        .from('ktm_settings')
        .upsert(
          { key: 'pilot_fav_champions', value: favList, updated_at: new Date().toISOString() },
          { onConflict: 'key' }
        );

      if (error) throw error;
      return NextResponse.json({ success: true, favorites: favList });
    }

    // アイテム辞書の更新
    if (key === 'itemDict' || key === 'pilot_item_dict') {
      const dictObj = value && typeof value === 'object' ? value : {};
      const { error } = await supabase
        .from('ktm_settings')
        .upsert(
          { key: 'pilot_item_dict', value: dictObj, updated_at: new Date().toISOString() },
          { onConflict: 'key' }
        );

      if (error) throw error;
      return NextResponse.json({ success: true, itemDict: dictObj });
    }

    // レーン所属設定の更新 (bulk: Record<string, string[]> または単一 { champion, roles })
    if (key === 'laneRoles' || key === 'pilot_custom_roles') {
      if (value && typeof value === 'object') {
        const entries = Object.entries(value as Record<string, string[]>);
        for (const [champion, roles] of entries) {
          if (!Array.isArray(roles)) continue;
          // 既存行を削除して再挿入
          await supabase.from('champion_lane_roles').delete().eq('champion', champion);
          if (roles.length > 0) {
            const rows = roles.map((role: string, idx: number) => ({
              champion,
              role: role === 'BOT' ? 'ADC' : role,
              rank: idx + 1,
              source: 'user_custom',
              updated_at: new Date().toISOString(),
            }));
            await supabase.from('champion_lane_roles').insert(rows);
          }
        }
        return NextResponse.json({ success: true });
      }
      return NextResponse.json({ success: false, error: '無効なlaneRolesデータ形式です' }, { status: 400 });
    }

    // 次戦ルールのクラウド同期（PC・スマホ・/pregame・/overlay間で共有）
    if (key === 'nextMatchRule' || key === 'pilot_next_match_rule') {
      if (value === null) {
        await supabase.from('ktm_settings').delete().eq('key', 'pilot_next_match_rule');
        return NextResponse.json({ success: true, nextMatchRule: null });
      }
      const { error } = await supabase
        .from('ktm_settings')
        .upsert(
          { key: 'pilot_next_match_rule', value, updated_at: new Date().toISOString() },
          { onConflict: 'key' }
        );
      if (error) throw error;
      return NextResponse.json({ success: true, nextMatchRule: value });
    }

    // 高解像度分析の直近20試合履歴のクラウド同期
    if (key === 'highResHistory' || key === 'pilot_highres_history') {
      const list = Array.isArray(value) ? value.slice(0, 20) : [];
      const { error } = await supabase
        .from('ktm_settings')
        .upsert(
          { key: 'pilot_highres_history', value: list, updated_at: new Date().toISOString() },
          { onConflict: 'key' }
        );
      if (error) throw error;
      return NextResponse.json({ success: true, highResHistory: list });
    }

    // パイロットプロファイル（別PC・リセット時の復元用SSoT）
    if (key === 'profile' || key === 'pilot_profile') {
      const normalized = normalizePilotProfile(value);
      const { error } = await supabase
        .from('ktm_settings')
        .upsert(
          { key: 'pilot_profile', value: normalized, updated_at: new Date().toISOString() },
          { onConflict: 'key' }
        );
      if (error) throw error;
      return NextResponse.json({ success: true, profile: normalized });
    }

    return NextResponse.json({ success: false, error: `未対応のキーです: ${key}` }, { status: 400 });
  } catch (err: any) {
    console.error('pilot/settings PUT エラー:', err);
    return apiErrorResponse(err, '設定の更新に失敗しました', 500, '[pilot/settings]', { includeSuccessFalse: true, allowSafeJapanese: true });
  }
}
