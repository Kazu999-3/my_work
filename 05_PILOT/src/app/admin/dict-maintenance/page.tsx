"use client";

import { useState, useEffect, useMemo, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import championsSummary from "@/data/champions_summary.json";
import { getChampIcon } from "@/lib/ddragonClient";
import AdminNavHeader from "@/components/AdminNavHeader";
import {
  ArrowLeft, Search, Save, RotateCcw, Sparkles, Check, AlertTriangle,
  Layers, BookOpen, Crown, Wrench, ExternalLink, History, Clock, Trash2, Edit3, ChevronDown
} from "lucide-react";

interface ChampionSummary {
  id: string;
  name: string;
  jpName: string;
  title: string;
  roles: string[];
}

const AVAILABLE_ROLES = ["TOP", "JG", "MID", "ADC", "SUP"] as const;

// 生のエラーメッセージを、対処方法付きの利用者向け文言に変換する（技術詳細は末尾に併記）
function userErrorMessage(raw: unknown, action: string): string {
  const detail = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : '';
  const hint = /ログイン|401|unauthorized/i.test(detail)
    ? 'ログインし直してから、もう一度お試しください。'
    : /failed to fetch|network|通信|timeout|timed out/i.test(detail)
      ? '通信環境を確認して、もう一度お試しください。'
      : '時間をおいてもう一度お試しください。繰り返す場合は、ページを再読み込みしてください。';
  // サーバー側で用意された日本語メッセージはそのまま活かし、対処方法だけ添える
  if (/[ぁ-んァ-ヶ一-龠]/.test(detail)) return `${detail.replace(/。$/, '')}。${hint}`;
  return `${action}できませんでした。${hint}${detail ? `（詳細: ${detail}）` : ''}`;
}

function DictMaintenanceContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialChampParam = searchParams.get("c") || "Viego";

  const [selectedChampId, setSelectedChampId] = useState(initialChampParam);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadSuccess, setLoadSuccess] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // SPEC 66-27: 失敗通知は自動で消さず、閉じるまで残す
  const showError = (msg: string) => {
    setSaveError(msg);
  };

  // データState
  const [roles, setRoles] = useState<string[]>([]);
  const [globalTitle, setGlobalTitle] = useState("");
  const [globalStrategy, setGlobalStrategy] = useState("");
  const [strengthsText, setStrengthsText] = useState("");
  const [weaknessesText, setWeaknessesText] = useState("");
  const [countersText, setCountersText] = useState("");
  const [mustBanText, setMustBanText] = useState("");
  const [revisions, setRevisions] = useState<any[]>([]);
  // SPEC 66 (273): タブごとに「保存済みの内容」を持つ。1つのタブを保存しても、
  // 別タブの未保存変更が保存済み扱いになったり、再読み込みで消えたりしないようにするため
  const [savedGlobal, setSavedGlobal] = useState<{ title: string; strategy: string } | null>(null);
  const [savedRoles, setSavedRoles] = useState<string[] | null>(null);
  const [savedFacts, setSavedFacts] = useState<{
    strengths: string; weaknesses: string; counters: string; mustBan: string;
  } | null>(null);
  // 復元後に画面へ取り直せなかった場合、教本タブを未保存扱いにして知らせるための印
  const [globalStale, setGlobalStale] = useState(false);

  // プレビュー切り替え
  const [activeTab, setActiveTab] = useState<"global" | "roles" | "facts" | "history">("global");
  // SPEC 70-277: スマホ幅ではチャンピオン選択を開閉式にし、既定で閉じて編集欄を先に出す
  const [champListOpen, setChampListOpen] = useState(false);

  // チャンピオン一覧
  const champions = useMemo(() => championsSummary as ChampionSummary[], []);
  const currentChamp = useMemo(() => {
    return champions.find((c) => c.id.toLowerCase() === selectedChampId.toLowerCase()) || champions[0];
  }, [champions, selectedChampId]);

  // 検索フィルター
  const filteredChamps = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return champions;
    return champions.filter(
      (c) => c.id.toLowerCase().includes(q) || c.jpName.toLowerCase().includes(q)
    );
  }, [champions, search]);

  // データロード
  const loadChampionData = async (champId: string) => {
    setLoading(true);
    setLoadError(null);
    setLoadSuccess(false);
    setSaveSuccess(null);
    try {
      const res = await fetch(`/api/admin/dict-maintenance?champion=${encodeURIComponent(champId)}`);
      const resData = await res.json();
      if (res.ok && resData.success && resData.data) {
        const d = resData.data;
        const nextRoles = d.roles && d.roles.length > 0 ? d.roles : currentChamp.roles || ["TOP"];
        const nextTitle = d.globalGuide ? (d.globalGuide.title || `${champId} 基本戦略・トレンド`) : `${champId} 基本戦略・トレンド`;
        const nextStrategy = d.globalGuide ? (d.globalGuide.strategy || "") : "";
        const nextStrengths = d.facts ? (Array.isArray(d.facts.strengths) ? d.facts.strengths.join("\n") : (d.facts.strengths || "")) : "";
        const nextWeaknesses = d.facts ? (Array.isArray(d.facts.weaknesses) ? d.facts.weaknesses.join("\n") : (d.facts.weaknesses || "")) : "";
        const nextCounters = d.facts ? (Array.isArray(d.facts.counter_champions) ? d.facts.counter_champions.join("\n") : (d.facts.counter_champions || "")) : "";
        const nextMustBan = d.facts ? (Array.isArray(d.facts.must_ban_champions) ? d.facts.must_ban_champions.join("\n") : (d.facts.must_ban_champions || "")) : "";

        setRoles(nextRoles);
        setGlobalTitle(nextTitle);
        setGlobalStrategy(nextStrategy);
        setStrengthsText(nextStrengths);
        setWeaknessesText(nextWeaknesses);
        setCountersText(nextCounters);
        setMustBanText(nextMustBan);
        setRevisions(d.revisions || []);
        setSavedGlobal({ title: nextTitle, strategy: nextStrategy });
        setSavedRoles(nextRoles);
        setSavedFacts({
          strengths: nextStrengths,
          weaknesses: nextWeaknesses,
          counters: nextCounters,
          mustBan: nextMustBan,
        });
        setGlobalStale(false);
        setLoadSuccess(true);
      } else {
        setLoadError(userErrorMessage(resData?.error || `データの読み込みに失敗しました（詳細コード: HTTP ${res.status}）`, "教本データの読み込み"));
      }
    } catch (err: any) {
      console.error("データロード失敗:", err);
      setLoadError(userErrorMessage(err, "教本データの読み込み"));
    } finally {
      setLoading(false);
    }
  };

  // 改定履歴だけ取り直す（編集中の他タブの内容は上書きしない）
  const refreshRevisions = async (champId: string) => {
    try {
      const res = await fetch(`/api/admin/dict-maintenance?champion=${encodeURIComponent(champId)}`);
      const resData = await res.json();
      if (res.ok && resData.success && resData.data) {
        setRevisions(resData.data.revisions || []);
      }
    } catch {
      // 履歴の再取得に失敗しても、保存自体は済んでいるので何もしない
    }
  };

  // 教本タブだけサーバーの内容に合わせる（復元後用。ほかのタブの未保存変更は残す）
  const reloadGlobalOnly = async (champId: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/admin/dict-maintenance?champion=${encodeURIComponent(champId)}`);
      const resData = await res.json();
      if (!(res.ok && resData.success && resData.data)) return false;
      const d = resData.data;
      const nextTitle = d.globalGuide ? (d.globalGuide.title || `${champId} 基本戦略・トレンド`) : `${champId} 基本戦略・トレンド`;
      const nextStrategy = d.globalGuide ? (d.globalGuide.strategy || "") : "";
      setGlobalTitle(nextTitle);
      setGlobalStrategy(nextStrategy);
      setSavedGlobal({ title: nextTitle, strategy: nextStrategy });
      setRevisions(d.revisions || []);
      setGlobalStale(false);
      return true;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    if (selectedChampId) {
      loadChampionData(selectedChampId);
    }
  }, [selectedChampId]);

  const canSave = !loading && loadSuccess && !loadError;
  const globalDirty =
    globalStale ||
    (savedGlobal !== null && (globalTitle !== savedGlobal.title || globalStrategy !== savedGlobal.strategy));
  const rolesDirty = savedRoles !== null && JSON.stringify(roles) !== JSON.stringify(savedRoles);
  const factsDirty =
    savedFacts !== null &&
    (strengthsText !== savedFacts.strengths ||
      weaknessesText !== savedFacts.weaknesses ||
      countersText !== savedFacts.counters ||
      mustBanText !== savedFacts.mustBan);
  const dirtyTabLabels = [
    globalDirty ? "統合マスター教本" : null,
    rolesDirty ? "所属レーン" : null,
    factsDirty ? "強み・弱み・BAN" : null,
  ].filter((x): x is string => x !== null);
  const isDirty = dirtyTabLabels.length > 0;
  const dirtySummary = dirtyTabLabels.join("、");

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  // レーントグル
  const toggleRole = (r: string) => {
    setRoles((prev) => {
      if (prev.includes(r)) {
        if (prev.length === 1) return prev; // 最低1つは維持
        return prev.filter((x) => x !== r);
      } else {
        return [...prev, r];
      }
    });
  };

  // メインロール設定
  const setPrimaryRole = (r: string) => {
    setRoles((prev) => {
      const rest = prev.filter((x) => x !== r);
      return [r, ...rest];
    });
  };

  // レーン保存
  const handleSaveRoles = async () => {
    if (!canSave) return;
    const rolesToSave = [...roles];
    try {
      const res = await fetch("/api/champions/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ champion: currentChamp.id, roles: rolesToSave }),
      });
      const data = await res.json();
      if (data.success) {
        // 所属レーン分だけ保存済みにする（他タブの未保存変更は未保存のまま残す）
        setSavedRoles(rolesToSave);
        setSaveError(null);
        setSaveSuccess(
          globalDirty || factsDirty
            ? "所属レーンを保存しました（ほかのタブに未保存の変更が残っています）"
            : "所属レーンを正常に保存しました"
        );
        setTimeout(() => setSaveSuccess(null), 3000);
      } else {
        showError(userErrorMessage(data.error || "保存に失敗しました", "保存"));
      }
    } catch (e: any) {
      showError(userErrorMessage(e, "保存"));
    }
  };

  // 統合マスター教本の保存
  const handleSaveGlobalGuide = async () => {
    if (!canSave) return;
    // SPEC 70-274: 空（空白のみ含む）の保存で既存の教本を誤って消さないよう強く確認する。
    // サーバー側は空保存を許可し、消える前の本文は改定履歴に退避されるため、
    // 意図して空にする逃げ道は残し、確認で明示する形にした。
    const savedStrategy = savedGlobal?.strategy ?? "";
    if (globalStrategy.trim() === "" && savedStrategy.trim() !== "") {
      const emptyKind = globalStrategy === "" ? "空です" : "空白だけです";
      if (
        !confirm(
          `⚠️ ${currentChamp.jpName} の教本本文が${emptyKind}。\n\n` +
            `このまま保存すると、今保存されている教本（${savedStrategy.length.toLocaleString()}文字）は消えて、空の教本になります。\n` +
            `消えた内容は「改定履歴」タブから戻せます（履歴は直近10件まで表示されます）。\n\n` +
            `本当に空のまま保存しますか？`
        )
      ) return;
    }
    // タイトルが空のときサーバー側で付く既定名に合わせる
    const titleToSave = globalTitle || `${currentChamp.id} 基本戦略・トレンド`;
    const strategyToSave = globalStrategy;
    try {
      const res = await fetch("/api/admin/dict-maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_global",
          champion: currentChamp.id,
          title: titleToSave,
          strategy: strategyToSave,
        }),
      });
      const data = await res.json();
      if (data.success) {
        // 教本分だけ保存済みにする。全体を読み直すと他タブの未保存変更が消えるため、
        // 改定履歴だけ取り直す。保存中に打ち足した分は未保存のまま残る
        setSavedGlobal({ title: titleToSave, strategy: strategyToSave });
        setGlobalStale(false);
        setGlobalTitle((prev) => (prev === globalTitle ? titleToSave : prev));
        setSaveError(null);
        setSaveSuccess(
          rolesDirty || factsDirty
            ? "👑 統合マスター教本を保存しました（ほかのタブに未保存の変更が残っています）"
            : "👑 統合マスター教本を保存しました（改定履歴も作成済みです）"
        );
        setTimeout(() => setSaveSuccess(null), 3500);
        refreshRevisions(currentChamp.id);
      } else {
        showError(userErrorMessage(data.error || "保存に失敗しました", "保存"));
      }
    } catch (e: any) {
      showError(userErrorMessage(e, "保存"));
    }
  };

  // 基本戦術情報の保存
  const handleSaveFacts = async () => {
    if (!canSave) return;
    const factsToSave = {
      strengths: strengthsText,
      weaknesses: weaknessesText,
      counters: countersText,
      mustBan: mustBanText,
    };
    try {
      const parseLines = (t: string) => t.split("\n").map((s) => s.trim()).filter(Boolean);
      const res = await fetch("/api/admin/dict-maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_facts",
          champion: currentChamp.id,
          strengths: parseLines(strengthsText),
          weaknesses: parseLines(weaknessesText),
          counter_champions: parseLines(countersText),
          must_ban_champions: parseLines(mustBanText),
        }),
      });
      const data = await res.json();
      if (data.success) {
        // 強み・弱み・BAN分だけ保存済みにする（他タブの未保存変更は未保存のまま残す）
        setSavedFacts(factsToSave);
        setSaveError(null);
        setSaveSuccess(
          globalDirty || rolesDirty
            ? "基本戦術情報を保存しました（ほかのタブに未保存の変更が残っています）"
            : "基本戦術情報を正常保存しました"
        );
        setTimeout(() => setSaveSuccess(null), 3000);
      } else {
        showError(userErrorMessage(data.error || "保存に失敗しました", "保存"));
      }
    } catch (e: any) {
      showError(userErrorMessage(e, "保存"));
    }
  };

  // ロールバック
  // SPEC 70-276: 復元先（チャンピオン・日時・版の要約）と未保存変更の扱いを確認文に入れる。
  // 復元されるのは履歴の before_text、つまり「その保存で上書きされる前の内容」。
  const handleRollback = async (rev: any) => {
    if (!canSave) return;
    const revId = rev.id;
    const restoreText: string = rev.before_text || "";
    if (!restoreText) {
      showError("この履歴には戻せる本文がありません（初回保存の記録のため）。別の履歴を選んでください。");
      return;
    }
    const revDate = new Date(rev.created_at);
    const revDateLabel = Number.isNaN(revDate.getTime())
      ? "日時不明"
      : revDate.toLocaleString("ja-JP");
    const head = restoreText.replace(/\s+/g, " ").trim().slice(0, 60);
    const otherDirtyLabels = [
      rolesDirty ? "所属レーン" : null,
      factsDirty ? "強み・弱み・BAN" : null,
    ].filter((x): x is string => x !== null);
    if (
      !confirm(
        `${currentChamp.jpName} の教本を、過去の版に戻しますか？\n\n` +
          `戻す先: ${revDateLabel} の保存（${rev.source_title || "手動編集"}）で上書きされる前の内容\n` +
          `版の内容: ${restoreText.length.toLocaleString()}文字\n` +
          `冒頭: 「${head}${restoreText.length > 60 ? "…" : ""}」\n\n` +
          `・今保存されている教本は上書きされます（この復元操作では、今の内容は改定履歴に残りません）\n` +
          (globalDirty
            ? `・教本タブの未保存の変更（タイトル・本文）は消えます\n`
            : `・教本タブに未保存の変更はありません\n`) +
          (otherDirtyLabels.length > 0
            ? `・ほかのタブの未保存変更（${otherDirtyLabels.join("、")}）は残ります`
            : `・ほかのタブに未保存の変更はありません`)
      )
    ) return;
    try {
      const res = await fetch("/api/admin/dict-maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rollback",
          champion: currentChamp.id,
          revision_id: revId,
        }),
      });
      const data = await res.json();
      if (data.success) {
        // 教本タブだけ取り直し、他タブの未保存変更は残す
        const reloaded = await reloadGlobalOnly(currentChamp.id);
        if (reloaded) {
          setSaveError(null);
          setSaveSuccess("過去バージョンへ復元しました");
          setTimeout(() => setSaveSuccess(null), 3000);
        } else {
          setGlobalStale(true);
          showError("復元はできましたが、画面への取り直しに失敗しました。ほかのタブの未保存変更を保存してから、ページを再読み込みしてください。");
        }
      } else {
        showError(userErrorMessage(data.error || "復元に失敗しました", "過去バージョンへの復元"));
      }
    } catch (e: any) {
      showError(userErrorMessage(e, "保存"));
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans pb-24 lg:pb-6">
      <div className="max-w-7xl w-full mx-auto p-3 sm:p-5 pb-0">
        <AdminNavHeader
          onNavigate={(href, name) => {
            // SPEC 70-279: 管理ナビから他画面へ移動するときも、他の離脱経路と同じ未保存確認を出す。
            // この画面自身へのリンクは編集内容が残るため確認しない。
            if (!isDirty || href === "/admin/dict-maintenance") return true;
            return confirm(
              `未保存の変更があります（${dirtySummary}）。保存せずに「${name}」へ移動しますか？（編集内容は破棄されます）`
            );
          }}
          title="チャンピオン教本の編集"
          subtitle="全173体のチャンピオン教本の編集・所属レーン設定・基本情報の直接修正を管理します。本文はMarkdown（見出しや箇条書きを使える書き方）で書けます。"
          action={
            <Link
              href={`/?c=${encodeURIComponent(currentChamp.id)}`}
              onClick={(e) => {
                if (isDirty && !confirm(`未保存の変更があります（${dirtySummary}）。保存せずに辞典メインへ戻りますか？（編集内容は破棄されます）`)) {
                  e.preventDefault();
                }
              }}
              className="flex items-center gap-2 px-3 py-2.5.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-sm font-bold transition border border-zinc-700 min-h-[44px]"
            >
              <ArrowLeft size={14} />
              <span>辞典メインへ戻る</span>
            </Link>
          }
        />
      </div>

      {/* メインレイアウト */}
      <div className="flex-1 flex flex-col md:flex-row max-w-7xl w-full mx-auto p-3 sm:p-5 pt-2 gap-4">
        {/* 左サイドバー: チャンピオン選択（スマホ幅では開閉式・既定で閉じ、編集欄を先に出す） */}
        <div className="w-full md:w-64 bg-[#121216] border border-zinc-800 rounded-2xl p-4 flex flex-col shrink-0 md:h-[calc(100vh-100px)] md:sticky md:top-16">
          <button
            type="button"
            onClick={() => setChampListOpen((prev) => !prev)}
            aria-expanded={champListOpen}
            className="md:hidden w-full flex items-center gap-3 text-left cursor-pointer min-h-[44px]"
          >
            <img
              src={getChampIcon(currentChamp.id)}
              alt=""
              className="w-8 h-8 rounded-lg object-cover shrink-0 border border-amber-500/40"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-zinc-500 font-bold">編集中のチャンピオン</span>
              <span className="block text-sm font-black text-zinc-100 truncate">
                {currentChamp.jpName}（{currentChamp.id}）
              </span>
            </span>
            <span className="shrink-0 flex items-center gap-1 text-sm font-bold text-amber-300">
              {champListOpen ? "閉じる" : "チャンピオンを変更"}
              <ChevronDown
                size={16}
                className={`transition-transform ${champListOpen ? "rotate-180" : ""}`}
              />
            </span>
          </button>

          <div
            className={`${champListOpen ? "flex" : "hidden"} md:flex flex-col h-[300px] shrink-0 md:h-auto md:flex-1 md:min-h-0 mt-3 md:mt-0`}
          >
          <div className="relative mb-2">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="チャンプ検索..."
              className="w-full pl-8 pr-3 py-2.5.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-zinc-200 focus:outline-none focus:border-amber-500/50 min-h-[44px]"
            />
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-1 custom-scrollbar">
            {filteredChamps.map((c) => {
              const isSelected = c.id.toLowerCase() === currentChamp.id.toLowerCase();
              return (
                <button
                  key={c.id}
                  onClick={() => {
                    if (c.id.toLowerCase() === currentChamp.id.toLowerCase()) {
                      setChampListOpen(false);
                      return;
                    }
                    if (
                      isDirty &&
                      !confirm(`未保存の変更があります（${dirtySummary}）。保存せずに ${c.jpName} へ切り替えますか？（現在の編集内容は破棄されます）`)
                    ) {
                      return;
                    }
                    setSelectedChampId(c.id);
                    setChampListOpen(false);
                    router.push(`/admin/dict-maintenance?c=${encodeURIComponent(c.id)}`);
                  }}
                  className={`w-full p-2 rounded-xl flex items-center gap-3 text-left transition cursor-pointer ${
                    isSelected
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/50 font-bold"
                      : "hover:bg-zinc-800 text-zinc-300"
                  } min-h-[44px]`}
                >
                  <img
                    src={getChampIcon(c.id)}
                    alt=""
                    className="w-7 h-7 rounded-lg object-cover shrink-0 border border-zinc-700"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold truncate leading-tight">{c.jpName}</p>
                    <p className="text-xs text-zinc-500 font-mono truncate">{c.id}</p>
                  </div>
                </button>
              );
            })}
          </div>
          </div>
        </div>

        {/* 右メインエリア: 編集フォーム */}
        <div className="flex-1 min-w-0 bg-[#121216] border border-zinc-800 rounded-2xl p-4 sm:p-6 flex flex-col space-y-5">
          {/* 選択中チャンプの概要ヘッダー */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-4">
            <div className="flex items-center gap-3">
              <img
                src={getChampIcon(currentChamp.id)}
                alt=""
                className="w-12 h-12 rounded-xl object-cover border border-amber-500/40 shadow-md"
              />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-black text-zinc-100">{currentChamp.jpName}</h2>
                  <span className="text-sm text-zinc-500 font-mono">({currentChamp.id})</span>
                </div>
                <p className="text-sm text-zinc-400 mt-0.5">{currentChamp.title}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {isDirty && (
                <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-black">
                  ● 未保存: {dirtySummary}
                </span>
              )}
              <Link
                href={`/?c=${encodeURIComponent(currentChamp.id)}`}
                onClick={(e) => {
                  if (isDirty && !confirm(`未保存の変更があります（${dirtySummary}）。保存せずに辞典画面へ移動しますか？（編集内容は破棄されます）`)) {
                    e.preventDefault();
                  }
                }}
                className="px-3 py-2.5.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-bold border border-zinc-700 transition flex items-center gap-2 min-h-[44px]"
                title="辞典画面でプレビュー"
              >
                <span>辞典で開く</span>
                <ExternalLink size={12} />
              </Link>
            </div>
          </div>

          {/* 読み込み中 / ロード失敗バナー */}
          {loading && (
            <div className="p-4 rounded-xl bg-amber-500/10 text-amber-300 border border-amber-500/30 text-sm font-bold flex items-center gap-2">
              <RotateCcw size={14} className="animate-spin" />
              <span>{currentChamp.jpName} の教本データを読み込み中です...（読み込み完了まで保存は無効化されます）</span>
            </div>
          )}

          {loadError && (
            <div className="p-3.5 rounded-xl bg-rose-500/15 text-rose-300 border border-rose-500/40 text-sm font-bold flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                <div>
                  <div>{loadError}</div>
                  <div className="text-xs text-rose-200/80 font-normal mt-0.5">
                    ※ 既存データの誤上書きを防ぐため、読み込みが成功するまで保存ボタンは無効化されています。右の「再試行」ボタンで読み込み直してください。
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (
                    isDirty &&
                    !confirm(`未保存の変更があります（${dirtySummary}）。読み込み直すと編集内容は破棄されます。読み込み直しますか？`)
                  ) {
                    return;
                  }
                  loadChampionData(currentChamp.id);
                }}
                className="px-3 py-2.5.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-black shrink-0 cursor-pointer min-h-[44px] inline-flex items-center justify-center"
              >
                再試行
              </button>
            </div>
          )}

          {/* 保存完了バナー */}
          {saveSuccess && (
            <div className="p-4 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-sm font-bold flex items-center gap-2 animate-in fade-in">
              <Check size={16} />
              <span>{saveSuccess}</span>
            </div>
          )}

          {/* エラー通知バナー */}
          {saveError && (
            <div className="p-4 rounded-xl bg-rose-950/60 text-rose-300 border border-rose-500/40 text-sm font-bold flex items-center gap-2 animate-in fade-in">
              <span className="flex-1">⚠️ {saveError}</span>
              <button
                type="button"
                onClick={() => setSaveError(null)}
                className="shrink-0 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-bold text-rose-200 hover:bg-rose-900/60 cursor-pointer min-h-[44px]"
              >
                閉じる
              </button>
            </div>
          )}

          {/* 編集セクション切り替えタブ */}
          <div className="flex items-center gap-1 border-b border-zinc-800 pb-2 overflow-x-auto text-sm font-bold">
            <button
              onClick={() => setActiveTab("global")}
              className={`px-3 py-2.5 rounded-xl transition flex items-center gap-2 cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === "global"
                  ? "bg-amber-500 text-zinc-950 font-black shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
              } min-h-[44px]`}
            >
              <Crown size={14} />
              <span>👑 統合マスター教本 ({loading && !globalStrategy ? "—" : globalStrategy.length.toLocaleString()}文字)</span>
              {globalDirty && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[11px] font-black ${
                    activeTab === "global"
                      ? "bg-zinc-950/20 text-zinc-950"
                      : "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                  }`}
                >
                  ● 未保存
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab("roles")}
              className={`px-3 py-2.5 rounded-xl transition flex items-center gap-2 cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === "roles"
                  ? "bg-amber-500 text-zinc-950 font-black shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
              } min-h-[44px]`}
            >
              <Wrench size={14} />
              <span>🛠️ 所属レーン設定</span>
              {rolesDirty && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[11px] font-black ${
                    activeTab === "roles"
                      ? "bg-zinc-950/20 text-zinc-950"
                      : "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                  }`}
                >
                  ● 未保存
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab("facts")}
              className={`px-3 py-2.5 rounded-xl transition flex items-center gap-2 cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === "facts"
                  ? "bg-amber-500 text-zinc-950 font-black shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
              } min-h-[44px]`}
            >
              <BookOpen size={14} />
              <span>📋 強み・弱み・BAN</span>
              {factsDirty && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[11px] font-black ${
                    activeTab === "facts"
                      ? "bg-zinc-950/20 text-zinc-950"
                      : "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                  }`}
                >
                  ● 未保存
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab("history")}
              className={`px-3 py-2.5 rounded-xl transition flex items-center gap-2 cursor-pointer shrink-0 whitespace-nowrap ${
                activeTab === "history"
                  ? "bg-amber-500 text-zinc-950 font-black shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
              } min-h-[44px]`}
            >
              <History size={14} />
              <span>📜 改定履歴 ({loading && revisions.length === 0 ? "—" : revisions.length}件)</span>
            </button>
          </div>

          {isDirty && (
            <p className="text-sm text-amber-300">
              ● 未保存のタブ: {dirtySummary}。タブを切り替えても内容は消えませんが、タブごとの保存ボタンを押すまで反映されません。
            </p>
          )}

          {/* タブ 1: 👑 統合戦術マスター教本 (enemy=GLOBAL) */}
          {activeTab === "global" && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-zinc-100 flex items-center gap-2">
                    <span>👑 統合戦術マスター教本（原本全文）</span>
                    <span className="text-sm px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-mono">
                      {globalStrategy.length.toLocaleString()} 文字
                    </span>
                  </h3>
                  <p className="text-sm text-zinc-400 mt-0.5">
                    チャンピオン教本（全体方針）として保存され、辞典の教本（実戦メモ）タブ最上部に表示されます。
                  </p>
                </div>

                <button
                  onClick={handleSaveGlobalGuide}
                  disabled={!canSave}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 font-black text-sm shadow-md transition flex items-center gap-2 cursor-pointer shrink-0 min-h-[44px]"
                >
                  <Save size={14} />
                  <span>教本を保存する</span>
                </button>
              </div>

              <div>
                <label className="text-sm font-bold text-zinc-400 block mb-1">教本タイトル</label>
                <input
                  type="text"
                  value={globalTitle}
                  onChange={(e) => setGlobalTitle(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-zinc-200 font-bold focus:outline-none focus:border-amber-500/50 min-h-[44px]"
                  placeholder="例: ヴィエゴ 基本戦略・トレンド"
                />
              </div>

              <div>
                <label className="text-sm font-bold text-zinc-400 block mb-1">教本本文（Markdown：見出しや箇条書きを使える書き方）</label>
                <textarea
                  value={globalStrategy}
                  onChange={(e) => setGlobalStrategy(e.target.value)}
                  rows={18}
                  className="w-full p-4 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-zinc-200 font-mono leading-relaxed focus:outline-none focus:border-amber-500/50 resize-y"
                  placeholder="統合された戦術ガイドの全文を入力..."
                />
                {globalStrategy.trim() === "" && (savedGlobal?.strategy ?? "").trim() !== "" && (
                  <p className="mt-2 text-sm font-bold text-amber-300">
                    ⚠️ 本文が空です。このまま保存すると、今保存されている教本（{(savedGlobal?.strategy ?? "").length.toLocaleString()}文字）が消えます。保存時に確認が出ます。
                  </p>
                )}
              </div>
            </div>
          )}

          {/* タブ 2: 🛠️ 所属レーン設定 */}
          {activeTab === "roles" && (
            <div className="space-y-4 max-w-xl">
              <div>
                <h3 className="text-sm font-black text-zinc-100">🛠️ 所属レーン・優先度設定</h3>
                <p className="text-sm text-zinc-400 mt-0.5">
                  このチャンピオンの対象レーンを選択してください。先頭のレーンがメインロール（第1候補）になります。
                </p>
              </div>

              <div className="flex flex-wrap gap-3 pt-2">
                {AVAILABLE_ROLES.map((r) => {
                  const isActive = roles.includes(r);
                  const isPrimary = roles[0] === r;
                  return (
                    <div
                      key={r}
                      className={`p-4 rounded-xl border flex items-center justify-between gap-3 transition min-w-[140px] ${
                        isActive
                          ? "bg-zinc-950 border-amber-500/50"
                          : "bg-zinc-950/40 border-zinc-800 opacity-60"
                      }`}
                    >
                      <button
                        onClick={() => toggleRole(r)}
                        className="flex items-center gap-2 cursor-pointer min-h-[44px] min-w-[44px] px-3 py-2"
                      >
                        <div
                          className={`w-4 h-4 rounded border flex items-center justify-center ${
                            isActive
                              ? "bg-amber-500 border-amber-400 text-zinc-950"
                              : "border-zinc-700"
                          }`}
                        >
                          {isActive && <Check size={12} className="stroke-[3]" />}
                        </div>
                        <span className="font-black text-sm text-zinc-200">{r}</span>
                      </button>

                      {isActive && (
                        <button
                          onClick={() => setPrimaryRole(r)}
                          className={`text-xs px-3 py-2.5 rounded font-bold transition cursor-pointer ${
                            isPrimary
                              ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                              : "text-zinc-500 hover:text-zinc-300"
                          } min-h-[44px] inline-flex items-center justify-center`}
                          title="第1メインロールにする"
                        >
                          {isPrimary ? "★ メイン" : "メイン化"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="pt-2">
                <button
                  onClick={handleSaveRoles}
                  disabled={!canSave}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 font-black text-sm shadow-md transition flex items-center gap-2 cursor-pointer min-h-[44px]"
                >
                  <Save size={14} />
                  <span>所属レーンを保存する</span>
                </button>
              </div>
            </div>
          )}

          {/* タブ 3: 📋 基本戦術情報 (Facts) */}
          {activeTab === "facts" && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-zinc-100">📋 強み・弱み・BAN・相性設定</h3>
                  <p className="text-sm text-zinc-400 mt-0.5">
                    各項目は、改行ごとに1つの項目として読み取って保存されます。
                  </p>
                </div>
                <button
                  onClick={handleSaveFacts}
                  disabled={!canSave}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 font-black text-sm shadow-md transition flex items-center gap-2 cursor-pointer shrink-0 min-h-[44px]"
                >
                  <Save size={14} />
                  <span>基本情報を保存</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-sm font-bold text-emerald-400 block mb-1">💪 有利な強み・ストロングポイント</label>
                  <textarea
                    value={strengthsText}
                    onChange={(e) => setStrengthsText(e.target.value)}
                    rows={6}
                    placeholder="改行区切りで入力..."
                    className="w-full p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-zinc-200 focus:outline-none focus:border-emerald-500/50"
                  />
                </div>

                <div>
                  <label className="text-sm font-bold text-rose-400 block mb-1">⚠️ 弱点・不利な状況・ウィークポイント</label>
                  <textarea
                    value={weaknessesText}
                    onChange={(e) => setWeaknessesText(e.target.value)}
                    rows={6}
                    placeholder="改行区切りで入力..."
                    className="w-full p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-zinc-200 focus:outline-none focus:border-rose-500/50"
                  />
                </div>

                <div>
                  <label className="text-sm font-bold text-cyan-400 block mb-1">🎯 有利カウンター・カモ</label>
                  <textarea
                    value={countersText}
                    onChange={(e) => setCountersText(e.target.value)}
                    rows={4}
                    placeholder="改行区切りで入力..."
                    className="w-full p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-zinc-200 focus:outline-none focus:border-cyan-500/50"
                  />
                </div>

                <div>
                  <label className="text-sm font-bold text-amber-400 block mb-1">⛔ マストBAN推奨・天敵</label>
                  <textarea
                    value={mustBanText}
                    onChange={(e) => setMustBanText(e.target.value)}
                    rows={4}
                    placeholder="改行区切りで入力..."
                    className="w-full p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm text-zinc-200 focus:outline-none focus:border-amber-500/50"
                  />
                </div>
              </div>
            </div>
          )}

          {/* タブ 4: 📜 改定履歴 (Revisions) */}
          {activeTab === "history" && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-black text-zinc-100 flex items-center gap-2">
                  <History size={16} className="text-amber-400" />
                  <span>改定履歴・過去バージョンへの復元</span>
                </h3>
                <p className="text-sm text-zinc-400 mt-0.5">
                  過去の教本更新履歴が保存されています。誤った上書きをした場合、過去バージョンに復元できます。
                </p>
              </div>

              {revisions.length === 0 ? (
                <div className="p-8 text-center text-sm text-zinc-500 bg-zinc-950/60 rounded-xl border border-zinc-800">
                  まだ改定履歴がありません（本画面で教本を編集・保存すると履歴が自動生成されます）。
                </div>
              ) : (
                <div className="space-y-3">
                  {revisions.map((rev) => (
                    <div
                      key={rev.id}
                      className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-zinc-200">{rev.source_title || "手動編集"}</span>
                          <span className="text-xs text-zinc-500 font-mono">
                            {new Date(rev.created_at).toLocaleString("ja-JP")}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-400 mt-1 line-clamp-2">
                          {rev.before_text ? `更新前: ${rev.before_text.slice(0, 80)}...` : "初回保存"}
                        </p>
                      </div>

                      <button
                        onClick={() => handleRollback(rev)}
                        className="px-3 py-2.5.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-amber-300 font-bold border border-zinc-700 transition flex items-center gap-2 shrink-0 self-start sm:self-auto cursor-pointer min-h-[44px]"
                        title="この更新前の内容に戻す"
                      >
                        <RotateCcw size={13} />
                        <span>復元する</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 下部注意書き・再ビルド案内 */}
          <div className="mt-auto pt-4 border-t border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm text-zinc-500">
            <p>
              ※ 保存した内容はすぐにデータベースへ反映されます。辞典の表示用データへの反映は、次回の公開（デプロイ）時に行われます。
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DictMaintenancePage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-zinc-400 text-sm">読み込み中...</div>}>
      <DictMaintenanceContent />
    </Suspense>
  );
}
