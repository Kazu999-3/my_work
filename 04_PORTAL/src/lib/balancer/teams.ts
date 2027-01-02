import { calculateBlueWinProbability } from "../mmr";

// 内戦バランサーのチーム結果の操作（お祭りランダム分け・手動入れ替え・コピー用テキスト）。
// 2026-10-07 app/balancer/page.tsx から分離（処理は分離前と同じ）。

type TeamKey = 'teamBlue' | 'teamRed' | 'spectators';

/** 🎪 日曜お祭りカスタム: 参加者を完全ランダム（Fisher-Yates）に振り分ける（MMR変動なし） */
export function buildFestivalResult(activePlayers: any[], players: any[]) {
  // Fisher-Yates で完全シャッフル
  const shuffled = [...activePlayers];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const roles = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];
  const teamBlue = shuffled.slice(0, 5).map((p, idx) => ({
    name: p.name,
    currentRole: roles[idx],
    mainLane: p.role_preferences?.primary || 'ALL',
    subLane: p.role_preferences?.secondary || '-',
    mmr: p.mmr || 1200,
  }));
  const teamRed = shuffled.slice(5, 10).map((p, idx) => ({
    name: p.name,
    currentRole: roles[idx],
    mainLane: p.role_preferences?.primary || 'ALL',
    subLane: p.role_preferences?.secondary || '-',
    mmr: p.mmr || 1200,
  }));
  const spectators = [
    ...players.filter((p: any) => p.is_spectator_fixed).map(p => p.name),
    ...shuffled.slice(10).map(p => p.name),
  ];

  const blueMmr = teamBlue.reduce((s, p) => s + p.mmr, 0);
  const redMmr = teamRed.reduce((s, p) => s + p.mmr, 0);

  const festivalResult = {
    teamBlue,
    teamRed,
    spectators,
    teamBlueMMR: blueMmr,
    teamRedMMR: redMmr,
    totalMmrBlue: blueMmr,
    totalMmrRed: redMmr,
    mmrDiff: Math.abs(blueMmr - redMmr),
    diff: Math.abs(blueMmr - redMmr),
    predictedBlueWinProb: 0.5,
    isFestivalMode: true,
    title: '🎪 日曜お祭りカスタム（完全ランダム / MMR変動なし）'
  };

  return festivalResult;
}

/**
 * 結果画面での手動入れ替え。newPlayerName を targetTeam/targetRole の位置へ移し、元の位置にいた人と入れ替える。
 * 入れ替え元が見つからない時は null。
 */
