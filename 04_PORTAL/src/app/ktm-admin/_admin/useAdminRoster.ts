import { useEffect, useRef, useState } from "react";
import { supabase } from "../../../lib/supabaseClient";
import { fetchWithTimeout } from "./adminUtils";

export type AdminMessage = { type: string; text: string };

/** 直前に保存した（しようとした）名簿の変更1件。取り消しは元の値を再保存する形で行う。 */
export type LastRosterChange = {
  uid: string;
  field: string;
  fieldLabel: string;
  playerName: string;
  prevValue: any;
  newValue: any;
  status: "saving" | "saved" | "error" | "undoing";
  savedAt?: number;
};

const FIELD_LABELS: Record<string, string> = {
  name: "名前",
  ign: "IGN",
  discord_id: "Discord ID",
  notes: "メモ",
  is_active: "参加中チェック",
  primary_role: "第1希望レーン",
  secondary_role: "第2希望レーン",
  ng_lane_1: "NGレーン1",
  ng_lane_2: "NGレーン2",
  highest_rank: "最高ランク",
  mmr: "MMR",
  mmr_top: "MMR（TOP）",
  mmr_jg: "MMR（JG）",
  mmr_mid: "MMR（MID）",
  mmr_adc: "MMR（ADC）",
  mmr_sup: "MMR（SUP）",
};

// 画面の入力欄が扱う形にそろえた現在値（取り消し時にそのまま再保存できる形）
function getFieldValue(p: any, field: string): any {
  switch (field) {
    case "primary_role": return p.role_preferences?.primary || "ALL";
    case "secondary_role": return p.role_preferences?.secondary || "-";
    case "notes": return p.metadata?.notes || "";
    case "ng_lane_1": return p.ng_lane_1 || "-";
    case "ng_lane_2": return p.ng_lane_2 || "-";
    case "highest_rank": return p.highest_rank || "UNRANKED";
    case "is_active": return Boolean(p.is_active);
    case "name": return p.name || "";
    case "ign": return p.ign || "";
    case "discord_id": return p.discord_id || "";
    default:
      if (field === "mmr" || field.startsWith("mmr_")) return p[field] || 1200;
      return p[field];
  }
}

/**
 * 管理画面の名簿: 取得、Realtime で他端末の変更を反映、編集の保存、MMR整合性チェック、Rebuild。
 * 2026-10-07: app/ktm-admin/page.tsx から分離（処理は分離前と同じ）。
 */
