import { useState } from "react";
import { fetchWithTimeout, initialMmrsFor, isValidRiotId } from "./adminUtils";
import type { AdminMessage } from "./useAdminRoster";

export interface RiotSyncError { id: number; name: string; ign: string; error: string }

/**
 * Discordメンバー同期（確認モーダル→実行。続けて新規・未同期プレイヤーの Riot API 同期を5人ずつ分割で実行）、
 * Riot ID エラーの個別修正。
 * 2026-10-07: app/ktm-admin/page.tsx から分離（処理は分離前と同じ）。
 */
export function useRosterSync({ players, fetchPlayers, checkIntegrity, setMessage, triggerRowFlash }: {
  players: any[];
  fetchPlayers: () => void;
  checkIntegrity: () => void;
  setMessage: (m: AdminMessage) => void;
  triggerRowFlash: (uid: string | number) => void;
}) {
  const [syncingDiscord, setSyncingDiscord] = useState(false);
  const [syncingMaintenance, setSyncingMaintenance] = useState(false);
  const [syncData, setSyncData] = useState<any>(null);
  const [riotSyncErrors, setRiotSyncErrors] = useState<RiotSyncError[]>([]);
  const [reSyncingPlayerId, setReSyncingPlayerId] = useState<number | null>(null);

  const parseRiotErrors = (errors: string[]) => {
    if (!errors || errors.length === 0) {
      setRiotSyncErrors([]);
      return;
    }
    const parsed: RiotSyncError[] = [];
    errors.forEach(errStr => {
      const match = errStr.match(/^\[(.*?)\]\s*(.*)$/);
      if (!match) return;
      const errorIgn = match[1];
      const errorMsg = match[2];
      if (errorIgn === 'SYSTEM') return;
      const targetPlayer = players.find(p => p.ign === errorIgn || p.name === errorIgn || p.ign?.startsWith(errorIgn));
      if (targetPlayer && !parsed.some(p => p.id === targetPlayer.id)) {
        parsed.push({ id: targetPlayer.id, name: targetPlayer.name, ign: targetPlayer.ign || errorIgn, error: errorMsg });
      }
    });
    setRiotSyncErrors(parsed);
  };

  const runRiotSyncInChunks = async (
    playerIds: number[],
    onProgress: (msg: string) => void,
    options?: { rankOnly?: boolean }
  ) => {
    const chunkSize = options?.rankOnly ? 8 : 5;
    const allErrors: string[] = [];
    const allPromotions: Array<{ name: string; oldRank: string; newRank: string; ign?: string }> = [];
    let totalUpdated = 0;

    for (let i = 0; i < playerIds.length; i += chunkSize) {
      const chunk = playerIds.slice(i, i + chunkSize);
      const currentCount = Math.min(i + chunk.length, playerIds.length);
      onProgress(`Riot APIから最新情報を同期中 (${currentCount}/${playerIds.length}人)...`);

      const res = await fetchWithTimeout('/api/admin/riot-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerIds: chunk, rankOnly: options?.rankOnly }),
        timeout: 25000 // タイムアウト安全マージン
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Riot同期処理に失敗しました');
      if (data.promotions && Array.isArray(data.promotions)) allPromotions.push(...data.promotions);
      if (data.errors && data.errors.length > 0) allErrors.push(...data.errors);
      totalUpdated += chunk.length;
    }

    return {
      message: `${totalUpdated} 人のプレイヤーのRiot情報を同期しました。`,
      errors: allErrors,
      promotions: allPromotions
    };
  };

  const handleResolveRiotError = async (playerId: number, newIgn: string) => {
    setReSyncingPlayerId(playerId);
    try {
      // ign は管理者専用カラム(RLS)のため、直接更新ではなくサーバーAPI経由で保存する。
      const saveRes = await fetchWithTimeout('/api/admin/players/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates: [{ id: playerId, ign: newIgn }] }),
        timeout: 10000,
      });
      if (!saveRes.ok) {
        const d = await saveRes.json().catch(() => ({}));
        throw new Error(`Riot IDの保存に失敗: ${d.error || saveRes.status}`);
      }

      const res = await fetchWithTimeout('/api/admin/riot-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerIds: [playerId] }),
        timeout: 10000 // 1人分の同期なので10秒タイムアウト
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '個別同期処理に失敗しました');

      if (data.errors && data.errors.length > 0) {
        const match = data.errors[0].match(/^\[(.*?)\]\s*(.*)$/);
        const errMsg = match ? match[2] : '同期エラー';
        setRiotSyncErrors(prev => prev.map(p => p.id === playerId ? { ...p, ign: newIgn, error: errMsg } : p));
        setMessage({ type: "error", text: `⚠️ 登録情報は保存されましたが、Riot APIでの同期はまだ失敗します: ${errMsg}` });
      } else {
        setRiotSyncErrors(prev => prev.filter(p => p.id !== playerId));
        setMessage({ type: "success", text: `✅ Riot IDを [${newIgn}] に更新し、同期が正常に完了しました！` });
        // ★ 2026-10-07: 以前は String(playerId) を渡しており、行の判定（数値の p.id）と一致せず光らなかった
        triggerRowFlash(playerId);
        // #28: ランク更新後の自動Rebuild（ズレ防止）
        try { await fetchWithTimeout('/api/mmr/rebuild', { method: 'POST', timeout: 30000 }); } catch (e) { console.warn('自動Rebuild失敗:', e); }
      }
      fetchPlayers();
    } catch (err: any) {
      setMessage({ type: "error", text: "❌ エラー解消失敗: " + err.message });
    } finally {
      setReSyncingPlayerId(null);
    }
  };

  // 一括オート同期（handleAutoSyncAll）と全員のRiot同期（handleRiotSync）は、ボタンが 2026-07-22（cd92e25f）に
  // 画面から外れて呼ばれていなかったため 2026-10-07 の分割で削除。Riot同期は「Discord & Riot同期」の実行時に
  // 新規・未同期プレイヤーを対象に続けて行われる（executeSync）。

  const handleSyncCheck = async () => {
    setSyncingDiscord(true);
    setMessage({ type: "", text: "" });
    try {
      const res = await fetchWithTimeout('/api/discord/members', { timeout: 15000 });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Discordメンバーの取得に失敗しました');
      setSyncData(data);
    } catch (err: any) {
      const isAbort = err.name === 'AbortError';
      setMessage({
        type: "error",
        text: isAbort
          ? "❌ 同期確認タイムアウト: Discord APIの応答がありません。しばらく時間をおいて再試行してください。"
          : "❌ Discord同期エラー: " + err.message
      });
    } finally {
      setSyncingDiscord(false); // モーダルを開いたらローディングを解除
    }
  };

  const executeSync = async () => {
    if (!syncData) return;

    // バリデーション: 新規追加メンバーのRiot ID(Name#TAG)が正しい形式かチェック
    const invalidPlayer = syncData.toAdd.find((p: any) => !isValidRiotId(p.ign));
    if (invalidPlayer) {
      setMessage({ type: "error", text: `❌ バリデーションエラー: [${invalidPlayer.name}] のRiot ID (Name#TAG) を正しく入力してください（例: サモナー名#JP1）。` });
      return;
    }

    // 削除（名簿からの完全消去・個別案内チャンネル削除）を含む場合は、プレビューに加えて確認ダイアログでも対象人数を示す
    const deleteCount = syncData.toDeactivate?.length || 0;
    const channelDeleteCount = syncData.channelsToDelete?.length || 0;
    if ((deleteCount > 0 || channelDeleteCount > 0) && !confirm(
      `【削除を含む同期の実行】\n名簿から完全消去されるメンバー: ${deleteCount}名\n削除される個別案内チャンネル: ${channelDeleteCount}件\n（新規追加: ${syncData.toAdd.length}名）\n\nこの内容で同期を実行しますか？`
    )) return;

    setSyncingDiscord(true);
    setMessage({ type: "", text: "" });
    try {
      // 1. 新規追加メンバーのMMRをフロント側で自動計算してマージする
      const processedAdd = syncData.toAdd.map((p: any) => {
        const highest_rank = p.highest_rank || "UNRANKED";
        const prefs = p.role_preferences || { primary: "ALL", secondary: "-", ignore_role: "-" };
        return { ...p, highest_rank, role_preferences: prefs, ...initialMmrsFor(highest_rank, prefs), is_active: false };
      });

      // 2. Discord同期 POST の実行
      const res = await fetchWithTimeout('/api/discord/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          add: processedAdd, deactivate: syncData.toDeactivate, update_metadata: syncData.activeSync,
          delete_channels: (syncData.channelsToDelete || []).map((c: any) => c.channelId),
        }),
        timeout: 25000 // POST は少し長めに25秒タイムアウト
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '同期処理に失敗しました');
      const requestedChannels = (syncData.channelsToDelete || []).length;
      const channelNote = (requestedChannels > 0
        ? `\n退出者の個別案内チャンネル: ${data.channelsDeleted ?? 0}件を削除（予定${requestedChannels}件。戻ってきた人・確認できなかったものは残しています）`
        : '')
        + (data.channelsRenamed > 0 || data.channelsRenameRemaining > 0
          ? `\n個別案内チャンネル名を今の名前に変更: ${data.channelsRenamed ?? 0}件${data.channelsRenameRemaining > 0 ? `（残り${data.channelsRenameRemaining}件は次回の同期で）` : ''}`
          : '');

      // 3. 複合機能：Riot同期も自動で連続実行（新規追加・Riot情報未取得プレイヤーのみに絞り、タイムアウトを防止）
      const addedDiscordIds = syncData.toAdd.map((p: any) => p.discord_id).filter(Boolean);
      const latestPlayersRes = await fetch('/api/admin/players/list', { credentials: 'include' });
      const { players: latestPlayers } = await latestPlayersRes.json();
      const targetPlayerIds = (latestPlayers || [])
        .filter((p: any) => addedDiscordIds.includes(p.discord_id) || !p.puuid)
        .map((p: any) => p.id)
        .filter(Boolean);

      let riotErrors: string[] = [];
      if (targetPlayerIds.length > 0) {
        setMessage({ type: "success", text: `✅ Discord同期が完了しました。続けて新規・未同期プレイヤー (${targetPlayerIds.length}名) のRiot情報の同期を開始します...` });
        const resData = await runRiotSyncInChunks(targetPlayerIds, (msg) => setMessage({ type: "info", text: msg }));
        riotErrors = resData.errors || [];
      } else {
        setMessage({ type: "success", text: "✅ Discord同期が完了しました。Riot API同期が必要な新規・未同期プレイヤーはいません。" });
      }

      // 新規プレイヤーが追加された場合は初期MMR計算値を反映するため自動Rebuildを実行
      let rebuildSuccess = false;
      if (addedDiscordIds.length > 0 || (syncData.toAdd && syncData.toAdd.length > 0)) {
        setMessage({ type: "info", text: "⚡ 新規プレイヤーの初期MMR計算値を反映するため、自動Rebuildを実行中..." });
        try {
          const rbRes = await fetchWithTimeout('/api/mmr/rebuild', { method: 'POST', timeout: 60000 });
          if (rbRes.ok) {
            rebuildSuccess = true;
          }
        } catch (rbErr) {
          console.warn('Discord同期後の自動Rebuild失敗:', rbErr);
        }
      }

      const rebuildNote = rebuildSuccess
        ? '\n⚡ 新規プレイヤーの初期MMR計算値も自動Rebuildにより正常に反映されました。'
        : (addedDiscordIds.length > 0 ? '\n（※自動Rebuildに失敗した場合は、名簿上部の「🔄 Rebuild」を手動実行してください）' : '');

      if (riotErrors.length > 0) {
        const errorDetails = riotErrors.slice(0, 10).join('\n') + (riotErrors.length > 10 ? `\n...他 ${riotErrors.length - 10} 件` : '');
        setMessage({
          type: "success",
          text: `✅ Discord & Riot情報の同期が完了しました（※Riot APIで一部エラーあり: ${riotErrors.length}件）。${channelNote}${rebuildNote}\n\n【エラー詳細（サモナー名不一致など）】\n${errorDetails}`
        });
        parseRiotErrors(riotErrors);
      } else {
        setMessage({
          type: "success",
          text: `✅ Discord & Riot情報の同期がすべて正常に完了しました！${channelNote}${rebuildNote}`
        });
        setRiotSyncErrors([]);
      }

      setSyncData(null);
      fetchPlayers();
      checkIntegrity();
    } catch (err: any) {
      setMessage({ type: "error", text: "❌ 同期実行エラー: " + err.message });
    } finally {
      setSyncingDiscord(false);
    }
  };

  /**
   * ⚡ 全員メンテ:
   * 1. 全プレイヤーの最新SoloQランクをRiot APIから一括取得し、最高ランク(higherRank)を更新
   * 2. Discordのランクロールを最新ランクへ付与・剥奪
   * 3. Discordの参加歴ロール（常連/ライト/初参加等）（初中級交流ロールは 2026-10-20 に廃止）を一括同期
   * 4. 昇格検知時は初期MMRを自動再計算
   */
  const handleSyncAllMaintenance = async () => {
    if (syncingMaintenance || syncingDiscord) return;
    if (!confirm(`【⚡ 全員メンテの実行】\n対象は名簿の全${players.length}名です。最新SoloQランク（Riot API）を取得し、最高ランクの更新・Discordランクロールおよび参加歴ロール（常連/ライト/初参加等）を一括同期します。\n\n実行しますか？（所要時間: 約15〜20秒）`)) return;

    setSyncingMaintenance(true);
    setMessage({ type: "info", text: "⚡ 全員メンテ開始: プレイヤー名簿を確認中..." });

    try {
      // 1. 最新の全プレイヤーIDを取得
      const listRes = await fetchWithTimeout('/api/admin/players/list', { timeout: 15000 });
      if (!listRes.ok) throw new Error('名簿データの取得に失敗しました');
      const { players: allPlayers } = await listRes.json();
      const targetPlayerIds = (allPlayers || [])
        .map((p: any) => p.id)
        .filter((id: any) => typeof id === 'number');

      if (targetPlayerIds.length === 0) {
        setMessage({ type: "info", text: "同期対象のプレイヤーが見つかりませんでした。" });
        return;
      }

      // 2. Riot最新ランクの同期 (高速軽量モード: 1人1通信)
      const riotRes = await runRiotSyncInChunks(
        targetPlayerIds,
        (msg) => setMessage({ type: "info", text: `⚡ 全員メンテ中: ${msg}` }),
        { rankOnly: true }
      );

      // 3. Discordロール（参加歴）の一括同期
      setMessage({ type: "info", text: "⚡ 全員メンテ中: Discordの参加歴ロールを一括同期中..." });
      let roleSyncMsg = '';
      try {
        const roleSyncRes = await fetchWithTimeout('/api/discord/role-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'sync_all' }),
          timeout: 30000,
        });
        if (roleSyncRes.ok) {
          const roleData = await roleSyncRes.json();
          roleSyncMsg = `（Discordロール更新: ${roleData.summary?.updatedCount ?? 0}名）`;
        }
      } catch (roleErr: any) {
        console.warn('Discordロール一括同期エラー（続行）:', roleErr?.message);
      }



      const promoSummary = riotRes.promotions && riotRes.promotions.length > 0
        ? `\n🎉 最高ランク昇格 (${riotRes.promotions.length}名): ` + riotRes.promotions.map((p: any) => `${p.name} (${p.oldRank} ➔ ${p.newRank})`).join(', ')
        : '\n（最高ランクの昇格者なし）';

      setMessage({
        type: "success",
        text: `✅ 全員メンテが完了しました！\n全${targetPlayerIds.length}名のRiotランク＆Discordロールを最新化しました。${roleSyncMsg}${promoSummary}`
      });

      fetchPlayers();
      checkIntegrity();
    } catch (err: any) {
      setMessage({ type: "error", text: "❌ 全員メンテ実行エラー: " + err.message });
    } finally {
      setSyncingMaintenance(false);
    }
  };

  /** 通信が詰まってローディング表示が終わらない時の強制解除 */
  const resetSyncFlags = () => {
    setSyncingDiscord(false);
    setSyncingMaintenance(false);
  };

  /** プレイヤー単体の即時Riot同期 (3-C) */
  const syncSinglePlayer = async (playerId: number, playerName?: string) => {
    setReSyncingPlayerId(playerId);
    try {
      const res = await fetchWithTimeout('/api/admin/riot-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerIds: [playerId] }),
        timeout: 15000,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '単体同期処理に失敗しました');

      if (data.errors && data.errors.length > 0) {
        const match = data.errors[0].match(/^\[(.*?)\]\s*(.*)$/);
        const errMsg = match ? match[2] : data.errors[0];
        setMessage({ type: "error", text: `⚠️ [${playerName || playerId}] のRiot同期エラー: ${errMsg}` });
      } else {
        const promo = data.promotions && data.promotions.length > 0 ? data.promotions[0] : null;
        const promoText = promo ? `（🎉 ランク昇格: ${promo.oldRank} ➔ ${promo.newRank}）` : '';
        setMessage({ type: "success", text: `✅ [${playerName || 'プレイヤー'}] のRiot最新情報を同期しました！${promoText}` });
        triggerRowFlash(playerId);
        // MMR自動Rebuild
        try { await fetchWithTimeout('/api/mmr/rebuild', { method: 'POST', timeout: 30000 }); } catch (e) { console.warn('自動Rebuild失敗:', e); }
      }
      fetchPlayers();
      checkIntegrity();
    } catch (err: any) {
      setMessage({ type: "error", text: `❌ 単体同期エラー: ${err.message}` });
    } finally {
      setReSyncingPlayerId(null);
    }
  };

  const cancelSyncPreview = () => { setSyncData(null); setSyncingDiscord(false); };

  return {
    syncingDiscord, syncingMaintenance, syncData, setSyncData, riotSyncErrors, setRiotSyncErrors, reSyncingPlayerId,
    handleResolveRiotError, handleSyncCheck, executeSync, resetSyncFlags, cancelSyncPreview, handleSyncAllMaintenance,
    syncSinglePlayer,
  };
}
