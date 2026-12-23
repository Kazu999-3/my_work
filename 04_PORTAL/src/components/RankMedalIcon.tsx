"use client";

import React from "react";

export type RankTierKey =
  | "CHALLENGER"
  | "GRANDMASTER"
  | "MASTER"
  | "DIAMOND"
  | "EMERALD"
  | "PLATINUM"
  | "GOLD"
  | "SILVER"
  | "BRONZE"
  | "IRON"
  | "UNRANKED";

interface TierPalette {
  primary: string;
  secondary: string;
  rim: string;
  accent: string;
  label: string;
}

const TIER_PALETTES: Record<RankTierKey, TierPalette> = {
  CHALLENGER: {
    primary: "#38bdf8",
    secondary: "#0284c7",
    rim: "#fde047",
    accent: "#fef08a",
    label: "Challenger",
  },
  GRANDMASTER: {
    primary: "#ef4444",
    secondary: "#991b1b",
    rim: "#fca5a5",
    accent: "#fef2f2",
    label: "Grandmaster",
  },
  MASTER: {
    primary: "#a855f7",
    secondary: "#6b21a8",
    rim: "#e9d5ff",
    accent: "#faf5ff",
    label: "Master",
  },
  DIAMOND: {
    primary: "#60a5fa",
    secondary: "#1d4ed8",
    rim: "#bfdbfe",
    accent: "#eff6ff",
    label: "Diamond",
  },
  EMERALD: {
    primary: "#34d399",
    secondary: "#047857",
    rim: "#a7f3d0",
    accent: "#ecfdf5",
    label: "Emerald",
  },
  PLATINUM: {
    primary: "#2dd4bf",
    secondary: "#0f766e",
    rim: "#99f6e4",
    accent: "#f0fdfa",
    label: "Platinum",
  },
  GOLD: {
    primary: "#facc15",
    secondary: "#b45309",
    rim: "#fef08a",
    accent: "#fefce8",
    label: "Gold",
  },
  SILVER: {
    primary: "#cbd5e1",
    secondary: "#64748b",
    rim: "#f1f5f9",
    accent: "#ffffff",
    label: "Silver",
  },
  BRONZE: {
    primary: "#d97706",
    secondary: "#78350f",
    rim: "#fcd34d",
    accent: "#fef3c7",
    label: "Bronze",
  },
  IRON: {
    primary: "#71717a",
    secondary: "#3f3f46",
    rim: "#a1a1aa",
    accent: "#e4e4e7",
    label: "Iron",
  },
  UNRANKED: {
    primary: "#57534e",
    secondary: "#292524",
    rim: "#a8a29e",
    accent: "#d6d3d1",
    label: "Unranked",
  },
};

const TIER_EMOJI_URLS: Partial<Record<RankTierKey, string>> = {
  DIAMOND: "https://cdn.discordapp.com/emojis/1583441331014078556.webp?size=48",
  EMERALD: "https://cdn.discordapp.com/emojis/1583441281319829615.webp?size=48",
  PLATINUM: "https://cdn.discordapp.com/emojis/1583441231780782151.webp?size=48",
  GOLD: "https://cdn.discordapp.com/emojis/1583441181252001812.webp?size=48",
  SILVER: "https://cdn.discordapp.com/emojis/1583441132577095826.webp?size=48",
  BRONZE: "https://cdn.discordapp.com/emojis/1583441084611035258.webp?size=48",
  IRON: "https://cdn.discordapp.com/emojis/1583441007821725798.webp?size=48",
};

export function normalizeRankTierKey(rank?: string | null): RankTierKey {
  const r = (rank || "").toUpperCase().trim();
  if (r.includes("CHALLENGER")) return "CHALLENGER";
  if (r.includes("GRANDMASTER")) return "GRANDMASTER";
  if (r.includes("MASTER")) return "MASTER";
  if (r.includes("DIAMOND")) return "DIAMOND";
  if (r.includes("EMERALD")) return "EMERALD";
  if (r.includes("PLATINUM")) return "PLATINUM";
  if (r.includes("GOLD")) return "GOLD";
  if (r.includes("SILVER")) return "SILVER";
  if (r.includes("BRONZE")) return "BRONZE";
  if (r.includes("IRON")) return "IRON";
  return "UNRANKED";
}

/**
 * Discordの ktm_* メダル絵文字を優先表示し、未対応ティアはSVGメダルへフォールバックする内部MMRランクアイコン
 */
export function RankMedalIcon({
  rank,
  size = 18,
  className = "",
  title,
}: {
  rank?: string | null;
  size?: number;
  className?: string;
  title?: string;
}) {
  const tier = normalizeRankTierKey(rank);
  const p = TIER_PALETTES[tier];
  const emojiUrl = TIER_EMOJI_URLS[tier];

  if (emojiUrl) {
    return (
      <img
        src={emojiUrl}
        alt={title || `KTM ${p.label} メダル`}
        title={title}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        className={`inline-block shrink-0 object-contain ${className}`}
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
      aria-label={title || `KTM ${p.label} メダル`}
      role="img"
    >
      {title ? <title>{title}</title> : null}
      {/* 外枠シールド（メダル本体） */}
      <path
        d="M12 2L20 5.5V11.5C20 16.5 16.6 20.8 12 22C7.4 20.8 4 16.5 4 11.5V5.5L12 2Z"
        fill={p.secondary}
        stroke={p.rim}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {/* 内側プレート */}
      <path
        d="M12 4.2L17.8 6.8V11.4C17.8 15.2 15.3 18.4 12 19.6C8.7 18.4 6.2 15.2 6.2 11.4V6.8L12 4.2Z"
        fill={p.primary}
      />
      {/* 中央ジェム（上位ティアほどシャープなダイヤ型） */}
      <path
        d="M12 7.2L15.2 11.5L12 15.8L8.8 11.5L12 7.2Z"
        fill={p.accent}
        fillOpacity="0.92"
      />
    </svg>
  );
}
