'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Crown, CheckCircle2, ArrowRight, Sparkles, X, Zap } from 'lucide-react';
import championsSummary from '@/data/champions_summary.json';
import { usePilotProfile } from '@/lib/usePilotProfile';
import { usePilotSettings } from '@/app/_champions/usePilotSettings';
import { normalizeRiotIdString, type PilotMainRole } from '@/lib/pilotProfile';

const ROLES: { key: PilotMainRole; label: string; desc: string }[] = [
  { key: 'JG', label: 'JG', desc: 'ジャングル' },
  { key: 'TOP', label: 'TOP', desc: 'トップ' },
  { key: 'MID', label: 'MID', desc: 'ミッド' },
  { key: 'ADC', label: 'ADC', desc: 'ボット' },
  { key: 'SUP', label: 'SUP', desc: 'サポート' },
];

export default function OnboardingWizardModal({
  forceOpen,
  onCloseForce,
}: {
  forceOpen?: boolean;
  onCloseForce?: () => void;
}) {
  const router = useRouter();
  const { profile, loaded, hasRemoteProfile, saveProfile } = usePilotProfile();
  const { favorites, toggleFavorite } = usePilotSettings();

  const [dismissed, setDismissed] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [riotIdInput, setRiotIdInput] = useState('');
  const [riotIdErr, setRiotIdErr] = useState('');
  const [mainRole, setMainRole] = useState<PilotMainRole>('JG');
  const [recentChamps, setRecentChamps] = useState<string[]>([]);
  const [detectingChamps, setDetectingChamps] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile.riotId) setRiotIdInput(profile.riotId);
    if (profile.mainRole) setMainRole(profile.mainRole);
  }, [profile.riotId, profile.mainRole]);

  const shouldAutoOpen =
    loaded && hasRemoteProfile === false && !profile.onboardedAt && !profile.riotId && !dismissed;
  const isOpen = Boolean(forceOpen || shouldAutoOpen);

  if (!isOpen) return null;

  const closeAll = () => {
    setDismissed(true);
    if (onCloseForce) onCloseForce();
  };

  const handleSkip = async () => {
    await saveProfile({ onboardedAt: new Date().toISOString() });
    closeAll();
  };

  const handleStep1Next = async (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeRiotIdString(riotIdInput);
    if (!norm) {
      setRiotIdErr('「名前#タグ」の形式で入力してください（例: Kazurin#JP1）');
      return;
    }
    setRiotIdErr('');
    setStep(2);
    setDetectingChamps(true);
    try {
      const res = await fetch(`/api/soloq/recent-matches?riotId=${encodeURIComponent(norm)}&count=10`);
      const json = await res.json().catch(() => null);
      const counts = new Map<string, number>();
      for (const m of json?.matches || []) {
        const c = String(m.championName || m.champion || '').trim();
        if (c) counts.set(c, (counts.get(c) || 0) + 1);
      }
      const top = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([c]) => c);
      setRecentChamps(top);
    } catch {
      setRecentChamps([]);
    } finally {
      setDetectingChamps(false);
    }
  };

  const roleSuggestedChamps = (championsSummary as any[])
    .filter((c) => Array.isArray(c.roles) && c.roles.includes(mainRole === 'ADC' ? 'BOT' : mainRole))
    .slice(0, 8);

  const candidateChamps = Array.from(new Set([...recentChamps, ...roleSuggestedChamps.map((c) => c.id)])).slice(0, 10);

  const handleFinish = async (goPregame: boolean) => {
    setSaving(true);
    try {
      const norm = normalizeRiotIdString(riotIdInput) || profile.riotId;
      await saveProfile({
        riotId: norm,
        mainRole,
        poolMode: favorites.length > 0 ? 'favorites' : 'default',
        onboardedAt: new Date().toISOString(),
      });
      closeAll();
      if (goPregame) {
        const firstChamp = favorites[0] || recentChamps[0] || '';
        router.push(firstChamp ? `/pregame?my=${encodeURIComponent(firstChamp)}` : '/pregame');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-lg max-h-[92vh] flex flex-col rounded-3xl bg-zinc-900 border border-amber-500/40 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 shrink-0 border-b border-zinc-800 flex items-center justify-between bg-zinc-950/70">
          <div className="flex items-center gap-2">
            <Crown className="w-5 h-5 text-amber-400" />
            <span className="text-sm font-black text-white">KTM PILOT 初期セットアップ（1分）</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-amber-300">Step {step} / 3</span>
            <button
              type="button"
              onClick={closeAll}
              className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
              aria-label="閉じる"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {step === 1 && (
            <form onSubmit={handleStep1Next} className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-black text-white">① Riot ID とメインロールを設定</h2>
                <p className="text-xs text-zinc-400">
                  DB に保存されるため、別PCで開いた際も入力不要で自動復元されます。
                </p>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-300">Riot ID（名前#タグ）</label>
                <input
                  type="text"
                  value={riotIdInput}
                  onChange={(e) => {
                    setRiotIdInput(e.target.value);
                    if (riotIdErr) setRiotIdErr('');
                  }}
                  placeholder="例: Kazurin#JP1"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-700 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500"
                />
                {riotIdErr && <p className="text-xs font-bold text-rose-400">{riotIdErr}</p>}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-zinc-300">メインロール</label>
                <div className="grid grid-cols-5 gap-1.5">
                  {ROLES.map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => setMainRole(r.key)}
                      className={`py-2 rounded-xl text-xs font-black border cursor-pointer transition ${
                        mainRole === r.key
                          ? 'bg-amber-500 text-zinc-950 border-amber-400'
                          : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={handleSkip}
                  className="text-xs text-zinc-400 hover:text-zinc-200 underline cursor-pointer"
                >
                  あとで設定してスキップ
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <span>次へ（マイプール選択）</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-black text-white">② よく使うチャンピオン（マイプール）を選択</h2>
                <p className="text-xs text-zinc-400">
                  {detectingChamps
                    ? '直近戦績から使用チャンピオンを自動抽出しています...'
                    : recentChamps.length > 0
                    ? '直近戦績のよく使うチャンピオンとロール候補を表示しています（タップで選択）。'
                    : `${mainRole} の主要チャンピオンをタップしてマイプールに登録できます。`}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {candidateChamps.map((cid) => {
                  const info = (championsSummary as any[]).find((c) => c.id === cid);
                  const selected = favorites.includes(cid);
                  return (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => toggleFavorite(cid)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        selected
                          ? 'bg-amber-500/20 text-amber-300 border-amber-500/60'
                          : 'bg-zinc-950 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      {selected ? '★ ' : ''}
                      {info?.jpName || cid}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
                >
                  ← 戻る
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <span>次へ（使い方の確認）</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-black text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span>③ 準備完了！毎試合の基本サイクル</span>
                </h2>
                <p className="text-xs text-zinc-400">
                  日常で使うのは上部の4画面だけです。迷ったら、この早見表のとおりに開いてください。
                </p>
              </div>

              {/* SPEC 66-2: 日常4画面の使い分け早見表（名称は現行ナビ名称に合わせる） */}
              <div className="grid grid-cols-1 gap-2 text-xs">
                {[
                  {
                    when: 'キャラのことを調べたいとき',
                    screen: 'チャンピオン辞典',
                    can: 'キャラの性能・装備・苦手な相手を調べる',
                  },
                  {
                    when: '試合直前・ローディング中',
                    screen: '試合前の要点',
                    can: '対面の要点・初動ルート・ガンク先を30秒で確認する',
                  },
                  {
                    when: '対策を詳しく見たいとき・試合後',
                    screen: '試合の対策と振り返り（コーチ）',
                    can: '詳しい対面対策・試合後の振り返り・成績の分析を見る',
                  },
                  {
                    when: '自分の持ちキャラを見直したいとき',
                    screen: 'よく使うキャラ',
                    can: 'よく使うキャラの苦手な相手と対策を一覧で見る',
                  },
                ].map((row) => (
                  <div
                    key={row.screen}
                    className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 flex items-start gap-2.5"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-px" />
                    <div className="min-w-0">
                      <span className="text-zinc-400">{row.when} → </span>
                      <strong className="text-white">「{row.screen}」</strong>
                      <div className="text-zinc-400 mt-0.5">{row.can}</div>
                    </div>
                  </div>
                ))}
                <p className="text-[11px] text-zinc-500 px-1">
                  ショートカット：Ctrl + K で、どの画面からでもチャンピオン・対面へすぐ移動できます。
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleFinish(false)}
                  className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold cursor-pointer"
                >
                  保存して閉じる
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleFinish(true)}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{saving ? '保存中...' : '保存して試合前の要点を開く'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
