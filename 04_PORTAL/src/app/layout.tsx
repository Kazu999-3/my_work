import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";
import Sidebar from "../components/Sidebar";
import PwaRegister from "../components/PwaRegister";
import Toaster from "../components/Toaster";
import BackButton from "../components/BackButton";
import BackToTop from "../components/BackToTop";
import OfflineNotifier from "../components/OfflineNotifier";
import ApiErrorWatcher from "../components/ApiErrorWatcher";
import { ThemeProvider } from "../context/ThemeContext";

export const metadata: Metadata = {
  title: {
    default: "KTM カスタムポータル",
    template: "%s | KTM カスタムポータル",
  },
  description: "KTM LoL週末定期カスタム公式Web。マイカルテ（希望レーン登録）、チーム分けバランサー、教えて先輩掲示板。",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "KTM" },
  openGraph: {
    title: "KTM カスタムポータル",
    description: "KTM LoL週末定期カスタム公式Web。マイカルテ（希望レーン登録）、チーム分けバランサー、教えて先輩掲示板。",
    siteName: "KTM カスタムポータル",
    locale: "ja_JP",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "KTM カスタムポータル",
    description: "KTM LoL週末定期カスタム公式Web。マイカルテ（希望レーン登録）、チーム分けバランサー、教えて先輩掲示板。",
  },
};

export const viewport: Viewport = {
  themeColor: "#1e1f22",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja" suppressHydrationWarning>
      <head>
        {/* 
          beforeinstallprompt を React hydration 前にグローバルキャッチ。
          Chrome はページ読み込み直後（React マウント前）にこのイベントを発火するため、
          useEffect 内のリスナーでは取りこぼす。ここでグローバル変数に退避しておく。
        */}
        <Script id="pwa-early-catch" strategy="beforeInteractive">{`
          window.__pwaPrompt = null;
          window.addEventListener('beforeinstallprompt', function(e) {
            e.preventDefault();
            window.__pwaPrompt = e;
          });
        `}</Script>

        {/* 🌙 FOUC (フラッシュ・オブ・ホワイト) 防止: React実行前に即時テーマを適用 */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var savedTheme = localStorage.getItem('ktm-theme');
                var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                // 2026-09-30: 既定を light に変更した。以前は保存が無ければ OS 設定に
                // 追従していたため、自分で選んでいない人にもダークが適用されていた。
                // ダークは中和レイヤーの列挙漏れ由来の不具合が続いており（同日3件報告）、
                // トークン方式への移行が終わるまでは「自分で選んだ人だけ」に限定する。
                // ⚠️ ここは ThemeContext の既定値と必ず揃えること（片方だけ変えると
                //    初期描画とハイドレーション後で色が切り替わってちらつく）。
                var isDark = savedTheme === 'dark' || (savedTheme === 'system' && prefersDark);
                if (isDark) {
                  document.documentElement.classList.add('dark');
                  document.documentElement.style.colorScheme = 'dark';
                } else {
                  document.documentElement.classList.remove('dark');
                  document.documentElement.style.colorScheme = 'light';
                }
              } catch (e) {}
            `,
          }}
        />
      </head>
      <body className="antialiased bg-background text-foreground flex flex-col md:flex-row min-h-screen">
        <ThemeProvider>
          <PwaRegister />
          <Toaster />
          <OfflineNotifier />
          <ApiErrorWatcher />
          <Sidebar />
          <div className="flex-1 min-w-0 pb-20 md:pb-0">
            <BackButton />
            {children}
          </div>
          <BackToTop />
        </ThemeProvider>
      </body>
    </html>
  );
}
