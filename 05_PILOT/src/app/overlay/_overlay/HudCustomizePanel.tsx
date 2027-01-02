"use client";

import { useEffect, useState } from "react";
import { Check, RotateCcw, SlidersHorizontal, Sparkles, Volume2, X } from "lucide-react";
import {
  DEFAULT_OVERLAY_HUD_PREFS,
  MINIMAL_COMBAT_OVERLAY_HUD_PREFS,
  OVERLAY_HUD_PREF_GROUPS,
  countEnabledHudToggles,
  type OverlayDefaultMode,
  type OverlayHudPrefs,
  type OverlayHudToggleKey,
} from "@/lib/overlayHudPrefs";
import {
  playSoftHudChime,
  speakShortHudAlert,
  type HudSoundMode,
} from "@/lib/hudSoundNotifier";

interface HudCustomizePanelProps {
  prefs: OverlayHudPrefs;
  onChange: (next: OverlayHudPrefs) => void;
  variant: "embedded" | "popover";
  onClose?: () => void;
}

const DEFAULT_MODE_OPTIONS: Array<{
  value: OverlayDefaultMode;
  label: string;
  hint: string;
}> = [
  {
    value: "auto",
    label: "自動（推奨）",
    hint: "透過HUD起動時はスッキリ表示、ブラウザ時はぜんぶ表示",
  },
  {
    value: "focus",
    label: "常にスッキリ表示",
    hint: "起動直後から極細テレメトリ中心の画面で開く",
  },
  {
    value: "full",
    label: "常にぜんぶ表示",
    hint: "起動直後から左右パネル込みの詳細HUDで開く",
  },
];

const SOUND_MODE_OPTIONS: Array<{
  value: HudSoundMode;
  label: string;
  hint: string;
}> = [
  { value: "off", label: "🔇 音OFF", hint: "HUDの1行表示のみ（無音）" },
  { value: "se", label: "🔔 SEのみ", hint: "控えめな2音チャイムで合図" },
  { value: "voice", label: "🗣️ SE＋音声", hint: "チャイム＋短い日本語コール" },
];

