'use client';

import React, { useState, useEffect } from 'react';
import { MentorshipProfile } from '../api/mentorship/profiles/route';
import { displayLaneLabel } from './types';
import type { MentorshipMatch, SecretProposal, UserTierInfo } from './types';
import { MentorshipCard } from './MentorshipCard';
import { MentorshipProfileModal } from './MentorshipProfileModal';
import { MentorshipRequestModal } from './MentorshipRequestModal';
import { MentorshipKickoffModal } from './MentorshipKickoffModal';
import { MentorshipGuidelinesModal } from './MentorshipGuidelinesModal';
import { SecretMatchmakerModal, formatOfferDate } from './SecretMatchmakerModal';
import { toast } from '../../components/Toaster';
import { MENTORSHIP_FIRST_PROFILE_BONUS_COINS, COIN_UNIT } from '../../lib/constants/rewards';
import ScrollToTopButton from '../../components/ScrollToTopButton';
import ConfirmDialog from '../../components/ConfirmDialog';
import { OfficialLaneIcon } from '../../components/OfficialLaneIcon';
import { HeartHandshake, Sparkles, Plus, Search, Shield, Award, Users, Swords, BookOpen, MessageSquare, Rocket, Leaf, Star, ExternalLink, RefreshCw } from 'lucide-react';


// 未ログイン時の案内先。ログイン後はこのページへ戻る
const MENTORSHIP_LOGIN_HREF = '/api/auth/discord?returnTo=/mentorship';

const LANE_FILTERS = [
  { id: 'ALL', label: '🌐 全て' },
  { id: 'TOP', label: 'TOP' },
  { id: 'JUNGLE', label: 'JG' },
  { id: 'MID', label: 'MID' },
  { id: 'BOT', label: 'ADC' },
  { id: 'SUPPORT', label: 'SUP' },
];

