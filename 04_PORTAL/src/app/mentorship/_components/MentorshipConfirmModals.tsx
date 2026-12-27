'use client';

import React from 'react';
import type { MentorshipProfile } from '../../api/mentorship/profiles/route';
import type { MentorshipMatch } from '../types';
import ConfirmDialog from '../../../components/ConfirmDialog';
import { COIN_UNIT } from '../../../lib/constants/rewards';

export interface MentorshipConfirmAction {
  kind: 'accept' | 'proposal' | 'extend';
  matchId: string;
  partnerName: string;
  durationLabel?: string;
  isMentor?: boolean;
}

interface MentorshipConfirmModalsProps {
  claimTargetProfile: MentorshipProfile | null;
  claimMessageInput: string;
  isSubmittingClaim: boolean;
  onChangeClaimMessage: (val: string) => void;
  onCloseClaimModal: () => void;
  onConfirmClaimMentor: () => void;

  cancelTargetMatch: MentorshipMatch | null;
  cancelReasonInput: string;
  isSubmittingCancel: boolean;
  onChangeCancelReason: (val: string) => void;
  onCloseCancelModal: () => void;
  onConfirmCancelMatch: () => void;

  confirmAction: MentorshipConfirmAction | null;
  onCancelConfirmAction: () => void;
  onExecuteConfirmAction: (action: MentorshipConfirmAction) => void;
}

export function MentorshipConfirmModals({
  claimTargetProfile,
  claimMessageInput,
  isSubmittingClaim,
  onChangeClaimMessage,
  onCloseClaimModal,
  onConfirmClaimMentor,
  cancelTargetMatch,
  cancelReasonInput,
  isSubmittingCancel,
  onChangeCancelReason,
  onCloseCancelModal,
  onConfirmCancelMatch,
  confirmAction,
  onCancelConfirmAction,
  onExecuteConfirmAction,
}: MentorshipConfirmModalsProps) {
  return (
    <>
      {/* 先輩引き受け確認モーダル */}
      {claimTargetProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => {
            if (!isSubmittingClaim) onCloseClaimModal();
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
                onChange={(e) => onChangeClaimMessage(e.target.value)}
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
                onClick={onCloseClaimModal}
                className="px-4 py-2 rounded-xl border border-border bg-surface hover:bg-surface-subtle text-xs font-bold text-foreground transition cursor-pointer disabled:opacity-50"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={isSubmittingClaim}
                onClick={onConfirmClaimMentor}
                className="px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-black transition shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isSubmittingClaim ? '送信中...' : '引き受けてペアを成立させる'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 🍃 円満解散確認モーダル */}
      {cancelTargetMatch && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => {
            if (!isSubmittingCancel) onCloseCancelModal();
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
                onChange={(e) => onChangeCancelReason(e.target.value)}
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
                onClick={onCloseCancelModal}
                className="px-4 py-2 rounded-xl border border-border bg-surface hover:bg-surface-subtle text-xs font-bold text-foreground transition cursor-pointer disabled:opacity-50"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={isSubmittingCancel || !cancelReasonInput.trim()}
                onClick={onConfirmCancelMatch}
                className="px-4 py-2 rounded-xl bg-danger-600 hover:bg-danger-700 text-white text-xs font-black transition shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmittingCancel ? '解散中...' : '🍃 円満解散を実行する'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 承諾・期間延長の実行前確認 */}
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
        onCancel={onCancelConfirmAction}
        onConfirm={() => {
          const action = confirmAction;
          onCancelConfirmAction();
          if (action) onExecuteConfirmAction(action);
        }}
      />
    </>
  );
}
