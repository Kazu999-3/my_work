// Manifest V3 バックグラウンド Service Worker
// ポップアップ・Offscreenドキュメント・配信タブ(Content Script)間の状態管理とメッセージ中継を担う

const OFFSCREEN_DOCUMENT_PATH = "offscreen.html";

let sessionCache = {
  isRunning: false,
  tabId: null,
  tabTitle: "",
  wsUrl: "ws://127.0.0.1:8765",
  showOriginal: true,
  fontSize: "medium",
  volume: 100,
};

async function syncSessionFromStorage() {
  const stored = await chrome.storage.local.get([
    "isRunning",
    "tabId",
    "tabTitle",
    "wsUrl",
    "showOriginal",
    "fontSize",
    "volume",
  ]);
  sessionCache = {
    isRunning: Boolean(stored.isRunning),
    tabId: typeof stored.tabId === "number" ? stored.tabId : null,
    tabTitle: stored.tabTitle || "",
    wsUrl: stored.wsUrl || "ws://127.0.0.1:8765",
    showOriginal: typeof stored.showOriginal === "boolean" ? stored.showOriginal : true,
    fontSize: stored.fontSize || "medium",
    volume: typeof stored.volume === "number" ? stored.volume : 100,
  };
  return sessionCache;
}

async function setBadge(text, color) {
  try {
    await chrome.action.setBadgeText({ text });
    if (text && color) {
      await chrome.action.setBadgeBackgroundColor({ color });
    }
  } catch (_err) {
    // 無視
  }
}

async function ensureOffscreenDocument() {
  if (chrome.runtime.getContexts) {
    const existing = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [chrome.runtime.getURL(OFFSCREEN_DOCUMENT_PATH)],
    });
    if (existing.length > 0) {
      return;
    }
  }

  try {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_DOCUMENT_PATH,
      reasons: ["USER_MEDIA", "AUDIO_PLAYBACK"],
      justification:
        "タブ音声を16kHz PCMに変換してローカル字幕サーバーへ送信し、視聴用音声をスピーカーへパススルー再生するため。",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes("Only a single offscreen")) {
      throw err;
    }
  }
}

async function ensureContentScriptInjected(tabId) {
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { type: "PING_OVERLAY" });
    if (pong && pong.ok) {
      return;
    }
  } catch (_err) {
    // 未注入のため動的に注入する
  }

  await chrome.scripting.insertCSS({
    target: { tabId },
    files: ["overlay.css"],
  });
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"],
  });
}

async function sendToTabSafely(tabId, payload) {
  if (typeof tabId !== "number") {
    return;
  }
  try {
    await chrome.tabs.sendMessage(tabId, payload);
  } catch (_err) {
    // タブ遷移中やクローズ時は無視
  }
}

async function handleStartCapture(message) {
  const { tabId, tabTitle, streamId, wsUrl, showOriginal, fontSize, volume } = message;

  if (sessionCache.isRunning) {
    await handleStopCapture("新しいキャプチャを開始するため既存セッションを終了しました。");
  }

  await ensureContentScriptInjected(tabId);
  await ensureOffscreenDocument();

  sessionCache = {
    isRunning: true,
    tabId,
    tabTitle: tabTitle || "配信タブ",
    wsUrl: wsUrl || "ws://127.0.0.1:8765",
    showOriginal: typeof showOriginal === "boolean" ? showOriginal : true,
    fontSize: fontSize || "medium",
    volume: typeof volume === "number" ? Math.round(volume * 100) : sessionCache.volume,
  };

  await chrome.storage.local.set({
    ...sessionCache,
    statusMessage: "ローカル字幕サーバーへ接続しています...",
    lastError: "",
  });

  await setBadge("ON", "#059669");

  await sendToTabSafely(tabId, {
    type: "OVERLAY_INIT",
    showOriginal: sessionCache.showOriginal,
    fontSize: sessionCache.fontSize,
    statusText: "ローカル字幕サーバーに接続中...",
  });

  const offscreenRes = await chrome.runtime.sendMessage({
    target: "offscreen",
    type: "OFFSCREEN_START",
    streamId,
    wsUrl: sessionCache.wsUrl,
    volume: sessionCache.volume / 100,
  });

  if (!offscreenRes || !offscreenRes.ok) {
    const errMsg =
      offscreenRes?.error ||
      "ローカル字幕サーバーに接続できませんでした。server.py が起動しているか確認してください。";
    await handleCaptureError(errMsg);
    return { ok: false, error: errMsg };
  }

  return { ok: true };
}

async function handleStopCapture(reasonMessage = "字幕を停止しました。") {
  if (sessionCache.tabId === null) {
    await syncSessionFromStorage();
  }
  const prevTabId = sessionCache.tabId;

  try {
    await chrome.runtime.sendMessage({
      target: "offscreen",
      type: "OFFSCREEN_STOP",
    });
  } catch (_err) {
    // Offscreen未起動時は無視
  }

  if (typeof prevTabId === "number") {
    await sendToTabSafely(prevTabId, { type: "OVERLAY_HIDE" });
  }

  sessionCache.isRunning = false;
  sessionCache.tabId = null;

  await chrome.storage.local.set({
    isRunning: false,
    tabId: null,
    statusMessage: reasonMessage,
    lastError: "",
  });
  await setBadge("", "#334155");

  return { ok: true };
}

