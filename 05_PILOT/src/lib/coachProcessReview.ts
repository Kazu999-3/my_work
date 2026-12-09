/**
 * 勝ち負け（結果論）から切り離して「判断力・プロセス・習慣」を鍛えるコーチ上達道場エンジン。
 *
 * 1. プロセス通信簿（味方運ゼロの5項目・100点採点）
 * 2. 勝ち試合の隠れミス ＆ 負け試合の再現すべき好判断
 * 3. 自分の実戦盤面から出題する 1分意思決定ドリル（3択クイズ）
 * 4. 今の弱点に一番効く「ゆにか記事 TOP 3」レコメンド
 * 5. 悪癖の卒業トラッカー（5試合連続ゼロで卒業＆再発アラート）
 */

import type { PostgameTempoReport, TempoPrescription } from './postgameTempo';

export interface ProcessMetricItem {
  key: 'early_tempo' | 'recall_efficiency' | 'vision_discipline' | 'collapse_discipline' | 'invade_response';
  label: string;
  score: number; // 0..20
  maxScore: 20;
  status: 'good' | 'ok' | 'warn';
  detail: string;
}

export interface ProcessScorecard {
  totalScore: number; // 0..100
  grade: 'S' | 'A' | 'B' | 'C' | 'D';
  summary: string;
  items: ProcessMetricItem[];
}

export interface ProcessHighlights {
  hiddenMistake: {
    badge: string;
    title: string;
    detail: string;
  };
  reproducibleGoodPlay: {
    badge: string;
    title: string;
    detail: string;
  };
}

export interface DecisionDrill {
  id: string;
  title: string;
  situation: string;
  options: [string, string, string];
  correctIndex: 0 | 1 | 2;
  explanation: string;
  studyLabel: string;
  studyUrl: string;
}

export interface YunikaRecommendation {
  key: string;
  title: string;
  reason: string;
  href: string;
}

export type HabitKey = TempoPrescription['id'];

export interface HabitHistoryEntry {
  matchId: string;
  recordedAt: string;
  triggered: HabitKey[];
}

export interface HabitGraduationItem {
  key: HabitKey;
  label: string;
  cleanStreak: number;
  status: 'graduated' | 'relapsed' | 'improving' | 'active' | 'no_data';
  badgeText: string;
  studyUrl: string;
}

const HABIT_LABELS: Record<HabitKey, { label: string; query: string }> = {
  low_gold_recall: { label: '細切れリコール（低ゴールド帰還）', query: 'リコール' },
  counter_jungle: { label: 'カジャ被弾時の受け身・縦割り漏れ', query: '縦割り' },
  late_cw_gap: { label: '20分以降のコントロールワード空白', query: 'ワード' },
  ally_collapse_vision: { label: '劣勢・味方崩壊時の単独視界デス', query: '負けてる' },
};

const ALL_HABIT_KEYS: HabitKey[] = [
  'low_gold_recall',
  'counter_jungle',
  'late_cw_gap',
  'ally_collapse_vision',
];

const HABIT_STORAGE_KEY = 'pilot_habit_graduation_history_v1';
export const GRADUATION_STREAK = 5;

function yunikaUrl(query: string): string {
  return `/library?channel=${encodeURIComponent('ゆにか/Yunika')}&q=${encodeURIComponent(query)}`;
}

function countLowGoldRecalls(report: PostgameTempoReport): number {
  return (report.recalls || []).filter(
    (r) => r.kind === 'recall' && r.goldBefore !== null && r.goldBefore < 800,
  ).length;
}

