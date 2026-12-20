"use client";

import React, { useState } from "react";
import { normalizeRankTierKey, type RankTierKey } from "./RankMedalIcon";

const CDRAGON_RANKED_EMBLEM_BASE =
  "https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-static-assets/global/default/images/ranked-emblem";

const OFFICIAL_RANK_EMBLEM_URLS: Partial<Record<RankTierKey, string>> = {
  IRON: `${CDRAGON_RANKED_EMBLEM_BASE}/emblem-iron.png`,
  BRONZE: `${CDRAGON_RANKED_EMBLEM_BASE}/emblem-bronze.png`,
  SILVER: `${CDRAGON_RANKED_EMBLEM_BASE}/emblem-silver.png`,
  GOLD: `${CDRAGON_RANKED_EMBLEM_BASE}/emblem-gold.png`,
  PLATINUM: `${CDRAGON_RANKED_EMBLEM_BASE}/emblem-platinum.png`,
  EMERALD: `${CDRAGON_RANKED_EMBLEM_BASE}/emblem-emerald.png`,
  DIAMOND: `${CDRAGON_RANKED_EMBLEM_BASE}/emblem-diamond.png`,
  MASTER: `${CDRAGON_RANKED_EMBLEM_BASE}/emblem-master.png`,
  GRANDMASTER: `${CDRAGON_RANKED_EMBLEM_BASE}/emblem-grandmaster.png`,
  CHALLENGER: `${CDRAGON_RANKED_EMBLEM_BASE}/emblem-challenger.png`,
};

interface EmblemStyle {
  core: string;
  wing: string;
  trim: string;
  glow: string;
  label: string;
  tierLevel: 1 | 2 | 3 | 4;
}

const EMBLEM_STYLES: Record<RankTierKey, EmblemStyle> = {
  IRON: {
    core: "#52525b",
    wing: "#3f3f46",
    trim: "#a1a1aa",
    glow: "#d4d4d8",
    label: "Iron",
    tierLevel: 1,
  },
  BRONZE: {
    core: "#b45309",
    wing: "#78350f",
    trim: "#f59e0b",
    glow: "#fde68a",
    label: "Bronze",
    tierLevel: 1,
  },
  SILVER: {
    core: "#94a3b8",
    wing: "#475569",
    trim: "#e2e8f0",
    glow: "#ffffff",
    label: "Silver",
    tierLevel: 1,
  },
  GOLD: {
    core: "#eab308",
    wing: "#a16207",
    trim: "#fef08a",
    glow: "#fef9c3",
    label: "Gold",
    tierLevel: 2,
  },
  PLATINUM: {
    core: "#14b8a6",
    wing: "#0f766e",
    trim: "#99f6e4",
    glow: "#ccfbf1",
    label: "Platinum",
    tierLevel: 2,
  },
  EMERALD: {
    core: "#10b981",
    wing: "#047857",
    trim: "#6ee7b7",
    glow: "#d1fae5",
    label: "Emerald",
    tierLevel: 2,
  },
  DIAMOND: {
    core: "#3b82f6",
    wing: "#1d4ed8",
    trim: "#bfdbfe",
    glow: "#eff6ff",
    label: "Diamond",
    tierLevel: 3,
  },
  MASTER: {
    core: "#9333ea",
    wing: "#581c87",
    trim: "#e9d5ff",
    glow: "#faf5ff",
    label: "Master",
    tierLevel: 3,
  },
  GRANDMASTER: {
    core: "#dc2626",
    wing: "#7f1d1d",
    trim: "#fca5a5",
    glow: "#fef2f2",
    label: "Grandmaster",
    tierLevel: 4,
  },
  CHALLENGER: {
    core: "#0ea5e9",
    wing: "#0369a1",
    trim: "#fde047",
    glow: "#fef9c3",
    label: "Challenger",
    tierLevel: 4,
  },
  UNRANKED: {
    core: "#57534e",
    wing: "#292524",
    trim: "#a8a29e",
    glow: "#d6d3d1",
    label: "Unranked",
    tierLevel: 1,
  },
};