async function handleCaptureError(errorMessage) {
  if (sessionCache.tabId === null) {
    await syncSessionFromStorage();
  }
  const prevTabId = sessionCache.tabId;

  try {
    await chrome.runtime.sendMessage({
      target: "offscreen",
      type: "OFFSCREEN_STOP",
    });
  } catch (_err) {
    // 無視
  }

  if (typeof prevTabId === "number") {
    await sendToTabSafely(prevTabId, {
      type: "OVERLAY_STATUS",
      isError: true,
      statusText: errorMessage,
    });
  }

  sessionCache.isRunning = false;
  sessionCache.tabId = null;

  await chrome.storage.local.set({
    isRunning: false,
    tabId: null,
    statusMessage: "",
    lastError: errorMessage,
  });
  await setBadge("ERR", "#dc2626");
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target === "offscreen") {
    return false;
  }

  if (message.type === "START_CAPTURE") {
    handleStartCapture(message)
      .then((res) => sendResponse(res))
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        handleCaptureError(msg).finally(() => sendResponse({ ok: false, error: msg }));
      });
    return true;
  }

  if (message.type === "STOP_CAPTURE") {
    handleStopCapture()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === "UPDATE_PREFERENCES") {
    const prefs = message.preferences || {};
    if (typeof prefs.showOriginal === "boolean") {
      sessionCache.showOriginal = prefs.showOriginal;
    }
    if (prefs.fontSize) {
      sessionCache.fontSize = prefs.fontSize;
    }
    if (prefs.wsUrl) {
      sessionCache.wsUrl = prefs.wsUrl;
    }
    if (typeof prefs.volume === "number") {
      sessionCache.volume = prefs.volume;
    }
    (async () => {
      if (sessionCache.tabId === null) {
        await syncSessionFromStorage();
      }
      if (sessionCache.isRunning) {
        chrome.runtime.sendMessage({
          target: "offscreen",
          type: "OFFSCREEN_SET_VOLUME",
          volume: sessionCache.volume / 100,
        }).catch(() => {});
      }
      if (sessionCache.isRunning && typeof sessionCache.tabId === "number") {
        await sendToTabSafely(sessionCache.tabId, {
          type: "OVERLAY_PREFERENCES",
          showOriginal: sessionCache.showOriginal,
          fontSize: sessionCache.fontSize,
        });
      }
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message.type === "YT_CAPTION_TEXT") {
    if (sessionCache.isRunning && typeof message.text === "string" && message.text.trim()) {
      chrome.runtime.sendMessage({
        target: "offscreen",
        type: "OFFSCREEN_TRANSLATE_TEXT",
        text: message.text.trim(),
        source: "youtube_caption",
      }).catch(() => {});
    }
    return false;
  }

  if (message.type === "OFFSCREEN_SUBTITLE") {
    (async () => {
      if (!sessionCache.isRunning || sessionCache.tabId === null) {
        await syncSessionFromStorage();
      }
      if (!sessionCache.isRunning || typeof sessionCache.tabId !== "number") {
        return;
      }
      const sub = message.payload || {};
      await sendToTabSafely(sessionCache.tabId, {
        type: "OVERLAY_SUBTITLE",
        original: sub.original || "",
        translated: sub.translated || "",
        latencyMs: sub.latency_ms || 0,
        showOriginal: sessionCache.showOriginal,
        fontSize: sessionCache.fontSize,
      });

      const latencyLabel = sub.latency_ms ? ` (処理 ${sub.latency_ms}ms)` : "";
      await chrome.storage.local.set({
        statusMessage: `翻訳稼働中${latencyLabel}: ${sub.translated || ""}`,
      });
    })();
    return false;
  }

  if (message.type === "OFFSCREEN_STATUS") {
    (async () => {
      if (sessionCache.tabId === null) {
        await syncSessionFromStorage();
      }
      const text = message.statusMessage || "ローカル字幕サーバー接続済み（発話待機中）";
      await chrome.storage.local.set({
        statusMessage: text,
        lastError: "",
      });
      if (typeof sessionCache.tabId === "number") {
        await sendToTabSafely(sessionCache.tabId, {
          type: "OVERLAY_STATUS",
          isError: false,
          statusText: text,
        });
      }
    })();
    return false;
  }

  if (message.type === "OFFSCREEN_ERROR") {
    handleCaptureError(
      message.error || "ローカル字幕サーバーとの通信が切断されました。"
    );
    return false;
  }

  return false;
});

// キャプチャ対象タブが閉じられた場合は自動的にリソースを解放する
chrome.tabs.onRemoved.addListener(async (closedTabId) => {
  if (sessionCache.tabId === null) {
    await syncSessionFromStorage();
  }
  if (sessionCache.isRunning && sessionCache.tabId === closedTabId) {
    await handleStopCapture("配信タブが閉じられたため字幕を停止しました。");
  }
});
