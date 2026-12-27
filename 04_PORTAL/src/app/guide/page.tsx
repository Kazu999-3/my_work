"use client";

import React, { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { 
  Sparkles, 
  ArrowRight, 
  ArrowLeft,
  Search, 
  Bot, 
  Globe, 
  Zap,
  HelpCircle,
  BookOpen
} from 'lucide-react';
import GuideQuickStartTab from './tabs/GuideQuickStartTab';
import GuideBotTab from './tabs/GuideBotTab';
import GuidePortalTab from './tabs/GuidePortalTab';
import GuideRulesTab from './tabs/GuideRulesTab';
import ScrollToTopButton from '../../components/ScrollToTopButton';

// ガイド右上の戦績検索（項目10）: 入力中に名簿から候補を出し、表記の完全一致でなくても
// 選手カルテへ辿れるようにする。候補データ源は既存の読み取り専用API /api/players/list
// （name=Discord名 / ign=Riot ID / discord_id / highest_rank を含む。名簿パネルと共用）。
// ?lite=1 は ign を含まないため使わない。新規APIは追加しない。
// ガイドを開いただけでは取得せず、検索欄に初めてフォーカスした時点で遅延取得する。
type RosterCandidate = {
  name?: string | null;
  ign?: string | null;
  discord_id?: string | null;
  highest_rank?: string | null;
  is_active?: boolean | null;
};

// 全角英数・全角＃・空白の揺れを吸収する（例: 「Ｋａｚｕ＃ＪＰ１」→「kazu#jp1」）
const normalizeSearchText = (value: string) =>
  value.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

// 小さいほど優先。null は候補外。
function scoreCandidate(player: RosterCandidate, rawQuery: string): number | null {
  const q = normalizeSearchText(rawQuery);
  if (!q) return null;
  const [qName, qTag] = q.split('#');
  // 「#」や「#JP1」だけでは全員が候補になってしまうため、名前部分が無い入力は候補を出さない
  if (!qName) return null;
  const name = normalizeSearchText(player.name || '');
  const ign = normalizeSearchText(player.ign || '');
  const [ignName, ignTag] = ign.split('#');

  if ((name && (name === q || name === qName)) || (ign && ign === q)) return 0;
  // Riot IDの名前部分が一致すれば、#JP1 等のタグ有無・タグ違いでも候補に出す
  if (qName && ignName && ignName === qName) {
    return !qTag || qTag === ignTag ? 0 : 2;
  }
  if ((name && name.startsWith(q)) || (qName && ignName && ignName.startsWith(qName))) return 1;
  if (
    (name && name.includes(q)) ||
    (ign && ign.includes(q)) ||
    (qName && ignName && ignName.includes(qName))
  ) {
    return 2;
  }
  return null;
}

function PlayerSearchBox() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [players, setPlayers] = useState<RosterCandidate[] | null>(null);
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);

  const fetchRoster = useCallback(async () => {
    if (loadState === 'loading' || loadState === 'loaded') return;
    setLoadState('loading');
    try {
      const res = await fetch('/api/players/list');
      if (!res.ok) throw new Error(`players/list ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data.players)) throw new Error('players/list: unexpected shape');
      setPlayers(data.players);
      setLoadState('loaded');
    } catch {
      // 候補が取れなくても従来どおり入力文字列での検索は使える
      setLoadState('error');
    }
  }, [loadState]);

  const candidates = useMemo(() => {
    if (!players || !query.trim()) return [];
    return players
      .map((player) => ({ player, score: scoreCandidate(player, query) }))
      .filter((entry): entry is { player: RosterCandidate; score: number } => entry.score !== null)
      .sort((a, b) =>
        a.score - b.score ||
        Number(b.player.is_active !== false) - Number(a.player.is_active !== false) ||
        String(a.player.name || '').localeCompare(String(b.player.name || ''), 'ja')
      )
      .slice(0, 8)
      .map((entry) => entry.player);
  }, [players, query]);

  const goToPlayer = (player: RosterCandidate) => {
    const key = player.name || player.discord_id;
    if (!key) return;
    setOpen(false);
    // 名簿パネルと同じく name（無ければ discord_id）で遷移し、カルテ側の照合を確実に当てる
    router.push(`/player/${encodeURIComponent(key)}`);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    // 候補があるときは選択中（無ければ先頭）の候補へ。候補が無い/未取得のときだけ
    // 従来どおり入力文字列のまま遷移し、カルテ側の案内表示に委ねる。
    const target = candidates[highlight] ?? candidates[0];
    if (target) {
      goToPlayer(target);
    } else {
      setOpen(false);
      router.push(`/player/${encodeURIComponent(trimmed)}`);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' && candidates.length > 0) {
      e.preventDefault();
      setOpen(true);
      setHighlight((h) => (h + 1) % candidates.length);
    } else if (e.key === 'ArrowUp' && candidates.length > 0) {
      e.preventDefault();
      setOpen(true);
      setHighlight((h) => (h <= 0 ? candidates.length - 1 : h - 1));
    } else if (e.key === 'Escape') {
      setOpen(false);
      setHighlight(-1);
    }
  };

  const showDropdown = open && query.trim().length > 0;

  return (
    <div
      className="w-full md:w-80 min-w-0"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setOpen(false);
          setHighlight(-1);
        }
      }}
    >
      <form onSubmit={handleSubmit} className="flex items-center gap-2 w-full">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-faint w-3.5 h-3.5" />
          <input
            type="text"
            role="combobox"
            aria-expanded={showDropdown}
            aria-controls="guide-player-search-listbox"
            aria-autocomplete="list"
            placeholder="Discord名・Riot IDで戦績検索..."
            value={query}
            onFocus={() => {
              setOpen(true);
              void fetchRoster();
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              setHighlight(-1);
            }}
            onKeyDown={handleKeyDown}
            className="w-full bg-background dark:bg-stone-800/80 border border-border dark:border-stone-700 text-foreground dark:text-stone-100 rounded-xl pl-9 pr-3 py-2 text-xs font-bold focus:outline-none focus:border-primary-edge-strong transition-colors placeholder-stone-400"
          />
          {showDropdown && (
            <div
              id="guide-player-search-listbox"
              role="listbox"
              className="absolute left-0 right-0 top-full mt-1.5 z-50 max-h-72 overflow-y-auto rounded-xl border border-border dark:border-stone-700 bg-surface dark:bg-stone-900 shadow-lg p-1"
            >
              {loadState === 'loading' || loadState === 'idle' ? (
                <p className="px-3 py-2.5 text-xs font-bold text-muted-strong animate-pulse">
                  候補を読み込み中...
                </p>
              ) : loadState === 'error' ? (
                <p className="px-3 py-2.5 text-xs font-bold text-muted-strong leading-relaxed">
                  候補を取得できませんでした。そのまま「検索」ボタンで探せます。
                </p>
              ) : candidates.length === 0 ? (
                <div className="px-3 py-2.5 space-y-1.5">
                  <p className="text-xs font-bold text-foreground leading-relaxed">
                    「{query.trim()}」に合う候補が名簿に見つかりませんでした。
                  </p>
                  <p className="text-xs text-muted-strong leading-relaxed">
                    Discord名か、Riot IDの名前部分（#より前）の一部で試してください。名簿に未登録の場合は候補に出ません。
                  </p>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setOpen(false);
                      router.push('/leaderboard?tab=roster');
                    }}
                    className="text-xs font-black text-primary-700 dark:text-primary-300 underline underline-offset-2 cursor-pointer"
                  >
                    名簿ページで探す →
                  </button>
                </div>
              ) : (
                candidates.map((player, index) => (
                  <button
                    key={player.discord_id || player.name || index}
                    type="button"
                    role="option"
                    aria-selected={index === highlight}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHighlight(index)}
                    onClick={() => goToPlayer(player)}
                    className={`w-full text-left px-3 py-2 rounded-lg transition cursor-pointer ${
                      index === highlight
                        ? 'bg-primary-50 dark:bg-primary-950/40'
                        : 'hover:bg-surface-hover/60 dark:hover:bg-stone-800/60'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-black text-foreground truncate">
                        {player.name || '(名前未登録)'}
                      </span>
                      {player.highest_rank && (
                        <span className="text-[11px] font-bold text-muted-strong whitespace-nowrap shrink-0">
                          {player.highest_rank}
                        </span>
                      )}
                    </span>
                    <span className="block text-[11px] font-bold text-muted-strong truncate mt-0.5">
                      Riot ID: {player.ign || '未連携'}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        <button
          type="submit"
          className="bg-primary-500 hover:bg-primary-400 text-stone-950 px-3.5 py-2 rounded-xl font-black text-xs transition-all shadow-xs flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <span>検索</span>
          <ArrowRight size={13} />
        </button>
      </form>
      <p className="text-[11px] text-muted-strong font-medium leading-relaxed mt-1.5">
        Discord名でもRiot IDでも探せます。Riot IDは「名前#JP1」の形で、#JP1は付けても付けなくてもOK。入力中に出る候補を選ぶと、その人のカルテへ移動します。
      </p>
    </div>
  );
}

// ハッシュ（#portal-mmr 等）から、その解説があるタブを引く（第8弾7）。
// 各タブ内の見出しIDの接頭辞で対応付ける。対応が無いハッシュは従来どおり ?tab= に任せる。
const HASH_TAB_PREFIXES: Array<[string, string]> = [
  ['qs-', 'quickstart'],
  ['rules-', 'rules'],
  ['bot-', 'bot'],
  ['portal-', 'portal'],
];

function GuideContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab') || 'quickstart';

  const [activeTab, setActiveTab] = useState<string>(initialTab);
  // ハッシュで指定された到達先。対応タブを開いた後にこの位置へスクロールする
  const [pendingHashId, setPendingHashId] = useState<string | null>(null);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam && ['quickstart', 'rules', 'bot', 'portal'].includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  // /guide#portal-mmr のようなリンクは ?tab= が無いため既定タブ先頭に着地していた。
  // ハッシュに対応するタブを自動で開き、対象位置までスクロールする（?tab= の挙動は維持）。
  useEffect(() => {
    const applyHash = () => {
      const id = window.location.hash.replace(/^#/, '');
      if (!id) return;
      const matched = HASH_TAB_PREFIXES.find(([prefix]) => id.startsWith(prefix));
      if (!matched) return;
      setActiveTab(matched[1]);
      setPendingHashId(id);
    };
    applyHash();
    window.addEventListener('hashchange', applyHash);
    return () => window.removeEventListener('hashchange', applyHash);
  }, []);

  useEffect(() => {
    if (!pendingHashId) return;
    // タブ切替後の描画を待ってから対象位置へ移動する（見出し側の scroll-mt-20 が効く）
    const raf = window.requestAnimationFrame(() => {
      document.getElementById(pendingHashId)?.scrollIntoView({ behavior: 'auto', block: 'start' });
      setPendingHashId(null);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeTab, pendingHashId]);

  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId);
    router.replace(`/guide?tab=${tabId}`, { scroll: false });
  };

  const tabs = [
    {
      id: 'quickstart',
      label: '⚡ クイックスタート',
      shortLabel: 'スタート',
      icon: Zap,
      color: 'text-primary-700',
      activeBg: 'bg-primary-500/15 border-primary-edge-strong/40 text-primary-900',
    },
    {
      id: 'rules',
      label: '📜 公式ルール ＆ 特殊マッチ',
      shortLabel: 'ルール',
      icon: BookOpen,
      color: 'text-danger-700',
      activeBg: 'bg-danger-500/15 border-danger-edge-strong/40 text-danger-900',
    },
    {
      id: 'bot',
      label: '🤖 Discord Bot 使い方',
      shortLabel: 'Bot',
      icon: Bot,
      color: 'text-primary-700',
      activeBg: 'bg-primary-500/15 border-primary-edge-strong/40 text-primary-900',
    },
    {
      id: 'portal',
      label: '🌐 ポータル機能ガイド',
      shortLabel: 'ポータル',
      icon: Globe,
      color: 'text-secondary-700',
      activeBg: 'bg-secondary-500/15 border-secondary-edge-strong/40 text-secondary-900',
    },
  ];

  return (
    <div className="min-h-screen pb-16 bg-background dark:bg-stone-950 text-foreground dark:text-stone-100 p-3 sm:p-5 md:p-6 space-y-5 max-w-[1300px] w-full mx-auto">
      {/* 上部戻り導線 */}
      <div className="flex items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-surface border border-border text-xs sm:text-sm font-bold text-foreground-soft hover:bg-surface-hover transition shadow-2xs"
        >
          <ArrowLeft size={14} />
          <span>ホームへ戻る</span>
        </Link>
        <Link
          href="/mypage"
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-primary-600 hover:bg-primary-500 text-white text-xs sm:text-sm font-black transition shadow-2xs"
        >
          <span>マイページで参加準備</span>
          <ArrowRight size={14} />
        </Link>
      </div>

      {/* 洗練されたコンパクトヘッダー */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 md:p-5 bg-surface dark:bg-stone-900 border border-border/90 dark:border-stone-800 rounded-2xl shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="text-2xl p-2.5 bg-primary-50 dark:bg-primary-950/40 rounded-xl border border-primary-edge-soft/80 dark:border-primary-edge-strong/60 shrink-0 text-primary-600">
            <BookOpen size={24} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-black tracking-tight text-foreground dark:text-stone-100">
                KTM 総合使い方ガイド
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-primary-100 dark:bg-primary-900/40 border border-primary-edge dark:border-primary-edge-strong text-primary-800 dark:text-primary-300 text-xs font-extrabold whitespace-nowrap">
                公式ガイド
              </span>
            </div>
            <p className="text-xs text-muted-strong font-medium mt-0.5">
              Bot（Discord内で登録や募集を自動で手伝うプログラム）のコマンド・ポータル機能・カスタム参加手順をまとめています
            </p>
          </div>
        </div>

        {/* クイック戦績検索（入力中に名簿候補を表示） */}
        <PlayerSearchBox />
      </div>

      {/* 参加3ステップ表示（各ステップは対応タブへの入口。タブ切替挙動は従来どおり） */}
      <p className="text-[11px] sm:text-xs font-bold text-muted-strong leading-relaxed">
        参加3ステップ（押すと対応するタブが開きます）。Discord Botのコマンド一覧は、ステップとは別に下の「🤖 Discord Bot 使い方」タブにまとめています。
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { step: 'STEP 1', title: '希望レーン登録', desc: 'マイページで希望/NGレーンを設定', tab: 'quickstart', tabLabel: '⚡ クイックスタート' },
          { step: 'STEP 2', title: 'カスタム参加・ルール確認', desc: 'Discord募集に参加し、試合形式を確認', tab: 'rules', tabLabel: '📜 公式ルール ＆ 特殊マッチ' },
          { step: 'STEP 3', title: '戦績・MMR（KTM内だけの実力レート）振り返り', desc: 'カルテ（個人の戦績ページ）や順位表で成長を確認', tab: 'portal', tabLabel: '🌐 ポータル機能ガイド' },
        ].map((s) => (
          <button
            key={s.step}
            type="button"
            onClick={() => handleTabChange(s.tab)}
            className={`text-left p-3.5 rounded-2xl border transition flex items-start gap-3 cursor-pointer ${
              activeTab === s.tab
                ? 'bg-primary-50/70 dark:bg-primary-950/30 border-primary-edge-strong shadow-2xs'
                : 'bg-surface border-border hover:bg-surface-hover/50'
            }`}
          >
            <span className="px-2.5 py-1 rounded-lg bg-primary-600 text-white text-xs font-black shrink-0 whitespace-nowrap">
              {s.step}
            </span>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black text-foreground">{s.title}</div>
              <div className="text-xs text-muted-strong mt-0.5">{s.desc}</div>
              <div className="text-[11px] font-black text-primary-700 dark:text-primary-300 mt-1.5 break-words">
                → 詳しくは「{s.tabLabel}」タブ
              </div>
            </div>
          </button>
        ))}
      </div>

      {/* タブナビゲーション（セグメントコントロール） */}
      <div className="flex items-center gap-1.5 p-1 bg-surface-subtle dark:bg-stone-900 rounded-xl border border-border dark:border-stone-800 overflow-x-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`px-3.5 py-2 rounded-lg font-bold text-xs transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-surface dark:bg-stone-800 text-foreground dark:text-stone-100 shadow-xs font-black'
                  : 'text-muted hover:text-foreground dark:hover:text-stone-200 hover:bg-surface-hover/60 dark:hover:bg-stone-800/60'
              }`}
            >
              <Icon size={14} className={isActive ? tab.color : 'text-faint'} />
              <span className="hidden sm:inline">{tab.label}</span>
              <span className="sm:hidden">{tab.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* 初心者向け用語ミニ辞典（専門用語の短い説明） */}
      <details className="bg-surface dark:bg-stone-900 border border-border dark:border-stone-800 rounded-2xl text-xs shadow-2xs group">
        <summary className="p-3.5 cursor-pointer font-black text-primary-700 dark:text-primary-300 list-none select-none break-words">
          🔰 初心者向け用語ミニ辞典（Bot・MMR・Pityなどの意味。押して開く）
        </summary>
        <dl className="px-3.5 pb-3.5 pt-1 grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2 border-t border-border/60 text-[11px] leading-relaxed">
          {[
            ['Bot（ボット）', 'Discord内で自己紹介の登録や募集パネルの作成などを自動で手伝うプログラム。人ではありません。'],
            ['スラッシュコマンド', '「/lane」のように「/」から始まるBotへの命令。Discordの入力欄に「/」と打つと候補が出ます。'],
            ['MMR', 'KTMカスタムの成績だけで動く実力レート。公平なチーム分けに使います（ソロQのランクとは別物）。'],
            ['Pity（ピティ／待機優先度）', '見学に回ったり希望外レーンになったりした分だけ貯まる「譲り合いポイント」。次回、出場や希望レーンで優先されやすくなります。'],
            ['ARAM（アラーム）', '1本道のマップで5対5がぶつかり合うお祭りモード。KTMでは交代制の企画マッチでも使われます。'],
            ['BO3（ビーオースリー）', 'Best of 3＝最大3試合で2本先取したチームの勝ち、というシリーズ形式。'],
            ['VC聞き専', 'VC（ボイスチャット）に入って聞くだけで、話さなくてよい参加の仕方。マイクなしでもOKです。'],
            ['プレースメント', 'そのレーンで5戦未満のあいだ、MMRの変動が1.5倍になって早く適正レートに寄る期間。'],
            ['メンション', 'Discordで「@名前」と付けて相手に通知を飛ばすこと。募集終了の通知などで使われます。'],
            ['バランサー', 'MMRや希望レーンをもとに、両チームの戦力が釣り合うよう自動でチーム分けする仕組み。'],
            ['カルテ', 'その人の勝率や得意チャンピオンなどをまとめた個人の戦績ページ。'],
            ['レーン／ロール', 'TOP・JG・MID・ADC・SUPの5つの担当位置のこと。'],
            ['チャンプ／ピック', 'チャンプ＝チャンピオン（使うキャラクター）の略。ピック＝試合で使うチャンピオンを選ぶこと。'],
            ['オフメタ', '定番（メタ）ではない珍しいチャンピオンや構成のこと。お祭りでは大歓迎です。'],
            ['KDA', '（キル＋アシスト）÷デスで表す活躍度の目安。'],
            ['ティア／ソロQ', 'ティア＝GOLDやSILVERなどのランク帯。ソロQ＝LoL公式の1人用ランク戦のこと。'],
          ].map(([term, desc]) => (
            <div key={term} className="min-w-0">
              <dt className="font-black text-foreground inline">{term}：</dt>
              <dd className="text-muted-strong inline">{desc}</dd>
            </div>
          ))}
        </dl>
      </details>

      {/* タブコンテンツ */}
      <div className="transition-all duration-200">
        {activeTab === 'quickstart' && <GuideQuickStartTab onSelectTab={handleTabChange} />}
        {activeTab === 'rules' && <GuideRulesTab />}
        {activeTab === 'bot' && <GuideBotTab />}
        {activeTab === 'portal' && <GuidePortalTab />}
      </div>

      <ScrollToTopButton />
    </div>
  );
}

export default function GuidePage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-background dark:bg-stone-950 flex items-center justify-center">
        <div className="text-muted text-xs font-bold animate-pulse">ガイドを読み込み中...</div>
      </div>
    }>
      <GuideContent />
    </Suspense>
  );
}
