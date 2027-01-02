'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { ArrowUp } from 'lucide-react';

export default function BackToTop() {
  const pathname = usePathname();
  const [show, setShow] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 300) {
        setShow(true);
      } else {
        setShow(false);
      }
    };

    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({
      top: 0,
      behavior: 'smooth',
    });
  };

  if (!show) return null;

  // /balancer のスマホ幅では下部ナビ＋クイックアクションバーが下部を占有するため非表示にし、PC幅のみ退避位置で表示する
  const positionClass =
    pathname === '/balancer'
      ? 'hidden md:flex md:bottom-20 right-5'
      : 'flex bottom-20 md:bottom-8 right-5';

  return (
    <button
      onClick={scrollToTop}
      aria-label="ページ最上部へ戻る"
      className={`fixed ${positionClass} z-40 p-3 bg-primary-700 hover:bg-primary-800 active:scale-95 text-white rounded-full shadow-2xl transition-all border border-primary-edge/40 items-center justify-center animate-fade-in group cursor-pointer`}
    >
      <ArrowUp className="w-5 h-5 group-hover:-translate-y-0.5 transition-transform" />
    </button>
  );
}
