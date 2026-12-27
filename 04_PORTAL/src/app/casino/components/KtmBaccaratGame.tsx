'use client';

import React, { useState, useRef } from 'react';
import { Sparkles, RefreshCw, Trophy, AlertCircle, Zap } from 'lucide-react';
import confetti from 'canvas-confetti';
import ConfirmDialog from '../../../components/ConfirmDialog';
import type { Card, BetTarget, GameResult } from '../../api/bet/baccarat/route';

// ============================================================
// 型定義
// ============================================================
interface BaccaratGameProps {
  userDiscordId?: string;
  userDisplayName?: string;
  userCoins: number;
  onBalanceChange: (newBalance: number) => void;
}

interface BaccaratResponse {
  success: boolean;
  result: GameResult;
  bet: BetTarget;
  isWin: boolean;
  isPush: boolean;
  playerCards: Card[];
  bankerCards: Card[];
  playerScore: number;
  bankerScore: number;
  isNatural: boolean;
  payout: number;
  prevCoins: number;
  remainingCoins: number;
  message: string;
  error?: string;
}

type GamePhase = 'IDLE' | 'DEALING' | 'RESULT';

// ============================================================
// カード表示ヘルパー
// ============================================================
const SUIT_ICONS: Record<string, { icon: string; color: string }> = {
  spades:   { icon: '♠', color: 'text-foreground' },
  hearts:   { icon: '♥', color: 'text-danger-600' },
  diamonds: { icon: '♦', color: 'text-danger-600' },
  clubs:    { icon: '♣', color: 'text-foreground' },
};

/** 1枚のカードコンポーネント */
function CardFace({
  card,
  visible,
  delay = 0,
}: {
  card: Card;
  visible: boolean;
  delay?: number;
}) {
  const suit = SUIT_ICONS[card.suit];

  return (
    <div
      className="relative w-14 h-20 md:w-16 md:h-24 transition-all duration-500"
      style={{ transitionDelay: `${delay}ms` }}
    >
      {visible ? (
        <div className="w-full h-full rounded-xl border-2 border-border bg-surface shadow-md flex flex-col justify-between p-1.5 select-none">
          {/* 左上 */}
          <div className={`text-xs font-black leading-none ${suit.color}`}>
            <div>{card.rank}</div>
            <div>{suit.icon}</div>
          </div>
          {/* 中央スーツ */}
          <div className={`text-center text-2xl leading-none ${suit.color}`}>{suit.icon}</div>
          {/* 右下（反転） */}
          <div className={`text-xs font-black leading-none self-end rotate-180 ${suit.color}`}>
            <div>{card.rank}</div>
            <div>{suit.icon}</div>
          </div>
        </div>
      ) : (
        /* カード裏面 */
        <div className="w-full h-full rounded-xl border-2 border-primary-edge bg-gradient-to-br from-primary-600 to-primary-800 shadow-md flex items-center justify-center">
          <div className="text-primary-200 text-xl font-black">🂠</div>
        </div>
      )}
    </div>
  );
}

/** カードの列（PLAYER or BANKER） */
function CardRow({
  label,
  cards,
  score,
  visibleCount,
  accent,
}: {
  label: string;
  cards: Card[];
  score: number;
  visibleCount: number;
  accent: string; // tailwind テキスト色クラス
}) {
  return (
    <div className="flex flex-col items-center gap-2">
      <div className={`text-xs font-black tracking-widest ${accent}`}>{label}</div>
      <div className="flex gap-2 justify-center min-h-[6rem]">
        {cards.map((card, i) => (
          <CardFace
            key={i}
            card={card}
            visible={i < visibleCount}
            delay={i * 300}
          />
        ))}
        {/* 3枚目スロット（まだカードがない場合は空欄） */}
        {cards.length < 3 && visibleCount >= 2 && (
          <div className="w-14 h-20 md:w-16 md:h-24 rounded-xl border-2 border-dashed border-border opacity-30" />
        )}
      </div>
      <div className={`text-2xl font-black tabular-nums ${accent}`}>{score}</div>
    </div>
  );
}