/** 1. 味方運ゼロのプロセス通信簿（5項目×20点＝100点満点） */
export function evaluateProcessScorecard(report: PostgameTempoReport): ProcessScorecard {
  const prescIds = new Set((report.prescriptions || []).map((p) => p.id));
  const deathLoss = report.replay.breakdown.find((b) => b.cause === 'death');
  const deathMinCount = deathLoss?.minutes ?? 0;
  const lossCount = report.replay.lossSegments.length;
  const lowGoldCount = countLowGoldRecalls(report);
  const invadeCount = report.replay.invadeEvents?.length ?? 0;

  // ① 序盤テンポ（デス起因ロス・大きなロス区間数）
  let earlyScore = 20;
  if (deathMinCount >= 3) earlyScore -= 12;
  else if (deathMinCount >= 1) earlyScore -= 6;
  if (lossCount >= 4) earlyScore -= 6;
  else if (lossCount >= 2) earlyScore -= 3;
  earlyScore = Math.max(4, earlyScore);

  // ② 買い物効率（細切れリコール回避）
  let recallScore = 20;
  if (prescIds.has('low_gold_recall')) recallScore = lowGoldCount >= 3 ? 6 : 10;
  else if (lowGoldCount >= 1) recallScore = 15;

  // ③ 20分以降CW維持
  let visionScore = 20;
  if (prescIds.has('late_cw_gap')) visionScore = 6;

  // ④ 劣勢・味方崩壊時の規律
  let collapseScore = 20;
  if (prescIds.has('ally_collapse_vision')) collapseScore = 8;
  else if (deathMinCount >= 3) collapseScore = 12;

  // ⑤ カジャ・逆サイド対応
  let invadeScore = 20;
  if (prescIds.has('counter_jungle')) invadeScore = invadeCount >= 2 ? 8 : 11;
  else if (invadeCount >= 1) invadeScore = 15;

  const toStatus = (s: number): 'good' | 'ok' | 'warn' => (s >= 16 ? 'good' : s >= 12 ? 'ok' : 'warn');

  const items: ProcessMetricItem[] = [
    {
      key: 'early_tempo',
      label: '序盤テンポ管理',
      score: earlyScore,
      maxScore: 20,
      status: toStatus(earlyScore),
      detail: deathMinCount === 0 ? '15分までデス起因ロスなし' : `デス起因テンポロス ${deathMinCount}分間`,
    },
    {
      key: 'recall_efficiency',
      label: '買い物・リコール効率',
      score: recallScore,
      maxScore: 20,
      status: toStatus(recallScore),
      detail: lowGoldCount === 0 ? '低ゴールド帰還 0回（良好）' : `低ゴールド帰還 ${lowGoldCount}回`,
    },
    {
      key: 'vision_discipline',
      label: '20分以降の視界規律',
      score: visionScore,
      maxScore: 20,
      status: toStatus(visionScore),
      detail: prescIds.has('late_cw_gap') ? '20分以降CW空白を検知' : '20分以降の視界投資を維持',
    },
    {
      key: 'collapse_discipline',
      label: '劣勢時の生存規律',
      score: collapseScore,
      maxScore: 20,
      status: toStatus(collapseScore),
      detail: prescIds.has('ally_collapse_vision') ? '味方崩壊時の単独視界リスクあり' : '無理な単独アクション回避',
    },
    {
      key: 'invade_response',
      label: '敵JG侵入・縦割り対応',
      score: invadeScore,
      maxScore: 20,
      status: toStatus(invadeScore),
      detail: invadeCount === 0 ? '自陣カジャ被弾なし' : `自陣侵入検知 ${invadeCount}回`,
    },
  ];

  const totalScore = items.reduce((acc, it) => acc + it.score, 0);
  const grade: ProcessScorecard['grade'] =
    totalScore >= 90 ? 'S' : totalScore >= 80 ? 'A' : totalScore >= 65 ? 'B' : totalScore >= 50 ? 'C' : 'D';

  const summary =
    totalScore >= 85
      ? report.isWin
        ? '勝ち試合かつプロセスも高水準。今の型をそのまま再現しよう。'
        : '試合は負けたが自分のプロセスは非常に高水準。結果に振り回されずこの型を維持しよう。'
      : totalScore >= 65
        ? report.isWin
          ? '勝利できたが改善余地あり。勝った試合の隠れミスを1つ潰すと勝率が安定する。'
          : '基礎は維持できているが1〜2箇所のテンポ崩れあり。次戦は処方箋1点に絞って修正しよう。'
        : '勝敗以上に序盤テンポ・リコール・視界の立て直しが最優先。1つずつ型を戻そう。';

  return { totalScore, grade, summary, items };
}

