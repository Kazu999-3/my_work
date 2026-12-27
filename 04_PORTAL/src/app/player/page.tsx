"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Users } from "lucide-react";

// /player には一覧そのものが無く、メンバー一覧は順位表の「名簿」タブにある。
// 黙って転送すると「どこへ飛んだのか」が分からないため、転送先と理由を
// 示す案内画面を挟んでから自動で移動する（待たずに進むボタンと、
// この画面にとどまる選択肢も置く）。転送先の挙動自体は従来どおり。
const DESTINATION = "/leaderboard?tab=roster";
const AUTO_MOVE_SECONDS = 4;

export default function PlayerIndexPage() {
  const router = useRouter();
  const [secondsLeft, setSecondsLeft] = useState(AUTO_MOVE_SECONDS);
  const [autoMove, setAutoMove] = useState(true);

  useEffect(() => {
    if (!autoMove) return;
    if (secondsLeft <= 0) {
      router.replace(DESTINATION);
      return;
    }
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [autoMove, secondsLeft, router]);

  return (
    <div className="mx-auto w-full max-w-xl px-4 py-10 sm:py-16">
      <div className="rounded-2xl border border-border bg-surface px-5 py-6 shadow-2xs sm:px-8 sm:py-8">
        <div className="flex items-start gap-3">
          <span className="shrink-0 rounded-2xl bg-primary-100 p-3">
            <Users className="h-6 w-6 text-primary-700" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg font-bold leading-snug text-foreground sm:text-xl">
              プレイヤー一覧は順位表の「名簿」にあります
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-foreground-muted">
              このページには一覧そのものはなく、メンバー一覧は順位表の名簿タブで表示しています。
              そのため、順位表の名簿へ移動します。個別の選手カルテは、名簿で名前を押すと開けます。
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            href={DESTINATION}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"
          >
            順位表の名簿へ移動する
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          {autoMove ? (
            <button
              type="button"
              onClick={() => setAutoMove(false)}
              className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground hover:bg-surface-hover"
            >
              この画面にとどまる
            </button>
          ) : null}
        </div>

        <p className="mt-4 text-xs text-foreground-muted">
          {autoMove
            ? `約${secondsLeft}秒後に自動で移動します。`
            : "自動移動を止めました。上のボタンからいつでも名簿へ移動できます。"}
        </p>
      </div>
    </div>
  );
}
