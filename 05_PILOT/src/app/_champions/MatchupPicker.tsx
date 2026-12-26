'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { AlertTriangle, Zap, CheckCircle2, XCircle, HelpCircle, ArrowRight, Swords, X } from 'lucide-react';
import { JG_MATCHUP_PROFILES, EnemyJgProfile, MatchupAdvice } from '@/data/jg_matchups';
import { getChampIcon } from '@/lib/ddragonClient';
import { loadActiveMatchup, type ActiveMatchupState } from '@/lib/activeMatchup';

interface MatchupPickerProps {
  /** 自分の候補を選んだとき。enemyId は相手を実際に選んだ場合のみ渡り、サンプル表示中は空文字 */
  onSelectMyChampion: (champId: string, enemyId: string) => void;
  favorites: string[];
  onClose?: () => void;
}

export const MatchupPicker: React.FC<MatchupPickerProps> = ({
  onSelectMyChampion,
  favorites,
  onClose,
}) => {
  // SPEC 71-62: 初期値リー・シンはサンプル表示。実際に相手を選ぶまでは
  // 「自分の選択・現在の対面」と誤認しないようサンプル明記し、引き継ぎもしない。
  const [selectedEnemyId, setSelectedEnemyId] = useState<string>('LeeSin');
  const [hasChosenEnemy, setHasChosenEnemy] = useState(false);
  const chooseEnemy = (id: string) => {
    // SPEC 72-72: 相手を変更しただけでは保存済みの対面（activeMatchup）は
    // 消えない・上書きされない。保存が変わるのは候補の決定ボタンを押したときだけ。
    setSelectedEnemyId(id);
    setHasChosenEnemy(true);
  };

  // SPEC 72-72: 保存済みの対面を表示し、表示中の相手（未保存）と取り違えないようにする
  const [savedMatchup, setSavedMatchup] = useState<ActiveMatchupState | null>(null);
  useEffect(() => {
    setSavedMatchup(loadActiveMatchup());
  }, []);

  const champNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const profile of Object.values(JG_MATCHUP_PROFILES)) {
      map.set(profile.id, profile.name);
      for (const advice of profile.adviceList) {
        if (!map.has(advice.myChampId)) map.set(advice.myChampId, advice.myChampName);
      }
    }
    return map;
  }, []);
  const nameOf = (id: string) => champNameById.get(id) || id;

  // 候補の決定は専用ボタンからのみ（カード本体の誤タップでは選択・保存しない）
  const selectCandidate = (myChampId: string) => {
    if (hasChosenEnemy) {
      setSavedMatchup({ my: myChampId, enemy: selectedEnemyId, lane: 'JUNGLE', updatedAt: new Date().toISOString() });
      onSelectMyChampion(myChampId, selectedEnemyId);
    } else {
      // サンプル表示のままでは相手を保存しない（SPEC 71-62）。
      // 保存済みの相手があれば消さずに残し、自分だけ更新する（page.tsx側も同じ扱い）。
      setSavedMatchup((prev) =>
        prev?.enemy
          ? { ...prev, my: myChampId }
          : { my: myChampId, enemy: '', lane: prev?.lane || 'JUNGLE', updatedAt: new Date().toISOString() }
      );
      onSelectMyChampion(myChampId, '');
    }
  };

  const enemyProfile: EnemyJgProfile | undefined = JG_MATCHUP_PROFILES[selectedEnemyId];

  // 全JGリスト
  const enemyList = useMemo(() => {
    return Object.values(JG_MATCHUP_PROFILES);
  }, []);

  // おすすめピックを評価順（有利 ➔ 五分 ➔ 不利）にソート。お気に入りに入っているキャラは優先
  const sortedAdvice = useMemo(() => {
    if (!enemyProfile) return [];
    return [...enemyProfile.adviceList].sort((a, b) => {
      const isFavA = favorites.includes(a.myChampId) ? 1 : 0;
      const isFavB = favorites.includes(b.myChampId) ? 1 : 0;
      if (isFavA !== isFavB) return isFavB - isFavA; // お気に入りを先頭へ

      const scoreMap: Record<string, number> = { favored: 2, even: 1, unfavored: 0 };
      return scoreMap[b.rating] - scoreMap[a.rating];
    });
  }, [enemyProfile, favorites]);

  const getDangerBadge = (danger: 'S' | 'A' | 'B' | 'C') => {
    switch (danger) {
      case 'S':
        return <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/40 text-[11px] font-black">危険度 S (初動超凶暴)</span>;
      case 'A':
        return <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/40 text-[11px] font-black">危険度 A (要警戒)</span>;
      case 'B':
        return <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/40 text-[11px] font-black">危険度 B (標準)</span>;
      case 'C':
        return <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[11px] font-black">危険度 C (序盤虚弱)</span>;
    }
  };

  const getRatingBadge = (rating: 'favored' | 'even' | 'unfavored') => {
    switch (rating) {
      case 'favored':
        return (
          <span className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-xs font-black">
            <CheckCircle2 className="w-3.5 h-3.5" />
            有利 (Hard Counter)
          </span>
        );
      case 'even':
        return (
          <span className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/40 text-xs font-black">
            <HelpCircle className="w-3.5 h-3.5" />
            五分 (Skill Matchup)
          </span>
        );
      case 'unfavored':
        return (
          <span className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-400 border border-rose-500/40 text-xs font-black">
            <XCircle className="w-3.5 h-3.5" />
            不利 (Disadvantage)
          </span>
        );
    }
  };

  return (
    <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 sm:p-6 space-y-6 shadow-2xl backdrop-blur-md">
      {/* ヘッダー */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-400">
              <Swords className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-zinc-100 flex items-center gap-2">
                🎯 対面相性チェッカー (Matchup Picker)
              </h2>
              <p className="text-xs text-zinc-400">
                相手JGを選ぶと、登録済みの対策データからカウンター候補（有利／五分／不利）と勝ち筋を表示します
              </p>
            </div>
          </div>
        </div>

        <div className="w-full sm:w-auto flex flex-col items-stretch sm:items-end gap-2">
          {/* SPEC 71-39: 入口を探し直さなくても閉じられる閉じるボタン */}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="対面チェッカーを閉じる"
              className="self-end flex items-center gap-1 px-3 min-h-[40px] rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold border border-zinc-700 transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> 閉じる
            </button>
          )}
          {/* 敵JG選択ドロップダウン（スマホ等用） */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-zinc-400 shrink-0">
              相手JG{hasChosenEnemy ? ':' : '（サンプル表示中）:'}
            </span>
            <select
              value={selectedEnemyId}
              onChange={(e) => chooseEnemy(e.target.value)}
              aria-label="相手JGを選択"
              className="w-full sm:w-48 min-h-[40px] bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-1.5 text-xs font-bold text-zinc-100 focus:outline-none focus:border-rose-500"
            >
              {enemyList.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.id})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* SPEC 71-62: サンプル明記＋選択方式・判定根拠の説明（実態どおり） */}
      <div className="space-y-1.5 text-[11px] leading-relaxed text-zinc-400">
        {!hasChosenEnemy && (
          <p className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 font-bold">
            初期表示はサンプル（リー・シン相手）です。実際の相手JGを選んでください。
          </p>
        )}
        <p>
          選択方式: 相手は対策データが登録済みの主要JG {enemyList.length}体から、プルダウンか下のボタンで選びます（名前検索や全チャンピオンからの選択はありません）。
        </p>
        <p>
          判定根拠: 有利／五分／不利は勝率などの統計の自動計算ではなく、相手ごとに登録された対策データ（勝ち筋・鉄則）に基づく判定です。並び順は★お気に入り（マイプール）を先に、その中で有利→五分→不利の順です。
        </p>
      </div>

      {/* SPEC 72-72: 保存済みの対面と、相手変更だけでは保存が変わらないことの明示 */}
      <div className="px-3 py-2 rounded-xl bg-zinc-950/80 border border-zinc-800 text-[11px] leading-relaxed text-zinc-400">
        {savedMatchup?.enemy ? (
          <p>
            保存済みの対面（試合前へ引き継ぎ中）:{' '}
            <strong className="text-zinc-100">
              {savedMatchup.my ? `${nameOf(savedMatchup.my)} vs ` : ''}{nameOf(savedMatchup.enemy)}
            </strong>
            。相手を変更しただけではこの保存は変わりません。下の候補の決定ボタンを押したときだけ上書きされます。
            {hasChosenEnemy && selectedEnemyId !== savedMatchup.enemy && (
              <span className="text-amber-300 font-bold"> 現在表示中の相手（{nameOf(selectedEnemyId)}）はまだ保存されていません。</span>
            )}
          </p>
        ) : (
          <p>
            保存済みの対面はありません。相手を選んで候補の決定ボタンを押すと、その対面が保存されて試合前画面へ引き継がれます。相手を変更しただけでは保存されません。
          </p>
        )}
      </div>

      {/* 敵JGアイコンクイックセレクター */}
      <div className="space-y-2">
        <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">主要JGからクイック選択:</span>
        <div className="flex flex-wrap gap-2">
          {enemyList.map((e) => {
            const isSelected = e.id === selectedEnemyId;
            return (
              <button
                key={e.id}
                type="button"
                onClick={() => chooseEnemy(e.id)}
                aria-pressed={isSelected && hasChosenEnemy}
                className={`flex items-center gap-2 px-3 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  isSelected && hasChosenEnemy
                    ? 'bg-rose-500 text-white shadow-lg shadow-rose-500/30 ring-2 ring-rose-400 scale-105'
                    : isSelected
                    ? 'bg-amber-500/10 text-amber-200 border border-dashed border-amber-500/60'
                    : 'bg-zinc-800/80 hover:bg-zinc-700/80 text-zinc-300 border border-zinc-700/50'
                }`}
              >
                <img
                  src={getChampIcon(e.id)}
                  alt={e.name}
                  className="w-5 h-5 rounded-full object-cover"
                  onError={(ev) => {
                    (ev.target as HTMLElement).style.display = 'none';
                  }}
                />
                <span>{e.name}</span>
                {isSelected && !hasChosenEnemy && <span className="text-[10px] font-black">サンプル</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* 選択された敵JGのプロファイル */}
      {enemyProfile && (
        <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-4 space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <img
                src={getChampIcon(enemyProfile.id)}
                alt={enemyProfile.name}
                className="w-12 h-12 rounded-2xl border-2 border-rose-500/60 object-cover shadow-md"
              />
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-black text-zinc-100">{enemyProfile.name}</h3>
                  {!hasChosenEnemy && (
                    <span className="text-[11px] px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-black border border-amber-500/40">
                      サンプル表示
                    </span>
                  )}
                  <span className="text-xs px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300 font-bold border border-zinc-700">
                    {enemyProfile.archetype}
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-1">
                  {getDangerBadge(enemyProfile.dangerLevel)}
                  <span className="text-xs text-zinc-400 font-medium">
                    インベード警戒: <strong className="text-zinc-200">{enemyProfile.invadeRisk}</strong>
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-zinc-900/90 border border-zinc-800 px-3 py-2 rounded-xl text-xs space-y-0.5">
              <span className="text-zinc-400 font-bold block">初動スタイル:</span>
              <span className="text-amber-300 font-bold">{enemyProfile.clearStyle}</span>
            </div>
          </div>

          <div className="bg-rose-950/20 border border-rose-900/40 rounded-xl p-3 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <span className="font-bold text-rose-300 block">対面対策の鉄則（相手を腐らせる方法）:</span>
              <p className="text-zinc-300 leading-relaxed">{enemyProfile.coreWeakness}</p>
            </div>
          </div>
        </div>
      )}

      {/* あなたのおすすめピック一覧 */}
      <div className="space-y-3">
        <div className="space-y-1">
          <h3 className="text-xs sm:text-sm font-black text-zinc-200 uppercase tracking-wider flex items-center gap-2 flex-wrap">
            <Zap className="w-4 h-4 text-amber-400" />
            カウンター候補（★マイプール優先） ({sortedAdvice.length}体)
            {!hasChosenEnemy && <span className="text-[11px] text-amber-300 normal-case">※サンプル（リー・シン相手）の候補です</span>}
          </h3>
          {/* SPEC 71-62: 引き継ぎの実態と表示を一致させる */}
          <p className="text-[11px] text-zinc-500 leading-relaxed">
            カード本体を押しても選択されません（スクロール中の誤タップ防止）。各カード下部の決定ボタンを押すと、そのキャラの詳細ガイドが開きます。相手を選んでから押した場合はその対面が保存され、試合前画面（プレゲーム）へ引き継がれます（詳細画面・AIコーチには相手は自動表示されません）。サンプル表示のまま押した場合はサンプルの相手は保存されず、保存済みの相手があればそのまま残ります。
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {sortedAdvice.map((advice) => {
            const isFav = favorites.includes(advice.myChampId);
            return (
              <div
                key={advice.myChampId}
                className={`p-4 rounded-xl border relative overflow-hidden flex flex-col justify-between ${
                  advice.rating === 'favored'
                    ? 'bg-emerald-950/15 border-emerald-800/40'
                    : advice.rating === 'even'
                    ? 'bg-amber-950/15 border-amber-800/40'
                    : 'bg-rose-950/15 border-rose-800/40'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={getChampIcon(advice.myChampId)}
                        alt={advice.myChampName}
                        className="w-9 h-9 rounded-xl border border-zinc-700 object-cover"
                      />
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-black text-zinc-100">
                            {advice.myChampName}
                          </span>
                          {isFav && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-black border border-amber-500/40">
                              ★ マイプール
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-zinc-400">{advice.myChampId}</span>
                      </div>
                    </div>
                    {getRatingBadge(advice.rating)}
                  </div>

                  {/* 一言要約 */}
                  <div className="text-xs font-bold text-zinc-200">
                    『{advice.headline}』
                  </div>

                  {/* 実戦の鉄則 */}
                  <div className="bg-zinc-950/60 rounded-lg p-2.5 text-[11px] text-zinc-300 leading-relaxed border border-zinc-800/60">
                    <span className="font-bold text-zinc-400 block mb-0.5">勝ち筋・キラーアクション:</span>
                    {advice.keyRule}
                  </div>
                </div>

                <div className="mt-3 pt-2 border-t border-zinc-800/60 text-[11px]">
                  <span className="text-zinc-500">
                    有利スパイク: <strong className="text-zinc-300">{advice.powerSpikeAdvantage.toUpperCase()}</strong>
                  </span>
                  {/* SPEC 72-72: 選択・保存はこの決定ボタンだけ。押すと何が保存されるか文言で示す */}
                  <button
                    type="button"
                    onClick={() => selectCandidate(advice.myChampId)}
                    aria-label={
                      hasChosenEnemy
                        ? `${advice.myChampName} vs ${enemyProfile?.name || selectedEnemyId} の対面を保存してガイドを見る`
                        : `${advice.myChampName}のガイドを見る（サンプルの相手は保存しません）`
                    }
                    className="mt-2 w-full min-h-[44px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer transition"
                  >
                    <span>
                      {hasChosenEnemy
                        ? `この対面（${advice.myChampName} vs ${enemyProfile?.name || selectedEnemyId}）を保存してガイドを見る`
                        : savedMatchup?.enemy
                        ? 'ガイドを見る（保存済みの相手はそのまま）'
                        : 'ガイドを見る（相手は保存しません）'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