/**
 * Riot公式ソロ/フレックスランク用の翼エンブレム（CommunityDragon 公式アセット）を表示するコンポーネント。
 * 内部MMR用の RankMedalIcon（Kメダル）と明確に区別する。
 * 画像が読み込めない場合や UNRANKED の場合はフォールバック用の SVG アイコンを表示する。
 */
export function OfficialRankEmblemIcon({
  rank,
  size = 16,
  className = "",
  title,
}: {
  rank?: string | null;
  size?: number;
  className?: string;
  title?: string;
}) {
  const [failedTier, setFailedTier] = useState<RankTierKey | null>(null);
  const tier = normalizeRankTierKey(rank);
  const s = EMBLEM_STYLES[tier];
  const emblemUrl = OFFICIAL_RANK_EMBLEM_URLS[tier];
  const label = title || `公式ランク ${s.label}`;

  if (emblemUrl && failedTier !== tier) {
    return (
      <img
        key={tier}
        src={emblemUrl}
        alt={label}
        title={title}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        onError={() => setFailedTier(tier)}
        style={{ width: size, height: size }}
        className={`inline-block object-contain shrink-0 ${className}`}
      />
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block shrink-0 ${className}`}
      aria-label={label}
      role="img"
    >
      {title ? <title>{title}</title> : null}

      {/* 左右のウィング（ティアが上がるほど大きく鋭くなる） */}
      {s.tierLevel === 1 && (
        <path
          d="M3 10L7.5 8.5V14.5L4 13L3 10ZM21 10L16.5 8.5V14.5L20 13L21 10Z"
          fill={s.wing}
          stroke={s.trim}
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
      )}
      {s.tierLevel === 2 && (
        <path
          d="M2 8.5L7.5 7V15L3.5 13.5L2 8.5ZM22 8.5L16.5 7V15L20.5 13.5L22 8.5Z"
          fill={s.wing}
          stroke={s.trim}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      )}
      {s.tierLevel === 3 && (
        <path
          d="M1.5 7L8 6.5V15.5L3 14L4.5 11.5L1.5 7ZM22.5 7L16 6.5V15.5L21 14L19.5 11.5L22.5 7Z"
          fill={s.wing}
          stroke={s.trim}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      )}
      {s.tierLevel === 4 && (
        <path
          d="M1 5.5L8 6V16L2.5 14.5L4.5 11.5L1 5.5ZM23 5.5L16 6V16L21.5 14.5L19.5 11.5L23 5.5Z"
          fill={s.wing}
          stroke={s.trim}
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      )}

      {/* 上部クラウン / クレスト装飾（Gold以上で段階的に豪華になる） */}
      {s.tierLevel === 2 && (
        <path
          d="M9.5 5.5L12 2.8L14.5 5.5H9.5Z"
          fill={s.trim}
        />
      )}
      {s.tierLevel === 3 && (
        <path
          d="M8.5 6L10 3L12 4.8L14 3L15.5 6H8.5Z"
          fill={s.trim}
        />
      )}
      {s.tierLevel === 4 && (
        <path
          d="M7.5 6L9.2 2.4L12 4.5L14.8 2.4L16.5 6H7.5Z"
          fill={s.trim}
        />
      )}

      {/* 中央クレスト本体（六角〜菱形の紋章コア） */}
      <path
        d="M12 5L17 8.5V14.5L12 20L7 14.5V8.5L12 5Z"
        fill={s.core}
        stroke={s.trim}
        strokeWidth="1.4"
        strokeLinejoin="round"
      />

      {/* 中央の輝き（宝石ハイライト） */}
      <path
        d="M12 8.2L14.6 11.5L12 15.8L9.4 11.5L12 8.2Z"
        fill={s.glow}
        fillOpacity="0.9"
      />
    </svg>
  );
}
