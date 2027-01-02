'use client';

import React, { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { 
  Activity, CheckCircle2, AlertTriangle, RefreshCw, Search, ShieldCheck, 
  Sparkles, Filter, ExternalLink, ArrowLeft, Play, ShieldAlert, Award, Pencil, ChevronDown, ChevronUp, Eye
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

// 内部コードを表示用表記に統一する（色の意味: 緑=確認済み・正常、黄=AI生成・未確認・注意、赤=要対応・異常）
const ROLE_LABEL: Record<string, string> = {
  TOP: 'トップ', JUNGLE: 'ジャングル', JG: 'ジャングル', MID: 'ミッド', MIDDLE: 'ミッド',
  ADC: 'ADC', BOT: 'ボット', BOTTOM: 'ボット', SUP: 'サポート', SUPPORT: 'サポート', UTILITY: 'サポート',
};
const roleLabel = (v: unknown) => ROLE_LABEL[String(v).toUpperCase()] || String(v);
const verifierLabel = (v: string | null) =>
  !v ? '管理者' : ({ admin: '管理者', system: '自動処理', ai: 'AI' } as Record<string, string>)[v.toLowerCase()] || v;
const STATUS_FILTERS: StatusFilter[] = ['ALL', 'verified', 'ai_generated', 'stale'];

// 確認ダイアログでも一覧と同じ状態表記を使う（SPEC 70 #264: 対象名と現在の状態が分かる確認にする）
const STATUS_LABEL: Record<ChampHealth['status'], string> = {
  verified: '🟢 確認済み',
  ai_generated: '🟡 AI生成（未確認）',
  stale: '🔴 要対応',
};
const champDisplayName = (c: Pick<ChampHealth, 'champion' | 'jpName'>) =>
  c.jpName && c.jpName.toLowerCase() !== c.champion.toLowerCase()
    ? `${c.jpName} (${c.champion})`
    : c.champion;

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

// 生のエラーメッセージを、対処方法付きの利用者向け文言に変換する（生の例外文は出さない）
function userErrorMessage(raw: unknown, action: string): string {
  const detail = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : '';
  const hint = /ログイン|401|unauthorized/i.test(detail)
    ? 'ログインし直してから、もう一度お試しください。'
    : /failed to fetch|network|通信|timeout|timed out/i.test(detail)
      ? '通信環境を確認して、もう一度お試しください。'
      : '時間をおいてもう一度お試しください。繰り返す場合は、ページを再読み込みしてください。';
  // サーバー側で用意された日本語メッセージはそのまま活かし、対処方法だけ添える
  if (/[ぁ-んァ-ヶ一-龠]/.test(detail)) return `${detail.replace(/。$/, '')}。${hint}`;
  return `${action}できませんでした。${hint}`;
}

// 行を開いた時に、その場で辞典の中身を見せる（確認のために別ページへ行かなくて済むように）
// SPEC 70 #264: 中身が実際に表示できてからでないと「確認済みにして次へ」を押せないよう、表示完了を親へ知らせる
function ChampDetailPanel({ champion, onLoaded }: { champion: string; onLoaded: (champion: string) => void }) {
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
        if (r.ok && j.fact) {
          setFact(j.fact);
          onLoaded(champion);
        } else if (r.ok) {
          setError('辞典の中身が見つかりませんでした。時間をおいて、もう一度開き直してください。');
        } else setError(userErrorMessage(j.error || '辞典の中身の取得に失敗しました', '辞典の中身の取得'));
      })
      .catch(() => {
        if (!cancelled) setError(userErrorMessage('通信エラーが発生しました', '辞典の中身の取得'));
      });
    return () => { cancelled = true; };
  }, [champion, onLoaded]);

  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!fact) return <p className="text-sm text-zinc-500">辞典の中身を読み込み中...</p>;

  const filled = DETAIL_FIELDS.filter((f) => String(fact[f.key] || '').trim());
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3 text-xs text-zinc-400">
        {fact.role && <span>ロール: {roleLabel(fact.role)}</span>}
        {fact.jg_type && <span>タイプ: {fact.jg_type}</span>}
        {fact.updated_at && <span>最終更新: {new Date(fact.updated_at).toLocaleDateString('ja-JP')}</span>}
      </div>
      {filled.length === 0 ? (
        <p className="text-sm text-rose-400">⚠️ 中身が空です。右側の「AI再調査の依頼」ボタンか「編集」で埋めてください。</p>
      ) : (
        <dl className="grid md:grid-cols-2 gap-3">
          {filled.map((f) => (
            <div key={f.key} className={`p-4 rounded-lg bg-zinc-950 border border-zinc-800 ${f.key === 'strategy' ? 'md:col-span-2' : ''}`}>
              <dt className="text-xs font-bold text-zinc-300 mb-1">{f.label}</dt>
              <dd className="text-sm text-zinc-200 whitespace-pre-wrap break-words max-h-60 overflow-y-auto">{String(fact[f.key])}</dd>
            </div>
          ))}
        </dl>
      )}
      {fact.source_summary && (
        <p className="text-xs text-zinc-500 whitespace-pre-wrap break-words">出典: {fact.source_summary}</p>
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
  // SPEC 70 #270: 取得失敗は検索結果0件と分け、一覧の場所に再試行つきで出す
  const [loadFailed, setLoadFailed] = useState(false);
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
  // SPEC 69 #263: 一括確認は、状態別内訳と対象一覧を見せる確認画面を挟んでから実行する
  const [showBulkConfirm, setShowBulkConfirm] = useState(false);
  // SPEC 70 #264: 詳細の中身が表示できたチャンピオンだけ「確認済みにして次へ」を押せる
  const [detailLoadedChamp, setDetailLoadedChamp] = useState<string | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  // 開く対象が変わったら、前の詳細の表示完了を引き継がない（開き直しでも読み込み完了まで押せない）
  const openChampion = (champion: string | null) => {
    setDetailLoadedChamp((prev) => (prev === champion ? prev : null));
    setOpenChamp(champion);
  };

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
    openChampion(champion);
    setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const fetchHealth = async (silent = false) => {
    // SPEC 70 #270: まだ一覧を表示できていない失敗は一覧の場所に出し、表示済みの一覧がある失敗は一覧を消さず通知で知らせる
    const reportFailure = () => {
      if (data) {
        showMessage('一覧を最新にできませんでした。表示中の内容はそのまま残しています。通信環境を確認して、もう一度お試しください。', 'error');
      } else {
        setLoadFailed(true);
      }
    };
    try {
      if (!silent) setLoading(true);
      const res = await fetch('/api/admin/dict-health');
      if (res.ok) {
        const json = await res.json();
        setData(json);
        setLoadFailed(false);
      } else {
        reportFailure();
      }
    } catch {
      reportFailure();
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
  }, []);

  // SPEC 66 #27: 失敗は自動で消さず「閉じる」まで残す。成功だけ一定時間で消す。
  // 前の成功タイマーが後から出た失敗を消さないよう、表示のたびにタイマーを止める。
  const messageTimerRef = useRef<number | null>(null);
  const showMessage = (text: string, type: 'success' | 'error') => {
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    messageTimerRef.current = null;
    setMessage({ text, type });
    if (type === 'success') {
      messageTimerRef.current = window.setTimeout(() => setMessage(null), 7000);
    }
  };
  const closeMessage = () => {
    if (messageTimerRef.current !== null) window.clearTimeout(messageTimerRef.current);
    messageTimerRef.current = null;
    setMessage(null);
  };

  const handleVerify = async (champion: string, action: 'verify' | 'unverify' | 'enqueue_update') => {
    // SPEC 70 #264: 通常の確認済み化も、対象名と現在の状態が分かる確認にする
    const target = data?.champions.find((c) => c.champion.toLowerCase() === champion.toLowerCase());
    const targetName = target ? champDisplayName(target) : champion;
    const currentStatus = target ? STATUS_LABEL[target.status] : '状態不明';
    const confirmMsg =
      action === 'verify'
        ? `「${targetName}」を「確認済み」にしますか？\n現在の状態: ${currentStatus}\n中身を確認済みの場合のみ実行してください。確認済みにすると、優先更新対象から外れます。`
        : action === 'unverify'
        ? `「${targetName}」の確認済みを「取消」しますか？\n現在の状態: ${currentStatus}\n取消すと、未確認の状態に戻ります。`
        : `「${targetName}」の教本をAIに再調査させる依頼を追加しますか？\n現在の状態: ${currentStatus}\n解析待ちリスト（キュー）に1件追加され、PCの解析プログラムが順番に処理します。`;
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
        showMessage(userErrorMessage(json.error || '処理に失敗しました', '操作'), 'error');
        fetchHealth(true);
      }
    } catch {
      showMessage(userErrorMessage('通信エラーが発生しました', '操作'), 'error');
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

  // 「確認済みにする」＆ 次の未確認チャンピオンを自動で開く
  // SPEC 70 #264: 詳細の中身が表示できた後だけ押せ、通常の確認済み化と同じく対象名・現在の状態・次に開く相手を示す確認を挟む。
  // これで詳細を開いた直後の連打や、確認画面の連打で中身を読まず次々確認済みにできない。
  const handleVerifyAndNext = async (champion: string) => {
    if (detailLoadedChamp !== champion || actionLoading) return;
    const target = data?.champions.find((c) => c.champion.toLowerCase() === champion.toLowerCase());
    const targetName = target ? champDisplayName(target) : champion;
    const currentStatus = target ? STATUS_LABEL[target.status] : '状態不明';
    const nextCandidate = filteredChampions.find(
      (c) => c.champion.toLowerCase() !== champion.toLowerCase() && c.status !== 'verified'
    );
    const confirmMsg =
      `「${targetName}」を「確認済み」にしますか？\n現在の状態: ${currentStatus}\n` +
      `中身を確認済みの場合のみ実行してください。確認済みにすると、優先更新対象から外れます。\n` +
      (nextCandidate
        ? `実行後は、次の未確認「${champDisplayName(nextCandidate)}」を開きます。`
        : '実行後、次に開く未確認はありません。');
    if (!confirm(confirmMsg)) return;
    setActionLoading(champion + '_verify');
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
    openChampion(nextCandidate ? nextCandidate.champion : null);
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
        showMessage(userErrorMessage(json.error || '処理に失敗しました', '操作'), 'error');
        fetchHealth(true);
      }
    } catch {
      showMessage(userErrorMessage('通信エラーが発生しました', '操作'), 'error');
      fetchHealth(true);
    } finally {
      setActionLoading(null);
    }
  };

  // SPEC 69 #263: 一括確認の対象を、現在の状態と表示名つきで引く（確認画面の内訳・一覧用）
  const selectedDetails = useMemo(() => {
    const byChampion = new Map((data?.champions ?? []).map((c) => [c.champion.toLowerCase(), c] as const));
    return selectedChamps.map((champion) => {
      const found = byChampion.get(champion.toLowerCase());
      return {
        champion,
        displayName: found ? champDisplayName(found) : champion,
        status: (found?.status ?? 'unknown') as ChampHealth['status'] | 'unknown',
      };
    });
  }, [data, selectedChamps]);
  const bulkCounts = {
    verified: selectedDetails.filter((d) => d.status === 'verified').length,
    aiGenerated: selectedDetails.filter((d) => d.status === 'ai_generated').length,
    stale: selectedDetails.filter((d) => d.status === 'stale').length,
  };
  const bulkStatusGroups: { status: ChampHealth['status'] | 'unknown'; label: string; className: string }[] = [
    { status: 'verified', label: '🟢 確認済み', className: 'text-emerald-300' },
    { status: 'ai_generated', label: '🟡 AI生成・未確認', className: 'text-amber-300' },
    { status: 'stale', label: '🔴 要対応', className: 'text-rose-300' },
    { status: 'unknown', label: '状態不明', className: 'text-zinc-300' },
  ];

  // 選択したチャンピオンを一括で確認済みにする（内訳・一覧の確認画面で承認されてから呼ばれる）
  const handleBulkVerify = async () => {
    if (selectedChamps.length === 0) return;
    setShowBulkConfirm(false);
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
        showMessage(userErrorMessage(json.error || '一括確認に失敗しました', '一括確認'), 'error');
      }
    } catch {
      showMessage(userErrorMessage('通信エラーが発生しました', '操作'), 'error');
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
          title="辞典の健全性チェック"
          subtitle={`全${data?.totalCount ?? 173}体のチャンピオン辞典データの鮮度・確認状態・AI更新を管理します。緑＝確認済み（正常）、黄＝AI生成・未確認（注意）、赤＝要対応（異常）です。`}
          action={
            <button
              onClick={() => fetchHealth()}
              disabled={loading}
              className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-sm font-semibold text-zinc-300 hover:bg-zinc-800 transition-colors disabled:opacity-50 shrink-0 min-h-[44px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              最新化
            </button>
          }
        />

        {/* トースト通知 */}
        {message && (
          <div
            className={`p-4 rounded-xl border text-sm font-semibold flex items-center gap-2 animate-in fade-in slide-in-from-top-2 ${
              message.type === 'success'
                ? 'bg-emerald-950/80 border-emerald-700/60 text-emerald-300'
                : 'bg-rose-950/80 border-rose-700/60 text-rose-300'
            }`}
          >
            {message.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            <span className="break-words">{message.text}</span>
            <button type="button" onClick={closeMessage} aria-label="通知を閉じる" className="ml-auto shrink-0 px-2 py-1 rounded-lg border border-current/30 text-xs font-bold opacity-80 hover:opacity-100 cursor-pointer">閉じる</button>
          </div>
        )}

        {/* 状態サマリーカード */}
        {data && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-zinc-900/90 border border-zinc-800 space-y-1">
              <span className="text-xs text-zinc-400 font-medium">現行パッチ</span>
              <div className="text-xl font-black text-white tracking-tight">
                パッチ {String(data.currentPatch).replace(/^1(\d)\./, '2$1.')}
              </div>
              <p className="text-xs text-zinc-500">鮮度判定の基準になるパッチ</p>
            </div>

            <div 
              onClick={() => setStatusFilter(statusFilter === 'verified' ? 'ALL' : 'verified')}
              className={`p-4 rounded-xl border transition-all cursor-pointer ${
                statusFilter === 'verified'
                  ? 'bg-emerald-950/60 border-emerald-500 shadow-md shadow-emerald-950/50'
                  : 'bg-zinc-900/90 border-zinc-800 hover:border-emerald-800'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-emerald-400 font-medium">
                <span>🟢 確認済み（正常）</span>
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div className="text-xl font-black text-emerald-300 mt-1">
                {data.summary.verified} <span className="text-sm text-zinc-500 font-normal">/ {data.totalCount}</span>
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
              <div className="flex items-center justify-between text-xs text-amber-400 font-medium">
                <span>🟡 AI生成・未確認（注意）</span>
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="text-xl font-black text-amber-300 mt-1">
                {data.summary.aiGenerated} <span className="text-sm text-zinc-500 font-normal">/ {data.totalCount}</span>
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
              <div className="flex items-center justify-between text-xs text-rose-400 font-medium">
                <span>🔴 要対応（異常・旧パッチ・空）</span>
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="text-xl font-black text-rose-300 mt-1">
                {data.summary.stale} <span className="text-sm text-zinc-500 font-normal">/ {data.totalCount}</span>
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
          <div className="p-3.5 bg-rose-950/40 border border-rose-800/80 rounded-xl text-sm text-rose-300 flex items-center justify-between flex-wrap gap-2 shadow-sm animate-in fade-in">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>
                <strong>⚠️ 異常データ検出:</strong> 保存データの中に、チャンピオン一覧（全{data.totalCount}体）に無い行を <strong>{data.anomalies.length}件</strong> 検出しました（{data.anomalies.map(a => `「${a.champion}」`).join(', ')}）。総数の表示は一覧の実数に揃えて集計しています。
              </span>
            </div>
            <span className="text-xs text-zinc-400 font-mono">保存データの総行数: {data.dbRawCount}行</span>
          </div>
        )}

        {/* 優先確認ランキング（要対応トップ10） */}
        {data && data.priorityChampions && data.priorityChampions.length > 0 && (
          <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-amber-400 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4" />
                最優先で確認・更新したいチャンピオン（上位 {data.priorityChampions.length}体）
              </span>
              <span className="text-xs text-zinc-500">旧パッチや知見不足のチャンプ</span>
            </div>
            <p className="text-xs text-zinc-400">
              「中身を見る」で詳細を開き、内容を確認してから、開いた詳細の「確認済みにして次の未確認を開く」で確認済みにしてください。
            </p>
            <div className="flex flex-wrap gap-2">
              {data.priorityChampions.map((c) => (
                <div 
                  key={c.champion}
                  className="flex max-w-full flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-zinc-700 text-sm"
                >
                  <button
                    type="button"
                    onClick={() => focusChampion(c.champion)}
                    title="一覧で中身を開く"
                    className="flex items-center gap-2 cursor-pointer group min-h-[44px] min-w-[44px] px-3 py-2"
                  >
                    <ChampAvatar champion={c.champion} size="sm" />
                    <span className="font-bold text-zinc-200 group-hover:text-white">{c.jpName && c.jpName.toLowerCase() !== c.champion.toLowerCase() ? `${c.jpName} (${c.champion})` : c.champion}</span>
                  </button>
                  <div className="flex items-center gap-2">
                    <span className="text-xs px-2 py-0.5 rounded bg-zinc-900 text-zinc-300 border border-zinc-700">
                      パッチ {String(c.patch).replace(/^1(\d)\./, '2$1.')}
                    </span>
                    {c.isOldPatch && (
                      <span className="text-xs px-1.5 py-0.5 rounded bg-rose-950/80 text-rose-300 border border-rose-800/50 font-bold">
                        旧パッチ
                      </span>
                    )}
                  </div>
                  {/* SPEC 69 #262: ランキング内の主操作は「中身を見る」。確認済みにする操作は、詳細を開いた後の詳細パネル内に残す */}
                  <button
                    type="button"
                    onClick={() => focusChampion(c.champion)}
                    title="中身を見てから確認済みにしてください"
                    className="flex items-center gap-1 px-3 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-white text-xs font-bold transition-colors min-h-[44px]"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    中身を見る
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}




        {/* 検索 ＆ フィルタバー */}
        <div className="flex flex-col sm:flex-row gap-3 items-center justify-between bg-zinc-900/60 p-4 rounded-xl border border-zinc-800">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3 top-3.5 text-zinc-500" />
            <input
              type="text"
              placeholder="チャンピオン名で検索..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-zinc-500 min-h-[44px]"
            />
          </div>

          <div className="flex max-w-full items-center gap-2 self-start sm:self-auto overflow-x-auto pb-1 sm:pb-0 flex-wrap">
            <span className="text-xs text-zinc-400 font-medium flex items-center gap-1">
              <Filter className="w-3 h-3" /> 状態:
            </span>
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors border ${
                  statusFilter === st
                    ? st === 'verified'
                      ? 'bg-emerald-600 border-emerald-500 text-white shadow-sm'
                      : st === 'ai_generated'
                        ? 'bg-amber-600 border-amber-500 text-white shadow-sm'
                        : st === 'stale'
                          ? 'bg-rose-600 border-rose-500 text-white shadow-sm'
                          : 'bg-zinc-100 border-zinc-100 text-black shadow-sm'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                } min-h-[44px] inline-flex items-center justify-center`}
              >
                {st === 'ALL' && 'すべて'}
                {st === 'verified' && '🟢 確認済み'}
                {st === 'ai_generated' && '🟡 AI生成（未確認）'}
                {st === 'stale' && '🔴 要対応'}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setSortMode(sortMode === 'priority' ? 'name' : 'priority')}
              className="px-3 py-2.5 rounded-lg text-sm font-semibold bg-zinc-950 border border-zinc-800 text-zinc-200 hover:bg-zinc-800 transition-colors min-h-[44px] inline-flex items-center justify-center"
              title="並び順を切り替え"
            >
              並び: {sortMode === 'priority' ? '🔥 優先順' : '🔤 名前順'}
            </button>
          </div>
        </div>

        {/* 一括確認アクションバー */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-900/60 px-4 py-2.5 rounded-xl border border-zinc-800 text-sm">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-zinc-400 font-semibold">一括操作:</span>
            <button
              type="button"
              onClick={() => selectUnverified(10)}
              className="px-3 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 hover:text-white transition-colors min-h-[44px] inline-flex items-center justify-center"
            >
              未確認の上位10件を選択
            </button>
            <button
              type="button"
              onClick={() => selectUnverified()}
              className="px-3 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 hover:text-white transition-colors min-h-[44px] inline-flex items-center justify-center"
            >
              表示中の未確認を全選択
            </button>
            {selectedChamps.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedChamps([])}
                className="px-3 py-2.5 rounded-lg text-zinc-400 hover:text-zinc-200 min-h-[44px] inline-flex items-center justify-center"
              >
                選択解除 ({selectedChamps.length})
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={selectedChamps.length === 0 || actionLoading === 'bulk_verify'}
            onClick={() => setShowBulkConfirm(true)}
            className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-bold transition-colors min-h-[44px]"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            選択した {selectedChamps.length} 件を一括確認済みにする
          </button>
        </div>

        {/* SPEC 69 #263: 一括確認の実行前確認（状態別内訳と対象一覧） */}
        {showBulkConfirm && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
            onClick={() => setShowBulkConfirm(false)}
            onKeyDown={(e) => { if (e.key === 'Escape') setShowBulkConfirm(false); }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="bulk-verify-title"
              className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl bg-zinc-900 border border-zinc-700 p-5 space-y-4 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div>
                <h2 id="bulk-verify-title" className="text-base font-black text-white">一括で確認済みにしますか？</h2>
                <p className="mt-1 text-sm text-zinc-300">
                  対象 {selectedDetails.length}体（確認済み {bulkCounts.verified}体／AI生成・未確認 {bulkCounts.aiGenerated}体／要対応 {bulkCounts.stale}体）
                </p>
                <p className="mt-1 text-xs text-zinc-400">
                  実行すると、AI生成・未確認や要対応も含めて全て「確認済み」になります。中身を確認済みのものだけが対象か、以下の一覧で確かめてください。
                </p>
              </div>
              <div className="space-y-3">
                {bulkStatusGroups
                  .filter((group) => group.status !== 'unknown' || selectedDetails.some((d) => d.status === 'unknown'))
                  .map((group) => {
                    const targets = selectedDetails.filter((d) => d.status === group.status);
                    return (
                      <div key={group.status} className="rounded-lg bg-zinc-950 border border-zinc-800 p-3 space-y-2">
                        <div className={`text-sm font-bold ${group.className}`}>{group.label}: {targets.length}体</div>
                        {targets.length === 0 ? (
                          <p className="text-xs text-zinc-500">対象なし</p>
                        ) : (
                          <ul className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                            {targets.map((d) => (
                              <li key={d.champion} className="px-2 py-1 rounded bg-zinc-900 border border-zinc-800 text-xs text-zinc-200">
                                {d.displayName}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
              </div>
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setShowBulkConfirm(false)}
                  className="px-4 py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-bold transition-colors min-h-[44px]"
                >
                  やめる
                </button>
                <button
                  type="button"
                  disabled={selectedDetails.length === 0 || actionLoading === 'bulk_verify'}
                  onClick={handleBulkVerify}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-sm font-bold transition-colors min-h-[44px]"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {selectedDetails.length}体を一括確認済みにする
                </button>
              </div>
            </div>
          </div>
        )}

        {/* チャンピオン一覧（SPEC 70 #266: sm未満は1行1枚のカード、sm以上は従来のテーブル。同じ行をCSSで切り替え、二重に描画しない） */}
        <div ref={tableRef} className="bg-zinc-900/80 rounded-xl border border-zinc-800 overflow-hidden shadow-sm scroll-mt-4">
          <div className="sm:overflow-x-auto">
            <table className="block w-full text-left text-sm border-collapse sm:table">
              <thead className="hidden sm:table-header-group">
                <tr className="bg-zinc-950/70 text-zinc-400 border-b border-zinc-800 text-xs font-semibold">
                  <th className="py-3 pl-4 pr-2 w-8">選択</th>
                  <th className="py-3 px-4">チャンピオン</th>
                  <th className="py-3 px-3">状態</th>
                  <th className="py-3 px-3">パッチ</th>
                  <th className="py-3 px-3 hidden md:table-cell">確認・更新履歴</th>
                  <th className="py-3 px-3 hidden lg:table-cell">出典の要約</th>
                  <th className="py-3 px-4 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="block sm:table-row-group sm:divide-y sm:divide-zinc-800/60">
                {loading ? (
                  <tr className="block sm:table-row">
                    <td colSpan={7} className="block px-4 py-12 text-center text-zinc-500 sm:table-cell">
                      <div className="inline-block animate-spin w-5 h-5 border-2 border-zinc-400 border-t-transparent rounded-full mr-2 align-middle" />
                      辞典データを集計中...
                    </td>
                  </tr>
                ) : loadFailed && !data ? (
                  /* SPEC 70 #270: 取得失敗は0件と分け、一覧の場所に平易なエラーと再試行を出す */
                  <tr className="block sm:table-row">
                    <td colSpan={7} className="block px-4 py-10 text-center sm:table-cell">
                      <div className="mx-auto max-w-md space-y-3 rounded-xl border border-rose-800/70 bg-rose-950/40 px-4 py-6">
                        <p className="flex items-center justify-center gap-2 font-bold text-rose-200">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          一覧を取得できませんでした
                        </p>
                        <p className="text-sm text-rose-300/90">
                          検索結果が0件なのではなく、データを取得できていない状態です。通信環境を確認して、もう一度お試しください。
                        </p>
                        <button
                          type="button"
                          onClick={() => fetchHealth()}
                          disabled={loading}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-100 hover:bg-white disabled:opacity-50 text-black text-sm font-black transition-colors min-h-[44px]"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          再試行する
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : filteredChampions.length === 0 ? (
                  <tr className="block sm:table-row">
                    <td colSpan={7} className="block px-4 py-10 text-center text-zinc-400 sm:table-cell">
                      {search || statusFilter !== 'ALL' ? (
                        <>
                          <p>条件に合うチャンピオンはいません。検索語や状態の絞り込みを変えてみてください。</p>
                          <button
                            type="button"
                            onClick={() => { setSearch(''); setStatusFilter('ALL'); }}
                            className="mt-3 px-4 py-2.5 rounded-lg bg-zinc-100 hover:bg-white text-black text-sm font-black transition-colors min-h-[44px]"
                          >
                            検索と絞り込みを解除して全件を見る
                          </button>
                        </>
                      ) : (
                        <p>表示できるチャンピオンがまだありません。</p>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredChampions.map((c) => {
                    const isVerified = c.status === 'verified';
                    const isStale = c.status === 'stale';

                    const isOpen = openChamp === c.champion;

                    return (
                      <React.Fragment key={c.champion}>
                      {/* スマホ: 名前→状態・パッチ→操作の順に折り返すカード。PC: 従来どおり1行のテーブル行 */}
                      <tr className={`mx-3 my-3 flex flex-wrap items-center gap-x-2 gap-y-2 rounded-xl border border-zinc-800 px-3 py-3 transition-colors sm:mx-0 sm:my-0 sm:table-row sm:rounded-none sm:border-0 sm:px-0 sm:py-0 ${isOpen ? 'rounded-b-none border-b-0 bg-zinc-800/40 sm:rounded-none' : 'hover:bg-zinc-800/40'}`}>
                        <td className="block shrink-0 sm:table-cell sm:py-2.5 sm:pl-4 sm:pr-2">
                          <input
                            type="checkbox"
                            checked={selectedChamps.includes(c.champion)}
                            onChange={() => toggleSelectChamp(c.champion)}
                            aria-label={`${c.champion} を選択`}
                            className="w-5 h-5 accent-zinc-100 cursor-pointer"
                          />
                        </td>
                        <td className="block w-[calc(100%-2rem)] min-w-0 sm:table-cell sm:w-auto sm:py-2.5 sm:px-4">
                          <button
                            type="button"
                            onClick={() => openChampion(isOpen ? null : c.champion)}
                            title={isOpen ? '中身を閉じる' : '中身をここで開く'}
                            className="flex w-full min-w-0 items-center gap-2 text-left cursor-pointer group min-h-[44px] px-1 py-2 sm:w-auto sm:gap-3 sm:px-3"
                          >
                            {isOpen
                              ? <ChevronUp className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                              : <ChevronDown className="w-3.5 h-3.5 text-zinc-500 group-hover:text-zinc-300 shrink-0" />}
                            <ChampAvatar champion={c.champion} size="md" />
                            <div className="min-w-0">
                              <div className="break-words font-bold text-zinc-200 group-hover:text-white">
                                {champDisplayName(c)}
                              </div>
                              <div className={`text-xs ${c.hasContent ? 'text-zinc-500' : 'text-rose-400 font-bold'}`}>
                                {c.hasContent ? '知見データあり' : '⚠️ 空データ（要対応）'}
                              </div>
                            </div>
                          </button>
                        </td>

                        <td className="block sm:table-cell sm:py-2.5 sm:px-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold border ${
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
                            {isVerified ? '確認済み' : isStale ? '要対応' : 'AI生成（未確認）'}
                          </span>
                        </td>

                        <td className="block sm:table-cell sm:py-2.5 sm:px-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-zinc-300 bg-zinc-950 px-1.5 py-0.5 rounded border border-zinc-800 text-xs">
                              パッチ {String(c.patch).replace(/^1(\d)\./, '2$1.')}
                            </span>
                            {c.isOldPatch && (
                              <span className="text-xs px-1.5 py-0.5 rounded bg-rose-950/80 text-rose-300 border border-rose-800/50 font-bold">
                                旧パッチ
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 hidden md:table-cell">
                          <div className="text-xs text-zinc-400 space-y-1">
                            {c.lastVerifiedAt ? (
                              c.status === 'verified' ? (
                                <div className="text-emerald-400 font-medium">
                                  確認: {new Date(c.lastVerifiedAt).toLocaleDateString('ja-JP')} （{verifierLabel(c.lastVerifiedBy)}）
                                </div>
                              ) : (
                                <div className="text-amber-300 font-medium">
                                  前回確認: {new Date(c.lastVerifiedAt).toLocaleDateString('ja-JP')}（AI更新後・再確認待ち）
                                </div>
                              )
                            ) : (
                              <div className="text-zinc-500">未確認</div>
                            )}
                            {c.autoUpdatedAt && (
                              <div className="text-zinc-500">
                                AI更新: {new Date(c.autoUpdatedAt).toLocaleDateString('ja-JP')}
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 hidden lg:table-cell max-w-xs">
                          <p className="text-xs text-zinc-400 truncate" title={c.sourceSummary || '出典情報なし'}>
                            {c.sourceSummary || '-'}
                          </p>
                        </td>

                        <td className="block w-full sm:table-cell sm:w-auto sm:py-2.5 sm:px-4 sm:text-right">
                          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                            {isVerified ? (
                              <button
                                onClick={() => handleVerify(c.champion, 'unverify')}
                                disabled={actionLoading === c.champion + '_unverify'}
                                className="px-3 py-2.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-medium transition-colors min-h-[44px] inline-flex items-center justify-center"
                                title="未確認の状態に戻す"
                              >
                                取消
                              </button>
                            ) : (
                              <button
                                onClick={() => handleVerify(c.champion, 'verify')}
                                disabled={actionLoading === c.champion + '_verify'}
                                className="flex items-center gap-1 px-3 py-2.5 rounded bg-zinc-950 border border-emerald-700/60 hover:bg-emerald-950/40 text-emerald-300 text-xs font-bold transition-colors min-h-[44px]"
                                title="確認済みに設定"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                確認済みにする
                              </button>
                            )}

                            <button
                              onClick={() => handleVerify(c.champion, 'enqueue_update')}
                              disabled={actionLoading === c.champion + '_enqueue_update'}
                              className="p-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
                              title="AIに再調査を依頼する（解析待ちリスト（キュー）へ追加）"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span className="text-xs font-bold">AI再調査</span>
                            </button>

                            <Link
                              href={`/admin/dict-maintenance?c=${encodeURIComponent(c.champion)}`}
                              className="flex items-center gap-1 px-3 py-2.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-300 hover:text-white text-xs font-medium transition-colors min-h-[44px]"
                              title="辞典メンテでこのチャンピオンを編集"
                            >
                              <Pencil className="w-3 h-3" />
                              編集
                            </Link>

                            <Link
                              href={`/?c=${encodeURIComponent(c.champion)}`}
                              className="p-1 rounded bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white transition-colors min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
                              title="チャンピオン辞典の詳細ページで見る"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span className="text-xs font-bold">辞典</span>
                            </Link>
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="mx-3 -mt-3 mb-3 block rounded-b-xl border border-t-0 border-zinc-800 bg-zinc-900/60 sm:mx-0 sm:mt-0 sm:mb-0 sm:table-row sm:rounded-none sm:border-0">
                          <td colSpan={7} className="block space-y-3 px-3 py-4 sm:table-cell sm:border-t sm:border-zinc-800/60 sm:px-4">
                            <ChampDetailPanel champion={c.champion} onLoaded={setDetailLoadedChamp} />
                            {!isVerified && (
                              <div className="flex flex-col gap-2 border-t border-zinc-800/60 pt-2 sm:flex-row sm:items-center sm:justify-end">
                                {detailLoadedChamp !== c.champion && (
                                  <p className="text-xs text-zinc-400 sm:mr-auto">
                                    中身が表示されてから押せます。表示されない場合は、開き直してください。
                                  </p>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleVerifyAndNext(c.champion)}
                                  disabled={detailLoadedChamp !== c.champion || actionLoading === c.champion + '_verify'}
                                  className="flex w-full items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-sm font-bold transition-colors shadow-sm cursor-pointer min-h-[44px] sm:w-auto"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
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
    <Suspense fallback={<div className="p-8 text-center text-zinc-500 text-sm">読み込み中...</div>}>
      <DictHealthDashboardContent />
    </Suspense>
  );
}
