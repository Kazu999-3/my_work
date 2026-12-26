// 攻略ライブラリ（/library）の型。
// 2026-10-07: page.tsx（796行）から分割。

type Freshness = 'fresh' | 'moderate' | 'stale';

export interface ArticleItem {
  id: number | string;
  title: string;
  champion?: string;
  channel?: string;
  /** 出典の著者・投稿者（APIが返す場合のみ） */
  author?: string | null;
  /** レビュー状態（approved / pending / rejected 等、未記録は null） */
  review_status?: string | null;
  char_count?: number;
  source_url?: string;
  tags?: string[];
  created_at: string;
  updated_at: string;
  published_at?: string | null;
  patch?: string;
  is_explicit_patch?: boolean;
  freshness?: Freshness;
  is_old_patch?: boolean;
  days_ago?: number;
  freshness_label?: string;
  freshness_color?: { bg: string; text: string; border: string };
  /** レーンガイド・辞典に統合済み（2026-10-07） */
  integrated?: boolean;
  /** 自動判定されたレーン (TOP, JG, MID, ADC, SUP, COMMON) */
  lane?: string;
  laneLabel?: string;
  /** 対面・VS記事フラグ */
  isMatchup?: boolean;
  enemyChampion?: string | null;
  enemyChampionJa?: string | null;
  matchupLabel?: string | null;
}

export interface ArticleDetail {
  id: number | string;
  title: string;
  champion?: string;
  /** 出典の著者・投稿者（APIが返す場合のみ） */
  author?: string | null;
  /** レビュー状態（approved / pending / rejected 等、未記録は null） */
  review_status?: string | null;
  source_url?: string;
  tags?: string[];
  content?: string;
  raw_content?: string;
  created_at: string;
  published_at?: string | null;
  patch?: string;
  is_explicit_patch?: boolean;
  freshness?: Freshness;
  is_old_patch?: boolean;
  days_ago?: number;
  freshness_label?: string;
  freshness_color?: { bg: string; text: string; border: string };
  lane?: string;
  laneLabel?: string;
  isMatchup?: boolean;
  enemyChampion?: string | null;
  enemyChampionJa?: string | null;
  matchupLabel?: string | null;
}

export type LibraryCategory = 'lol' | 'general';
export type LibrarySort = 'date_desc' | 'published_desc' | 'volume_desc' | 'date_asc' | 'title_asc';
export type LibraryLane = 'ALL' | 'TOP' | 'JG' | 'MID' | 'ADC' | 'SUP' | 'COMMON';
