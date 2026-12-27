"use client";

import React, { useState, useMemo } from 'react';
import { toast } from '../../components/Toaster';
import confetti from 'canvas-confetti';
import { useCurrentUser } from '../../hooks/useCurrentUser';
import { calculateBetOdds } from '../../lib/betOdds';
import OmikujiModal, { OmikujiData } from './components/OmikujiModal';
import ScratchModal, { ScratchResultData } from './components/ScratchModal';
import KtmSlotGame from './components/KtmSlotGame';
import KtmBaccaratGame from './components/KtmBaccaratGame';
import KtmMinesGame from './components/KtmMinesGame';
import KtmPlinkoGame from './components/KtmPlinkoGame';
import { useCasinoData } from './_casino/useCasinoData';
import type { CasinoTab, MiniGameType } from './_casino/types';
import CasinoHero from './_casino/CasinoHero';
import CasinoTabNav from './_casino/CasinoTabNav';
import LuckyDayBanner from './_casino/LuckyDayBanner';
import UserStatusPanel from './_casino/UserStatusPanel';
import BetTab from './_casino/BetTab';
import ShopTab from './_casino/ShopTab';
import ProfitRankingTab from './_casino/ProfitRankingTab';
import CardsTab from './_casino/CardsTab';
import CoinGuide from './_casino/CoinGuide';
import TipModal from './_casino/TipModal';
import { CARDS_ADMIN_ONLY } from '../../lib/tradingCards';

