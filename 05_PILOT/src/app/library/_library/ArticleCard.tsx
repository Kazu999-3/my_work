"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { getChampIcon } from "@/lib/ddragonClient";
import { getChampionJaName } from "@/app/_champions/champDisplayHelper";
import FreshnessBadge from "./FreshnessBadge";
import type { ArticleItem } from "./types";

// 記事カード（パッチ鮮度・チャンネル・文字数・辞典/レーンガイドへのリンク）
// 2026-10-07: app/library/page.tsx（796行）から分割。表示内容・動作は分割前と同じ。
export default function ArticleCard({ article: a, onOpen }: { article: ArticleItem; onOpen: () => void }) {
  const champs = a.champion ? a.champion.split(",").map(c => c.trim()).filter(Boolean) : [];
  const validChamps = champs.filter((c) => c.toLowerCase() !== "unknown");
  return (
                  <div
                    onClick={onOpen}
                    className="p-3.5 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-amber-500/50 transition cursor-pointer flex flex-col justify-between gap-3 shadow-xs hover:bg-zinc-850"
                  >
                    <div className="space-y-2">
                      {/* 🏷️ パッチ ＆ 鮮度バッジ */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {a.patch && (
                          <span
                            className="px-2 py-0.5 rounded-md bg-zinc-800 text-amber-300 font-mono text-[10px] font-bold border border-zinc-700"
                            title={a.is_explicit_patch
                              ? 'タイトル・本文に明記されていたパッチです'
                              : 'パッチ表記が無いため、公開日（無ければ取込日）から推定したパッチです'}
                          >
                            🏷️ パッチ {String(a.patch).replace(/^1(\d)\./, '2$1.')}{a.is_explicit_patch ? '' : '（推定）'}
                          </span>
                        )}
                        <FreshnessBadge isOldPatch={a.is_old_patch} daysAgo={a.days_ago} freshness={a.freshness} showUnknownAsModerate />
                        {a.integrated && (
                          <span className="px-2 py-0.5 rounded-md bg-teal-500/10 text-teal-300 text-[10px] font-bold border border-teal-500/30" title="この記事の内容はレーンガイド・チャンピオン辞典に統合済みです">
                            📘 統合済み
                          </span>
                        )}
                        {/* 🗺️ レーンバッジ */}
                        {a.lane && a.lane !== 'COMMON' && (
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
                            a.lane === 'TOP' ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' :
                            a.lane === 'JG' ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' :
                            a.lane === 'MID' ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' :
                            a.lane === 'ADC' ? 'bg-purple-500/15 text-purple-300 border-purple-500/30' :
                            'bg-teal-500/15 text-teal-300 border-teal-500/30'
                          }`}>
                            {a.lane === 'TOP' ? '⚔️ TOP' :
                             a.lane === 'JG' ? '🌲 JG' :
                             a.lane === 'MID' ? '⚡ MID' :
                             a.lane === 'ADC' ? '🏹 ADC' :
                             '🛡️ SUP'}
                          </span>
                        )}
                        {/* ⚔️ 対面バッジ */}
                        {a.isMatchup && a.matchupLabel && (
                          <span className="px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[10px] font-black">
                            ⚔️ {a.matchupLabel.split(/\s*vs\s*/i).map((part) => getChampionJaName(part)).join(' vs ')}
                          </span>
                        )}
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-bold text-xs text-zinc-100 line-clamp-2 leading-snug hover:text-amber-300 transition">
                          {a.title}
                        </h3>
                        {validChamps.length > 0 && (
                          <div className="relative w-7 h-7 rounded-lg overflow-hidden border border-zinc-700 shrink-0">
                            <img
                              src={getChampIcon(validChamps[0])}
                              alt={getChampionJaName(validChamps[0])}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                      </div>

                      {/* 📺 出典（チャンネル） ＆ 文字数バッジ */}
                      <div className="flex items-center gap-2 text-[10px] text-zinc-400 pt-0.5 flex-wrap">
                        <span
                          className="px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300 font-bold border border-zinc-700/60 truncate max-w-full"
                          title="出典: この攻略メモの元になった投稿元（チャンネル・著者）"
                        >
                          出典: 📺 {a.channel || a.author || 'その他・一般（出典未記録）'}
                        </span>
                        {(a.char_count ?? 0) > 0 && (
                          <span className="px-1.5 py-0.5 rounded-md bg-zinc-950 text-amber-400/90 font-mono border border-zinc-800 font-bold">
                            約{a.char_count!.toLocaleString()}字
                          </span>
                        )}
                      </div>

                      {/* 🎯 紐付き先ジャンプ（チャンピオン辞典 または レーンガイド） */}
                      <div className="flex items-center gap-1.5 flex-wrap text-[11px] pt-1">
                        {champs.filter(c => c !== "Unknown").map((c) => (
                          <Link
                            key={c}
                            href={`/?c=${encodeURIComponent(c)}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 hover:text-amber-200 border border-amber-500/30 transition font-black"
                            title={`${c} のチャンピオン辞典・ビルドへジャンプ`}
                          >
                            <img
                              src={getChampIcon(c)}
                              alt={c}
                              className="w-4 h-4 rounded-full object-cover border border-amber-400/40"
                              onError={(ev) => { (ev.target as HTMLElement).style.display = 'none'; }}
                            />
                            <span>{getChampionJaName(c)} 辞典 ↗</span>
                          </Link>
                        ))}

                        {(!a.champion || a.champion === "Unknown" || champs.length === 0) && (
                          <Link
                            href="/lane-guides"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 hover:text-emerald-200 border border-emerald-500/30 transition font-black"
                            title="全JG共通の普遍的マクロ（レーンガイド）へジャンプ"
                          >
                            <span>📚 レーンガイド(JG) ↗</span>
                          </Link>
                        )}

                        {a.tags && Array.isArray(a.tags) && a.tags.length > 0 && (
                          <>
                            <span className="text-[10px] text-zinc-500 font-bold" title="タグ: 記事の分類ラベル。押して絞り込む操作はなく、検索対象にも入りませんが、カテゴリ・レーン・対面(VS)の自動判定に使われます">
                              タグ:
                            </span>
                            {a.tags.slice(0, 2).map((t) => (
                              <span key={t} className="px-1.5 py-0.5 rounded bg-zinc-950 text-zinc-400 border border-zinc-800 text-[10px]">
                                {getChampionJaName(t)}
                              </span>
                            ))}
                            {a.tags.length > 2 && (
                              <span className="text-[10px] text-zinc-500">他{a.tags.length - 2}件（詳細で全表示）</span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-500 border-t border-zinc-800/80 pt-2">
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        {a.published_at ? (
                          <span
                            className="text-zinc-400 font-mono"
                            title="元動画・記事の公開日です。公開日が記録されていない記事では取込日を表示します"
                          >
                            📺 公開日（無ければ取込日）: {a.published_at}
                          </span>
                        ) : (
                          <span title="保管庫へ取り込んだ日です">📅 取込日: {a.created_at ? a.created_at.split("T")[0] : "-"}</span>
                        )}
                        {a.published_at && a.created_at && a.created_at.split("T")[0] !== a.published_at && (
                          <span className="font-mono" title="保管庫へ取り込んだ日です">
                            取込日: {a.created_at.split("T")[0]}
                          </span>
                        )}
                      </div>
                      <span className="flex items-center gap-0.5 text-amber-400 font-bold">
                        詳細を読む <ChevronRight size={12} />
                      </span>
                    </div>
                  </div>
  );
}
