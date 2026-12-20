"use client";

import React, { useState } from "react";

export type LaneIconRole = "TOP" | "JG" | "MID" | "ADC" | "SUP";

const CDRAGON_POSITION_BASE =
  "https://raw.communitydragon.org/latest/plugins/rcp-fe-lol-clash/global/default/assets/images/position-selector/positions";

const OFFICIAL_LANE_ICON_URLS: Record<LaneIconRole, string> = {
  TOP: `${CDRAGON_POSITION_BASE}/icon-position-top.png`,
  JG: `${CDRAGON_POSITION_BASE}/icon-position-jungle.png`,
  MID: `${CDRAGON_POSITION_BASE}/icon-position-middle.png`,
  ADC: `${CDRAGON_POSITION_BASE}/icon-position-bottom.png`,
  SUP: `${CDRAGON_POSITION_BASE}/icon-position-utility.png`,
};

function normalizeLaneRole(role: string): LaneIconRole | null {
  const r = (role || "").toUpperCase().trim();
  const normalized =
    r === "BOT" ? "ADC" : r === "JUNGLE" ? "JG" : r === "SUPPORT" ? "SUP" : r;
  if (
    normalized === "TOP" ||
    normalized === "JG" ||
    normalized === "MID" ||
    normalized === "ADC" ||
    normalized === "SUP"
  ) {
    return normalized;
  }
  return null;
}

/**
 * 画像読み込み失敗時のフォールバック用 SVG アイコン。
 */
const FallbackLaneSvg = ({
  role,
  className,
}: {
  role: LaneIconRole;
  className: string;
}) => {
  switch (role) {
    case "TOP":
      // 左上のL字（トップレーン）を強調し、右下に控えめな角を配置
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* トップレーン（左上L字） */}
          <path
            d="M3 3H19L15.5 6.5H6.5V15.5L3 19V3Z"
            fill="currentColor"
          />
          {/* ミッド中央の小さなアクセント（控えめ） */}
          <path
            d="M10 10H14V14H10V10Z"
            fill="currentColor"
            fillOpacity="0.3"
          />
          {/* ボットレーン（右下L字・控えめ） */}
          <path
            d="M21 21H9L12.5 17.5H17.5V12.5L21 9V21Z"
            fill="currentColor"
            fillOpacity="0.3"
          />
        </svg>
      );

    case "JG":
      // ジャングルの3本の草・ブッシュを模したシルエット
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* 中央の高い葉 */}
          <path
            d="M12 2.5C13.8 6.2 14.5 9.8 14 14.5L12 19.5L10 14.5C9.5 9.8 10.2 6.2 12 2.5Z"
            fill="currentColor"
          />
          {/* 左の葉 */}
          <path
            d="M5.2 6.5C7.6 8.8 9.2 11.8 9.5 16L8.2 19.5L5.8 16.5C4.5 13.5 4.2 9.8 5.2 6.5Z"
            fill="currentColor"
          />
          {/* 右の葉 */}
          <path
            d="M18.8 6.5C19.8 9.8 19.5 13.5 18.2 16.5L15.8 19.5L14.5 16C14.8 11.8 16.4 8.8 18.8 6.5Z"
            fill="currentColor"
          />
          {/* 根元のライン */}
          <path
            d="M7.5 20.5H16.5L15.2 22H8.8L7.5 20.5Z"
            fill="currentColor"
            fillOpacity="0.6"
          />
        </svg>
      );

    case "MID":
      // 左下から右上への対角線（ミッドレーン）を強調し、左上・右下を控えめに配置
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* 左上（控えめ） */}
          <path
            d="M3 3H13L9.8 6.2H6.2V9.8L3 13V3Z"
            fill="currentColor"
            fillOpacity="0.3"
          />
          {/* ミッドレーン（対角線） */}
          <path
            d="M3 21V16.8L16.8 3H21V7.2L7.2 21H3Z"
            fill="currentColor"
          />
          {/* 右下（控えめ） */}
          <path
            d="M21 21H11L14.2 17.8H17.8V14.2L21 11V21Z"
            fill="currentColor"
            fillOpacity="0.3"
          />
        </svg>
      );

    case "ADC":
      // 右下のL字（ボットレーン）を強調し、左上を控えめに配置
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* トップレーン（左上L字・控えめ） */}
          <path
            d="M3 3H15L11.5 6.5H6.5V11.5L3 15V3Z"
            fill="currentColor"
            fillOpacity="0.3"
          />
          {/* ミッド中央の小さなアクセント（控えめ） */}
          <path
            d="M10 10H14V14H10V10Z"
            fill="currentColor"
            fillOpacity="0.3"
          />
          {/* ボットレーン（右下L字） */}
          <path
            d="M21 21H5L8.5 17.5H17.5V8.5L21 5V21Z"
            fill="currentColor"
          />
        </svg>
      );

    case "SUP":
      // サポートの翼と中央のコア（保護・支援のシンボル）
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* 上部の宝石・コア */}
          <path
            d="M12 3.5L14.5 7.5L12 11.5L9.5 7.5L12 3.5Z"
            fill="currentColor"
          />
          {/* 左の翼 */}
          <path
            d="M2.5 8.5L9 11L7.5 15.5L4 13.5L2.5 8.5Z"
            fill="currentColor"
          />
          {/* 右の翼 */}
          <path
            d="M21.5 8.5L15 11L16.5 15.5L20 13.5L21.5 8.5Z"
            fill="currentColor"
          />
          {/* 下部の台座・盾 */}
          <path
            d="M8.5 13.5L12 15.5L15.5 13.5L14 19.5L12 21L10 19.5L8.5 13.5Z"
            fill="currentColor"
          />
        </svg>
      );

    default:
      return null;
  }
};

/**
 * LoL 公式レーンアイコン（CommunityDragon 公式アセット）を表示するコンポーネント。
 * 画像が読み込めない場合はフォールバック用の SVG アイコンを表示する。
 */
export const OfficialLaneIcon = ({
  role,
  className = "w-3.5 h-3.5",
}: {
  role: string;
  className?: string;
}) => {
  const [failedRole, setFailedRole] = useState<string | null>(null);
  const normalized = normalizeLaneRole(role);

  if (!normalized) {
    return null;
  }

  if (failedRole === normalized) {
    return <FallbackLaneSvg role={normalized} className={className} />;
  }

  return (
    <img
      key={normalized}
      src={OFFICIAL_LANE_ICON_URLS[normalized]}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      onError={() => setFailedRole(normalized)}
      className={`inline-block object-contain shrink-0 ${className}`}
    />
  );
};
