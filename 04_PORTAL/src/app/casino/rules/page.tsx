import Link from 'next/link';
import { ArrowLeft, Coins, Info, AlertTriangle } from 'lucide-react';

/**
 * カジノ ルール ＆ 確率一覧ページ
 *
 * ⚠️ このページの数値は「実装から実測した値」であり、雰囲気で書いてはならない。
 * 配当テーブルや抽選確率を変更したら必ず `node scripts/casino_rtp_report.js` を実行し、
 * 出力された実測値でこのページを更新すること。
 * （2026-09-22 実測。スロットは固定テーブルのため解析値、他は200万回試行）
 * （2026-09-23 ブッシュ・スカウトを追加。倍率は解析値、還元率は全マス数の期待値を検算した範囲）
 */
export const metadata = {
  title: 'カジノ ルール ＆ 確率 | KTM Portal',
  description: 'KTMカジノ各ゲームのルール、配当、当選確率、還元率(RTP)の一覧。',
};

// 静的な内容のみのページ。1日キャッシュして構わない。
export const revalidate = 86400;

const CARD = 'rounded-2xl border border-border bg-surface/70 p-5 md:p-6 shadow-sm scroll-mt-6';

// ページ内目次（id は各セクションに付けたものと対応させる）
const TOC = [
  { id: 'rtp', label: '還元率（RTP）の読み方' },
  { id: 'important', label: '重要ルール（ベット上限・確定後の扱い）' },
  { id: 'lucky-day', label: '🍀 ラッキーデー' },
  { id: 'slot', label: '🎰 KTMスロット' },
  { id: 'plinko', label: '💣 ジグスPlinko' },
  { id: 'mines', label: '🌿 ブッシュ・スカウト' },
  { id: 'baccarat', label: '🃏 KTMバカラ' },
  { id: 'bet', label: '🎯 勝敗予想ベット' },
  { id: 'omikuji', label: '🎋 デイリーおみくじ' },
  { id: 'scratch', label: '🥠 闇のスクラッチくじ' },
  { id: 'shop', label: '🛒 ショップアイテム＆ブースター' },
  { id: 'lottery', label: '🎟️ 週末メガ宝くじ' },
  { id: 'jackpot', label: '💎 ジャックポット金庫' },
];
const H2 = 'text-lg md:text-xl font-black text-foreground flex items-center gap-2 mb-1';
const TH = 'text-left font-black text-muted text-[11px] uppercase tracking-wide px-3 py-2';
const TD = 'px-3 py-2 text-foreground-soft border-t border-border';

