// Gemini API 呼び出しヘルパー（上から順に試す自動フォールバック）
//
// 2027-01-01 実測:
// - gemini-3.8-flash / gemini-3.7-flash / gemini-3.5-flash-lite が 200 OK で安定稼働中。
// - gemini-3.5-flash は内部で 3.6-flash にマップされ無料枠日次20回制限(429)にかかりやすいため後順位。
const FALLBACK_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash',
  'gemini-flash-latest',
];

export interface GeminiOptions {
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
  timeoutMs?: number;
  enableSearch?: boolean; // Google Search Grounding (Web検索連動)
}

export function formatGeminiError(status: number, errText: string): string {
  if (status === 429) {
    // 1. "Please retry in 2h48m17.77s" などの正規表現抽出
    const retryMatch = errText.match(/Please retry in\s+((?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?)/i);
    let waitTimeStr = '';

    if (retryMatch) {
      const hours = retryMatch[2] ? `${retryMatch[2]}時間` : '';
      const mins = retryMatch[3] ? `${retryMatch[3]}分` : '';
      const secs = retryMatch[4] ? `${Math.round(parseFloat(retryMatch[4]))}秒` : '';
      waitTimeStr = `${hours}${mins}${hours ? '' : secs}` || 'しばらくの間';
    } else {
      // details 内の retryDelay (例: "10097s")
      const delayMatch = errText.match(/"retryDelay":\s*"(\d+)(?:\.\d+)?s"/);
      if (delayMatch) {
        const totalSecs = parseInt(delayMatch[1], 10);
        const h = Math.floor(totalSecs / 3600);
        const m = Math.floor((totalSecs % 3600) / 60);
        waitTimeStr = h > 0 ? `${h}時間${m}分` : `${m}分`;
      }
    }

    const isFreeTierLimit = /limit:\s*20|Free Tier|per day limit/i.test(errText);

    if (waitTimeStr) {
      return `⏳ Gemini APIの${isFreeTierLimit ? '1日上限（無料枠: 20回）' : '利用制限'}に達しました。あと【約${waitTimeStr}】後に再開できます。（※お急ぎの場合は「直接統合」で承認するか、時間をおいてお試しください）`;
    }
    return `⏳ Gemini APIの利用上限（429）に達しました。しばらく時間をおいてから再試行するか、「直接統合」で承認してください。`;
  }

  if (status === 503) {
    return '⚠️ Gemini APIのサーバーが一時的に混雑しています（503）。少し待ってから再試行してください。';
  }

  return `Gemini API エラー (${status}): ${errText.slice(0, 180)}`;
}

export async function callGemini(prompt: string, options: GeminiOptions = {}): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY_FREE;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY が設定されていません。');
  }

  const models = options.model ? [options.model, ...FALLBACK_MODELS] : FALLBACK_MODELS;
  let lastError: any = null;

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const body: any = {
        contents: [
          {
            parts: [{ text: prompt }]
          }
        ],
        generationConfig: {
          temperature: options.temperature ?? 0.2,
          maxOutputTokens: options.maxOutputTokens ?? 4096,
        }
      };

      if (options.responseMimeType) {
        body.generationConfig.responseMimeType = options.responseMimeType;
      }

      // Google Search Grounding の有効化
      if (options.enableSearch) {
        body.tools = [{ googleSearch: {} }];
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(options.timeoutMs ?? 60000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.warn(`[Gemini ${model}] エラー status: ${res.status}`, errText);
        lastError = new Error(formatGeminiError(res.status, errText));
        continue;
      }

      const data = await res.json();
      const candidate = data.candidates?.[0];
      // 返事は複数の part に分かれて届くことがある。最初の part だけを読むと途中で切れるため、
      // 考え中のメモ（thought）以外をつなげて読む（2026-10-20。04 のソロQ振り返りが途中で切れていた）
      const text = (candidate?.content?.parts || [])
        .filter((p: any) => typeof p?.text === 'string' && !p.thought)
        .map((p: any) => p.text)
        .join('');
      if (candidate?.finishReason && candidate.finishReason !== 'STOP') {
        console.warn(`[Gemini ${model}] 生成が途中で止まりました (finishReason=${candidate.finishReason}, ${text.length}文字)`);
      }
      if (text) {
        return text;
      }
    } catch (e: any) {
      console.warn(`[Gemini ${model}] 呼び出し失敗:`, e.message);
      lastError = e;
    }
  }

  // 全Geminiモデルが失敗した場合のローカル Ollama (OpenAI互換) フォールバック
  const ollamaUrl = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
  const ollamaModel = process.env.OLLAMA_MODEL || 'qwen2.5:7b';
  try {
    const res = await fetch(`${ollamaUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ollamaModel,
        messages: [{ role: 'user', content: prompt }],
        temperature: options.temperature ?? 0.2,
        ...(options.responseMimeType === 'application/json' ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 60000),
    });
    if (res.ok) {
      const data = await res.json();
      const content = data.choices?.[0]?.message?.content;
      if (content) {
        console.info(`[Ollama ${ollamaModel}] ローカルLLMフォールバックに成功しました`);
        return content;
      }
    }
  } catch (_e) {
    // Ollamaが未起動またはエラーの場合はスルーして、本来のlastErrorを投げる
  }

  throw lastError || new Error('全Geminiモデルの呼び出しに失敗しました。');
}

export interface GeminiDetailedResponse {
  text: string;
  searchChunks: Array<{ uri: string; title: string }>;
  webSearchQueries: string[];
}

export async function callGeminiDetailed(prompt: string, options: GeminiOptions = {}): Promise<GeminiDetailedResponse> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY_FREE;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY が設定されていません。');
  }

  const models = options.model ? [options.model, ...FALLBACK_MODELS] : FALLBACK_MODELS;
  let lastError: any = null;

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const body: any = {
        contents: [
          {
            parts: [{ text: prompt }]
          }
        ],
        generationConfig: {
          temperature: options.temperature ?? 0.2,
          maxOutputTokens: options.maxOutputTokens ?? 4096,
        }
      };

      if (options.responseMimeType) {
        body.generationConfig.responseMimeType = options.responseMimeType;
      }

      if (options.enableSearch) {
        body.tools = [{ googleSearch: {} }];
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(options.timeoutMs ?? 60000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.warn(`[Gemini ${model}] エラー status: ${res.status}`, errText);
        lastError = new Error(formatGeminiError(res.status, errText));
        continue;
      }

      const data = await res.json();
      const candidate = data.candidates?.[0];
      const text = (candidate?.content?.parts || [])
        .filter((p: any) => typeof p?.text === 'string' && !p.thought)
        .map((p: any) => p.text)
        .join('');

      const searchChunks: Array<{ uri: string; title: string }> = [];
      const rawChunks = candidate?.groundingMetadata?.groundingChunks || [];
      for (const chunk of rawChunks) {
        if (chunk?.web?.uri) {
          searchChunks.push({
            uri: String(chunk.web.uri),
            title: String(chunk.web.title || ''),
          });
        }
      }

      const webSearchQueries: string[] = candidate?.groundingMetadata?.webSearchQueries || [];

      if (text) {
        return { text, searchChunks, webSearchQueries };
      }
    } catch (e: any) {
      console.warn(`[Gemini ${model}] 呼び出し失敗:`, e.message);
      lastError = e;
    }
  }

  // 全Geminiモデルが失敗した場合のローカル Ollama (OpenAI互換) フォールバック
  const ollamaUrl = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
  const ollamaModel = process.env.OLLAMA_MODEL || 'qwen2.5:7b';
  try {
    const res = await fetch(`${ollamaUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: ollamaModel,
        messages: [{ role: 'user', content: prompt }],
        temperature: options.temperature ?? 0.2,
        ...(options.responseMimeType === 'application/json' ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 60000),
    });
    if (res.ok) {
      const data = await res.json();
      const content = data.choices?.[0]?.message?.content;
      if (content) {
        console.info(`[Ollama ${ollamaModel}] ローカルLLMフォールバックに成功しました`);
        return content;
      }
    }
  } catch (_e) {
    // Ollamaが未起動またはエラーの場合はスルーして、本来のlastErrorを投げる
  }

  throw lastError || new Error('全Geminiモデルの呼び出しに失敗しました。');
}