export function applyManualSwap(balanceResult: any, players: any[], targetTeam: TeamKey, targetRole: string, newPlayerName: string): any | null {
  if (!balanceResult) return null;
  const srcBlue = Array.isArray(balanceResult.teamBlue) ? balanceResult.teamBlue : [];
  const srcRed = Array.isArray(balanceResult.teamRed) ? balanceResult.teamRed : [];
  const srcSpecs = Array.isArray(balanceResult.spectators)
    ? balanceResult.spectators.map((s: any) => (typeof s === 'string' ? s : s?.name || ''))
    : [];

  let sourceLocation = { team: '', role: '', index: -1 };
  
  const blueIdx = srcBlue.findIndex((p: any) => p.name === newPlayerName);
  if (blueIdx !== -1) sourceLocation = { team: 'teamBlue', role: srcBlue[blueIdx].currentRole, index: blueIdx };
  
  const redIdx = srcRed.findIndex((p: any) => p.name === newPlayerName);
  if (redIdx !== -1 && sourceLocation.index === -1) sourceLocation = { team: 'teamRed', role: srcRed[redIdx].currentRole, index: redIdx };
  
  const specIdx = srcSpecs.findIndex((name: string) => name === newPlayerName);
  if (specIdx !== -1 && sourceLocation.index === -1) sourceLocation = { team: 'spectators', role: '', index: specIdx };

  if (sourceLocation.index === -1) return null;

  // 元案オブジェクト（originalProposals 等）を破壊しないよう配列・各選手オブジェクトをディープコピーする
  const newResult = {
    ...balanceResult,
    teamBlue: srcBlue.map((p: any) => ({ ...p })),
    teamRed: srcRed.map((p: any) => ({ ...p })),
    spectators: [...srcSpecs],
  };

  let targetPlayer: any = null;
  let targetIndex = -1;
  if (targetTeam === 'spectators') {
    targetPlayer = newResult.spectators[parseInt(targetRole)];
    targetIndex = parseInt(targetRole);
  } else {
    targetIndex = newResult[targetTeam].findIndex((p: any) => p.currentRole === targetRole);
    if (targetIndex !== -1) targetPlayer = { ...newResult[targetTeam][targetIndex] };
  }

  let sourcePlayerObj: any = null;
  if (sourceLocation.team === 'spectators') {
    const pData = players.find(p => p.name === newPlayerName);
    sourcePlayerObj = { 
      name: newPlayerName, 
      currentRole: targetRole,
      mmr: pData ? pData.mmr : 1000,
      mainLane: pData?.role_preferences?.primary || 'ALL',
      subLane: pData?.role_preferences?.secondary || 'ALL',
      allowHigher: pData ? (pData.allow_higher ?? pData.allowHigher ?? false) : false,
      allow_higher: pData ? (pData.allow_higher ?? pData.allowHigher ?? false) : false,
    };
  } else {
    sourcePlayerObj = { ...newResult[sourceLocation.team][sourceLocation.index] };
  }
  
  if (sourceLocation.team === 'spectators') {
    if (targetPlayer) {
      newResult.spectators[sourceLocation.index] = typeof targetPlayer === 'string' ? targetPlayer : targetPlayer.name;
    } else {
      newResult.spectators.splice(sourceLocation.index, 1); 
    }
  } else {
    if (targetPlayer) {
      if (typeof targetPlayer === 'string') {
        const pData = players.find(p => p.name === targetPlayer);
        newResult[sourceLocation.team][sourceLocation.index] = {
          name: targetPlayer,
          currentRole: sourceLocation.role,
          mmr: pData ? pData.mmr : 1000,
          mainLane: pData?.role_preferences?.primary || 'ALL',
          subLane: pData?.role_preferences?.secondary || 'ALL',
          allowHigher: pData ? (pData.allow_higher ?? pData.allowHigher ?? false) : false,
          allow_higher: pData ? (pData.allow_higher ?? pData.allowHigher ?? false) : false,
        };
      } else {
        targetPlayer.currentRole = sourceLocation.role;
        newResult[sourceLocation.team][sourceLocation.index] = targetPlayer;
      }
    } else {
      newResult[sourceLocation.team].splice(sourceLocation.index, 1);
    }
  }

  if (targetTeam === 'spectators') {
    if (sourcePlayerObj) {
      newResult.spectators[targetIndex] = sourcePlayerObj.name;
    }
  } else {
    sourcePlayerObj.currentRole = targetRole;
    if (targetIndex !== -1) {
      newResult[targetTeam][targetIndex] = sourcePlayerObj;
    } else {
      newResult[targetTeam].push(sourcePlayerObj);
    }
  }

  // スワップ後の各チームMMRとBlue勝率をリアルタイム再計算
  const totalBlue = (newResult.teamBlue || []).reduce((sum: number, p: any) => sum + (Number(p.mmr) || 1200), 0);
  const totalRed = (newResult.teamRed || []).reduce((sum: number, p: any) => sum + (Number(p.mmr) || 1200), 0);
  newResult.totalMmrBlue = totalBlue;
  newResult.totalMmrRed = totalRed;
  newResult.diff = Math.abs(totalBlue - totalRed);
  // ★ 2026-10-07: 結果画面の「MMR差・合計MMR・戦力差の判定」、コピー用テキスト、Discord通知は
  // teamBlueMMR / teamRedMMR / mmrDiff を読むのに、以前はここで更新しておらず入れ替え前の数字が残っていた
  newResult.teamBlueMMR = totalBlue;
  newResult.teamRedMMR = totalRed;
  newResult.mmrDiff = Math.abs(totalBlue - totalRed);
  // calculateBlueWinProbability は平均MMRを受け取る（Elo式・400点差で約10倍）。以前は合計を渡しており差が5倍に膨らんでいた
  const blueAvg = totalBlue / ((newResult.teamBlue || []).length || 1);
  const redAvg = totalRed / ((newResult.teamRed || []).length || 1);
  newResult.predictedBlueWinProb = calculateBlueWinProbability(blueAvg, redAvg);

  // 🛡️ レーン対面入れ替え後の格上対面警告を再計算
  newResult.unallowedHigherMatchups = detectUnallowedHigherMatchups(newResult.teamBlue, newResult.teamRed, players);

  return newResult;
}

/** チーム分け結果のコピー用テキスト */
export interface FestivalRestriction {
  level: "light" | "medium" | "heavy";
  levelLabel: string; // "軽度" | "中度" | "重度"
  title: string;
  description: string;
  color: string;
}

