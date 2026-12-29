"use client";

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RefreshCw, Plus, Users, Swords } from 'lucide-react';
import { toast } from '../../components/Toaster';
import {
  COMPARE_MODE_CONFIG,
  COMPARE_TOPIC_LABELS,
  type CompareCardSpec,
  type CompareTableMode,
  type CompareTableStatus,
  type CompareTopicKey,
} from '../../lib/compareGame';

interface LobbyTableItem {
  id: string;
  table_mode: CompareTableMode;
  status: CompareTableStatus;
  host_name: string;
  max_players: number;
  current_round: number;
  join_deadline_at: string;
  created_at: string;
  entries: Array<{
    discord_id: string;
    player_name: string;
    bet_amount: number;
    outcome: string;
    wins: number;
    losses: number;
  }>;
}

interface LobbyResponse {
  ok: boolean;
  adminOnlyPreview: boolean;
  me: {
    discordId: string;
    displayName: string;
    coins: number;
  };
  rentalCards: CompareCardSpec[];
  tables: LobbyTableItem[];
  error?: string;
}

const STATUS_LABELS: Record<CompareTableStatus, string> = {
  waiting: '募集中',
  round1: '1戦目（提出中）',
  decision: '途中判断（15秒）',
  round2: '2戦目（提出中）',
  round3: '3戦目（提出中）',
  finished: '決着済み',
  cancelled: 'キャンセル',
};

