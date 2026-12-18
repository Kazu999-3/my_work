'use client';

import React, { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { 
  Activity, CheckCircle2, AlertTriangle, RefreshCw, Search, ShieldCheck, 
  Sparkles, Filter, ExternalLink, ArrowLeft, Play, ShieldAlert, Award, Pencil, ChevronDown, ChevronUp
} from 'lucide-react';
import AdminNavHeader from '@/components/AdminNavHeader';
import ChampAvatar from '@/components/ChampAvatar';
import { getChampIcon } from '../../../lib/ddragonClient';

interface ChampHealth {
  champion: string;
  jpName?: string;
  patch: string;
  isOldPatch?: boolean;
  confidence: 'verified' | 'ai_generated' | 'stale';
  status: 'verified' | 'ai_generated' | 'stale';
  lastVerifiedAt: string | null;
  lastVerifiedBy: string | null;
  autoUpdatedAt: string | null;
  sourceSummary: string | null;
  updatedAt: string | null;
  hasContent: boolean;
  priorityScore: number;
}

type StatusFilter = 'ALL' | 'verified' | 'ai_generated' | 'stale';
const STATUS_FILTERS: StatusFilter[] = ['ALL', 'verified', 'ai_generated', 'stale'];

const DETAIL_FIELDS: { key: string; label: string }[] = [
  { key: 'strengths', label: '強み' },
  { key: 'weaknesses', label: '弱み' },
  { key: 'power_spikes', label: 'パワースパイク' },
  { key: 'build_runes', label: 'ビルド・ルーン' },
  { key: 'full_clear_time', label: 'フルクリア' },
  { key: 'counter_champions', label: 'カウンター' },
  { key: 'pick_recommendation', label: 'ピック推奨' },
  { key: 'strategy', label: '立ち回り' },
];

// 行を開いた時に、その場で辞典の中身を見せる（確認のために別ページへ行かなくて済むように）
function ChampDetailPanel({ champion }: { champion: string }) {
  const [fact, setFact] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setFact(null);
    setError(null);
    fetch(`/api/admin/dict-health/detail?champion=${encodeURIComponent(champion)}`)
      .then(async (r) => {
        const j = await r.json();
        if (cancelled) return;
        if (r.ok) setFact(j.fact);
        else setError(j.error || '取得に失敗しました');
      })
      .catch(() => {
        if (!cancelled) setError('通信エラーが発生しました');
      });
    return () => { cancelled = true; };
  }, [champion]);

  if (error) return <p className="text-xs text-rose-400">{error}</p>;
  if (!fact) return <p className="text-xs text-zinc-500">辞典の中身を読み込み中...</p>;

  const filled = DETAIL_FIELDS.filter((f) => String(fact[f.key] || '').trim());
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3 text-[11px] text-zinc-400">
        {fact.role && <span>ロール: {fact.role}</span>}
        {fact.jg_type && <span>タイプ: {fact.jg_type}</span>}
        {fact.updated_at && <span>最終更新: {new Date(fact.updated_at).toLocaleDateString('ja-JP')}</span>}
      </div>
      {filled.length === 0 ? (
        <p className="text-xs text-rose-400">⚠️ 中身が空です。「AI再リサーチ」か「編集」で埋めてください。</p>
      ) : (
        <dl className="grid md:grid-cols-2 gap-3">
          {filled.map((f) => (
            <div key={f.key} className={`p-3 rounded-lg bg-zinc-950 border border-zinc-800 ${f.key === 'strategy' ? 'md:col-span-2' : ''}`}>
              <dt className="text-[11px] font-bold text-amber-400 mb-1">{f.label}</dt>
              <dd className="text-xs text-zinc-200 whitespace-pre-wrap break-words max-h-60 overflow-y-auto">{String(fact[f.key])}</dd>
            </div>
          ))}
        </dl>
      )}
      {fact.source_summary && (
        <p className="text-[11px] text-zinc-500 whitespace-pre-wrap">出典: {fact.source_summary}</p>
      )}
    </div>
  );
}

