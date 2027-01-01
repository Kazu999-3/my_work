"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  Zap,
  BookOpen,
  AlertTriangle,
  ChevronDown,
  Check,
  Sparkles,
  Edit3,
  Copy,
  Crown,
  Target,
  Keyboard,
  RotateCcw,
} from "lucide-react";
import { getStageTactics } from "@/lib/tempoMetrics";
import type { ChampionDetail } from "./types";
import ChampionOptimizeModal from "./ChampionOptimizeModal";
import LiteMarkdown from "@/components/LiteMarkdown";
import KnowledgeCardStrip from "@/components/KnowledgeCardStrip";
import {
  aggregateBibleCards,
  applyKnowledgeCardFeedback,
  loadKnowledgeCardsFromStorage,
  fetchKnowledgeCardsCached,
  postKnowledgeCardFeedback,
  queryBibleCards,
  saveKnowledgeCardsToStorage,
  type AggregatedKnowledgeCard,
  type KnowledgeCard,
  type KnowledgeCardEvidence,
  type KnowledgeFeedbackType,
} from "@/lib/knowledgeCard";

function evidenceMap(
  groups: AggregatedKnowledgeCard[]
): Record<string, KnowledgeCardEvidence[]> {
  return Object.fromEntries(groups.map((g) => [g.representative.id, g.evidence]));
}

