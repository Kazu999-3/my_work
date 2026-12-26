'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Target, Sparkles, RefreshCw, Layers, CheckCircle2, AlertCircle, Compass, ChevronDown, ChevronUp } from 'lucide-react';

interface ChampionItem {
  id: string;
  name: string;
  jpName: string;
  roles: string[];
  articleCount: number;
  hasPendingQueue?: boolean;
}

const ROLE_ITEMS = [
  { key: 'ALL', label: '全ロール' },
  { key: 'TOP', label: 'TOP' },
  { key: 'MID', label: 'MID' },
  { key: 'BOT', label: 'ADC (BOT)' },
  { key: 'SUP', label: 'SUP' },
  { key: 'JG', label: 'JG' },
] as const;
type RoleKey = typeof ROLE_ITEMS[number]['key'];

// 生のエラーメッセージを、対処方法付きの利用者向け文言に変換する（技術詳細は末尾に併記）
function userErrorMessage(raw: unknown, action: string): string {
  const detail = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : '';
  const hint = /ログイン|401|unauthorized/i.test(detail)
    ? 'ログインし直してから、もう一度お試しください。'
    : /failed to fetch|network|通信|timeout|timed out/i.test(detail)
      ? '通信環境を確認して、もう一度お試しください。'
      : '時間をおいてもう一度お試しください。繰り返す場合は、PC側の解析プログラムが起動しているか確認してください。';
  // サーバー側で用意された日本語メッセージはそのまま活かし、対処方法だけ添える
  if (/[ぁ-んァ-ヶ一-龠]/.test(detail)) return `${detail.replace(/。$/, '')}。${hint}`;
  return `${action}できませんでした。${hint}${detail ? `（詳細: ${detail}）` : ''}`;
}

