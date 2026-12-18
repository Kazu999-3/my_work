"use client";

import { useState } from "react";
import type { KnowledgeDetail } from "./types";

// 📒 攻略知見詳細ポップアップの状態と記事取得。2026-10-07 app/page.tsx から分離（処理は分離前と同じ）。
export function useKnowledgeModal() {
  const [selectedKnowledgeId, setSelectedKnowledgeId] = useState<string | number | null>(null);
  const [knowledgeDetail, setKnowledgeDetail] = useState<KnowledgeDetail | null>(null);
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);
  const [knowledgeError, setKnowledgeError] = useState<string | null>(null);
  const [knowledgeCopied, setKnowledgeCopied] = useState(false);

  const openKnowledgeModal = async (id: string | number) => {
    setSelectedKnowledgeId(id);
    setKnowledgeDetail(null);
    setKnowledgeError(null);
    setKnowledgeLoading(true);
    setKnowledgeCopied(false);
    try {
      const res = await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setKnowledgeError(data?.error || `知見の取得に失敗しました (${res.status})`);
        return;
      }
      if (!data?.article) {
        setKnowledgeError("該当する知見記事が見つかりませんでした。");
        return;
      }
      setKnowledgeDetail(data.article);
    } catch (e) {
      console.error("知見詳細取得失敗:", e);
      setKnowledgeError("知見の取得中にエラーが発生しました。");
    } finally {
      setKnowledgeLoading(false);
    }
  };

  return {
    selectedKnowledgeId, setSelectedKnowledgeId,
    knowledgeDetail, setKnowledgeDetail,
    knowledgeLoading,
    knowledgeError,
    knowledgeCopied, setKnowledgeCopied,
    openKnowledgeModal,
  };
}