// タブ3: 📖 戦術バイブル（要点5枠カード ＋ Knowledge Card ＋ 文字数固定なし7章統合バイブル）
// 重複再掲（攻略メモ再掲・ビルド時間帯再掲・生原文ダンプ・JG決め打ち7項目）を撤去し役割を1本化
export default function BibleTab({
  isGlobalGuideExpanded,
  setIsGlobalGuideExpanded,
  globalGuideCopied,
  setGlobalGuideCopied,
  selectedDetail,
}: {
  isGlobalGuideExpanded: boolean;
  setIsGlobalGuideExpanded: (v: boolean) => void;
  globalGuideCopied: boolean;
  setGlobalGuideCopied: (v: boolean) => void;
  openKnowledgeModal?: (id: string | number) => void;
  selectedDetail: ChampionDetail;
  stageTactics?: ReturnType<typeof getStageTactics> | null;
}) {
  const [isOptimizeOpen, setIsOptimizeOpen] = useState(false);
  const [strategyText, setStrategyText] = useState(selectedDetail.globalGuide?.strategy || "");
  const [selectedSectionIdx, setSelectedSectionIdx] = useState<number | null>(null);
  const [allKnowledgeCards, setAllKnowledgeCards] = useState<KnowledgeCard[]>([]);

  // SPEC 60: チャンピオン絞り込み＋active/demoted 取得
  useEffect(() => {
    setAllKnowledgeCards(loadKnowledgeCardsFromStorage());
    let cancelled = false;
    fetchKnowledgeCardsCached(selectedDetail.id, {
      statuses: ["active", "demoted"],
    }).then((cards) => {
      if (!cancelled) setAllKnowledgeCards(cards);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedDetail.id]);

  const bibleKnowledge = useMemo(
    () => queryBibleCards(allKnowledgeCards, selectedDetail.id),
    [allKnowledgeCards, selectedDetail.id]
  );

  const bibleActiveGroups = useMemo(
    () => aggregateBibleCards(bibleKnowledge.active),
    [bibleKnowledge.active]
  );
  const bibleDemotedGroups = useMemo(
    () => aggregateBibleCards(bibleKnowledge.demoted),
    [bibleKnowledge.demoted]
  );

  const handleKnowledgeFeedback = (cardId: string, feedbackType: KnowledgeFeedbackType) => {
    const next = allKnowledgeCards.map((c) =>
      c.id === cardId ? applyKnowledgeCardFeedback(c, feedbackType) : c
    );
    setAllKnowledgeCards(next);
    saveKnowledgeCardsToStorage(next);
    postKnowledgeCardFeedback(cardId, feedbackType);
  };

  useEffect(() => {
    setStrategyText(selectedDetail.globalGuide?.strategy || "");
    setSelectedSectionIdx(null);
  }, [selectedDetail.id, selectedDetail.globalGuide?.strategy]);

  const sections = useMemo(() => {
    const raw = (strategyText || "").trim();
    if (!raw) return [];
    const lines = raw.split(/\r?\n/);
    const out: { title: string; body: string }[] = [];
    let curTitle = "概要・基本方針";
    let curLines: string[] = [];
    for (const line of lines) {
      const m = line.match(/^#{1,2}\s+(.+)$/);
      if (m) {
        if (curLines.join("\n").trim()) {
          out.push({ title: curTitle, body: curLines.join("\n").trim() });
        }
        curTitle = m[1].trim();
        curLines = [line];
      } else {
        curLines.push(line);
      }
    }
    if (curLines.join("\n").trim()) {
      out.push({ title: curTitle, body: curLines.join("\n").trim() });
    }
    return out;
  }, [strategyText]);

  const displayedStrategy =
    selectedSectionIdx !== null && sections[selectedSectionIdx]
      ? sections[selectedSectionIdx].body
      : strategyText;

  // 要点5枠カード用データ（値がある項目だけ描画、上限5箇条書き）
  const strengthLines = (selectedDetail.facts?.strengths || []).slice(0, 5);
  const ngLines = useMemo(() => {
    const traps = selectedDetail.bible?.traps || [];
    const weak = selectedDetail.facts?.weaknesses || [];
    return Array.from(new Set([...traps, ...weak])).slice(0, 5);
  }, [selectedDetail.bible?.traps, selectedDetail.facts?.weaknesses]);
  const spikeText = (selectedDetail.facts?.powerSpikes || "").trim();
  const clearTime = (selectedDetail.facts?.fullClearTime || "").trim();
  const comboLines = useMemo(() => {
    const fromCustom = selectedDetail.facts?.coreCombos || [];
    if (fromCustom.length > 0) return fromCustom.slice(0, 5);
    const kill = (selectedDetail.bible?.killCombo || "").trim();
    return kill ? [kill] : [];
  }, [selectedDetail.facts?.coreCombos, selectedDetail.bible?.killCombo]);
  const behindLines = (selectedDetail.facts?.behindPlaybook || []).slice(0, 5);

  const hasSummaryCards =
    strengthLines.length > 0 ||
    ngLines.length > 0 ||
    Boolean(spikeText || clearTime) ||
    comboLines.length > 0 ||
    behindLines.length > 0;

  return (
    <div className="space-y-4">
      {/* ⚡ 実戦要点カード（試合前30秒で確認する5枠・値がある項目のみ表示） */}
      {hasSummaryCards && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {strengthLines.length > 0 && (
            <div className="bg-zinc-900 border border-emerald-500/30 rounded-2xl p-4 space-y-2 shadow-sm">
              <h3 className="text-sm font-black text-emerald-400 flex items-center gap-1.5">
                <Target size={15} /> 🎯 勝ち筋 ＆ 強み
              </h3>
              <ul className="space-y-1.5 text-xs text-zinc-200 list-disc pl-4 leading-relaxed">
                {strengthLines.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
          )}

          {ngLines.length > 0 && (
            <div className="bg-zinc-900 border border-rose-500/30 rounded-2xl p-4 space-y-2 shadow-sm">
              <h3 className="text-sm font-black text-rose-400 flex items-center gap-1.5">
                <AlertTriangle size={15} /> ⚠️ 弱み ＆ 絶対NG行動
              </h3>
              <ul className="space-y-1.5 text-xs text-rose-200 list-disc pl-4 leading-relaxed">
                {ngLines.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {(spikeText || clearTime) && (
            <div className="bg-zinc-900 border border-amber-500/30 rounded-2xl p-4 space-y-2 shadow-sm">
              <h3 className="text-sm font-black text-amber-400 flex items-center gap-1.5">
                <Zap size={15} /> ⚡ パワースパイク ＆ 初動目安
              </h3>
              {clearTime && (
                <div className="inline-block px-2.5 py-1 rounded-lg bg-zinc-950 border border-cyan-500/30 text-xs font-mono font-bold text-cyan-300">
                  初動クリア目安: {clearTime}
                </div>
              )}
              {spikeText && (
                <p className="text-xs text-zinc-200 leading-relaxed whitespace-pre-wrap">
                  {spikeText}
                </p>
              )}
            </div>
          )}

          {comboLines.length > 0 && (
            <div className="bg-zinc-900 border border-cyan-500/30 rounded-2xl p-4 space-y-2 shadow-sm">
              <h3 className="text-sm font-black text-cyan-400 flex items-center gap-1.5">
                <Keyboard size={15} /> ⌨️ コアコンボ ＆ 操作の極意
              </h3>
              <ul className="space-y-1.5 text-xs text-zinc-200 list-disc pl-4 leading-relaxed">
                {comboLines.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </div>
          )}

          {behindLines.length > 0 && (
            <div className="bg-zinc-900 border border-purple-500/30 rounded-2xl p-4 space-y-2 shadow-sm md:col-span-2">
              <h3 className="text-sm font-black text-purple-400 flex items-center gap-1.5">
                <RotateCcw size={15} /> 🔄 劣勢時の立て直し（Behind Playbook）
              </h3>
              <ul className="space-y-1.5 text-xs text-zinc-200 list-disc pl-4 leading-relaxed">
                {behindLines.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* 📚 抽出済み Knowledge Card */}
      <KnowledgeCardStrip
        title={
          bibleActiveGroups.length === bibleKnowledge.active.length
            ? "📚 実戦 Knowledge Card"
            : `📚 実戦 Knowledge Card（集約後${bibleActiveGroups.length}件 / 元${bibleKnowledge.active.length}件）`
        }
        cards={bibleActiveGroups.map((g) => g.representative)}
        onFeedback={handleKnowledgeFeedback}
        evidenceByCardId={evidenceMap(bibleActiveGroups)}
      />
      {bibleDemotedGroups.length > 0 && (
        <details className="rounded-2xl border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5">
          <summary className="cursor-pointer text-xs font-bold text-zinc-400 hover:text-zinc-200 select-none">
            降格中 Knowledge Card（集約後{bibleDemotedGroups.length}件 / 元{bibleKnowledge.demoted.length}件）を開く
          </summary>
          <div className="pt-3">
            <KnowledgeCardStrip
              title="降格中（評価で昇格可能）"
              cards={bibleDemotedGroups.map((g) => g.representative)}
              onFeedback={handleKnowledgeFeedback}
              evidenceByCardId={evidenceMap(bibleDemotedGroups)}
            />
          </div>
        </details>
      )}

      {/* 👑 7章統合戦術バイブル（文字数固定なし・章ピル切替） */}
      {selectedDetail.globalGuide && selectedDetail.globalGuide.strategy ? (
        <div className="bg-zinc-900 border border-amber-500/30 rounded-2xl p-4 sm:p-5 shadow-md relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0">
                <Crown size={18} />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-black px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    📖 統合戦術バイブル
                  </span>
                  <span className="text-xs font-mono text-zinc-400">
                    約{strategyText.length.toLocaleString()}文字
                  </span>
                </div>
                <h3 className="text-sm sm:text-base font-black text-zinc-100 mt-1">
                  {selectedDetail.globalGuide.title}
                </h3>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
              <button
                onClick={() => {
                  if (!strategyText) return;
                  navigator.clipboard.writeText(strategyText);
                  setGlobalGuideCopied(true);
                  setTimeout(() => setGlobalGuideCopied(false), 2000);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold border border-zinc-700 transition cursor-pointer"
              >
                {globalGuideCopied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                <span>{globalGuideCopied ? "コピー完了" : "コピー"}</span>
              </button>

              <details className="relative">
                <summary className="px-2.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold border border-zinc-700 cursor-pointer list-none">
                  🔧 管理
                </summary>
                <div className="absolute right-0 mt-1.5 w-44 p-1.5 rounded-xl bg-zinc-900 border border-zinc-700 shadow-xl z-20 space-y-1">
                  <Link
                    href={`/admin/dict-maintenance?c=${encodeURIComponent(selectedDetail.id)}`}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 text-amber-300 text-xs font-bold transition"
                  >
                    <Edit3 size={13} />
                    <span>メンテ編集 ↗</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => setIsOptimizeOpen(true)}
                    className="w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 text-amber-300 text-xs font-bold transition cursor-pointer text-left"
                  >
                    <Sparkles size={13} className="text-amber-400" />
                    <span>AI最適化</span>
                  </button>
                </div>
              </details>
            </div>
          </div>

          {sections.length > 1 && (
            <div className="mt-3 flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedSectionIdx(null)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer transition ${
                  selectedSectionIdx === null
                    ? "bg-amber-500 text-zinc-950 border-amber-400"
                    : "bg-zinc-950 text-zinc-300 border-zinc-800 hover:bg-zinc-800"
                }`}
              >
                全章表示
              </button>
              {sections.map((sec, idx) => (
                <button
                  key={`${sec.title}-${idx}`}
                  type="button"
                  onClick={() => {
                    setSelectedSectionIdx(idx);
                    setIsGlobalGuideExpanded(true);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer transition truncate max-w-[210px] ${
                    selectedSectionIdx === idx
                      ? "bg-amber-500/20 text-amber-300 border-amber-500/50"
                      : "bg-zinc-950 text-zinc-300 border-zinc-800 hover:bg-zinc-800"
                  }`}
                  title={sec.title}
                >
                  {sec.title}
                </button>
              ))}
            </div>
          )}

          <div className="mt-4 relative">
            <div
              className={`transition-all duration-300 ${
                !isGlobalGuideExpanded && selectedSectionIdx === null ? "max-h-72 overflow-hidden" : ""
              }`}
            >
              <LiteMarkdown
                text={displayedStrategy}
                className="text-xs sm:text-sm text-zinc-200 leading-relaxed space-y-2"
              />
            </div>

            {!isGlobalGuideExpanded && selectedSectionIdx === null && (
              <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-zinc-900 via-zinc-900/80 to-transparent flex items-end justify-center pb-2 pointer-events-none">
                <button
                  onClick={() => setIsGlobalGuideExpanded(true)}
                  className="pointer-events-auto px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs shadow-md transition cursor-pointer flex items-center gap-1.5"
                >
                  <span>バイブル全文を展開（約{strategyText.length.toLocaleString()}文字）</span>
                  <ChevronDown size={14} />
                </button>
              </div>
            )}

            {isGlobalGuideExpanded && selectedSectionIdx === null && (
              <div className="mt-4 pt-3 border-t border-zinc-800 flex justify-center">
                <button
                  onClick={() => setIsGlobalGuideExpanded(false)}
                  className="px-4 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold text-xs border border-zinc-700 transition cursor-pointer"
                >
                  ▲ 折りたたむ
                </button>
              </div>
            )}
          </div>

          <ChampionOptimizeModal
            isOpen={isOptimizeOpen}
            onClose={() => setIsOptimizeOpen(false)}
            championId={selectedDetail.id}
            championName={selectedDetail.jpName || selectedDetail.id}
            currentStrategy={strategyText}
            onSuccess={(newText) => {
              setStrategyText(newText);
              if (selectedDetail.globalGuide) {
                selectedDetail.globalGuide.strategy = newText;
              }
            }}
          />
        </div>
      ) : (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 text-center space-y-2">
          <BookOpen size={22} className="mx-auto text-zinc-500" />
          <p className="text-sm font-bold text-zinc-200">
            {selectedDetail.jpName} の統合戦術バイブルはまだ作成されていません
          </p>
          <p className="text-xs text-zinc-400">
            「🎬 元記事・動画」タブで根拠となる動画を確認するか、記事を承認・統合するとここに反映されます。
          </p>
        </div>
      )}
    </div>
  );
}