export default function HudCustomizePanel({
  prefs,
  onChange,
  variant,
  onClose,
}: HudCustomizePanelProps) {
  const [savedNotice, setSavedNotice] = useState(false);

  // 保存フィードバックを短く表示
  const applyPrefs = (next: OverlayHudPrefs) => {
    onChange(next);
    setSavedNotice(true);
  };

  useEffect(() => {
    if (!savedNotice) return;
    const t = setTimeout(() => setSavedNotice(false), 1600);
    return () => clearTimeout(t);
  }, [savedNotice]);

  // ポップオーバー時は Esc キーで閉じる
  useEffect(() => {
    if (variant !== "popover" || !onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [variant, onClose]);

  const toggleKey = (key: OverlayHudToggleKey) => {
    applyPrefs({ ...prefs, [key]: !prefs[key] });
  };

  const setGroupAll = (keys: OverlayHudToggleKey[], enabled: boolean) => {
    const patch: Partial<OverlayHudPrefs> = {};
    for (const k of keys) patch[k] = enabled;
    applyPrefs({ ...prefs, ...patch });
  };

  const { enabled, total } = countEnabledHudToggles(prefs);

  const body = (
    <div className="space-y-3 text-left">
      {/* ヘッダー */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-cyan-400 shrink-0" />
          <div>
            <h2 className="text-xs font-black text-slate-100 tracking-wide">
              HUD 表示項目のカスタマイズ
            </h2>
            <p className="text-[10px] text-slate-400 tracking-wide">
              現在 {enabled} / {total} 項目がオン（変更すると即座に反映・保存されます）
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {savedNotice && (
            <span
              role="status"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-800/60 bg-emerald-950/30 px-2 py-0.5 text-[10px] font-bold text-emerald-400"
            >
              <Check className="h-3 w-3" />
              保存しました
            </span>
          )}
          {variant === "popover" && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="設定を閉じる"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-bold text-slate-200 hover:border-cyan-400 hover:text-white transition cursor-pointer"
            >
              <X className="h-3 w-3" />
              閉じる
            </button>
          )}
        </div>
      </div>

      {/* ワンクリックプリセット */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => applyPrefs({ ...MINIMAL_COMBAT_OVERLAY_HUD_PREFS })}
          className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-950/60 px-2.5 py-1 text-[10px] font-bold text-cyan-200 hover:border-cyan-300 active:scale-[0.98] transition cursor-pointer"
        >
          <Sparkles className="h-3 w-3 text-cyan-300" />
          戦闘集中プリセット
        </button>
        <button
          type="button"
          onClick={() => applyPrefs({ ...DEFAULT_OVERLAY_HUD_PREFS })}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-slate-200 hover:border-slate-500 active:scale-[0.98] transition cursor-pointer"
        >
          <RotateCcw className="h-3 w-3 text-slate-400" />
          すべてオン（初期値）
        </button>
      </div>

      {/* 行動トリガーの通知音設定（リコール通知・ギブ推奨） */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold text-slate-100 flex items-center gap-1.5">
              <Volume2 className="h-3.5 w-3.5 text-cyan-400" />
              リコール・ギブ判断の通知音
            </p>
            <p className="text-[10px] text-slate-400">
              ドラ/バロン前リコール合図やギブ推奨時に鳴ります（同一イベントは45秒クールダウン）。
            </p>
          </div>
          {prefs.soundMode !== "off" && (
            <button
              type="button"
              onClick={() => {
                playSoftHudChime("cyan");
                if (prefs.soundMode === "voice") {
                  speakShortHudAlert("ドラ前、リコール準備");
                }
              }}
              className="rounded-md border border-cyan-500/40 bg-cyan-950/50 px-2 py-1 text-[10px] font-bold text-cyan-200 hover:border-cyan-300 cursor-pointer shrink-0"
            >
              テスト再生
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
          {SOUND_MODE_OPTIONS.map((opt) => {
            const active = prefs.soundMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => applyPrefs({ ...prefs, soundMode: opt.value })}
                className={`rounded-lg border px-2.5 py-2 text-left transition cursor-pointer ${
                  active
                    ? "border-cyan-400 bg-cyan-950/60 text-cyan-100"
                    : "border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-600"
                }`}
              >
                <div className="text-[11px] font-black">{opt.label}</div>
                <div className="text-[10px] text-slate-400 leading-snug mt-0.5">{opt.hint}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 起動時の表示モード */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-2.5 space-y-2">
        <div>
          <p className="text-[11px] font-bold text-slate-100">起動時の表示モード</p>
          <p className="text-[10px] text-slate-400">
            試合中でも F10 キーで「スッキリ表示 ⇔ ぜんぶ表示」を切り替えられます。
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
          {DEFAULT_MODE_OPTIONS.map((opt) => {
            const active = prefs.defaultMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => applyPrefs({ ...prefs, defaultMode: opt.value })}
                aria-pressed={active}
                className={`rounded-lg border px-2.5 py-1.5 text-left transition active:scale-[0.99] cursor-pointer ${
                  active
                    ? "border-amber-400/70 bg-amber-500/15 text-amber-100"
                    : "border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-600"
                }`}
              >
                <div className="text-[11px] font-bold">{opt.label}</div>
                <div className="text-[10px] text-slate-400 leading-snug mt-0.5">{opt.hint}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* グループ別 ON/OFF 一覧 */}
      <div className="space-y-2.5">
        {OVERLAY_HUD_PREF_GROUPS.map((group) => {
          const groupKeys = group.items.map((i) => i.key);
          const groupEnabledCount = groupKeys.filter((k) => prefs[k]).length;
          return (
            <div
              key={group.id}
              className="rounded-xl border border-slate-800 bg-slate-900/55 p-2.5 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[11px] font-bold text-slate-100">
                    {group.title}
                    <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                      ({groupEnabledCount}/{groupKeys.length})
                    </span>
                  </h3>
                  <p className="text-[10px] text-slate-400 leading-snug">{group.subtitle}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setGroupAll(groupKeys, true)}
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] font-bold text-slate-300 hover:border-cyan-400 hover:text-white transition cursor-pointer"
                  >
                    全ON
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupAll(groupKeys, false)}
                    className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] font-bold text-slate-300 hover:border-rose-400 hover:text-white transition cursor-pointer"
                  >
                    全OFF
                  </button>
                </div>
              </div>

              <details open={variant === "popover"}>
                <summary className="cursor-pointer text-[11px] font-bold text-cyan-200 select-none py-1">
                  項目を開く（{groupKeys.length}件・オン{groupEnabledCount}件）
                </summary>
              <div className="divide-y divide-slate-800/80">
                {group.items.map((item) => {
                  const checked = prefs[item.key];
                  return (
                    <label
                      key={item.key}
                      className="flex items-start justify-between gap-3 py-1.5 first:pt-0 last:pb-0 cursor-pointer group"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11px] font-bold text-slate-100 group-hover:text-cyan-200 transition">
                          {item.label}
                        </span>
                        <span className="block text-[10px] text-slate-400 leading-relaxed">
                          {item.description}
                        </span>
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        aria-label={item.label}
                        onClick={() => toggleKey(item.key)}
                        className={`mt-0.5 relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition cursor-pointer ${
                          checked
                            ? "border-cyan-400/70 bg-cyan-500/80"
                            : "border-slate-700 bg-slate-800"
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                            checked ? "translate-x-4" : "translate-x-0.5"
                          }`}
                        />
                      </button>
                    </label>
                  );
                })}
              </div>
              </details>
            </div>
          );
        })}
      </div>

      {/* 保存先についての正直な注記 */}
      <p className="text-[10px] text-slate-400 leading-relaxed border-t border-slate-800 pt-2">
        保存先：このアプリ（WebView2 透過HUD／通常ブラウザそれぞれ別）の localStorage に即保存されます。WebView2 透過HUD上で変更する場合は、F9 キーでクリック操作モードにして歯車ボタンから設定できます。
      </p>
    </div>
  );

  if (variant === "embedded") {
    return (
      <div className="w-full rounded-xl border border-slate-800 bg-slate-950/85 p-3.5">
        {body}
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="HUD 表示項目のカスタマイズ"
      className="fixed top-14 right-4 z-50 w-[min(92vw,460px)] max-h-[78vh] overflow-y-auto rounded-2xl border border-cyan-500/40 bg-slate-950/95 p-4 text-slate-100 shadow-lg backdrop-blur-md pointer-events-auto select-none"
    >
      {body}
    </div>
  );
}