/** 2. 勝ち試合の隠れミス ＆ 負け試合の再現すべき好判断 */
export function extractProcessHighlights(report: PostgameTempoReport): ProcessHighlights {
  const firstPresc = (report.prescriptions || [])[0];
  const hiddenMistake = firstPresc
    ? {
        badge: report.isWin ? '🏆 勝ったけど危なかったプレイ' : '🔧 この試合で最優先で直す1点',
        title: firstPresc.title,
        detail: `${firstPresc.triggerEvidence} → ${firstPresc.actionRule}`,
      }
    : report.replay.lossSegments.length > 0
      ? {
          badge: report.isWin ? '🏆 勝ったけど見直したい区間' : '🔧 テンポが落ちた区間',
          title: `${report.replay.lossSegments[0].minute}分台のテンポロス`,
          detail: `CS差 ${report.replay.lossSegments[0].dCsDiff} / G差 ${report.replay.lossSegments[0].dGoldDiff}。次の試合ではこの時間帯のファーム優先度を見直そう。`,
        }
      : {
          badge: report.isWin ? '🏆 勝ち試合の点検' : '🔧 点検メモ',
          title: '大きな構造ミスなし',
          detail: '処方箋レベルの重大ミスは未検出。細かいスキル精度やオブジェクト前の先行リコールをさらに磨こう。',
        };

  const goodPoints: string[] = [];
  const lowGoldCount = countLowGoldRecalls(report);
  const prescIds = new Set((report.prescriptions || []).map((p) => p.id));
  if (lowGoldCount === 0 && !prescIds.has('low_gold_recall')) {
    goodPoints.push('低ゴールドの細切れリコール 0回（買い物の効率が優秀）');
  }
  if (!prescIds.has('late_cw_gap')) {
    goodPoints.push('20分以降のコントロールワード空白なし（終盤視界の規律が良好）');
  }
  if (report.buildAudit.boots.status === 'good') {
    goodPoints.push(`靴タイミングが良好（${report.buildAudit.boots.verdict}）`);
  }
  const deathMin = report.replay.breakdown.find((b) => b.cause === 'death')?.minutes ?? 0;
  if (deathMin === 0) {
    goodPoints.push('15分までデス起因のテンポロス 0分（序盤の安定感が抜群）');
  }
  if ((report.replay.invadeEvents?.length ?? 0) === 0) {
    goodPoints.push('15分まで敵JGの自陣森侵入を許さず中立管理を維持');
  }

  const reproducibleGoodPlay = {
    badge: report.isWin ? '✨ 勝ちに繋がった再現ポイント' : '🛡️ 負けても再現すべき好判断',
    title: goodPoints.length > 0 ? goodPoints[0] : '最後まで試合データを残し振り返りに接続',
    detail:
      goodPoints.length > 1
        ? `他にも「${goodPoints.slice(1, 3).join('」「')}」が良好。勝敗に関係なく次戦も継続しよう。`
        : '良い習慣は負け試合でも崩さないことがレート上昇の最短ルート。',
  };

  return { hiddenMistake, reproducibleGoodPlay };
}

