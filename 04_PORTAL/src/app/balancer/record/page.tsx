'use client';

import { useEffect, useState, useRef, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { RefreshCw, Trophy, Target, ArrowLeftRight, ShieldAlert, LogIn } from 'lucide-react';
import { toast } from '../../../components/Toaster';
import CustomSubNav from '../../../components/CustomSubNav';
import ConfirmDialog from '../../../components/ConfirmDialog';
import { useCurrentUser } from '../../../hooks/useCurrentUser';

import { ROLES, type PlayerStat, type PlayerPoolItem, type ChampionItem, type ActiveChampSelector, type Role } from './_parts/types';
import { getOcrAliases, saveOcrAlias, parseDurationText, OCR_ALIAS_STORAGE_KEY } from './_parts/ocrUtils';
import { useOcrImageProcessor } from './_parts/useOcrImageProcessor';
import ChampionSelectorModal from './_parts/ChampionSelectorModal';
import TeamStatsTable from './_parts/TeamStatsTable';
import MatchSummaryControls from './_parts/MatchSummaryControls';

function CustomRecordPageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pendingId = searchParams.get('pending_id');
  const { user, loading: userLoading } = useCurrentUser();

  // OCR学習データのクラウド同期
  useEffect(() => {
    fetch('/api/admin/ocr-aliases')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.ok && data.aliases && typeof data.aliases === 'object') {
          const local = getOcrAliases();
          const merged = { ...local, ...data.aliases };
          localStorage.setItem(OCR_ALIAS_STORAGE_KEY, JSON.stringify(merged));
        }
      })
      .catch(() => {});
  }, []);

  const [playersPool, setPlayersPool] = useState<PlayerPoolItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error' | ''; text: string }>({ type: '', text: '' });
  const [winningTeam, setWinningTeam] = useState<'BLUE' | 'RED' | null>(null);
  const [durationText, setDurationText] = useState('');
  const [isFinalMatch, setIsFinalMatch] = useState(false);
  const [championsList, setChampionsList] = useState<ChampionItem[]>([]);
  const championsListRef = useRef(championsList);
  useEffect(() => {
    championsListRef.current = championsList;
  }, [championsList]);

  const [activeChampSelector, setActiveChampSelector] = useState<ActiveChampSelector | null>(null);
  // 構成反映の上書き確認（画面内モーダル）。確認待ちの反映先構成を保持する。
  const [pendingRestore, setPendingRestore] = useState<any | null>(null);
  // 試合結果の保存確認（確定前に勝者・入力状況・実行される処理を明示する）
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false);

  // 10人分のステートを初期化
  const [stats, setStats] = useState<PlayerStat[]>(() => {
    const initial: PlayerStat[] = [];
    (['BLUE', 'RED'] as const).forEach((team) => {
      ROLES.forEach((role) => {
        initial.push({
          name: '',
          team,
          currentRole: role,
          kills: '',
          deaths: '',
          assists: '',
          vision: 0,
          champion_name: '',
          damage_dealt: 0,
          damage_taken: 0,
          heal_shield: 0,
          objective_damage: 0,
          cs: 0,
        });
      });
    });
    return initial;
  });

  // OCR画像解析フック
  const {
    analyzing,
    isDragging,
    ocrApplied,
    clearOcrApplied,
    ocrSummary,
    handleImageUpload,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  } = useOcrImageProcessor({
    playersPool,
    championsList,
    stats,
    setStats,
    setWinningTeam,
    setDurationText,
    setMessage,
  });

  // クリップボードからの画像貼り付け (Ctrl+V)
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const file = items[i].getAsFile();
          if (file) {
            handleImageUpload(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [playersPool, championsList, handleImageUpload]);

  // スタッツ値変更ハンドラ
  const handleStatChangeByIndex = (index: number, field: keyof PlayerStat, value: string) => {
    setStats((prev) => {
      const next = [...prev];
      const target = { ...next[index] };

      if (['kills', 'deaths', 'assists'].includes(field)) {
        // 空欄は「未入力」のまま保持（保存時に0として送る）。0を入力したら0として保持
        (target as any)[field] = value === '' ? '' : Number(value) || 0;
      } else if (['vision', 'damage_dealt', 'damage_taken', 'heal_shield', 'objective_damage', 'cs', 'gold', 'penta_kills'].includes(field)) {
        (target as any)[field] = Number(value) || 0;
      } else {
        (target as any)[field] = value;
      }

      // 手で直した項目はOCR反映の色付けを外す
      if (target.ocr_filled_fields?.includes(field)) {
        target.ocr_filled_fields = target.ocr_filled_fields.filter((f) => f !== field);
      }

      // OCR修正の自動学習
      if (field === 'name' && target.raw_ocr_name && value && target.raw_ocr_name !== value) {
        saveOcrAlias(target.raw_ocr_name, value);
      }

      next[index] = target;
      return next;
    });
  };

  // チャンピオン読み込み
  const loadChampions = async () => {
    try {
      const res = await fetch('/api/riot/champions');
      const data = await res.json();
      if (res.ok && data.champions) {
        setChampionsList(data.champions);
      } else {
        throw new Error(data.error || '一覧を取得できませんでした');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setMessage({ type: 'error', text: `チャンピオン一覧の読み込み失敗: ${msg}` });
    }
  };

  useEffect(() => {
    loadChampions();
    fetch('/api/players/list')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.players && Array.isArray(data.players)) {
          setPlayersPool(data.players.map((p: any) => ({ name: p.name, ign: p.ign })));
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  // バランサー結果の適用
  const applyBalancerResult = (br: any) => {
    if (!br || (!br.teamBlue && !br.teamRed)) return false;
    setStats(() => {
      const initial: PlayerStat[] = [];
      ROLES.forEach((role) => {
        const pb = br.teamBlue?.find((p: any) => (p.currentRole || p.role) === role);
        initial.push({
          name: pb ? pb.name : '',
          team: 'BLUE',
          currentRole: role,
          kills: '',
          deaths: '',
          assists: '',
          vision: 0,
          champion_name: '',
          damage_dealt: 0,
          damage_taken: 0,
          heal_shield: 0,
          objective_damage: 0,
          cs: 0,
        });
      });
      ROLES.forEach((role) => {
        const pr = br.teamRed?.find((p: any) => (p.currentRole || p.role) === role);
        initial.push({
          name: pr ? pr.name : '',
          team: 'RED',
          currentRole: role,
          kills: '',
          deaths: '',
          assists: '',
          vision: 0,
          champion_name: '',
          damage_dealt: 0,
          damage_taken: 0,
          heal_shield: 0,
          objective_damage: 0,
          cs: 0,
        });
      });
      return initial;
    });
    return true;
  };

  // 初期ロード時のチーム分け復元
  useEffect(() => {
    const isValidPendingUuid = Boolean(
      pendingId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pendingId)
    );
    if (isValidPendingUuid && pendingId) {
      fetch(`/api/balancer/pending?id=${pendingId}`)
        .then((res) => res.json())
        .then((data) => {
          if (data?.balanceResult) {
            applyBalancerResult(data.balanceResult);
            setMessage({ type: 'success', text: '✅ バランサーのチーム分け編成（10名）を自動ロードしました！' });
          }
        })
        .catch(console.error);
    } else {
      try {
        const cached = localStorage.getItem('balancer_last_result');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && (parsed.teamBlue || parsed.teamRed)) {
            applyBalancerResult(parsed);
            setMessage({ type: 'success', text: '⚡ 直前のチーム分け構成（10名）を自動反映しました！' });
          }
        }
      } catch (e) {
        console.error('Failed to load cached balancer result:', e);
      }
    }
  }, [pendingId]);

  // BLUE ⇄ RED 陣営入替
  const handleSwapTeams = () => {
    if (typeof window !== 'undefined' && !window.confirm('入力済みのプレイヤー名・スコア・勝敗選択を BLUE と RED で丸ごと入れ替えます。よろしいですか？')) {
      return;
    }
    setStats((prev) => {
      const next = [...prev];
      for (let i = 0; i < 5; i++) {
        const blueIdx = i;
        const redIdx = i + 5;
        const blueStat = { ...next[blueIdx], team: 'RED' as const };
        const redStat = { ...next[redIdx], team: 'BLUE' as const };
        next[blueIdx] = redStat;
        next[redIdx] = blueStat;
      }
      return next;
    });
    setWinningTeam((prev) => (prev === 'BLUE' ? 'RED' : prev === 'RED' ? 'BLUE' : null));
    clearOcrApplied('winner');
    setMessage({ type: 'success', text: '🔁 BLUE陣営とRED陣営を反転しました！' });
  };

  const handleRestoreCachedBalancer = () => {
    try {
      const cached = localStorage.getItem('balancer_last_result');
      const parsed = cached ? JSON.parse(cached) : null;
      if (!parsed || (!parsed.teamBlue && !parsed.teamRed)) {
        setMessage({ type: 'error', text: '直前のチーム分け情報が見つかりませんでした。' });
        return;
      }
      // 反映すると入力済みスコア（チャンピオン・K/D/A等）が初期化されるため、入力済みがある場合は上書き確認を出す。
      // 名前は、反映先構成と異なる名前が入力されている場合のみ入力済みとみなす
      // （初期表示で自動反映された名前そのままなら確認を出さない）。
      const cachedNameBySlot = new Map<string, string>();
      ROLES.forEach((role) => {
        const pb = parsed.teamBlue?.find((p: any) => (p.currentRole || p.role) === role);
        cachedNameBySlot.set(`BLUE:${role}`, pb ? pb.name : '');
        const pr = parsed.teamRed?.find((p: any) => (p.currentRole || p.role) === role);
        cachedNameBySlot.set(`RED:${role}`, pr ? pr.name : '');
      });
      const hasEnteredScore = stats.some(
        (s) =>
          (s.name.trim() !== '' && s.name !== (cachedNameBySlot.get(`${s.team}:${s.currentRole}`) ?? '')) ||
          s.champion_name.trim() !== '' ||
          s.kills !== '' ||
          s.deaths !== '' ||
          s.assists !== '' ||
          s.vision > 0 ||
          s.damage_dealt > 0 ||
          s.damage_taken > 0 ||
          s.heal_shield > 0 ||
          s.objective_damage > 0 ||
          s.cs > 0 ||
          (s.gold ?? 0) > 0 ||
          (s.penta_kills ?? 0) > 0 ||
          (s.ocr_filled_fields?.length ?? 0) > 0
      );
      if (hasEnteredScore) {
        setPendingRestore(parsed);
        return;
      }
      if (applyBalancerResult(parsed)) {
        setMessage({ type: 'success', text: '⚡ 直前のチーム分け構成（10人）を反映しました！' });
        return;
      }
      setMessage({ type: 'error', text: '直前のチーム分け情報が見つかりませんでした。' });
    } catch {
      setMessage({ type: 'error', text: 'チーム分け情報の読み込みに失敗しました。' });
    }
  };

  // 試合結果の送信・保存
  // 既存バリデーション（保存ボタン押下時と確定時の両方で同じ判定を通す）
  const validateSubmit = (): boolean => {
    if (!winningTeam) {
      setMessage({ type: 'error', text: '勝利チームを選択してください。' });
      return false;
    }

    const unselected = stats.find((s) => !s.name);
    if (unselected) {
      setMessage({ type: 'error', text: `全員のプレイヤー名を入力してください。（${unselected.team} ${unselected.currentRole} が未選択）` });
      return false;
    }

    const uniqueNames = new Set(stats.map((s) => s.name));
    if (uniqueNames.size < 10) {
      setMessage({ type: 'error', text: '同じプレイヤーが重複して登録されています。10人全員別のプレイヤーを選択してください。' });
      return false;
    }
    return true;
  };

  // 保存ボタン: バリデーションを通ったら即送信せず、確定確認ダイアログを出す
  const handleSubmit = () => {
    if (!validateSubmit()) return;
    setSaveConfirmOpen(true);
  };

  const executeSubmit = async () => {
    if (!validateSubmit()) return;

    setSubmitting(true);
    setMessage({ type: '', text: '' });

    try {
      const parsedDuration = parseDurationText(durationText);
      const res = await fetch('/api/match/record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          winningTeam,
          winning_team: winningTeam,
          gameDuration: parsedDuration,
          match_duration: parsedDuration,
          isFinalMatch,
          participants: stats.map((s) => ({
            name: s.name,
            team: s.team,
            role: s.currentRole,
            // 空欄は未入力(null)として保存し、0と区別する(2026-12-27確定)
            kills: s.kills === '' ? null : Number(s.kills),
            deaths: s.deaths === '' ? null : Number(s.deaths),
            assists: s.assists === '' ? null : Number(s.assists),
            vision_score: s.vision,
            champion_name: s.champion_name,
            damage_dealt: s.damage_dealt,
            damage_taken: s.damage_taken,
            heal_shield: s.heal_shield,
            objective_damage: s.objective_damage,
            cs: s.cs,
            penta_kills: s.penta_kills || 0,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '保存に失敗しました');

      if (pendingId) {
        await fetch(`/api/balancer/pending?id=${pendingId}`, { method: 'DELETE' }).catch(() => {});
      }

      // 直前の試合結果とMMR変動サマリーをsessionStorageへ一時保管（バランサー側でハイライト表示）
      try {
        if (typeof window !== 'undefined' && Array.isArray(data.updates)) {
          sessionStorage.setItem('ktm_last_match_result', JSON.stringify({
            matchId: data.matchId,
            winningTeam,
            updates: data.updates.map((u: any) => ({
              name: u.name,
              team: u.team,
              role: u.role,
              champion_name: u.champion_name,
              mmrDelta: u.mmrDelta || 0,
              newMmr: u.newMmr || u.currentMmr || 0,
            })),
            recordedAt: Date.now(),
          }));
        }
      } catch {}

      toast.success('✅ 試合結果を記録し、MMRを更新しました！');
      setMessage({ type: 'success', text: '✅ 試合結果を記録し、MMRを更新しました！（チーム分け画面へ戻ります）' });
      setDurationText('');

      setTimeout(() => {
        router.push('/balancer?recorded=1');
      }, 500);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setMessage({ type: 'error', text: `保存エラー: ${msg}` });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <RefreshCw className="h-8 w-8 text-primary animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground-soft p-4 md:p-8">
      {/* 構成反映の上書き確認モーダル */}
      <ConfirmDialog
        open={pendingRestore !== null}
        title="入力済みの内容を上書きしますか？"
        message={'入力済みのプレイヤー名・チャンピオン・K/D/Aなどのスコアが消え、直前のチーム分け構成（10人）で上書きされます。\n（勝敗選択・試合時間はそのまま残ります）'}
        confirmLabel="上書きして反映する"
        onCancel={() => setPendingRestore(null)}
        onConfirm={() => {
          const parsed = pendingRestore;
          setPendingRestore(null);
          if (parsed && applyBalancerResult(parsed)) {
            setMessage({ type: 'success', text: '⚡ 直前のチーム分け構成（10人）を反映しました！' });
          } else {
            setMessage({ type: 'error', text: '直前のチーム分け情報が見つかりませんでした。' });
          }
        }}
      />
      {/* 試合結果の保存確認モーダル */}
      <ConfirmDialog
        open={saveConfirmOpen}
        title="試合結果を保存して確定しますか？"
        message={(() => {
          const enteredCount = stats.filter((s) => s.name?.trim()).length;
          const kdaMissingCount = stats.filter((s) => s.kills === '' || s.deaths === '' || s.assists === '').length;
          const poolNames = new Set(playersPool.map((p) => p.name));
          const offRosterNames =
            playersPool.length > 0
              ? stats.map((s) => s.name?.trim()).filter((n): n is string => Boolean(n) && !poolNames.has(n as string))
              : null;
          return [
            `勝者: ${winningTeam ?? '未選択'}`,
            `入力人数: ${enteredCount} / 10名`,
            `K/D/A空欄: ${kdaMissingCount}名分（空欄は0として保存されます）`,
            offRosterNames === null
              ? '名簿外の名前: 名簿未取得のため未確認'
              : offRosterNames.length > 0
                ? `名簿外の名前: あり（${offRosterNames.join('、')}）`
                : '名簿外の名前: なし',
            '',
            '確定するとMMR更新・ベット精算・Discord通知が実行されます。',
          ].join('\n');
        })()}
        confirmLabel="保存して確定する"
        onCancel={() => setSaveConfirmOpen(false)}
        onConfirm={() => {
          setSaveConfirmOpen(false);
          void executeSubmit();
        }}
      />
      <div className="max-w-6xl mx-auto space-y-6">
        <CustomSubNav />

        {/* ヘッダー */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <h1 className="text-2xl md:text-3xl font-extrabold text-foreground flex items-center gap-3">
              <Trophy className="h-7 w-7 md:h-8 md:w-8 text-success-600" />
              カスタム試合を手動記録
            </h1>
            <p className="text-xs font-bold text-muted-strong mt-1.5">
              <span className="text-danger-600 dark:text-danger-400">必須: 勝者・プレイヤー10名</span>
              <span className="mx-1.5 opacity-50">／</span>
              任意: チャンピオン・K/D/A・試合時間など（K/D/Aの空欄は0として保存されます）
            </p>
            <p className="text-xs font-bold text-muted-strong mt-0.5">
              <span className="inline-block w-3 h-3 rounded-sm bg-amber-100 dark:bg-amber-950/40 border border-amber-400 align-[-2px] mr-1" />
              黄色の項目はスクショOCRで反映された箇所です。保存前に内容を確認してください（手で直すと色が外れます）。
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleSwapTeams}
              className="flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl bg-surface-subtle hover:bg-surface-hover text-foreground-soft font-bold text-xs border border-border transition cursor-pointer"
              title="Blue側5人とRed側5人のプレイヤー・スコア・勝敗選択を丸ごと反転します"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 text-primary-600" />
              <span>🔁 陣営入替 (Blue ⇄ Red)</span>
            </button>
            <button
              type="button"
              onClick={handleRestoreCachedBalancer}
              className="flex items-center gap-2 px-4 py-2 min-h-[44px] rounded-xl bg-gradient-to-r from-primary-500 to-primary-600 hover:from-primary-600 hover:to-primary-700 text-white font-bold text-xs shadow-xs transition cursor-pointer"
              title="直前にバランサーで決定した10人の編成を一括自動入力します"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>⚡ 直前のチーム分け構成（10人）を反映</span>
            </button>
          </div>
        </div>

        <div className="bg-surface border border-border rounded-xl p-6 shadow-2xl">
          {message.text && (
            <div
              role={message.type === 'error' ? 'alert' : undefined}
              className={`mb-6 p-4 rounded-lg text-sm font-bold border ${
                message.type === 'success'
                  ? 'bg-success-100 text-success-700 border-success-edge-soft'
                  : 'bg-danger-100 border-danger-edge text-danger-700 dark:bg-danger-950/40 dark:text-danger-300'
              }`}
            >
              {message.type === 'error' ? `⚠️ ${message.text}` : message.text}
            </div>
          )}

          {/* OCR信頼度サマリー（反映時点の内訳。未特定・未反映があれば警告色） */}
          {ocrSummary && (
            <div
              className={`mb-6 p-4 rounded-lg text-sm border ${
                ocrSummary.unresolvedCount > 0 || ocrSummary.unfilledFieldCount > 0
                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border-amber-400 dark:border-amber-500'
                  : 'bg-success-100 text-success-700 border-success-edge-soft'
              }`}
            >
              <p className="font-extrabold mb-1.5">📸 OCR信頼度サマリー（反映時点）</p>
              <ul className="font-bold space-y-0.5">
                <li>
                  名前が名簿と一致: {ocrSummary.resolvedCount}名
                  （うち学習済み別名で解決: {ocrSummary.aliasHitCount}名）
                  {ocrSummary.preservedBalancerCount > 0 &&
                    `／バランサー登録名を優先保護: ${ocrSummary.preservedBalancerCount}名`}
                  ／未特定: {ocrSummary.unresolvedCount}名
                </li>
                <li>
                  読み取れず未反映（空欄）: {ocrSummary.unfilledFieldCount}項目
                  （チャンピオン {ocrSummary.unfilledChampionCount}項目／K/D/A {ocrSummary.unfilledKdaCount}項目）
                </li>
              </ul>
              <p className="text-xs font-bold mt-1.5">
                {ocrSummary.unresolvedCount > 0 || ocrSummary.unfilledFieldCount > 0
                  ? '⚠ 未特定・未反映があります。黄色の項目とあわせて保存前に確認してください（空欄のK/D/Aは0として保存されます）。手で直した後の残りは保存ボタン近くの未入力件数で確認できます。'
                  : '全員の名前が特定でき、チャンピオン・K/D/Aも空欄なく反映されています。黄色の項目は保存前に内容を確認してください。'}
              </p>
            </div>
          )}

          {/* 画像貼り付け・アップロードエリア */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`mb-8 p-8 border-2 border-dashed rounded-xl flex flex-col items-center justify-center gap-3 transition-all ${
              isDragging
                ? 'border-success-edge-strong bg-success-50 text-success-700'
                : 'border-border bg-black/3 text-muted-strong hover:border-border hover:bg-black/5'
            }`}
          >
            {analyzing ? (
              <div className="flex flex-col items-center gap-2 py-4">
                <RefreshCw className="h-10 w-10 text-success-600 animate-spin" />
                <span className="text-sm font-bold text-success-700 animate-pulse">対戦結果画像を解析中...</span>
              </div>
            ) : (
              <div
                className="text-center cursor-pointer w-full py-4"
                onClick={() => {
                  const input = document.createElement('input');
                  input.type = 'file';
                  input.accept = 'image/*';
                  input.onchange = (e) => {
                    const file = (e.target as HTMLInputElement).files?.[0];
                    if (file) handleImageUpload(file);
                  };
                  input.click();
                }}
              >
                <div className="flex justify-center mb-3">
                  <Target className="h-12 w-12 text-success-500 animate-pulse" />
                </div>
                <p className="font-bold text-foreground mb-1 text-base">スクリーンショット画像を貼り付け (Ctrl+V)</p>
                <p className="text-xs text-muted-strong mb-1">または、ここにファイルをドラッグ＆ドロップ / クリックして選択</p>
                <p className="text-[11px] text-primary font-semibold">
                  💡 対戦後リザルト画面のほか、インゲーム観戦スコアボード（TAB画面）のスクショもそのまま貼り付け可能です
                </p>
                <p className="text-[10px] text-muted-strong mt-1">
                  ※ スクショから読み取れない項目は空欄のままになり、保存時に0として記録されます。OCRで反映された項目は黄色で表示されます。試合識別用の試合IDは保存時に自動発行されます。
                </p>
              </div>
            )}
          </div>

          {/* チーム入力グリッド */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8">
            <TeamStatsTable
              team="BLUE"
              indices={[0, 1, 2, 3, 4]}
              stats={stats}
              playersPool={playersPool}
              championsList={championsList}
              onStatChange={handleStatChangeByIndex}
              onOpenChampSelector={(team, role, slotIndex) => setActiveChampSelector({ team, role, slotIndex })}
            />
            <TeamStatsTable
              team="RED"
              indices={[5, 6, 7, 8, 9]}
              stats={stats}
              playersPool={playersPool}
              championsList={championsList}
              onStatChange={handleStatChangeByIndex}
              onOpenChampSelector={(team, role, slotIndex) => setActiveChampSelector({ team, role, slotIndex })}
            />
          </div>

          {/* 試合結果コントロール（勝敗・時間・最終戦・送信） */}
          <MatchSummaryControls
            winningTeam={winningTeam}
            onSelectWinningTeam={(team) => {
              setWinningTeam(team);
              clearOcrApplied('winner');
            }}
            durationText={durationText}
            onChangeDurationText={(text) => {
              setDurationText(text);
              clearOcrApplied('duration');
            }}
            isFinalMatch={isFinalMatch}
            onChangeIsFinalMatch={setIsFinalMatch}
            submitting={submitting}
            missingNamesCount={stats.filter((s) => !s.name?.trim()).length}
            enteredCount={stats.filter((s) => s.name?.trim()).length}
            blueKills={stats.filter((s) => s.team === 'BLUE').reduce((sum, s) => sum + (Number(s.kills) || 0), 0)}
            redKills={stats.filter((s) => s.team === 'RED').reduce((sum, s) => sum + (Number(s.kills) || 0), 0)}
            kdaMissingCount={stats.filter((s) => s.kills === '' || s.deaths === '' || s.assists === '').length}
            duplicateCount={(() => {
              const names = stats.map((s) => s.name?.trim()).filter(Boolean) as string[];
              return names.length - new Set(names).size;
            })()}
            ocrWinnerApplied={ocrApplied.winner}
            ocrDurationApplied={ocrApplied.duration}
            onSubmit={handleSubmit}
          />
        </div>
      </div>

      {/* チャンピオン選択モーダル */}
      {activeChampSelector && (
        <ChampionSelectorModal
          activeSelector={activeChampSelector}
          championsList={championsList}
          onSelect={(slotIndex, championId) => handleStatChangeByIndex(slotIndex, 'champion_name', championId)}
          onClose={() => setActiveChampSelector(null)}
          onReloadChampions={loadChampions}
        />
      )}
    </div>
  );
}

export default function CustomRecordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background flex items-center justify-center">
          <RefreshCw className="h-8 w-8 text-primary animate-spin" />
        </div>
      }
    >
      <CustomRecordPageContent />
    </Suspense>
  );
}