export default function ChampionScoutPanel() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    totalChampions: number;
    zeroCount: number;
    lowCount: number;
    roleStats: Record<string, { total: number; zero: number }>;
    zeroArticles: ChampionItem[];
    lowArticles: ChampionItem[];
  } | null>(null);

  const [activeRole, setActiveRole] = useState<RoleKey>('ALL');
  const [expanded, setExpanded] = useState(false);
  const [scoutingChamp, setScoutingChamp] = useState<string | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  // SPEC 66 #27: 失敗は自動で消さず「閉じる」まで残す。成功だけ一定時間で消す。
  const messageTimerRef = useRef<number | null>(null);
  const showMsg = (text: string, ok: boolean) => {
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    messageTimerRef.current = null;
    setMessage({ text, ok });
    if (ok) {
      messageTimerRef.current = window.setTimeout(() => setMessage(null), 6000);
    }
  };
  const closeMessage = () => {
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    messageTimerRef.current = null;
    setMessage(null);
  };

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/youtube/scout-champion');
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'データの取得に失敗しました');
      setData(json);
    } catch (e: any) {
      showMsg(userErrorMessage(e, '未開拓チャンピオン一覧の取得'), false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // 個別チャンピオンの動画補給
  const handleScout = async (champ: ChampionItem) => {
    setScoutingChamp(champ.id);
    setMessage(null);
    try {
      const res = await fetch('/api/youtube/scout-champion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ championId: champ.id, limit: 2 }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || json.message || '解説動画の検索に失敗しました');

      showMsg(
        `🎯 【${champ.jpName}】の解説動画を ${json.addedCount} 本、優先度: 低で解析待ちリスト（キュー）に追加しました！`,
        true
      );
      fetchData();
    } catch (e: any) {
      showMsg(userErrorMessage(e, '解説動画の検索と解析待ちへの追加'), false);
    } finally {
      setScoutingChamp(null);
    }
  };

  const filteredChamps = (data?.zeroArticles || []).filter((c) => {
    if (activeRole === 'ALL') return true;
    return c.roles.includes(activeRole);
  });

  // 一括補給（SPEC 69-230: 本数・優先度を明記し、実行前に確認を挟む）
  // 実態: 未開拓（記事0本）のうち最大3体 × 1体あたり最大2本、優先度は既定の「低」
  const batchTargetCount = Math.min(3, filteredChamps.length);
  const handleBatchScout = async () => {
    const roleLabel = ROLE_ITEMS.find((r) => r.key === activeRole)?.label ?? activeRole;
    if (
      !confirm(
        `未開拓チャンピオン（${roleLabel}）のうち最大${batchTargetCount}体分の解説動画をまとめて探して、解析待ちリスト（キュー）に追加しますか？\n` +
          `・1体あたり最大2本、合計で最大${batchTargetCount * 2}本の解析待ちが増えます\n` +
          '・優先度: 低（通常の解析待ちより後に処理されます）\n' +
          '・登録済みの動画は飛ばすため、実際に増える本数はこれより少ない場合があります'
      )
    ) {
      return;
    }
    setBatchLoading(true);
    setMessage(null);
    try {
      const res = await fetch('/api/youtube/scout-champion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'batch', role: activeRole === 'ALL' ? undefined : activeRole }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || json.message || '解説動画の一括検索に失敗しました');

      showMsg(`🚀 ${json.message}`, true);
      fetchData();
    } catch (e: any) {
      showMsg(userErrorMessage(e, '解説動画の一括検索と解析待ちへの追加'), false);
    } finally {
      setBatchLoading(false);
    }
  };

  return (
    <div className="bg-gradient-to-r from-amber-950/30 via-zinc-900 to-zinc-950 border border-amber-500/30 rounded-2xl p-4 sm:p-5 shadow-xl relative overflow-hidden">
      {/* ヘッダー */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-500/20 pb-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
            <Target size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-black px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/40">
                🎯 その場で動画を追加
              </span>
              <h3 className="text-sm sm:text-base font-black text-zinc-100">
                未開拓チャンピオンの動画探し
              </h3>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              記事が0本のチャンピオンを自動で見つけ、上位帯の実戦・解説動画をワンクリックで解析待ちリスト（キュー）へ追加します。
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <button
            onClick={fetchData}
            disabled={loading}
            className="p-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 transition min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
            title="最新状況を再取得"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            onClick={() => setExpanded(!expanded)}
            className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-sm font-bold transition cursor-pointer min-h-[44px]"
          >
            <span>{expanded ? 'パネルを閉じる' : '未開拓チャンプを展開'}</span>
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {/* 統計バッジ */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 mt-3.5">
        <div className="bg-zinc-900/90 border border-zinc-800 rounded-xl p-4.5 flex items-center justify-between">
          <div>
            <div className="text-xs text-zinc-400 font-bold">記事0本 (未開拓)</div>
            <div className="text-base font-black text-amber-400">
              {data ? `${data.zeroCount}体` : '...'}
            </div>
          </div>
          <AlertCircle size={16} className="text-amber-500/60" />
        </div>

        {ROLE_ITEMS.filter((r) => r.key !== 'ALL').map((role) => {
          const stats = data?.roleStats?.[role.key];
          return (
            <div
              key={role.key}
              className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-4.5 flex items-center justify-between"
            >
              <div>
                <div className="text-xs text-zinc-400 font-bold">{role.label} 未開拓</div>
                <div className="text-sm font-black text-zinc-200">
                  {stats ? `${stats.zero}体 / ${stats.total}体` : '...'}
                </div>
              </div>
              <Compass size={14} className="text-zinc-500" />
            </div>
          );
        })}
      </div>
      <div className="text-xs text-zinc-500 mt-1.5 px-0.5">
        ※複数レーンを兼任するチャンピオンが含まれるため、ロール別未開拓の合計は、重複を除いた全体の未開拓総数と異なります。
      </div>

      {/* メッセージトースト */}
      {message && (
        <div
          className={`mt-3 p-4 rounded-xl text-sm font-bold flex items-center gap-2 border ${
            message.ok
              ? 'bg-emerald-950/40 text-emerald-300 border-emerald-500/40'
              : 'bg-rose-950/40 text-rose-300 border-rose-500/40'
          }`}
        >
          {message.ok ? <CheckCircle2 size={15} className="shrink-0" /> : <AlertCircle size={15} className="shrink-0" />}
          <span className="break-words">{message.text}</span>
          <button type="button" onClick={closeMessage} aria-label="通知を閉じる" className="ml-auto shrink-0 px-2 py-1 rounded-lg border border-current/30 text-xs font-bold opacity-80 hover:opacity-100 cursor-pointer">閉じる</button>
        </div>
      )}

      {/* 展開時の中身 */}
      {expanded && (
        <div className="mt-4 pt-3 border-t border-zinc-800/80 space-y-3">
          {/* フィルター＆一括補給バー */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
              {ROLE_ITEMS.map((role) => (
                <button
                  key={role.key}
                  onClick={() => setActiveRole(role.key)}
                  className={`px-3 py-2.5 rounded-lg text-sm font-bold transition cursor-pointer shrink-0 ${
                    activeRole === role.key
                      ? 'bg-amber-500 text-zinc-950 font-black shadow-sm'
                      : 'bg-zinc-800 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
                  } min-h-[44px] inline-flex items-center justify-center`}
                >
                  {role.label} {role.key !== 'ALL' && data?.roleStats?.[role.key] ? `(${data.roleStats[role.key].zero})` : ''}
                </button>
              ))}
            </div>

            <button
              onClick={handleBatchScout}
              disabled={batchLoading || filteredChamps.length === 0}
              className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-zinc-950 font-black text-sm shadow-md transition disabled:opacity-50 cursor-pointer shrink-0 min-h-[44px]"
              title="選択中のロールから未開拓チャンプ最大3体分の解説動画を一括検索して、優先度: 低で解析待ちリスト（キュー）に追加"
            >
              <Sparkles size={13} className={batchLoading ? 'animate-spin' : ''} />
              <span>{batchLoading ? '動画を探し中...' : `⚡ ${activeRole} 未開拓最大${batchTargetCount}体分をまとめて追加（最大${batchTargetCount * 2}本・優先度: 低）`}</span>
            </button>
          </div>
          <p className="text-xs text-zinc-400">
            {batchTargetCount === 0
              ? '一括追加の対象（未開拓チャンピオン）は現在ありません。'
              : <>一括追加の内容: 未開拓（記事0本）のうち最大{batchTargetCount}体（どのチャンピオンかは自動で選ばれます）について、1体あたり最大2本・合計最大{batchTargetCount * 2}本を
            <b className="text-zinc-200">優先度: 低</b>で解析待ちリスト（キュー）へ追加します。登録済みの動画は飛ばすため、実際に増える本数はこれより少ない場合があります。押すと実行前に確認が出ます。</>}
          </p>

          {/* チャンピオン一覧グリッド */}
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2 max-h-72 overflow-y-auto pr-1">
            {filteredChamps.map((champ) => {
              const isBusy = scoutingChamp === champ.id;
              return (
                <div
                  key={champ.id}
                  className="bg-zinc-900 border border-zinc-800 hover:border-amber-500/40 rounded-xl p-2 flex flex-col justify-between transition group"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-sm font-black text-zinc-200 truncate" title={champ.jpName}>
                      {champ.jpName}
                    </span>
                    <span className="text-xs font-mono text-zinc-500 uppercase">
                      {champ.roles[0] || ''}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-1">
                    <span className="text-xs text-zinc-500 font-mono">
                      {champ.hasPendingQueue ? '⏳ 解析待ちあり' : '記事 0本'}
                    </span>

                    <button
                      onClick={() => handleScout(champ)}
                      disabled={isBusy || batchLoading}
                      className="px-3 py-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-xs font-bold transition disabled:opacity-50 cursor-pointer flex items-center gap-1 min-h-[44px]"
                      title="このチャンピオンの解説動画をYouTubeから最大2本検索して、優先度: 低で解析待ちリスト（キュー）へ追加"
                    >
                      {isBusy ? <RefreshCw size={10} className="animate-spin" /> : <span>動画を追加 +</span>}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
