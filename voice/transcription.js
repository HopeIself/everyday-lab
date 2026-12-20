import { fileURLToPath } from "node:url";
import { access } from "node:fs/promises";
import express from "express";

const modelFile = (name) =>
  fileURLToPath(new URL(`./models/paraformer-zh-small/${name}`, import.meta.url));
const rawAudio = express.raw({ type: "application/octet-stream", limit: "24mb", inflate: false });
let recognizer;
let busy = false;

async function loadRecognizer() {
  // The separately installed int8 model and vocabulary come from csukuangfj/sherpa-onnx-paraformer-zh-small-2024-03-09.
  const model = modelFile("model.int8.onnx");
  const tokens = modelFile("tokens.txt");
  const [{ default: sherpa }] = await Promise.all([
    import("sherpa-onnx-node"),
    access(model),
    access(tokens),
  ]);
  return sherpa.OfflineRecognizer.createAsync({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      paraformer: { model },
      tokens,
      modelType: "paraformer",
      provider: "cpu",
      numThreads: 2,
    },
  });
}

export function addTranscriptionRoute(app) {
  app.post("/api/transcribe", rawAudio, async (req, res) => {
    const rate = Number(req.query.rate);
    const pcm = req.body;
    if (
      !Number.isInteger(rate) ||
      rate < 8000 ||
      rate > 192000 ||
      !Buffer.isBuffer(pcm) ||
      pcm.length % 2 ||
      pcm.length > rate * 2 * 62
    ) {
      return res.status(400).json({ error: "录音格式有误，请重新录制。" });
    }
    if (pcm.length < rate * 2 * 0.15) {
      return res.status(422).json({ error: "录音太短，请再说一次。" });
    }
    if (busy) {
      return res.status(429).json({ error: "另一段语音正在转写，请稍后重试。" });
    }

    busy = true;
    try {
      const samples = new Float32Array(pcm.length / 2);
      let peak = 0;
      for (let i = 0; i < samples.length; i++) {
        samples[i] = pcm.readInt16LE(i * 2) / 32768;
        peak = Math.max(peak, Math.abs(samples[i]));
      }
      if (peak < 0.00035) {
        return res.status(422).json({ error: "麦克风没有收到声音，请检查静音开关或切换麦克风。" });
      }

      if (peak < 0.1) {
        const gain = Math.min(32, 0.25 / peak);
        for (let i = 0; i < samples.length; i++) samples[i] *= gain;
      }
      recognizer ??= await loadRecognizer();
      const stream = recognizer.createStream();
      stream.acceptWaveform({ sampleRate: rate, samples });
      const { text } = await recognizer.decodeAsync(stream);
      if (!text?.trim()) {
        return res.status(422).json({ error: "收到了声音，没辨认出文字。请靠近麦克风再说一次。" });
      }
      res.json({ text: text.trim() });
    } catch (error) {
      res.status(503).json({ error: "请检查本机语音模型和 sherpa-onnx-node 依赖，或改用文字输入。" });
    } finally {
      busy = false;
    }
  });
}
