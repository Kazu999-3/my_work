'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  ShieldAlert,
  RefreshCw,
  ArrowRight,
  BookOpen,
  UserCheck,
  AlertTriangle,
  Swords,
} from 'lucide-react';
import type { PersonalMatchupMemo } from '@/app/pregame/_pregame/pregameHelpers';
import type { PersonalMatchupRecord } from '@/lib/mypoolCounters';
import { usePilotSettings } from '@/app/_champions/usePilotSettings';
import { usePilotProfile } from '@/lib/usePilotProfile';
import { getWinRateTextClass, formatWinRate } from '@/lib/winRateStyle';
import { getChampionJaName } from '@/app/_champions/champDisplayHelper';
import PageGuide from '@/components/PageGuide';

interface CounterCardItem {
  enemyId: string;
  enemyJpName: string;
  winRate: number;
  games: number;
  personal: PersonalMatchupRecord | null;
  tacticPoints: string[];
  personalMemos: PersonalMatchupMemo[];
  hasSentinelData: boolean;
}

interface PoolChampionItem {
  id: string;
  jpName: string;
  lolalyticsSlug: string;
  hasLolalyticsData: boolean;
  counters: CounterCardItem[];
}

interface ApiResponse {
  success: boolean;
  ddragonVersion: string;
  source: string;
  period: string;
  personalStatus: 'loaded' | 'no_riot_id' | 'error';
  fetchedAt: string;
  pool: PoolChampionItem[];
  error?: string;
}

const STORAGE_KEY = 'coach_riot_id';

function readSavedRiotId(): string {
  try {
    return (
      localStorage.getItem(STORAGE_KEY) ||
      localStorage.getItem('scout_own_riot_id') ||
      localStorage.getItem('soloq_riot_id') ||
      ''
    ).trim();
  } catch {
    return '';
  }
}

