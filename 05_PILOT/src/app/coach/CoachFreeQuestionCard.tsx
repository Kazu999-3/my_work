'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Bot, Send, Sparkles, User, Loader2, BookOpen, HelpCircle, MessageSquare, ExternalLink, PlayCircle } from 'lucide-react';
import { getChampionJaName } from '@/app/_champions/champDisplayHelper';
import LiteMarkdown from '@/components/LiteMarkdown';
import { localizeCoachText } from '@/lib/localizeCoachText';

interface LibrarySource {
  id: number | string;
  title: string;
  libraryUrl: string;
  sourceUrl: string | null;
  champion: string | null;
  author?: string | null;
  sourceKind?: 'yunika' | 'video' | 'note';
  publishedLabel?: string | null;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: string[];
  librarySources?: LibrarySource[];
  timestamp: string;
}

export default function CoachFreeQuestionCard({
  myChampion,
  enemyChampion,
  lane,
  matchContext,
  quickQuestionsOverride,
}: {
  myChampion: string;
  enemyChampion: string;
  lane: string;
  matchContext?: string;
  quickQuestionsOverride?: string[];
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const sendingRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // チャンピオンやレーンが変わった時にウェルカムメッセージを更新
  useEffect(() => {
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content: `こんにちは！この対面（${lane === 'JUNGLE' ? 'JG' : lane}: ${getChampionJaName(myChampion)} vs ${getChampionJaName(enemyChampion)}）の戦術コーチです。Lv1トレード、キルライン、スキルの避け方、集団戦の立ち回りなど、何でも自由に質問してください。`,
        timestamp: new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  }, [myChampion, enemyChampion, lane]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (messages.length > 1) {
      scrollToBottom();
    }
  }, [messages, loading]);

  const handleSend = async (questionText?: string) => {
    const textToSend = (questionText || input).trim();
    if (!textToSend || loading || sendingRef.current) return;
    sendingRef.current = true;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: textToSend,
      timestamp: new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const historyPayload = messages.map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const res = await fetch('/api/coach/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          myChampion,
          enemyChampion,
          lane,
          question: textToSend,
          history: historyPayload,
          ...(matchContext ? { matchContext } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '回答の取得に失敗しました');

      const assistantMsg: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: data.answer || '回答を生成できませんでした。',
        sources: data.sources || [],
        librarySources: Array.isArray(data.librarySources) ? data.librarySources : [],
        timestamp: new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      const errorMsg: ChatMessage = {
        id: `error-${Date.now()}`,
        role: 'assistant',
        content: `⚠️ エラー: ${err.message || 'コーチへの通信に失敗しました。もう一度お試しください。'}`,
        timestamp: new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      sendingRef.current = false;
      setLoading(false);
    }
  };

  const quickQuestions =
    quickQuestionsOverride && quickQuestionsOverride.length > 0
      ? quickQuestionsOverride
      : [
          `Lv1〜2で勝つためのトレードのコツは？`,
          `${getChampionJaName(enemyChampion)} の主要スキルを避けるタイミングは？`,
          `敵JGにガンクされた時の生存・回避方法は？`,
          `Lv6オールインでキルを取る手順は？`,
        ];

  return (
    <div id="coach-free-question" className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-5 shadow-lg space-y-4 scroll-mt-24">
      {/* ヘッダー */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <span>AIコーチへ自由質問（チャット相談）</span>
            </h3>
            <p className="text-[11px] text-zinc-400">
              全機能無料（有料プランなし）。1日のAI無料枠を共有するため、送信ボタンを押した時だけAIコーチが回答します。
            </p>
          </div>
        </div>

        {/* 引き継がれた文脈バッジ */}
        <div className="flex items-center gap-1.5 self-start sm:self-auto text-[11px] font-bold px-2.5 py-1 rounded-xl bg-zinc-950 border border-zinc-800 text-amber-300">
          <span>🎯 文脈:</span>
          <span className="text-white">{getChampionJaName(myChampion)}</span>
          <span className="text-zinc-500">vs</span>
          <span className="text-rose-300">{getChampionJaName(enemyChampion)}</span>
          <span className="text-zinc-500">({lane === 'JUNGLE' ? 'JG' : lane})</span>
        </div>
      </div>

      {/* チャット履歴表示エリア */}
      <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex items-start gap-2.5 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}
          >
            <div
              className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold ${
                m.role === 'user'
                  ? 'bg-amber-600 text-white'
                  : 'bg-zinc-800 border border-zinc-700 text-amber-400'
              }`}
            >
              {m.role === 'user' ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
            </div>

            <div
              className={`max-w-[85%] rounded-2xl p-3 text-xs leading-relaxed space-y-1.5 ${
                m.role === 'user'
                  ? 'bg-amber-600/90 text-white shadow-sm'
                  : 'bg-zinc-950 border border-zinc-800 text-zinc-200 shadow-sm'
              }`}
            >
              {m.role === 'assistant' ? (
                <LiteMarkdown text={localizeCoachText(m.content)} className="space-y-1 leading-relaxed" />
              ) : (
                <div className="whitespace-pre-wrap">{m.content}</div>
              )}

              {/* 参照根拠バッジ（既存出典＋ライブラリ知見リンク） */}
              {((m.sources && m.sources.length > 0) || (m.librarySources && m.librarySources.length > 0)) && (
                <div className="pt-2 border-t border-zinc-800/80 space-y-1.5 text-[10px] text-zinc-400">
                  {m.librarySources && m.librarySources.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="flex items-center gap-1 font-bold text-emerald-400">
                        <BookOpen className="w-3 h-3" /> 攻略ライブラリ知見:
                      </span>
                      {m.librarySources.map((ls) => {
                        const isYunika = ls.sourceKind === 'yunika' || (ls.sourceUrl || '').includes('note.com/lol_yunika');
                        const isVideo = ls.sourceKind === 'video' || /youtu(\.be|be\.com)/i.test(ls.sourceUrl || '');
                        return (
                          <span
                            key={String(ls.id)}
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
                              isYunika
                                ? 'bg-amber-950/40 border-amber-700/70 text-amber-200'
                                : 'bg-emerald-950/40 border-emerald-800/70 text-emerald-200'
                            }`}
                          >
                            <span className="font-bold opacity-90">
                              {isYunika ? '📘 ゆにか' : '📺 動画'}
                              {ls.publishedLabel ? `(${ls.publishedLabel})` : ''}
                            </span>
                            <a
                              href={ls.libraryUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:underline inline-flex items-center gap-0.5"
                              title="攻略ライブラリでこの記事を開く"
                            >
                              <span>{ls.title}</span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-80" />
                            </a>
                            {ls.sourceUrl && (
                              <a
                                href={ls.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="ml-1 pl-1 border-l border-zinc-700/70 text-rose-300 hover:text-rose-200 hover:underline inline-flex items-center gap-0.5 shrink-0"
                                title={isVideo ? '元動画を開く' : '元記事を開く'}
                              >
                                <PlayCircle className="w-2.5 h-2.5 shrink-0" />
                                <span>{isVideo ? '元動画' : '元記事'}</span>
                              </a>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {m.sources && m.sources.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="flex items-center gap-1 font-bold text-amber-400">
                        <BookOpen className="w-3 h-3" /> 参照根拠:
                      </span>
                      {m.sources.map((s, idx) => (
                        <span
                          key={idx}
                          className="px-1.5 py-0.2 rounded bg-zinc-900 border border-zinc-750 text-zinc-300 font-mono"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div
                className={`text-[9px] font-mono text-right ${
                  m.role === 'user' ? 'text-amber-200/80' : 'text-zinc-500'
                }`}
              >
                {m.timestamp}
              </div>
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex items-start gap-2.5 animate-pulse">
            <div className="w-7 h-7 rounded-xl bg-zinc-800 border border-zinc-700 text-amber-400 flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="p-3 rounded-2xl bg-zinc-950 border border-zinc-800 text-xs text-amber-300 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{getChampionJaName(myChampion)} vs {getChampionJaName(enemyChampion)} の攻略データを照合し、回答を作成中...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* クイック質問候補チップ */}
      <div className="space-y-1.5 pt-1 border-t border-zinc-800/80">
        <span className="text-[10px] font-bold text-zinc-400 flex items-center gap-1">
          <Sparkles className="w-3 h-3 text-amber-400" />
          <span>よくある質問（クリックですぐ質問）:</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {quickQuestions.map((q, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleSend(q)}
              disabled={loading}
              className="px-2.5 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 hover:border-amber-500/60 text-zinc-300 hover:text-white text-[11px] font-medium transition cursor-pointer disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* 質問入力フォーム */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="flex items-center gap-2 pt-1"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`${getChampionJaName(myChampion)} vs ${getChampionJaName(enemyChampion)} (${lane === 'JUNGLE' ? 'JG' : lane}) について質問を入力...`}
          disabled={loading}
          className="flex-1 px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!input.trim() || loading}
          className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-1.5 transition disabled:opacity-40 cursor-pointer shadow-md"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span className="hidden sm:inline">送信</span>
        </button>
      </form>
    </div>
  );
}