// カジノ（勝敗予想・ゲーム・ショップ・長者番付）。データ取得は _casino/useCasinoData、表示は _casino/ の部品が持ち、
// ここはフォームの状態と操作（チップ・ボーナス受取・発動宣言・ベット・購入）だけを担う。
// 2026-10-07: 1,635行から分割（表示・動作は分割前と同じ）。ボタンの無かった模擬対戦の生成処理を削除、
// ジャックポットの仮の初期値（12,800）を削除。
export default function CasinoPage() {
  const { user, loading: userLoading, loginWithDiscord, logout, refreshUser } = useCurrentUser();
  const [activeTab, setActiveTab] = useState<CasinoTab>('bet');
  const [activeMiniGame, setActiveMiniGame] = useState<MiniGameType>('slot');
  const canSeeCardsTab = !CARDS_ADMIN_ONLY || !!user?.isAdmin;
  // ルールページ等からのリンク（/casino?tab=games など）で該当タブを開けるようにする。
  // useSearchParams は Suspense 境界の追加が必要になるため、初回だけ URL を読む形にしている。
  React.useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (tab && ['bet', 'games', 'shop', 'cards', 'profit', 'slot', 'plinko', 'mines', 'baccarat'].includes(tab)) {
      if (tab === 'cards' && !canSeeCardsTab) return;
      setActiveTab(tab as CasinoTab);
      if (['slot', 'plinko', 'mines', 'baccarat'].includes(tab)) {
        setActiveMiniGame(tab as MiniGameType);
      }
    }
  }, [canSeeCardsTab]);
  const {
    ranking, activeMatch, loading, inventory, lastRescueMonth, userStreak, userMaxStreak, allPlayersList, betStats,
    timeLeftSeconds, isBetLocked, myBet, fetchBetData, fetchInventory,
  } = useCasinoData(user);

  const [betTeam, setBetTeam] = useState<'BLUE' | 'RED'>('BLUE');
  const [betAmount, setBetAmount] = useState<number>(100);
  const [betMessage, setBetMessage] = useState<string | null>(null);
  const [shopMessage, setShopMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  // 🎯 すでに投票済みのチームがあれば、両建てを防ぐために betTeam を自動選択
  React.useEffect(() => {
    if (myBet?.team && (myBet.team === 'BLUE' || myBet.team === 'RED')) {
      setBetTeam(myBet.team);
    }
  }, [myBet?.team]);

  // 🎰 おみくじモーダル用ステート
  const [isOmikujiOpen, setIsOmikujiOpen] = useState<boolean>(false);
  const [omikujiData, setOmikujiData] = useState<OmikujiData | null>(null);

  // 🥠 スクラッチくじモーダル用ステート
  const [isScratchOpen, setIsScratchOpen] = useState<boolean>(false);
  const [scratchData, setScratchData] = useState<ScratchResultData | null>(null);

  // 🪙 チップ送金モーダル用ステート
  const [isTipModalOpen, setIsTipModalOpen] = useState<boolean>(false);
  const [tipToPlayer, setTipToPlayer] = useState<string>('');
  const [tipAmount, setTipAmount] = useState<number>(100);
  const [tipMessage, setTipMessage] = useState<string>('');
  const [isTipSubmitting, setIsTipSubmitting] = useState<boolean>(false);

  // 実効プレイヤー名（ログインユーザー優先）
  const activePlayerName = user?.displayName || '';

  const triggerCelebration = () => {
    try {
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#f59e0b', '#3b82f6', '#ec4899', '#10b981'],
      });
    } catch {}
  };

  // 贈呈前の確認（相手・金額・残高%・Discord公開通知・取消不可）は TipModal 側で挟む。
  const handleSendTip = async () => {
    if (!user) {
      toast.error('コインを贈るにはDiscordログインが必要です。');
      return;
    }
    if (!tipToPlayer.trim()) {
      toast.error('コインを贈る相手を選択または入力してください。');
      return;
    }
    if (!Number.isFinite(tipAmount) || tipAmount <= 0) {
      toast.error('贈るコインは1コイン以上で指定してください。');
      return;
    }
    if (typeof user.coins === 'number' && tipAmount > user.coins) {
      toast.error(`残高（${user.coins.toLocaleString()}コイン）を超える金額は贈れません。`);
      return;
    }

    try {
      setIsTipSubmitting(true);
      const res = await fetch('/api/bet/tip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromDiscordId: user.discordId,
          fromName: activePlayerName || user.username,
          toName: tipToPlayer.trim(),
          amount: tipAmount,
          message: tipMessage.trim(),
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        triggerCelebration();
        // data.message はチップに添えたメッセージ本文（デフォルト「ナイスプレイ！」）であり
        // 送金結果ではないため、送金完了を示す文言として組み立てて表示する。
        toast.success(`✅ ${data.to} さんに ${data.amount}コイン を送りました！`);
        setIsTipModalOpen(false);
        setTipMessage('');
        fetchBetData();
        refreshUser();
      } else {
        toast.error(data.error || 'コイン贈呈に失敗しました。');
      }
    } catch (e: any) {
      toast.error('エラーが発生しました: ' + e.message);
    } finally {
      setIsTipSubmitting(false);
    }
  };

  // リアルタイム動的オッズ（パリミュチュエル方式：投票比率に反比例）
  // ⚠️ ここでの算出はあくまで「表示用の見積もり」。実際に適用されるオッズは
  // サーバーが POST /api/bet の中で再計算した値（レスポンスの data.odds）である。
  const calculatedOdds = useMemo(
    () => calculateBetOdds(betStats?.blueAmount ?? 0, betStats?.redAmount ?? 0),
    [betStats]
  );

  // ⚔️ 現在のログインユーザーがこの試合の出場選手（BLUE / RED）かどうかを判定
  const isParticipant = useMemo(() => {
    if (!activeMatch || !user) return false;
    const matchPlayers = [...(activeMatch.teamBlue || []), ...(activeMatch.teamRed || [])];
    const userIdentifiers = [
      user.displayName?.toLowerCase().trim(),
      user.username?.toLowerCase().trim(),
      user.discordId?.trim()
    ].filter(Boolean);

    return matchPlayers.some((p: any) => {
      const pName = (p.name || '').toLowerCase().trim();
      const pDiscordId = p.discordId || p.discord_id;
      return userIdentifiers.some(id => id === pName || (pDiscordId && id === pDiscordId));
    });
  }, [activeMatch, user]);

  const handleClaimBonus = async (type: 'daily' | 'rescue') => {
    if (!user) {
      toast.error('ボーナスを受け取るにはDiscordでログインしてください。');
      return;
    }
    try {
      const res = await fetch('/api/bet', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discordId: user.discordId,
          playerName: user.displayName || user.username,
          type
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        if (type === 'daily' && data.omikuji) {
          setOmikujiData(data.omikuji);
          setIsOmikujiOpen(true);
        } else {
          triggerCelebration();
          toast.success(data.message);
        }
        fetchBetData();
        refreshUser();
      } else {
        toast.error(data.error || '受取に失敗しました。');
      }
    } catch (e: any) {
      toast.error('エラー: ' + e.message);
    }
  };

  const handleAnnounceTicket = async (item: any) => {
    // 投稿先・文面は /api/bet/shop/announce → lib/discordNotify.sendShopNotification の実態に合わせる。
    // 投稿先は #ショップ通知 チャンネル（環境変数で差し替え・Webhookフォールバックあり）。
    // 文面はサーバーが実際に消費した持ち物の名前・アイコンで組み立てるため、ここでは所持品の表示名で示す。
    const announcerName = activePlayerName || user?.username || '';
    const confirmMsg = [
      '【Discord発動宣言の確認】',
      '',
      '投稿先: Discord #ショップ通知 チャンネル（全体に公開されます）',
      '',
      '投稿文面:',
      `📣【特権発動宣言】${announcerName} さんが発動しました！`,
      `${item.icon || '🎟️'} ${item.name}`,
      '次回カスタム試合でこの特権が適用されます！',
      '進行役・対戦相手の皆様はルールのご確認をお願いします🔥',
      '',
      '※ このチケットは1枚消費されます。投稿後の取り消しはできません。',
      'この内容で宣言しますか？',
    ].join('\n');
    if (!confirm(confirmMsg)) {
      return;
    }
    try {
      const res = await fetch('/api/bet/shop/announce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discordId: user?.discordId,
          playerName: activePlayerName || user?.username,
          itemId: item.id,
          itemName: item.name,
          itemIcon: item.icon,
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        triggerCelebration();
        toast.success(data.message);
        fetchInventory();
      } else {
        toast.error(data.error || '発動宣言に失敗しました。');
      }
    } catch (e: any) {
      toast.error('エラー: ' + e.message);
    }
  };

  const handlePlaceBet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlayerName.trim() && !user?.discordId) {
      toast.error('Discordでログインするか、お名前を選択してください。');
      return;
    }
    if (isBetLocked) {
      toast.error('勝敗予想の受付はすでに締め切られています。試合終了をお待ちください。');
      return;
    }
    if (betAmount <= 0) {
      toast.error('1コイン以上の賭け金を指定してください。');
      return;
    }
    const teamLabel = betTeam === 'BLUE' ? '🟦 BLUEチーム' : '🟥 REDチーム';
    if (
      !confirm(
        `【ベット確認】\n対象: ${teamLabel}\n金額: ${betAmount.toLocaleString()} コイン\n\n※確定後は取り消しできません（予想が外れた場合、賭けコインは戻りません）。よろしいですか？`
      )
    ) {
      return;
    }

    try {
      setIsSubmitting(true);
      setBetMessage(null);
      // オッズはサーバー側で再計算される。ここでは送らない（改ざん防止）。
      const res = await fetch('/api/bet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discordId: user?.discordId,
          playerName: activePlayerName.trim() || user?.username,
          team: betTeam,
          amount: betAmount,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        triggerCelebration();
        setBetMessage(`🎉 【ベット完了】 ${data.playerName} さんが ${data.team} に ${data.amount}コイン 賭けました！ (確定オッズ: x${data.odds}倍＝的中時の払い戻し倍率 / 残高: ${data.remainingCoins}コイン)`);
        fetchBetData();
        refreshUser();
      } else {
        toast.error(data.error || 'ベットに失敗しました。');
      }
    } catch (e: any) {
      toast.error('エラーが発生しました: ' + e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBuyItem = async (itemId: string, itemName: string, price: number, quantity: number = 1) => {
    if (!user) {
      if (confirm('アイテムを購入するにはDiscordアカウントでログインが必要です。ログイン画面へ移動しますか？')) {
        loginWithDiscord('/casino');
      }
      return;
    }

    // 🥠 スクラッチくじの場合は即時削りAPIを呼び出し
    if (itemId === 'scratch_card') {
      if (!confirm(`「${itemName}」を ${price}コイン で購入して今すぐ削りますか？`)) {
        return;
      }
      try {
        const res = await fetch('/api/bet/scratch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            discordId: user.discordId,
            playerName: activePlayerName.trim() || user.username,
          }),
        });
        const data = await res.json();
        if (res.ok && data.success) {
          setScratchData(data);
          setIsScratchOpen(true);
        } else {
          toast.error(data.error || 'スクラッチくじの購入に失敗しました。');
        }
      } catch (e: any) {
        toast.error('エラー: ' + e.message);
      }
      return;
    }

    const totalPrice = price * quantity;
    const confirmMsg = quantity > 1
      ? `「${itemName}」を ${quantity}口（合計: ${totalPrice.toLocaleString()}コイン）でまとめ買いしますか？`
      : `「${itemName}」を ${price}コイン で購入しますか？`;

    if (!confirm(confirmMsg)) {
      return;
    }

    try {
      const res = await fetch('/api/bet/shop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discordId: user.discordId,
          playerName: activePlayerName.trim() || user.username,
          itemId,
          quantity,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        triggerCelebration();
        setShopMessage(data.message);
        fetchBetData();
        fetchInventory();
        refreshUser();
      } else {
        toast.error(data.error || '購入に失敗しました。');
      }
    } catch (e: any) {
      toast.error('エラー: ' + e.message);
    }
  };

  return (
    <div className="min-h-screen pb-16 bg-[#eae4d4] dark:bg-background text-[#201c2b] dark:text-foreground">
      <CasinoHero betStats={betStats} />

      <div className="max-w-[1200px] w-full mx-auto px-4 md:px-8 py-8 space-y-6">
        <CasinoTabNav activeTab={activeTab} setActiveTab={setActiveTab} showCardsTab={canSeeCardsTab} />
        <LuckyDayBanner />

        <UserStatusPanel
          user={user} userLoading={userLoading} lastRescueMonth={lastRescueMonth} userStreak={userStreak} userMaxStreak={userMaxStreak} inventory={inventory}
          handleClaimBonus={handleClaimBonus} setTipToPlayer={setTipToPlayer} setIsTipModalOpen={setIsTipModalOpen} logout={logout}
          handleAnnounceTicket={handleAnnounceTicket} loginWithDiscord={loginWithDiscord}
        />

        {activeTab === 'bet' && (
          <BetTab
            user={user} betStats={betStats} setTipToPlayer={setTipToPlayer} setIsTipModalOpen={setIsTipModalOpen} loginWithDiscord={loginWithDiscord}
            activeMatch={activeMatch} betTeam={betTeam} setBetTeam={setBetTeam} betAmount={betAmount} setBetAmount={setBetAmount}
            betMessage={betMessage} isSubmitting={isSubmitting} timeLeftSeconds={timeLeftSeconds} isBetLocked={isBetLocked}
            calculatedOdds={calculatedOdds} isParticipant={isParticipant} handlePlaceBet={handlePlaceBet} ranking={ranking}
            activePlayerName={activePlayerName} myBet={myBet} setActiveTab={setActiveTab}
          />
        )}

        {/* 🎮 ミニゲーム (4種集約) */}
        {(activeTab === 'games' || ['slot', 'plinko', 'mines', 'baccarat'].includes(activeTab)) && (
          <div className="space-y-5 animate-in fade-in duration-200">
            {!user && !userLoading && (
              <div className="p-4 rounded-2xl bg-[#5865F2]/10 border-2 border-[#5865F2]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs font-bold text-foreground leading-relaxed">
                  🔐 ミニゲームで遊ぶにはDiscordログインが必要です（コインの残高を使ってプレイします）。ゲームの見た目やルールはこのまま確認できますが、プレイ前に先にログインしてください。
                </p>
                <button
                  type="button"
                  onClick={() => loginWithDiscord('/casino')}
                  className="shrink-0 px-5 py-2.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white font-black text-xs transition-all shadow-sm cursor-pointer"
                >
                  Discordでログイン
                </button>
              </div>
            )}
            {/* ミニゲーム切り替えサブピル */}
            <div className="flex justify-center">
              <div className="inline-flex items-center gap-1 p-1 bg-surface-subtle dark:bg-stone-900 rounded-2xl border border-border shadow-2xs overflow-x-auto scrollbar-none">
                {[
                  { id: 'slot', label: '🎰 KTMスロット' },
                  { id: 'plinko', label: '💣 ジグスPlinko' },
                  { id: 'mines', label: '🌿 ブッシュ・スカウト' },
                  { id: 'baccarat', label: '🃏 バカラ' },
                ].map((g) => {
                  const currentSub = ['slot', 'plinko', 'mines', 'baccarat'].includes(activeTab) ? activeTab : activeMiniGame;
                  const isCurrent = currentSub === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setActiveMiniGame(g.id as MiniGameType);
                        setActiveTab('games');
                      }}
                      className={`px-3 sm:px-4 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
                        isCurrent
                          ? 'bg-primary-600 text-white shadow-xs'
                          : 'text-muted-strong hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ゲーム本体 */}
            {(() => {
              const currentSub = ['slot', 'plinko', 'mines', 'baccarat'].includes(activeTab) ? activeTab : activeMiniGame;
              if (currentSub === 'slot') {
                return (
                  <KtmSlotGame
                    userCoins={user?.coins ?? 0}
                    onBalanceChange={() => {
                      fetchBetData();
                      refreshUser();
                    }}
                  />
                );
              }
              if (currentSub === 'plinko') {
                return (
                  <KtmPlinkoGame
                    userCoins={user?.coins ?? 0}
                    isLoggedIn={!!user}
                    onBalanceChange={() => {
                      fetchBetData();
                      refreshUser();
                    }}
                  />
                );
              }
              if (currentSub === 'mines') {
                return (
                  <KtmMinesGame
                    userCoins={user?.coins ?? 0}
                    onBalanceChange={() => {
                      fetchBetData();
                      refreshUser();
                    }}
                  />
                );
              }
              if (currentSub === 'baccarat') {
                return (
                  <div className="bg-surface rounded-3xl p-5 md:p-7 border border-black/10 shadow-sm">
                    <KtmBaccaratGame
                      userDiscordId={user?.discordId}
                      userDisplayName={user?.displayName || user?.username}
                      userCoins={user?.coins ?? 0}
                      onBalanceChange={() => {
                        fetchBetData();
                        refreshUser();
                      }}
                    />
                  </div>
                );
              }
              return null;
            })()}
          </div>
        )}

        {activeTab === 'shop' && <ShopTab shopMessage={shopMessage} handleBuyItem={handleBuyItem} inventory={inventory} user={user} userLoading={userLoading} loginWithDiscord={loginWithDiscord} />}
        {activeTab === 'cards' && canSeeCardsTab && (
          <CardsTab
            userCoins={typeof user?.coins === 'number' ? user.coins : 0}
            onCoinsChanged={() => {
              refreshUser();
              fetchBetData();
            }}
          />
        )}
        {activeTab === 'profit' && <ProfitRankingTab myDiscordId={user?.discordId} />}

        <CoinGuide />
      </div>

      {isTipModalOpen && (
        <TipModal
          user={user} setTipToPlayer={setTipToPlayer} setIsTipModalOpen={setIsTipModalOpen} activePlayerName={activePlayerName}
          tipToPlayer={tipToPlayer} tipAmount={tipAmount} setTipAmount={setTipAmount} tipMessage={tipMessage} setTipMessage={setTipMessage}
          isTipSubmitting={isTipSubmitting} allPlayersList={allPlayersList} handleSendTip={handleSendTip}
        />
      )}

      {/* 🎰 デイリーおみくじ演出モーダル */}
      <OmikujiModal
        isOpen={isOmikujiOpen}
        onClose={() => setIsOmikujiOpen(false)}
        omikujiData={omikujiData}
        onClaimFinished={() => {
          fetchBetData();
          refreshUser();
        }}
      />

      {/* 🥠 スクラッチくじ削り演出モーダル */}
      <ScratchModal
        isOpen={isScratchOpen}
        onClose={() => {
          setIsScratchOpen(false);
          setScratchData(null);
          fetchBetData();
          refreshUser();
        }}
        resultData={scratchData}
        onFinished={() => {
          fetchBetData();
          refreshUser();
        }}
      />
    </div>
  );
}
