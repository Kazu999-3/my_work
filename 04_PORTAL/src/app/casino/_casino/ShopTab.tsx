"use client";

import { CheckCircle2, LogIn, ShoppingBag } from 'lucide-react';
import { SHOP_ITEM_LIST } from '../../../lib/shopItems';

// 購入前に「自動適用」か「Discordで発動宣言」か分かるよう商品カードに出す注記。
// 根拠（2026-12-27 実コード確認）: 現在の商品4品はすべて自動適用。
// - lottery_ticket: lib/lotteryEngine が日曜抽選で自動消費
// - scratch_card: /api/bet/scratch で購入と同時に抽選
// - bet_insurance: lib/matchRecord/settlement が不的中時に自動消費・返還
// - victory_bonus_doubler: lib/matchRecord/calculator が勝利時に自動消費
// /api/bet/shop/announce もこの4品を発動宣言の対象外としている。
// ここに無い商品（旧特権チケット等）は、所持後に Discord 発動宣言が必要な扱いになる。
const AUTO_APPLY_NOTES: Record<string, string> = {
  lottery_ticket: '自動適用：毎週日曜22:00に自動で抽選されます（発動宣言は不要）',
  scratch_card: '自動適用：購入と同時にその場で抽選されます（発動宣言は不要）',
  bet_insurance: '自動適用：勝敗予想が外れたときに50%が自動で返還されます（発動宣言は不要）',
  victory_bonus_doubler: '自動適用：次回カスタムで選手として勝利したときに自動で適用されます（発動宣言は不要）',
};