export default function MentorshipHubPanel() {
  // 初期タブは先輩一覧（教えてくれる人をまず探せるように。2026-12-27）
  const [activeTab, setActiveTab] = useState<'PUPIL' | 'MENTOR' | 'MATCHES'>('MENTOR');
  const [laneFilter, setLaneFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  // 初期OFF: 初期ONだと直近60日に活動記録のない新規メンバーのカードが最初から隠れ、
  // 「投稿が消えた」と誤解される（2026-12-27）。一覧は全件取得済みで、並び順でも
  // 募集中・アクティブなカードが先に来るため、初期OFFでも実害はない。
  const [activeOnly, setActiveOnly] = useState(false);
  const [recruitingOnly, setRecruitingOnly] = useState(false);
  const [profiles, setProfiles] = useState<MentorshipProfile[]>([]);
  const [matches, setMatches] = useState<MentorshipMatch[]>([]);
  const [pendingReceived, setPendingReceived] = useState<MentorshipMatch[]>([]);
  const [pendingSent, setPendingSent] = useState<MentorshipMatch[]>([]);
  const [myDiscordId, setMyDiscordId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // プロフィール編集・作成モーダル管理
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<MentorshipProfile | null>(null);

  // 申請送信モーダル管理
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [targetRequestProfile, setTargetRequestProfile] = useState<MentorshipProfile | null>(null);

  // 先輩引き受け確認モーダル管理
  const [claimTargetProfile, setClaimTargetProfile] = useState<MentorshipProfile | null>(null);
  const [claimMessageInput, setClaimMessageInput] = useState('');
  const [isSubmittingClaim, setIsSubmittingClaim] = useState(false);

  // 🍃 円満解散確認モーダル管理（ブラウザ標準 prompt() の置き換え。2026-12-27）
  const [cancelTargetMatch, setCancelTargetMatch] = useState<MentorshipMatch | null>(null);
  const [cancelReasonInput, setCancelReasonInput] = useState('');
  const [isSubmittingCancel, setIsSubmittingCancel] = useState(false);

  // 🚀 キックオフガイドモーダル管理
  const [isKickoffModalOpen, setIsKickoffModalOpen] = useState(false);
  const [selectedKickoffMatch, setSelectedKickoffMatch] = useState<MentorshipMatch | null>(null);

  // 📜 先輩・後輩心得モーダル管理
  const [isGuidelinesModalOpen, setIsGuidelinesModalOpen] = useState(false);

  // ⭐ 匿名レビューモーダル管理

  // 🤖 シークレットお見合い便モーダル管理
  const [isSecretMatchmakerOpen, setIsSecretMatchmakerOpen] = useState(false);
  const [myProposals, setMyProposals] = useState<SecretProposal[]>([]);
  const [isRespondingProposal, setIsRespondingProposal] = useState(false);

  // 💬 Discord同期ステート
  const [isSyncingDiscord, setIsSyncingDiscord] = useState(false);

  // 🤝 承諾処理中ステート（二重クリック・多重送信完全防止）
  const [acceptingMatchId, setAcceptingMatchId] = useState<string | null>(null);
  // ⚡ 期間延長処理中ステート（送信中は無効化して二重送信を防ぐ。第8弾5）
  const [extendingMatchId, setExtendingMatchId] = useState<string | null>(null);
  // 承諾・期間延長の実行前確認（相手名・実行内容・スレッド作成の有無を明示。第8弾5）
  const [confirmAction, setConfirmAction] = useState<{
    kind: 'accept' | 'proposal' | 'extend';
    matchId: string;
    partnerName: string;
    durationLabel?: string;
    isMentor?: boolean;
  } | null>(null);
  // 🎓 フォーラム専用スレッド作成中ステート
  const [creatingThreadMatchId, setCreatingThreadMatchId] = useState<string | null>(null);
  // 👑 先輩資格ステート（常連・経験者判定）
  const [canBeMentor, setCanBeMentor] = useState(true);
  const [userTier, setUserTier] = useState<UserTierInfo | null>(null);

  // お見合い回答処理（承諾 / 個別見送り / 全て見送り）
  const handleRespondProposal = async (decision: 'ACCEPT' | 'DECLINE' | 'DECLINE_ALL', targetMatchId?: string) => {
    if (isRespondingProposal) return; // 送信中の二重送信ガード（第8弾5）
    if (decision === 'DECLINE') {
      if (!confirm('このお見合いを見送りますか？\n※見送っても相手には一切通知されません。')) return;
    } else if (decision === 'DECLINE_ALL') {
      if (!confirm('今回届いたお見合い便をすべて見送りますか？\n※見送っても相手には一切通知されません。')) return;
    }

    const matchIdToUse = targetMatchId || (myProposals.length === 1 ? myProposals[0].matchId : undefined);
    if (decision !== 'DECLINE_ALL' && !matchIdToUse) return;

    setIsRespondingProposal(true);
    try {
      const res = await fetch('/api/mentorship/matchmaker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'RESPOND_OFFER',
          matchId: matchIdToUse,
          decision,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        if (decision === 'DECLINE' || decision === 'DECLINE_ALL') {
          toast.success('見送りを記録しました（相手には通知されません）');
        } else if (data.isBothAccepted) {
          toast.success('🎉 お見合い成立！双方が話してみたいを選びました！');
          if (data.threadUrl) window.open(data.threadUrl, '_blank');
        } else {
          const isUserMentor = myProposals.find((p: SecretProposal) => p.matchId === matchIdToUse)?.isMentor ?? myProposals[0]?.isMentor;
          const partnerRole = isUserMentor ? '後輩' : '先輩';
          toast.success(`👍 「話してみたい」を記録しました！${partnerRole}へオファーを届けました`);
        }
        setMyProposals([]);
        fetchMatches();
        fetchMyProposal();
      } else {
        toast.error(data.error || '処理に失敗しました');
      }
    } catch {
      toast.error('通信エラーが発生しました');
    } finally {
      setIsRespondingProposal(false);
    }
  };

  // 専用Discordスレッドの作成
  const handleCreateThread = async (matchId: string) => {
    setCreatingThreadMatchId(matchId);
    try {
      const res = await fetch('/api/mentorship/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CREATE_THREAD',
          matchId,
        }),
      });
      const data = await res.json();
      if (data.ok && data.threadUrl) {
        toast.success('🎓 専用指導チャット（フォーラムスレッド）を作成しました！');
        window.open(data.threadUrl, '_blank');
        fetchMatches();
      } else {
        toast.error(data.error || 'スレッド作成に失敗しました');
      }
    } catch {
      toast.error('通信エラーが発生しました');
    } finally {
      setCreatingThreadMatchId(null);
    }
  };

  // Discord募集板の即時同期
  const handleSyncDiscord = async () => {
    setIsSyncingDiscord(true);
    try {
      const res = await fetch('/api/mentorship/sync-discord', { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        toast.success('💬 Discordの教えて先輩募集板を最新状態に同期しました！');
      } else {
        toast.error(data.error || 'Discord同期に失敗しました');
      }
    } catch {
      toast.error('通信エラーが発生しました');
    } finally {
      setIsSyncingDiscord(false);
    }
  };


  // プロフィール一覧の取得
  const fetchProfiles = async () => {
    setIsLoading(true);
    setFetchError(null);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
      const res = await fetch('/api/mentorship/profiles?status=ALL', { signal: controller.signal });
      clearTimeout(timeoutId);
      const data = await res.json();
      if (data.ok) {
        setProfiles(data.profiles || []);
        setMyDiscordId(data.myDiscordId || null);
        if (data.isAdmin !== undefined) {
          setIsAdmin(Boolean(data.isAdmin));
        }
        if (data.canBeMentor !== undefined) {
          setCanBeMentor(Boolean(data.canBeMentor));
        }
        if (data.userTier !== undefined) {
          setUserTier(data.userTier);
        }
      } else {
        throw new Error(data.error || '自己紹介カードの取得に失敗しました');
      }
    } catch (err: any) {
      console.error('Failed to fetch mentorship profiles:', err);
      if (err.name === 'AbortError') {
        setFetchError('データの取得がタイムアウト（10秒）しました。通信状況をご確認のうえ再度お試しください。');
      } else {
        setFetchError(err.message || '自己紹介カードの取得に失敗しました');
      }
    } finally {
      clearTimeout(timeoutId);
      setIsLoading(false);
    }
  };

  // マッチ一覧 & 申請一覧の取得
  const fetchMatches = async () => {
    try {
      const res = await fetch('/api/mentorship/matches');
      const data = await res.json();
      if (data.ok) {
        setMatches(data.matches || []);
        setPendingReceived(data.pendingReceived || []);
        setPendingSent(data.pendingSent || []);
        if (data.isAdmin !== undefined) {
          setIsAdmin(Boolean(data.isAdmin));
        }
      }
    } catch (err) {
      console.error('Failed to fetch matches:', err);
    }
  };

  // 匿名レビュー集計の取得

  // 自分宛てのお見合いオファー取得
  const fetchMyProposal = async () => {
    try {
      const res = await fetch('/api/mentorship/matchmaker');
      const data = await res.json();
      if (data.ok) {
        if (Array.isArray(data.myProposals) && data.myProposals.length > 0) {
          setMyProposals(data.myProposals);
        } else if (data.myProposal) {
          setMyProposals([data.myProposal]);
        } else {
          setMyProposals([]);
        }
      }
    } catch (err) {
      // ログイン前等の場合はスキップ
    }
  };

  useEffect(() => {
    fetchProfiles();
    fetchMatches();
    fetchMyProposal();
  }, []);

  // 🛠️ 管理者専用: 任意の先輩・後輩マッチ・申請を強制削除
  const handleAdminDeleteMatch = async (matchId: string) => {
    if (!confirm('【管理者操作】この先輩・後輩マッチ（または申請）をデータベースから完全に削除しますか？\n進行中の場合は両者のカードがOPENに戻ります。')) {
      return;
    }
    try {
      const res = await fetch(`/api/mentorship/matches?id=${matchId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.ok) {
        toast.success('🛠️ 【管理者権限】マッチ/申請を強制削除しました');
        fetchProfiles();
        fetchMatches();
      } else {
        toast.error(data.error || '削除に失敗しました');
      }
    } catch (err) {
      toast.error('エラーが発生しました');
    }
  };

  // プロフィールの保存
  const handleSaveProfile = async (profileData: Partial<MentorshipProfile>) => {
    try {
      const res = await fetch('/api/mentorship/profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profileData),
      });
      const data = await res.json();
      if (data.ok) {
        if (data.isFirstTimeBonus) {
          // 紙吹雪＆初回ボーナス祝勝トースト
          try {
            const confetti = (await import('canvas-confetti')).default;
            confetti({
              particleCount: 100,
              spread: 70,
              origin: { y: 0.6 },
            });
          } catch (_) {}
          toast.success(`🎉 初回作成ボーナス +${data.bonusCoins || 500}コインを獲得しました！カードを公開しました。`);
        } else {
          toast.success('🪪 自己紹介カードを公開・更新しました！');
        }
        fetchProfiles();
      } else {
        // 失敗をモーダル側へ伝える（閉じずに入力を保持してエラー表示するため。第8弾14）
        throw new Error(data.error || '保存に失敗しました');
      }
    } catch (err: any) {
      throw new Error(err?.message || 'エラーが発生しました');
    }
  };

  // プロフィールの削除
  const handleDeleteProfile = async (profileId: string) => {
    if (!confirm('この自己紹介カードを削除しますか？')) return;
    try {
      const res = await fetch(`/api/mentorship/profiles?id=${profileId}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.ok) {
        toast.success('カードを削除しました');
        fetchProfiles();
      } else {
        toast.error(data.error || '削除に失敗しました');
      }
    } catch (err) {
      toast.error('エラーが発生しました');
    }
  };

  // オファーモーダルを開く または 後輩カードの場合は先輩引き受けモーダルを開く
  const handleOffer = async (targetProfile: MentorshipProfile) => {
    if (targetProfile.role_type === 'PUPIL') {
      setClaimTargetProfile(targetProfile);
      setClaimMessageInput('');
      return;
    }

    setTargetRequestProfile(targetProfile);
    setIsRequestModalOpen(true);
  };

  // 先輩引き受け確定送信
  const handleConfirmClaimMentor = async () => {
    if (!claimTargetProfile || isSubmittingClaim) return;
    setIsSubmittingClaim(true);
    try {
      const res = await fetch('/api/mentorship/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CLAIM_MENTOR',
          targetProfileId: claimTargetProfile.id,
          message: claimMessageInput.trim(),
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(data.message || '🎉 先輩・後輩ペアが成立しました！');
        if (data.threadUrl) {
          window.open(data.threadUrl, '_blank');
        }
        setClaimTargetProfile(null);
        setClaimMessageInput('');
        fetchMatches();
        fetchProfiles();
      } else {
        toast.error(data.error || '先輩の引き受けに失敗しました');
      }
    } catch (err) {
      toast.error('通信エラーが発生しました');
    } finally {
      setIsSubmittingClaim(false);
    }
  };

  // 申請を送信
  const handleSendRequest = async (
    targetProfileId: string,
    message: string,
    durationKey: string = '30_DAYS',
    autoRenew: boolean = false,
    // ⚠️ 2026-09-30 追加: サーバーは commStyle を受け取りDBにも保存していたが、
    // UIから送っていなかったため全員 'VC_ACTIVE'(通話歓迎)で固定されていた。
    commStyle: string = 'VC_ACTIVE'
  ) => {
    try {
      const res = await fetch('/api/mentorship/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'APPLY',
          targetProfileId,
          message,
          durationKey,
          autoRenew,
          commStyle,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(data.message || '申請を送信しました！');
        fetchMatches();
      } else {
        // 失敗をモーダル側へ伝える（閉じずに入力を保持してエラー表示するため。第8弾14）
        throw new Error(data.error || '申請の送信に失敗しました');
      }
    } catch (err: any) {
      throw new Error(err?.message || 'エラーが発生しました');
    }
  };

  // 届いた申請を承諾
  const handleAcceptRequest = async (matchId: string) => {
    if (acceptingMatchId) return; // 二重クリック・連打完全防止
    setAcceptingMatchId(matchId);
    try {
      const res = await fetch('/api/mentorship/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ACCEPT',
          matchId,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        // 紙吹雪エフェクト
        try {
          const confetti = (await import('canvas-confetti')).default;
          confetti({
            particleCount: 120,
            spread: 80,
            origin: { y: 0.5 },
          });
        } catch (_) {}

        toast.success(data.message || '🎉 先輩・後輩ペアが成立しました！');
        await fetchProfiles();
        await fetchMatches();

        // 成立したマッチを取得してキックオフガイドを自動表示
        const currentMatch = matches.find((m) => m.id === matchId);
        if (currentMatch) {
          setSelectedKickoffMatch(currentMatch);
          setIsKickoffModalOpen(true);
        }
      } else {
        toast.error(data.error || '承諾に失敗しました');
      }
    } catch (err) {
      toast.error('エラーが発生しました');
    } finally {
      setAcceptingMatchId(null);
    }
  };

  // 届いた申請を辞退
  const handleRejectRequest = async (matchId: string) => {
    if (!confirm('このオファーを見送りますか？')) return;
    try {
      const res = await fetch('/api/mentorship/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'REJECT',
          matchId,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success('オファーを見送りました');
        fetchMatches();
      } else {
        toast.error(data.error || '処理に失敗しました');
      }
    } catch (err) {
      toast.error('エラーが発生しました');
    }
  };

  // ⚡ 期間を14日延長する（確認ダイアログ経由で呼ばれる）
  const handleExtendMatch = async (matchId: string, days: number = 14) => {
    if (extendingMatchId) return; // 送信中の二重送信ガード（第8弾5）
    setExtendingMatchId(matchId);
    try {
      const res = await fetch('/api/mentorship/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'EXTEND',
          matchId,
          extendDays: days,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(data.message || `先輩・後輩期間を ${days} 日間延長しました！`);
        fetchMatches();
      } else {
        toast.error(data.error || '期間延長に失敗しました');
      }
    } catch (err) {
      toast.error('エラーが発生しました');
    } finally {
      setExtendingMatchId(null);
    }
  };

  // 🎓 目標達成・卒業完了手続き
  const handleCompleteMatch = async (matchId: string) => {
    if (!confirm('この先輩・後輩ペアの活動を目標達成として卒業完了にしますか？\n成立から7日以上経っていれば両者に卒業ボーナス（+200コイン）が付与され、新たな募集が可能になります。')) {
      return;
    }
    try {
      const res = await fetch('/api/mentorship/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'COMPLETE',
          matchId,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        try {
          const confetti = (await import('canvas-confetti')).default;
          confetti({
            particleCount: 150,
            spread: 100,
            origin: { y: 0.5 },
          });
        } catch (_) {}

        toast.success(data.message || '🎓 相談完了しました！(+200コイン獲得)');
        fetchProfiles();
        fetchMatches();
      } else {
        toast.error(data.error || '卒業手続きに失敗しました');
      }
    } catch (err) {
      toast.error('エラーが発生しました');
    }
  };

  // 🍃 円満解散（活動終了・リセット）
  // 確認は専用モーダルで行う（以前はブラウザ標準 prompt() で理由入力していた。2026-12-27）
  const openCancelMatchModal = (match: MentorshipMatch) => {
    setCancelTargetMatch(match);
    setCancelReasonInput('🗓️ スケジュール・活動時間の都合');
  };

  const handleConfirmCancelMatch = async () => {
    if (!cancelTargetMatch || isSubmittingCancel) return;
    if (!cancelReasonInput.trim()) return;

    setIsSubmittingCancel(true);
    try {
      const res = await fetch('/api/mentorship/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CANCEL',
          matchId: cancelTargetMatch.id,
          reason: cancelReasonInput,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(data.message || '🍃 相談ペアを円満解散しました。');
        setCancelTargetMatch(null);
        setCancelReasonInput('');
        fetchProfiles();
        fetchMatches();
      } else {
        toast.error(data.error || '解散処理に失敗しました');
      }
    } catch (err) {
      toast.error('エラーが発生しました');
    } finally {
      setIsSubmittingCancel(false);
    }
  };

  // 💬 Discord 連絡案内トースト
  const handleContactDiscord = (partnerName: string) => {
    navigator.clipboard.writeText(`@${partnerName}`).catch(() => {});
    toast.success(`💬 「@${partnerName}」をコピーしました！Discordでメンションして挨拶しましょう。`);
  };


  // 自分の後輩カード & 先輩カードの個別取得（1ユーザーが両方持てる）
  const myPupilProfile = profiles.find((p) => p.discord_id === myDiscordId && p.role_type === 'PUPIL');
  const myMentorProfile = profiles.find((p) => p.discord_id === myDiscordId && p.role_type === 'MENTOR');

  // 未ログイン確定（取得完了かつエラーなしで自分のDiscord IDがない）。
  // カード作成・オファーは押す前からログインが必要と分かる表示にする（2026-12-27）
  const isLoggedOut = !isLoading && !fetchError && !myDiscordId;

  // ランクの強さ序列定義
  const RANK_ORDER: Record<string, number> = {
    IRON: 1,
    BRONZE: 2,
    SILVER: 3,
    GOLD: 4,
    PLATINUM: 5,
    EMERALD: 6,
    DIAMOND: 7,
    MASTER: 8,
    GRANDMASTER: 9,
    CHALLENGER: 10,
    UNRANKED: 2,
  };

  // 🎯 AI相性スコアの厳格算出ロジック（ベース0点・適正条件が揃わないと高スコアにならない超厳格査定）
  const calculateMatchScore = (target: MentorshipProfile): { score: number; reason: string } => {
    const baseMyProfile = target.role_type === 'MENTOR' ? myPupilProfile : myMentorProfile;
    if (!baseMyProfile || target.discord_id === baseMyProfile.discord_id) {
      return { score: 0, reason: '' };
    }

    // 役割が同じ同士（後輩×後輩、先輩×先輩）はマッチ不可
    if (baseMyProfile.role_type === target.role_type) {
      return { score: 0, reason: '' };
    }

    let score = 0; // 厳格化: 0点スタート
    const reasons: string[] = [];

    const mentorProf = target.role_type === 'MENTOR' ? target : baseMyProfile;
    const pupilProf = target.role_type === 'PUPIL' ? target : baseMyProfile;

    // 1. ランク適性・実力差の厳格判定（配点: 最大35点 / 逆転時は -40点）
    const mentorRankKey = (mentorProf.current_rank || 'UNRANKED').toUpperCase().split(' ')[0];
    const pupilRankKey = (pupilProf.current_rank || 'UNRANKED').toUpperCase().split(' ')[0];
    const mentorTier = RANK_ORDER[mentorRankKey] || 3;
    const pupilTier = RANK_ORDER[pupilRankKey] || 3;

    if (mentorTier > pupilTier) {
      const tierDiff = mentorTier - pupilTier;
      if (tierDiff >= 1 && tierDiff <= 3) {
        // 最も成長効果が高い適正ランク差（1〜3ティア上）
        score += 35;
        reasons.push('最適な実力差（1〜3ティア上）');
      } else if (tierDiff >= 4) {
        // 実力差が開きすぎている場合
        score += 15;
        reasons.push('ハイレベル先輩');
      }
    } else if (mentorTier === pupilTier) {
      score += 20; // 同格（切磋琢磨・同レーン研究）
      reasons.push('同格（切磋琢磨・同レーン研究）');
    } else {
      // 後輩の方が先輩より高ランクの場合は大幅減点
      score -= 40;
    }

    // 2. レーン適合度（配点: 最大35点 / 完全不一致は -10点）
    const sharedLanes = (baseMyProfile.lanes || []).filter((l: string) => (target.lanes || []).includes(l));
    if (sharedLanes.length > 0) {
      score += 35;
      reasons.push(`同レーン（${sharedLanes.map(displayLaneLabel).join('/')}）専攻`);
    } else {
      // BOT x SUP や MID x JG などのシナジー
      const isDuoSynergy =
        (baseMyProfile.lanes?.includes('BOT') && target.lanes?.includes('SUPPORT')) ||
        (baseMyProfile.lanes?.includes('SUPPORT') && target.lanes?.includes('BOT')) ||
        (baseMyProfile.lanes?.includes('MID') && target.lanes?.includes('JUNGLE')) ||
        (baseMyProfile.lanes?.includes('JUNGLE') && target.lanes?.includes('MID'));
      if (isDuoSynergy) {
        score += 15;
        reasons.push('連携レーンシナジー');
      } else {
        // レーンに全く関係性がない場合は減点
        score -= 10;
      }
    }

    // 3. 得意・練習中チャンピオンの合致（配点: 最大25点）
    const sharedChamps = (baseMyProfile.champions || []).filter((c: string) => (target.champions || []).includes(c));
    if (sharedChamps.length >= 2) {
      score += 25;
      reasons.push(`得意チャンプ複数合致(${sharedChamps.slice(0, 2).join(', ')})`);
    } else if (sharedChamps.length === 1) {
      score += 15;
      reasons.push(`「${sharedChamps[0]}」指導可能`);
    }

    // 4. 指導・学習スタイルのタグ共通性（配点: 最大12点）
    const sharedTags = (baseMyProfile.tags || []).filter((t: string) => (target.tags || []).includes(t));
    if (sharedTags.length > 0) {
      score += Math.min(sharedTags.length * 4, 12);
      if (reasons.length < 2) reasons.push(sharedTags[0]);
    }

    // 5. 活動時間帯の親和性（配点: 最大10点）
    if (baseMyProfile.active_hours && target.active_hours) {
      const myHours = baseMyProfile.active_hours.toLowerCase();
      const targetHours = target.active_hours.toLowerCase();
      const timeMatch =
        (myHours.includes('平日') && targetHours.includes('平日')) ||
        (myHours.includes('休日') && targetHours.includes('休日')) ||
        (myHours.includes('夜') && targetHours.includes('夜')) ||
        (myHours.includes('昼') && targetHours.includes('昼'));
      if (timeMatch) {
        score += 10;
        if (reasons.length < 3) reasons.push('活動時間帯一致');
      }
    }

    // 厳格なスコア範囲補正（最小5%〜最大99%）
    const finalScore = Math.min(Math.max(score, 5), 99);
    const reasonText = reasons.length > 0 ? reasons.slice(0, 2).join(' ＆ ') : '条件が一部のみ合致';
    return { score: finalScore, reason: reasonText };
  };

  // フィルタリング処理
  const filteredProfiles = profiles.filter((p) => {
    if (activeTab !== 'MATCHES' && p.role_type !== activeTab) return false;
    if (activeOnly && p.is_inactive) return false;
    if (recruitingOnly) {
      if (p.role_type === 'PUPIL' && p.status === 'MATCHED') return false;
      if (p.role_type === 'MENTOR' && (p.active_pupils_count || 0) >= (p.max_pupils ?? 3)) return false;
    }
    if (laneFilter !== 'ALL' && !(p.lanes || []).includes(laneFilter)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = (p.player_name || '').toLowerCase().includes(q);
      const matchBio = (p.bio || '').toLowerCase().includes(q);
      const matchChampions = p.champions && p.champions.some((c) => c.toLowerCase().includes(q));
      const matchTags = p.tags && p.tags.some((t) => t.toLowerCase().includes(q));
      if (!matchName && !matchBio && !matchChampions && !matchTags) return false;
    }
    return true;
  });

  const sortedFilteredProfiles = [...filteredProfiles].sort((a, b) => {
    // 1. 募集中（枠あり・未結成）カードを先頭へ
    const aRecruiting = a.role_type === 'PUPIL' ? a.status !== 'MATCHED' : (a.active_pupils_count || 0) < (a.max_pupils ?? 3);
    const bRecruiting = b.role_type === 'PUPIL' ? b.status !== 'MATCHED' : (b.active_pupils_count || 0) < (b.max_pupils ?? 3);
    if (aRecruiting !== bRecruiting) {
      return aRecruiting ? -1 : 1;
    }
    // 2. アクティブ順
    if (Boolean(a.is_inactive) !== Boolean(b.is_inactive)) {
      return Number(Boolean(a.is_inactive)) - Number(Boolean(b.is_inactive));
    }
    const aDays = a.days_since_last_match ?? 999;
    const bDays = b.days_since_last_match ?? 999;
    return aDays - bDays;
  });

  // おすすめピックアップ（厳格化: 80点以上の真の相性抜群のみ抽出）
  const baseProfileForRecommendation = activeTab === 'PUPIL' ? myPupilProfile : activeTab === 'MENTOR' ? myMentorProfile : null;
  const recommendedProfiles = baseProfileForRecommendation
    ? profiles
        .filter((p) => p.discord_id !== myDiscordId && p.role_type !== baseProfileForRecommendation.role_type)
        .map((p) => ({ profile: p, ...calculateMatchScore(p) }))
        .filter((item) => item.score >= 80)
        .sort((a, b) => b.score - a.score)
        .slice(0, 2)
    : [];

  return (
    <div className="space-y-6">
      {/* ヒーローバナー */}
      <div className="bg-gradient-to-r from-success-500/15 via-secondary-500/10 to-success-500/15 border border-success-edge-strong/30 rounded-3xl p-6 md:p-8 relative overflow-hidden shadow-xs">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-success-500/20 text-success-800 text-xs font-black border border-success-edge-strong/30">
              <HeartHandshake size={14} className="text-success-600" />
              🎒 気軽に質問・相談できるコミュニティ企画
            </div>
            <h2 className="text-xl md:text-2xl font-black text-foreground">
              🎒 教えて先輩！ 掲示板
            </h2>
            <p className="text-foreground-subtle text-xs md:text-sm max-w-2xl font-medium leading-relaxed">
              「ちょっと誰かにコツを聞いてみたい」後輩と、「得意なチャンプやレーンのコツをシェアしたい」先輩をつなぐ掲示板です。自己紹介カードを登録して、気軽に先輩・後輩と相談を始めましょう！
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <a
              href="https://discord.com/channels/1485636149379858567/1550159520687325205"
              target="_blank"
              rel="noopener noreferrer"
              title="Discordの相談募集チャンネルを新しいタブで開きます"
              className="px-3 py-2.5 rounded-xl bg-[#5865F2]/10 hover:bg-[#5865F2]/20 text-[#5865F2] font-bold text-xs transition border border-[#5865F2]/30 flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <ExternalLink size={13} />
              <span>💬 Discord募集板</span>
            </a>

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setIsSecretMatchmakerOpen(true)}
                  className="px-3 py-2.5 rounded-xl bg-secondary-500/15 hover:bg-secondary-500/25 text-secondary-700 dark:text-secondary-300 font-bold text-xs transition border border-secondary-500/30 flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  title="未登録メンバーを含むお見合い候補を自動算出し、個別案内チャンネルへ案内を送信します"
                >
                  <Sparkles size={13} className="text-secondary-600 dark:text-secondary-400" />
                  <span>🤖 お見合い便（AIおすすめ紹介）</span>
                </button>
                <button
                  type="button"
                  onClick={handleSyncDiscord}
                  disabled={isSyncingDiscord}
                  className="px-2.5 py-2.5 rounded-xl bg-surface-subtle hover:bg-surface-hover text-foreground-subtle font-bold text-xs transition border border-border flex items-center gap-1 cursor-pointer disabled:opacity-50 shadow-2xs"
                  title="Discordの常駐ダッシュボードを即座に再同期します"
                >
                  <RefreshCw size={13} className={isSyncingDiscord ? 'animate-spin text-primary-600' : ''} />
                  <span className="hidden sm:inline">Discord同期</span>
                </button>
              </>
            )}

            <button
              type="button"
              title="相談のガイドライン（褒めて伸ばす / 1試合1課題 など）を表示します"
              onClick={() => setIsGuidelinesModalOpen(true)}
              className="px-3.5 py-2.5 rounded-xl bg-surface border border-border hover:bg-surface-subtle text-foreground-subtle font-bold text-xs transition shadow-2xs flex items-center gap-1.5 cursor-pointer"
            >
              <BookOpen size={14} className="text-primary-600" />
              <span>📜 相談の心得</span>
            </button>

            {/* カード作成/編集は後輩用・先輩用を常時並べて表示する。
                以前はタブ切替で単一ボタンのラベルが変わり、どちらを作るのか分かりにくかった（2026-12-27） */}
            <div className="flex items-center gap-1.5 shrink-0 flex-wrap" role="group" aria-label="自分のカードを作成・編集">
              <button
                type="button"
                onClick={() => {
                  if (isLoggedOut) {
                    window.location.href = MENTORSHIP_LOGIN_HREF;
                    return;
                  }
                  setActiveTab('MENTOR');
                  setEditingProfile(myMentorProfile || null);
                  setIsModalOpen(true);
                }}
                className={`px-3.5 py-2.5 rounded-xl font-black text-xs transition shadow-md flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'MENTOR'
                    ? 'bg-primary-600 hover:bg-primary-500 text-white ring-2 ring-primary-300'
                    : 'bg-surface border border-border text-foreground-subtle hover:bg-surface-hover'
                }`}
                title={isLoggedOut ? '先輩カードの作成にはDiscordログインが必要です。押すとログイン画面へ進みます' : '先輩（教える側）としての自分のカードを作成・編集します'}
              >
                <Plus size={15} />
                <span>{isLoggedOut ? '🔑 ログインして先輩カードを作成' : myMentorProfile ? '🧑‍🏫 先輩カードを編集' : '🧑‍🏫 先輩カードを作成'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isLoggedOut) {
                    window.location.href = MENTORSHIP_LOGIN_HREF;
                    return;
                  }
                  setActiveTab('PUPIL');
                  setEditingProfile(myPupilProfile || null);
                  setIsModalOpen(true);
                }}
                className={`px-3.5 py-2.5 rounded-xl font-black text-xs transition shadow-md flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'PUPIL'
                    ? 'bg-success-600 hover:bg-success-500 text-white ring-2 ring-success-300'
                    : 'bg-surface border border-border text-foreground-subtle hover:bg-surface-hover'
                }`}
                title={isLoggedOut ? '後輩カードの作成にはDiscordログインが必要です。押すとログイン画面へ進みます' : '後輩（教わる側）としての自分のカードを作成・編集します'}
              >
                <Plus size={15} />
                <span>{isLoggedOut ? '🔑 ログインして後輩カードを作成' : myPupilProfile ? '🙋‍♂️ 後輩カードを編集' : '🙋‍♂️ 後輩カードを作成'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 🔰 用語ミニ辞典: このページの専門用語の短い説明（スマホでも読める折りたたみ） */}
      <details className="bg-surface dark:bg-stone-900 border border-border dark:border-stone-800 rounded-2xl text-xs shadow-2xs">
        <summary className="p-3.5 cursor-pointer font-black text-primary-700 dark:text-primary-300 list-none select-none break-words">
          🔰 用語ミニ辞典（お見合い便・オファー・AI相性スコアなどの意味。押して開く）
        </summary>
        <dl className="px-3.5 pb-3.5 pt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2 border-t border-border/60 text-[11px] leading-relaxed">
          {[
            ['お見合い便', '登録された希望レーンや目標をもとに、AIが相性の良い相手を自動でマッチングして紹介する便。見送っても相手には通知されません。'],
            ['オファー', '気になる相手に「相談してみる」「相談に乗る」と申し込むこと。相手が承諾すると先輩・後輩ペアが成立します。'],
            ['AI相性スコア', 'ランク差・レーン・得意チャンピオン・活動時間帯などの登録内容をもとに算出した、相性の目安（％表示）。'],
            ['キックオフガイド', 'ペア成立後にやること（挨拶→目標決め→1戦）の3ステップ案内。成立したペアの「🚀 キックオフガイド」ボタンから開けます。'],
            ['フォーラムスレッド（相談専用スレッド／専用チャット）', 'ペア専用にDiscord（🎓コーチング・質問）へ作る、指導・相談用のスレッド。'],
            ['メンション', 'Discordで「@名前」と付けて相手に通知を飛ばすこと。相手への挨拶のときに使います。'],
            ['先輩カード／後輩カード', '自分の得意レーン・チャンピオン・目標などを登録する自己紹介カード。教える側が先輩カード、教わる側が後輩カードです。'],
            ['円満解散／卒業・完了', '円満解散＝合意の上でペナルティなくペアを終えること。卒業・完了＝目標達成としてペアを終えることです。'],
          ].map(([term, desc]) => (
            <div key={term} className="min-w-0">
              <dt className="font-black text-foreground inline">{term}：</dt>
              <dd className="text-muted-strong inline">{desc}</dd>
            </div>
          ))}
        </dl>
      </details>

      {/* 🔑 未ログイン案内: カード作成・オファーを押す前にログインが必要と分かるようにする（2026-12-27） */}
      {isLoggedOut && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-3xl border-2 border-[#5865F2]/40 bg-[#5865F2]/10 p-4 md:p-5 shadow-2xs">
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm font-black text-foreground break-words">
              🔑 カードの作成・オファーにはDiscordログインが必要です
            </h3>
            <p className="text-xs text-muted font-medium leading-relaxed break-words">
              カード一覧の閲覧はこのままできます。自分の先輩・後輩カードを作ったり、「相談してみる」「相談に乗る」でオファーを送ったりするには、先にログインしてください（ログイン後はこのページに戻ります）。
            </p>
          </div>
          <a
            href={MENTORSHIP_LOGIN_HREF}
            className="shrink-0 self-start sm:self-center px-4 py-2.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white font-black text-xs transition shadow-sm flex items-center gap-1.5 cursor-pointer"
          >
            <span>Discordでログインする</span>
          </a>
        </div>
      )}

      {/* 🎒 届いたお見合い便バナー（ダブルオプトイン・まとめ便対応） */}
      {myProposals.length > 0 && (() => {
        const isUserMentor = myProposals[0]?.isMentor ?? false;
        const targetRole = isUserMentor ? '後輩候補' : '先輩';

        return (
          <div className="bg-gradient-to-r from-secondary-500/15 via-success-500/10 to-secondary-500/15 border-2 border-secondary-500/30 rounded-3xl p-5 md:p-6 shadow-sm space-y-4 animate-in fade-in duration-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-secondary-500/20 text-secondary-800 text-xs font-black">
                    <Sparkles size={13} className="text-secondary-600" />
                    {myProposals.length > 1
                      ? isUserMentor
                        ? `あなたへ後輩からの相談オファーが届いています！（${myProposals.length}名）`
                        : `あなたへのお見合い便が届いています！（${myProposals.length}名の先輩をご紹介）`
                      : isUserMentor
                        ? '後輩から「教えてほしい」オファーが届いています！'
                        : 'あなたへのお見合い便が届いています！'}
                  </div>
                  {myProposals[0]?.proposedAt && (() => {
                    const dateInfo = formatOfferDate(myProposals[0].proposedAt);
                    if (!dateInfo) return null;
                    return (
                      <span className="text-[11px] font-bold text-foreground-subtle px-2 py-0.5 rounded-md bg-surface border border-border/60">
                        📨 {dateInfo.text} 受信 ({dateInfo.relative})
                      </span>
                    );
                  })()}
                </div>
                <h3 className="text-base md:text-lg font-black text-foreground">
                  {myProposals.length > 1
                    ? isUserMentor
                      ? '後輩たちから「話してみたい」のオファーが届きました！相談に乗る後輩を選んでみてください✨'
                      : '相性の良い先輩がピックアップされました！気になる先輩を選んでみてください✨'
                    : isUserMentor
                      ? `${myProposals[0].partnerName?.endsWith('さん') ? myProposals[0].partnerName : `${myProposals[0].partnerName} さん`} から相談オファーが届きました！`
                      : `おすすめの先輩：${myProposals[0].partnerName?.endsWith('さん') ? myProposals[0].partnerName : `${myProposals[0].partnerName} さん`}`}
                </h3>
                <p className="text-[11px] text-muted mt-1">
                  ※ 登録された希望レーンや目標をもとに、AIが相性の良い相手を自動でマッチングして届けています（お見合い便）。
                </p>
              </div>

              {myProposals.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleRespondProposal('DECLINE_ALL')}
                  disabled={isRespondingProposal}
                  className="px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-subtle text-foreground-subtle font-bold text-xs transition border border-border cursor-pointer self-start sm:self-auto disabled:opacity-50"
                >
                  🍃 今回はすべて見送る
                </button>
              )}
            </div>

            {/* 先輩/後輩候補カードリスト */}
            {myProposals.length === 1 ? (
              /* 単一ペア表示 */
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface/80 p-4 rounded-2xl border border-border/60">
                <div className="space-y-1.5">
                  <div className="text-sm font-black text-foreground">
                    🛡️ 担当: <span className="text-secondary-600 font-bold">{displayLaneLabel(myProposals[0].lane)}</span>
                    <span className="text-xs text-foreground-subtle ml-2">
                      相性スコア: <span className="text-secondary-600 font-black">{myProposals[0].matchScore}%</span>
                    </span>
                  </div>
                  {myProposals[0].reasons && myProposals[0].reasons.length > 0 && (
                    <div className="flex items-center gap-1.5 flex-wrap text-xs text-foreground-subtle">
                      {myProposals[0].reasons.map((r: string, i: number) => {
                        const displayReason = isUserMentor ? r.replace('教わるのに最適な実力差', '指導に適した実力差') : r;
                        return (
                          <span key={i} className="px-2 py-0.5 rounded-md bg-surface-subtle text-foreground-subtle border border-border/60">
                            {displayReason}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmAction({
                      kind: 'proposal',
                      matchId: myProposals[0].matchId,
                      partnerName: myProposals[0].partnerName || '相手',
                      isMentor: isUserMentor,
                    })}
                    disabled={isRespondingProposal}
                    className="px-4 py-2.5 rounded-xl bg-success-600 hover:bg-success-500 text-white font-black text-xs transition shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <HeartHandshake size={14} />
                    <span>{isUserMentor ? '🤝 相談に乗る（マッチング成立）' : '🤝 ちょっと話してみたい'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespondProposal('DECLINE', myProposals[0].matchId)}
                    disabled={isRespondingProposal}
                    className="px-3 py-2.5 rounded-xl bg-surface hover:bg-surface-subtle text-foreground-subtle font-bold text-xs transition border border-border cursor-pointer disabled:opacity-50"
                  >
                    <span>🍃 今回は見送る</span>
                  </button>
                </div>
              </div>
            ) : (
              /* まとめ便（複数候補カードグリッド） */
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {myProposals.map((p: any) => {
                  const cleanName = p.partnerName || '';
                  const hasSan = cleanName.endsWith('さん') || cleanName.endsWith('サン');
                  const partnerDisplay = p.isMentor
                    ? (hasSan ? cleanName : `${cleanName} さん`)
                    : `${cleanName} 先輩`;

                  return (
                    <div
                      key={p.matchId}
                      className="bg-surface/90 border border-border/80 rounded-2xl p-4 flex flex-col justify-between gap-3 shadow-2xs hover:border-secondary-500/50 transition"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-black text-sm text-foreground">
                            {partnerDisplay}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-secondary-500/15 text-secondary-800 text-[11px] font-black">
                            ★ {p.matchScore}%
                          </span>
                        </div>
                        <div className="text-xs text-foreground-subtle">
                          🛡️ レーン: <strong className="text-foreground">{displayLaneLabel(p.lane)}</strong>
                        </div>
                        {p.reasons && p.reasons.length > 0 && (
                          <div className="flex flex-wrap gap-1 text-[11px] text-foreground-subtle pt-1">
                            {p.reasons.map((r: string, i: number) => {
                              const displayReason = p.isMentor
                                ? r.replace('教わるのに最適な実力差', '指導に適した実力差')
                                : r;
                              return (
                                <span key={i} className="px-1.5 py-0.5 rounded bg-surface-subtle border border-border/50">
                                  {displayReason}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-border/50 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmAction({
                            kind: 'proposal',
                            matchId: p.matchId,
                            partnerName: p.partnerName || '相手',
                            isMentor: Boolean(p.isMentor),
                          })}
                          disabled={isRespondingProposal}
                          className="flex-1 py-2 rounded-xl bg-success-600 hover:bg-success-500 text-white font-black text-xs transition shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <HeartHandshake size={13} />
                          <span>{p.isMentor ? '🤝 相談に乗る（マッチング成立）' : '🤝 話してみたい'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespondProposal('DECLINE', p.matchId)}
                          disabled={isRespondingProposal}
                          className="px-2.5 py-2 rounded-xl bg-surface-subtle hover:bg-surface-hover text-foreground-subtle font-bold text-xs transition border border-border/60 cursor-pointer disabled:opacity-50"
                          title={p.isMentor ? 'この後輩を見送る' : 'この先輩を見送る'}
                        >
                          <span>🍃</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="pt-2 border-t border-border/50 flex items-center gap-2 text-xs text-emerald-800 font-medium">
              <Shield size={14} className="text-emerald-600 shrink-0" />
              <span>
                <strong>🔒 安心ルール:</strong> 「今回は見送る」を選んでも、相手には一切通知されません。{isUserMentor ? '「相談に乗る」を選ぶと専用チャットが開きます。' : '双方が「話してみたい」を選んだ時だけ専用チャットが開きます。'}
              </span>
            </div>
          </div>
        );
      })()}

      {/* タブ切り替えバー */}
      <div className="space-y-3 bg-surface/90 p-4 rounded-2xl border border-border/90 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
            <button
              type="button"
              title="教えるよ！という先輩のカード一覧に切り替えます"
              onClick={() => setActiveTab('MENTOR')}
              className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'MENTOR'
                  ? 'bg-primary-600 text-white shadow-xs'
                  : 'bg-surface-subtle hover:bg-surface-hover text-foreground-subtle'
              }`}
            >
              <span>🧑‍🏫 教えるよ！ (先輩)</span>
              <span className="text-[10px] bg-surface/20 px-1.5 py-0.2 rounded-full font-mono">
                {isLoading ? '読込中...' : profiles.filter((p) => p.role_type === 'MENTOR').length}
              </span>
            </button>

            <button
              type="button"
              title="教えてほしい人のカード一覧に切り替えます"
              onClick={() => setActiveTab('PUPIL')}
              className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'PUPIL'
                  ? 'bg-success-600 text-white shadow-xs'
                  : 'bg-surface-subtle hover:bg-surface-hover text-foreground-subtle'
              }`}
            >
              <span>🙋‍♂️ 教えて！ (後輩)</span>
              <span className="text-[10px] bg-surface/20 px-1.5 py-0.2 rounded-full font-mono">
                {isLoading ? '読込中...' : profiles.filter((p) => p.role_type === 'PUPIL').length}
              </span>
            </button>

            <button
              type="button"
              title="成立済みの相談ペアと現在の活動状況を表示します"
              onClick={() => setActiveTab('MATCHES')}
              className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'MATCHES'
                  ? 'bg-primary-600 text-white shadow-xs'
                  : 'bg-surface-subtle hover:bg-surface-hover text-foreground-subtle'
              }`}
            >
              <span>🤝 相談ペア・活動状況</span>
              <span className="text-[10px] bg-surface/20 px-1.5 py-0.2 rounded-full font-mono">
                {isLoading ? '読込中...' : matches.length}
              </span>
            </button>
          </div>

          {/* 検索窓 */}
          {activeTab !== 'MATCHES' && (
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-faint w-3.5 h-3.5" />
              <input
                type="text"
                placeholder="名前・チャンプ・コメント検索..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-background border border-border rounded-xl pl-8 pr-3 py-1.5 text-xs font-bold text-foreground focus:outline-none focus:border-success-edge-strong"
              />
            </div>
          )}
        </div>

        {/* 🎯 レーン別クイックフィルターピル ＆ 単発お試しフィルター */}
        {activeTab !== 'MATCHES' && (
          <div className="flex items-center justify-between gap-2 overflow-x-auto pt-1 border-t border-surface-subtle scrollbar-none flex-wrap">
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            {/* 🔥 募集中のみトグル */}
            <button
              type="button"
              onClick={() => setRecruitingOnly((v) => !v)}
              className={`px-2.5 py-1 rounded-lg text-xs font-black transition flex items-center gap-1.5 shrink-0 cursor-pointer border ${
                recruitingOnly
                  ? 'bg-amber-100 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border-amber-400 shadow-2xs font-extrabold'
                  : 'bg-surface-subtle text-muted border-border hover:bg-surface-hover'
              }`}
              title="相談相手を募集中のカード（結成中・満員を除外）のみを表示します"
            >
              <span>{recruitingOnly ? '🔥' : '⚪'}</span>
              <span>募集中のみ</span>
            </button>

            {/* 🟢 アクティブのみトグル */}
            <button
              type="button"
              onClick={() => setActiveOnly((v) => !v)}
              className={`px-2.5 py-1 rounded-lg text-xs font-black transition flex items-center gap-1.5 shrink-0 cursor-pointer border ${
                activeOnly
                  ? 'bg-success-100 dark:bg-success-950/40 text-success-800 dark:text-success-300 border-success-edge-strong shadow-2xs'
                  : 'bg-surface-subtle text-muted border-border hover:bg-surface-hover'
              }`}
              title="直近60日以内にカスタム参加や活動があるメンバーのみを表示します"
            >
              <span>{activeOnly ? '🟢' : '⚪'}</span>
              <span>アクティブのみ (直近60日に活動)</span>
            </button>
              <span className="text-[11px] font-bold text-faint shrink-0 mr-1">レーン:</span>
              {LANE_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLaneFilter(f.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-black transition shrink-0 cursor-pointer flex items-center gap-1 ${
                    laneFilter === f.id
                      ? 'bg-stone-900 text-white dark:bg-primary-600 shadow-xs'
                      : 'bg-surface-subtle hover:bg-surface-hover text-muted'
                  }`}
                >
                  {f.id !== 'ALL' && <OfficialLaneIcon role={f.id} className="w-3.5 h-3.5" />}
                  <span>{f.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 📨 あなた宛の未承諾申請（届いているオファー） */}
      {pendingReceived.length > 0 && (
        <div className="p-4 md:p-5 rounded-3xl bg-gradient-to-r from-primary-500/20 via-primary-500/15 to-primary-500/20 border-2 border-primary-edge shadow-md space-y-3 animate-in fade-in duration-200">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-xl animate-bounce">📨</span>
              <h3 className="text-sm font-black text-foreground">
                あなた宛の先輩・後輩オファーが届いています！（{pendingReceived.length}件）
              </h3>
            </div>
            <span className="text-[10px] font-bold bg-primary-500 text-white px-2.5 py-0.5 rounded-full shadow-2xs">
              承諾待ち
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingReceived.map((req) => {
              const partner = req.mentor_discord_id === myDiscordId ? req.pupil : req.mentor;
              const isPartnerMentor = partner?.role_type === 'MENTOR';
              const cleanNotes = req.meta?.message || (req.notes || '').replace(/\[FROM:[^\]]+\]\s*/, '');
              const durationLabel = req.meta?.durationLabel || '約1ヶ月（標準コース）';

              return (
                <div
                  key={req.id}
                  className="bg-surface p-4 rounded-2xl border border-primary-edge shadow-xs flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-base">{isPartnerMentor ? '👨‍🏫' : '🔰'}</span>
                        <span className="text-xs font-black text-foreground">
                          {partner?.player_name || 'プレイヤー'} さんから
                        </span>
                      </div>
                      <span className="text-[11px] font-bold text-muted bg-surface-subtle px-2 py-0.5 rounded-md">
                        {partner?.current_rank}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="px-2 py-0.5 rounded-lg bg-primary-100 text-primary-900 font-bold border border-primary-edge-soft">
                        ⏱️ 希望期間: {durationLabel}
                      </span>
                    </div>

                    {cleanNotes && (
                      <div className="p-2.5 bg-primary-50/60 rounded-xl border border-primary-edge-soft text-xs text-foreground-soft italic leading-relaxed whitespace-pre-wrap break-words">
                        「{cleanNotes}」
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1 border-t border-surface-subtle">
                    <button
                      type="button"
                      disabled={Boolean(acceptingMatchId)}
                      onClick={() => handleRejectRequest(req.id)}
                      className="px-3 py-1.5 text-xs font-bold text-muted-strong hover:text-foreground-soft hover:bg-surface-subtle rounded-xl transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      見送る
                    </button>
                    <button
                      type="button"
                      title="このオファーを承諾してペアを結成します。初めて組む相手なら双方に+300コインが付与されます"
                      disabled={Boolean(acceptingMatchId)}
                      onClick={() => setConfirmAction({
                        kind: 'accept',
                        matchId: req.id,
                        partnerName: partner?.player_name || 'プレイヤー',
                        durationLabel,
                      })}
                      className={`px-4 py-1.5 rounded-xl font-black text-xs transition flex items-center gap-1.5 ${
                        acceptingMatchId === req.id
                          ? 'bg-stone-400 text-white cursor-not-allowed'
                          : 'bg-success-600 hover:bg-success-500 text-white shadow-sm cursor-pointer disabled:opacity-50'
                      }`}
                    >
                      {acceptingMatchId === req.id ? (
                        <>
                          <RefreshCw size={13} className="animate-spin" />
                          <span>成立処理中...</span>
                        </>
                      ) : (
                        <span>🤝 承諾してペア結成 (初回+300🪙)</span>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}



      {/* 🎯 AI相性マッチング・おすすめバディセクション */}
      {activeTab !== 'MATCHES' && (
        baseProfileForRecommendation ? (
          recommendedProfiles.length > 0 && (
            <div className="p-5 rounded-3xl bg-gradient-to-r from-primary-500/15 via-primary-500/10 to-primary-500/15 border-2 border-primary-edge/40 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-primary-600 animate-bounce" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-black text-foreground dark:text-stone-100 break-words">
                      🎯 あなたと相性抜群の相手（AI相性分析）
                    </h3>
                    <p className="text-[11px] text-muted font-medium break-words">
                      AI相性スコア＝ランク差・レーン・得意チャンピオンなどの登録内容から算出した相性の目安（％）です。
                    </p>
                  </div>
                </div>
                <span className="text-[10px] font-bold bg-surface/90 dark:bg-surface text-primary-900 dark:text-primary-300 border border-primary-edge dark:border-primary-edge-strong px-2 py-0.5 rounded-full">
                  リアルタイムマッチング
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {recommendedProfiles.map(({ profile: p, score, reason }) => {
                  const isPendingSent = pendingSent.some(
                    (s) => s.mentor_profile_id === p.id || s.pupil_profile_id === p.id
                  );
                  const revKey = `${p.discord_id}_${p.role_type}`;
                  return (
                    <MentorshipCard
                      key={`rec-${p.id}`}
                      profile={p}
                      isMine={p.discord_id === myDiscordId}
                      isAdmin={isAdmin}
                      currentUserId={myDiscordId}
                      isLoggedOut={isLoggedOut}
                      matchScore={score}
                      matchReason={reason}
                      isPendingSent={isPendingSent}
                      onOffer={handleOffer}
                      onEdit={() => {
                        setEditingProfile(p);
                        setIsModalOpen(true);
                      }}
                      onDelete={() => handleDeleteProfile(p.id)}
                    />
                  );
                })}
              </div>
            </div>
          )
        ) : (
          <div className="p-4 md:p-5 rounded-3xl bg-gradient-to-r from-success-500/10 via-secondary-500/10 to-success-500/10 border border-success-edge/30 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-success-100 text-success-800 flex items-center justify-center text-xl shrink-0 font-bold shadow-2xs">
                💡
              </div>
              <div className="space-y-0.5 text-center sm:text-left">
                <h4 className="text-xs font-black text-foreground">
                  {activeTab === 'PUPIL'
                    ? '後輩としての自己紹介カードを登録して、相性の良い先輩を探そう！'
                    : '先輩としての自己紹介カードを登録して、教えたい後輩を募集しよう！'}
                </h4>
                <p className="text-[11px] text-muted font-medium">
                  得意チャンプや目標を登録すると、あなたにぴったりの相手が自動表示されます（初回ボーナス +{MENTORSHIP_FIRST_PROFILE_BONUS_COINS}{COIN_UNIT}🎁）。
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (isLoggedOut) {
                  window.location.href = MENTORSHIP_LOGIN_HREF;
                  return;
                }
                if (activeTab === 'MENTOR' && !canBeMentor) {
                  toast.error(
                    `先輩カードは定期カスタム15戦以上の「👑 常連／🎖️ 経験者」限定です（現在: ${userTier?.label || 'ライト層'} / 通算${userTier?.totalGames || 0}戦）。まずは後輩カードからご参加ください！`
                  );
                  return;
                }
                setEditingProfile(null);
                setIsModalOpen(true);
              }}
              className={`px-4 py-2 rounded-xl text-white font-black text-xs transition shadow-sm shrink-0 flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                activeTab === 'MENTOR' && !canBeMentor
                  ? 'bg-stone-500 hover:bg-stone-600'
                  : 'bg-success-600 hover:bg-success-500'
              }`}
            >
              <Plus size={14} />
              <span>
                {isLoggedOut
                  ? '🔑 ログインしてカードを登録'
                  : activeTab === 'PUPIL'
                  ? '後輩カードを登録'
                  : !canBeMentor
                  ? '先輩カード（👑常連・経験者限定）'
                  : '先輩カードを登録'}
              </span>
            </button>
          </div>
        )
      )}

      {/* コンテンツ一覧 */}
      {fetchError && !isLoading ? (
        <div className="bg-danger-50 dark:bg-danger-950/20 border-2 border-danger-edge-soft rounded-3xl p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-danger-100 dark:bg-danger-900/40 text-danger-700 dark:text-danger-300 flex items-center justify-center text-2xl mx-auto">
            ⚠️
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-black text-foreground">
              自己紹介カードの取得に失敗しました
            </h3>
            <p className="text-xs text-muted max-w-md mx-auto leading-relaxed">
              {fetchError}
            </p>
          </div>
          <div className="pt-2 space-y-2">
            <button
              type="button"
              onClick={() => {
                fetchProfiles();
                fetchMatches();
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-danger-600 hover:bg-danger-700 text-white font-black text-xs transition shadow-sm cursor-pointer"
            >
              <RefreshCw size={14} />
              再読み込み
            </button>
            <p className="text-[11px] text-muted">
              数秒待ってから再読み込みしてください。解消しない場合はページを更新するか、Discordで運営までお知らせください。
            </p>
          </div>
        </div>
      ) : isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 animate-pulse">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div key={idx} className="bg-surface/90 border border-border/80 rounded-2xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-surface-subtle" />
                  <div className="space-y-1.5">
                    <div className="w-24 h-4 bg-surface-subtle rounded" />
                    <div className="w-16 h-3 bg-surface-subtle rounded" />
                  </div>
                </div>
                <div className="w-16 h-5 bg-surface-subtle rounded-full" />
              </div>
              <div className="space-y-2 pt-2">
                <div className="flex gap-1.5">
                  <div className="w-12 h-5 bg-surface-subtle rounded-md" />
                  <div className="w-12 h-5 bg-surface-subtle rounded-md" />
                </div>
                <div className="w-full h-12 bg-surface-subtle rounded-lg" />
              </div>
              <div className="pt-3 border-t border-border/40 flex items-center justify-between">
                <div className="w-20 h-3 bg-surface-subtle rounded" />
                <div className="w-16 h-6 bg-surface-subtle rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      ) : activeTab === 'MATCHES' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {matches.map((match) => {
            const isMyMatch =
              match.mentor_discord_id === myDiscordId || match.pupil_discord_id === myDiscordId;
            const isCompleted = match.status === 'COMPLETED';
            const isExpired = match.isExpired;
            const durationLabel = match.meta?.durationLabel || '約1ヶ月（標準コース）';
            const remainingDays = match.remainingDays;

            return (
              <div
                key={match.id}
                className={`rounded-2xl p-5 border shadow-xs flex flex-col justify-between gap-3.5 transition ${
                  isCompleted
                    ? 'bg-background/80 border-border opacity-90'
                    : isExpired
                    ? 'bg-primary-50/70 border-primary-edge ring-2 ring-primary-400/50'
                    : isMyMatch
                    ? 'bg-gradient-to-br from-primary-50/90 to-white border-primary-edge'
                    : 'bg-surface border-primary-edge-soft'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-base">{isCompleted ? '🎓' : isExpired ? '⏳' : '🤝'}</span>
                      <span className="text-xs font-black text-foreground">
                        {isCompleted ? '完了した相談ペア' : isExpired ? '期間満了（完了・再オファー待ち）' : '活動中の相談ペア'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {/* ステータスバッジ */}
                      {isCompleted ? (
                        <span className="text-[11px] font-bold text-muted bg-surface-hover px-2.5 py-0.5 rounded-full">
                          🎓 卒業完了
                        </span>
                      ) : isExpired ? (
                        <span className="text-[11px] font-black text-primary-800 bg-primary-200 px-2.5 py-0.5 rounded-full animate-pulse">
                          ⚠️ 期間満了
                        </span>
                      ) : (
                        <span className="text-[11px] font-black text-success-800 bg-success-100 px-2.5 py-0.5 rounded-full">
                          🔥 残り {remainingDays} 日
                        </span>
                      )}

                      {/* 🛠️ 管理者専用: ペア強制削除ボタン */}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleAdminDeleteMatch(match.id)}
                          className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-danger-100 hover:bg-danger-200 text-danger-800 border border-danger-edge transition cursor-pointer"
                          title="管理者権限でこの相談ペアを強制解散・削除します"
                        >
                          🗑️ 管理者削除
                        </button>
                      )}
                    </div>
                  </div>

                  {/* ペア名 */}
                  <div className="text-sm font-black text-foreground flex items-center gap-2">
                    <span>🧑‍🏫 {match.mentor?.player_name || '先輩'} (先輩)</span>
                    <span className="text-faint">×</span>
                    <span>🙋‍♂️ {match.pupil?.player_name || '後輩'} (後輩)</span>
                  </div>

                  {/* 期間情報 */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded-lg bg-surface-subtle text-foreground-subtle font-bold">
                      {durationLabel}
                    </span>
                    <span className="text-muted-strong font-medium">
                      開始: {new Date(match.started_at || match.created_at).toLocaleDateString('ja-JP')}
                    </span>
                  </div>

                                    {/* ⚔️ カスタム同伴実績バッジ */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {match.togetherMatchesCount && match.togetherMatchesCount > 0 ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-primary-100 dark:bg-primary-950/40 text-primary-900 dark:text-primary-300 font-black text-xs border border-primary-edge shadow-2xs">
                        <span>⚔️ カスタム同伴: {match.togetherMatchesCount}試合</span>
                        {match.lastTogetherDaysAgo !== null && match.lastTogetherDaysAgo !== undefined && (
                          <span className="text-[10px] text-primary-700 dark:text-primary-400 font-medium">
                            ({match.lastTogetherDaysAgo === 0 ? '本日' : `${match.lastTogetherDaysAgo}日前`})
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-surface-subtle text-muted text-xs font-medium border border-border">
                        <span>🌱 まだカスタム同伴なし</span>
                        <span className="text-[10px] text-faint">（まずは一緒に参加してみよう！）</span>
                      </span>
                    )}
                  </div>

                  {match.meta?.threadUrl && (
                    <div className="pt-0.5">
                      <a
                        href={match.meta.threadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black text-primary-700 bg-primary-50 hover:bg-primary-100 border border-primary-edge-soft transition"
                      >
                        <MessageSquare size={12} className="text-primary-600" />
                        <span>💬 相談専用スレッドを開く ➔</span>
                      </a>
                    </div>
                  )}


                </div>

                {/* 自分のペアである場合のアクション（レビュー送信 / 期間延長 / 卒業完了 / キックオフ / Discord連絡 / 円満解散） */}
                {isMyMatch && (
                  <div className="pt-2.5 border-t border-border/80 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">

                        {!isCompleted && (
                          <>
                            <button
                              type="button"
                              title="ペア成立後にやること（挨拶→目標決め→1戦）の3ステップを表示します"
                              onClick={() => {
                                setSelectedKickoffMatch(match);
                                setIsKickoffModalOpen(true);
                              }}
                              className="px-2.5 py-1.5 rounded-xl font-bold text-xs bg-surface-subtle hover:bg-surface-hover text-foreground-soft transition flex items-center gap-1 cursor-pointer border border-border"
                            >
                              <Rocket size={13} className="text-success-600" />
                              <span>🚀 キックオフガイド</span>
                            </button>

                            {match.meta?.threadUrl ? (
                              <a
                                href={match.meta.threadUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1.5 rounded-xl font-black text-xs bg-primary-600 hover:bg-primary-500 text-white transition flex items-center gap-1 cursor-pointer shadow-2xs"
                                title="Discordの専用指導スレッドを開く"
                              >
                                <MessageSquare size={13} />
                                <span>💬 専用チャット</span>
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleCreateThread(match.id)}
                                disabled={creatingThreadMatchId === match.id}
                                className="px-2.5 py-1.5 rounded-xl font-bold text-xs bg-primary-50 hover:bg-primary-100 text-primary-800 transition flex items-center gap-1 cursor-pointer border border-primary-edge-soft disabled:opacity-50"
                                title="Discord (🎓コーチング・質問) に専用指導スレッドを作成"
                              >
                                <MessageSquare size={13} className="text-primary-600" />
                                <span>{creatingThreadMatchId === match.id ? '作成中...' : '💬 チャット作成'}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                const partner = match.mentor_discord_id === myDiscordId ? match.pupil : match.mentor;
                                handleContactDiscord(partner?.player_name || '相手');
                              }}
                              className="px-2 py-1.5 rounded-xl font-bold text-xs bg-surface-subtle hover:bg-surface-hover text-foreground-subtle transition flex items-center gap-1 cursor-pointer border border-border"
                              title="相手のDiscord名を表示"
                            >
                              <span>DM</span>
                            </button>
                          </>
                        )}
                      </div>

                      {!isCompleted && (
                        <button
                          type="button"
                          onClick={() => openCancelMatchModal(match)}
                          className="px-2.5 py-1.5 rounded-xl font-bold text-xs bg-surface-subtle hover:bg-danger-50 text-muted-strong hover:text-danger-700 transition flex items-center gap-1 cursor-pointer"
                          title="お互いに合意の上でペナルティなく解散・再募集に戻します"
                        >
                          <Leaf size={12} />
                          <span>🍃 円満解散</span>
                        </button>
                      )}
                    </div>

                    {!isCompleted && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            const partner = match.mentor_discord_id === myDiscordId ? match.pupil : match.mentor;
                            setConfirmAction({
                              kind: 'extend',
                              matchId: match.id,
                              partnerName: partner?.player_name || '相手',
                            });
                          }}
                          disabled={Boolean(extendingMatchId)}
                          className="px-3 py-1.5 rounded-xl font-black text-xs bg-primary-600 hover:bg-primary-500 text-white shadow-xs transition flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          title="現在の期間をさらに14日間延長します（実行前に確認が表示されます）"
                        >
                          {extendingMatchId === match.id ? (
                            <>
                              <RefreshCw size={13} className="animate-spin" />
                              <span>延長中...</span>
                            </>
                          ) : (
                            <span>⚡ 期間を14日延長する</span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCompleteMatch(match.id)}
                          className="px-3 py-1.5 rounded-xl font-black text-xs bg-success-600 hover:bg-success-500 text-white shadow-xs transition flex items-center gap-1 cursor-pointer"
                          title="目標達成として円満卒業します。成立から7日以上経っていれば両者に+200コイン"
                        >
                          <span>🎓 卒業・完了 (7日以上で+200🪙)</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {matches.length === 0 && (
            <div className="col-span-full py-12 text-center text-faint text-xs font-bold bg-surface rounded-2xl border border-border">
              まだ成立した先輩・後輩ペアはありません。「教えて！ (後輩)」や「教えるよ！ (先輩)」タブから気になる相手にオファーを送ってみましょう！
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {sortedFilteredProfiles.map((p) => {
            const matchInfo = calculateMatchScore(p);
            const isPendingSent = pendingSent.some(
              (s) => s.mentor_profile_id === p.id || s.pupil_profile_id === p.id
            );
            const revKey = `${p.discord_id}_${p.role_type}`;

            return (
              <MentorshipCard
                key={p.id}
                profile={p}
                isMine={p.discord_id === myDiscordId}
                isAdmin={isAdmin}
                currentUserId={myDiscordId}
                isLoggedOut={isLoggedOut}
                matchScore={matchInfo.score}
                matchReason={matchInfo.reason}
                isPendingSent={isPendingSent}
                onOffer={handleOffer}
                onEdit={() => {
                  setEditingProfile(p);
                  setIsModalOpen(true);
                }}
                onDelete={() => handleDeleteProfile(p.id)}
              />
            );
          })}

          {sortedFilteredProfiles.length === 0 && (
            <div className="col-span-full py-12 px-6 text-center bg-surface/90 rounded-3xl border border-border space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-surface-subtle border border-border flex items-center justify-center text-2xl mx-auto mb-2">
                {activeTab === 'PUPIL' ? '🎒' : '🧑‍🏫'}
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-black text-foreground">
                  {searchQuery || laneFilter !== 'ALL'
                    ? '検索条件に一致するカードが見つかりませんでした'
                    : activeTab === 'PUPIL'
                    ? '現在募集中の後輩カードはありません'
                    : '現在登録されている先輩カードはありません'}
                </h3>
                <p className="text-xs text-muted-strong max-w-md mx-auto leading-relaxed">
                  {searchQuery || laneFilter !== 'ALL'
                    ? 'レーン絞り込みを解除するか、別のキーワードで検索してみてください。'
                    : activeTab === 'PUPIL'
                    ? `「このチャンプを教えてほしい！」という目標をカードに登録してみましょう（初回登録で +${MENTORSHIP_FIRST_PROFILE_BONUS_COINS}${COIN_UNIT}獲得！）。`
                    : '得意なチャンピオンやレーンを登録して、教わりたい後輩からのオファーを募集してみましょう！'}
                </p>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (isLoggedOut) {
                      window.location.href = MENTORSHIP_LOGIN_HREF;
                      return;
                    }
                    setEditingProfile(null);
                    setIsModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-success-600 hover:bg-success-700 text-white font-black text-xs transition shadow-sm cursor-pointer"
                >
                  <Plus size={14} />
                  {isLoggedOut
                    ? '🔑 ログインしてカードを登録する'
                    : activeTab === 'PUPIL'
                    ? '後輩カードを登録する'
                    : '先輩カードを登録する'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 自己紹介作成・編集モーダル */}
      <MentorshipProfileModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        initialProfile={editingProfile}
        defaultRole={activeTab === 'MENTOR' ? 'MENTOR' : 'PUPIL'}
        myProfiles={{
          PUPIL: myPupilProfile,
          MENTOR: myMentorProfile,
        }}
        canBeMentor={canBeMentor}
        userTier={userTier}
        onSave={handleSaveProfile}
      />

      {/* 申請送信モーダル */}
      <MentorshipRequestModal
        isOpen={isRequestModalOpen}
        onClose={() => {
          setIsRequestModalOpen(false);
          setTargetRequestProfile(null);
        }}
        targetProfile={targetRequestProfile}
        onSubmit={handleSendRequest}
      />

      {/* 🚀 キックオフガイドモーダル */}
      <MentorshipKickoffModal
        isOpen={isKickoffModalOpen}
        onClose={() => {
          setIsKickoffModalOpen(false);
          setSelectedKickoffMatch(null);
        }}
        match={selectedKickoffMatch}
      />

      {/* 📜 先輩・後輩心得モーダル */}
      <MentorshipGuidelinesModal
        isOpen={isGuidelinesModalOpen}
        onClose={() => setIsGuidelinesModalOpen(false)}
      />

      {/* 🤖 シークレットお見合い便モーダル */}
      <SecretMatchmakerModal
        isOpen={isSecretMatchmakerOpen}
        onClose={() => setIsSecretMatchmakerOpen(false)}
      />

      {/* ⭐ 匿名レビューモーダル */}

      {/* 先輩引き受け確認モーダル */}
      {claimTargetProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => {
            if (!isSubmittingClaim) {
              setClaimTargetProfile(null);
              setClaimMessageInput('');
            }
          }}
        >
          <div
            className="w-full max-w-md bg-surface border border-border rounded-2xl shadow-xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <h3 className="text-base font-black text-foreground">
                🎉 {claimTargetProfile.player_name} さんのサポートを引き受けますか？
              </h3>
              <p className="text-xs text-muted leading-relaxed">
                あなたの先輩登録が自動で完了します（初めて組む相手なら +300{COIN_UNIT}）。
              </p>
              {/* 後輩カードの引き受けは「申請→承認」ではなく即成立であることを、実行前に明示する（2026-12-27） */}
              <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 px-3 py-2.5 text-xs font-bold text-amber-900 dark:text-amber-200 leading-relaxed break-words">
                ⚠️ これは申請ではありません。「引き受けてペアを成立させる」を押すと、{claimTargetProfile.player_name} さんの承認を待たずにその場で先輩・後輩ペアが成立し、Discordの専用スレッド作成まで進みます。
                <span className="block mt-1 font-medium">
                  （先輩カードへの「相談してみる」は申請を送り、先輩が承認して初めて成立するのとは違います）
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-foreground">
                {claimTargetProfile.player_name} さんへのひとこと（任意）
              </label>
              <textarea
                value={claimMessageInput}
                onChange={(e) => setClaimMessageInput(e.target.value)}
                rows={3}
                disabled={isSubmittingClaim}
                placeholder="指導方針や得意分野を書くと、相手が安心できます。例: 「JGのルート設計を中心に見ます。週末の夜なら通話できます」"
                className="w-full rounded-xl border border-border bg-surface-subtle px-3 py-2 text-xs text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
              <p className="text-[11px] text-muted">
                ※ 空欄のままでも引き受けできます。「キャンセル」を押すと引き受け自体を中止します。
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSubmittingClaim}
                onClick={() => {
                  setClaimTargetProfile(null);
                  setClaimMessageInput('');
                }}
                className="px-4 py-2 rounded-xl border border-border bg-surface hover:bg-surface-subtle text-xs font-bold text-foreground transition cursor-pointer disabled:opacity-50"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={isSubmittingClaim}
                onClick={handleConfirmClaimMentor}
                className="px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-black transition shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isSubmittingClaim ? '送信中...' : '引き受けてペアを成立させる'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🍃 円満解散確認モーダル（ブラウザ標準 prompt() の置き換え。2026-12-27） */}
      {cancelTargetMatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => {
            if (!isSubmittingCancel) {
              setCancelTargetMatch(null);
              setCancelReasonInput('');
            }
          }}
        >
          <div
            className="w-full max-w-md min-w-0 bg-surface border border-border rounded-2xl shadow-xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="円満解散の確認"
          >
            <div className="space-y-1">
              <h3 className="text-base font-black text-foreground break-words">
                🍃 円満解散（活動終了）を行いますか？
              </h3>
              <p className="text-xs text-muted leading-relaxed break-words">
                {cancelTargetMatch.mentor?.player_name || '先輩'}（先輩）× {cancelTargetMatch.pupil?.player_name || '後輩'}（後輩）のペアを解散します。お互いのカードが再公開され、ペナルティなく新しい相手を探せます。
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="mentorship-cancel-reason" className="block text-xs font-bold text-foreground">
                理由
              </label>
              <textarea
                id="mentorship-cancel-reason"
                value={cancelReasonInput}
                onChange={(e) => setCancelReasonInput(e.target.value)}
                rows={3}
                disabled={isSubmittingCancel}
                placeholder="例: 🗓️ スケジュール・活動時間の都合"
                className="w-full rounded-xl border border-border bg-surface-subtle px-3 py-2 text-xs text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
              {!cancelReasonInput.trim() && (
                <p className="text-[11px] font-bold text-danger-600 dark:text-danger-400">
                  理由を入力してください（空欄のままでは実行できません）。
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSubmittingCancel}
                onClick={() => {
                  setCancelTargetMatch(null);
                  setCancelReasonInput('');
                }}
                className="px-4 py-2 rounded-xl border border-border bg-surface hover:bg-surface-subtle text-xs font-bold text-foreground transition cursor-pointer disabled:opacity-50"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={isSubmittingCancel || !cancelReasonInput.trim()}
                onClick={handleConfirmCancelMatch}
                className="px-4 py-2 rounded-xl bg-danger-600 hover:bg-danger-700 text-white text-xs font-black transition shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmittingCancel ? '解散中...' : '🍃 円満解散を実行する'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 承諾・期間延長の実行前確認（相手名・実行内容・スレッド作成の有無。第8弾5） */}
      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.kind === 'extend'
            ? '期間を14日延長しますか？'
            : confirmAction?.kind === 'proposal'
              ? confirmAction.isMentor
                ? '相談に乗ることを承諾しますか？'
                : '「話してみたい」を伝えますか？'
              : 'オファーを承諾しますか？'
        }
        message={
          !confirmAction
            ? ''
            : confirmAction.kind === 'extend'
              ? `${confirmAction.partnerName} さんとの先輩・後輩期間を14日間延長します。\nこの操作で新しいスレッドは作成されません。`
              : confirmAction.kind === 'proposal'
                ? confirmAction.isMentor
                  ? `${confirmAction.partnerName} さんの相談に乗ることを承諾し、マッチングを成立させます。\n成立するとDiscordに専用チャット（スレッド）が作成されます。`
                  : `${confirmAction.partnerName} さんに「話してみたい」を伝えます。\n相手も「話してみたい」を選んだ場合にマッチングが成立し、その時点でDiscordに専用チャット（スレッド）が作成されます（この時点ではまだ作成されません）。`
                : `${confirmAction.partnerName} さんからのオファーを承諾し、先輩・後輩ペアを結成します。\n希望期間: ${confirmAction.durationLabel || '約1ヶ月（標準コース）'}\n承諾するとDiscordに専用の相談スレッドが作成されます。初めて組む相手なら双方に+300コインが付与されます。`
        }
        confirmLabel={
          confirmAction?.kind === 'extend'
            ? '⚡ 期間を14日延長する'
            : confirmAction?.kind === 'proposal'
              ? confirmAction.isMentor
                ? '承諾してマッチング成立'
                : '話してみたいを伝える'
              : '承諾してペア結成'
        }
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          const action = confirmAction;
          setConfirmAction(null);
          if (!action) return;
          if (action.kind === 'extend') void handleExtendMatch(action.matchId, 14);
          else if (action.kind === 'proposal') void handleRespondProposal('ACCEPT', action.matchId);
          else void handleAcceptRequest(action.matchId);
        }}
      />

      {/* トップへ戻る */}
      <ScrollToTopButton />
    </div>
  );
}


