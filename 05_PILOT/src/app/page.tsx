"use client";

import { useState, useMemo, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import championsSummary from "@/data/champions_summary.json";
import { ArrowLeft, Target, Check } from "lucide-react";
import KnowledgeIngestModal from "@/components/KnowledgeIngestModal";
import { MatchupPicker } from "./_champions/MatchupPicker";
import LaneMaintenanceModal from "./_champions/LaneMaintenanceModal";
import ItemDictionaryModal from "./_champions/ItemDictionaryModal";
import RevisionHistoryModal from "./_champions/RevisionHistoryModal";
import { CHAMP_ALIASES } from "@/lib/champAliases";
import { usePilotSettings } from "./_champions/usePilotSettings";
import { usePilotProfile } from "@/lib/usePilotProfile";
import { loadActiveMatchup, saveActiveMatchup } from "@/lib/activeMatchup";
import { useKnowledgeModal } from "./_champions/useKnowledgeModal";
import { useChampionDetailData } from "./_champions/useChampionDetailData";
import { filterAndSortChampions } from "@/lib/tierScoreCalculator";
import type { ChampionSummary, DetailTab, ChampSort, BuildPreset } from "./_champions/types";
import ChampionHeroBanner from "./_champions/ChampionHeroBanner";
import VsComparePanel from "./_champions/VsComparePanel";
import LaneTempoHud from "./_champions/LaneTempoHud";
import PickGuideCard from "./_champions/PickGuideCard";
import DetailTabsNav from "./_champions/DetailTabsNav";
import BuildTab from "./_champions/BuildTab";
import MatchupTab from "./_champions/MatchupTab";
import BibleTab from "./_champions/BibleTab";
import LibraryTab from "./_champions/LibraryTab";
import ChampionListView from "./_champions/ChampionListView";
import KnowledgeDetailModal from "./_champions/KnowledgeDetailModal";
import PageGuide from "@/components/PageGuide";


function PilotApp() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawChampParam = searchParams.get("c");

  const [search, setSearch] = useState("");
  // SPEC 53: 辞典初期値をJG（お気に入り優先ソートは filterAndSortChampions 側で反映）
  const [roleFilter, setRoleFilter] = useState("JG");
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [champSort, setChampSort] = useState<ChampSort>("tier");

  // 詳細タブはURL(?t=)に持たせる。再読み込みやリンク共有でも同じタブが開くように(2026-10-05)。
  // チャンピオン詳細の中の小タブなので、履歴は積まずに置き換える(戻るボタンで一覧へ戻れるように)
  const tabParam = searchParams.get("t");
  const activeTab: DetailTab =
    tabParam === "matchup" || tabParam === "bible" || tabParam === "library" ? tabParam : "build";
  const setActiveTab = (tab: DetailTab) => {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === "build") params.delete("t");
    else params.set("t", tab);
    const qs = params.toString();
    router.replace(qs ? `/?${qs}` : "/", { scroll: false });
  };
  const [buildPreset, setBuildPreset] = useState<BuildPreset>("standard");
  const [showCdTable, setShowCdTable] = useState(false);

  // ⚔️ 対面VS直接比較モード (Split View)
  const enemyParam = (searchParams.get("enemy") || "").trim();
  const [vsMode, setVsMode] = useState(Boolean(enemyParam));
  const [vsEnemyId, setVsEnemyId] = useState(enemyParam);

  useEffect(() => {
    if (enemyParam) {
      setVsEnemyId(enemyParam);
      setVsMode(true);
    }
  }, [enemyParam]);

  // 🎯 対面相性チェッカー (Matchup Picker) モード
  const [showMatchupPicker, setShowMatchupPicker] = useState(false);

  // 🛠️ レーン所属メンテナンスモーダル
  const [isLaneModalOpen, setIsLaneModalOpen] = useState(false);
  const [focusedLaneChampId, setFocusedLaneChampId] = useState<string | undefined>(undefined);

  // 📖 アイテム翻訳辞書モーダル
  const [isItemDictModalOpen, setIsItemDictModalOpen] = useState(false);
  const [dictFocusKey, setDictFocusKey] = useState<string | undefined>(undefined);
  const [dictFocusValue, setDictFocusValue] = useState<string | undefined>(undefined);

  // 📥 戦術取込モーダル状態
  const [isIngestOpen, setIsIngestOpen] = useState(false);
  const [ingestNotice, setIngestNotice] = useState<string | null>(null);

  // 👑 統合戦術マスター教本（GLOBAL本文）の展開・コピー状態
  const [isGlobalGuideExpanded, setIsGlobalGuideExpanded] = useState(false);
  const [globalGuideCopied, setGlobalGuideCopied] = useState(false);

  // 📜 編集・統合履歴モーダル状態
  const [isRevisionModalOpen, setIsRevisionModalOpen] = useState(false);

  // 📒 攻略メモ詳細ポップアップモーダル状態
  const {
    selectedKnowledgeId, setSelectedKnowledgeId, knowledgeDetail, setKnowledgeDetail,
    knowledgeLoading, knowledgeError, knowledgeCopied, setKnowledgeCopied, openKnowledgeModal,
  } = useKnowledgeModal();

  // お気に入り・レーン所属・アイテム辞書・Lolalyticsメタ（端末とDBを同期）
  const { favorites, customRoles, customItemDict, laneMeta, handleRolesSaved, handleDictionarySaved, toggleFavorite } = usePilotSettings();
  const { profile } = usePilotProfile();

  useEffect(() => {
    if (profile.mainRole) {
      setRoleFilter(profile.mainRole === "ADC" ? "BOT" : profile.mainRole);
    }
  }, [profile.mainRole]);

  // 選択中チャンピオンの詳細・レーン・アーキタイプ・ビルド・テンポ指標・ピック判断
  const {
    selectedDetail, vsEnemyDetail, availableRoles, currentRole, setCurrentRole, currentLaneMeta,
    archetype, currentBuild, measuredBuild, vsEnemyArchetype, spikeValues, measuredSpikes, laneTempo, stageTactics, dynamicPickGuide, matchedVsNote,
  } = useChampionDetailData({ rawChampParam, vsEnemyId, customRoles, customItemDict, buildPreset, laneMeta });

  // カスタムレーン設定を反映したチャンピオン一覧
  const displayChampions = useMemo(() => {
    const list = championsSummary as ChampionSummary[];
    return list.map((c) => {
      const override = customRoles[c.id];
      if (override && Array.isArray(override) && override.length > 0) {
        return { ...c, roles: override };
      }
      return c;
    });
  }, [customRoles]);

  // チャンピオン一覧フィルタ ＆ ソート（Tier・名前・勝率・攻略メモ数対応）
  const filteredChampions = useMemo(
    () => filterAndSortChampions(displayChampions, { search, roleFilter, showFavoritesOnly, favorites, champSort, laneMeta, aliases: CHAMP_ALIASES }),
    [displayChampions, search, roleFilter, showFavoritesOnly, favorites, champSort, laneMeta],
  );


  // SPEC 71-62: 対面チェッカーから相手を選んで決定した場合は相手も保存し、試合前画面
  // （プレゲーム）へ引き継ぐ（詳細画面・AIコーチには相手は自動表示されない）。
  // SPEC 72-72: 相手が明示されない選択（一覧からの選択・サンプル表示のままの決定）では、
  // 保存済みの相手を空で上書きして消さない。自分だけ更新し、相手とレーンは残す。
  const selectChampion = (id: string, enemyId?: string) => {
    if (enemyId) {
      saveActiveMatchup({ my: id, enemy: enemyId });
    } else {
      const saved = loadActiveMatchup();
      saveActiveMatchup({ my: id, enemy: saved?.enemy ?? "", lane: saved?.lane });
    }
    const params = new URLSearchParams(searchParams.toString());
    params.set("c", id);
    router.push(`/?${params.toString()}`);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const clearSelection = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("c");
    params.delete("t");
    params.delete("enemy");
    setVsMode(false);
    setVsEnemyId("");
    router.push(`/?${params.toString()}`);
  };

  return (
    <div className="min-h-screen bg-[#101012] text-zinc-100 flex flex-col font-sans">
      {/* 👑 詳細表示時の戻るサブバー */}
      {selectedDetail && (
        <div className="bg-[#16161a] border-b border-zinc-800/80 px-4 py-2">
          <div className="max-w-7xl mx-auto flex items-center justify-between">
            <button
              onClick={clearSelection}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold transition border border-zinc-700 cursor-pointer shadow-sm"
            >
              <ArrowLeft size={14} /> <span>← チャンピオン一覧へ戻る</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowMatchupPicker(!showMatchupPicker)}
                aria-expanded={showMatchupPicker}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer shadow-sm ${
                  showMatchupPicker
                    ? "bg-rose-500 text-white border-rose-400"
                    : "bg-rose-950/40 text-rose-300 border-rose-800/60 hover:bg-rose-900/50"
                }`}
                title="相手JGを選択して最適ピックを逆引き"
              >
                <Target size={13} /> <span>🎯 対面チェッカー</span>
              </button>
              <div className="text-xs font-bold text-amber-400">
                {selectedDetail.jpName}（{selectedDetail.title}）
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 📖 メインコンテンツ */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-4">
        {rawChampParam && !selectedDetail && (
          <div className="mb-4 p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center justify-between gap-2 flex-wrap">
            <span>
              ⚠️ 指定されたチャンピオン「<strong>{rawChampParam}</strong>」は見つかりませんでした。下のリストから選択してください。
            </span>
            <button
              type="button"
              onClick={clearSelection}
              className="px-3 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-bold cursor-pointer"
            >
              URLパラメータをクリア
            </button>
          </div>
        )}

        {/* 🎯 対面相性チェッカー (Matchup Picker) */}
        {showMatchupPicker && (
          <div className="mb-4 animate-in fade-in slide-in-from-top-2 duration-200">
            <MatchupPicker
              favorites={favorites}
              onClose={() => setShowMatchupPicker(false)}
              onSelectMyChampion={(champId, enemyId) => {
                selectChampion(champId, enemyId);
              }}
            />
          </div>
        )}

        {selectedDetail ? (
          /* =========================================================
             👑 チャンピオン詳細ビュー (VS直接比較機能搭載)
             ========================================================= */
          <div className="space-y-4 animate-in fade-in duration-150">
            {/* 1. ヒーローバナー＆基本情報 */}
            <ChampionHeroBanner favorites={favorites} activeTab={activeTab} setActiveTab={setActiveTab} showCdTable={showCdTable} setShowCdTable={setShowCdTable} vsMode={vsMode} setVsMode={setVsMode} vsEnemyId={vsEnemyId} setIsRevisionModalOpen={setIsRevisionModalOpen} toggleFavorite={toggleFavorite} selectedDetail={selectedDetail} availableRoles={availableRoles} currentRole={currentRole} setCurrentRole={setCurrentRole} currentLaneMeta={currentLaneMeta} />

            {/* ⚔️ 対面VS直接比較パネル (Split View) */}
            {vsMode && (
              <VsComparePanel vsEnemyId={vsEnemyId} setVsEnemyId={setVsEnemyId} selectedDetail={selectedDetail} vsEnemyDetail={vsEnemyDetail} archetype={archetype} vsEnemyArchetype={vsEnemyArchetype} matchedVsNote={matchedVsNote} />
            )}

            {/* 2. ⏱️⚡ レーン別実戦指標 ＆ パワースパイク推移ミニHUD
                SPEC 71-45: 折りたたみは各カード内部（閉じても結論だけsummaryに見える） */}
            <LaneTempoHud currentRole={currentRole} spikeValues={spikeValues} measuredSpikes={measuredSpikes} laneTempo={laneTempo} />

            {/* 🎯 ピック判断ガイド (先出し / 後出し / 構成マッチング)（SPEC 71-45: カード内部で折りたたみ） */}
            {dynamicPickGuide && (
              <PickGuideCard dynamicPickGuide={dynamicPickGuide} />
            )}

            {/* 3. 🧭 4大タブナビゲーション */}
            <DetailTabsNav activeTab={activeTab} setActiveTab={setActiveTab} selectedDetail={selectedDetail} />

            {/* 4. 📦 タブコンテンツ */}

            {/* タブ 1: 戦略・シチュエーション別ビルド */}
            {activeTab === "build" && (
              <BuildTab buildPreset={buildPreset} setBuildPreset={setBuildPreset} setIsItemDictModalOpen={setIsItemDictModalOpen} setDictFocusKey={setDictFocusKey} setDictFocusValue={setDictFocusValue} selectedDetail={selectedDetail} archetype={archetype} currentBuild={currentBuild} measuredBuild={measuredBuild} currentRole={currentRole} stageTactics={stageTactics} />
            )}

            {/* タブ 2: 対面相性 ＆ キルライン */}
            {activeTab === "matchup" && (
              <MatchupTab
                selectedDetail={selectedDetail}
                currentRole={currentRole}
                setCurrentRole={setCurrentRole}
                availableRoles={availableRoles}
                openKnowledgeModal={openKnowledgeModal}
              />
            )}

            {/* タブ 3: 実戦メモ ＆ 統合マスター戦術書 */}
            {activeTab === "bible" && (
              <BibleTab isGlobalGuideExpanded={isGlobalGuideExpanded} setIsGlobalGuideExpanded={setIsGlobalGuideExpanded} globalGuideCopied={globalGuideCopied} setGlobalGuideCopied={setGlobalGuideCopied} openKnowledgeModal={openKnowledgeModal} selectedDetail={selectedDetail} stageTactics={stageTactics} />
            )}

            {/* タブ 4: 📒 ライブラリ攻略メモ (自分の攻略メモと連動) */}
            {activeTab === "library" && (
              <LibraryTab setIsIngestOpen={setIsIngestOpen} openKnowledgeModal={openKnowledgeModal} selectedDetail={selectedDetail} />
            )}
          </div>
        ) : (
          /* =========================================================
             👑 チャンピオン一覧 (エイリアス検索・お気に入り対応)
             ========================================================= */
          <>
          {/* SPEC 71-40: 一覧上部の積み重なり整理のため初回も畳んで出し、目的文だけ常時見せる
              （開閉を記憶済みの場合はその状態が優先される）。 */}
          <PageGuide
            className="mb-3"
            collapsible
            purpose="キャラの性能・装備（ビルド）・苦手な相手・立ち回りを調べる画面です。キャラを選ぶと詳しいページが開きます。"
            items={[
              { label: '検索と絞り込み', desc: '名前・担当レーン・お気に入りで探します' },
              { label: 'キャラの一覧', desc: '押すと性能と対策の詳細が開きます' },
              { label: '詳細の4つの切り替え', desc: '装備／対面／実戦メモ／攻略メモ' },
            ]}
            terms={[
              { term: 'ビルド', meaning: '買うアイテムの組み合わせと順番' },
              { term: '対面', meaning: '同じレーンで向かい合う相手キャラ' },
              { term: 'パワースパイク', meaning: 'レベルやアイテムで急に強くなる時期' },
              { term: 'ルーン', meaning: '試合前に選ぶ小さな強化の組み合わせ' },
            ]}
          />
          <ChampionListView search={search} setSearch={setSearch} roleFilter={roleFilter} setRoleFilter={setRoleFilter} showFavoritesOnly={showFavoritesOnly} setShowFavoritesOnly={setShowFavoritesOnly} favorites={favorites} champSort={champSort} setChampSort={setChampSort} showMatchupPicker={showMatchupPicker} setShowMatchupPicker={setShowMatchupPicker} setIsLaneModalOpen={setIsLaneModalOpen} setFocusedLaneChampId={setFocusedLaneChampId} laneMeta={laneMeta} toggleFavorite={toggleFavorite} filteredChampions={filteredChampions} selectChampion={selectChampion} />
          </>
        )}
      </main>

      {/* 📥 戦術取込通知トースト */}
      {ingestNotice && (
        <div role="status" className="fixed top-16 right-4 z-50 max-w-[calc(100%-2rem)] bg-amber-500 text-zinc-950 px-4 py-2.5 rounded-xl font-black text-xs shadow-2xl flex items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-200">
          <Check size={16} className="stroke-[3] shrink-0" />
          <span className="break-words">{ingestNotice}</span>
          <button type="button" onClick={() => setIngestNotice(null)} aria-label="通知を閉じる" className="shrink-0 px-2 py-1 rounded-lg border border-zinc-950/30 text-xs font-black cursor-pointer">閉じる</button>
        </div>
      )}

      {/* 📥 戦術取込モーダル */}
      <KnowledgeIngestModal
        isOpen={isIngestOpen}
        onClose={() => setIsIngestOpen(false)}
        defaultChampion={selectedDetail?.id || ""}
        onSaved={() => {
          setIngestNotice("✅ 戦術データの取り込みが完了しました。");
          setTimeout(() => setIngestNotice(null), 8000);
          router.refresh();
        }}
      />

      {/* 🛠️ レーン所属メンテナンスモーダル */}
      <LaneMaintenanceModal
        isOpen={isLaneModalOpen}
        onClose={() => setIsLaneModalOpen(false)}
        champions={displayChampions}
        focusedChampionId={focusedLaneChampId}
        currentCustomRoles={customRoles}
        onRolesSaved={handleRolesSaved}
      />

      {/* 📖 アイテム翻訳辞書モーダル */}
      <ItemDictionaryModal
        isOpen={isItemDictModalOpen}
        onClose={() => setIsItemDictModalOpen(false)}
        initialKey={dictFocusKey}
        initialValue={dictFocusValue}
        currentCustomDict={customItemDict}
        onDictionarySaved={handleDictionarySaved}
      />

      {/* 📒 攻略メモ詳細ポップアップモーダル */}
      {selectedKnowledgeId && (
        <KnowledgeDetailModal selectedKnowledgeId={selectedKnowledgeId} setSelectedKnowledgeId={setSelectedKnowledgeId} knowledgeDetail={knowledgeDetail} knowledgeLoading={knowledgeLoading} knowledgeError={knowledgeError} knowledgeCopied={knowledgeCopied} setKnowledgeCopied={setKnowledgeCopied} />
      )}

      {/* 📜 チャンピオン各項目 編集・統合履歴モーダル */}
      <RevisionHistoryModal
        championId={selectedDetail?.id || ""}
        championName={selectedDetail?.jpName || ""}
        isOpen={isRevisionModalOpen}
        onClose={() => setIsRevisionModalOpen(false)}
      />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#101012] flex items-center justify-center text-amber-400">
        <div className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div>
      </div>
    }>
      <PilotApp />
    </Suspense>
  );
}
