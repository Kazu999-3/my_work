"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { 
  Shield, Shuffle, Ban, 
  Save, CheckCircle2, AlertTriangle, RefreshCw, Moon,
  Swords, Users, Snowflake, Coffee, BookOpen, Sparkles,
  Coins, X
} from "lucide-react";
import ThemeToggle from "../../components/ThemeToggle";
import { OfficialLaneIcon } from "../../components/OfficialLaneIcon";
import { getPlayerTierBand, normalizeTierPromotionPref, TIER_BAND_THRESHOLD, type TierPromotionPref } from "../../lib/balancer/tierBand";

interface PlayerSettingsPanelProps {
  player: any;
  onSaved?: (updatedPlayer: any) => void;
}

const ROLES = [
  { id: "TOP", name: "トップ", color: "text-primary-600 border-primary-edge-strong/40 bg-primary-500/10" },
  { id: "JG", name: "ジャングル", color: "text-success-600 border-success-edge-strong/40 bg-success-500/10" },
  { id: "MID", name: "ミッド", color: "text-secondary-600 border-secondary-edge-strong/40 bg-secondary-500/10" },
  { id: "ADC", name: "ボット(ADC)", color: "text-danger-600 border-danger-edge-strong/40 bg-danger-500/10" },
  { id: "SUP", name: "サポート", color: "text-primary-600 border-primary-edge-strong/40 bg-primary-500/10" },
  { id: "ALL", name: "おまかせ(ALL)", color: "text-muted border-stone-500/40 bg-stone-500/10" },
];

const PLAYSTYLE_ITEMS = [
  {
    key: "soloq",
    label: "🥊 ソロキュー奮闘中",
    desc: "ソロランク回し中・デュオ募集中の意思表示",
    icon: Swords,
    activeColor: "bg-danger-500/15 border-danger-500 text-danger-700 dark:text-danger-400 shadow-danger-500/10",
  },
  {
    key: "flex",
    label: "🤝 フレックス希望",
    desc: "3〜5人のフレックス募集・参加をしたい時",
    icon: Users,
    activeColor: "bg-secondary-500/15 border-secondary-500 text-secondary-700 dark:text-secondary-400 shadow-secondary-500/10",
  },
  {
    key: "aram",
    label: "❄️ ARAM・サクッと勢",
    desc: "平日夜や短時間で気軽に1〜2戦回したい時",
    icon: Snowflake,
    activeColor: "bg-orange-500/15 border-orange-500 text-orange-700 dark:text-orange-400 shadow-orange-500/10",
  },
  {
    key: "casual",
    label: "☕ エンジョイ・まったり",
    desc: "勝ち負け気にせずミスも笑って雑談しながら楽しむ",
    icon: Coffee,
    activeColor: "bg-success-500/15 border-success-500 text-success-700 dark:text-success-400 shadow-success-500/10",
  },
  {
    key: "learner",
    label: "📖 教わりたい",
    desc: "立ち回りやアドバイスを気軽に教えてもらいたい時",
    icon: BookOpen,
    activeColor: "bg-primary-500/15 border-primary-500 text-primary-700 dark:text-primary-400 shadow-primary-500/10",
  },
];

