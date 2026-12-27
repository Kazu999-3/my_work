'use client';

import React from 'react';
import { Plus, Sparkles } from 'lucide-react';
import type { MentorshipProfile } from '../../api/mentorship/profiles/route';
import type { MentorshipMatch, UserTierInfo } from '../types';
import { MentorshipCard } from '../MentorshipCard';
import { toast } from '../../../components/Toaster';
import { MENTORSHIP_FIRST_PROFILE_BONUS_COINS, COIN_UNIT } from '../../../lib/constants/rewards';

interface RecommendedBuddiesSectionProps {
  activeTab: 'PUPIL' | 'MENTOR' | 'MATCHES';
  baseProfileForRecommendation: MentorshipProfile | null | undefined;
  recommendedProfiles: Array<{ profile: MentorshipProfile; score: number; reason: string }>;
  pendingSent: MentorshipMatch[];
  myDiscordId: string | null;
  isAdmin: boolean;
  isLoggedOut: boolean;
  canBeMentor: boolean;
  userTier: UserTierInfo | null;
  loginHref: string;
  onOffer: (targetProfile: MentorshipProfile) => void;
  onEditProfile: (profile: MentorshipProfile) => void;
  onDeleteProfile: (profileId: string) => void;
  onOpenNewProfileModal: () => void;
}

export function RecommendedBuddiesSection({
  activeTab,
  baseProfileForRecommendation,
  recommendedProfiles,
  pendingSent,
  myDiscordId,
  isAdmin,
  isLoggedOut,
  canBeMentor,
  userTier,
  loginHref,
  onOffer,
  onEditProfile,
  onDeleteProfile,
  onOpenNewProfileModal,
}: RecommendedBuddiesSectionProps) {
  if (activeTab === 'MATCHES') return null;

  if (baseProfileForRecommendation) {
    if (recommendedProfiles.length === 0) return null;
    return (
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
                onOffer={onOffer}
                onEdit={() => onEditProfile(p)}
                onDelete={() => onDeleteProfile(p.id)}
              />
            );
          })}
        </div>
      </div>
    );
  }

  return (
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
            window.location.href = loginHref;
            return;
          }
          if (activeTab === 'MENTOR' && !canBeMentor) {
            toast.error(
              `先輩カードは定期カスタム15戦以上の「👑 常連／🎖️ 経験者」限定です（現在: ${userTier?.label || 'ライト層'} / 通算${userTier?.totalGames || 0}戦）。まずは後輩カードからご参加ください！`
            );
            return;
          }
          onOpenNewProfileModal();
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
  );
}