export function useAdminRoster(enabled: boolean, setMessage: (m: AdminMessage) => void) {
  const [players, setPlayers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [flashingPlayerIds, setFlashingPlayerIds] = useState<Array<string | number>>([]);
  const [integrityData, setIntegrityData] = useState<any>(null);
  const [lastChange, setLastChange] = useState<LastRosterChange | null>(null);
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // players の最新値を同期的に読むための写し。連続編集（第1希望=ALL→第2希望を自動で「-」等）で
  // 古い描画時点の値を上書きしないよう、編集・保存はこの写しを起点にする。
  const playersRef = useRef<any[]>([]);
  const updatePlayers = (next: any[]) => {
    playersRef.current = next;
    setPlayers(next);
  };
  // テキスト入力中（保存はフォーカスアウト時）の、入力開始時点の値
  const pendingTextRef = useRef<{ uid: string; field: string; prevValue: any; playerName: string } | null>(null);
  // ★ 2026-10-07: 変更したプレイヤーだけを保存する。以前は1項目変えるたびに名簿の全員分を送っており、
  // その間に別の端末（メンバーがバランサーで希望レーンを変える等）が保存した値を、管理画面の古い値で上書きしうる状態だった。
  const dirtyIdsRef = useRef<Set<string | number>>(new Set());

  const triggerRowFlash = (uid: string | number) => {
    setFlashingPlayerIds(prev => [...prev, uid]);
    setTimeout(() => {
      setFlashingPlayerIds(prev => prev.filter(id => id !== uid));
    }, 1000);
  };

  const checkIntegrity = async () => {
    try {
      const res = await fetch('/api/mmr/check-integrity');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setIntegrityData(data);
    } catch (err: any) {
      console.error("Integrity check failed:", err);
    }
  };

  const fetchPlayers = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/players/list', { credentials: 'include' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '取得に失敗しました');
      updatePlayers(data.players || []);
      // 名簿リフレッシュ時に整合性も再確認
      checkIntegrity();
    } catch (err: any) {
      setMessage({ type: "error", text: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // 管理者セッション確認が終わり、実際に管理者と判定されるまではデータ取得しない
    if (!enabled) return;

    fetchPlayers();
    checkIntegrity();

    // ktm_playersテーブルのリアルタイム購読をセットアップ
    const channel = supabase
      .channel('ktm_players_realtime_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ktm_players' },
        () => {
          // 他ユーザーによる追加・編集・削除が発生した際に自動で再読み込み
          fetchPlayers();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // 保存できたら true。保存表示（保存中／保存済み／失敗）と取り消しの成否判定に使う。
  const handleSave = async (currentPlayers?: any[]): Promise<boolean> => {
    setSaving(true);
    setMessage({ type: "", text: "" });
    try {
      const dirty = dirtyIdsRef.current;
      // 既存プレイヤーは変更したものだけ、新規（idなし）は常に送る
      const targetPlayers = (currentPlayers || playersRef.current).filter(p => !p.id || dirty.has(p.id));
      if (targetPlayers.length === 0) return true;
      // ktm_players はRLSで名前・MMR・weight等がanon直書き不可になったため(migration 12)、
      // 管理者フルカラム書き込みは /api/admin/players/save（サービスロール）に集約する。
      const toRow = (p: any) => ({
        name: p.name,
        ign: p.ign,
        mmr: parseInt(p.mmr) || 1200,
        role_preferences: p.role_preferences,
        is_active: p.is_active,
        ng_lane_1: p.ng_lane_1 || null,
        ng_lane_2: p.ng_lane_2 || null,
        highest_rank: p.highest_rank || null,
        mmr_top: parseInt(p.mmr_top) || 1200,
        mmr_jg: parseInt(p.mmr_jg) || 1200,
        mmr_mid: parseInt(p.mmr_mid) || 1200,
        mmr_adc: parseInt(p.mmr_adc) || 1200,
        mmr_sup: parseInt(p.mmr_sup) || 1200,
        allow_lower_support: Boolean(p.allow_lower_support),
      });
      const updates = targetPlayers.filter(p => p.id).map(p => ({
        id: p.id,
        discord_id: p.discord_id,
        ...toRow(p),
        metadata: p.metadata,
      }));
      const inserts = targetPlayers.filter(p => !p.id).map(p => ({
        discord_id: (p.discord_id && p.discord_id.startsWith('new-')) ? '' : p.discord_id,
        ...toRow(p),
        metadata: p.metadata || { notes: "" },
      }));

      const res = await fetchWithTimeout('/api/admin/players/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates, inserts }),
        timeout: 20000,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '保存に失敗しました');
      targetPlayers.forEach(p => { if (p.id) dirty.delete(p.id); });

      // 自動保存時は全体リロード(fetchPlayers)をせずチラつきを防ぐ
      checkIntegrity();
      return true;
    } catch (err: any) {
      setMessage({ type: "error", text: "❌ 保存エラー: " + err.message });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const findPlayer = (uid: string) =>
    playersRef.current.find(p => (p.id || p.discord_id) === uid);

  const applyField = (p: any, field: string, value: any) => {
    if (field === "primary_role") return { ...p, role_preferences: { ...p.role_preferences, primary: value } };
    if (field === "secondary_role") return { ...p, role_preferences: { ...p.role_preferences, secondary: value } };
    if (field === "ng_lane_1") {
      // ng_lane_1 を正として更新し、role_preferences.ignore_role と ng_roles にも同期する
      const nextNg1 = value === "-" ? null : value;
      const nextNg2 = p.ng_lane_2 && p.ng_lane_2 !== "-" ? p.ng_lane_2 : null;
      return {
        ...p,
        ng_lane_1: nextNg1,
        role_preferences: {
          ...p.role_preferences,
          ignore_role: value === "-" ? "-" : value,
          ng_roles: [nextNg1, nextNg2].filter(Boolean),
        }
      };
    }
    if (field === "ng_lane_2") {
      const nextNg1 = p.ng_lane_1 && p.ng_lane_1 !== "-" ? p.ng_lane_1 : null;
      const nextNg2 = value === "-" ? null : value;
      return {
        ...p,
        ng_lane_2: nextNg2,
        role_preferences: {
          ...p.role_preferences,
          ng_roles: [nextNg1, nextNg2].filter(Boolean),
        }
      };
    }
    if (field === "notes") return { ...p, metadata: { ...p.metadata, notes: value } };
    return { ...p, [field]: value };
  };

  // 変更1件を「直前の変更」として記録する（値が変わっていない場合は記録しない）
  const recordChange = (uid: string, field: string, prevValue: any, newValue: any, playerName: string): LastRosterChange | null => {
    if (Object.is(prevValue, newValue)) return null;
    const change: LastRosterChange = {
      uid, field, fieldLabel: FIELD_LABELS[field] || field, playerName,
      prevValue, newValue, status: "saving",
    };
    setLastChange(change);
    return change;
  };

  const settleChange = (change: LastRosterChange | null, ok: boolean) => {
    if (!change) return;
    // 保存中にさらに新しい変更が記録されていたら、そちらを直前の変更として残す
    setLastChange(prev => (prev === change
      ? { ...change, status: ok ? "saved" : "error", savedAt: ok ? Date.now() : prev.savedAt }
      : prev));
  };

  // 単にローカルの players ステートを更新する関数（テキスト入力中。保存はフォーカスアウト時）
  const handleInputChange = (uid: string, field: string, value: any) => {
    dirtyIdsRef.current.add(uid);
    // 入力開始時点の値を控える（取り消し用。同じ欄の入力中は上書きしない）
    const pending = pendingTextRef.current;
    if (!pending || pending.uid !== uid || pending.field !== field) {
      const player = findPlayer(uid);
      if (player) {
        pendingTextRef.current = { uid, field, prevValue: getFieldValue(player, field), playerName: player.name || "" };
      }
    }
    updatePlayers(playersRef.current.map(p => ((p.id || p.discord_id) === uid ? applyField(p, field, value) : p)));
  };

  // 即時セーブをトリガーする関数 (Select, Checkbox, MmrBadgeInput 用)
  const handleInputSave = async (uid: string, field: string, value: any, opts?: { record?: boolean }): Promise<boolean> => {
    dirtyIdsRef.current.add(uid);
    const player = findPlayer(uid);
    const change = opts?.record === false || !player?.id
      ? null
      : recordChange(uid, field, getFieldValue(player, field), value, player.name || "");
    const nextPlayers = playersRef.current.map(p => ((p.id || p.discord_id) === uid ? applyField(p, field, value) : p));
    updatePlayers(nextPlayers);
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    const ok = await handleSave(nextPlayers);
    if (ok) triggerRowFlash(uid);
    settleChange(change, ok);
    return ok;
  };

  // フォーカスアウト時 (onBlur) に即時保存を実行する関数 (Text Input用)
  const handleBlurSave = async () => {
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    const pending = pendingTextRef.current;
    pendingTextRef.current = null;
    let change: LastRosterChange | null = null;
    if (pending) {
      const player = findPlayer(pending.uid);
      if (player?.id) {
        change = recordChange(pending.uid, pending.field, pending.prevValue, getFieldValue(player, pending.field), pending.playerName);
      }
    }
    const ok = await handleSave();
    settleChange(change, ok);
  };

  // 直前の変更1件を取り消す（元の値を再保存する。保存仕様・APIは通常の編集と同じ）
  const undoLastChange = async () => {
    if (!lastChange || saving || lastChange.status === "saving" || lastChange.status === "undoing") return;
    const change = lastChange;
    if (!findPlayer(change.uid)) {
      setLastChange(null);
      setMessage({ type: "error", text: "❌ 取り消し対象が名簿に見つからないため、取り消せませんでした。" });
      return;
    }
    setLastChange({ ...change, status: "undoing" });
    const ok = await handleInputSave(change.uid, change.field, change.prevValue, { record: false });
    // 成功したら取り消し済みとして消す。失敗したら残して再試行できるようにする
    setLastChange(ok ? null : { ...change, status: "error" });
    if (ok) setMessage({ type: "success", text: `↩ ${change.playerName}さんの${change.fieldLabel}を元に戻しました。` });
  };

  const handleAddFestivalAttendance = async () => {
    const activePlayers = players.filter(p => p.is_active);
    if (activePlayers.length === 0) {
      alert("Active（チェックON）になっているプレイヤーがいません。");
      return;
    }

    const count = activePlayers.length;
    const names = activePlayers.map(p => p.name).join(', ');
    const confirmed = confirm(
      `現在Activeになっている ${count} 名にお祭りカスタム参加回数（+1）を記録しますか？\n` +
      `（勝敗やMMRレーティングは変動しません）\n\n対象: ${names}`
    );
    if (!confirmed) return;

    setLoading(true);
    setMessage({ type: "", text: "" });
    try {
      const res = await fetch("/api/admin/festival/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          players: activePlayers.map(p => ({
            name: p.name,
            discord_id: p.discord_id || null,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "お祭り参加記録の保存に失敗しました");
      setMessage({ type: "success", text: `🎪 ${data.count}名にお祭り参加回数（+1）を記録しました！` });
      await fetchPlayers();
    } catch (err: any) {
      setMessage({ type: "error", text: "❌ お祭り参加記録エラー: " + err.message });
    } finally {
      setLoading(false);
    }
  };

  const handleDeactivateAll = async () => {
    if (!confirm(`名簿の全${players.length}名を非アクティブ（Activeのチェックを全て外す）にしますか？\n（本日の参加者だけをチェックし直す際に便利です）`)) return;
    setSaving(true);
    try {
      const nextPlayers = players.map(p => ({ ...p, is_active: false }));
      nextPlayers.forEach(p => { if (p.id) dirtyIdsRef.current.add(p.id); });
      updatePlayers(nextPlayers);
      await handleSave(nextPlayers);
      setMessage({ type: "success", text: "全員を非アクティブに設定しました。" });
    } catch (err: any) {
      setMessage({ type: "error", text: "一括更新エラー: " + err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleRebuildMmr = async () => {
    if (!confirm(`過去のすべての試合履歴をもとに、名簿の全${players.length}名のMMRを再計算します。よろしいですか？`)) return;
    setLoading(true);
    setMessage({ type: "", text: "" });
    try {
      const res = await fetch("/api/mmr/rebuild", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "再計算に失敗しました");
      setMessage({ type: "success", text: "✅ " + data.message });
      fetchPlayers();
      checkIntegrity(); // 再計算完了後に整合性を再確認
    } catch (err: any) {
      setMessage({ type: "error", text: "❌ Rebuild エラー: " + err.message });
    } finally {
      setLoading(false);
    }
  };

  return {
    players, loading, setLoading, saving, setSaving, flashingPlayerIds, triggerRowFlash, integrityData,
    fetchPlayers, checkIntegrity, handleInputChange, handleInputSave, handleBlurSave, lastChange, undoLastChange, handleDeactivateAll, handleAddFestivalAttendance, handleRebuildMmr,
  };
}