// タブ5: KTMショップ
// 2026-10-07: app/casino/page.tsx（1,635行）から分割。表示内容・動作は分割前と同じ。
export default function ShopTab({ shopMessage, handleBuyItem, inventory = [], user, userLoading, loginWithDiscord }: {
  shopMessage: string | null;
  handleBuyItem: (itemId: string, itemName: string, price: number, quantity?: number) => void;
  inventory?: Array<{ id: string; name: string; icon: string; boughtAt: string }>;
  user?: any;
  userLoading?: boolean;
  loginWithDiscord?: (redirect?: string) => void;
}) {
  return (
    <>
          <div className="bg-surface rounded-3xl p-6 md:p-8 border border-black/10 shadow-sm space-y-6">
            <div className="flex items-center justify-between border-b border-surface-subtle pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-primary-50 text-primary-600 flex items-center justify-center font-bold">
                  <ShoppingBag size={20} />
                </div>
                <div>
                  <h2 className="text-lg font-black text-foreground whitespace-nowrap">KTMショップ</h2>
                  <p className="text-xs text-muted-strong">貯めたコインで、宝くじ・スクラッチくじ・全損保険・激闘チケットと交換できます</p>
                </div>
              </div>
            </div>

            {!user && !userLoading && (
              <div className="p-4 rounded-2xl bg-[#5865F2]/10 border-2 border-[#5865F2]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs font-bold text-foreground leading-relaxed">
                  🔐 商品の購入にはDiscordログインが必要です。価格や内容はこのまま確認できますが、購入ボタンを押す前に先にログインしてください。
                </p>
                <button
                  type="button"
                  onClick={() => loginWithDiscord?.('/casino')}
                  className="shrink-0 px-5 py-2.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] text-white font-black text-xs transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn size={14} />
                  Discordでログイン
                </button>
              </div>
            )}

            {shopMessage && (
              <div className="p-4 rounded-2xl bg-primary-50 border border-primary-edge-soft text-primary-800 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 size={16} className="shrink-0 text-primary-600" />
                {shopMessage}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {SHOP_ITEM_LIST.map((item) => (
                <div
                  key={item.id}
                  className="p-5 rounded-3xl bg-background border-2 border-border/80 hover:border-primary-edge transition-all flex flex-col justify-between space-y-4 group shadow-xs"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-3xl">{item.icon}</span>
                      <span className="px-2.5 py-1 rounded-full bg-primary-100 text-primary-900 text-[10px] font-black">
                        {item.badge}
                      </span>
                    </div>
                    <h3 className="font-black text-foreground text-sm group-hover:text-primary-700 transition-colors">
                      {item.name}
                    </h3>
                    <p className="text-xs text-muted-strong leading-relaxed whitespace-pre-line">
                      {item.desc}
                    </p>
                    {AUTO_APPLY_NOTES[item.id] ? (
                      <p className="text-[11px] font-bold leading-relaxed rounded-xl px-2.5 py-2 bg-success-50 border border-success-edge-soft text-success-900">
                        ✅ {AUTO_APPLY_NOTES[item.id]}
                      </p>
                    ) : (
                      <p className="text-[11px] font-bold leading-relaxed rounded-xl px-2.5 py-2 bg-amber-50 border border-amber-300 text-amber-950">
                        📣 Discordで発動宣言が必要：購入後、所持チケットから「Discordで発動宣言する」を押して初めて適用されます
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-border">
                    <span className="text-sm font-black text-primary-600 font-mono">
                      🪙 {item.price.toLocaleString()} {item.id === 'lottery_ticket' ? '/ 1口' : ''}
                    </span>
                    {item.id === 'lottery_ticket' ? (
                      <div className="grid grid-cols-3 gap-2.5 w-full sm:w-auto sm:min-w-[300px]">
                        {[
                          { qty: 1, cls: 'bg-stone-900 hover:bg-primary-600 text-white' },
                          { qty: 5, cls: 'bg-primary-500 hover:bg-primary-600 text-stone-950' },
                          { qty: 10, cls: 'bg-gradient-to-r from-primary-600 to-primary-600 hover:from-primary-500 hover:to-primary-500 text-white' },
                        ].map(({ qty, cls }) => (
                          <button
                            key={qty}
                            type="button"
                            onClick={() => handleBuyItem(item.id, item.name, item.price, qty)}
                            className={`min-h-[52px] px-3 py-2.5 rounded-xl font-black transition-colors cursor-pointer shadow-xs flex flex-col items-center justify-center leading-tight ${cls}`}
                            title={`${qty}口購入（合計 ${(item.price * qty).toLocaleString()}コイン）`}
                          >
                            <span className="text-sm">{qty}口</span>
                            <span className="text-[10px] font-bold opacity-80">{(item.price * qty).toLocaleString()}コイン</span>
                          </button>
                        ))}
                      </div>
                    ) : item.id === 'scratch_card' ? (
                      <button
                        onClick={() => handleBuyItem(item.id, item.name, item.price, 1)}
                        className="px-4 py-2 rounded-xl bg-gradient-to-r from-primary-600 to-primary-500 hover:from-primary-500 hover:to-primary-400 text-white text-xs font-black transition-colors cursor-pointer shadow-sm flex items-center gap-1"
                      >
                        <span>🥠</span>
                        <span>今すぐ削る！</span>
                      </button>
                    ) : (() => {
                      const holdCount = inventory.filter((it: any) => it.id === item.id).length;
                      const isMax = Boolean(item.maxHold && holdCount >= item.maxHold);
                      if (isMax) {
                        return (
                          <button
                            disabled
                            className="px-4 py-2 rounded-xl bg-surface-subtle border border-border text-foreground-soft text-xs font-black cursor-not-allowed opacity-75"
                            title={`最大${item.maxHold}枚までしか所持できません（現在: ${holdCount}/${item.maxHold}枚）`}
                          >
                            所持上限 ({holdCount}/{item.maxHold})
                          </button>
                        );
                      }
                      return (
                        <button
                          onClick={() => handleBuyItem(item.id, item.name, item.price, 1)}
                          className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-primary-600 text-white text-xs font-black transition-colors cursor-pointer shadow-sm"
                        >
                          {item.maxHold ? `交換する (${holdCount}/${item.maxHold})` : '交換する'}
                        </button>
                      );
                    })()}
                  </div>
                </div>
              ))}
            </div>
          </div>
    </>
  );
}