export const FESTIVAL_RESTRICTIONS: Record<"light" | "medium" | "heavy", FestivalRestriction[]> = {
  light: [
    { level: "light", levelLabel: "軽度", title: "フラッシュ禁止", description: "ゴースト・TP・イグナイト等で戦う", color: "emerald" },
    { level: "light", levelLabel: "軽度", title: "序盤5分リコール禁止", description: "5:00まで自発的リコール不可（デス帰宅のみ）", color: "emerald" },
    { level: "light", levelLabel: "軽度", title: "ピンクワード義務", description: "リコールするたびにピンクワード1本買って即設置", color: "emerald" },
    { level: "light", levelLabel: "軽度", title: "初期ポーション禁止", description: "赤ポ・詰め替えポーション購入禁止（ビスケットのみ可）", color: "emerald" },
  ],
  medium: [
    { level: "medium", levelLabel: "中度", title: "裸足の戦士（靴禁止）", description: "試合終了までブーツ系の購入禁止", color: "amber" },
    { level: "medium", levelLabel: "中度", title: "サモスペ1枠制限", description: "サモナースペルを1枠しか使用しない（キーを外す）", color: "amber" },
    { level: "medium", levelLabel: "中度", title: "キル譲渡マン", description: "ソロキル以外、集団戦でのラストヒットを味方に譲る", color: "amber" },
    { level: "medium", levelLabel: "中度", title: "逆張り1stアイテム", description: "1手目のコアアイテムを普段と逆属性（AP/AD）にする", color: "amber" },
  ],
  heavy: [
    { level: "heavy", levelLabel: "重度", title: "完成品アイテム禁止令", description: "レジェンダリー完成品を作れず、素材アイテムのみで戦う", color: "rose" },
    { level: "heavy", levelLabel: "重度", title: "サモスペ完全封印", description: "DもFもサモナースペルの使用一切禁止", color: "rose" },
    { level: "heavy", levelLabel: "重度", title: "6Lvまでスキル1つ封印", description: "Lv6までQ/W/Eのどれか1スキルを取得・使用禁止", color: "rose" },
    { level: "heavy", levelLabel: "重度", title: "視界ワード禁止", description: "黄ワード・赤レンズ・ピンクの使用・購入一切禁止", color: "rose" },
  ],
};

/**
 * 対面のMMR格差に基づいてランダムに縛りを抽選・割り当てる純粋関数
 */
export function assignFestivalRestrictions(teamBlue: any[], teamRed: any[]): { teamBlue: any[]; teamRed: any[] } {
  const roles = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];
  const newBlue = teamBlue.map(p => ({ ...p, festivalRestriction: null }));
  const newRed = teamRed.map(p => ({ ...p, festivalRestriction: null }));

  roles.forEach(role => {
    const pB = newBlue.find(p => p.currentRole === role);
    const pR = newRed.find(p => p.currentRole === role);
    if (!pB || !pR) return;

    const diff = (pB.mmr || 1200) - (pR.mmr || 1200);

    const pickRandom = (lvl: "light" | "medium" | "heavy") => {
      const list = FESTIVAL_RESTRICTIONS[lvl];
      return list[Math.floor(Math.random() * list.length)];
    };

    if (diff >= 250) {
      // Blueが大幅格上 -> Blueに重度
      pB.festivalRestriction = pickRandom("heavy");
    } else if (diff >= 120) {
      // Blueがやや格上 -> Blueに中度
      pB.festivalRestriction = pickRandom("medium");
    } else if (diff >= 50) {
      // Blueが微格上 -> Blueに軽度
      pB.festivalRestriction = pickRandom("light");
    } else if (diff <= -250) {
      // Redが大幅格上 -> Redに重度
      pR.festivalRestriction = pickRandom("heavy");
    } else if (diff <= -120) {
      // Redがやや格上 -> Redに中度
      pR.festivalRestriction = pickRandom("medium");
    } else if (diff <= -50) {
      // Redが微格上 -> Redに軽度
      pR.festivalRestriction = pickRandom("light");
    }
    // 50未満は互角なので縛りなし
  });

  return { teamBlue: newBlue, teamRed: newRed };
}

export function buildResultCopyText(balanceResult: any): string {
  const blueAvg = balanceResult.teamBlue.reduce((s: number, p: any) => s + (p.mmr || 1200), 0) / (balanceResult.teamBlue.length || 1);
  const redAvg = balanceResult.teamRed.reduce((s: number, p: any) => s + (p.mmr || 1200), 0) / (balanceResult.teamRed.length || 1);
  const pBlue = calculateBlueWinProbability(blueAvg, redAvg);
  const bluePct = Math.round(pBlue * 100);
  const redPct = 100 - bluePct;

  const roles = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];
  const blueLines = roles.map(r => {
    const p = balanceResult.teamBlue.find((x: any) => x.currentRole === r);
    if (!p) return `  ${r.padEnd(3, ' ')}: -`;
    const restr = p.festivalRestriction ? ` [${p.festivalRestriction.levelLabel}: ${p.festivalRestriction.title}]` : '';
    return `  ${r.padEnd(3, ' ')}: ${p.name} (${p.mmr || 1200})${restr}`;
  }).join('\n');

  const redLines = roles.map(r => {
    const p = balanceResult.teamRed.find((x: any) => x.currentRole === r);
    if (!p) return `  ${r.padEnd(3, ' ')}: -`;
    const restr = p.festivalRestriction ? ` [${p.festivalRestriction.levelLabel}: ${p.festivalRestriction.title}]` : '';
    return `  ${r.padEnd(3, ' ')}: ${p.name} (${p.mmr || 1200})${restr}`;
  }).join('\n');

  const specText = (balanceResult.spectators && balanceResult.spectators.length > 0)
    ? `\n👀 観戦/待機: ${balanceResult.spectators.join(', ')}`
    : '';

  const text = `【KTM カスタム チーム分け結果】\n` +
    `🟦 BLUE TEAM (合計: ${balanceResult.teamBlueMMR} / 勝率予測: ${bluePct}%)\n${blueLines}\n\n` +
    `🟥 RED TEAM (合計: ${balanceResult.teamRedMMR} / 勝率予測: ${redPct}%)\n${redLines}\n\n` +
    `⚖️ MMR差: ${balanceResult.mmrDiff}${specText}`;

  return text;
}

