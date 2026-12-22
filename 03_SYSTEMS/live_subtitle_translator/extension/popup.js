// ポップアップUI制御スクリプト
// ユーザーの開始/停止操作を受け付け、tabCaptureのストリームIDを取得してbackgroundへ渡す

const DEFAULT_SETTINGS = {
  wsUrl: "ws://127.0.0.1:8765",
  showOriginal: true,
  fontSize: "medium",
  volume: 100,
};

const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const statusBadge = document.getElementById("statusBadge");
const statusBox = document.getElementById("statusBox");
const wsUrlInput = document.getElementById("wsUrlInput");
const showOriginalCheck = document.getElementById("showOriginalCheck");
const fontSizeSelect = document.getElementById("fontSizeSelect");
const volumeRange = document.getElementById("volumeRange");
const volumeValue = document.getElementById("volumeValue");

function renderState(state) {
  const isRunning = Boolean(state.isRunning);
  const hasError = Boolean(state.lastError);

  startBtn.disabled = isRunning;
  stopBtn.disabled = !isRunning;
  wsUrlInput.disabled = isRunning;

  if (isRunning) {
    statusBadge.textContent = "稼働中";
    statusBadge.className = "badge badge-running";
    statusBox.classList.remove("is-error");
    const targetTitle = state.tabTitle ? `対象: ${state.tabTitle}\n` : "";
    statusBox.textContent = `${targetTitle}${state.statusMessage || "音声を取得して翻訳しています..."}`;
  } else if (hasError) {
    statusBadge.textContent = "エラー";
    statusBadge.className = "badge badge-error";
    statusBox.classList.add("is-error");
    statusBox.textContent = state.lastError;
  } else {
    statusBadge.textContent = "停止中";
    statusBadge.className = "badge badge-idle";
    statusBox.classList.remove("is-error");
    statusBox.textContent =
      state.statusMessage || "YouTube / Twitch の配信タブを開いて「字幕を開始」を押してください。";
  }
}

async function loadInitialState() {
  const stored = await chrome.storage.local.get([
    "wsUrl",
    "showOriginal",
    "fontSize",
    "volume",
    "isRunning",
    "tabId",
    "tabTitle",
    "statusMessage",
    "lastError",
  ]);

  wsUrlInput.value = stored.wsUrl || DEFAULT_SETTINGS.wsUrl;
  showOriginalCheck.checked =
    typeof stored.showOriginal === "boolean" ? stored.showOriginal : DEFAULT_SETTINGS.showOriginal;
  fontSizeSelect.value = stored.fontSize || DEFAULT_SETTINGS.fontSize;
  volumeRange.value = typeof stored.volume === "number" ? stored.volume : DEFAULT_SETTINGS.volume;
  volumeValue.textContent = `${volumeRange.value}%`;

  renderState(stored);
}

async function saveDisplayPreferences() {
  const prefs = {
    wsUrl: wsUrlInput.value.trim() || DEFAULT_SETTINGS.wsUrl,
    showOriginal: showOriginalCheck.checked,
    fontSize: fontSizeSelect.value,
    volume: Number(volumeRange.value),
  };
  await chrome.storage.local.set(prefs);
  chrome.runtime.sendMessage({
    type: "UPDATE_PREFERENCES",
    preferences: prefs,
  }).catch(() => {});
}

function getTabMediaStreamId(tabId) {
  return new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (streamId) => {
      if (chrome.runtime.lastError || !streamId) {
        reject(new Error(chrome.runtime.lastError?.message || "タブ音声の取得権限を得られませんでした。"));
        return;
      }
      resolve(streamId);
    });
  });
}

startBtn.addEventListener("click", async () => {
  startBtn.disabled = true;
  statusBox.classList.remove("is-error");
  statusBox.textContent = "タブ音声キャプチャを初期化しています...";

  try {
    const wsUrl = wsUrlInput.value.trim() || DEFAULT_SETTINGS.wsUrl;
    if (!wsUrl.startsWith("ws://") && !wsUrl.startsWith("wss://")) {
      throw new Error("サーバーURLは ws:// または wss:// で始まる形式で指定してください。");
    }

    await saveDisplayPreferences();

    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!activeTab || !activeTab.id) {
      throw new Error("アクティブなタブが見つかりません。");
    }

    const tabUrl = activeTab.url || "";
    if (
      tabUrl.startsWith("chrome://") ||
      tabUrl.startsWith("edge://") ||
      tabUrl.startsWith("chrome-extension://")
    ) {
      throw new Error("ブラウザの設定画面では音声を取得できません。YouTubeまたはTwitchの配信タブで実行してください。");
    }

    const streamId = await getTabMediaStreamId(activeTab.id);

    const response = await chrome.runtime.sendMessage({
      type: "START_CAPTURE",
      tabId: activeTab.id,
      tabTitle: activeTab.title || "配信タブ",
      streamId,
      wsUrl,
      showOriginal: showOriginalCheck.checked,
      fontSize: fontSizeSelect.value,
      volume: Number(volumeRange.value) / 100,
    });

    if (!response || !response.ok) {
      throw new Error(response?.error || "キャプチャの開始に失敗しました。");
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    await chrome.storage.local.set({
      isRunning: false,
      lastError: errMsg,
      statusMessage: "",
    });
    renderState({ isRunning: false, lastError: errMsg });
  }
});

stopBtn.addEventListener("click", async () => {
  stopBtn.disabled = true;
  statusBox.textContent = "停止しています...";
  await chrome.runtime.sendMessage({ type: "STOP_CAPTURE" }).catch(() => {});
});

wsUrlInput.addEventListener("change", saveDisplayPreferences);
showOriginalCheck.addEventListener("change", saveDisplayPreferences);
fontSizeSelect.addEventListener("change", saveDisplayPreferences);
volumeRange.addEventListener("input", () => {
  volumeValue.textContent = `${volumeRange.value}%`;
  saveDisplayPreferences();
});

chrome.storage.onChanged.addListener(async () => {
  const latest = await chrome.storage.local.get([
    "isRunning",
    "tabId",
    "tabTitle",
    "statusMessage",
    "lastError",
  ]);
  renderState(latest);
});

loadInitialState();