/** 還元率バッジ。数値そのままを出し、良し悪しを色で補足する */
function RtpBadge({ rtp, label }: { rtp: number; label?: string }) {
  const tone =
    rtp >= 0.95
      ? 'bg-success-50 text-success-900 border-success-edge'
      : rtp >= 0.9
      ? 'bg-primary-50 text-primary-900 border-primary-edge'
      : 'bg-danger-50 text-danger-900 border-danger-edge';
  return (
    <span className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-black ${tone}`}>
      {label || `RTP ${(rtp * 100).toFixed(1)}%`}
    </span>
  );
}

const SLOT_ROWS = [
  { label: '💎 Hextechジェム ×3', prob: '0.2%', mult: '×50' },
  { label: '👾 バロンナッシャー ×3', prob: '1.0%', mult: '×15' },
  { label: '🐉 ドラゴン ×3', prob: '3.0%', mult: '×5' },
  { label: '🗡️ ドランブレード ×3', prob: '7.0%', mult: '×3' },
  { label: '🐹 ポロ ×3', prob: '12.0%', mult: '×2' },
  { label: '💎 Hextechジェム ×2', prob: '2.0%', mult: '×1.5' },
  { label: '🐹 ポロ ×2', prob: '5.0%', mult: '×1（元返し）' },
  { label: 'ハズレ', prob: '69.8%', mult: '×0' },
];

// 倍率は src/lib/minesMath.ts の payoutMultiplier() から算出した値。
// 「最大」はベット100コイン時の上限（払い戻し上限50,000コインに当たるまで）。
// 倍率は src/lib/plinkoMath.ts の PLINKO_PAYOUT_TABLES から算出した値。
const PLINKO_POCKET_ROWS = [
  { pocket: '最外端 (0 / 10)', prob: '0.1%', low: '×6.0', med: '×20.0', high: '×75.0' },
  { pocket: '外側2 (1 / 9)', prob: '1.0%', low: '×2.5', med: '×8.0', high: '×20.0' },
  { pocket: '外側3 (2 / 8)', prob: '4.4%', low: '×1.8', med: '×3.0', high: '×5.0' },
  { pocket: '中外 (3 / 7)', prob: '11.7%', low: '×1.2', med: '×1.5', high: '×1.5' },
  { pocket: '中心脇 (4 / 6)', prob: '20.5%', low: '×0.8', med: '×0.7', high: '×0.3' },
  { pocket: '真ん中 (5)', prob: '24.6%', low: '×0.6', med: '×0.3', high: '×0.1' },
];

const MINES_ROWS = [
  { label: '1マス', m1: '1.00', m3: '1.07', m5: '1.18', m10: '1.58' },
  { label: '2マス', m1: '1.03', m3: '1.23', m5: '1.50', m10: '2.71' },
  { label: '3マス', m1: '1.07', m3: '1.41', m5: '1.91', m10: '4.80' },
  { label: '5マス', m1: '1.18', m3: '1.91', m5: '3.25', m10: '16.80' },
  { label: '最大（ベット100時）', m1: '23.75 (24マス)', m3: '218.50 (20マス)', m5: '400.58 (16マス)', m10: '387.77 (9マス)' },
];

const BACCARAT_ROWS = [
  { label: 'PLAYER', prob: '44.6%', mult: '×2.00', rtp: '98.6%', edge: '1.4%' },
  { label: 'BANKER', prob: '45.9%', mult: '×1.95', rtp: '99.1%', edge: '0.9%' },
  { label: 'TIE（引き分け）', prob: '9.5%', mult: '×9.00', rtp: '85.8%', edge: '14.2%' },
];


const OMIKUJI_ROWS = [
  { label: '👑 大大吉', prob: '10%', coins: '+300' },
  { label: '🌟 大吉', prob: '25%', coins: '+200' },
  { label: '🎯 中吉', prob: '40%', coins: '+150' },
  { label: '🍀 小吉', prob: '25%', coins: '+100' },
];

const SCRATCH_ROWS = [
  { label: '🥇 特等（ジャックポット）', prob: '1.0%', coins: '+3,000🪙', mult: '×20.0倍' },
  { label: '🥈 1等', prob: '4.0%', coins: '+800🪙', mult: '×5.3倍' },
  { label: '🥉 2等', prob: '15.0%', coins: '+250🪙', mult: '×1.7倍' },
  { label: '🎖️ 3等', prob: '40.0%', coins: '+80🪙', mult: '×0.53倍' },
  { label: '🍃 参加賞（ハズレ）', prob: '40.0%', coins: '+30🪙', mult: '×0.2倍' },
];

export default function CasinoRulesPage() {
  return (
    <div className="min-h-screen pb-16 bg-[#eae4d4] dark:bg-background text-[#201c2b] dark:text-foreground">
      {/* ヘッダー */}
      <div className="bg-gradient-to-r from-primary-500/15 via-primary-400/10 to-primary-500/15 py-8 px-4 md:px-6 border-b border-primary-edge-strong/30">
        <div className="max-w-4xl mx-auto space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <Link
              href="/casino"
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-surface/90 border border-border text-xs sm:text-sm font-black text-foreground hover:bg-surface transition-colors shadow-2xs"
            >
              <ArrowLeft size={14} />
              カジノへ戻る
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-surface/80 border border-border text-xs font-bold text-muted-strong hover:text-foreground transition-colors"
            >
              ホームへ戻る
            </Link>
          </div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-foreground flex items-center gap-2.5">
            <Coins className="text-primary-600" size={28} />
            ルール ＆ 確率一覧
          </h1>
          <p className="text-foreground-subtle text-xs md:text-sm font-medium max-w-2xl">
            各ゲームの当選確率と還元率（RTP＝賭けた分が長期的に平均どれだけ戻ってくるかの割合）をすべて公開しています。
            数値は実際の抽選コードをもとに、シミュレーション（200万回試行）や解析計算で検証したものです。
          </p>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 md:px-6 py-8 space-y-6">
        {/* 遊び方3ステップ（各ステップからカジノの該当機能へ飛べる） */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            {
              step: 'STEP 1', title: '残高確認・おみくじ', desc: '毎日0:00更新のデイリーおみくじ等でコインを獲得',
              links: [{ href: '/casino', label: '🎰 カジノでおみくじを引く' }],
            },
            {
              step: 'STEP 2', title: '勝敗予想・ゲーム', desc: '15分締切のカスタム勝敗予想や各種ゲームに参加',
              links: [
                { href: '/casino?tab=bet', label: '🎯 勝敗予想へ' },
                { href: '/casino?tab=games', label: '🎮 ミニゲームへ' },
              ],
            },
            {
              step: 'STEP 3', title: '自動精算・ランキング', desc: '試合記録後に自動で払い戻し・収支ランクへ反映',
              links: [{ href: '/casino?tab=profit', label: '📊 収支ランキングを見る' }],
            },
          ].map((s) => (
            <div key={s.step} className="p-4 rounded-2xl border border-border bg-surface/90 flex items-start gap-3">
              <span className="px-2.5 py-1 rounded-lg bg-primary-600 text-white text-xs font-black shrink-0 whitespace-nowrap">
                {s.step}
              </span>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-black text-foreground">{s.title}</div>
                <div className="text-xs text-muted-strong mt-0.5">{s.desc}</div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {s.links.map((l) => (
                    <Link
                      key={l.href + l.label}
                      href={l.href}
                      className="inline-flex items-center px-2.5 py-1.5 rounded-lg bg-primary-50 border border-primary-edge-soft text-primary-800 text-[11px] font-black hover:bg-primary-100 transition-colors"
                    >
                      {l.label} →
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* ページ内目次 */}
        <nav aria-label="このページの目次" className="rounded-2xl border border-border bg-surface/90 p-5">
          <h2 className="text-sm font-black text-foreground mb-3">📑 このページの目次</h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
            {TOC.map((t) => (
              <li key={t.id}>
                <a
                  href={`#${t.id}`}
                  className="text-xs md:text-sm font-bold text-primary-700 hover:text-primary-600 hover:underline underline-offset-2"
                >
                  {t.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {/* RTPの説明 */}
        <div id="rtp" className="rounded-2xl border border-border bg-surface-subtle/80 p-5 scroll-mt-6">
          <h2 className="text-sm font-black text-foreground flex items-center gap-2 mb-2">
            <Info size={16} className="text-muted" />
            還元率（RTP）の読み方
          </h2>
          <p className="text-xs md:text-sm text-foreground-subtle leading-relaxed">
            RTP は「賭けたコインのうち、長期的に平均して手元へ戻ってくる割合」、<strong>期待値</strong>は「1回の賭けで平均して増減する見込み額」、<strong>ハウスエッジ</strong>は「100% − RTP（運営・金庫側の取り分割合）」です。
            RTP 96%（ハウスエッジ 4%）なら、100コイン賭けるごとに平均4コインずつ減っていきます（1回の期待値は 96コイン）。
            <strong className="text-foreground">
              どのゲームも RTP は100%未満なので、長く遊べば遊ぶほど必ず減ります。
            </strong>
            短期的には大きく増えることもありますが、それは運によるブレです。
          </p>
        </div>

        {/* 重要ルール（ベット上限・取り消し不可など） */}
        <div id="important" className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5 space-y-1.5 scroll-mt-6">
          <h2 className="text-sm font-black text-foreground flex items-center gap-2">
            <AlertTriangle size={16} className="text-amber-600" />
            重要ルール（ベット上限・確定後の扱い）
          </h2>
          <ul className="text-xs md:text-sm text-foreground-subtle list-disc pl-5 space-y-1">
            <li><strong className="text-foreground">ベット上限・下限:</strong> 勝敗予想ベットは1回 1〜10,000 コイン、各ミニゲームはゲーム設定のベット枠（最小10コイン〜）で遊べます。</li>
            <li><strong className="text-foreground">確定後は取り消し不可:</strong> ベット確定後のキャンセルはできません。予想が外れた場合、賭けたコインは戻りません。</li>
          </ul>
        </div>

        {/* ラッキーデー（2026-10-17 導入。ルールページへの記載が漏れていたため 2026-10-20 に追加） */}
        <div id="lucky-day" className="rounded-2xl border border-primary-edge-soft bg-primary-50/40 p-5 scroll-mt-6">
          <h2 className="text-sm font-black text-foreground flex items-center gap-2 mb-2">🍀 ラッキーデー（毎月 7・17・27 日）</h2>
          <p className="text-xs md:text-sm text-foreground-subtle leading-relaxed">
            日本時間の毎月 7・17・27 日は、スロット・Plinko・ブッシュ・スクラッチの払い戻しが <strong className="text-foreground">1.03倍</strong>、
            デイリーおみくじの報酬が <strong className="text-foreground">2倍</strong> になります。バカラは対象外です。
            このページの還元率・平均獲得は、ラッキーデー以外の日の値です。
          </p>
        </div>

        {/* スロット */}
        <section id="slot" className={CARD}>
          <h2 className={H2}>
            🎰 KTMスロット <RtpBadge rtp={0.93} />
          </h2>
          <p className="text-xs text-muted mb-3">
            ベット額は 100 / 500 / 1000 コインの3択。3つのリールが揃うと配当が発生します。
            15倍以上が出るとDiscordへ自動で祝賀通知が飛びます。
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs md:text-sm border-collapse">
              <thead>
                <tr className="bg-surface-subtle">
                  <th className={TH}>出目</th>
                  <th className={TH}>確率</th>
                  <th className={TH}>配当</th>
                </tr>
              </thead>
              <tbody>
                {SLOT_ROWS.map((r) => (
                  <tr key={r.label}>
                    <td className={TD}>{r.label}</td>
                    <td className={`${TD} font-mono`}>{r.prob}</td>
                    <td className={`${TD} font-mono font-black`}>{r.mult}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-muted-strong mt-2">
            何かしらの配当が出る確率は 30.2%。ハウスエッジ（胴元の取り分）は 7.0% です。
          </p>
        </section>

        {/* ジグスPlinko */}
        <section id="plinko" className={CARD}>
          <h2 className={H2}>
            💣 ジグスPlinko <RtpBadge rtp={0.966} label="RTP 96.4〜96.8%" />
          </h2>
          <p className="text-xs text-muted mb-3">
            ボールを上から落とし、10段のピンをランダムに跳ねながら11個のポケットのいずれかに落ちます。
            落下先は二項分布（コインの裏表を10回振るのと同等の数学的確率。真ん中に落ちやすく、端ほど落ちにくい分布）で決まるため、端のポケットほど高配当になっています。ベット額は 10 / 50 / 100 / 500 / 1000 コインから選択できます。
            リスク設定を「低（堅実）」「中（バランス）」「高（ハイリスク・一攫千金）」の3段階から切り替え可能です。
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs md:text-sm border-collapse">
              <thead>
                <tr className="bg-surface-subtle">
                  <th className={TH}>落下ポケット</th>
                  <th className={TH}>確率</th>
                  <th className={TH}>低リスク</th>
                  <th className={TH}>中リスク</th>
                  <th className={TH}>高リスク</th>
                </tr>
              </thead>
              <tbody>
                {PLINKO_POCKET_ROWS.map((r) => (
                  <tr key={r.pocket}>
                    <td className={TD}>{r.pocket}</td>
                    <td className={`${TD} font-mono`}>{r.prob}</td>
                    <td className={`${TD} font-mono font-bold text-emerald-600 dark:text-emerald-400`}>{r.low}</td>
                    <td className={`${TD} font-mono font-bold text-amber-600 dark:text-amber-400`}>{r.med}</td>
                    <td className={`${TD} font-mono font-bold text-rose-600 dark:text-rose-400`}>{r.high}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-muted-strong mt-2">
            数学的還元率（RTP）は低リスク: 96.5%、中リスク: 96.4%、高リスク: 96.8%（ハウスエッジ 3.2〜3.6%）です。
          </p>
        </section>

        {/* ブッシュ・スカウト */}
        <section id="mines" className={CARD}>
          <h2 className={H2}>
            🌿 ブッシュ・スカウト <RtpBadge rtp={0.95} />
          </h2>
          <p className="text-xs text-muted mb-3">
            5×5の25個のブッシュのうち、選んだ数だけ<strong>敵のキノコ（トラップ）</strong>が隠れています。
            ブッシュを1つ開けるたびに倍率が上がり、<strong>いつでも引き返してその時点の倍率を受け取れます（利確＝利益を確定させて受け取ること）</strong>。
            キノコを踏んだ時点でベット額は没収。キノコの数は 1 / 3 / 5 / 10 個、ベット額は 100 / 500 / 1000 コインから選びます。
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs md:text-sm border-collapse">
              <thead>
                <tr className="bg-surface-subtle">
                  <th className={TH}>開けた数</th>
                  <th className={TH}>キノコ1個</th>
                  <th className={TH}>キノコ3個</th>
                  <th className={TH}>キノコ5個</th>
                  <th className={TH}>キノコ10個</th>
                </tr>
              </thead>
              <tbody>
                {MINES_ROWS.map((r) => (
                  <tr key={r.label}>
                    <td className={`${TD} font-black`}>{r.label}</td>
                    <td className={`${TD} font-mono`}>×{r.m1}</td>
                    <td className={`${TD} font-mono`}>×{r.m3}</td>
                    <td className={`${TD} font-mono`}>×{r.m5}</td>
                    <td className={`${TD} font-mono font-black`}>×{r.m10}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="text-[11px] md:text-xs text-muted mt-3 space-y-1.5 list-disc list-inside leading-relaxed">
            <li>
              倍率は「そこまで無事に開けられる確率」の逆数に 0.95 を掛けたものです。そのため
              <strong>何マスで引き返しても期待値は同じ</strong>で、「何マスまで粘るのが得か」という正解はありません。
            </li>
            <li>
              1ラウンドの払い戻しは <strong className="font-mono">50,000コイン</strong> が上限で、到達すると自動で引き返します。
              ベット額が小さいほど高い倍率まで伸ばせます（100コインなら最大500倍、1000コインなら最大50倍）。
            </li>
            <li>
              実際の還元率は <strong className="font-mono">94.2% 〜 96.0%</strong>。表示倍率を小数第2位で切り捨てているぶん
              95%をわずかに下回ります（キノコ1個で1マスだけ開けた場合のみ、元返しを保証しているため 96.0%）。
            </li>
            <li>
              キノコの位置は<strong>ラウンド開始時にサーバー側で確定</strong>し、決着するまでクライアントには一切送られません。
              開けるマスによって後から位置が変わることはありません。
            </li>
            <li>
              時間経過で倍率が変わる要素は一切ないため、通信の速さや回線の状態が結果に影響することはありません。
            </li>
          </ul>
        </section>

        {/* バカラ */}
        <section id="baccarat" className={CARD}>
          <h2 className={H2}>
            🃏 KTMバカラ <RtpBadge rtp={0.991} label="RTP 99.1% (BANKER)" />
          </h2>
          <p className="text-xs text-muted mb-3">
            8デッキ（トランプ8組）を使った本格ルールで進行します。最初の2枚で8・9点が出ると「ナチュラル」といって3枚目を引かずに即勝負になり、プレイヤー側が5点以下なら3枚目をドロー（＝もう1枚引く。引くかどうかは自動で決まります）します。
            最低ベットは10コイン。<strong>TIE が出たとき、PLAYER / BANKER に賭けていた場合は掛け金が全額返還</strong>されます。
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs md:text-sm border-collapse">
              <thead>
                <tr className="bg-surface-subtle">
                  <th className={TH}>賭け先</th>
                  <th className={TH}>勝率</th>
                  <th className={TH}>配当</th>
                  <th className={TH}>RTP</th>
                  <th className={TH}>ハウスエッジ（胴元取り分）</th>
                </tr>
              </thead>
              <tbody>
                {BACCARAT_ROWS.map((r) => (
                  <tr key={r.label}>
                    <td className={`${TD} font-black`}>{r.label}</td>
                    <td className={`${TD} font-mono`}>{r.prob}</td>
                    <td className={`${TD} font-mono font-black`}>{r.mult}</td>
                    <td className={`${TD} font-mono`}>{r.rtp}</td>
                    <td className={`${TD} font-mono`}>{r.edge}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-primary-edge bg-primary-50 p-3">
            <AlertTriangle size={15} className="text-primary-700 mt-0.5 shrink-0" />
            <p className="text-[11px] md:text-xs text-primary-900 leading-relaxed">
              <strong>TIE は配当9倍と大きい代わりに、ハウスエッジが 14.2% と他の2つの10倍以上あります。</strong>
              これは本場のバカラでも同じ性質です。コインを長持ちさせたいなら BANKER（エッジ 0.9%）が最も有利です。
            </p>
          </div>
        </section>

        {/* 勝敗予想ベット */}
        <section id="bet" className={CARD}>
          <h2 className={H2}>🎯 勝敗予想ベット</h2>
          <p className="text-xs text-muted mb-3">
            開催中のカスタムで BLUE / RED どちらが勝つかに賭けます。
            <strong>出場選手は自分の試合にベットできません。</strong>
          </p>
          <ul className="text-xs md:text-sm text-foreground-subtle space-y-1.5 list-disc list-inside leading-relaxed">
            <li>
              オッズ（的中したときに賭け金が何倍になって戻るか）はパリミュチュエル方式
              （投票比率で倍率が決まる方式。<span className="font-mono">0.95 ÷ その陣営への投票比率</span>）で、
              <strong>人気のない側ほど高配当</strong>になります。両方のチームに賭けること（両建て）はできません。
            </li>
            <li>
              オッズの範囲は <span className="font-mono font-black">1.15倍 〜 10.0倍</span>。
              まだ誰も賭けていないときは BLUE 1.85倍 / RED 1.95倍 から始まります。
            </li>
            <li>
              適用されるオッズは<strong>ベットした瞬間の投票状況でサーバーが確定</strong>させます。
              あとから投票が偏っても、確定済みのオッズは変わりません。
            </li>
            <li>
              連勝ボーナス（連勝ストリーク＝勝敗予想を連続で当てている回数に応じて付く上乗せ）: 2連勝 +5% / 3連勝 +10% / 5連勝以上 +20%（配当倍率に上乗せ）。
            </li>
            <li>ベット額の5%がサーバー共有ジャックポット金庫へ積み立てられます。</li>
          </ul>
        </section>

        {/* おみくじ */}
        <section id="omikuji" className={CARD}>
          <h2 className={H2}>🎋 デイリーおみくじ</h2>
          <p className="text-xs text-muted mb-3">
            1日1回、無料で引けます。日本時間の 0:00 に切り替わります。平均獲得は 165コイン/日です。
            サイドバーのデイリー受取やカルテの「今日のボーナス受取」と同じ1日1回枠で、どこで受け取ってもその日は終了します。
            受取額は固定ではなく下表のおみくじ抽選で100〜300コイン、ラッキーデー（毎月7・17・27日）は2倍になります。
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs md:text-sm border-collapse">
              <thead>
                <tr className="bg-surface-subtle">
                  <th className={TH}>結果</th>
                  <th className={TH}>確率</th>
                  <th className={TH}>獲得コイン</th>
                </tr>
              </thead>
              <tbody>
                {OMIKUJI_ROWS.map((r) => (
                  <tr key={r.label}>
                    <td className={TD}>{r.label}</td>
                    <td className={`${TD} font-mono`}>{r.prob}</td>
                    <td className={`${TD} font-mono font-black`}>{r.coins}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-muted-strong mt-2">
            💸 <strong>破産救済保険</strong>: 残高が100コイン未満のとき、月1回だけ +300コインを受け取れます。
          </p>
        </section>

        {/* 闇のスクラッチくじ */}
        <section id="scratch" className={CARD}>
          <h2 className={H2}>
            🥠 闇のスクラッチくじ <RtpBadge rtp={0.957} />
          </h2>
          <p className="text-xs text-muted mb-3">
            ショップにて1回150コインで購入し、その場で銀色の膜を削る即時抽選スピードくじです。特等の「ジャックポット」はこのくじの最高額の賞金のことです。
            特等・1等に当選した場合はDiscordへ自動祝賀アナウンスが送信されます。
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs md:text-sm border-collapse">
              <thead>
                <tr className="bg-surface-subtle">
                  <th className={TH}>等級</th>
                  <th className={TH}>確率</th>
                  <th className={TH}>賞金</th>
                  <th className={TH}>倍率</th>
                </tr>
              </thead>
              <tbody>
                {SCRATCH_ROWS.map((r) => (
                  <tr key={r.label}>
                    <td className={TD}>{r.label}</td>
                    <td className={`${TD} font-mono`}>{r.prob}</td>
                    <td className={`${TD} font-mono font-black`}>{r.coins}</td>
                    <td className={`${TD} font-mono`}>{r.mult}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-muted-strong mt-2">
            期待値は 1枚あたり約 143.5コイン（理論RTP: 95.7%）。外れても参加賞30コインが確実に還元されます。
          </p>
        </section>

        {/* KTMショップ特権アイテム */}
        <section id="shop" className={CARD}>
          <h2 className={H2}>🛒 ショップアイテム＆ブースター</h2>
          <p className="text-xs text-muted mb-3">
            貯めたコインを使って勝敗予想やカスタム試合を有利に進められるアイテム（ブースター＝効果を上乗せするアイテム）の一覧です。
          </p>
          <ul className="text-xs md:text-sm text-foreground-subtle space-y-2 list-disc list-inside leading-relaxed">
            <li>
              <strong>💎 全損保険チケット（100🪙）</strong>: 次回の勝敗予想が不的中になった際、インベントリ（所持アイテム欄）から自動消費されて<strong>賭け金の50%が即時返金（キャッシュバック）</strong>されます。
            </li>
            <li>
              <strong>⚔️ 勝利ボーナス激闘チケット（150コイン）</strong>: 次回カスタムに選手として出場し勝利した際、通常ボーナス（+250コイン）が<strong>【合計+600コイン】へ大幅増量</strong>します（差引純増 +450コイン）。
            </li>
          </ul>
        </section>

        {/* 宝くじ */}
        <section id="lottery" className={CARD}>
          <h2 className={H2}>🎟️ 週末メガ宝くじ</h2>
          <p className="text-xs text-muted mb-3">
            ショップで1口100コインで購入し、毎週日曜22:00に抽選します。口数を増やすほど当選しやすくなります。
          </p>
          <ul className="text-xs md:text-sm text-foreground-subtle space-y-1.5 list-disc list-inside leading-relaxed">
            <li>
              <strong>🥇 1等（ジャックポット総取り）</strong>: 毎回 8% の確率で当選者が出ます。
              当たった人は金庫の全額を獲得。誰も当たらなければ全額が翌週へ繰り越されます。
            </li>
            <li>
              <strong>🥈 2等（ラッキー賞）</strong>: 毎回必ず1口が当選し、<strong>1,000コイン</strong>を獲得します（売上の10%を充当し、不足分は金庫から補充されます）。
            </li>
            <li>
              <strong>🥉 3等（参加還元賞）</strong>: 購入した全員が、1口につき30コインを受け取れます（1等・2等に当たった人も対象）。
            </li>
          </ul>
          <p className="text-[11px] text-muted-strong mt-2">
            賞金はすべて当週の売上の中から配分されます（3等に30% / 2等に10% / 残り60%を金庫へ積立）。
            外部から新しいコインが追加されることはないため、宝くじはコインの再分配として機能します。
          </p>
        </section>

        {/* ジャックポット金庫 */}
        <section id="jackpot" className={CARD}>
          <h2 className={H2}>💎 サーバー共有ジャックポット金庫</h2>
          <p className="text-xs text-muted mb-3">
            全員で積み立てる共有の賞金プールです。次の2つの方法で総取りできます。
          </p>
          <ul className="text-xs md:text-sm text-foreground-subtle space-y-1.5 list-disc list-inside leading-relaxed">
            <li>
              <strong>🔥 カスタムでペンタキル（1人で敵5人を連続撃破）を達成し、その試合に勝利する</strong>: 試合結果がRiot APIと
              同期された時点で判定され、条件を満たした人が金庫を全額獲得します。
              <span className="text-muted-strong">※ペンタキルを取っても負けた試合は対象外です。</span>
            </li>
            <li>
              <strong>🎟️ 週末メガ宝くじの1等を引く</strong>: 毎週日曜22:00の抽選で8%の確率。
            </li>
          </ul>
          <p className="text-[11px] text-muted-strong mt-2">
            積立は「勝敗予想ベット額の5%」「カスタム1試合につき100コイン」「宝くじ売上の60%」から行われます。
            金庫には上限があり、上限に達している間は積立が止まります。
          </p>
        </section>

        {/* 免責 */}
        <div className="rounded-2xl border border-border bg-surface-subtle/80 p-5">
          <p className="text-[11px] md:text-xs text-muted leading-relaxed">
            コインはKTM内でのみ使える遊び用のコインで、現金や現金価値のあるものとは一切交換できません。
            抽選はすべてサーバー側で行われ、結果は確定するまでクライアントへ送信されません。
            このページの数値は、現在の抽選コードをもとにした理論・実測検証値です
            （還元率・平均獲得はラッキーデー以外の日の値。配当や確率を変更した場合は、このページの数値もあわせて更新します）。
          </p>
        </div>
      </div>
    </div>
  );
}