/** 3. 自分の実戦盤面から出題する 1分意思決定ドリル（3択クイズ） */
export function buildDecisionDrills(report: PostgameTempoReport): DecisionDrill[] {
  const drills: DecisionDrill[] = [];
  const prescIds = new Set((report.prescriptions || []).map((p) => p.id));

  if (prescIds.has('counter_jungle') || (report.replay.invadeEvents?.length ?? 0) > 0) {
    const firstInv = report.replay.invadeEvents?.[0];
    const minStr = firstInv ? `${firstInv.minute}分台` : '序盤';
    drills.push({
      id: 'drill_counter_jungle',
      title: `実戦ドリル：${minStr}に敵JGが自陣森へ侵入した瞬間`,
      situation: `この試合の${minStr}、敵JG（${report.opponentChampion || '相手JG'}）が自陣サイドの森に侵入してきた。味方の寄りが遅れる状況で、最もテンポ損が少ない選択は？`,
      options: [
        '逆サイドのレーン主導権を確認し、勝っていれば敵の逆側森へ縦割り侵入／負けていれば割り切って即ファーム＆オブジェクト準備',
        '1人でも自陣バフを守りに行ってスキル全吐きで戦う',
        '何も取らずにベースへ帰還して次のスポーンを待つ',
      ],
      correctIndex: 0,
      explanation:
        'ゆにか原則「縦割りの意識」：敵JGが片側に入った瞬間、逆サイドの森は無防備になる。逆側レーンに主導権があれば縦割り交換、無ければ無理に1v1せず割り切ってテンポを守るのが正解。',
      studyLabel: 'ゆにか記事「縦割りの意識」を読む',
      studyUrl: yunikaUrl('縦割り'),
    });
  }

  const lowGoldCount = countLowGoldRecalls(report);
  if (prescIds.has('low_gold_recall') || lowGoldCount > 0) {
    drills.push({
      id: 'drill_recall_timing',
      title: '実戦ドリル：所持ゴールド600G前後で体力半分になった時',
      situation: `この試合では低ゴールド帰還が${Math.max(1, lowGoldCount)}回発生した。中立キャンプが1〜2箇所残っていて敵JGの位置が逆サイドに見えている時、どう動くべき？`,
      options: [
        'とりあえずすぐリコールしてロングソード1本だけ買う',
        '残りの安全な1〜2キャンプを狩り切って900〜1100G（コア素材＋ブーツ/CW）を揃えてからリコールする',
        'HP半分のまま強引にタワーダイブを仕掛ける',
      ],
      correctIndex: 1,
      explanation:
        'ゆにか原則「1周目のリコールタイミング」：細切れ帰還は移動時間ロスでファーム差・レベル差に直結する。敵JGが逆側なら安全に1〜2キャンプ狩り切ってからまとまった買い物をするのが基本。',
      studyLabel: 'ゆにか記事「リコールタイミング」を読む',
      studyUrl: yunikaUrl('リコール'),
    });
  }

  if (drills.length < 2 && prescIds.has('late_cw_gap')) {
    drills.push({
      id: 'drill_vision_control',
      title: '実戦ドリル：20分以降、バロン・ドラゴン出現60秒前',
      situation: 'オブジェクト出現まで残り60秒。所持金に余裕がある状態でリコールした時、最優先で確保すべき行動は？',
      options: [
        'コントロールワードを1〜2本買い、出現45秒前までにオブジェクト周辺の視界を先取りする',
        '素材アイテムだけ買ってワードは買わずにレーンへ直行する',
        '出現してから1人で暗い川へ歩いて様子を見に行く',
      ],
      correctIndex: 0,
      explanation:
        'ゆにか原則「理想のワード位置・終盤バロン視界」：20分以降のオブジェクト戦は先に視界を取った側が圧倒的有利。出現45〜60秒前の先行リコール＋CW購入が勝率を分ける。',
      studyLabel: 'ゆにか記事「ワード位置・終盤視界」を読む',
      studyUrl: yunikaUrl('ワード'),
    });
  }

  if (drills.length === 0) {
    drills.push({
      id: 'drill_turn_principle',
      title: '実戦ドリル：敵JGがBotガンクに姿を見せた瞬間',
      situation: `${report.myChampion}でトップ側ジャングルを周回中、ミニマップのBotレーンに敵JGが映った。最優先で確認すべきカウンターアクションは？`,
      options: [
        '即座にトップ側オブジェクト（グラブ/ヘラルド）・敵トップ森・Topガンクの3択から最も確実なリターンを取る',
        '今からBotまで歩いてカバーに向かう',
        'とりあえず自陣キャンプだけをゆっくり回って様子を見る',
      ],
      correctIndex: 0,
      explanation:
        'ゆにか原則「相手のJGの位置が分かった時に絶対にやるべきこと」：敵が反対側に映ったら即座に逆側でアクションを起こすことで、チーム全体の損益をプラスに保てる。',
      studyLabel: 'ゆにか記事「相手JGの位置が分かった時」を読む',
      studyUrl: yunikaUrl('相手JG'),
    });
  }

  return drills.slice(0, 2);
}