// ============================================================
// メインコンポーネント
// ============================================================
export default function KtmBaccaratGame({
  userDiscordId,
  userDisplayName,
  userCoins,
  onBalanceChange,
}: BaccaratGameProps) {
  const [phase, setPhase] = useState<GamePhase>('IDLE');
  const [selectedBet, setSelectedBet] = useState<BetTarget>('PLAYER');
  // 入力中は空欄を許容するため文字列で保持し、送信時に検証する（空欄・不正値は送信不可）。
  const [betAmountInput, setBetAmountInput] = useState<string>('100');
  const [lastBetAmount, setLastBetAmount] = useState<number>(0);
  const [showHighBetConfirm, setShowHighBetConfirm] = useState(false);
  const [lastResult, setLastResult] = useState<BaccaratResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // アニメーション用の「現在何枚見えているか」
  const [playerVisible, setPlayerVisible] = useState(0);
  const [bankerVisible, setBankerVisible] = useState(0);

  const dealTimersRef = useRef<NodeJS.Timeout[]>([]);

  // ============================================================
  // クイックベットボタン用ヘルパー
  // ============================================================
  const QUICK_BETS = [10, 100, 500, 1000];

  // ============================================================
  // ベット額の検証（表示・確認用。判定・保存値は従来どおりサーバー側）
  // ============================================================
  const isLoggedIn = Boolean(userDiscordId || userDisplayName);
  const parsedBetAmount = betAmountInput.trim() === '' ? NaN : Number(betAmountInput);
  const isValidBetAmount =
    Number.isInteger(parsedBetAmount) && parsedBetAmount >= 10 && parsedBetAmount <= userCoins;
  const betAmountError =
    betAmountInput.trim() === ''
      ? 'ベット額を入力してください（最低10コイン）。'
      : !Number.isInteger(parsedBetAmount)
        ? 'ベット額は整数で入力してください。'
        : parsedBetAmount < 10
          ? '最低10コイン以上でベットしてください。'
          : parsedBetAmount > userCoins
            ? `コインが足りません（所持: ${userCoins.toLocaleString()}🪙 / 必要: ${parsedBetAmount.toLocaleString()}🪙）`
            : null;
  // MAX（全額）を含む、残高の50%超の高額ベットは確認を挟む。
  const isHighBet = isValidBetAmount && userCoins > 0 && parsedBetAmount > userCoins * 0.5;
  const highBetPercent = userCoins > 0 && Number.isFinite(parsedBetAmount)
    ? Math.round((parsedBetAmount / userCoins) * 1000) / 10
    : 0;

  // ============================================================
  // ゲーム実行
  // ============================================================
  const handleDealClick = () => {
    if (phase !== 'IDLE') return;
    if (!isLoggedIn) {
      setErrorMsg('Discordログインが必要です。');
      return;
    }
    if (!isValidBetAmount) {
      setErrorMsg(betAmountError || 'ベット額を確認してください。');
      return;
    }
    if (isHighBet) {
      setShowHighBetConfirm(true);
      return;
    }
    void executeDeal(parsedBetAmount);
  };

  const executeDeal = async (betAmount: number) => {
    if (phase !== 'IDLE') return;
    if (!isLoggedIn) {
      setErrorMsg('Discordログインが必要です。');
      return;
    }
    if (!Number.isInteger(betAmount) || betAmount < 10 || betAmount > userCoins) {
      setErrorMsg(betAmountError || 'ベット額を確認してください。');
      return;
    }

    setLastBetAmount(betAmount);
    setErrorMsg(null);
    setLastResult(null);
    setPhase('DEALING');
    setPlayerVisible(0);
    setBankerVisible(0);

    try {
      const res = await fetch('/api/bet/baccarat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discordId: userDiscordId,
          playerName: userDisplayName,
          bet: selectedBet,
          amount: betAmount,
        }),
      });

      const data: BaccaratResponse = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || '通信に失敗しました');
      }

      // タイマーをクリア
      dealTimersRef.current.forEach(clearTimeout);
      dealTimersRef.current = [];

      // ── カードを1枚ずつ順番に表示するアニメーション ──
      // 配る順: PLAYER1 → BANKER1 → PLAYER2 → BANKER2 → (PLAYER3) → (BANKER3)
      const schedule = (fn: () => void, ms: number) => {
        const t = setTimeout(fn, ms);
        dealTimersRef.current.push(t);
      };

      schedule(() => setPlayerVisible(1), 300);
      schedule(() => setBankerVisible(1), 700);
      schedule(() => setPlayerVisible(2), 1100);
      schedule(() => setBankerVisible(2), 1500);

      let finalDelay = 1800;
      if (data.playerCards.length === 3) {
        schedule(() => setPlayerVisible(3), 2000);
        finalDelay = 2300;
      }
      if (data.bankerCards.length === 3) {
        schedule(() => setBankerVisible(3), finalDelay);
        finalDelay += 500;
      }

      // 結果表示
      schedule(() => {
        setPhase('RESULT');
        setLastResult(data);
        onBalanceChange(data.remainingCoins);
        if (data.isWin) {
          confetti({
            particleCount: data.bet === 'TIE' ? 150 : 80,
            spread: 70,
            origin: { y: 0.5 },
            colors: ['#f59e0b', '#3b82f6', '#ec4899', '#10b981'],
          });
        }
      }, finalDelay + 300);
    } catch (e: any) {
      setErrorMsg(e.message || 'エラーが発生しました');
      setPhase('IDLE');
    }
  };

  const handleReset = () => {
    dealTimersRef.current.forEach(clearTimeout);
    setPhase('IDLE');
    setLastResult(null);
    setPlayerVisible(0);
    setBankerVisible(0);
  };

  // ============================================================
  // 表示データ
  // ============================================================
  const displayPlayerCards: Card[] = lastResult?.playerCards ?? [];
  const displayBankerCards: Card[] = lastResult?.bankerCards ?? [];
  const displayPlayerScore = lastResult?.playerScore ?? 0;
  const displayBankerScore = lastResult?.bankerScore ?? 0;

  const BET_CONFIGS: { id: BetTarget; label: string; subLabel: string; odds: string; accent: string; bg: string; selectedBg: string }[] = [
    // 2026-09-23: 本場のバカラと同じ並び（左BANKER / 中央TIE / 右PLAYER）へ入れ替え。
    { id: 'BANKER', label: 'BANKER', subLabel: 'バンカー',   odds: '×1.95', accent: 'text-danger-700', bg: 'bg-danger-50 border-danger-edge', selectedBg: 'bg-danger-600 border-danger-edge-strong text-white' },
    { id: 'TIE',    label: 'TIE',    subLabel: 'タイ',       odds: '×9.0',  accent: 'text-success-700', bg: 'bg-success-50 border-success-edge', selectedBg: 'bg-success-600 border-success-edge-strong text-white' },
    { id: 'PLAYER', label: 'PLAYER', subLabel: 'プレイヤー', odds: '×2.00', accent: 'text-secondary-700', bg: 'bg-secondary-50 border-secondary-edge', selectedBg: 'bg-secondary-600 border-secondary-edge-strong text-white' },
  ];

  // 結果アクセント
  const resultAccent = lastResult
    ? lastResult.isPush
      ? 'bg-surface-subtle border-stone-400 text-foreground-subtle'
      : lastResult.isWin
        ? 'bg-primary-100 border-primary-edge-strong text-primary-900'
        : 'bg-danger-100 border-danger-edge text-danger-900'
    : '';

  return (
    <div className="space-y-5">
      {/* ヘッダー */}
      <div className="text-center space-y-1">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary-500/20 text-primary-900 text-xs font-black border border-primary-edge-strong/30">
          <Sparkles size={12} className="text-primary-600" />
          KTM バカラ
        </div>
        <p className="text-xs text-muted-strong font-medium">本格8デッキ（トランプ8組を使用） / PLAYER×2.00倍 / BANKER×1.95倍 / TIE×9.0倍</p>
        <p className="text-[11px] text-muted-strong font-medium">PLAYER＝プレイヤー側の勝ち、 BANKER＝バンカー側の勝ち、 TIE＝引き分けに賭けます（自分がカードを引くわけではありません）。「×◯倍」は当たったときの払い戻し倍率です。</p>
      </div>

      {/* エラー表示 */}
      {errorMsg && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-danger-100 border border-danger-edge text-danger-800 text-xs font-bold">
          <AlertCircle size={14} />
          {errorMsg}
        </div>
      )}

      {/* ── カードテーブル ── */}
      <div className="rounded-3xl overflow-hidden border-2 border-border bg-gradient-to-b from-success-800 to-success-900 shadow-lg">
        {/* フェルト面 */}
        <div className="p-6 flex items-center justify-around gap-4">
          {/* BANKER側 */}
          <CardRow
            label="BANKER"
            cards={displayBankerCards}
            score={displayBankerScore}
            visibleCount={bankerVisible}
            accent="text-danger-300"
          />

          {/* 中央スコアボード */}
          <div className="flex flex-col items-center gap-2 text-white">
            <div className="text-4xl">🃏</div>
            {phase === 'RESULT' && lastResult && (
              <div className={`px-3 py-1.5 rounded-xl text-xs font-black border-2 text-center min-w-[70px] ${resultAccent}`}>
                {lastResult.isPush
                  ? '🤝 PUSH'
                  : lastResult.result === 'TIE'
                    ? '🤝 TIE'
                    : lastResult.result === 'PLAYER'
                      ? '🔵 PLAYER'
                      : '🔴 BANKER'}
              </div>
            )}
            {lastResult?.isNatural && (
              <div className="text-xs font-black text-primary-300 animate-pulse">⚡ NATURAL!</div>
            )}
          </div>

          {/* PLAYER側 */}
          <CardRow
            label="PLAYER"
            cards={displayPlayerCards}
            score={displayPlayerScore}
            visibleCount={playerVisible}
            accent="text-secondary-300"
          />
        </div>
      </div>

      {/* ── 結果バナー ── */}
      {phase === 'RESULT' && lastResult && (
        <div className={`px-4 py-3 rounded-2xl border-2 text-sm font-black text-center ${resultAccent}`}>
          {lastResult.message}
          {lastResult.isPush && (
            <div className="text-xs font-normal mt-0.5 opacity-70">掛け金 {lastBetAmount.toLocaleString()}コインは返還されます</div>
          )}
        </div>
      )}

      {/* ── ベット選択 ── */}
      <div className="grid grid-cols-3 gap-2">
        {BET_CONFIGS.map(cfg => (
          <button
            key={cfg.id}
            type="button"
            onClick={() => phase === 'IDLE' && setSelectedBet(cfg.id)}
            disabled={phase !== 'IDLE'}
            className={`py-3 px-2 rounded-2xl border-2 text-center transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              selectedBet === cfg.id
                ? cfg.selectedBg + ' shadow-md scale-105'
                : cfg.bg + ' ' + cfg.accent + ' hover:scale-102'
            }`}
          >
            <div className="text-sm font-black">{cfg.label}</div>
            <div className="text-[10px] font-bold opacity-80">{cfg.subLabel}</div>
            <div className="text-xs font-black mt-0.5">{cfg.odds}</div>
          </button>
        ))}
      </div>

      {/* ── 金額入力 ── */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <label className="text-xs font-black text-foreground-subtle whitespace-nowrap">ベット額:</label>
          <input
            type="number"
            inputMode="numeric"
            value={betAmountInput}
            min={10}
            max={userCoins}
            placeholder="10以上"
            aria-invalid={phase === 'IDLE' && !isValidBetAmount}
            onChange={e => setBetAmountInput(e.target.value)}
            disabled={phase !== 'IDLE'}
            className="flex-1 px-3 py-2 rounded-xl border-2 border-border bg-surface text-foreground font-black text-sm text-right focus:border-primary-edge-strong focus:outline-none disabled:opacity-50"
          />
          <span className="text-xs text-muted-strong font-bold whitespace-nowrap">🪙</span>
        </div>
        {phase === 'IDLE' && isLoggedIn && betAmountError && (
          <p className="text-[11px] font-bold text-danger-700" role="alert">{betAmountError}</p>
        )}

        {/* クイックベットボタン */}
        <div className="flex gap-1.5 flex-wrap">
          {QUICK_BETS.map(q => (
            <button
              key={q}
              type="button"
              onClick={() => setBetAmountInput(String(Math.min(q, userCoins)))}
              disabled={phase !== 'IDLE' || userCoins < q}
              className="px-2.5 py-1 rounded-xl bg-surface-hover hover:bg-stone-300 text-foreground-subtle font-black text-xs transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              {q.toLocaleString()}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setBetAmountInput(String(userCoins))}
            disabled={phase !== 'IDLE' || !isLoggedIn || userCoins < 10}
            className="px-2.5 py-1 rounded-xl bg-primary-200 hover:bg-primary-300 text-primary-900 font-black text-xs transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            MAX
          </button>
        </div>
      </div>

      {/* ── アクションボタン ── */}
      {phase === 'IDLE' || phase === 'DEALING' ? (
        <button
          type="button"
          onClick={handleDealClick}
          disabled={phase === 'DEALING' || !isLoggedIn || !isValidBetAmount}
          className="w-full py-4 rounded-2xl bg-gradient-to-r from-primary-500 to-primary-500 hover:from-primary-600 hover:to-primary-600 disabled:opacity-60 disabled:cursor-not-allowed text-stone-950 font-black text-base shadow-md transition transform active:scale-95 cursor-pointer flex items-center justify-center gap-2"
        >
          {phase === 'DEALING' ? (
            <>
              <RefreshCw size={18} className="animate-spin" />
              ディーリング中...
            </>
          ) : !isLoggedIn ? (
            <>Discordログインが必要です</>
          ) : !isValidBetAmount ? (
            <>{betAmountInput.trim() === '' ? 'ベット額を入力してください' : 'ベット額を確認してください'}</>
          ) : (
            <>
              <Zap size={18} />
              DEAL（{parsedBetAmount.toLocaleString()}🪙 ベット）
            </>
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={handleReset}
          className="w-full py-4 rounded-2xl bg-gradient-to-r from-stone-600 to-stone-700 hover:from-stone-700 hover:to-stone-800 text-white font-black text-base shadow-md transition transform active:scale-95 cursor-pointer flex items-center justify-center gap-2"
        >
          <RefreshCw size={18} />
          もう一度プレイ
        </button>
      )}

      {/* 残高表示 */}
      <div className="text-center text-xs font-bold text-muted-strong">
        💰 現在の残高:{' '}
        <strong className="text-primary-700 font-mono text-sm">
          {(lastResult ? lastResult.remainingCoins : userCoins).toLocaleString()}
        </strong>{' '}
        コイン
      </div>

      {/* ルール説明 */}
      <div className="p-3 rounded-2xl bg-surface-subtle border border-border text-[10px] text-muted-strong font-medium leading-relaxed">
        <strong className="text-foreground-subtle">🃏 バカラ基本ルール:</strong> PLAYER・BANKERに各2枚配り、合計の下一桁（9が最高）が大きい方が勝ち。
        0〜5点の場合は3枚目をドロー（＝もう1枚引く。本格ルール準拠で、引くかどうかは自動で決まります）。
        最初の2枚で8・9点が出ると「ナチュラル」といって3枚目を引かずに即勝負になります。
        TIEは引き分け（PLAYER/BANKERに賭けていた場合はプッシュ＝掛け金がそのまま返還されます）。
      </div>

      {/* 高額ベット（MAX含む・残高50%超）の確認 */}
      <ConfirmDialog
        open={showHighBetConfirm}
        title="高額ベットの確認"
        message={[
          `ベット先: ${selectedBet}`,
          `ベット額: ${Number.isFinite(parsedBetAmount) ? parsedBetAmount.toLocaleString() : '—'}コイン（残高 ${userCoins.toLocaleString()}コインの約${highBetPercent}%）`,
          '',
          '負けた場合、ベット額は戻りません。この金額でDEALしますか？',
        ].join('\n')}
        confirmLabel="この金額でDEALする"
        onCancel={() => setShowHighBetConfirm(false)}
        onConfirm={() => {
          setShowHighBetConfirm(false);
          void executeDeal(parsedBetAmount);
        }}
      />
    </div>
  );
}
