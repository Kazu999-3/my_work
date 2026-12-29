// YouTube / Twitch 動画プレイヤー上への日本語字幕オーバーレイ描画スクリプト
// 通常表示・シアターモード・フルスクリーン表示すべてに自動追従する

(() => {
  if (window.__lolLiveSubtitleOverlayLoaded) {
    return;
  }
  window.__lolLiveSubtitleOverlayLoaded = true;

  const AUTO_HIDE_MS = 7500;
  let hideTimer = null;
  let sessionActive = false;
  let ytCaptionObserver = null;
  let ytCaptionPollTimer = null;
  let ytCaptionDebounceTimer = null;
  let lastSentYtCaption = "";
  let currentPrefs = {
    showOriginal: true,
    fontSize: "medium",
  };

  function isLikelyEnglishCaption(text) {
    if (!text || text.length < 2) return false;
    // すでに日本語字幕が出ている場合は送らない
    if (/[\u3040-\u309f\u30a0-\u30ff]/.test(text)) return false;
    return /[A-Za-z]{2,}/.test(text);
  }

  function readCurrentYouTubeCaptionText() {
    const segments = document.querySelectorAll(".ytp-caption-segment");
    if (!segments || segments.length === 0) return "";
    const parts = [];
    for (const seg of segments) {
      const t = (seg.textContent || "").replace(/\s+/g, " ").trim();
      if (t) parts.push(t);
    }
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }

  function emitYouTubeCaptionIfChanged() {
    if (!sessionActive) return;
    if (!location.hostname.includes("youtube.com")) return;
    const text = readCurrentYouTubeCaptionText();
    if (!isLikelyEnglishCaption(text)) return;
    if (text === lastSentYtCaption) return;

    if (ytCaptionDebounceTimer) {
      clearTimeout(ytCaptionDebounceTimer);
    }
    // 220ms デバウンスで1文字ずつの途中更新をまとめて送信
    ytCaptionDebounceTimer = setTimeout(() => {
      const latest = readCurrentYouTubeCaptionText();
      if (!isLikelyEnglishCaption(latest) || latest === lastSentYtCaption) return;
      lastSentYtCaption = latest;
      chrome.runtime.sendMessage({
        type: "YT_CAPTION_TEXT",
        text: latest,
      }).catch(() => {});
    }, 220);
  }

  function startYouTubeCaptionWatcher() {
    if (!location.hostname.includes("youtube.com")) return;
    stopYouTubeCaptionWatcher();
    lastSentYtCaption = "";

    const target =
      document.getElementById("movie_player") ||
      document.querySelector(".html5-video-player") ||
      document.body;
    if (target) {
      ytCaptionObserver = new MutationObserver(() => {
        emitYouTubeCaptionIfChanged();
      });
      ytCaptionObserver.observe(target, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
    ytCaptionPollTimer = setInterval(emitYouTubeCaptionIfChanged, 500);
    emitYouTubeCaptionIfChanged();
  }

  function stopYouTubeCaptionWatcher() {
    if (ytCaptionObserver) {
      ytCaptionObserver.disconnect();
      ytCaptionObserver = null;
    }
    if (ytCaptionPollTimer) {
      clearInterval(ytCaptionPollTimer);
      ytCaptionPollTimer = null;
    }
    if (ytCaptionDebounceTimer) {
      clearTimeout(ytCaptionDebounceTimer);
      ytCaptionDebounceTimer = null;
    }
    lastSentYtCaption = "";
  }

  const rootEl = document.createElement("div");
  rootEl.id = "lol-live-subtitle-overlay-root";
  rootEl.className = "lol-sub-hidden lol-sub-size-medium";

  const boxEl = document.createElement("div");
  boxEl.className = "lol-sub-box";

  const origEl = document.createElement("div");
  origEl.className = "lol-sub-original";

  const transEl = document.createElement("div");
  transEl.className = "lol-sub-translated";

  boxEl.appendChild(origEl);
  boxEl.appendChild(transEl);
  rootEl.appendChild(boxEl);

  function findBestHostContainer() {
    // フルスクリーン中はフルスクリーン要素の内部に配置しないとブラウザ仕様で非表示になる
    if (document.fullscreenElement) {
      return { container: document.fullscreenElement, isPlayerScoped: true };
    }

    // YouTube メインプレイヤー
    const ytPlayer =
      document.getElementById("movie_player") ||
      document.querySelector(".html5-video-player");
    if (ytPlayer) {
      return { container: ytPlayer, isPlayerScoped: true };
    }

    // Twitch メインプレイヤー
    const twitchPlayer =
      document.querySelector('[data-a-target="video-player"]') ||
      document.querySelector(".video-player__container");
    if (twitchPlayer) {
      return { container: twitchPlayer, isPlayerScoped: true };
    }

    // 汎用 <video> の親コンテナ
    const video = document.querySelector("video");
    if (video && video.parentElement) {
      const parentStyle = window.getComputedStyle(video.parentElement);
      if (parentStyle.position !== "static") {
        return { container: video.parentElement, isPlayerScoped: true };
      }
    }

    return { container: document.body, isPlayerScoped: false };
  }

  function ensureMounted() {
    const { container, isPlayerScoped } = findBestHostContainer();
    if (!container) {
      return;
    }
    rootEl.classList.toggle("lol-sub-viewport-fixed", !isPlayerScoped);
    if (rootEl.parentElement !== container) {
      container.appendChild(rootEl);
    }
  }

  function applyPreferences(prefs) {
    if (typeof prefs.showOriginal === "boolean") {
      currentPrefs.showOriginal = prefs.showOriginal;
    }
    if (prefs.fontSize) {
      currentPrefs.fontSize = prefs.fontSize;
    }

    rootEl.classList.remove("lol-sub-size-small", "lol-sub-size-medium", "lol-sub-size-large");
    rootEl.classList.add(`lol-sub-size-${currentPrefs.fontSize}`);
    origEl.style.display = currentPrefs.showOriginal && origEl.textContent ? "block" : "none";
  }

  function scheduleAutoHide(ms = AUTO_HIDE_MS) {
    if (hideTimer) {
      clearTimeout(hideTimer);
    }
    hideTimer = setTimeout(() => {
      rootEl.classList.add("lol-sub-hidden");
    }, ms);
  }

  function showSubtitle(original, translated) {
    ensureMounted();
    boxEl.classList.remove("lol-sub-is-error");

    origEl.textContent = original || "";
    origEl.style.display = currentPrefs.showOriginal && original ? "block" : "none";

    transEl.textContent = translated || "";
    rootEl.classList.remove("lol-sub-hidden");
    scheduleAutoHide(AUTO_HIDE_MS);
  }

  function showStatus(statusText, isError = false) {
    ensureMounted();
    boxEl.classList.toggle("lol-sub-is-error", Boolean(isError));
    origEl.textContent = "";
    origEl.style.display = "none";
    transEl.textContent = statusText || "";
    rootEl.classList.remove("lol-sub-hidden");
    scheduleAutoHide(isError ? 8000 : 4000);
  }

  function hideOverlay() {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    rootEl.classList.add("lol-sub-hidden");
  }

  document.addEventListener("fullscreenchange", () => {
    ensureMounted();
  });

  window.addEventListener("yt-navigate-finish", () => {
    ensureMounted();
    if (sessionActive) {
      startYouTubeCaptionWatcher();
    }
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message) {
      return false;
    }

    if (message.type === "PING_OVERLAY") {
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === "OVERLAY_INIT") {
      sessionActive = true;
      applyPreferences(message);
      startYouTubeCaptionWatcher();
      showStatus(message.statusText || "ローカル字幕を開始しました", false);
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === "OVERLAY_PREFERENCES") {
      applyPreferences(message);
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === "OVERLAY_SUBTITLE") {
      applyPreferences(message);
      showSubtitle(message.original, message.translated);
      return false;
    }

    if (message.type === "OVERLAY_STATUS") {
      showStatus(message.statusText, message.isError);
      return false;
    }

    if (message.type === "OVERLAY_HIDE") {
      sessionActive = false;
      stopYouTubeCaptionWatcher();
      hideOverlay();
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
})();