export default function CompareLobbyPage() {
  const router = useRouter();
  const [data, setData] = useState<LobbyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [tableMode, setTableMode] = useState<CompareTableMode>('standard');
  const [betAmount, setBetAmount] = useState<number>(100);
  const [maxPlayers, setMaxPlayers] = useState<number>(4);
  const [creating, setCreating] = useState(false);

  const loadLobby = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setErrorMsg(null);
      const res = await fetch('/api/compare/tables', { cache: 'no-store' });
      const json: LobbyResponse = await res.json();
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error || 'ロビー情報の取得に失敗しました。');
        return;
      }
      setData(json);
    } catch {
      setErrorMsg('通信エラーが発生しました。再読み込みしてください。');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLobby();
    const timer = setInterval(() => loadLobby(true), 4000);
    return () => clearInterval(timer);
  }, [loadLobby]);

  const handleModeChange = (nextMode: CompareTableMode) => {
    setTableMode(nextMode);
    const cfg = COMPARE_MODE_CONFIG[nextMode];
    setBetAmount((prev) => Math.max(cfg.minBet, Math.min(cfg.maxBet, prev)));
  };

  const handleCreate = async (soloStart: boolean) => {
    try {
      setCreating(true);
      const res = await fetch('/api/compare/tables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tableMode,
          betAmount,
          maxPlayers: soloStart ? 1 : maxPlayers,
          soloStart,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error(json.error || '卓の作成に失敗しました。');
        return;
      }
      toast.success(soloStart ? '1人即開始で卓を作成しました！' : '同卓ロビーを作成しました！');
      router.push(`/compare/${json.tableId}`);
    } catch {
      toast.error('通信エラーが発生しました。');
    } finally {
      setCreating(false);
    }
  };

  const modeCfg = COMPARE_MODE_CONFIG[tableMode];

  return (
    <main className="max-w-4xl mx-auto px-4 py-6 space-y-6">
      <header className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-black text-foreground">
            🎲 お題ルーレット 3ラウンド同卓ディーラー戦（Phase 1 試作）
          </h1>
          <p className="text-xs font-bold text-muted-strong mt-1">
            6つのポジティブ項目から毎戦1つを抽選。2勝以上でベット2.0倍、1戦目後の15秒で安全撤退／2-0宣言も選べます。
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadLobby()}
          className="min-h-[40px] px-3 py-2 rounded-xl bg-surface border border-border text-xs font-black text-foreground hover:bg-surface-hover cursor-pointer inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" /> 更新
        </button>
      </header>

      {data?.adminOnlyPreview && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/40 px-4 py-2.5 text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2 flex-wrap">
          <span>🔒 Phase 1 最小プロトタイプ（管理者限定プレビュー・演出なしテキスト版）</span>
          <span>所持コイン: {data.me.coins.toLocaleString()} 🪙</span>
        </div>
      )}

      {loading && !data && (
        <div className="rounded-2xl bg-surface border border-border p-8 text-center text-sm font-bold text-muted">
          ロビーを読み込み中...
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-2xl bg-danger-500/10 border border-danger-edge p-5 text-sm font-bold text-danger-700 dark:text-danger-300"
        >
          {errorMsg}
        </div>
      )}

      {data && (
        <>
          {/* 新規卓作成 */}
          <section className="rounded-2xl bg-surface border border-border p-5 space-y-4">
            <h2 className="text-base font-black text-foreground">新規卓を立てる（無料レンタル3枚持ち込み）</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(['standard', 'specialist'] as CompareTableMode[]).map((m) => {
                const cfg = COMPARE_MODE_CONFIG[m];
                const active = tableMode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleModeChange(m)}
                    className={`text-left p-3.5 rounded-xl border transition cursor-pointer ${
                      active
                        ? 'border-primary-500 bg-primary-500/10'
                        : 'border-border bg-background hover:bg-surface-hover'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-black text-foreground">{cfg.label}</span>
                      <span className="text-xs font-bold text-muted-strong">
                        {cfg.minBet}〜{cfg.maxBet}🪙
                      </span>
                    </div>
                    <p className="text-xs text-muted mt-1">{cfg.description}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1">
                <span className="text-xs font-black text-foreground">
                  ベット額（{modeCfg.minBet}〜{modeCfg.maxBet} コイン）
                </span>
                <input
                  type="number"
                  min={modeCfg.minBet}
                  max={modeCfg.maxBet}
                  step={10}
                  value={betAmount}
                  onChange={(e) => setBetAmount(Math.trunc(Number(e.target.value) || 0))}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-background border border-border text-sm font-black text-foreground"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-black text-foreground">募集人数（同卓時）</span>
                <select
                  value={maxPlayers}
                  onChange={(e) => setMaxPlayers(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-background border border-border text-sm font-black text-foreground"
                >
                  <option value={2}>最大 2人</option>
                  <option value={3}>最大 3人</option>
                  <option value={4}>最大 4人</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                disabled={creating}
                onClick={() => handleCreate(false)}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 disabled:opacity-40 text-white text-sm font-black cursor-pointer inline-flex items-center gap-1.5"
              >
                <Users className="w-4 h-4" /> 同卓ロビーを作成（募集60秒）
              </button>
              <button
                type="button"
                disabled={creating}
                onClick={() => handleCreate(true)}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-surface border border-border hover:bg-surface-hover disabled:opacity-40 text-foreground text-sm font-black cursor-pointer inline-flex items-center gap-1.5"
              >
                <Swords className="w-4 h-4" /> 1人で今すぐ開始
              </button>
            </div>
          </section>

          {/* 無料レンタル3枚の確認 */}
          <section className="rounded-2xl bg-surface border border-border p-5 space-y-3">
            <h2 className="text-sm font-black text-foreground">持ち込み手札（Phase 1 無料レンタル3枚・合計390点）</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {data.rentalCards.map((c) => (
                <div key={c.id} className="rounded-xl bg-background border border-border p-3 space-y-1.5">
                  <div className="text-xs font-black text-foreground">{c.name}</div>
                  <div className="text-[11px] font-bold text-muted">
                    {c.archetype} ／ 偏り度 {c.skewScore}
                  </div>
                  <div className="grid grid-cols-3 gap-1 text-[11px] font-bold pt-1">
                    {(['vision', 'synergy', 'objective', 'tower', 'farm', 'firepower'] as CompareTopicKey[]).map(
                      (k) => (
                        <div key={k} className="rounded bg-surface px-1.5 py-1 text-center border border-border/60">
                          <span className="text-muted block text-[10px]">{COMPARE_TOPIC_LABELS[k]}</span>
                          <span className="text-foreground font-black">{c.stats[k]}</span>
                        </div>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 卓一覧 */}
          <section className="rounded-2xl bg-surface border border-border p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-foreground">卓一覧（直近30件）</h2>
              <span className="text-xs font-bold text-muted">{data.tables.length} 卓</span>
            </div>

            {data.tables.length === 0 ? (
              <p className="text-xs font-bold text-muted py-4 text-center">
                まだ卓がありません。上のボタンから新しい卓を作成してください。
              </p>
            ) : (
              <div className="space-y-2">
                {data.tables.map((t) => {
                  const cfg = COMPARE_MODE_CONFIG[t.table_mode];
                  return (
                    <Link
                      key={t.id}
                      href={`/compare/${t.id}`}
                      className="block rounded-xl bg-background border border-border hover:border-primary-500 p-3.5 transition"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md text-[11px] font-black bg-primary-500/15 text-primary-700 dark:text-primary-300">
                            {STATUS_LABELS[t.status]}
                          </span>
                          <span className="text-xs font-black text-foreground">{cfg.label}</span>
                          <span className="text-xs font-bold text-muted">
                            作成: {t.host_name} ／ {t.entries.length} / {t.max_players}人
                          </span>
                        </div>
                        <span className="text-xs font-black text-primary-600 dark:text-primary-400 inline-flex items-center gap-1">
                          <Plus className="w-3.5 h-3.5" /> 卓を開く
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
