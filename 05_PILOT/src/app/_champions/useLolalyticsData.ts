"use client";

import { useState, useEffect, useCallback } from "react";

export interface LolalyticsItemEntry {
  items: Array<{ id: number; name: string }>;
  winRate: number;
  games: number;
}

export interface LolalyticsRuneSet {
  winRate: number;
  games: number;
  primaryPerks: Array<{ id: number; name: string }>;
  subPerks: Array<{ id: number; name: string }>;
}

export interface LolalyticsOpponent {
  id: string;
  name: string;
  winRate: number;
  games: number;
}

export interface LolalyticsData {
  success: boolean;
  source: string;
  period: string;
  champion: {
    id: string;
    name: string;
    lane: string;
  };
  stats?: {
    rank: number;
    winRate: number;
    pickRate: number;
    banRate: number;
    games: number;
    topWr: number;
    pctLane: number;
  };
  runes?: {
    pick: LolalyticsRuneSet | null;
    win: LolalyticsRuneSet | null;
  };
  builds?: {
    core1: LolalyticsItemEntry[];
    core2: LolalyticsItemEntry[];
    boots: LolalyticsItemEntry[];
  };
  matchups?: {
    favorable: LolalyticsOpponent[];
    difficult: LolalyticsOpponent[];
  };
}

const clientCache = new Map<string, LolalyticsData>();

// SPEC 71-51: 取得失敗を無言で消さない。error は画面に出せる平易な文言だけを持ち、
// 生の例外文・HTTPステータスは出さない。データなし（取得成功で中身が空）とは error=null で区別する。
function plainErrorMessage(status?: number): string {
  if (status === 429) return "統計の取得が混み合っています。少し待ってから再試行してください。";
  if (status !== undefined && status >= 500) return "統計サーバー側で問題が起きています。時間をおいて再試行してください。";
  if (status !== undefined) return "このチャンピオン・レーンの統計を取得できませんでした。";
  return "通信に失敗しました。接続を確認して再試行してください。";
}

export function useLolalyticsData(championId?: string, lane?: string) {
  const [data, setData] = useState<LolalyticsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    if (!championId) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }

    const currentLane = (lane || "TOP").toUpperCase();
    const cacheKey = `${championId}:${currentLane}`;

    if (clientCache.has(cacheKey)) {
      setData(clientCache.get(cacheKey)!);
      setError(null);
      setLoading(false);
      return;
    }

    let isMounted = true;
    // SPEC 56: チャンピオン/レーン切替直後に前チャンピオンのティア・勝率が一瞬見えるフリッカーを防止
    setData(null);
    setLoading(true);
    setError(null);

    fetch(`/api/lolalytics/champion?c=${encodeURIComponent(championId)}&lane=${encodeURIComponent(currentLane)}`)
      .then((res) => {
        if (!res.ok) throw Object.assign(new Error("fetch failed"), { status: res.status });
        return res.json();
      })
      .then((json: LolalyticsData) => {
        if (!isMounted) return;
        if (json.success) {
          clientCache.set(cacheKey, json);
          setData(json);
          setError(null);
        } else {
          setData(null);
          setError(plainErrorMessage());
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        console.warn("Lolalytics fetch failed:", err);
        setData(null);
        setError(plainErrorMessage(typeof err?.status === "number" ? err.status : undefined));
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [championId, lane, reloadKey]);

  const safeData =
    data &&
    championId &&
    data.champion?.id?.toLowerCase() === championId.toLowerCase()
      ? data
      : null;

  return { data: safeData, loading, error, retry };
}