/**
 * 陣営の丸ごと反転（Blue ⇄ Red）。
 * 両チームのメンバー、合計MMR、予測勝率を反転して返す。
 */
export function swapWholeTeams(balanceResult: any): any {
  if (!balanceResult || !balanceResult.teamBlue || !balanceResult.teamRed) return balanceResult;

  const swapped = {
    ...balanceResult,
    teamBlue: balanceResult.teamRed.map((p: any) => ({ ...p })),
    teamRed: balanceResult.teamBlue.map((p: any) => ({ ...p })),
    spectators: Array.isArray(balanceResult.spectators) ? [...balanceResult.spectators] : [],
  };

  const totalBlue = (swapped.teamBlue || []).reduce((sum: number, p: any) => sum + (Number(p.mmr) || 1200), 0);
  const totalRed = (swapped.teamRed || []).reduce((sum: number, p: any) => sum + (Number(p.mmr) || 1200), 0);
  swapped.totalMmrBlue = totalBlue;
  swapped.totalMmrRed = totalRed;
  swapped.teamBlueMMR = totalBlue;
  swapped.teamRedMMR = totalRed;
  swapped.diff = Math.abs(totalBlue - totalRed);
  swapped.mmrDiff = Math.abs(totalBlue - totalRed);

  const blueAvg = totalBlue / ((swapped.teamBlue || []).length || 1);
  const redAvg = totalRed / ((swapped.teamRed || []).length || 1);
  swapped.predictedBlueWinProb = calculateBlueWinProbability(blueAvg, redAvg);

  // 🛡️ 陣営反転後の格上対面警告を再計算
  swapped.unallowedHigherMatchups = detectUnallowedHigherMatchups(swapped.teamBlue, swapped.teamRed);

  return swapped;
}



/**
 * 各レーンの対面MMR差を監査し、未許可の格上対面（MMR差200以上かつ allowHigher === false）を抽出する
 * 手動スワップ時やサイド反転時にも常に最新のメンバー構成からリアルタイム再計算できるようにする
 */
export function detectUnallowedHigherMatchups(
  teamBlue: any[],
  teamRed: any[],
  players?: any[]
): Array<{
  role: string;
  weakerName: string;
  weakerMmr: number;
  strongerName: string;
  strongerMmr: number;
  diff: number;
}> {
  const ROLES = ['TOP', 'JG', 'MID', 'ADC', 'SUP'];
  const list: any[] = [];
  if (!teamBlue || !teamRed) return list;

  ROLES.forEach(role => {
    const pB = teamBlue.find((p: any) => p.currentRole === role || p.role === role);
    const pR = teamRed.find((p: any) => p.currentRole === role || p.role === role);
    if (pB && pR) {
      const bMmr = Number(pB.mmr) || 1200;
      const rMmr = Number(pR.mmr) || 1200;
      const diff = Math.abs(bMmr - rMmr);
      if (diff >= 200) {
        const weaker = bMmr < rMmr ? pB : pR;
        const stronger = bMmr < rMmr ? pR : pB;

        // allowHigher の判定:
        // 1. weaker.allowHigher (boolean)
        // 2. weaker.allow_higher (boolean)
        // 3. players マスターデータから検索
        let allow = weaker.allowHigher ?? weaker.allow_higher;
        if (allow === undefined && players) {
          const master = players.find((p: any) => p.name === weaker.name);
          if (master) {
            allow = master.allow_higher ?? master.allowHigher ?? master.role_preferences?.allowHigher;
          }
        }

        // allowHigher が false（または未設定でデフォルト保護）なら警告リストへ
        if (!allow) {
          list.push({
            role,
            weakerName: weaker.name,
            weakerMmr: weaker.mmr,
            strongerName: stronger.name,
            strongerMmr: stronger.mmr,
            diff
          });
        }
      }
    }
  });

  return list;
}