export default function PlayerSettingsPanel({ player, onSaved }: PlayerSettingsPanelProps) {
  const prefs = player?.role_preferences || {};
  // 旧データの FILL は ALL と同じ意味（2026-10-17 統一）
  const toAll = (v?: string) => (!v || v === "FILL" ? "ALL" : v);
  const [primaryRole, setPrimaryRole] = useState<string>(toAll(prefs.primary));
  const [secondaryRole, setSecondaryRole] = useState<string>(toAll(prefs.secondary));
  const [ngRoles, setNgRoles] = useState<string[]>(prefs.ng_roles || [player?.ng_lane_1, player?.ng_lane_2].filter(Boolean));
  const [ign, setIgn] = useState<string>(player?.ign || "");
  // 希望レーンの強さ（1:絶対このレーン / 2:できれば / 3:どこでもOK）と対面保護・帯繰り上げ設定
  const [weight, setWeight] = useState<number>([1, 2, 3].includes(Number(player?.weight)) ? Number(player?.weight) : 2);
  const [allowHigher, setAllowHigher] = useState<boolean>(!!player?.allow_higher);
  // 定期カスタムの帯繰り上げ設定（2026-11-22 SPEC 10）
  const [tierPromotionPref, setTierPromotionPref] = useState<TierPromotionPref>(
    normalizeTierPromotionPref(player?.tier_promotion_pref)
  );

  // プレイスタイルロール状態
  const [playstyles, setPlaystyles] = useState<Record<string, boolean>>({
    soloq: false,
    flex: false,
    aram: false,
    casual: false,
    learner: false,
  });
  const [loadingPlaystyle, setLoadingPlaystyle] = useState(false);
  // KTM の Discord サーバーにいない時は、プレイスタイル（Discord のロール）を付けられない
  const [notInServer, setNotInServer] = useState(false);
  const [togglingPlaystyle, setTogglingPlaystyle] = useState<string | null>(null);

  // NGが最大2つのため3つ目を選んで古いNGが自動で外れたときの通知（項目4）。次のレーン操作で消える。
  const [ngRemovedNotice, setNgRemovedNotice] = useState<string | null>(null);

  // 自動保存ステータス: 'idle' | 'saving' | 'saved' | 'error'
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const ignDebounceTimer = useRef<NodeJS.Timeout | null>(null);

  // 自動保存関数
  const executeSave = useCallback(async (override?: {
    primary?: string;
    secondary?: string;
    ng_roles?: string[];
    ign?: string;
    weight?: number;
    allow_higher?: boolean;
    tier_promotion_pref?: TierPromotionPref;
  }) => {
    try {
      setSaveStatus('saving');
      setErrorMessage(null);

      const payload = {
        primary: override?.primary !== undefined ? override.primary : primaryRole,
        secondary: override?.secondary !== undefined ? override.secondary : secondaryRole,
        ng_roles: override?.ng_roles !== undefined ? override.ng_roles : ngRoles,
        ign: override?.ign !== undefined ? override.ign : ign,
        weight: override?.weight !== undefined ? override.weight : weight,
        allow_higher: override?.allow_higher !== undefined ? override.allow_higher : allowHigher,
        tier_promotion_pref: override?.tier_promotion_pref !== undefined ? override.tier_promotion_pref : tierPromotionPref,
      };

      const res = await fetch("/api/player/preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (res.ok && data.ok) {
        setSaveStatus('saved');
        if (onSaved) onSaved(data.player);
        setTimeout(() => {
          setSaveStatus((prev) => (prev === 'saved' ? 'idle' : prev));
        }, 3000);
      } else {
        setSaveStatus('error');
        setErrorMessage(data.error || "設定の保存に失敗しました。");
      }
    } catch (err: any) {
      setSaveStatus('error');
      setErrorMessage("通信エラーが発生しました。");
    }
  }, [primaryRole, secondaryRole, ngRoles, ign, weight, allowHigher, tierPromotionPref, onSaved]);

  // 初参加（通算0戦）判定 & ウェルカムバナー表示状態
  const isNewPlayer = (player?.total_games ?? 0) === 0 && (player?.stats?.total?.g ?? 0) === 0;
  const [showWelcome, setShowWelcome] = useState(false);

  useEffect(() => {
    if (isNewPlayer && player?.id) {
      try {
        const dismissed = localStorage.getItem(`ktm_welcome_dismissed_${player.id}`);
        if (!dismissed) {
          setShowWelcome(true);
        }
      } catch {
        setShowWelcome(true);
      }
    }
  }, [isNewPlayer, player?.id]);

  const handleDismissWelcome = () => {
    setShowWelcome(false);
    if (player?.id) {
      try {
        localStorage.setItem(`ktm_welcome_dismissed_${player.id}`, "true");
      } catch {
        // local storage unavailable
      }
    }
  };

  useEffect(() => {
    if (player) {
      const p = player.role_preferences || {};
      setPrimaryRole(toAll(p.primary));
      setSecondaryRole(toAll(p.secondary));
      setNgRoles(p.ng_roles || [player.ng_lane_1, player.ng_lane_2].filter(Boolean));
      setIgn(player.ign || "");
      setWeight([1, 2, 3].includes(Number(player.weight)) ? Number(player.weight) : 2);
      setAllowHigher(!!player.allow_higher);
      setTierPromotionPref(normalizeTierPromotionPref(player.tier_promotion_pref));
    }
  }, [player]);

  // プレイスタイルのロード
  useEffect(() => {
    async function loadPlaystyles() {
      try {
        setLoadingPlaystyle(true);
        const res = await fetch("/api/player/playstyle", { credentials: "include" });
        if (res.ok) {
          const data = await res.json();
          if (data.ok && data.playstyles) {
            setPlaystyles(data.playstyles);
            setNotInServer(!!data.notInServer);
          }
        }
      } catch (err) {
        console.warn("[PlayerSettingsPanel] プレイスタイル取得失敗:", err);
      } finally {
        setLoadingPlaystyle(false);
      }
    }
    loadPlaystyles();
  }, []);

  const togglePlaystyle = async (key: string) => {
    if (togglingPlaystyle) return;
    const current = !!playstyles[key];
    // 楽観的UI更新
    setPlaystyles((prev) => ({ ...prev, [key]: !current }));
    setTogglingPlaystyle(key);
    try {
      const res = await fetch("/api/player/playstyle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ roleKey: key }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        // ロールバック
        setPlaystyles((prev) => ({ ...prev, [key]: current }));
      } else {
        setPlaystyles((prev) => ({ ...prev, [key]: !!data.active }));
      }
    } catch (err) {
      // ロールバック
      setPlaystyles((prev) => ({ ...prev, [key]: current }));
    } finally {
      setTogglingPlaystyle(null);
    }
  };

  const toggleNgRole = (roleId: string) => {
    if (roleId === "ALL") return;
    if (ngRoles.includes(roleId)) {
      setNgRoles(ngRoles.filter((r) => r !== roleId));
    } else {
      if (ngRoles.length >= 2) {
        setNgRoles([...ngRoles.slice(1), roleId]);
      } else {
        setNgRoles([...ngRoles, roleId]);
      }
    }
  };

  // SPEC 18 (v4): レーンごとの4択（「第1希望」「第2希望」「どちらでも」「NG」）の整合性制御
  // 別のレーンを第1希望にした場合、元の第1希望は自動で「どちらでも」(ALL) に戻す
  type LaneChoice = "PRIMARY" | "SECONDARY" | "ANY" | "NG";
  const getLaneChoice = (roleId: string): LaneChoice => {
    if (primaryRole === roleId) return "PRIMARY";
    if (secondaryRole === roleId) return "SECONDARY";
    if (ngRoles.includes(roleId)) return "NG";
    return "ANY";
  };

  const setLaneChoice = (roleId: string, choice: LaneChoice) => {
    let nextPrimary = primaryRole;
    let nextSecondary = secondaryRole;
    let nextNg = [...ngRoles];
    // 前回の「NGが外れました」通知は次の操作で消す（項目4）
    let removedNgNotice: string | null = null;

    if (choice === "PRIMARY") {
      nextPrimary = roleId;
      if (nextSecondary === roleId) nextSecondary = "ALL";
      if (nextNg.includes(roleId)) nextNg = nextNg.filter((r) => r !== roleId);
    } else if (choice === "SECONDARY") {
      nextSecondary = roleId;
      if (nextPrimary === roleId) nextPrimary = "ALL";
      if (nextNg.includes(roleId)) nextNg = nextNg.filter((r) => r !== roleId);
    } else if (choice === "NG") {
      if (roleId === "ALL") return;
      if (nextPrimary === roleId) nextPrimary = "ALL";
      if (nextSecondary === roleId) nextSecondary = "ALL";
      if (!nextNg.includes(roleId)) {
        if (nextNg.length >= 2) {
          // 古いNGが自動で外れることを画面内で知らせる（項目4）。選択・保存の挙動は従来どおり。
          const removedRoleId = nextNg[0];
          const removedRoleName = ROLES.find((r) => r.id === removedRoleId)?.name || removedRoleId;
          removedNgNotice = `${removedRoleName}のNGが外れました（NGは最大2つ）`;
          nextNg = [...nextNg.slice(1), roleId];
        } else nextNg = [...nextNg, roleId];
      }
    } else {
      // ANY
      if (nextPrimary === roleId) nextPrimary = "ALL";
      if (nextSecondary === roleId) nextSecondary = "ALL";
      if (nextNg.includes(roleId)) nextNg = nextNg.filter((r) => r !== roleId);
    }

    setPrimaryRole(nextPrimary);
    setSecondaryRole(nextSecondary);
    setNgRoles(nextNg);
    setNgRemovedNotice(removedNgNotice);
    executeSave({ primary: nextPrimary, secondary: nextSecondary, ng_roles: nextNg });
  };

  const roleLabel = (id: string) => ROLES.find((r) => r.id === id)?.name || id;
  const isUpperTier = getPlayerTierBand(player?.mmr) === "UPPER";
  const weightLabel = weight === 1 ? "絶対このレーン" : weight === 3 ? "どこでもOK" : "できれば";
  const higherLabel = allowHigher ? "格上対面OK" : "格上との対面を避ける";
  const tierLabel =
    tierPromotionPref === "mix_ok"
      ? "上の帯に混ざってもいい"
      : tierPromotionPref === "never"
      ? "自分の帯のみ"
      : "人不足なら上の帯OK";
  const isUnsetCustom =
    !prefs.primary &&
    !prefs.secondary &&
    ngRoles.length === 0 &&
    primaryRole === "ALL" &&
    secondaryRole === "ALL";

  // 手動保存用のフォールバックハンドラ（再試行時など）
  const handleSave = () => {
    executeSave();
  };

  // 読み込み中（スケルトン）状態
  if (!player) {
    return (
      <div className="bg-surface/80 dark:bg-background/80 backdrop-blur-xl border border-black/10 dark:border-white/10 rounded-3xl p-6 sm:p-8 shadow-xl space-y-6 animate-pulse">
        <div className="h-6 w-56 rounded-xl bg-black/10 dark:bg-white/10" />
        <div className="h-16 rounded-2xl bg-black/5 dark:bg-white/5" />
        <div className="h-64 rounded-2xl bg-black/5 dark:bg-white/5" />
        <div className="h-48 rounded-2xl bg-black/5 dark:bg-white/5" />
      </div>
    );
  }

  return (
    <div className="bg-surface/80 dark:bg-background/80 backdrop-blur-xl border border-black/10 dark:border-white/10 rounded-3xl p-4 sm:p-8 shadow-xl space-y-6">
      {/* 🔰 初参加メンバー限定ウェルカムバナー */}
      {showWelcome && (
        <div className="relative overflow-hidden rounded-2xl border-2 border-primary-500/40 bg-gradient-to-br from-primary-500/15 via-secondary-500/10 to-transparent p-5 sm:p-6 shadow-lg shadow-primary-500/5 animate-fade-in">
          <button
            type="button"
            onClick={handleDismissWelcome}
            aria-label="バナーを閉じる"
            className="absolute top-3.5 right-3.5 p-1.5 rounded-xl text-muted hover:text-foreground dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-start gap-3.5 sm:gap-4">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-primary-400 to-primary-600 flex items-center justify-center text-stone-950 font-black text-xl shrink-0 shadow-md shadow-primary-500/20">
              🔰
            </div>

            <div className="space-y-3 flex-1 pr-6">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base sm:text-lg font-black text-foreground dark:text-white">
                    KTM LoL部へようこそ！🎉
                  </h3>
                  <span className="text-[11px] font-black px-2 py-0.5 rounded-full bg-primary-500/20 text-primary-700 dark:text-primary-300 border border-primary-500/30">
                    初参加ウェルカム
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-foreground-soft font-medium mt-1 leading-relaxed">
                  サーバーへのご参加ありがとうございます！KTMは初心者から上級者まで、誰でも対等に楽しめるコミュニティです。
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                <div className="flex items-center gap-2.5 bg-surface/90 dark:bg-background/90 border border-black/5 dark:border-white/10 rounded-xl px-3 py-2 text-xs">
                  <Coins className="w-4 h-4 text-amber-500 shrink-0" />
                  <div>
                    <span className="font-black text-foreground dark:text-white block">1,000 KTMコイン</span>
                    <span className="text-[10px] text-muted block">参加ボーナス配布済み🪙</span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 bg-surface/90 dark:bg-background/90 border border-black/5 dark:border-white/10 rounded-xl px-3 py-2 text-xs">
                  <Shield className="w-4 h-4 text-primary-500 shrink-0" />
                  <div>
                    <span className="font-black text-foreground dark:text-white block">AIチームバランサー</span>
                    <span className="text-[10px] text-muted block">実力差を自動均等化⚡</span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 bg-surface/90 dark:bg-background/90 border border-black/5 dark:border-white/10 rounded-xl px-3 py-2 text-xs">
                  <Sparkles className="w-4 h-4 text-secondary-500 shrink-0" />
                  <div>
                    <span className="font-black text-foreground dark:text-white block">足引っ張り心配ゼロ</span>
                    <span className="text-[10px] text-muted block">全員エンジョイ推奨🍵</span>
                  </div>
                </div>
              </div>

              <div className="pt-1 flex items-center gap-2 text-xs text-primary-800 dark:text-primary-300 font-bold">
                <span>👉 まずは下の「🎯 レーンのこと」から設定してみましょう！</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ヘッダー ＆ 「今のあなたの設定」ライブ要約 */}
      <div className="space-y-3">
        <div>
          <h2 className="text-xl font-black text-foreground dark:text-white flex items-center gap-2">
            <Shield className="w-5 h-5 text-primary-600" />
            <span>カスタム参加設定 ＆ アカウント設定</span>
          </h2>
          <p className="text-xs sm:text-sm text-muted-strong font-medium mt-1">
            上から順に設定するだけで、定期カスタムのチーム分けと帯編成に反映されます。
          </p>
        </div>

        {/* 未設定（空）状態の案内 */}
        {isUnsetCustom && (
          <div className="rounded-2xl border border-primary-500/40 bg-primary-500/10 px-4 py-3 text-xs text-primary-900 dark:text-primary-200 font-bold">
            ✨ まだ希望レーンが設定されていません（現在はすべて「おまかせ(ALL)」）。まずは「🎯 レーンのこと」から設定してみてください。
          </div>
        )}

        {/* 今のあなたの設定（要約文） */}
        <div className="rounded-2xl border border-border bg-surface-subtle/80 px-4 py-3 space-y-1">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-black text-foreground-subtle uppercase tracking-wider">
              📋 今のあなたの設定
            </span>
            <span
              className={`text-[10px] font-black px-2.5 py-1 rounded-full border flex items-center gap-1.5 ${
                saveStatus === "saving"
                  ? "bg-primary-500/15 text-primary-800 dark:text-primary-300 border-primary-500/40 animate-pulse"
                  : saveStatus === "saved"
                  ? "bg-success-500/15 text-success-700 dark:text-success-300 border-success-500/30"
                  : saveStatus === "error"
                  ? "bg-danger-500/15 text-danger-700 dark:text-danger-400 border-danger-500/30"
                  : "bg-surface border-border text-muted-strong"
              }`}
            >
              {saveStatus === "saving" && <><RefreshCw className="w-3 h-3 animate-spin shrink-0" /><span>自動保存中...</span></>}
              {saveStatus === "saved" && <><CheckCircle2 className="w-3 h-3 shrink-0" /><span>保存しました</span></>}
              {saveStatus === "error" && <><AlertTriangle className="w-3 h-3 shrink-0" /><span>保存失敗</span></>}
              {saveStatus === "idle" && <span>☁️ 変更時に自動保存</span>}
            </span>
          </div>
          <p className="text-xs sm:text-sm font-black text-foreground leading-relaxed">
            第1希望: {roleLabel(primaryRole)} ／ 第2希望: {roleLabel(secondaryRole)} ／ NG:{" "}
            {ngRoles.length > 0 ? ngRoles.map(roleLabel).join("・") : "なし"} ／ レーンの強さ: {weightLabel} ／{" "}
            {higherLabel} ／ {tierLabel}
          </p>
          <p className="text-[11px] text-muted-strong">
            💡 「🎯 レーンのこと」「⚔️ 格上との関わり方」・IGN・プレイスタイル・外観テーマは、すべて<strong>変更した瞬間に自動保存</strong>されます（保存ボタンを押す必要はありません）。
          </p>
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════
          カード1: 🎯 レーンのこと
         ═══════════════════════════════════════════════════════════════ */}
      <section className="rounded-3xl border border-border bg-background/70 dark:bg-surface/60 p-4 sm:p-6 space-y-5 shadow-xs">
        <div className="space-y-1 border-b border-border/70 pb-3">
          <h3 className="text-base sm:text-lg font-black text-foreground flex items-center gap-2">
            <span>🎯 レーンのこと</span>
          </h3>
          <p className="text-xs text-muted-strong">
            どのレーンで遊びたいか・避けたいかの設定です。チーム分けバランサーで優先的に割り振られます。
          </p>
        </div>

        {/* 軸で選ぶUI: 縦軸=レーン / 横軸=希望の強さ */}
        <div className="space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="text-xs font-black text-foreground-subtle">
              希望レーン表（縦：レーン ／ 横：希望）
            </div>
            <div className="text-[11px] text-muted-strong font-bold">
              第1・第2希望は各1つ／NGは最大2つ（別レーンを選ぶと前のレーンは「どちらでも」に戻ります）
            </div>
          </div>

          {/* NGが自動で外れたときの通知（項目4）。次のレーン操作で消える */}
          {ngRemovedNotice && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-start justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-800 dark:text-amber-200 break-words"
            >
              <span className="min-w-0 break-words">🚫 {ngRemovedNotice}</span>
              <button
                type="button"
                aria-label="NG通知を閉じる"
                onClick={() => setNgRemovedNotice(null)}
                className="shrink-0 text-muted-strong hover:text-foreground text-xs font-black cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          <div className="space-y-2">
            {/* PC向け列ヘッダー */}
            <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-3 text-[11px] font-black text-muted-strong">
              <div className="col-span-4">レーン</div>
              <div className="col-span-2 text-center">⭐ 第1希望</div>
              <div className="col-span-2 text-center">🥈 第2希望</div>
              <div className="col-span-2 text-center">➖ どちらでも</div>
              <div className="col-span-2 text-center">🚫 NG</div>
            </div>

            {ROLES.filter((r) => r.id !== "ALL").map((r) => {
              const choice = getLaneChoice(r.id);
              const buttons: { key: LaneChoice; label: string; activeCls: string }[] = [
                {
                  key: "PRIMARY",
                  label: "第1希望",
                  activeCls: "bg-primary-500 text-stone-950 border-primary-edge-strong font-black shadow-sm",
                },
                {
                  key: "SECONDARY",
                  label: "第2希望",
                  activeCls: "bg-stone-800 dark:bg-stone-100 text-white dark:text-stone-900 border-stone-900 dark:border-stone-200 font-black shadow-sm",
                },
                {
                  key: "ANY",
                  label: "どちらでも",
                  activeCls: "bg-surface-subtle text-foreground border-border-strong font-black",
                },
                {
                  key: "NG",
                  label: "NG",
                  activeCls: "bg-danger-500 text-white border-danger-edge-strong font-black shadow-sm",
                },
              ];

              return (
                <div
                  key={`lane-row-${r.id}`}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-2xl border border-border bg-surface p-2.5 sm:px-3 sm:py-2"
                >
                  <div className="sm:col-span-4 flex items-center justify-between sm:justify-start gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`p-1.5 rounded-xl border ${r.color}`}>
                        <OfficialLaneIcon role={r.id} className="w-4 h-4" />
                      </span>
                      <span className="text-xs sm:text-sm font-black text-foreground">{r.name}</span>
                    </div>
                    <span className="sm:hidden text-[10px] font-black px-2 py-0.5 rounded-full bg-surface-subtle border border-border text-foreground-subtle">
                      選択中:{" "}
                      {choice === "PRIMARY"
                        ? "第1希望"
                        : choice === "SECONDARY"
                        ? "第2希望"
                        : choice === "NG"
                        ? "NG"
                        : "どちらでも"}
                    </span>
                  </div>

                  <div className="sm:col-span-8 grid grid-cols-4 gap-1.5">
                    {buttons.map((b) => {
                      const isSelected = choice === b.key;
                      return (
                        <button
                          key={`${r.id}-${b.key}`}
                          type="button"
                          onClick={() => setLaneChoice(r.id, b.key)}
                          aria-pressed={isSelected}
                          className={`min-h-[40px] px-1.5 py-1.5 rounded-xl border text-[11px] sm:text-xs transition cursor-pointer flex items-center justify-center gap-1 ${
                            isSelected
                              ? b.activeCls
                              : "bg-background/60 border-border text-muted hover:bg-surface-hover font-bold"
                          }`}
                        >
                          {isSelected && <span aria-hidden="true">✓</span>}
                          <span>{b.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* おまかせ(ALL) の切り替え行 */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-2xl border border-dashed border-border bg-surface-subtle/50 p-2.5 sm:px-3 sm:py-2">
              <div className="sm:col-span-4 flex items-center gap-2">
                <span className="p-1.5 rounded-xl border text-muted border-stone-500/40 bg-stone-500/10">
                  <Shuffle className="w-4 h-4" />
                </span>
                <div>
                  <span className="text-xs font-black text-foreground block">おまかせ(ALL)</span>
                  <span className="text-[10px] text-muted-strong">空いているレーンどこでもOK</span>
                </div>
              </div>
              <div className="sm:col-span-8 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setNgRemovedNotice(null);
                    setPrimaryRole("ALL");
                    executeSave({ primary: "ALL" });
                  }}
                  aria-pressed={primaryRole === "ALL"}
                  className={`min-h-[40px] px-2 py-1.5 rounded-xl border text-[11px] sm:text-xs transition cursor-pointer ${
                    primaryRole === "ALL"
                      ? "bg-primary-500 text-stone-950 border-primary-edge-strong font-black shadow-sm"
                      : "bg-surface border-border text-muted hover:bg-surface-hover font-bold"
                  }`}
                >
                  {primaryRole === "ALL" ? "✓ 第1希望をおまかせ中" : "第1希望をおまかせにする"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNgRemovedNotice(null);
                    setSecondaryRole("ALL");
                    executeSave({ secondary: "ALL" });
                  }}
                  aria-pressed={secondaryRole === "ALL"}
                  className={`min-h-[40px] px-2 py-1.5 rounded-xl border text-[11px] sm:text-xs transition cursor-pointer ${
                    secondaryRole === "ALL"
                      ? "bg-stone-800 dark:bg-stone-100 text-white dark:text-stone-900 border-stone-900 dark:border-stone-200 font-black shadow-sm"
                      : "bg-surface border-border text-muted hover:bg-surface-hover font-bold"
                  }`}
                >
                  {secondaryRole === "ALL" ? "✓ 第2希望をおまかせ中" : "第2希望をおまかせにする"}
                </button>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-muted-strong leading-relaxed">
            💡 例：第1希望を「ジャングル」、NGを「サポート」にすると、JGが優先され、SUPには原則割り当てられません（NGは2つ選んだ状態で3つ目を押すと古い方が自動で外れます）。
          </p>
        </div>

        {/* 希望レーンの強さ（ボタン形式） */}
        <div className="space-y-2 pt-3 border-t border-border/70">
          <div className="flex items-center justify-between flex-wrap gap-1">
            <label className="block text-xs font-black text-foreground-subtle">
              🎚️ 希望レーンの強さ
            </label>
            <span className="text-[11px] text-muted-strong font-bold">
              例：「絶対このレーン」にすると他メンバーと被っても希望レーンを優先します
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              { v: 1, title: "絶対このレーン", desc: "希望レーン以外はできるだけ避けたい" },
              { v: 2, title: "できれば", desc: "なるべく希望レーン（標準）" },
              { v: 3, title: "どこでもOK", desc: "チームのためならどこでも入ります" },
            ].map((o) => {
              const isSelected = weight === o.v;
              return (
                <button
                  key={`w-${o.v}`}
                  type="button"
                  onClick={() => {
                    setWeight(o.v);
                    executeSave({ weight: o.v });
                  }}
                  aria-pressed={isSelected}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    isSelected
                      ? "bg-primary-500 text-stone-950 border-primary-edge-strong font-black shadow-sm"
                      : "bg-surface border-border text-muted hover:bg-background font-bold"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-sm">
                    <span>{o.title}</span>
                    {isSelected && <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-black/15">選択中</span>}
                  </div>
                  <div className={`text-[10px] mt-0.5 leading-snug ${isSelected ? "text-stone-900" : "text-muted-strong"}`}>{o.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════
          カード2: ⚔️ 格上との関わり方（2つの質問に単純化）
         ═══════════════════════════════════════════════════════════════ */}
      <section className="rounded-3xl border border-border bg-background/70 dark:bg-surface/60 p-4 sm:p-6 space-y-6 shadow-xs">
        <div className="space-y-1 border-b border-border/70 pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h3 className="text-base sm:text-lg font-black text-foreground flex items-center gap-2">
              <span>⚔️ 格上との関わり方</span>
            </h3>
            <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-surface border border-border text-muted-strong">
              現在の帯:{" "}
              {isUpperTier
                ? `上位帯 (推定MMRランク ${TIER_BAND_THRESHOLD}+)`
                : `中初級帯 (推定MMRランク <${TIER_BAND_THRESHOLD})`}
            </span>
          </div>
          <p className="text-xs text-muted-strong">
            定期カスタムは推定MMRランク {TIER_BAND_THRESHOLD} を境に「上位帯」と「中初級帯」に分かれます。対面相手や上の帯への参加希望を個別に設定できます。
          </p>
        </div>

        {/* 質問1（対面） */}
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs sm:text-sm font-black text-foreground flex items-center gap-1.5">
              <span>Q1. 同じ試合で、実力が上の人と対面（縦レーンの相手）になるのを避けたいですか？</span>
            </label>
            <p className="text-[11px] text-muted-strong">
              同じ試合の中で誰と対面になるかの希望です（対面保護）。
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                allow: false,
                title: "🛡️ 格上対面を避ける（別レーンに回す）",
                desc: "同じ試合で実力が大きく上の人とは別レーンにします",
              },
              {
                allow: true,
                title: "⚔️ 格上対面もOK",
                desc: "同じ試合で実力が上の人と対面になっても構いません",
              },
            ].map((opt) => {
              const isSelected = allowHigher === opt.allow;
              return (
                <button
                  key={`q1-${String(opt.allow)}`}
                  type="button"
                  onClick={() => {
                    setAllowHigher(opt.allow);
                    executeSave({ allow_higher: opt.allow });
                  }}
                  aria-pressed={isSelected}
                  className={`p-3.5 rounded-2xl border text-left transition cursor-pointer flex flex-col justify-between gap-1.5 ${
                    isSelected
                      ? "bg-primary-500 text-stone-950 border-primary-edge-strong font-black shadow-sm ring-1 ring-primary-500/50"
                      : "bg-surface border-border text-muted hover:bg-surface-hover font-bold"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm">{opt.title}</span>
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        isSelected
                          ? "border-stone-950 bg-stone-950 text-white text-[10px]"
                          : "border-border bg-background"
                      }`}
                    >
                      {isSelected && "✓"}
                    </span>
                  </div>
                  <span className={`text-[11px] leading-snug ${isSelected ? "text-stone-900" : "text-muted-strong"}`}>
                    {opt.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 質問2（帯の繰り上げ） */}
        <div className={`space-y-3 pt-4 border-t border-border/70 ${isUpperTier ? "opacity-60" : ""}`}>
          <div className="space-y-1">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <label className="text-xs sm:text-sm font-black text-foreground flex items-center gap-1.5">
                <span>Q2. 上の帯の試合に混ざって参加しますか？</span>
              </label>
              {isUpperTier && (
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  ※ 上位帯の方は対象外です（上に上がる帯がありません）
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-strong">
              中初級帯の人が、上位帯（推定MMRランク {TIER_BAND_THRESHOLD}+）の部屋へ繰り上がるかどうかの設定です。
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              {
                v: "mix_ok" as const,
                title: "🌟 混ざってもいい",
                desc: "上の帯へ積極的に参加",
              },
              {
                v: "fill_only" as const,
                title: "🤝 人不足ならOK（既定）",
                desc: "上の帯が10人未満の時だけ参加",
              },
              {
                v: "never" as const,
                title: "🔒 自分の帯のみ",
                desc: "上の帯には繰り上がらない",
              },
            ].map((opt) => {
              const isSelected = tierPromotionPref === opt.v;
              return (
                <button
                  key={`q2-${opt.v}`}
                  type="button"
                  disabled={isUpperTier}
                  onClick={() => {
                    if (!isUpperTier) {
                      setTierPromotionPref(opt.v);
                      executeSave({ tier_promotion_pref: opt.v });
                    }
                  }}
                  aria-pressed={isSelected}
                  className={`p-3.5 rounded-2xl border text-left transition flex flex-col justify-between gap-1.5 ${
                    isUpperTier
                      ? "cursor-not-allowed bg-surface/50 border-border text-muted"
                      : isSelected
                      ? "bg-primary-500 text-stone-950 border-primary-edge-strong font-black shadow-sm ring-1 ring-primary-500/50 cursor-pointer"
                      : "bg-surface border-border text-muted hover:bg-surface-hover font-bold cursor-pointer"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm">{opt.title}</span>
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        isSelected
                          ? isUpperTier
                            ? "border-muted bg-muted/20 text-muted text-[10px]"
                            : "border-stone-950 bg-stone-950 text-white text-[10px]"
                          : "border-border bg-background"
                      }`}
                    >
                      {isSelected && "✓"}
                    </span>
                  </div>
                  <span className={`text-[11px] leading-snug ${isSelected && !isUpperTier ? "text-stone-900" : "text-muted-strong"}`}>
                    {opt.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════
          カード3: 🎨 その他の設定（カスタムのチーム分け以外）
         ═══════════════════════════════════════════════════════════════ */}
      <section className="rounded-3xl border border-border bg-background/70 dark:bg-surface/60 p-4 sm:p-6 space-y-6 shadow-xs">
        <div className="space-y-1 border-b border-border/70 pb-3">
          <h3 className="text-base sm:text-lg font-black text-foreground flex items-center gap-2">
            <span>🎨 その他の設定</span>
          </h3>
          <p className="text-xs text-muted-strong">
            アカウント名（Riot ID）やDiscordのプレイスタイル、画面の明るさなど、チーム分け以外の設定です。
          </p>
        </div>

        {/* サモナーネーム（IGN）入力 */}
        <div className="bg-surface border border-border rounded-2xl p-4 space-y-2">
          <label className="block text-xs font-black text-foreground-subtle uppercase tracking-wider">
            ゲーム内サモナーネーム (IGN#TAG)
          </label>
          <input
            type="text"
            value={ign}
            onChange={(e) => {
              const val = e.target.value;
              setIgn(val);
              if (ignDebounceTimer.current) clearTimeout(ignDebounceTimer.current);
              ignDebounceTimer.current = setTimeout(() => {
                executeSave({ ign: val });
              }, 800);
            }}
            onBlur={() => {
              if (ignDebounceTimer.current) clearTimeout(ignDebounceTimer.current);
              executeSave({ ign });
            }}
            placeholder="例: Hide on bush#KR1"
            className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-sm text-foreground dark:text-white font-mono placeholder:text-faint focus:outline-none focus:border-primary-edge-strong focus:ring-1 focus:ring-primary-500 shadow-xs"
          />
          <p className="text-[11px] text-faint font-medium">
            ※ Riot ID とタグライン（#JP1など）を入力すると戦績連携が有効になります（入力時に自動保存されます）。
            {player?.discord_id && (
              <span className="block mt-0.5 text-muted-strong">
                連携中 Discord ID: <code className="font-mono">{player.discord_id}</code>
              </span>
            )}
          </p>
        </div>

        {/* プレイスタイルロール設定（タップで即時反映） */}
        <div className="space-y-3 pt-2 border-t border-border/60">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="flex items-center gap-1.5 text-xs font-black text-secondary-700 dark:text-secondary-400">
              <Sparkles className="w-4 h-4 text-secondary-500" />
              <span>プレイスタイル ＆ 志向性ロール（複数選択OK）</span>
            </span>
            <span className="text-[11px] text-muted-strong font-bold">
              {loadingPlaystyle ? "読み込み中..." : "タップで即時反映・Discordロールと連動"}
            </span>
          </div>
          {notInServer && (
            <p className="text-[11px] font-bold rounded-lg border px-3 py-2 bg-danger-100 text-danger-700 border-danger-edge-soft">
              KTM の Discord サーバーに参加していないため、プレイスタイルは設定できません（サーバーに参加すると使えます）
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {PLAYSTYLE_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = !!playstyles[item.key];
              const isToggling = togglingPlaystyle === item.key;
              return (
                <button
                  key={`ps-${item.key}`}
                  type="button"
                  onClick={() => togglePlaystyle(item.key)}
                  disabled={isToggling || notInServer}
                  className={`flex items-start gap-3 p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                    isActive
                      ? `${item.activeColor} border font-black shadow-sm`
                      : "bg-surface border-border text-muted hover:bg-background font-bold opacity-85 hover:opacity-100"
                  }`}
                >
                  <div className={`p-2 rounded-xl mt-0.5 shrink-0 ${isActive ? "bg-black/10 dark:bg-white/10" : "bg-black/5 dark:bg-white/5 text-faint"}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-black tracking-tight">{item.label}</span>
                      <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-black/10 dark:bg-white/10">
                        {isActive ? "ON" : "OFF"}
                      </span>
                    </div>
                    <p className="text-[10px] text-muted-strong mt-0.5 leading-snug line-clamp-2">
                      {item.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 外観・テーマ設定 */}
        <div className="bg-surface border border-border rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-2xl bg-primary-500/10 dark:bg-primary-500/20 text-primary-600 dark:text-primary-400 flex items-center justify-center font-black shrink-0">
              <Moon size={18} />
            </div>
            <div>
              <h4 className="text-sm font-black text-foreground dark:text-white">外観・テーマ設定</h4>
              <p className="text-[11px] text-muted-strong">ライトモード・ダークモード・OS自動連動を即時切り替えできます</p>
            </div>
          </div>
          <ThemeToggle variant="full" />
        </div>
      </section>

      {/* 自動保存ステータスバー & エラー通知 */}
      <div className="pt-3 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-border">
        <div className="w-full">
          {saveStatus === 'saving' && (
            <div className="flex items-center gap-2 text-primary-600 dark:text-primary-400 text-xs font-black animate-pulse">
              <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
              <span>変更を自動保存中...</span>
            </div>
          )}
          {saveStatus === 'saved' && (
            <div className="flex items-center gap-2 text-success-700 dark:text-success-400 text-xs font-black transition-opacity">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>設定を自動保存しました！次回のカスタム編成から自動反映されます。</span>
            </div>
          )}
          {saveStatus === 'error' && (
            <div className="flex flex-wrap items-center gap-2 text-danger-700 dark:text-danger-400 text-xs font-black">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMessage || "設定の保存に失敗しました。"}</span>
              <button
                type="button"
                onClick={handleSave}
                className="px-2.5 py-1 rounded-lg bg-danger-600 hover:bg-danger-700 text-white text-[11px] font-black cursor-pointer"
              >
                再試行する
              </button>
            </div>
          )}
          {saveStatus === 'idle' && (
            <div className="flex items-center gap-2 text-muted-strong text-xs font-medium">
              <span>☁️ 各項目を変更すると自動的に保存されます（保存ボタンの押下は不要です）</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
