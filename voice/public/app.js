import { Microphone } from "./microphone.js";

const inputEl = document.querySelector("#input");
const sendBtn = document.querySelector("#sendBtn");
const voiceBtn = document.querySelector("#voiceBtn");
const stopBtn = document.querySelector("#stopBtn");
const statusEl = document.querySelector("#status");
const chatEl = document.querySelector("#chat");
const voiceSelect = document.querySelector("#voiceSelect");
const micSelect = document.querySelector("#microphone");
const level = document.querySelector("#level");
const openInEdge = document.querySelector("#openInEdge");
openInEdge.href = `microsoft-edge:${location.href}`;

let phase = "idle";
let microphone = null;
let request = null;
let utterance = null;
let quietHint;
let idleTimeout;
let maxDuration;
let history = [];
let configured = false;
let preferredMic = "";

function setStatus(text) {
  statusEl.textContent = `状态：${text}`;
}

function setPhase(next, message) {
  phase = next;
  openInEdge.hidden = true;
  const idle = next === "idle" || next === "speaking";
  voiceBtn.disabled = !idle && next !== "listening";
  voiceBtn.textContent = next === "listening" ? "完成转写" : "开始说话";
  stopBtn.disabled = next === "idle" || next === "thinking";
  stopBtn.textContent = next === "speaking" ? "停止朗读" : "取消录音";
  sendBtn.disabled = !idle || !configured;
  micSelect.disabled = !idle && next !== "listening";
  setStatus(message);
}

function clearListeningTimers() {
  clearTimeout(quietHint);
  clearTimeout(idleTimeout);
  clearTimeout(maxDuration);
}

function releaseTurn() {
  clearListeningTimers();
  const previous = microphone;
  microphone = null;
  previous?.close();
  request?.abort();
  request = null;
  utterance = null;
  window.speechSynthesis?.cancel();
  level.value = 0;
}

function cancelTurn(message) {
  releaseTurn();
  setPhase("idle", message);
}

function addMessage(role, content) {
  const div = document.createElement("div");
  div.className = `message ${role}`;
  div.textContent = `${role === "user" ? "你" : "助手"}：${content}`;
  chatEl.appendChild(div);
  chatEl.scrollTop = chatEl.scrollHeight;
}

async function post(url, body, type, signal) {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": type }, body, signal });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `请求失败（${response.status}）`);
  return data;
}

async function sendMessage(text) {
  if (!configured || (phase !== "idle" && phase !== "speaking")) return;
  const message = text.trim();
  if (!message) {
    setStatus("请输入内容或点「开始说话」");
    return;
  }
  releaseTurn();
  const controller = new AbortController();
  request = controller;
  addMessage("user", message);
  inputEl.value = "";
  setPhase("thinking", "模型正在思考…");
  try {
    const data = await post(
      "/api/chat",
      JSON.stringify({ message, history }),
      "application/json",
      controller.signal,
    );
    if (controller !== request) return;
    if (!data.reply) throw new Error("模型还没有返回文字，请再试一次。");
    history.push({ role: "user", content: message }, { role: "assistant", content: data.reply });
    history = history.slice(-10);
    addMessage("assistant", data.reply);
    request = null;
    speak(data.reply);
  } catch (error) {
    if (controller !== request) return;
    request = null;
    if (!inputEl.value) inputEl.value = message;
    setPhase("idle", `消息未发送成功。${error.message}`);
  }
}

function speak(text) {
  if (!window.speechSynthesis) {
    setPhase("idle", "回答已显示，可以继续说话");
    return;
  }
  const chosen = speechSynthesis
    .getVoices()
    .find((v) => v.localService && v.voiceURI === voiceSelect.value);
  if (!chosen) {
    setPhase("idle", "回答已显示");
    return;
  }
  const voice = new SpeechSynthesisUtterance(text);
  voice.lang = "zh-CN";
  voice.voice = chosen;
  voice.rate = 0.95;
  voice.pitch = 1.05;
  utterance = voice;
  const done = () => {
    if (utterance !== voice) return;
    utterance = null;
    setPhase("idle", "回答已显示，可以继续说话");
  };
  voice.onend = done;
  voice.onerror = done;
  setPhase("speaking", "回答已显示，正在朗读");
  speechSynthesis.speak(voice);
}

async function refreshMicrophones() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs = devices.filter(
      (d) =>
        d.kind === "audioinput" &&
        d.deviceId &&
        d.deviceId !== "default" &&
        d.deviceId !== "communications",
    );
    const defaultInput = devices.find((d) => d.kind === "audioinput" && d.deviceId === "default");
    micSelect.replaceChildren(new Option(defaultInput?.label || "系统默认麦克风", ""));
    inputs.forEach((d, i) => micSelect.add(new Option(d.label || `麦克风 ${i + 1}`, d.deviceId)));
    const selected = microphone ? microphone.deviceId : preferredMic;
    if (inputs.some((d) => d.deviceId === selected)) micSelect.value = selected;
  } catch {
    // Asking for the default device still works before enumeration is permitted.
  }
}

