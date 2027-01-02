import { NextResponse } from 'next/server';
import { supabaseAdmin as supabase } from '../../../lib/supabaseAdmin';
import {
  Player,
  Role,
  BalanceContext,
  coreBalanceProposals
} from '../../../lib/balancer';
import { fetchAllRows } from '../../../lib/fetchAll';
import { reportApiError } from '../../../lib/apiHandler';
import { getDownwardExcludedRoles, getPlayerBandMmr, getPlayerTierBand, normalizeTierPromotionPref } from '../../../lib/balancer/tierBand';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { participants, selectedBand } = body;
    
    if (!participants || !Array.isArray(participants) || participants.length < 10) {
      return NextResponse.json({ error: '参加者は最低10人必要です。' }, { status: 400 });
    }
    // 認証の無い API なので、大量の参加者を送られると計算で Vercel の CPU（無料枠は月4時間）を使い切られる。
    // 登録メンバー全員（2026-10 時点で77人）でも収まる上限を付ける（2026-10-19）
    if (participants.length > 100) {
      return NextResponse.json({ error: '参加者が多すぎます（100人まで）。' }, { status: 400 });
    }

    // 1. ktm_players から該当プレイヤーの情報を取得（大文字小文字の揺れも考慮）
    const names = participants.map(p => p.name);
    const playerQueryNames = Array.from(new Set([
      ...names,
      ...names.map(n => n.toLowerCase()),
      ...names.map(n => n.toUpperCase())
    ]));
    const { data: playersData, error: pError } = await supabase
      .from('ktm_players')
      .select('*')
      .in('name', playerQueryNames);

    if (pError || !playersData) {
      return NextResponse.json({ error: 'プレイヤー情報の取得に失敗しました。' }, { status: 500 });
    }

    if (selectedBand === 'UPPER') {
      const nonSpectatorNames = new Set(
        participants.filter((p: any) => !p.isSpectatorFixed).map((p: any) => p.name)
      );
      const blockedNever = playersData.filter(
        (p: any) =>
          nonSpectatorNames.has(p.name) &&
          getPlayerTierBand(getPlayerBandMmr(p)) === 'LOWER' &&
          normalizeTierPromotionPref(p.tier_promotion_pref) === 'never'
      );
      if (blockedNever.length > 0) {
        const blockedNames = blockedNever.map((p: any) => p.name).join(', ');
        return NextResponse.json(
          {
            error: `厳格保護により「上の帯NG」設定の中初級プレイヤー（${blockedNames}）を上位帯のチーム分けに含めることはできません。`,
          },
          { status: 400 }
        );
      }
    }

    // 各参加者の実際の戦績（試合数・勝率）を Supabase から取得・集計
    // DB上の正規名や大文字小文字の揺れに対応するため、検索クエリ用リストを網羅
    const dbNames: string[] = (playersData || []).map((p: any) => String(p.name || '')).filter(Boolean);
    const namesQuery = Array.from(new Set([
      ...names,
      ...dbNames,
      ...names.map((n: string) => n.toLowerCase()),
      ...names.map((n: string) => n.toUpperCase()),
      ...dbNames.map((n: string) => n.toLowerCase()),
      ...dbNames.map((n: string) => n.toUpperCase()),
    ]));
    const { data: participantsStats, error: statsError } = await fetchAllRows((from, to) =>
      supabase
        .from('ktm_match_participants')
        .select('player_name, team, ktm_matches!inner(winning_team)')
        .in('player_name', namesQuery)
        .range(from, to)
    );

    // プレイヤー名ごとに 試合数 (games) と 勝利数 (wins) をマップ (すべて小文字で比較保持)
    const playerStatsMap: Record<string, { games: number; wins: number }> = {};
    names.forEach(name => {
      playerStatsMap[name.toLowerCase()] = { games: 0, wins: 0 };
    });

    // 高速照合用の Map インデックスを事前生成 (O(1) ルックアップ)
    const nameLookupMap = new Map<string, string>();
    names.forEach(n => nameLookupMap.set(n.toLowerCase(), n));

    if (participantsStats && !statsError) {
      participantsStats.forEach((row: any) => {
        const rowNameLower = row.player_name.toLowerCase();
        // 完全一致を優先して O(1) で取得し、失敗時のみ部分一致フォールバック
        let matchedName = nameLookupMap.get(rowNameLower);
        if (!matchedName) {
          matchedName = names.find(n => {
            const nLower = n.toLowerCase();
            return rowNameLower.includes(nLower) || nLower.includes(rowNameLower);
          });
        }
        
        if (matchedName) {
          const key = matchedName.toLowerCase();
          
          const winningTeam = Array.isArray(row.ktm_matches)
            ? (row.ktm_matches[0] as any)?.winning_team
            : (row.ktm_matches as any)?.winning_team;

          // お祭り出席ダミー（DRAW / FESTIVAL）は勝率補正計算から除外
          if (!winningTeam || winningTeam === 'DRAW' || row.team === 'FESTIVAL') return;

          playerStatsMap[key].games++;
          if (row.team === winningTeam) {
            playerStatsMap[key].wins++;
          }
        }
      });
    }

    // 2. Player インタフェースへマッピング
    // 名簿未登録の参加者が1人でも混ざると即例外でリクエスト全体が失敗し、しかも
    // 最初に見つかった1人分の名前しかエラーに出ないため管理者が原因を特定しづらかった
    // ★ 項目3: 名簿未登録者が混ざっていても400即死させず、仮プレイヤー（1200 / ALL）として自動補完
    const missingNames = participants
      .map(input => input.name)
      .filter(name => !playersData.some((p: any) => p.name === name));
    if (missingNames.length > 0) {
      console.warn(`[Balancer] 未登録プレイヤーを仮レコードとして自動補完: ${missingNames.join(', ')}`);
      missingNames.forEach(mName => {
        playersData.push({
          name: mName,
          discord_id: null,
          highest_rank: 'UNRANKED',
          role_preferences: { primary: 'ALL', secondary: 'ALL' },
          ng_lane_1: '',
          ng_lane_2: '',
          pity: 0,
          spectator_pity: 0,
          off_role_pity: 0,
          weight: 2,
          allow_higher: false,
          mmr_top: 1200,
          mmr_jg: 1200,
          mmr_mid: 1200,
          mmr_adc: 1200,
          mmr_sup: 1200,
          metadata: { is_temporary: true }
        });
      });
    }

    const allPlayers: Player[] = participants.map(input => {
      const dbPlayer = playersData.find((p: any) => p.name === input.name)!;

      const roleMap: Record<string, Role | 'ALL'> = {
        'JUNGLE': 'JG',
        'SUPPORT': 'SUP',
        'TOP': 'TOP',
        'MID': 'MID',
        'ADC': 'ADC',
        'ALL': 'ALL',
        // FILL も「どこでもOK」。以前は未対応で、FILL の人はどのレーンでも希望外として扱われていた（2026-10-17）
        'FILL': 'ALL',
        'ANY': 'ALL'
      };

      const rawPref1 = dbPlayer.role_preferences?.primary || 'ALL';
      const rawPref2 = dbPlayer.role_preferences?.secondary || 'ALL';
      const rawNg1 = dbPlayer.ng_lane_1 || '';
      const rawNg2 = dbPlayer.ng_lane_2 || '';

      let pref1 = roleMap[rawPref1] || rawPref1;
      let pref2 = roleMap[rawPref2] || rawPref2;
      let ng1 = roleMap[rawNg1] || rawNg1;
      let ng2 = roleMap[rawNg2] || rawNg2;

      // SPEC 10: 上位帯プレイヤーが下位帯にサポート参加する場合はオフレーン制限を自動適用
      // 本人NG（ng1/ng2）とは分離し、offroleExcluded として渡すことで本人NGの押し出し貫通を防ぐ
      let offroleExcluded: Role[] | undefined;
      if (input.forceOffroleForLowerBand) {
        const excluded = getDownwardExcludedRoles({
          mmr: dbPlayer.mmr,
          mmr_top: dbPlayer.mmr_top,
          mmr_jg: dbPlayer.mmr_jg,
          mmr_mid: dbPlayer.mmr_mid,
          mmr_adc: dbPlayer.mmr_adc,
          mmr_sup: dbPlayer.mmr_sup,
          role_preferences: { primary: pref1, secondary: pref2 },
        }) as Role[];
        if (excluded.length > 0) {
          offroleExcluded = excluded;
          if (excluded.includes(pref1 as Role)) pref1 = 'ALL';
          if (excluded.includes(pref2 as Role)) pref2 = 'ALL';
        }
      }

      const statsKey = dbPlayer.name.toLowerCase();
      const pGames = playerStatsMap[statsKey]?.games || 0;
      const pWinRate = pGames > 0 
        ? Number(((playerStatsMap[statsKey].wins / pGames) * 100).toFixed(1)) 
        : 50.0;

      return {
        name: dbPlayer.name,
        discordId: dbPlayer.discord_id,
        rank: dbPlayer.highest_rank || 'UNRANKED',
        pref1,
        pref2,
        ng1,
        ng2,
        ...(offroleExcluded ? { offroleExcluded } : {}),
        ...(input.forceOffroleForLowerBand ? { isUpperSupporter: true } : {}),
        pity: dbPlayer.pity || 0,
        spectator_pity: dbPlayer.spectator_pity || 0,
        off_role_pity: dbPlayer.off_role_pity || 0,
        weight: dbPlayer.weight || 2,
        allowHigher: dbPlayer.allow_higher || false,
        // ハンデ参加者は計算上のMMRを一律で下げる（DBの実MMR・戦績は一切変更しない）。
        // 強い人が下位帯に混ざる日に、チーム分け上の格差を緩和するための仕組み。
        rates: (() => {
          const pen = input.handicap ? (Number(body.handicapPenalty) || 150) : 0;
          const adj = (v: number) => Math.max(100, (v || 1200) - pen);
          return {
            TOP: adj(dbPlayer.mmr_top),
            JG: adj(dbPlayer.mmr_jg),
            MID: adj(dbPlayer.mmr_mid),
            ADC: adj(dbPlayer.mmr_adc),
            SUP: adj(dbPlayer.mmr_sup),
          };
        })(),
        isHandicap: !!input.handicap,
        handicapMmrPenalty: input.handicapMmrPenalty || (input.handicap ? (Number(body.handicapPenalty) || 150) : 0),
        handicapRule: input.handicapRule || null,
        handicappedBy: input.handicappedBy || null,
        games: pGames,
        winRate: pWinRate,
        isFixed: input.isFixed,
        isSpectatorFixed: input.isSpectatorFixed,
        fixedRole: input.fixedRole,
        todayStreak: input.todayStreak !== undefined ? Number(input.todayStreak) : (dbPlayer.metadata?.today_streak || 0)
      };
    });

    // 3. Pity選抜と組み合わせ生成
    // 見学固定のプレイヤーを事前に除外して spectators 確定枠とする
    const forcedSpectators = allPlayers.filter(p => p.isSpectatorFixed);
    const balanceCandidates = allPlayers.filter(p => !p.isSpectatorFixed);

    // 見学固定で対象が10人未満になると、この後のrunBalanceSearchが「ちょうど10人必要」の
    // 例外を投げて500エラーになり、原因が分かりにくかった(2026-08-08発覚)。
    // ここで先に検知し、あと何人必要かが分かる400エラーとして返す。
    if (balanceCandidates.length < 10) {
      return NextResponse.json({
        error: `見学固定を除くとチーム分け対象が${balanceCandidates.length}人しかいません。あと${10 - balanceCandidates.length}人必要です（見学固定を減らすか参加者を増やしてください）。`
      }, { status: 400 });
    }

    const selectedPatterns: { selected: Player[]; spectators: Player[] }[] = [];

    if (balanceCandidates.length <= 10) {
      selectedPatterns.push({ selected: balanceCandidates, spectators: forcedSpectators });
    } else {
      // Pity順（固定枠 > 初参加優先枠 > 待機Pity降順 > レーンPity降順 > ランダム）でソート
      const fixedPlayers = balanceCandidates.filter(p => p.isFixed);
      const candidatesPool = balanceCandidates.filter(p => !p.isFixed);

      // ★ 初参加枠（通算0戦）: 募集案内「初参加枠あり！初めて参加される方は優先的に枠を確保します」に基づき、
      // 手動で固定チェックを入れなくても100%自動で最優先選出する（2026-10-24配備）。
      const firstTimeCandidates = candidatesPool.filter(p => (p.games ?? 0) === 0);
      if (firstTimeCandidates.length > 0) {
        console.log(`[Balancer] 初参加者を自動優先選出: ${firstTimeCandidates.map(p => p.name).join(', ')}`);
      }
      const normalPool = candidatesPool.filter(p => (p.games ?? 0) > 0);
      
      const candidateInfo = normalPool.map(p => ({
        player: p,
        pity: p.pity || 0,
        spectator_pity: p.spectator_pity || 0,
        rand: Math.random()
      }));


      // 11人以上の時に出る人の選び方（バランサー画面で主催者が選ぶ。2026-10-17）
      // fair: 休んだ回数（待機Pity）順（従来どおり）/ low: MMRの低い人から出る / high: MMRの高い人から出る
      const selectionMode: 'fair' | 'low' | 'high' = ['low', 'high'].includes(body.selectionMode) ? body.selectionMode : 'fair';
      const repMmr = (p: Player) => {
        const main = p.pref1 as Role;
        return (main && ['TOP', 'JG', 'MID', 'ADC', 'SUP'].includes(main)) ? p.rates[main] : (Object.values(p.rates).reduce((s, v) => s + v, 0) / 5);
      };

      candidateInfo.sort((a, b) => {
        if (selectionMode !== 'fair') {
          const diff = repMmr(a.player) - repMmr(b.player);
          if (diff !== 0) return selectionMode === 'low' ? diff : -diff;
          return b.spectator_pity - a.spectator_pity;
        }
        // 2026-10-17: 以前は「格上との対面=守ってほしい」で中央値より200以上低い人を後ろへ回して（先に休ませて）いた。
        // 全員が平等に出られる方針に合わないため廃止。保護はレーンの割り当て（balancer.ts の対面ペナルティ）で行い、
        // 低い人を優先して出したい試合は selectionMode=low を選ぶ。

        if (b.spectator_pity !== a.spectator_pity) return b.spectator_pity - a.spectator_pity;
        if (b.pity !== a.pity) return b.pity - a.pity;
        return b.rand - a.rand;
      });

      // 待機Pity（spectator_pity）が高い人を「強制選出」にする
      // 低レート優先・高レート優先は主催者の明示的な選択なので、待機Pityによる強制選出はしない
      const highPityCandidates = selectionMode === 'fair' ? candidateInfo.filter(c => c.spectator_pity >= 10).map(c => c.player) : [];
      const otherCandidates = candidateInfo.filter(c => !highPityCandidates.includes(c.player)).map(c => c.player);

      // 最優先選出枠（手動固定枠 + 初参加自動枠 + 待機Pity強制枠）
      const priorityPlayers = [...fixedPlayers, ...firstTimeCandidates, ...highPityCandidates];

      // 対面に必要な残り人数
      const needed = Math.max(0, 10 - priorityPlayers.length);

      if (needed === 0) {
        const selected = priorityPlayers.slice(0, 10);
        const selectedNames = new Set(selected.map(p => p.name));
        const spectators = [...forcedSpectators, ...balanceCandidates.filter(p => !selectedNames.has(p.name))];
        selectedPatterns.push({ selected, spectators });
      } else {
        // 残り枠を otherCandidates から選ぶ組み合わせを生成する（最大2通りに制限して爆速化）
        const poolToChooseFrom = otherCandidates.slice(0, Math.min(otherCandidates.length, needed + 4));
        
        const getCombinations = (array: Player[], r: number): Player[][] => {
          const result: Player[][] = [];
          const helper = (start: number, combo: Player[]) => {
            if (combo.length === r) {
              result.push([...combo]);
              return;
            }
            for (let i = start; i < array.length; i++) {
              combo.push(array[i]);
              helper(i + 1, combo);
              combo.pop();
            }
          };
          helper(0, []);
          return result;
        };

        const combos = getCombinations(poolToChooseFrom, needed);

        // 各組み合わせに対してパターンを作成（最大2パターンに制限し、計算時間の爆発・タイムアウトを防止）
        for (const combo of combos.slice(0, 2)) {
          const selected = [...priorityPlayers, ...combo];
          const selectedNames = new Set(selected.map(p => p.name));
          const spectators = [...forcedSpectators, ...balanceCandidates.filter(p => !selectedNames.has(p.name))];
          selectedPatterns.push({ selected, spectators });
        }
      }
    }

    if (selectedPatterns.length === 0) {
      return NextResponse.json({ error: '選抜されたプレイヤーパターンが生成できませんでした。' }, { status: 500 });
    }

    // 4. コンテキストデータ(履歴)の構築
    const ctx: BalanceContext = {
      history: new Set<string>(),
      teammateHistory: new Map<string, number>(),
      winStreakTeam: null,
      sideHistory: {}
    };

    // 禁止ペア（同チーム不可）をDB設定(ktm_settings)から読み込む。#30: 従来のコード直書きを廃止。
    try {
      const { data: setting } = await supabase
        .from('ktm_settings')
        .select('value')
        .eq('key', 'balancer_forbidden_pairs')
        .maybeSingle();
      const pairs = setting?.value;
      if (Array.isArray(pairs)) {
        ctx.forbiddenPairs = pairs.filter((p: any) => Array.isArray(p) && p.length === 2);
      }
    } catch (e) {
      console.warn('[balancer] 禁止ペア設定の読み込みに失敗（制約なしで続行）:', e);
    }

    // 同チーム固定ペアをDB設定(ktm_settings)から読み込む(2026-08-08追加)。
    // forbiddenPairsと対になる設定で、balancer.tsのrequiredPairs制約に渡す。
    try {
      const { data: setting } = await supabase
        .from('ktm_settings')
        .select('value')
        .eq('key', 'balancer_required_pairs')
        .maybeSingle();
      const pairs = setting?.value;
      if (Array.isArray(pairs)) {
        ctx.requiredPairs = pairs.filter((p: any) => Array.isArray(p) && p.length === 2);
      }
    } catch (e) {
      console.warn('[balancer] 同チーム固定ペア設定の読み込みに失敗（制約なしで続行）:', e);
    }

    // 指定メンター設定をDB設定(ktm_settings)から読み込む（初参加者との同チーム優先配置用）。
    try {
      const { data: mentorSetting } = await supabase
        .from('ktm_settings')
        .select('value')
        .eq('key', 'onboarding_mentors')
        .maybeSingle();
      const mentors = mentorSetting?.value;
      if (Array.isArray(mentors)) {
        ctx.designatedMentors = mentors.map((m: any) => String(m).trim()).filter(Boolean);
      }
    } catch (e) {
      console.warn('[balancer] 指定メンター設定の読み込みに失敗（制約なしで続行）:', e);
    }

    try {
      // 直近15試合を取得（お祭り出席ダミーを除外して純粋な5v5試合を抽出）
      const { data: recentMatches } = await supabase
        .from('ktm_matches')
        .select('id, winning_team, team_red_win')
        .in('winning_team', ['BLUE', 'RED'])
        .order('created_at', { ascending: false })
        .limit(15);

      if (recentMatches && recentMatches.length > 0) {
        const matchIds = recentMatches.map((m: any) => m.id);
        const recent5MatchIds = recentMatches.slice(0, 5).map((m: any) => m.id);

        const { data: participantsHistory } = await supabase
          .from('ktm_match_participants')
          .select('match_id, player_name, role, team') // discord_id ではなく player_name を取得
          .in('match_id', matchIds);

        if (participantsHistory) {
          const pByMatchId: Record<number, any[]> = {};
          participantsHistory.forEach((ph: any) => {
            if (!pByMatchId[ph.match_id]) pByMatchId[ph.match_id] = [];
            pByMatchId[ph.match_id].push(ph);
          });

          // 直近2連勝した5人を特定するロジック (winStreakTeam)
          if (recentMatches && recentMatches.length >= 2) {
            const m1 = recentMatches[0];
            const m2 = recentMatches[1];
            const wTeam1 = m1.winning_team || (m1.team_red_win ? 'RED' : 'BLUE');
            const wTeam2 = m2.winning_team || (m2.team_red_win ? 'RED' : 'BLUE');

            const parts1 = pByMatchId[m1.id] || [];
            const parts2 = pByMatchId[m2.id] || [];

            const winners1 = parts1.filter((p: any) => p.team === wTeam1).map((p: any) => p.player_name).filter(Boolean);
            const winners2 = parts2.filter((p: any) => p.team === wTeam2).map((p: any) => p.player_name).filter(Boolean);

            if (winners1.length === 5 && winners2.length === 5) {
              const set1 = new Set(winners1);
              const isSame = winners2.every((name: any) => set1.has(name));
              if (isSame) {
                ctx.winStreakTeam = set1;
              }
            }
          }

          for (const matchId of matchIds) {
            const matchParts = pByMatchId[matchId] || [];
            
            // Side History の構築 (直近15試合すべてを使用、player_nameベース)
            matchParts.forEach((p: any) => {
              const pName = p.player_name;
              if (!pName) return;
              if (!ctx.sideHistory[pName]) ctx.sideHistory[pName] = { BLUE: 0, RED: 0 };
              if (p.team === 'BLUE') ctx.sideHistory[pName].BLUE++;
              if (p.team === 'RED') ctx.sideHistory[pName].RED++;
            });

            // Teammate History & Matchup History の構築 (直近5試合のみ使用、player_nameベース)
            if (recent5MatchIds.includes(matchId)) {
              for (let i = 0; i < matchParts.length; i++) {
                const p1 = matchParts[i];
                const p1Name = p1.player_name;
                if (!p1Name) continue;

                for (let j = i + 1; j < matchParts.length; j++) {
                  const p2 = matchParts[j];
                  const p2Name = p2.player_name;
                  if (!p2Name) continue;

                  if (p1.team === p2.team) {
                    const key1 = `${p1Name}<=>${p2Name}`;
                    const key2 = `${p2Name}<=>${p1Name}`;
                    ctx.teammateHistory.set(key1, (ctx.teammateHistory.get(key1) || 0) + 1);
                    ctx.teammateHistory.set(key2, (ctx.teammateHistory.get(key2) || 0) + 1);
                  } else {
                    if (p1.role === p2.role) {
                      const matchupHistKey = [p1Name, p2Name].sort().join("<=>") + ":" + p1.role;
                      ctx.history.add(matchupHistKey);
                    }
                  }
                }
              }
            }
          }
        }
      }

      // 👎 過去の「イマイチ（満足度down）」がついた試合から、回避すべき対面カードを学習フィードバック
      ctx.dissatisfiedMatchups = new Set<string>();
      try {
        const { data: badPreds } = await supabase
          .from('balancer_predictions')
          .select('match_id')
          .gt('satisfaction_down', 0)
          .not('match_id', 'is', null)
          .order('created_at', { ascending: false })
          .limit(20);

        if (badPreds && badPreds.length > 0) {
          const badMatchIds = badPreds.map((p: any) => p.match_id).filter(Boolean);
          // 該当マッチの参加者を取得
          const { data: badParts } = await supabase
            .from('ktm_match_participants')
            .select('match_id, player_name, role, team')
            .in('match_id', badMatchIds);

          if (badParts && badParts.length > 0) {
            const badByMatch: Record<string, any[]> = {};
            badParts.forEach((bp: any) => {
              if (!badByMatch[bp.match_id]) badByMatch[bp.match_id] = [];
              badByMatch[bp.match_id].push(bp);
            });

            Object.values(badByMatch).forEach((mParts) => {
              for (let i = 0; i < mParts.length; i++) {
                const p1 = mParts[i];
                if (!p1.player_name) continue;
                for (let j = i + 1; j < mParts.length; j++) {
                  const p2 = mParts[j];
                  if (!p2.player_name) continue;
                  // イマイチ試合で同じレーンで対戦していた組み合わせをペナルティ対象に登録
                  if (p1.team !== p2.team && p1.role === p2.role) {
                    const keyWithRole = [p1.player_name, p2.player_name].sort().join("<=>") + ":" + p1.role;
                    const keyPairOnly = [p1.player_name, p2.player_name].sort().join("<=>");
                    ctx.dissatisfiedMatchups!.add(keyWithRole);
                    ctx.dissatisfiedMatchups!.add(keyPairOnly);
                  }
                }
              }
            });
            if (ctx.dissatisfiedMatchups.size > 0) {
              console.log(`[Balancer] イマイチ評価の対面 ${ctx.dissatisfiedMatchups.size} 組を回避リストに登録しました`);
            }
          }
        }
      } catch (feedErr) {
        console.warn('[Balancer] 満足度フィードバック取得スキップ:', feedErr);
      }
    } catch (e) {
      console.error("履歴取得エラー:", e);
    }

    // 5. 各選抜パターンについてバランス実行
    const proposalsGrouped: Record<string, any[]> = {
      'A': [],
      'B': [],
      'C': [],
      'D': [],
      'E': [],
      'F': []
    };

    // BL-02: 探索強度（常に200=精密をデフォルト固定）
    ctx.searchDepth = [40, 100, 200].includes(Number(body.searchDepth)) ? Number(body.searchDepth) : 200;

    for (const pattern of selectedPatterns) {
      const proposalsForPattern = coreBalanceProposals(pattern.selected, ctx);
      
      const spectatorNames = pattern.spectators.map(p => p.name);
      proposalsForPattern.forEach(prop => {
        prop.spectators = spectatorNames;
        if (proposalsGrouped[prop.id]) {
          proposalsGrouped[prop.id].push(prop);
        }
      });
    }

    // 6. 各コンセプト（A, B, C, D, E）ごとに最も良い提案を1つずつ抽出
    const finalProposals: any[] = [];
    const seenSignatures = new Set<string>();

    const sortProposals = (list: any[]) => {
      list.sort((a, b) => {
        const diffA = Math.abs(a.mmrDiff);
        const diffB = Math.abs(b.mmrDiff);
        if (Math.abs(diffA - diffB) > 50) {
          return diffA - diffB;
        }
        const mainA = a.teamBlue.filter((p: any) => p.currentRole === p.mainLane).length +
                      a.teamRed.filter((p: any) => p.currentRole === p.mainLane).length;
        const mainB = b.teamBlue.filter((p: any) => p.currentRole === p.mainLane).length +
                      b.teamRed.filter((p: any) => p.currentRole === p.mainLane).length;
        if (mainB !== mainA) {
          return mainB - mainA;
        }
        return diffA - diffB;
      });
    };

    const conceptIds = ['A', 'B', 'C', 'D', 'E', 'F'];
    conceptIds.forEach(id => {
      const group = proposalsGrouped[id] || [];
      sortProposals(group);
      
      for (const prop of group) {
        const blueNames = prop.teamBlue.map((p: any) => p.name).sort().join(',');
        const redNames = prop.teamRed.map((p: any) => p.name).sort().join(',');
        const sig = [blueNames, redNames].sort().join('<=>');
        
        const sigWithId = `${id}:${sig}`;
        if (!seenSignatures.has(sigWithId)) {
          seenSignatures.add(sigWithId);
          finalProposals.push(prop);
          break; // 1つ選出できたので、次のグループへ
        }
      }
    });

    // ID順にソート（A, B, C, D, Eの順）
    finalProposals.sort((a, b) => a.id.localeCompare(b.id));

    // 7. レート格差判定（環境分析のシビア化）
    let analysisData = null;
    if (selectedPatterns.length > 0 && selectedPatterns[0].selected.length === 10) {
      const selectedPlayers = selectedPatterns[0].selected;
      const mmrs = selectedPlayers.map(p => {
        if (p.avgMMR !== undefined) return p.avgMMR;
        const mainRole = p.pref1 as Role;
        const hasMainRole = mainRole && ['TOP', 'JG', 'MID', 'ADC', 'SUP'].includes(mainRole);
        return hasMainRole ? p.rates[mainRole] : (Object.values(p.rates).reduce((s, v) => s + v, 0) / 5);
      });
      
      const sum = mmrs.reduce((s, v) => s + v, 0);
      const avg = Math.round(sum / 10);
      const min = Math.min(...mmrs);
      const max = Math.max(...mmrs);
      const range = max - min;
      
      let level = 'STANDARD';
      let message = 'ℹ️ 本日のレート差は標準的な範囲に収まっています。「案A（バランス）」または「案C（希望優先）」の採用がおすすめです。';

      if (range >= 500) {
        level = 'HIGH_DIFFERENCE';
        message = `⚠️ 本日は実力差（最大MMR差: ${range}）が大きく格差が発生しやすい環境です。対面戦力を平準化する「案B」、低レート層を優遇する「案D」、またはハンデを加味した「案E（ハンデ調整）」の採用を強く推奨します。`;
      } else if (range < 150) {
        // 2026-08-15、ユーザー要望によりCLOSE判定のしきい値を250→150へ変更(250は緩すぎ、
        // 「実力拮抗」を名乗るには実態より甘い判定になっていたとの指摘)。
        level = 'CLOSE';
        message = `✨ 本日は実力差が非常に小さく（最大MMR差: ${range}）、白熱した接戦カードが期待できる日です。お好みのコンセプト案で自由に楽しめます！`;
      }
      
      analysisData = {
        averageMMR: avg,
        minMMR: min,
        maxMMR: max,
        mmrRange: range,
        level,
        message
      };
    }

    return NextResponse.json({ proposals: finalProposals, analysis: analysisData });

  } catch (error: any) {
    console.error('Balancer API Error:', error);
    reportApiError({
      route: '/api/balancer',
      error,
      statusCode: 500,
    });
    return NextResponse.json({ error: error.message || '内部エラーが発生しました。' }, { status: 500 });
  }
}