/** 4. 今の弱点に一番効く「ゆにか記事 TOP 3」自動レコメンド */
export function recommendYunikaArticles(report: PostgameTempoReport): YunikaRecommendation[] {
  const recs: YunikaRecommendation[] = [];
  const added = new Set<string>();
  const add = (rec: YunikaRecommendation) => {
    if (added.has(rec.key)) return;
    added.add(rec.key);
    recs.push(rec);
  };

  for (const p of report.prescriptions || []) {
    if (p.id === 'low_gold_recall') {
      add({
        key: 'recall',
        title: '1周目のリコールタイミング ＆ リコールの重要性',
        reason: `この試合で細切れ帰還を検知（${p.triggerEvidence}）。買い物効率を直すだけで中盤のCS差が改善します。`,
        href: yunikaUrl('リコール'),
      });
    } else if (p.id === 'counter_jungle') {
      add({
        key: 'vertical',
        title: '90%以上ができていないJGの縦割り ＆ 敵JG侵入対応',
        reason: `自陣侵入（カジャ）を検知。逆サイド交換と割り切り判断の基準を整理できます。`,
        href: yunikaUrl('縦割り'),
      });
    } else if (p.id === 'late_cw_gap') {
      add({
        key: 'vision',
        title: 'JGが置く理想のワード位置 ＆ 終盤バロン周りの視界',
        reason: '20分以降のコントロールワード空白を検知。オブジェクト45秒前の視界先取りが直結します。',
        href: yunikaUrl('ワード'),
      });
    } else if (p.id === 'ally_collapse_vision') {
      add({
        key: 'losing',
        title: '負けてる時にJGがやるべきこと ＆ 負けレーン判断',
        reason: '序盤の劣勢展開を検知。勝てるサイドへの投資と単独デス回避の原則を復習できます。',
        href: yunikaUrl('負けてる'),
      });
    }
  }

  // 不足枠を普遍コア記事で補完（常に3件提示）
  const defaults: YunikaRecommendation[] = [
    {
      key: 'enemy_pos',
      title: '相手のJGの位置が分かった時に絶対にやるべきこと',
      reason: '敵JGの視認からカウンターアクションまでの思考速度を上げるJG最重要原則。',
      href: yunikaUrl('相手のJGの位置'),
    },
    {
      key: 'turn',
      title: '知らなければ損をするジャングルのターン制',
      reason: 'ファームとガンク・オブジェクトの優先順位を迷わなくなる基本フレームワーク。',
      href: yunikaUrl('ターン制'),
    },
    {
      key: 'gank',
      title: 'ガンク成功率を劇的に上げる視点 ＆ タイミング解説',
      reason: '無駄な寄り・空振りガンクを減らし、再現性高く有利を作るためのチェックリスト。',
      href: yunikaUrl('ガンク'),
    },
  ];
  for (const d of defaults) {
    if (recs.length >= 3) break;
    add(d);
  }
  return recs.slice(0, 3);
}

/** 5. 悪癖の卒業トラッカー（純粋集計関数） */
export function evaluateHabitGraduation(history: HabitHistoryEntry[]): HabitGraduationItem[] {
  // 新しい順で並んでいる想定（末尾が最新なら逆順にする）
  const sorted = [...history].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));

  return ALL_HABIT_KEYS.map((key) => {
    const meta = HABIT_LABELS[key];
    if (sorted.length === 0) {
      return {
        key,
        label: meta.label,
        cleanStreak: 0,
        status: 'no_data',
        badgeText: '記録待ち',
        studyUrl: yunikaUrl(meta.query),
      };
    }

    // 直近から連続で未発生の試合数
    let cleanStreak = 0;
    for (const entry of sorted) {
      if (entry.triggered.includes(key)) break;
      cleanStreak++;
    }

    // 過去に5連続ゼロ（卒業）を達成したことがあるか
    let everGraduated = false;
    let run = 0;
    for (let i = sorted.length - 1; i >= 0; i--) {
      if (sorted[i].triggered.includes(key)) {
        run = 0;
      } else {
        run++;
        if (run >= GRADUATION_STREAK) everGraduated = true;
      }
    }

    const latestTriggered = sorted[0].triggered.includes(key);
    let status: HabitGraduationItem['status'];
    let badgeText: string;

    if (cleanStreak >= GRADUATION_STREAK) {
      status = 'graduated';
      badgeText = `🎓 卒業（${cleanStreak}試合連続ゼロ）`;
    } else if (latestTriggered && everGraduated) {
      status = 'relapsed';
      badgeText = '⚠️ 再発アラート（以前克服した癖）';
    } else if (latestTriggered) {
      status = 'active';
      badgeText = '🔥 直近試合で発生（要意識）';
    } else {
      status = 'improving';
      badgeText = `🌱 改善中（${cleanStreak}/${GRADUATION_STREAK}試合連続ゼロ）`;
    }

    return {
      key,
      label: meta.label,
      cleanStreak,
      status,
      badgeText,
      studyUrl: yunikaUrl(meta.query),
    };
  });
}

export function loadHabitHistory(): HabitHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HABIT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordHabitHistory(matchId: string, triggered: HabitKey[]): HabitHistoryEntry[] {
  const existing = loadHabitHistory();
  const filtered = existing.filter((e) => e.matchId !== matchId);
  const next: HabitHistoryEntry[] = [
    { matchId, recordedAt: new Date().toISOString(), triggered },
    ...filtered,
  ].slice(0, 30);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(HABIT_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }
  return next;
}