function recordingError(error) {
  switch (error.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "浏览器未允许麦克风。请在地址栏的网站权限中允许麦克风，再点「开始说话」。内置浏览器无法授权时，可用 Edge 打开此地址。";
    case "NotFoundError":
    case "OverconstrainedError":
      return "找不到所选麦克风，请连接设备或改选「系统默认麦克风」。";
    case "NotReadableError":
    case "AbortError":
      return "麦克风无法读取，请检查设备连接或关闭独占麦克风的程序后重试。";
    default:
      return error.message || "无法启动录音，请重新选择麦克风。";
  }
}

async function startVoice() {
  if (phase !== "idle" && phase !== "speaking") return;
  releaseTurn();
  let announcedSound = false;
  const mic = new Microphone({
    onLevel(rms, heard) {
      if (microphone !== mic || phase !== "listening") return;
      const decibels = 20 * Math.log10(Math.max(rms, 0.0001));
      level.value = Math.max(0, Math.min(100, (decibels + 66) * 1.65));
      if (heard && !announcedSound) {
        announcedSound = true;
        setStatus("已听到声音，停顿 3 秒或点「完成转写」");
      }
    },
    onPhraseEnd() {
      if (microphone === mic) void finishVoice(true);
    },
    onInterrupted(message) {
      if (microphone === mic) cancelTurn(message);
    },
  });
  microphone = mic;
  setPhase("requesting", "正在打开麦克风，如有提示请允许使用");
  try {
    const label = await mic.start(micSelect.value);
    if (microphone !== mic) return;
    setPhase("listening", `正在使用「${label}」，请说话`);
    void refreshMicrophones();
    quietHint = setTimeout(() => {
      if (!mic.heardSpeech) setStatus("还没听到人声。请看输入音量，也可以直接换一个麦克风。");
    }, 5000);
    idleTimeout = setTimeout(() => {
      if (!mic.heardSpeech) cancelTurn("没有检测到人声，请检查麦克风是否静音或换一个输入设备后重试。");
    }, 15000);
    maxDuration = setTimeout(() => {
      if (microphone === mic) void finishVoice(true);
    }, 60000);
  } catch (error) {
    if (microphone === mic) {
      cancelTurn(recordingError(error));
      const blocked =
        error.name === "NotAllowedError" ||
        error.name === "SecurityError" ||
        !navigator.mediaDevices?.getUserMedia ||
        !window.AudioWorkletNode;
      openInEdge.hidden = !(blocked && navigator.userAgent.includes("Windows"));
    }
    void refreshMicrophones();
  }
}

async function finishVoice(trimSilence = false) {
  if (phase !== "listening") return;
  clearListeningTimers();
  const mic = microphone;
  const controller = new AbortController();
  request = controller;
  setPhase("transcribing", "正在本机识别这段语音…");
  level.value = 0;
  try {
    const audio = await mic.finish(trimSilence);
    if (microphone !== mic) return;
    const data = await post(`/api/transcribe?rate=${mic.rate}`, audio, audio.type, controller.signal);
    if (microphone !== mic) return;
    if (!data.text?.trim()) throw new Error("没辨认出文字，请再说一次。");
    const message = [inputEl.value.trim(), data.text.trim()].filter(Boolean).join(" ");
    request = null;
    microphone = null;
    inputEl.value = message;
    setPhase("idle", "已转写，请核对文字。");
    inputEl.focus();
  } catch (error) {
    if (microphone === mic) cancelTurn(error.message || "语音转写失败，请再试一次。");
  }
}

sendBtn.addEventListener("click", () => {
  void sendMessage(inputEl.value);
});
document.querySelector("#clear").onclick = () => {
  cancelTurn("已清空对话");
  history = [];
  chatEl.replaceChildren();
  inputEl.value = "";
};
voiceBtn.addEventListener("click", () => {
  if (phase === "listening") void finishVoice();
  else void startVoice();
});
stopBtn.addEventListener("click", () => {
  cancelTurn(phase === "speaking" ? "已停止朗读" : "已取消录音，可以重新开始");
});
micSelect.addEventListener("change", () => {
  preferredMic = micSelect.value;
  if (phase === "listening") {
    cancelTurn("正在切换麦克风");
    void startVoice();
  }
});
navigator.mediaDevices?.addEventListener?.("devicechange", refreshMicrophones);
window.addEventListener("pagehide", releaseTurn);
void refreshMicrophones();

function loadVoices() {
  if (!window.speechSynthesis || !voiceSelect) {
    return;
  }

  const old = voiceSelect.value;
  voiceSelect.replaceChildren(new Option("关闭朗读", ""));
  for (const v of speechSynthesis.getVoices().filter((v) => v.localService)) {
    voiceSelect.add(new Option(v.name + " · " + v.lang, v.voiceURI));
  }
  voiceSelect.value = old || "";
}

if (window.speechSynthesis) {
  loadVoices();
  window.speechSynthesis.onvoiceschanged = loadVoices;
}

setPhase("idle", "准备好了");
fetch("/api/status")
  .then((r) => r.json())
  .then((data) => {
    configured = Boolean(data.host);
    document.querySelector("#provider").textContent = configured
      ? "发送目标 · " + data.host + " / " + data.model
      : "仅本机转写 · 在服务端配置模型后可对话";
    sendBtn.disabled = !configured || !["idle", "speaking"].includes(phase);
  })
  .catch(() => (document.querySelector("#provider").textContent = "本机服务未连接"));
