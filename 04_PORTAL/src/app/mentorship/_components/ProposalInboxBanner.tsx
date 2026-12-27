'use client';

import React from 'react';
import { HeartHandshake, Shield, Sparkles } from 'lucide-react';
import { displayLaneLabel, type SecretProposal } from '../types';
import { formatOfferDate } from '../SecretMatchmakerModal';

export interface ProposalConfirmPayload {
  kind: 'proposal';
  matchId: string;
  partnerName: string;
  isMentor: boolean;
}

interface ProposalInboxBannerProps {
  myProposals: SecretProposal[];
  isRespondingProposal: boolean;
  onRespondProposal: (decision: 'ACCEPT' | 'DECLINE' | 'DECLINE_ALL', matchId?: string) => void;
  onRequestConfirm: (payload: ProposalConfirmPayload) => void;
}

export function ProposalInboxBanner({
  myProposals,
  isRespondingProposal,
  onRespondProposal,
  onRequestConfirm,
}: ProposalInboxBannerProps) {
  if (myProposals.length === 0) return null;

  const isUserMentor = myProposals[0]?.isMentor ?? false;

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
            onClick={() => onRespondProposal('DECLINE_ALL')}
            disabled={isRespondingProposal}
            className="px-3.5 py-2 rounded-xl bg-surface hover:bg-surface-subtle text-foreground-subtle font-bold text-xs transition border border-border cursor-pointer self-start sm:self-auto disabled:opacity-50"
          >
            🍃 今回はすべて見送る
          </button>
        )}
      </div>

      {/* 先輩/後輩候補カードリスト */}
      {myProposals.length === 1 ? (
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
              onClick={() => onRequestConfirm({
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
              onClick={() => onRespondProposal('DECLINE', myProposals[0].matchId)}
              disabled={isRespondingProposal}
              className="px-3 py-2.5 rounded-xl bg-surface hover:bg-surface-subtle text-foreground-subtle font-bold text-xs transition border border-border cursor-pointer disabled:opacity-50"
            >
              <span>🍃 今回は見送る</span>
            </button>
          </div>
        </div>
      ) : (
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
                    onClick={() => onRequestConfirm({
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
                    onClick={() => onRespondProposal('DECLINE', p.matchId)}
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
}