export default function MyPoolCountersClient() {
  const { favorites } = usePilotSettings();
  const { profile, saveProfile } = usePilotProfile();
  const [poolMode, setPoolMode] = useState<'default' | 'favorites'>('default');
  const [riotId, setRiotId] = useState('');
  const [riotIdDraft, setRiotIdDraft] = useState('');
  const [riotIdError, setRiotIdError] = useState('');
  const [data, setData] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchCounters = useCallback(async (targetRiotId: string, mode: 'default' | 'favorites' = poolMode, favList: string[] = favorites) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (targetRiotId) params.set('summoner', targetRiotId);
      if (mode === 'favorites' && favList.length > 0) {
        params.set('champions', favList.slice(0, 12).join(','));
      }
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await fetch(`/api/mypool/counters${qs}`, { credentials: 'include' });
      const json: ApiResponse = await res.json();
      if (!res.ok || !json.success) {
        throw new Error('よく使うキャラの対策データの取得に失敗しました');
      }
      setData(json);
    } catch {
      // 生の例外文・サーバー応答文は画面に出さない（SPEC 73共通条件）
      setError('対策データを取得できませんでした。通信状態を確認して「再試行」を押してください。');
    } finally {
      setLoading(false);
    }
  }, [poolMode, favorites]);

  const initializedPoolModeRef = useRef(false);

  useEffect(() => {
    const saved = profile.riotId || readSavedRiotId();
    if (saved) {
      setRiotId(saved);
      setRiotIdDraft(saved);
    }
    let nextMode = poolMode;
    // 初回同期のみプロフィール設定を反映し、手動で「JG 固定6体」等へ切り替えた後は上書きしない
    if (!initializedPoolModeRef.current && favorites.length > 0) {
      initializedPoolModeRef.current = true;
      if (profile.poolMode === 'favorites' || profile.onboardedAt) {
        nextMode = 'favorites';
        if (nextMode !== poolMode) setPoolMode(nextMode);
      }
    }
    fetchCounters(saved, nextMode, favorites);
  }, [fetchCounters, poolMode, favorites, profile.riotId, profile.poolMode, profile.onboardedAt]);

  const handleSaveRiotId = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = riotIdDraft.trim();
    if (!trimmed.includes('#')) {
      setRiotIdError('「名前#タグ」の形式で入力してください（例: Player#JP1）');
      return;
    }
    setRiotIdError('');
    try {
      localStorage.setItem(STORAGE_KEY, trimmed);
    } catch {}
    setRiotId(trimmed);
    void saveProfile({ riotId: trimmed });
    fetchCounters(trimmed);
  };

  const ddragonVer = data?.ddragonVersion || '16.23.1';
  const champIconUrl = (champId: string) =>
    `https://ddragon.leagueoflegends.com/cdn/${ddragonVer}/img/champion/${champId}.png`;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4 md:p-8 pb-20">
      <div className="max-w-6xl mx-auto space-y-6">
        <PageGuide
          purpose="よく使うキャラ（マイプール）ごとに、苦手な相手とその対策をまとめて見る画面です。"
          items={[
            { label: 'キャラごとのカード', desc: '苦手な相手トップ3と対策の要点' },
            { label: '個人戦績', desc: '自分がその相手と戦った勝敗' },
            { label: 'リンク', desc: '辞典・試合前の要点・コーチへそのまま移動できます' },
          ]}
          terms={[
            { term: 'マイプール', meaning: 'よく使うキャラの集まり（持ちキャラ一覧）' },
            { term: '苦手対面', meaning: '当たると勝率が低い相手' },
          ]}
        />
        {/* ヘッダー */}
        <div className="border-b border-zinc-800 pb-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl md:text-2xl font-black tracking-tight text-white flex items-center gap-2">
              <ShieldAlert className="w-6 h-6 text-rose-400 shrink-0" />
              <span>
                🎯 よく使うキャラの対策（{poolMode === 'favorites' && favorites.length > 0 ? `辞典お気に入り${Math.min(favorites.length, 12)}体` : 'JG 固定6体'}・苦手対面トップ3）
              </span>
            </h1>
            <p className="text-xs text-zinc-400 mt-1">
              対象<span title="プール＝よく使うチャンピオンの集まり（自分の持ちキャラ一覧）" className="underline decoration-dotted underline-offset-2 cursor-help">プール</span>の敵JG<span title="苦手対面＝その敵JGと当たった時の勝率が50.0%未満で、母数が80戦以上ある相手" className="underline decoration-dotted underline-offset-2 cursor-help">苦手対面</span>（勝率50.0%未満・80戦以上の上位3体）に、<span title="個人戦績＝自分の試合の自動振り返りから集計した、その相手との勝敗" className="underline decoration-dotted underline-offset-2 cursor-help">個人戦績</span>と<span title="対面メモ＝その対面について蓄積された対策の要点メモ" className="underline decoration-dotted underline-offset-2 cursor-help">対面メモ</span>を重ねて確認できます。
            </p>
            {/* 初出用語の短い説明（折りたたみ）。各用語の初出箇所にもツールチップあり */}
            <details className="mt-2 text-[11px] text-zinc-400">
              <summary className="cursor-pointer font-bold text-zinc-300 select-none">用語の説明（プール・苦手対面・個人戦績など）</summary>
              <dl className="mt-1.5 space-y-1 leading-relaxed">
                <div><dt className="inline font-bold text-zinc-200">プール：</dt><dd className="inline">よく使うチャンピオンの集まり（持ちキャラ一覧）。「JG固定6体」はメインJG 6体、「お気に入り連動」は辞典で★登録したチャンピオン（最大12体）が対象です。</dd></div>
                <div><dt className="inline font-bold text-zinc-200">苦手対面トップ3：</dt><dd className="inline">その敵JGと当たった時の勝率が50.0%未満で、母数（試合数）が80戦以上ある相手のうち、勝率が低い順の上位3体。該当が3体未満なら該当分だけ表示します。</dd></div>
                <div><dt className="inline font-bold text-zinc-200">勝率・○○戦：</dt><dd className="inline">統計上の対面勝率と、その母数（試合数）。出典と対象期間は下の「出典」行に表示します（例：Emerald+＝エメラルド以上のランク帯）。勝率の色は50.0%以上が緑、50.0%未満が赤、データなしが灰色です（この画面の苦手対面は定義上すべて50.0%未満のため赤で表示されます）。</dd></div>
                <div><dt className="inline font-bold text-zinc-200">★（お気に入り）：</dt><dd className="inline">チャンピオン辞典で登録する「よく使うキャラ」の印です。辞典のカードや詳細画面の★を押すと追加、もう一度押すと削除できます。登録はこの端末とPilot側の設定に保存され、端末間で同期されます。</dd></div>
                <div><dt className="inline font-bold text-zinc-200">並び順：</dt><dd className="inline">「JG固定6体」は固定の順番、「お気に入り連動」は★登録した順番（先に登録したキャラが先）で表示します。並び替え専用の操作はありません。順番を変えたい場合は辞典で★を一度外して登録し直すと末尾へ移動します。お気に入り連動で表示されるのは登録順の先頭12体までです。</dd></div>
                <div><dt className="inline font-bold text-zinc-200">個人戦績：</dt><dd className="inline">自分の試合の自動振り返りから集計した、その相手との勝敗。ソロキュー／フレックス／ノーマルは試合の種類（キュー）ごとの内訳です。Riot ID未登録・対戦記録なしの場合は表示されません。</dd></div>
                <div><dt className="inline font-bold text-zinc-200">対策要点（対面メモ）：</dt><dd className="inline">その対面について蓄積された対策メモの要点。「あなたのメモ」は自分で残したメモです。</dd></div>
                <div><dt className="inline font-bold text-zinc-200">Riot ID：</dt><dd className="inline">「名前#タグ」形式の自分のID。コーチ・試合前の要点と共通で保存され、個人戦績の集計対象になります。</dd></div>
              </dl>
            </details>
            {favorites.length === 0 && (
              <p className="text-[11px] text-zinc-500 mt-2 leading-relaxed">
                現在はJG固定6体（固定の並び順）を表示中です。
                <Link href="/" className="text-amber-300 hover:underline font-bold">チャンピオン辞典</Link>
                のカードや詳細画面で★を押すと「よく使うキャラ」として追加でき（もう一度押すと削除）、登録順の先頭12体までをこの画面に切り替えて表示できます。登録はこの端末とPilot側の設定に保存され、端末間で同期されます。
              </p>
            )}
            {favorites.length > 0 && (
              <div className="space-y-1 mt-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    title="メインJG 6体（ザイラ・ウーコン・ジャーヴァンⅣ・リリア・シヴァーナ・ヴァイ）を対象にする"
                    onClick={() => setPoolMode('default')}
                    className={`px-3 py-2 rounded-lg text-xs font-bold border transition cursor-pointer min-h-[40px] ${
                      poolMode === 'default'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                    }`}
                  >
                    JG 固定6体
                  </button>
                  <button
                    type="button"
                    title="チャンピオン辞典で★お気に入り登録したチャンピオン（最大12体）を対象にする"
                    onClick={() => setPoolMode('favorites')}
                    className={`px-3 py-2 rounded-lg text-xs font-bold border transition cursor-pointer min-h-[40px] ${
                      poolMode === 'favorites'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                    }`}
                  >
                    ⭐ 辞典のお気に入り連動 ({Math.min(favorites.length, 12)}体)
                  </button>
                </div>
                <p className="text-[10px] text-zinc-500 leading-relaxed">
                  {poolMode === 'default'
                    ? '固定6体：メインJG 6体（ザイラ・ウーコン・ジャーヴァンⅣ・リリア・シヴァーナ・ヴァイ）を固定の並び順で表示中'
                    : 'お気に入り連動：チャンピオン辞典で★登録したチャンピオンを登録順に表示中（先頭12体まで）'}
                  。追加・削除は辞典の★（もう一度押すと削除）で行い、登録はこの端末とPilot側の設定に保存・同期されます。並び替え専用の操作はなく、★を外して登録し直すと末尾へ移動します。
                  {favorites.length > 12 && (
                    <span className="text-amber-300 font-bold">
                      現在{favorites.length}体登録されていますが、13体目以降（{favorites.length - 12}体）はこの画面に表示されません。
                    </span>
                  )}
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href="/pregame"
              className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-black transition flex items-center gap-1"
            >
              <span>⚡ 試合前の要点</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/coach"
              className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold transition flex items-center gap-1"
            >
              <span>🤖 コーチ画面</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={() => fetchCounters(riotId)}
              disabled={loading}
              className="px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>更新</span>
            </button>
          </div>
        </div>

        {/* 統計ソース ＆ 現在の対象ID（コンパクト1行表示・ID変更は最下部へ移管） */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-zinc-200 flex items-center gap-1" title="個人戦績＝自分の試合の自動振り返りから集計した勝敗。対象は右のRiot ID">
              <UserCheck className="w-4 h-4 text-emerald-400" />
              個人戦績:
            </span>
            {riotId ? (
              <span className="px-2 py-0.5 rounded-full bg-emerald-950/50 border border-emerald-700/70 text-emerald-300 font-mono text-[11px]">
                {riotId}
              </span>
            ) : (
              <a href="#mypool-riot-id" className="px-2 py-0.5 rounded-full bg-amber-950/50 border border-amber-700/70 text-amber-300 text-[11px] font-bold hover:bg-amber-900/50">
                Riot ID 未登録 → 下部で登録すると個人戦績が表示されます
              </a>
            )}
          </div>
          <p className="text-[11px] text-zinc-300" title="勝率・苦手対面の統計の出典と対象期間。Emerald+＝エメラルド以上のランク帯">
            出典: {data?.source || 'Lolalytics'}（{data?.period || '過去30日 / Emerald+ / JG対面'}）
          </p>
        </div>

        {/* 6体クイックジャンプバー（sticky追従） */}
        {data?.pool && (
          <div className="sticky top-14 z-20 -mx-2 px-2 py-2 bg-zinc-950/90 backdrop-blur-md border-y border-zinc-800/80 flex items-center gap-2 overflow-x-auto">
            {data.pool.map((c) => (
              <a
                key={c.id}
                href={`#pool-${c.id}`}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-amber-500/60 text-xs font-bold text-zinc-200 transition whitespace-nowrap shrink-0"
              >
                <img
                  src={champIconUrl(c.id)}
                  alt={c.jpName}
                  className="w-5 h-5 rounded-md border border-zinc-700"
                />
                <span>{c.jpName}</span>
              </a>
            ))}
          </div>
        )}

        {/* ローディング / エラー */}
        {loading && !data ? (
          <div className="py-16 text-center text-sm text-zinc-400">
            6体分の Lolalytics 統計・対面メモ・個人戦績を読み込み中…
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-rose-800/70 bg-rose-950/30 p-4 text-sm text-rose-300 flex flex-wrap items-center gap-3">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="flex-1 min-w-0">{error}</span>
            <button
              type="button"
              onClick={() => fetchCounters(riotId)}
              disabled={loading}
              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black transition cursor-pointer disabled:opacity-50 shrink-0"
            >
              再試行
            </button>
          </div>
        ) : data?.pool && data.pool.length === 0 ? (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-center space-y-3">
            <p className="text-sm font-bold text-zinc-200">表示できるプールがありません</p>
            <p className="text-xs text-zinc-400">
              チャンピオン辞典で★お気に入り登録するか、上の「JG 固定6体」に切り替えると苦手対面が表示されます。
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => setPoolMode('default')}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black cursor-pointer transition"
              >
                JG 固定6体を表示
              </button>
              <Link href="/" className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold transition">
                チャンピオン辞典で★登録 →
              </Link>
            </div>
          </div>
        ) : data?.pool ? (
          <div className="space-y-6">
            {data.pool.map((champ) => (
              <section
                key={champ.id}
                id={`pool-${champ.id}`}
                className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 md:p-5 space-y-4 scroll-mt-16"
              >
                {/* チャンピオン見出し */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={champIconUrl(champ.id)}
                      alt={champ.jpName}
                      className="w-11 h-11 rounded-xl border border-zinc-700 shadow-sm"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-base md:text-lg font-black text-white">{getChampionJaName(champ.id) || champ.jpName}</h2>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950/50 text-emerald-300 border border-emerald-700/60" title="JG＝ジャングル。敵ジャングラーとの対面統計を表示中">
                          JG
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        敵JG 苦手対面（対面勝率50.0%未満・80戦以上の上位3体）
                      </p>
                    </div>
                  </div>
                </div>

                {/* 苦手対面トップ3 */}
                {!champ.hasLolalyticsData || champ.counters.length === 0 ? (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-zinc-400">
                    <span>
                      {champ.hasLolalyticsData
                        ? '勝率50.0%未満（80戦以上）の明確な苦手対面はありません。'
                        : '対面統計データ不足のため未表示です。'}
                    </span>
                    <Link href={`/?c=${champ.id}`} className="text-amber-300 hover:text-amber-200 font-bold whitespace-nowrap">
                      チャンピオン辞典で確認 →
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                  <p className="text-[11px] text-zinc-400 leading-relaxed">
                    <span className="font-bold text-rose-300">#1が最も苦手</span>な相手で、#2・#3の順に勝率が上がります。選定と順序は統計（対面勝率50.0%未満・80戦以上）だけで決まり、各カードの個人戦績・対策要点・あなたのメモは参考情報で、順序には影響しません。
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                    {champ.counters.map((counter, idx) => (
                      <div
                        key={counter.enemyId}
                        className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-3">
                          {/* 敵JGヘッダー & 勝率 */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="text-[11px] font-black px-1.5 py-0.5 rounded bg-rose-950/60 text-rose-300 border border-rose-800/70 shrink-0">
                                #{idx + 1}
                              </span>
                              <img
                                src={champIconUrl(counter.enemyId)}
                                alt={counter.enemyJpName}
                                className="w-8 h-8 rounded-lg border border-zinc-700 shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="text-sm font-black text-white truncate">
                                  vs {getChampionJaName(counter.enemyId) || counter.enemyJpName}
                                </div>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <div className={`text-sm font-black font-mono ${getWinRateTextClass(counter.winRate)}`} title="この敵JGと当たった時の統計上の勝率（出典・対象期間は画面上部の出典行）">
                                {formatWinRate(counter.winRate, 1)}
                              </div>
                              <div className="text-[10px] font-mono text-zinc-400" title="母数＝この勝率の元になった試合数（80戦以上が表示対象）">
                                {counter.games.toLocaleString()}戦
                              </div>
                            </div>
                          </div>

                          {/* 個人戦績（データ不足時は1行コンパクト表示） */}
                          {data.personalStatus === 'no_riot_id' || data.personalStatus === 'error' || !counter.personal || counter.personal.totalGames === 0 ? (
                            <div className="text-[11px] text-zinc-400 flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-900/60 border border-zinc-800/70">
                              <Swords className="w-3 h-3 text-zinc-500 shrink-0" />
                              <span>
                                個人戦績: {data.personalStatus === 'no_riot_id' ? (
                                  <>ID未登録（<a href="#mypool-riot-id" className="text-amber-300 hover:underline font-bold">下部で登録</a>すると表示）</>
                                ) : (
                                  <>対戦記録なし（<Link href="/coach?tab=postgame" className="text-amber-300 hover:underline font-bold">試合後振り返り</Link>が蓄積されると表示）</>
                                )}
                              </span>
                            </div>
                          ) : (
                          <div className="rounded-lg bg-zinc-900/90 border border-zinc-800/90 px-2.5 py-2 space-y-1">
                            <div className="text-[10px] font-bold text-zinc-400 flex items-center gap-1">
                              <Swords className="w-3 h-3 text-amber-400" />
                              <span title="自分の試合の自動振り返りから集計した、この相手との勝敗。ソロキュー／フレックス／ノーマルは試合の種類ごとの内訳">個人戦績（自動振り返り集計）</span>
                            </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                {counter.personal.solo.games > 0 && (
                                  <span className="px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-200 font-mono">
                                    ソロキュー: {counter.personal.solo.wins}勝{counter.personal.solo.losses}敗 ({counter.personal.solo.games}戦)
                                  </span>
                                )}
                                {counter.personal.flex.games > 0 && (
                                  <span className="px-2 py-0.5 rounded bg-indigo-950/60 border border-indigo-700/70 text-indigo-200 font-mono">
                                    フレックス: {counter.personal.flex.wins}勝{counter.personal.flex.losses}敗 ({counter.personal.flex.games}戦)
                                  </span>
                                )}
                                {counter.personal.normal && counter.personal.normal.games > 0 && (
                                  <span className="px-2 py-0.5 rounded bg-teal-950/60 border border-teal-700/70 text-teal-200 font-mono">
                                    ノーマル: {counter.personal.normal.wins}勝{counter.personal.normal.losses}敗 ({counter.personal.normal.games}戦)
                                  </span>
                                )}
                              </div>
                          </div>
                          )}

                          {/* 対策要点（matchup_sentinel） */}
                          <div className="space-y-1.5">
                            <div className="text-[10px] font-bold text-zinc-400 flex items-center gap-1">
                              <BookOpen className="w-3 h-3 text-sky-400" />
                              <span title="その対面について蓄積された対策メモの要点">対策要点（対面メモ）</span>
                            </div>
                            {counter.tacticPoints.length > 0 ? (
                              <ul className="space-y-1 text-[11px] text-zinc-200 leading-relaxed list-disc pl-4">
                                {counter.tacticPoints.map((pt, pIdx) => (
                                  <li key={pIdx}>{pt}</li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-[11px] text-zinc-500">
                                対面メモ未登録のため対策要点は未表示です。下の「試合前の要点で見る」で対面情報を確認できます。
                              </p>
                            )}
                          </div>

                          {/* あなたのメモ（本人のメモ） */}
                          {counter.personalMemos.length > 0 && (
                            <div className="rounded-lg bg-amber-950/25 border border-amber-800/50 px-2.5 py-2 space-y-1">
                              <div className="text-[10px] font-bold text-amber-300">
                                📝 あなたのメモ
                              </div>
                              <ul className="space-y-1 text-[11px] text-amber-100/90 leading-relaxed">
                                {counter.personalMemos.map((m, mIdx) => (
                                  <li key={mIdx}>
                                    <span className="text-[10px] font-mono text-amber-400/80 mr-1">
                                      [{m.date}]
                                    </span>
                                    {m.text}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>

                        {/* 詳細導線 */}
                        <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between gap-2 text-[10px]">
                          <Link
                            href={`/pregame?my=${encodeURIComponent(champ.id)}&enemy=${encodeURIComponent(counter.enemyId)}`}
                            className="text-amber-300 hover:underline font-bold"
                          >
                            ⚡ 試合前の要点で見る
                          </Link>
                          <Link
                            href={`/coach?my=${encodeURIComponent(champ.id)}&enemy=${encodeURIComponent(counter.enemyId)}&lane=JUNGLE`}
                            className="text-zinc-400 hover:text-white hover:underline"
                          >
                            🤖 コーチで深掘り →
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                  {champ.counters.length > 0 && champ.counters.length < 3 && (
                    <p className="text-[11px] text-zinc-400">
                      ※ 対面勝率50.0%未満（80戦以上）に該当する相手が {champ.counters.length}体 のみのため、該当分のみ表示しています。
                    </p>
                  )}
                  </div>
                )}
              </section>
            ))}
          </div>
        ) : null}

        {/* Riot ID 登録・変更（最下部へ移管） */}
        <section id="mypool-riot-id" className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 scroll-mt-16">
          <div className="text-xs text-zinc-300">
            <span className="font-bold text-zinc-100">個人戦績の対象 Riot ID 設定</span>
            <span className="text-zinc-400 ml-2">（コーチ・試合前の要点と共通保存）</span>
          </div>
          <form onSubmit={handleSaveRiotId} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={riotIdDraft}
              onChange={(e) => setRiotIdDraft(e.target.value)}
              placeholder="Riot ID (名前#タグ)"
              className="px-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-700 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500 w-48"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black transition cursor-pointer disabled:opacity-50"
            >
              {riotId ? 'ID変更' : 'ID登録'}
            </button>
            {riotIdError && <span className="text-[11px] text-rose-400">{riotIdError}</span>}
          </form>
        </section>
      </div>
    </div>
  );
}