export async function callGeminiWithRetry(prompt: string, options: GeminiOptions = {}): Promise<string> {
  return callGemini(prompt, options);
}

/**
 * Google Gemini File API にメディア（動画、音声等）をアップロードし、ACTIVE状態になるのを待ってURIを返す
 */
export async function uploadToGeminiFileApi(
  buffer: Buffer,
  mimeType: string,
  displayName = 'upload_media'
): Promise<{ uri: string; name: string }> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY_FREE;
  if (!apiKey) throw new Error('GEMINI_API_KEY が未設定です');

  // 1. Resumable Upload 開始
  const initRes = await fetch(`https://generativelanguage.googleapis.com/upload/v1beta/files?key=${apiKey}`, {
    method: 'POST',
    headers: {
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': buffer.length.toString(),
      'X-Goog-Upload-Header-Content-Type': mimeType,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: displayName } }),
  });

  const uploadUrl = initRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error(`File API アップロードURL取得失敗: ${initRes.status}`);
  }

  // 2. バイト転送
  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': buffer.length.toString(),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: new Uint8Array(buffer),
  });

  const uploadData = await uploadRes.json();
  const fileName = uploadData.file?.name;
  const fileUri = uploadData.file?.uri;
  if (!fileName || !fileUri) {
    throw new Error(`File API アップロード応答不正: ${JSON.stringify(uploadData)}`);
  }

  // 3. 処理完了待ち (動画の場合 PROCESSING になる)
  let state = uploadData.file.state;
  let attempts = 0;
  while (state === 'PROCESSING' && attempts < 15) {
    await new Promise((r) => setTimeout(r, 2000));
    attempts++;
    const checkRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/${fileName}?key=${apiKey}`);
    if (checkRes.ok) {
      const checkData = await checkRes.json();
      state = checkData.state;
    }
  }

  if (state !== 'ACTIVE') {
    throw new Error(`File API 処理タイムアウトまたは失敗 (state=${state})`);
  }

  return { uri: fileUri, name: fileName };
}

/**
 * アップロード済みメディアファイル (File API URI) を含むマルチモーダルプロンプトで Gemini を呼び出す
 */
export async function callGeminiWithMedia(
  fileUri: string,
  mimeType: string,
  prompt: string,
  options: GeminiOptions = {}
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY_FREE;
  if (!apiKey) throw new Error('GEMINI_API_KEY が未設定です');

  const models = options.model ? [options.model] : FALLBACK_MODELS;
  let lastError: Error | null = null;

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const body: any = {
        contents: [
          {
            parts: [
              { file_data: { mime_type: mimeType, file_uri: fileUri } },
              { text: prompt },
            ],
          },
        ],
        generationConfig: {
          temperature: options.temperature ?? 0.2,
          maxOutputTokens: options.maxOutputTokens ?? 4096,
          ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
        },
      };

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(options.timeoutMs ?? 60000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.warn(`[Gemini Media ${model}] エラー status: ${res.status}`, errText);
        lastError = new Error(formatGeminiError(res.status, errText));
        continue;
      }

      const data = await res.json();
      const text = (data.candidates?.[0]?.content?.parts || [])
        .filter((p: any) => typeof p?.text === 'string' && !p.thought)
        .map((p: any) => p.text)
        .join('');

      if (text) return text;
    } catch (e: any) {
      console.warn(`[Gemini Media ${model}] 呼び出し失敗:`, e.message);
      lastError = e;
    }
  }

  throw lastError || new Error('全Geminiモデルでのメディア解析に失敗しました');
}

