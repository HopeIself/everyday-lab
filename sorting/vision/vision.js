import { FilesetResolver, GestureRecognizer } from "./vendor/vision_bundle.mjs";

// The caller owns the media stream. The tracker only processes already playing frames.
// onStatus(message, fatal) receives Chinese display text. A fatal error stops inference.
export async function createTracker(video, onFrame, onStatus = () => {}) {
  const wasm = new URL("./vendor/wasm", import.meta.url).href;
  const model = new URL("./vendor/gesture_recognizer.task", import.meta.url).href;
  onStatus("正在加载本地手部模型", false);
  const files = await FilesetResolver.forVisionTasks(wasm);
  const detector = await GestureRecognizer.createFromOptions(files, {
    baseOptions: { modelAssetPath: model, delegate: "CPU" },
    runningMode: "VIDEO",
    numHands: 1,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  let active = true;
  let handle = 0;
  let lastMediaTime = -1;
  const useVideoClock = typeof video.requestVideoFrameCallback === "function";
  function schedule() {
    handle = useVideoClock
      ? video.requestVideoFrameCallback(processFrame)
      : requestAnimationFrame(processFrame);
  }
  function stop() {
    if (!active) return;
    active = false;
    if (useVideoClock) video.cancelVideoFrameCallback(handle);
    else cancelAnimationFrame(handle);
    detector.close();
  }
  function processFrame() {
    if (!active) return;
    const { videoWidth: width, videoHeight: height } = video;
    if (width && height && video.readyState >= 2 && video.currentTime !== lastMediaTime) {
      lastMediaTime = video.currentTime;
      const time = performance.now();
      try {
        const detected = detector.recognizeForVideo(video, time);
        onFrame({
          points: detected.landmarks[0] ?? null,
          pose: detected.gestures[0]?.[0],
          time,
          width,
          height,
        });
      } catch (err) {
        stop();
        onStatus("视觉识别已中断，请重新开启摄像头。" + (err?.message || ""), true);
        return;
      }
    }
    if (active) schedule();
  }
  onStatus("模型已就绪，请将一只手放入取景框", false);
  schedule();
  return { stop };
}
