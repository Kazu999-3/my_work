import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from './supabaseAdmin';
import { getAuthSession, type AuthSession } from './authGuard';
import { isAdminDiscordId } from './userSession';
import {
  CARDS_ADMIN_ONLY,
  computePlayerCardStats,
  type DrawnCard,
  type MatchStatSample,
  type PlayerCardCatalogItem,
  type UserCardRow,
} from './tradingCards';

/**
 * トレカAPI共通の認証・権限ガード。
 * CARDS_ADMIN_ONLY === true の間は管理者のみ許可し、非管理者は 403 を返す。
 */
export async function requireCardsAccess(): Promise<
  { ok: true; session: AuthSession } | { ok: false; response: NextResponse }
> {
  const session = await getAuthSession();
  if (!session || !session.discordId) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: 'トレカを利用するにはDiscordログインが必要です。' },
        { status: 401 }
      ),
    };
  }
  if (CARDS_ADMIN_ONLY && !isAdminDiscordId(session.discordId)) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: '現在トレカ機能は管理者限定プレビュー中です。' },
        { status: 403 }
      ),
    };
  }
  return { ok: true, session };
}

/**
 * アクティブ選手と直近試合スタッツから、トレカカタログを生成する。
 * 必要列のみ取得 + 上限800行で Egress を抑制。
 */
export async function loadPlayerCardCatalog(): Promise<PlayerCardCatalogItem[]> {
  if (!supabase) return [];

  const [{ data: players, error: pErr }, { data: participants, error: mErr }] = await Promise.all([
    supabase
      .from('ktm_players')
      .select('id, name, mmr, highest_rank, role_preferences, is_active')
      .neq('is_active', false)
      .order('mmr', { ascending: false })
      .limit(200),
    supabase
      .from('ktm_match_participants')
      .select('player_name, champion_name, kills, deaths, assists, damage_dealt, mmr_delta, created_at')
      .order('created_at', { ascending: false })
      .limit(800),
  ]);

  if (pErr) {
    console.error('[tradingCardsServer] ktm_players fetch error:', pErr.message);
    return [];
  }
  if (mErr) {
    console.warn('[tradingCardsServer] ktm_match_participants fetch warning:', mErr.message);
  }

  const byName = new Map<string, MatchStatSample[]>();
  for (const row of participants || []) {
    const key = String(row.player_name || '').trim().toLowerCase();
    if (!key) continue;
    // mmr_delta === 0（お祭り等）は勝敗判定対象外としてスキップ
    if (row.mmr_delta == null || row.mmr_delta === 0) continue;
    const list = byName.get(key) || [];
    list.push({
      isWin: Number(row.mmr_delta) > 0,
      kills: typeof row.kills === 'number' ? row.kills : null,
      deaths: typeof row.deaths === 'number' ? row.deaths : null,
      assists: typeof row.assists === 'number' ? row.assists : null,
      damage: typeof row.damage_dealt === 'number' ? row.damage_dealt : null,
      championName: typeof row.champion_name === 'string' ? row.champion_name : null,
    });
    byName.set(key, list);
  }

  return ((players || []) as Array<{
    id?: number | null;
    name?: string | null;
    mmr?: number | null;
    highest_rank?: string | null;
    role_preferences?: { primary?: string } | null;
  }>)
    .filter((p) => p?.id && p?.name)
    .map((p) => {
      const key = String(p.name).trim().toLowerCase();
      let primaryRole = 'ALL';
      const prefs = p.role_preferences;
      if (prefs && typeof prefs === 'object' && typeof prefs.primary === 'string' && prefs.primary) {
        primaryRole = prefs.primary;
      }
      return computePlayerCardStats({
        playerId: Number(p.id),
        playerName: String(p.name),
        mainRole: primaryRole,
        highestRank: p.highest_rank || 'UNRANKED',
        mmr: typeof p.mmr === 'number' ? p.mmr : 1200,
        matches: byName.get(key) || [],
      });
    });
}

/** ユーザーの所持カード一覧（quantity > 0）を取得 */
export async function loadUserCards(ownerDiscordId: string): Promise<UserCardRow[]> {
  if (!supabase || !ownerDiscordId) return [];
  const { data, error } = await supabase
    .from('ktm_user_cards')
    .select('id, owner_discord_id, player_id, player_name, rarity, is_foil, quantity, obtained_at')
    .eq('owner_discord_id', ownerDiscordId)
    .gt('quantity', 0)
    .order('obtained_at', { ascending: false });

  if (error) {
    console.error('[tradingCardsServer] loadUserCards error:', error.message);
    return [];
  }
  return (data || []) as UserCardRow[];
}

/** 複数枚の抽選カードを ktm_user_cards へ加算保存する */
export async function grantUserCards(ownerDiscordId: string, cards: DrawnCard[]): Promise<void> {
  if (!supabase || cards.length === 0) return;

  // 同一パック内の重複を先にまとめる
  const grouped = new Map<string, { card: DrawnCard; count: number }>();
  for (const card of cards) {
    const k = `${card.playerId}:${card.rarity}:${card.isFoil ? 1 : 0}`;
    const prev = grouped.get(k);
    if (prev) prev.count += 1;
    else grouped.set(k, { card, count: 1 });
  }

  const existing = await loadUserCards(ownerDiscordId);
  const existingMap = new Map<string, UserCardRow>();
  for (const row of existing) {
    const k = `${row.player_id}:${row.rarity}:${row.is_foil ? 1 : 0}`;
    existingMap.set(k, row);
  }

  const nowIso = new Date().toISOString();
  const upsertRows = Array.from(grouped.entries()).map(([k, { card, count }]) => {
    const prev = existingMap.get(k);
    return {
      owner_discord_id: ownerDiscordId,
      player_id: card.playerId,
      player_name: card.playerName,
      rarity: card.rarity,
      is_foil: card.isFoil,
      quantity: (prev?.quantity || 0) + count,
      updated_at: nowIso,
    };
  });

  const { error } = await supabase
    .from('ktm_user_cards')
    .upsert(upsertRows, { onConflict: 'owner_discord_id,player_id,rarity,is_foil' });

  if (error) {
    throw new Error(`カード保存に失敗しました: ${error.message}`);
  }
}
