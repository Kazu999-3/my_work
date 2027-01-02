"use client";

import Link from "next/link";
import { BookOpen, X, ExternalLink, Copy, Check, Trash2 } from "lucide-react";
import { getChampIcon } from "@/lib/ddragonClient";
import FreshnessBadge from "./FreshnessBadge";
import type { ArticleDetail } from "./types";
import type { ReactNode } from "react";

// XSS安全な軽量Markdownインライン整形（**太字**のみを<strong>化）
function renderInlineBold(text: string): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i} className="font-bold text-zinc-50">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    )
  );
}

// XSS安全な軽量Markdownブロック整形（見出し・引用・箇条書き・区切り線）
function renderArticleMarkdown(raw: string): ReactNode {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  return (
    <div className="space-y-1.5">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-2" />;
        if (/^---+$/.test(trimmed)) {
          return <hr key={idx} className="border-zinc-800 my-3" />;
        }
        if (trimmed.startsWith("### ")) {
          return (
            <h4 key={idx} className="text-xs sm:text-sm font-black text-amber-300 pt-2">
              {renderInlineBold(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith("## ")) {
          return (
            <h3 key={idx} className="text-sm sm:text-base font-black text-amber-200 pt-3 pb-1 border-b border-zinc-800">
              {renderInlineBold(trimmed.slice(3))}
            </h3>
          );
        }
        if (trimmed.startsWith("# ")) {
          return (
            <h2 key={idx} className="text-base sm:text-lg font-black text-zinc-50 pt-3 pb-1">
              {renderInlineBold(trimmed.slice(2))}
            </h2>
          );
        }
        if (trimmed.startsWith("> ")) {
          return (
            <blockquote
              key={idx}
              className="pl-3 py-1 border-l-2 border-amber-500/60 bg-amber-950/20 text-amber-200/90 text-xs rounded-r-md"
            >
              {renderInlineBold(trimmed.slice(2))}
            </blockquote>
          );
        }
        if (/^[-*・]\s+/.test(trimmed)) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-2">
              <span className="text-amber-400 shrink-0">•</span>
              <span>{renderInlineBold(trimmed.replace(/^[-*・]\s+/, ""))}</span>
            </div>
          );
        }
        return <p key={idx} className="leading-relaxed">{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}

// 記事詳細モーダル（旧パッチ警告・辞典/コーチ/レーンガイドへの導線・元ソース・本文、コピー/削除）
// 2026-10-07: app/library/page.tsx（796行）から分割。表示内容・動作は分割前と同じ。
export default function ArticleDetailModal({ detailArticle, detailLoading, detailError, copied, deleting, onCopy, onDelete, onRetry, onClose }: {
  detailArticle: ArticleDetail | null;
  detailLoading: boolean;
  detailError?: string | null;
  copied: boolean;
  deleting: boolean;
  onCopy: () => void;
  onDelete: () => void;
  onRetry?: () => void;
  onClose: () => void;
}) {
  return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="relative w-full max-w-3xl bg-zinc-900 border border-zinc-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between p-4 border-b border-zinc-800 bg-zinc-950/80">
              <div className="min-w-0 flex-1 pr-3">
                <div className="flex items-center gap-2 mb-1 flex-wrap">
                  <span className="text-[10px] text-amber-400 font-black uppercase tracking-wider">
                    ARTICLE DETAIL
                  </span>
                  {detailArticle?.patch && (
                    <span
                      className="px-2 py-0.5 rounded-md bg-zinc-800 text-amber-300 font-mono text-[10px] font-bold border border-zinc-700"
                      title={detailArticle.is_explicit_patch
                        ? 'タイトル・本文に明記されていたパッチです'
                        : 'パッチ表記が無いため、公開日（無ければ取込日）から推定したパッチです'}
                    >
                      🏷️ パッチ {String(detailArticle.patch).replace(/^1(\d)\./, '2$1.')}{detailArticle.is_explicit_patch ? '' : '（推定）'}
                    </span>
                  )}
                  <FreshnessBadge isOldPatch={detailArticle?.is_old_patch} daysAgo={detailArticle?.days_ago} freshness={detailArticle?.freshness} />
                  {/* 🗺️ レーンバッジ */}
                  {detailArticle?.lane && detailArticle.lane !== 'COMMON' && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-black border bg-zinc-800 text-amber-300 border-zinc-700">
                      {detailArticle.laneLabel || detailArticle.lane}
                    </span>
                  )}
                  {/* ⚔️ 対面バッジ */}
                  {detailArticle?.isMatchup && detailArticle.matchupLabel && (
                    <span className="px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-black">
                      ⚔️ {detailArticle.matchupLabel}
                    </span>
                  )}
                  {detailArticle?.published_at && (
                    <span className="text-[10px] text-zinc-400 font-mono" title="元動画・記事の公開日です。公開日が記録されていない記事では取込日を表示します">
                      📺 公開日（無ければ取込日）: {detailArticle.published_at}
                    </span>
                  )}
                </div>
                <h2 className="text-sm sm:text-base font-black text-zinc-100 truncate">
                  {detailArticle?.title || "記事読み込み中..."}
                </h2>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={onCopy}
                  className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                  title="本文をコピー"
                >
                  {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                  <span>{copied ? "コピー完了" : "コピー"}</span>
                </button>
                <button
                  onClick={onDelete}
                  disabled={!detailArticle || deleting}
                  className="px-2.5 py-1 rounded-lg bg-rose-950/30 hover:bg-rose-900/40 border border-rose-800/60 text-rose-400 text-xs font-bold transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  title="この記事を保管庫から削除"
                >
                  <Trash2 size={13} />
                  <span>{deleting ? "削除中..." : "削除"}</span>
                </button>
                <button
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs sm:text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap font-sans">
              {detailLoading ? (
                <div className="py-20 text-center text-zinc-500">記事データを取得中...</div>
              ) : detailArticle ? (
                <>
                  {/* ⚠️ 旧パッチ警告バナー */}
                  {detailArticle.is_old_patch && (
                    <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2.5">
                      <span className="text-base shrink-0">⚠️</span>
                      <div className="space-y-0.5">
                        <div className="font-bold text-rose-300">
                          旧パッチ・過去環境の保管です (推定 パッチ {String(detailArticle.patch).replace(/^1(\d)\./, '2$1.')} / 公開: {detailArticle.published_at || '不明'})
                        </div>
                        <p className="text-[11px] text-rose-300/80 leading-snug">
                          アイテム・ルーンの数値仕様やジャングルペットの仕様など、現在の最新シーズン仕様と乖離している可能性があります。普遍的なマクロや判断原則を中心に参考にしてください。
                        </p>
                      </div>
                    </div>
                  )}

                  {/* 双方向連携バナー */}
                  {detailArticle.champion && detailArticle.champion !== "Unknown" ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/30 text-xs">
                      <div className="flex items-center gap-2">
                        <img
                          src={getChampIcon(detailArticle.champion)}
                          alt={detailArticle.champion}
                          className="w-6 h-6 rounded-md object-cover border border-amber-400"
                        />
                        <span className="font-bold text-amber-200">
                          対象チャンピオン: {detailArticle.champion}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/?c=${encodeURIComponent(detailArticle.champion)}`}
                          className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-[11px] font-bold transition flex items-center gap-1"
                        >
                          👑 辞典でビルド・思考録を見る
                        </Link>
                        <Link
                          href={`/coach?my=${encodeURIComponent(detailArticle.champion)}`}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold transition flex items-center gap-1 shadow-sm"
                        >
                          🤖 AIコーチで設計図を見る
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/30 text-xs">
                      <div className="flex items-center gap-2">
                        <BookOpen size={16} className="text-emerald-400" />
                        <span className="font-bold text-emerald-200">
                          分類: 全JG共通の普遍的マクロ知見
                        </span>
                      </div>
                      <Link
                        href="/lane-guides"
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold transition flex items-center gap-1"
                      >
                        📚 レーンガイド（JG章）で読む ↗
                      </Link>
                    </div>
                  )}

                  {/* 出典・日付・状態（信頼度の目安。実態どおりの区分のみ表示） */}
                  <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-[11px] space-y-1.5">
                    <div className="font-bold text-zinc-200">出典・日付・状態</div>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-zinc-400">
                      <div className="min-w-0 break-words">
                        <dt className="inline font-bold text-zinc-300">出典: </dt>
                        <dd className="inline">{detailArticle.author || (detailArticle.source_url ? '元ソース（下のリンク）' : '未記録')}</dd>
                      </div>
                      <div>
                        <dt className="inline font-bold text-zinc-300">公開日: </dt>
                        <dd className="inline font-mono">{detailArticle.published_at || '未記録'}</dd>
                        <span className="text-zinc-500">（記録が無い記事は取込日を表示）</span>
                      </div>
                      <div>
                        <dt className="inline font-bold text-zinc-300">取込日: </dt>
                        <dd className="inline font-mono">{detailArticle.created_at ? detailArticle.created_at.split('T')[0] : '未記録'}</dd>
                      </div>
                      <div>
                        <dt className="inline font-bold text-zinc-300">対象パッチ: </dt>
                        <dd className="inline font-mono">
                          {detailArticle.patch ? `${String(detailArticle.patch).replace(/^1(\d)\./, '2$1.')}${detailArticle.is_explicit_patch ? '（本文等に明記）' : '（日付からの推定）'}` : '未判定'}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline font-bold text-zinc-300">レビュー状態: </dt>
                        <dd className="inline">
                          {detailArticle.review_status === 'approved'
                            ? '確認済み（承認済み）'
                            : detailArticle.review_status === 'pending'
                              ? '確認待ち（承認前）'
                              : detailArticle.review_status === 'rejected'
                                ? '却下済み'
                                : '未記録（この区分では判定できません）'}
                        </dd>
                      </div>
                      <div>
                        <dt className="inline font-bold text-zinc-300">統合状態: </dt>
                        <dd className="inline">
                          {(detailArticle.tags || []).includes('__INTEGRATED__')
                            ? 'レーンガイド・チャンピオン辞典へ統合済み'
                            : '統合済み表示なし'}
                        </dd>
                      </div>
                    </dl>
                    <p className="text-zinc-500 leading-relaxed">
                      鮮度バッジ（現行メタ／1〜2パッチ前／旧パッチ）は対象パッチと現行パッチの差から判定します。レビュー状態は内容の正確さを保証するものではなく、古いパッチの記事は数値仕様が現在と違う可能性があります。
                    </p>
                    {(() => {
                      const visibleTags = (detailArticle.tags || []).filter(
                        (t) => !/^__.+__$/.test(t) && !/^reference:/i.test(t)
                      );
                      return visibleTags.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-800/80">
                          <span className="font-bold text-zinc-300">タグ:</span>
                          {visibleTags.map((t) => (
                            <span key={t} className="px-1.5 py-0.5 rounded bg-zinc-900 text-zinc-300 border border-zinc-800 text-[10px]">
                              {t}
                            </span>
                          ))}
                          <span className="text-zinc-500">（分類ラベル。検索・絞り込みの直接対象ではなく、カテゴリ・レーン・対面(VS)の自動判定に使われます）</span>
                        </div>
                      ) : (
                        <p className="text-zinc-500 pt-1 border-t border-zinc-800/80">タグ: なし（分類ラベルが付いていない記事です）</p>
                      );
                    })()}
                  </div>

                  {detailArticle.source_url && (
                    <div className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-[11px] flex items-center justify-between gap-2">
                      <span className="text-zinc-400 truncate">元ソース: {detailArticle.source_url}</span>
                      <a
                        href={detailArticle.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-amber-400 hover:text-amber-300 font-bold shrink-0 flex items-center gap-0.5"
                      >
                        開く <ExternalLink size={11} />
                      </a>
                    </div>
                  )}
                  <div className="space-y-1">
                    {renderArticleMarkdown(detailArticle.content || detailArticle.raw_content || "本文がありません")}
                  </div>
                </>
              ) : (
                <div className="py-16 text-center space-y-3">
                  <div className="text-rose-400 font-bold text-xs sm:text-sm">
                    {detailError || "記事の取得に失敗しました。"}
                  </div>
                  {onRetry && (
                    <button
                      onClick={onRetry}
                      className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold transition cursor-pointer"
                    >
                      再試行する
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
  );
}
