import type { Metadata, Viewport } from 'next';
import './globals.css';
import GlobalNavbar from '@/components/GlobalNavbar';
import SiteFooter from '@/components/SiteFooter';

export const metadata: Metadata = {
  title: 'KTM PILOT | LoLの対策と振り返り',
  description: 'チャンピオン辞典・試合の対策と振り返り・成績の分析をまとめた個人向けツール',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'KTM PILOT',
  },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/icon-192.png' },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: '#f4f6f9',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

const THEME_INIT_SCRIPT = `(function(){try{var p=location.pathname||'';var r=document.documentElement;if(p==='/overlay'||p.indexOf('/overlay/')===0){r.setAttribute('data-overlay-page','true');r.classList.add('dark');return;}var t=localStorage.getItem('pilot_theme');r.setAttribute('data-theme',t==='dark'?'dark':'light');if(t==='dark'){r.classList.add('dark');}else{r.classList.remove('dark');}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-zinc-950 text-zinc-100 antialiased selection:bg-amber-500/25 flex flex-col pb-16 lg:pb-0">
        <GlobalNavbar />
        <div className="flex-1">
          {children}
        </div>
        <SiteFooter />
      </body>
    </html>
  );
}
