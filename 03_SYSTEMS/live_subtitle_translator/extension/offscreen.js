// Offscreenドキュメント音声取得＆WebSocket送信クライアント
// 1. tabCapture streamId からタブ音声 MediaStream を取得
// 2. 視聴者の音声が消えないよう AudioContext.destination へ原音質でパススルー出力
// 3. AudioWorklet で 16kHz モノラル Int16 PCM に変換し WebSocket で server.py へ送信

let activeStream = null;
let audioContext = null;
let sourceNode = null;
let passthroughGainNode = null;
let passthroughVolume = 1;
let workletNode = null;
let websocket = null;
let intentionalStop = false;

async function cleanupResources() {
  intentionalStop = true;

  if (workletNode) {
    try {
      workletNode.port.onmessage = null;
      workletNode.disconnect();
    } catch (_err) {
      // 無視
    }
    workletNode = null;
  }

  if (passthroughGainNode) {
    try { passthroughGainNode.disconnect(); } catch (_err) {}
    passthroughGainNode = null;
  }
  if (sourceNode) {
    try {
      sourceNode.disconnect();
    } catch (_err) {
      // 無視
    }
    sourceNode = null;
  }

  if (audioContext) {
    try {
      await audioContext.close();
    } catch (_err) {
      // 無視
    }
    audioContext = null;
  }

  if (activeStream) {
    for (const track of activeStream.getTracks()) {
      try {
        track.stop();
      } catch (_err) {
        // 無視
      }
    }
    activeStream = null;
  }

  if (websocket) {
    try {
      if (websocket.readyState === WebSocket.OPEN) {
        websocket.send(JSON.stringify({ type: "flush" }));
      }
      websocket.close(1000, "Client stopped");
    } catch (_err) {
      // 無視
    }
    websocket = null;
  }
}

function connectWebSocket(wsUrl) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let ws;
    try {
      ws = new WebSocket(wsUrl);
    } catch (err) {
      reject(new Error(`WebSocket URLが不正です (${wsUrl}): ${err.message || err}`));
      return;
    }

    ws.binaryType = "arraybuffer";

    const connectTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          ws.close();
        } catch (_err) {
          // 無視
        }
        reject(
          new Error(
            `ローカルサーバー (${wsUrl}) への接続がタイムアウトしました。server.py を起動してから再度お試しください。`
          )
        );
      }
    }, 5000);

    ws.onopen = () => {
      clearTimeout(connectTimer);
      settled = true;
      ws.send(
        JSON.stringify({
          type: "config",
          sample_rate: 16000,
          format: "pcm_s16le",
        })
      );
      resolve(ws);
    };

    ws.onmessage = (event) => {
      if (typeof event.data !== "string") {
        return;
      }
      try {
        const data = JSON.parse(event.data);
        if (data.type === "subtitle") {
          chrome.runtime.sendMessage({
            type: "OFFSCREEN_SUBTITLE",
            payload: data,
          }).catch(() => {});
        } else if (data.type === "status") {
          if (data.status === "ready") {
            const modelInfo = data.model_size ? ` [Whisper: ${data.model_size}]` : "";
            chrome.runtime.sendMessage({
              type: "OFFSCREEN_STATUS",
              statusMessage: `サーバー接続完了${modelInfo} - 英語音声を待機中...`,
            }).catch(() => {});
          }
        } else if (data.type === "error") {
          chrome.runtime.sendMessage({
            type: "OFFSCREEN_ERROR",
            error: data.message || "サーバー側でエラーが発生しました。",
          }).catch(() => {});
        }
      } catch (_err) {
        // JSON以外のメッセージは無視
      }
    };

    ws.onerror = () => {
      clearTimeout(connectTimer);
      if (!settled) {
        settled = true;
        reject(
          new Error(
            `ローカル字幕サーバー (${wsUrl}) に接続できません。先に python server.py を起動してください。`
          )
        );
      }
    };

    ws.onclose = () => {
      clearTimeout(connectTimer);
      if (!settled) {
        settled = true;
        reject(
          new Error(
            `ローカル字幕サーバー (${wsUrl}) への接続が閉じられました。server.py の起動状態を確認してください。`
          )
        );
        return;
      }
      if (!intentionalStop) {
        cleanupResources().finally(() => {
          chrome.runtime.sendMessage({
            type: "OFFSCREEN_ERROR",
            error: "ローカル字幕サーバーとの接続が切断されました。",
          }).catch(() => {});
        });
      }
    };
  });
}

async function startCapturePipeline(streamId, wsUrl, volume) {
  if (typeof volume === "number") passthroughVolume = Math.min(1, Math.max(0, volume));
  await cleanupResources();
  intentionalStop = false;

  try {
    // 先にWebSocket疎通を確認し、サーバー未起動時にタブ音声がミュートされる事故を防ぐ
    websocket = await connectWebSocket(wsUrl);

    activeStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: streamId,
        },
      },
      video: false,
    });

    audioContext = new AudioContext();
    if (audioContext.state === "suspended") {
      await audioContext.resume();
    }

    sourceNode = audioContext.createMediaStreamSource(activeStream);
    // 原音パススルーは字幕取得（worklet側）と別系統。音量0でも字幕取得は止まらない
    passthroughGainNode = audioContext.createGain();
    passthroughGainNode.gain.value = passthroughVolume;
    sourceNode.connect(passthroughGainNode);
    passthroughGainNode.connect(audioContext.destination);

    await audioContext.audioWorklet.addModule(chrome.runtime.getURL("pcm-processor.js"));
    workletNode = new AudioWorkletNode(audioContext, "pcm-16k-downsampler");

    workletNode.port.onmessage = (event) => {
      if (websocket && websocket.readyState === WebSocket.OPEN && event.data) {
        websocket.send(event.data);
      }
    };

    sourceNode.connect(workletNode);
  } catch (err) {
    await cleanupResources();
    throw err;
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target !== "offscreen") {
    return false;
  }

  if (message.type === "OFFSCREEN_START") {
    startCapturePipeline(message.streamId, message.wsUrl, message.volume)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        sendResponse({ ok: false, error: msg });
      });
    return true;
  }

  if (message.type === "OFFSCREEN_TRANSLATE_TEXT") {
    if (websocket && websocket.readyState === WebSocket.OPEN && message.text) {
      websocket.send(
        JSON.stringify({
          type: "translate_text",
          text: message.text,
          source: message.source || "youtube_caption",
        })
      );
    }
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === "OFFSCREEN_SET_VOLUME") {
    if (typeof message.volume === "number") {
      passthroughVolume = Math.min(1, Math.max(0, message.volume));
      if (passthroughGainNode && audioContext) {
        passthroughGainNode.gain.setTargetAtTime(passthroughVolume, audioContext.currentTime, 0.03);
      }
    }
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === "OFFSCREEN_STOP") {
    cleanupResources()
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  return false;
});
