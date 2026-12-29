"use client";

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RefreshCw, Plus, Users, Swords } from 'lucide-react';
import { toast } from '../../components/Toaster';
import {
  COMPARE_MODE_CONFIG,
  type CompareCardSpec,
  type CompareTableMode,
  type CompareTableStatus,
} from '../../lib/compareGame';
import { CompareCardView } from './_compare/CompareCardView';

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
  round1: '1戦目',
  decision: '途中判断',
  round2: '2戦目',
  round3: '3戦目',
  finished: '決着済み',
  cancelled: 'キャンセル',
};

const BET_PRESETS: Record<CompareTableMode, number[]> = {
  standard: [50, 100, 200, 300],
  specialist: [200, 400, 600, 1000],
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
      toast.success(soloStart ? '1人即開始で対戦を始めます！' : '同卓ロビーを作成しました！');
      router.push(`/compare/${json.tableId}`);
    } catch {
      toast.error('通信エラーが発生しました。');
    } finally {
      setCreating(false);
    }
  };

  const modeCfg = COMPARE_MODE_CONFIG[tableMode];

  return (
    <main className="max-w-5xl mx-auto px-4 py-6 space-y-6">
      {/* ヘッダー */}
      <header className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-foreground">
            🎲 お題ルーレット 3ラウンド同卓ディーラー戦
          </h1>
          <p className="text-xs font-bold text-muted-strong mt-1">
            手札3枚 vs ディーラー3枚の2本先取・心理戦カードバトル（1試合 約1分）
          </p>
        </div>
        <div className="flex items-center gap-2">
          {data && (
            <span className="px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs font-black text-amber-800 dark:text-amber-200">
              所持 {data.me.coins.toLocaleString()} 🪙
            </span>
          )}
          <button
            type="button"
            onClick={() => loadLobby()}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-surface border border-border text-xs font-black text-foreground hover:bg-surface-hover cursor-pointer inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> 更新
          </button>
        </div>
      </header>

      {/* 3ステップの遊び方 */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-gradient-to-b from-[#0f1b33] to-[#0a1020] border border-slate-700/80 p-4 text-slate-100 space-y-1">
          <div className="text-[11px] font-black text-amber-300">STEP 1｜お題ルーレット</div>
          <div className="text-sm font-black">毎戦1つの項目で数値比べ</div>
          <p className="text-xs text-slate-300 leading-relaxed">
            視界・連携・オブジェ・タワー・ファーム・火力からランダム抽選。数値＋調子ボーナス（+0/+8/+18）が高い方が勝ち。
          </p>
        </div>
        <div className="rounded-2xl bg-gradient-to-b from-[#0f1b33] to-[#0a1020] border border-slate-700/80 p-4 text-slate-100 space-y-1">
          <div className="text-[11px] font-black text-amber-300">STEP 2｜手札の温存読み合い</div>
          <div className="text-sm font-black">出したカードは二度と使えない</div>
          <p className="text-xs text-slate-300 leading-relaxed">
            3枚の手札を1枚ずつ消費します。今のお題に強いカードを切るか、次のお題に残すかが勝負の分かれ目。
          </p>
        </div>
        <div className="rounded-2xl bg-gradient-to-b from-[#0f1b33] to-[#0a1020] border border-slate-700/80 p-4 text-slate-100 space-y-1">
          <div className="text-[11px] font-black text-amber-300">STEP 3｜2本先取＆途中判断</div>
          <div className="text-sm font-black">2勝で2倍！1戦目後に分岐</div>
          <p className="text-xs text-slate-300 leading-relaxed">
            1戦目負けなら「安全撤退（30%回収）」、勝ちなら「2-0宣言（+50%追加賭け）」を2戦目のお題を見てから選べます。
          </p>
        </div>
      </section>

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
          {/* 対戦を始める */}
          <section className="rounded-2xl bg-surface border border-border p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-base font-black text-foreground">対戦を始める</h2>
              {data.adminOnlyPreview && (
                <span className="text-[11px] font-black text-amber-700 dark:text-amber-300">
                  🔒 管理者限定プレビュー中
                </span>
              )}
            </div>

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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div className="space-y-1.5">
                <span className="block text-xs font-black text-foreground">
                  ベット額（勝利で2.0倍：{betAmount * 2}🪙）
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {BET_PRESETS[tableMode].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBetAmount(preset)}
                      className={`min-h-[38px] px-3 rounded-lg text-xs font-black border cursor-pointer ${
                        betAmount === preset
                          ? 'bg-primary-600 text-white border-primary-500'
                          : 'bg-background text-foreground border-border hover:bg-surface-hover'
                      }`}
                    >
                      {preset}🪙
                    </button>
                  ))}
                  <input
                    type="number"
                    min={modeCfg.minBet}
                    max={modeCfg.maxBet}
                    step={10}
                    value={betAmount}
                    onChange={(e) => setBetAmount(Math.trunc(Number(e.target.value) || 0))}
                    aria-label="カスタムベット額"
                    className="w-24 min-h-[38px] px-2.5 rounded-lg bg-background border border-border text-xs font-black text-foreground"
                  />
                </div>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-black text-foreground">同卓時の最大人数</span>
                <select
                  value={maxPlayers}
                  onChange={(e) => setMaxPlayers(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-background border border-border text-sm font-black text-foreground"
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
                onClick={() => handleCreate(true)}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 text-sm font-black cursor-pointer inline-flex items-center gap-1.5"
              >
                <Swords className="w-4 h-4" /> 1人で今すぐ対戦する（-{betAmount}🪙）
              </button>
              <button
                type="button"
                disabled={creating}
                onClick={() => handleCreate(false)}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 disabled:opacity-40 text-white text-sm font-black cursor-pointer inline-flex items-center gap-1.5"
              >
                <Users className="w-4 h-4" /> みんなで同卓ロビーを作る（募集60秒）
              </button>
            </div>
          </section>

          {/* 持ち込み手札（無料レンタル3枚） */}
          <section className="rounded-2xl bg-surface border border-border p-5 space-y-3">
            <h2 className="text-sm font-black text-foreground">
              今回持ち込む手札（無料レンタル3枚・すべて基礎合計390点）
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {data.rentalCards.map((c) => (
                <CompareCardView key={c.id} card={c} compact />
              ))}
            </div>
          </section>

          {/* 卓一覧 */}
          <section className="rounded-2xl bg-surface border border-border p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-foreground">参加できる卓・直近の対戦</h2>
              <span className="text-xs font-bold text-muted">{data.tables.length} 卓</span>
            </div>

            {data.tables.length === 0 ? (
              <p className="text-xs font-bold text-muted py-4 text-center">
                まだ卓がありません。上のボタンから対戦を始めてください。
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
                            ホスト: {t.host_name} ／ {t.entries.length} / {t.max_players}人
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
