export class Microphone {
  constructor({ onLevel, onPhraseEnd, onInterrupted }) {
    this.onLevel = onLevel;
    this.onPhraseEnd = onPhraseEnd;
    this.onInterrupted = onInterrupted;
    this.chunks = [];
    this.frames = 0;
    this.quietLevel = 0.0003;
    this.voiceRun = 0;
    this.heardSpeech = false;
    this.lastVoice = 0;
    this.firstVoice = null;
    this.closed = false;
    this.finishing = false;
  }

  async start(deviceId) {
    this.deviceId = deviceId;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        "当前页面无法访问麦克风。请用 Edge 或 Chrome 打开本机 localhost 地址，远程访问需使用 HTTPS。",
      );
    }
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio || !window.AudioWorkletNode) {
      throw new Error("当前浏览器缺少录音功能，请用 Edge 或 Chrome 打开此页面。");
    }
    this.context = new Audio();
    const context = this.context;
    // Resume within the button gesture, before the permission dialog can consume it.
    void context.resume().catch(() => {});
    const audio = {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    if (deviceId) audio.deviceId = { exact: deviceId };
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    if (this.closed) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    this.stream = stream;
    const track = stream.getAudioTracks()[0];
    track.onended = () => this.onInterrupted("麦克风已断开，请选择其他输入设备再试。");
    await context.audioWorklet.addModule("./pcm-capture.js");
    if (this.closed) return;
    this.rate = context.sampleRate;
    this.node = new AudioWorkletNode(context, "pcm-capture", {
      channelCount: 1,
      channelCountMode: "explicit",
    });
    this.node.port.onmessage = ({ data }) => {
      if (data.finished) this.flushDone?.();
      else this.collect(data);
    };
    this.node.onprocessorerror = () => this.onInterrupted("录音中断，请重新开始说话。");
    this.source = context.createMediaStreamSource(stream);
    this.source.connect(this.node);
    this.node.connect(context.destination);
    void context.resume().catch(() => this.onInterrupted("浏览器暂停了录音，请重新开始说话。"));
    return track.label || "当前麦克风";
  }

  collect({ samples, rms }) {
    if (this.closed) return;
    this.chunks.push(samples);
    this.frames += samples.length;
    if (this.finishing) return;
    const elapsed = this.frames / this.rate;
    const duration = samples.length / this.rate;
    const threshold = Math.max(0.0008, Math.min(0.025, this.quietLevel * 2.8));
    const smoothing = rms < this.quietLevel ? 0.12 : 0.003;
    this.quietLevel += (rms - this.quietLevel) * smoothing;
    if (rms >= threshold) {
      this.voiceRun += duration;
      this.lastVoice = elapsed;
      if (this.voiceRun >= 0.08 && !this.heardSpeech) {
        this.heardSpeech = true;
        this.firstVoice = Math.max(0, elapsed - this.voiceRun);
      }
    } else {
      this.voiceRun = Math.max(0, this.voiceRun - duration * 2);
    }
    this.onLevel(rms, this.heardSpeech);
    if (elapsed >= 60 || (this.heardSpeech && elapsed - this.lastVoice >= 3)) {
      this.onPhraseEnd();
    }
  }

  async finish(trimSilence) {
    this.finishing = true;
    await new Promise((resolve) => {
      this.flushDone = resolve;
      this.flushTimeout = setTimeout(resolve, 200);
      this.node.port.postMessage("finish");
    });
    let audio = new Blob(this.chunks, { type: "application/octet-stream" });
    if (trimSilence && this.firstVoice !== null) {
      const start = Math.max(0, Math.floor((this.firstVoice - 0.6) * this.rate));
      const end = Math.ceil((this.lastVoice + 0.8) * this.rate);
      audio = audio.slice(start * 2, end * 2, audio.type);
    }
    this.close();
    return audio;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.flushTimeout);
    this.flushDone?.();
    for (const track of this.stream?.getTracks() || []) {
      track.onended = null;
      track.stop();
    }
    this.source?.disconnect();
    this.node?.port.close();
    this.node?.disconnect();
    if (this.context && this.context.state !== "closed") void this.context.close().catch(() => {});
    this.chunks.length = 0;
  }
}
