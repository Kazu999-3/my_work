"use client";

import { useState } from "react";
import { getPresetBuildDetails, type ChampionArchetype } from "@/lib/archetype";
import { Zap, BookOpen, Edit3, ChevronDown, ChevronUp } from "lucide-react";
import { getStageTactics } from "@/lib/tempoMetrics";
import type { ChampionDetail, BuildPreset, MeasuredBuild } from "./types";
import MeasuredBuildCard from "./MeasuredBuildCard";
import { useLolalyticsData } from "./useLolalyticsData";
import LolalyticsBuildCard from "./LolalyticsBuildCard";

// タブ1: 戦略・シチュエーション別ビルド
// 2026-10-07: app/page.tsx（2,840行）から分割。表示内容・動作は分割前と同じ。状態は page.tsx が持ち、ここは props で受け取って描画するだけ。
export default function BuildTab({ buildPreset, setBuildPreset, setIsItemDictModalOpen, setDictFocusKey, setDictFocusValue, selectedDetail, archetype, currentBuild, measuredBuild, currentRole, stageTactics }: {
  buildPreset: BuildPreset;
  setBuildPreset: (v: BuildPreset) => void;
  setIsItemDictModalOpen: (v: boolean) => void;
  setDictFocusKey: (v: string | undefined) => void;
  setDictFocusValue: (v: string | undefined) => void;
  selectedDetail: ChampionDetail;
  archetype: ChampionArchetype;
  currentBuild: ReturnType<typeof getPresetBuildDetails>;
  measuredBuild: MeasuredBuild | null;
  currentRole: string;
  stageTactics: ReturnType<typeof getStageTactics> | null;
}) {
  // 実測ビルドがある時、「標準コア」は実測カードで表示する（対タンク・対バーストは型ごとの一般例のまま）
  const showMeasured = !!measuredBuild && buildPreset === "standard";
  const { data: lolalyticsData, loading: lolalyticsLoading, error: lolalyticsError, retry: retryLolalytics } = useLolalyticsData(selectedDetail?.id, currentRole);
  // SPEC 71-56: 画面内のレーン表記は ADC に統一する（保存値・判定の BOT は変えない）
  const displayRole = currentRole === "BOT" ? "ADC" : currentRole;
  const hasLolalytics = Boolean(lolalyticsData?.builds || lolalyticsData?.runes);
  // SPEC 53: ビルド統計2系統（世界統計 + 独自実測）の二重展開を解消し、Lolalytics統計がある場合はシチュエーション別/独自実測を折りたたみに統合
  const [showSubBuilds, setShowSubBuilds] = useState(false);
  return (
              <div className="space-y-4">
                {/* 🛡️ Lolalytics 実戦ビルド ＆ ルーン統計カード（メイン1系統） */}
                <LolalyticsBuildCard
                  data={lolalyticsData}
                  loading={lolalyticsLoading}
                  currentRole={currentRole}
                  error={lolalyticsError}
                  onRetry={retryLolalytics}
                />

                {/* 🛠️ ビルド分岐の判断軸（Why & When） */}
                {selectedDetail.facts?.buildGuidance && selectedDetail.facts.buildGuidance.trim() && (
                  <div className="bg-zinc-900 border border-amber-500/30 rounded-2xl p-4 shadow-sm space-y-2">
                    <h3 className="text-sm font-black text-amber-300 flex items-center gap-2">
                      🛠️ ビルド分岐の判断軸（Why &amp; When）
                    </h3>
                    <p className="text-xs text-zinc-200 leading-relaxed whitespace-pre-wrap">
                      {selectedDetail.facts.buildGuidance}
                    </p>
                  </div>
                )}
                <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSubBuilds((v) => !v)}
                      className="flex items-center gap-2 text-left cursor-pointer"
                    >
                      <span className="text-sm font-black text-zinc-100">
                        シチュエーション別ビルド分岐{measuredBuild ? " ＆ 独自リプレイ実測" : ""}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        {archetype === "ap_mage" ? "APメイジ" :
                         archetype === "ap_assassin" ? "APアサシン" :
                         archetype === "ad_assassin" ? "脅威アサシン" :
                         archetype === "tank" ? "耐久タンク" :
                         archetype === "marksman" ? "マークスマン" :
                         archetype === "enchanter" ? "サポート" : "ADファイター"}
                      </span>
                      {hasLolalytics && (
                        <span className="text-[11px] text-zinc-400 flex items-center gap-0.5 font-bold">
                          {showSubBuilds ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          {showSubBuilds ? "閉じる" : "詳細を開く"}
                        </span>
                      )}
                    </button>

                    {/* 📖 アイテム辞書モーダル起動ボタン */}
                    <button
                      onClick={() => {
                        setDictFocusKey(undefined);
                        setDictFocusValue(undefined);
                        setIsItemDictModalOpen(true);
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-amber-300 border border-amber-500/40 text-xs font-bold transition cursor-pointer shadow-xs"
                      title="アイテム名の翻訳・辞書登録を開く"
                    >
                      <BookOpen size={13} className="text-amber-400" />
                      <span>アイテム辞書</span>
                    </button>
                  </div>

                  {(!hasLolalytics || showSubBuilds) && (
                  <div className="mt-3 pt-3 border-t border-zinc-800/80">
                    <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800 w-fit mb-2">
                      <button
                        onClick={() => setBuildPreset("standard")}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                          buildPreset === "standard"
                            ? "bg-amber-500 text-zinc-950 font-black shadow-xs"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        標準コア
                      </button>
                      <button
                        onClick={() => setBuildPreset("tank")}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                          buildPreset === "tank"
                            ? "bg-rose-500 text-white font-black shadow-xs"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        対タンク (貫通)
                      </button>
                      <button
                        onClick={() => setBuildPreset("burst")}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                          buildPreset === "burst"
                            ? "bg-cyan-500 text-zinc-950 font-black shadow-xs"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        対バースト (高耐久)
                      </button>
                    </div>

                  {/* 2026-10-07: ビルドの根拠を明示する。おすすめアイテム・ルーンは出典の無い AI 推定のことが多く、
                      無い時は型ごとの一般例（lib/archetype.ts の固定値）で埋めているため */}
                  <p className="text-[10px] text-zinc-500 mb-2 leading-relaxed">
                    {measuredBuild
                      ? `標準コアは${displayRole}での実測（直近30日・${measuredBuild.samples}試合）です。`
                      : (selectedDetail.facts?.trendItems?.length || 0) > 0
                      ? ((selectedDetail.facts?.buildSourceCount || 0) > 0
                        ? `標準コアのアイテム・ルーンは検索結果${selectedDetail.facts?.buildSourceCount}件をもとにした自動収集です。`
                        : "標準コアのアイテム・ルーンはAI推定（出典なし）です。")
                      : "このチャンピオン固有のビルド統計は未登録のため、型ごとの一般的な例を表示しています。"}
                    対タンク・対バーストは型ごとの一般的な例です。
                  </p>

                  {/* ビルド詳細3カラムカード */}
                  {showMeasured && measuredBuild ? (
                    <MeasuredBuildCard build={measuredBuild} />
                  ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800 hover:border-amber-500/40 transition">
                      <span className="text-[10px] font-black text-amber-400 uppercase block mb-1">
                        1コア (ファースト完成)
                      </span>
                      <div className="flex items-center justify-between gap-1">
                        <p className="font-bold text-zinc-100 text-sm truncate">
                          {currentBuild.firstCore}
                        </p>
                        <button
                          onClick={() => {
                            setDictFocusKey(currentBuild.firstCore);
                            setDictFocusValue(currentBuild.firstCore);
                            setIsItemDictModalOpen(true);
                          }}
                          className="p-1 rounded text-zinc-500 hover:text-amber-400 hover:bg-zinc-800 transition cursor-pointer shrink-0"
                          title="このアイテム名を辞書登録・編集"
                        >
                          <Edit3 size={12} />
                        </button>
                      </div>
                      <span className="text-[11px] text-zinc-400 mt-1 block">
                        {currentBuild.firstCoreDesc}
                      </span>
                    </div>

                    <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800 hover:border-cyan-500/40 transition">
                      <span className="text-[10px] font-black text-cyan-400 uppercase block mb-1">
                        2〜3コア (集団戦スパイク)
                      </span>
                      <div className="flex items-center justify-between gap-1">
                        <p className="font-bold text-zinc-100 text-sm truncate">
                          {currentBuild.coreSpike}
                        </p>
                        <button
                          onClick={() => {
                            setDictFocusKey(currentBuild.coreSpike);
                            setDictFocusValue(currentBuild.coreSpike);
                            setIsItemDictModalOpen(true);
                          }}
                          className="p-1 rounded text-zinc-500 hover:text-amber-400 hover:bg-zinc-800 transition cursor-pointer shrink-0"
                          title="このアイテム名を辞書登録・編集"
                        >
                          <Edit3 size={12} />
                        </button>
                      </div>
                      <span className="text-[11px] text-zinc-400 mt-1 block">
                        {currentBuild.coreSpikeDesc}
                      </span>
                    </div>

                    <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800 hover:border-emerald-500/40 transition">
                      <span className="text-[10px] font-black text-emerald-400 uppercase block mb-1">
                        キーストーン推奨ルーン
                      </span>
                      <p className="font-bold text-zinc-100 text-sm">
                        {currentBuild.runes}
                      </p>
                      <span className="text-[11px] text-zinc-400 mt-1 block">
                        {currentBuild.runesDesc}
                      </span>
                    </div>
                  </div>
                  )}
                  </div>
                  )}
                </div>

                {/* 時間帯別パワースパイク分析 */}
                <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 shadow-sm">
                  <h3 className="text-sm font-black text-zinc-100 mb-1 flex items-center gap-2">
                    <Zap size={16} className="text-amber-400" /> 時間帯別パワースパイク ＆ 立ち回り
                  </h3>
                  {/* SPEC 71-46: 時間帯別立ち回りの正本はこのビルドタブ。実戦メモ側は再掲として折りたたむ */}
                  <p className="text-[10px] text-zinc-500 mb-2.5">時間帯別立ち回りの正本はこの表示です（実戦メモタブの3段階手順書にも同じ内容を再掲しています）。</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                      <span className="font-black text-amber-400 block mb-1">Lv1〜3 (序盤・初動)</span>
                      <p className="text-zinc-300 text-[11px] leading-relaxed">
                        {stageTactics?.early || (selectedDetail.facts?.powerSpikes ? selectedDetail.facts.powerSpikes.split('\n')[0] : 'スキルを当てて主導権を取り、Lv2先行でウェーブをフリーズ。')}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                      <span className="font-black text-emerald-400 block mb-1">1コア〜Lv9 (中盤・主導権)</span>
                      <p className="text-zinc-300 text-[11px] leading-relaxed">
                        {stageTactics?.mid || '最も戦闘力が高いパワースパイク。ヘラルド・ドラゴン前にプッシュして視界制圧。'}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                      <span className="font-black text-cyan-400 block mb-1">集団戦 (終盤・決戦)</span>
                      <p className="text-zinc-300 text-[11px] leading-relaxed">
                        {stageTactics?.late || '正面から突っ込まず、側道から敵キャリーにCCを合わせ、耐久を活かして前線を維持。'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
  );
}