function DictHealthDashboardContent() {
  const [data, setData] = useState<{
    currentPatch: string;
    totalCount: number;
    dbRawCount?: number;
    anomalies?: { champion: string; patch: string; hasStrengths: boolean }[];
    summary: { verified: number; aiGenerated: number; stale: number };
    priorityChampions?: ChampHealth[];
    champions: ChampHealth[];
  } | null>(null);

  const [loading, setLoading] = useState(true);
  // ?q=<チャンピオン> で開くと、そのチャンピオンに絞り込んだ状態で表示する（通知からの遷移用）
  // 絞り込み(?q= ?status=)と開いている行(?open=)はURLに残し、再読み込み・共有・通知からの遷移で同じ状態を開く
  const searchParams = useSearchParams();
  const router = useRouter();
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const initialStatus = searchParams.get('status') as StatusFilter | null;
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    initialStatus && STATUS_FILTERS.includes(initialStatus) ? initialStatus : 'ALL'
  );
  const [openChamp, setOpenChamp] = useState<string | null>(searchParams.get('open'));
  const [sortMode, setSortMode] = useState<'priority' | 'name'>('priority');
  const [selectedChamps, setSelectedChamps] = useState<string[]>([]);
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const params = new URLSearchParams();
    if (search) params.set('q', search);
    if (statusFilter !== 'ALL') params.set('status', statusFilter);
    if (openChamp) params.set('open', openChamp);
    const qs = params.toString();
    router.replace(qs ? `/admin/dict-health?${qs}` : '/admin/dict-health', { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, statusFilter, openChamp]);

  // 上位10体などから1体を開く: そのチャンピオンに絞り込んで中身を開き、一覧までスクロールする
  const focusChampion = (champion: string) => {
    setSearch(champion);
    setStatusFilter('ALL');
    setOpenChamp(champion);
    setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const fetchHealth = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await fetch('/api/admin/dict-health');
      if (res.ok) {
        const json = await res.json();
        setData(json);
      } else {
        showMessage('データの取得に失敗しました', 'error');
      }
    } catch {
      showMessage('通信エラーが発生しました', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
  }, []);

  const showMessage = (text: string, type: 'success' | 'error') => {
    setMessage({ text, type });
    setTimeout(() => setMessage(null), 4000);
  };

  const handleVerify = async (champion: string, action: 'verify' | 'unverify' | 'enqueue_update') => {
    const confirmMsg =
      action === 'verify'
        ? `${champion} の教本を「確認済み」にしますか？（優先更新対象から外れます）`
        : action === 'unverify'
        ? `${champion} の確認済みを「取消」しますか？（ステータスが未確認に戻ります）`
        : `${champion} のAI再リサーチキューを起票しますか？（解析タスクが1件追加されます）`;
    if (!confirm(confirmMsg)) return;
    setActionLoading(champion + '_' + action);

    // オプティミスティックUI反映
    if (data && (action === 'verify' || action === 'unverify')) {
      const nextStatus: 'verified' | 'ai_generated' = action === 'verify' ? 'verified' : 'ai_generated';
      setData((prev) => {
        if (!prev) return prev;
        const updatedChamps = prev.champions.map((c) =>
          c.champion.toLowerCase() === champion.toLowerCase()
            ? { ...c, status: nextStatus, confidence: nextStatus }
            : c
        );
        const verifiedCount = updatedChamps.filter((c) => c.status === 'verified').length;
        const aiGenCount = updatedChamps.filter((c) => c.status === 'ai_generated').length;
        const staleCount = updatedChamps.filter((c) => c.status === 'stale').length;
        const nextPriority = updatedChamps.filter((c) => c.status !== 'verified').slice(0, 10);

        return {
          ...prev,
          summary: { verified: verifiedCount, aiGenerated: aiGenCount, stale: staleCount },
          priorityChampions: nextPriority,
          champions: updatedChamps,
        };
      });
    }

    try {
      const res = await fetch('/api/admin/dict-health/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, champion }),
      });
      const json = await res.json();
      if (res.ok) {
        showMessage(json.message, 'success');
        fetchHealth(true);
      } else {
        showMessage(json.error || '処理に失敗しました', 'error');
        fetchHealth(true);
      }
    } catch {
      showMessage('通信エラーが発生しました', 'error');
      fetchHealth(true);
    } finally {
      setActionLoading(null);
    }
  };

  const filteredChampions = useMemo(() => {
    if (!data?.champions) return [];
    const q = search.trim().toLowerCase();
    const list = data.champions.filter((c) => {
      const matchSearch =
        !q ||
        c.champion.toLowerCase().includes(q) ||
        (c.jpName || '').toLowerCase().includes(q);
      const matchStatus = statusFilter === 'ALL' || c.status === statusFilter;
      return matchSearch && matchStatus;
    });
    if (sortMode === 'priority') {
      return [...list].sort((a, b) => b.priorityScore - a.priorityScore || a.champion.localeCompare(b.champion));
    }
    return [...list].sort((a, b) => a.champion.localeCompare(b.champion));
  }, [data, search, statusFilter, sortMode]);

  // ワンクリックで「確認済みにする」＆ 次の未確認チャンピオンを自動で開く
  const handleVerifyAndNext = async (champion: string) => {
    setActionLoading(champion + '_verify');
    const nextCandidate = filteredChampions.find(
      (c) => c.champion.toLowerCase() !== champion.toLowerCase() && c.status !== 'verified'
    );
    if (data) {
      setData((prev) => {
        if (!prev) return prev;
        const updatedChamps = prev.champions.map((c) =>
          c.champion.toLowerCase() === champion.toLowerCase()
            ? { ...c, status: 'verified' as const, confidence: 'verified' as const, priorityScore: 10 }
            : c
        );
        return {
          ...prev,
          summary: {
            verified: updatedChamps.filter((c) => c.status === 'verified').length,
            aiGenerated: updatedChamps.filter((c) => c.status === 'ai_generated').length,
            stale: updatedChamps.filter((c) => c.status === 'stale').length,
          },
          priorityChampions: updatedChamps.filter((c) => c.status !== 'verified').sort((a, b) => b.priorityScore - a.priorityScore).slice(0, 10),
          champions: updatedChamps,
        };
      });
    }
    setOpenChamp(nextCandidate ? nextCandidate.champion : null);
    setSelectedChamps((prev) => prev.filter((ch) => ch.toLowerCase() !== champion.toLowerCase()));

    try {
      const res = await fetch('/api/admin/dict-health/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify', champion }),
      });
      const json = await res.json();
      if (res.ok) {
        showMessage(json.message, 'success');
        fetchHealth(true);
      } else {
        showMessage(json.error || '処理に失敗しました', 'error');
        fetchHealth(true);
      }
    } catch {
      showMessage('通信エラーが発生しました', 'error');
      fetchHealth(true);
    } finally {
      setActionLoading(null);
    }
  };

  // 選択したチャンピオンを一括で確認済みにする
  const handleBulkVerify = async () => {
    if (selectedChamps.length === 0) return;
    if (!confirm(`選択中の ${selectedChamps.length} 体のチャンピオンを一括で「確認済み」にしますか？`)) return;
    setActionLoading('bulk_verify');
    try {
      const res = await fetch('/api/admin/dict-health/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'bulk_verify', champions: selectedChamps }),
      });
      const json = await res.json();
      if (res.ok) {
        showMessage(json.message, 'success');
        setSelectedChamps([]);
        fetchHealth(true);
      } else {
        showMessage(json.error || '一括確認に失敗しました', 'error');
      }
    } catch {
      showMessage('通信エラーが発生しました', 'error');
    } finally {
      setActionLoading(null);
    }
  };

  const toggleSelectChamp = (champion: string) => {
    setSelectedChamps((prev) =>
      prev.includes(champion) ? prev.filter((c) => c !== champion) : [...prev, champion]
    );
  };

  const selectUnverified = (limit?: number) => {
    const targets = filteredChampions.filter((c) => c.status !== 'verified').map((c) => c.champion);
    setSelectedChamps(limit ? targets.slice(0, limit) : targets);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        
        <AdminNavHeader
          title="辞典ヘルス監査センター"
          subtitle={`全${data?.totalCount ?? 173}体のチャンピオン辞典データの鮮度・人間検証ステータス・AI更新を管理します。`}
          action={
            <button
              onClick={() => fetchHealth()}
              disabled={loading}
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 transition-colors disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              最新化
            </button>
          }
        />

        {/* トースト通知 */}
        {message && (
          <div
            className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 animate-in fade-in slide-in-from-top-2 ${
              message.type === 'success'
                ? 'bg-emerald-950/80 border-emerald-700/60 text-emerald-300'
                : 'bg-rose-950/80 border-rose-700/60 text-rose-300'
            }`}
          >
            {message.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            {message.text}
          </div>
        )}

        {/* 状態サマリーカード */}
        {data && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-zinc-900/90 border border-zinc-800 space-y-1">
              <span className="text-[11px] text-zinc-400 font-medium">現行パッチ</span>
              <div className="text-xl font-black text-amber-400 tracking-tight">
                パッチ {String(data.currentPatch).replace(/^1(\d)\./, '2$1.')}
              </div>
              <p className="text-[10px] text-zinc-500">西暦パッチSSoT</p>
            </div>

            <div 
              onClick={() => setStatusFilter(statusFilter === 'verified' ? 'ALL' : 'verified')}
              className={`p-4 rounded-xl border transition-all cursor-pointer ${
                statusFilter === 'verified'
                  ? 'bg-emerald-950/60 border-emerald-500 shadow-md shadow-emerald-950/50'
                  : 'bg-zinc-900/90 border-zinc-800 hover:border-emerald-800'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-emerald-400 font-medium">
                <span>🟢 実戦・確認済み</span>
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div className="text-xl font-black text-emerald-300 mt-1">
                {data.summary.verified} <span className="text-xs text-zinc-500 font-normal">/ {data.totalCount}</span>
              </div>
              <div className="w-full bg-zinc-800 h-1.5 rounded-full mt-2 overflow-hidden">
                <div 
                  className="bg-emerald-500 h-full rounded-full transition-all duration-500" 
                  style={{ width: `${(data.summary.verified / (data.totalCount || 1)) * 100}%` }}
                />
              </div>
            </div>

            <div 
              onClick={() => setStatusFilter(statusFilter === 'ai_generated' ? 'ALL' : 'ai_generated')}
              className={`p-4 rounded-xl border transition-all cursor-pointer ${
                statusFilter === 'ai_generated'
                  ? 'bg-amber-950/60 border-amber-500 shadow-md shadow-amber-950/50'
                  : 'bg-zinc-900/90 border-zinc-800 hover:border-amber-800'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-amber-400 font-medium">
                <span>🟡 AI最新生成 (未確認)</span>
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="text-xl font-black text-amber-300 mt-1">
                {data.summary.aiGenerated} <span className="text-xs text-zinc-500 font-normal">/ {data.totalCount}</span>
              </div>
              <div className="w-full bg-zinc-800 h-1.5 rounded-full mt-2 overflow-hidden">
                <div 
                  className="bg-amber-500 h-full rounded-full transition-all duration-500" 
                  style={{ width: `${(data.summary.aiGenerated / (data.totalCount || 1)) * 100}%` }}
                />
              </div>
            </div>

            <div 
              onClick={() => setStatusFilter(statusFilter === 'stale' ? 'ALL' : 'stale')}
              className={`p-4 rounded-xl border transition-all cursor-pointer ${
                statusFilter === 'stale'
                  ? 'bg-rose-950/60 border-rose-500 shadow-md shadow-rose-950/50'
                  : 'bg-zinc-900/90 border-zinc-800 hover:border-rose-800'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-rose-400 font-medium">
                <span>🔴 要対応 (旧パッチ/空)</span>
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="text-xl font-black text-rose-300 mt-1">
                {data.summary.stale} <span className="text-xs text-zinc-500 font-normal">/ {data.totalCount}</span>
              </div>
              <div className="w-full bg-zinc-800 h-1.5 rounded-full mt-2 overflow-hidden">
                <div 
                  className="bg-rose-500 h-full rounded-full transition-all duration-500" 
                  style={{ width: `${(data.summary.stale / (data.totalCount || 1)) * 100}%` }}
                />
              </div>
            </div>
          </div>
        )}

        {/* ⚠️ DB不整合・異常行の検出警告バナー（SPEC 01/SPEC 05 警告可視化） */}
        {data && data.anomalies && data.anomalies.length > 0 && (
          <div className="p-3.5 bg-rose-950/40 border border-rose-800/80 rounded-xl text-xs text-rose-300 flex items-center justify-between flex-wrap gap-2 shadow-sm animate-in fade-in">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>
                <strong>⚠️ 異常レコード検出警告:</strong> DB内に正本（全{data.totalCount}体）外の行を <strong>{data.anomalies.length}件</strong> 検出しました（{data.anomalies.map(a => `「${a.champion}」`).join(', ')}）。総数表示は正本実数に揃えて集計しています。
              </span>
            </div>
            <span className="text-[11px] text-zinc-400 font-mono">DB生総数: {data.dbRawCount}行</span>
          </div>
        )}

        {/* 優先確認ランキング（要対応トップ10） */}
        {data && data.priorityChampions && data.priorityChampions.length > 0 && (
          <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4" />
                最優先確認・更新推奨チャンピオン（Top {data.priorityChampions.length}）
              </span>
              <span className="text-[11px] text-zinc-500">旧パッチや知見不足のチャンプ</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {data.priorityChampions.map((c) => (
                <div 
                  key={c.champion}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => focusChampion(c.champion)}
                    title="一覧で中身を開く"
                    className="flex items-center gap-2 cursor-pointer group"
                  >
                    <ChampAvatar champion={c.champion} size="sm" />
                    <span className="font-bold text-zinc-200 group-hover:text-amber-300">{c.champion}</span>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-rose-950/80 text-rose-300 border border-rose-800/50">
                      P{String(c.patch).replace(/^1(\d)\./, '2$1.')}
                    </span>
                    {c.isOldPatch && (
                      <span className="text-[9px] px-1 py-0.2 rounded bg-amber-950/80 text-amber-300 border border-amber-800/50 font-bold">
                        旧パッチ
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => handleVerify(c.champion, 'verify')}
                    disabled={actionLoading === c.champion + '_verify'}
                    title="確認済みに変更"
                    className="p-1 rounded text-emerald-400 hover:bg-emerald-950/60 transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}




        {/* 検索 ＆ フィルタバー */}
        <div className="flex flex-col sm:flex-row gap-3 items-center justify-between bg-zinc-900/60 p-3 rounded-xl border border-zinc-800">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-zinc-500" />
            <input
              type="text"
              placeholder="チャンピオン名で検索..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto overflow-x-auto pb-1 sm:pb-0 flex-wrap">
            <span className="text-[11px] text-zinc-400 font-medium flex items-center gap-1">
              <Filter className="w-3 h-3" /> 状態:
            </span>
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  statusFilter === st
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {st === 'ALL' && '全て'}
                {st === 'verified' && '🟢 確認済'}
                {st === 'ai_generated' && '🟡 AI生成'}
                {st === 'stale' && '🔴 要対応'}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSortMode(sortMode === 'priority' ? 'name' : 'priority')}
              className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-zinc-950 border border-zinc-800 text-amber-300 hover:bg-zinc-800 transition-colors"
              title="並び順を切り替え"
            >
              並び: {sortMode === 'priority' ? '🔥 優先順' : '🔤 名前順'}
            </button>
          </div>
        </div>

        {/* 一括確認アクションバー */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-900/60 px-4 py-2.5 rounded-xl border border-zinc-800 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-zinc-400 font-semibold">一括操作:</span>
            <button
              type="button"
              onClick={() => selectUnverified(10)}
              className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 hover:text-white transition-colors"
            >
              未確認の上位10件を選択
            </button>
            <button
              type="button"
              onClick={() => selectUnverified()}
              className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 hover:text-white transition-colors"
            >
              表示中の未確認を全選択
            </button>
            {selectedChamps.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedChamps([])}
                className="px-2 py-1 rounded-lg text-zinc-400 hover:text-zinc-200"
              >
                選択解除 ({selectedChamps.length})
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={selectedChamps.length === 0 || actionLoading === 'bulk_verify'}
            onClick={handleBulkVerify}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-bold transition-colors"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            選択した {selectedChamps.length} 件を一括確認済みにする
          </button>
        </div>

        {/* チャンピオン一覧テーブル */}
        <div ref={tableRef} className="bg-zinc-900/80 rounded-xl border border-zinc-800 overflow-hidden shadow-sm scroll-mt-4">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-zinc-950/70 text-zinc-400 border-b border-zinc-800 text-[11px] uppercase tracking-wider font-semibold">
                  <th className="py-3 pl-4 pr-2 w-8">選択</th>
                  <th className="py-3 px-4">チャンピオン</th>
                  <th className="py-3 px-3">ステータス</th>
                  <th className="py-3 px-3">パッチ</th>
                  <th className="py-3 px-3 hidden md:table-cell">検証・更新履歴</th>
                  <th className="py-3 px-3 hidden lg:table-cell">一次ソース要約</th>
                  <th className="py-3 px-4 text-right">アクション</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-zinc-500">
                      <div className="inline-block animate-spin w-5 h-5 border-2 border-amber-500 border-t-transparent rounded-full mr-2 align-middle" />
                      辞典データを集計中...
                    </td>
                  </tr>
                ) : filteredChampions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-zinc-500">
                      該当するチャンピオンが見つかりません
                    </td>
                  </tr>
                ) : (
                  filteredChampions.map((c) => {
                    const isVerified = c.status === 'verified';
                    const isStale = c.status === 'stale';

                    const isOpen = openChamp === c.champion;

                    return (
                      <React.Fragment key={c.champion}>
                      <tr className={`transition-colors ${isOpen ? 'bg-zinc-800/40' : 'hover:bg-zinc-800/40'}`}>
                        <td className="py-2.5 pl-4 pr-2">
                          <input
                            type="checkbox"
                            checked={selectedChamps.includes(c.champion)}
                            onChange={() => toggleSelectChamp(c.champion)}
                            aria-label={`${c.champion} を選択`}
                            className="w-3.5 h-3.5 accent-emerald-500 cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => setOpenChamp(isOpen ? null : c.champion)}
                            title={isOpen ? '中身を閉じる' : '中身をここで開く'}
                            className="flex items-center gap-2.5 text-left cursor-pointer group"
                          >
                            {isOpen
                              ? <ChevronUp className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              : <ChevronDown className="w-3.5 h-3.5 text-zinc-500 group-hover:text-amber-400 shrink-0" />}
                            <ChampAvatar champion={c.champion} size="md" />
                            <div>
                              <div className="font-bold text-zinc-200 group-hover:text-amber-300">
                                {c.jpName && c.jpName.toLowerCase() !== c.champion.toLowerCase()
                                  ? `${c.jpName} (${c.champion})`
                                  : c.champion}
                              </div>
                              <div className="text-[10px] text-zinc-500">
                                {c.hasContent ? '知見データあり' : '⚠️ 空データ'}
                              </div>
                            </div>
                          </button>
                        </td>

                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              isVerified
                                ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60'
                                : isStale
                                ? 'bg-rose-950/80 text-rose-300 border-rose-700/60'
                                : 'bg-amber-950/80 text-amber-300 border-amber-700/60'
                            }`}
                          >
                            {isVerified && <CheckCircle2 className="w-3 h-3" />}
                            {isStale && <AlertTriangle className="w-3 h-3" />}
                            {!isVerified && !isStale && <Sparkles className="w-3 h-3" />}
                            {isVerified ? '確認済' : isStale ? '要対応' : 'AI生成'}
                          </span>
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-zinc-300 bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-800 text-[11px]">
                              パッチ {String(c.patch).replace(/^1(\d)\./, '2$1.')}
                            </span>
                            {c.isOldPatch && (
                              <span className="text-[9px] px-1 py-0.2 rounded bg-amber-950/80 text-amber-300 border border-amber-800/50 font-bold">
                                旧パッチ
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 hidden md:table-cell">
                          <div className="text-[10px] text-zinc-400 space-y-0.5">
                            {c.lastVerifiedAt ? (
                              c.status === 'verified' ? (
                                <div className="text-emerald-400 font-medium">
                                  検証: {new Date(c.lastVerifiedAt).toLocaleDateString('ja-JP')} ({c.lastVerifiedBy || 'admin'})
                                </div>
                              ) : (
                                <div className="text-amber-300 font-medium">
                                  前回確認: {new Date(c.lastVerifiedAt).toLocaleDateString('ja-JP')}（AI更新後・再確認待ち）
                                </div>
                              )
                            ) : (
                              <div className="text-zinc-500">未検証</div>
                            )}
                            {c.autoUpdatedAt && (
                              <div className="text-zinc-500">
                                AI: {new Date(c.autoUpdatedAt).toLocaleDateString('ja-JP')}
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 hidden lg:table-cell max-w-xs">
                          <p className="text-[11px] text-zinc-400 truncate" title={c.sourceSummary || 'ソース情報なし'}>
                            {c.sourceSummary || '-'}
                          </p>
                        </td>

                        <td className="py-2.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {isVerified ? (
                              <button
                                onClick={() => handleVerify(c.champion, 'unverify')}
                                disabled={actionLoading === c.champion + '_unverify'}
                                className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px] font-medium transition-colors"
                                title="未確認ステータスに戻す"
                              >
                                取消
                              </button>
                            ) : (
                              <button
                                onClick={() => handleVerify(c.champion, 'verify')}
                                disabled={actionLoading === c.champion + '_verify'}
                                className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold transition-colors shadow-sm"
                                title="実戦・確認済みに設定"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                確認済みにする
                              </button>
                            )}

                            <button
                              onClick={() => handleVerify(c.champion, 'enqueue_update')}
                              disabled={actionLoading === c.champion + '_enqueue_update'}
                              className="p-1 rounded bg-zinc-950 border border-zinc-800 text-amber-400 hover:bg-zinc-800 transition-colors"
                              title="AI再リサーチキューを起票"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                            </button>

                            <Link
                              href={`/admin/dict-maintenance?c=${encodeURIComponent(c.champion)}`}
                              className="flex items-center gap-1 px-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-300 hover:text-white text-[10px] font-medium transition-colors"
                              title="辞典メンテでこのチャンピオンを編集"
                            >
                              <Pencil className="w-3 h-3" />
                              編集
                            </Link>

                            <Link
                              href={`/?c=${encodeURIComponent(c.champion)}`}
                              className="p-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white transition-colors"
                              title="チャンピオン辞典の詳細ページで見る"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-zinc-900/60">
                          <td colSpan={7} className="px-4 py-4 border-t border-zinc-800/60 space-y-3">
                            <ChampDetailPanel champion={c.champion} />
                            {!isVerified && (
                              <div className="flex justify-end pt-2 border-t border-zinc-800/60">
                                <button
                                  type="button"
                                  onClick={() => handleVerifyAndNext(c.champion)}
                                  disabled={actionLoading === c.champion + '_verify'}
                                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors shadow-sm cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  確認済みにして次の未確認を開く
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </div>
  );
}

export default function DictHealthDashboard() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-zinc-500 text-xs">ロード中...</div>}>
      <DictHealthDashboardContent />
    </Suspense>
  );
}
