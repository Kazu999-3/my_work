'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { X, Search, Check, Save, ShieldAlert, Sparkles } from 'lucide-react';
import { getChampIcon } from '@/lib/ddragonClient';

interface ChampionInfo {
  id: string;
  name: string;
  jpName: string;
  roles: string[];
}

interface LaneMaintenanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  champions: ChampionInfo[];
  focusedChampionId?: string;
  currentCustomRoles: Record<string, string[]>;
  onRolesSaved: (newRoles: Record<string, string[]>) => void;
}

const AVAILABLE_ROLES = ['TOP', 'JG', 'MID', 'ADC', 'SUP'] as const;

export default function LaneMaintenanceModal({
  isOpen,
  onClose,
  champions,
  focusedChampionId,
  currentCustomRoles,
  onRolesSaved,
}: LaneMaintenanceModalProps) {
  const [search, setSearch] = useState('');
  const [filterRole, setFilterRole] = useState<string>('ALL');
  const [localRoles, setLocalRoles] = useState<Record<string, string[]>>({});
  const [initialRoles, setInitialRoles] = useState<Record<string, string[]>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 初期化
  useEffect(() => {
    if (isOpen) {
      const initialMap: Record<string, string[]> = {};
      for (const c of champions) {
        initialMap[c.id] = currentCustomRoles[c.id] || c.roles || ['TOP'];
      }
      setLocalRoles(initialMap);
      setInitialRoles(initialMap);
      setSaveSuccess(false);
      setErrorMsg(null);
      if (focusedChampionId) {
        setSearch(focusedChampionId);
      } else {
        setSearch('');
      }
    }
  }, [isOpen, champions, currentCustomRoles, focusedChampionId]);

  // ロールトグル
  const toggleRole = (champId: string, role: string) => {
    const current = localRoles[champId] || [];
    let updated: string[];
    if (current.includes(role)) {
      // 既に存在する場合は削除（ただし最低1つは維持）
      if (current.length === 1) return;
      updated = current.filter((r) => r !== role);
    } else {
      // 追加
      updated = [...current, role];
    }
    setLocalRoles((prev) => ({
      ...prev,
      [champId]: updated,
    }));
  };

  // メインロール（先頭）切り替え
  const setPrimaryRole = (champId: string, role: string) => {
    const current = localRoles[champId] || [];
    const without = current.filter((r) => r !== role);
    setLocalRoles((prev) => ({
      ...prev,
      [champId]: [role, ...without],
    }));
  };

  // フィルタリング
  const filteredChamps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return champions.filter((c) => {
      const matchSearch =
        !q ||
        c.id.toLowerCase().includes(q) ||
        c.jpName.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q);

      const champRoles = localRoles[c.id] || c.roles || [];
      const matchRole =
        filterRole === 'ALL' ||
        (filterRole === 'ADC'
          ? champRoles.includes('ADC') || champRoles.includes('BOT')
          : champRoles.includes(filterRole));

      return matchSearch && matchRole;
    });
  }, [champions, search, filterRole, localRoles]);

  // 未保存判定: 開いた時点の所属（順序＝メイン判定を含む）と違うか
  const isDirty = useMemo(() => {
    const ids = Object.keys(initialRoles);
    if (ids.length !== Object.keys(localRoles).length) return true;
    return ids.some((id) => (localRoles[id] || []).join(',') !== (initialRoles[id] || []).join(','));
  }, [localRoles, initialRoles]);

  // 閉じる（未保存の変更がある場合は警告して確認する）
  const handleClose = () => {
    if (isSaving) return;
    if (!saveSuccess && isDirty) {
      const ok = confirm(
        'レーン所属の変更はまだ保存されていません。\nこのまま閉じると変更は破棄されます。閉じますか？\n（保存する場合は「キャンセル」を押して「設定を保存する」を押してください）'
      );
      if (!ok) return;
    }
    onClose();
  };

  // 保存処理
  const handleSave = async () => {
    setIsSaving(true);
    setErrorMsg(null);
    try {
      // 変更があった差分または全体を送信
      const res = await fetch('/api/champions/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bulk: localRoles }),
      });
      const data = await res.json();
      if (data.success) {
        onRolesSaved(localRoles);
        setSaveSuccess(true);
        setTimeout(() => {
          setSaveSuccess(false);
          onClose();
        }, 800);
      } else {
        setErrorMsg('保存に失敗しました。時間をおいて、もう一度お試しください。');
      }
    } catch {
      setErrorMsg('保存中に通信エラーが発生しました。接続を確認して、もう一度お試しください。');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#121216] border border-zinc-800 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* ヘッダー */}
        <div className="flex items-center justify-between gap-2 p-4 border-b border-zinc-800 bg-[#16161c]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30 shrink-0">
              <Sparkles size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-zinc-100 flex items-center gap-2">
                {errorMsg && (
                  <span className="text-xs font-bold text-rose-300 bg-rose-950/60 border border-rose-500/40 px-2.5 py-1 rounded-lg">
                    ⚠️ {errorMsg}
                  </span>
                )}
                <span>🛠️ チャンピオン・レーン所属メンテナンス</span>
              </h2>
              <p className="text-xs text-zinc-400">
                各チャンピオンの所属レーン（TOP / JG / MID / ADC / SUP）を編集できます。変更は「設定を保存する」を押すと反映されます。所属は最低1レーン必要です。
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            aria-label="閉じる"
            className="p-2 rounded-xl text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* コントロールバー */}
        <div className="p-3 border-b border-zinc-800/80 bg-zinc-950/60 flex flex-col sm:flex-row items-center justify-between gap-2.5">
          {/* 検索入力 */}
          <div className="relative w-full sm:w-72">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              placeholder="チャンピオン検索 (例: Lee, アートロックス)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-9 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-sm text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-amber-500/60 transition"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                aria-label="検索をクリア"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-zinc-500 hover:text-zinc-300 cursor-pointer"
              >
                <X size={16} />
              </button>
            )}
          </div>

          {/* ロール絞り込みタブ */}
          <div className="flex items-center gap-1 overflow-x-auto w-full sm:w-auto p-1 bg-zinc-900 rounded-xl border border-zinc-800">
            {['ALL', 'TOP', 'JG', 'MID', 'ADC', 'SUP'].map((r) => (
              <button
                key={r}
                onClick={() => setFilterRole(r)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer shrink-0 ${
                  filterRole === r
                    ? 'bg-amber-500 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          <div className="text-xs text-zinc-400 font-mono shrink-0">
            {filteredChamps.length} 体表示中
          </div>
        </div>

        {/* リストエリア */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2">
          {filteredChamps.length === 0 ? (
            <div className="py-12 text-center text-zinc-500 text-xs">
              該当するチャンピオンが見つかりません。
            </div>
          ) : (
            filteredChamps.map((c) => {
              const roles = localRoles[c.id] || ['TOP'];
              const primary = roles[0] || 'TOP';
              const imgUrl = getChampIcon(c.id);

              return (
                <div
                  key={c.id}
                  className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800/80 hover:border-zinc-700 transition"
                >
                  {/* アイコン ＆ チャンピオン名 */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl overflow-hidden border border-zinc-700 shrink-0">
                      <img src={imgUrl} alt={c.jpName} className="w-full h-full object-cover" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-zinc-100 flex items-center gap-1.5 min-w-0">
                        <span className="truncate">{c.jpName}</span>
                        <span className="text-[11px] text-zinc-500 font-mono shrink-0">({c.id})</span>
                      </div>
                      <div className="text-[11px] text-amber-400/80 font-mono mt-0.5">
                        主レーン: <span className="font-bold underline">{primary}</span>
                        {roles.length > 1 && (
                          <span className="text-zinc-400 ml-1">
                            (サブ: {roles.slice(1).join(', ')})
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* レーントグルチップ群 */}
                  <div className="flex items-center gap-1.5 flex-wrap sm:justify-end">
                    {AVAILABLE_ROLES.map((r) => {
                      const isActive = roles.includes(r);
                      const isPrimary = primary === r;

                      return (
                        <div key={r} className="inline-flex items-center">
                          <button
                            onClick={() => toggleRole(c.id, r)}
                            aria-pressed={isActive}
                            className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer flex items-center gap-1 ${
                              isActive
                                ? isPrimary
                                  ? 'bg-amber-500 text-zinc-950 shadow-md ring-1 ring-amber-400'
                                  : 'bg-zinc-700 text-zinc-100 border border-zinc-600'
                                : 'bg-zinc-950 text-zinc-500 border border-zinc-800 hover:text-zinc-300'
                            }`}
                            title={
                              isActive
                                ? isPrimary
                                  ? roles.length === 1
                                    ? 'メインレーン（所属が1つだけのため解除できません）'
                                    : 'メインレーン（クリックで解除すると、次のレーンがメインになります）'
                                  : 'サブレーン（クリックで解除、「↑主」でメインレーンに変更）'
                                : `クリックして ${r} に追加`
                            }
                          >
                            <span>{r}</span>
                            {isPrimary && <span className="text-[11px] font-black">★</span>}
                          </button>
                          {isActive && !isPrimary && (
                            <button
                              onClick={() => setPrimaryRole(c.id, r)}
                              className="text-[11px] px-1.5 py-1.5 rounded-lg text-zinc-400 hover:text-amber-400 hover:bg-zinc-800 font-bold transition ml-0.5 cursor-pointer"
                              title="メインレーン（最優先）に変更"
                              aria-label={`${c.jpName}の${r}をメインレーンにする`}
                            >
                              ↑主
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* フッター */}
        <div className="p-3 sm:p-4 border-t border-zinc-800 bg-[#16161c] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-[11px] text-zinc-400 flex items-center gap-1.5 min-w-0">
            <ShieldAlert size={16} className="text-amber-400 shrink-0" />
            {isDirty ? (
              <span className="font-bold text-amber-400">
                ● 未保存の変更があります。「設定を保存する」を押すまで反映されません。
              </span>
            ) : (
              <span>★印が一覧カードの先頭バッジになります。「↑主」でメインレーンを入れ替えできます。変更は「設定を保存する」で保存されます。</span>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              onClick={handleClose}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 transition cursor-pointer"
            >
              閉じる
            </button>
            <button
              onClick={handleSave}
              disabled={isSaving}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer shadow-lg ${
                saveSuccess
                  ? 'bg-emerald-500 text-white'
                  : 'bg-amber-500 hover:bg-amber-400 text-zinc-950 shadow-amber-500/20'
              }`}
            >
              {saveSuccess ? (
                <>
                  <Check size={16} /> <span>保存完了！</span>
                </>
              ) : isSaving ? (
                <>
                  <div className="w-4 h-4 border-2 border-zinc-950 border-t-transparent rounded-full animate-spin" />
                  <span>保存中...</span>
                </>
              ) : (
                <>
                  <Save size={16} /> <span>設定を保存する</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
