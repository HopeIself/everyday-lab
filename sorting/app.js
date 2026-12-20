const byId = (id) => document.getElementById(id);
const samples = [
  { id: "nut", name: "六角螺母", material: "metal" },
  { id: "bottle", name: "玻璃试剂瓶", material: "glass" },
  { id: "block", name: "木方", material: "wood" },
  { id: "gear", name: "直齿轮", material: "metal" },
  { id: "prism", name: "三棱镜", material: "glass" },
  { id: "spool", name: "木线轴", material: "wood" },
];
// The same small set of pictures appears on both the workbench and the reference card.
// Start decoding on a cold cache while the interaction handlers are being attached.
const illustrations = samples.map((sample) => {
  const picture = new Image();
  picture.src = "./assets/" + sample.id + ".svg";
  return picture;
});
for (const picture of illustrations) {
  picture.decode().catch(() => {});
}
const guide = [
  { id: "metal", title: "金属", image: "gear", hint: "表面带有金属光泽，棱边会反射清晰的亮线。" },
  {
    id: "wood",
    title: "木材",
    image: "block",
    hint: "留意深浅交错的纹路。它们沿着木纤维延伸，在端面绕成弧线。",
  },
  {
    id: "glass",
    title: "玻璃",
    image: "prism",
    hint: "观察透光的边缘和光斑。光线穿过不同厚度的玻璃时，明暗会变化。",
  },
];
const field = byId("field");
const specimen = byId("specimen");
const bins = Array.from(document.querySelectorAll(".tray"));
const video = byId("feed");
const cursor = byId("cursor");
const state = { sorted: 0, mistakes: 0, page: 0, heldBy: null, mode: "practice" };
let pointerId = null;
let pointerStart = null;
let selectedClick = false;
let cameraEpoch = 0;
let stream = null;
let tracker = null;
let engine = null;
let cameraAim = null;
let cameraDrag = null;

function feedback(message, kind = "info") {
  byId("feedback").textContent = message;
  byId("live-strip").dataset.kind = kind;
}
function renderGuide(step) {
  state.page = (state.page + step + guide.length) % guide.length;
  const current = guide[state.page];
  byId("guide-page").textContent = state.page + 1 + " / " + guide.length;
  byId("guide-art").dataset.material = current.id;
  byId("guide-img").src = "./assets/" + current.image + ".svg";
  byId("guide-tag").textContent = current.id.toUpperCase();
  byId("guide-name").textContent = current.title;
  byId("guide-desc").textContent = current.hint;
}
function renderRound() {
  const current = samples[state.sorted];
  // The new specimen appears at the starting point. Keep every successful drop
  // visible in its own tray so it is clear where the previous specimen went.
  for (const bin of bins) {
    const received = samples
      .slice(0, state.sorted)
      .filter((sample) => sample.material === bin.dataset.bin);
    const row = bin.querySelector(".stored-items");
    if (row.childElementCount === received.length) continue;
    if (row.childElementCount > received.length) row.replaceChildren();
    for (const sample of received.slice(row.childElementCount)) {
      const image = document.createElement("img");
      image.src = "./assets/" + sample.id + ".svg";
      image.alt = "已收下" + sample.name;
      image.title = sample.name;
      row.append(image);
    }
  }
  byId("count").textContent = state.sorted;
  byId("errors").textContent = "误投 " + state.mistakes + " 次";
  byId("ticks").setAttribute("aria-label", "已分拣 " + state.sorted + " 件，目标 6 件");
  Array.from(byId("ticks").children).forEach((tick, i) =>
    tick.classList.toggle("done", i < state.sorted),
  );
  byId("finish").hidden = !!current;
  if (!current) {
    byId("finish-copy").textContent = "归档 6 件标本，本轮误投 " + state.mistakes + " 次。";
    byId("again").focus({ preventScroll: true });
    return;
  }
  byId("sample-img").src = "./assets/" + current.id + ".svg";
  byId("sample-name").textContent = current.name;
  byId("sample-number").textContent = String(state.sorted + 1).padStart(2, "0") + " / 06";
  specimen.setAttribute("aria-label", "抓取" + current.name);
}
function clearHold() {
  state.heldBy = null;
  cameraAim = null;
  cameraDrag = null;
  byId("rest-mark").classList.remove("aimed");
  if (pointerId !== null && specimen.hasPointerCapture(pointerId))
    specimen.releasePointerCapture(pointerId);
  pointerId = null;
  pointerStart = null;
  selectedClick = false;
  specimen.classList.remove("held");
  specimen.style.left = "";
  specimen.style.top = "";
  byId("rest-mark").style.opacity = "";
  bins.forEach((bin) => bin.classList.remove("target"));
}
function cancelHold(message) {
  if (!state.heldBy) return;
  clearHold();
  feedback(message);
}
function grab(source) {
  if (state.sorted >= samples.length || state.heldBy) return false;
  state.heldBy = source;
  specimen.classList.add("held");
  byId("rest-mark").style.opacity = ".2";
  const tip = source === "键盘" ? "，按 1、2 或 3 选择托盘。" : "，移至对应托盘后投放。";
  feedback("已抓取" + samples[state.sorted].name + tip);
  return true;
}
function drop(material) {
  if (!state.heldBy || state.sorted >= samples.length) return;
  const current = samples[state.sorted];
  const fromCamera = state.heldBy === "手势";
  clearHold();
  if (!material) {
    feedback(fromCamera ? "松手时没有托盘高亮，标本已放回。" : "已放回标本。请移到托盘内再松手。");
    return;
  }
  const label = guide.find((g) => g.id === material).title;
  if (material !== current.material) {
    state.mistakes++;
    feedback("投进了" + label + "托盘，材质不符，" + current.name + "已放回。", "error");
  } else {
    state.sorted++;
    feedback(
      current.name +
        "已归入" +
        label +
        "托盘。" +
        (state.sorted === samples.length ? "本轮分拣完成。" : "请抓取下一件标本。"),
      "success",
    );
  }
  renderRound();
}
function reset() {
  clearHold();
  state.sorted = 0;
  state.mistakes = 0;
  state.page = 0;
  engine?.reset();
  renderGuide(0);
  renderRound();
  feedback(
    state.mode === "camera"
      ? "食指对准标本，瞄准框亮起后握拳或捏合。"
      : "按住标本并拖入托盘，松手投放。",
  );
}
const clamp = (n) => Math.min(1, Math.max(0, n));
// Reaching the center of every tray should leave the whole hand inside the camera.
// Only pointer placement uses this region. Swipe detection uses the original coordinates.
const workRegion = { left: 0.12, right: 0.88, top: 0.15, bottom: 0.74 };
function toWorkArea(x, y) {
  return {
    x: clamp((x - workRegion.left) / (workRegion.right - workRegion.left)),
    y: clamp((y - workRegion.top) / (workRegion.bottom - workRegion.top)),
  };
}
function normalizedPoint(clientX, clientY) {
  const r = field.getBoundingClientRect();
  return { x: (clientX - r.left) / r.width, y: (clientY - r.top) / r.height };
}
function contains(element, clientX, clientY, padding = 0) {
  const r = element.getBoundingClientRect();
  return (
    clientX >= r.left - padding &&
    clientX <= r.right + padding &&
    clientY >= r.top - padding &&
    clientY <= r.bottom + padding
  );
}
function binAt(clientX, clientY) {
  return bins.find((bin) => contains(bin, clientX, clientY))?.dataset.bin;
}
function placeSample(x, y) {
  specimen.style.left = clamp(x) * 100 + "%";
  specimen.style.top = clamp(y) * 100 + "%";
}
function moveSample(x, y, clientX, clientY) {
  placeSample(x, y);
  const material = binAt(clientX, clientY);
  bins.forEach((bin) => bin.classList.toggle("target", bin.dataset.bin === material));
}
specimen.addEventListener("pointerdown", (e) => {
  if (state.mode !== "practice" || e.button !== 0 || pointerId !== null) return;
  if (state.heldBy && state.heldBy !== "指针") clearHold();
  if (!state.heldBy) grab("指针");
  pointerId = e.pointerId;
  pointerStart = { x: e.clientX, y: e.clientY };
  specimen.setPointerCapture(pointerId);
  e.preventDefault();
});
specimen.addEventListener("pointermove", (e) => {
  if (e.pointerId !== pointerId || state.heldBy !== "指针") return;
  const p = normalizedPoint(e.clientX, e.clientY);
  moveSample(p.x, p.y, e.clientX, e.clientY);
});
specimen.addEventListener("pointerup", (e) => {
  if (e.pointerId !== pointerId || state.heldBy !== "指针") return;
  if (!selectedClick && Math.hypot(e.clientX - pointerStart.x, e.clientY - pointerStart.y) < 6) {
    selectedClick = true;
    if (specimen.hasPointerCapture(pointerId)) specimen.releasePointerCapture(pointerId);
    pointerId = null;
    pointerStart = null;
    feedback("已选中标本，点击对应托盘投放。");
  } else drop(binAt(e.clientX, e.clientY));
});
specimen.addEventListener("pointercancel", (e) => {
  if (e.pointerId === pointerId) cancelHold("操作已取消，标本已放回。");
});
specimen.addEventListener("click", (e) => {
  if (e.detail === 0 && state.mode === "practice" && !state.heldBy) grab("键盘");
});
bins.forEach((bin) =>
  bin.addEventListener("click", () => {
    if (state.mode !== "practice" || state.sorted === samples.length) return;
    if (state.heldBy) drop(bin.dataset.bin);
    else feedback("请先抓取工作区中的标本。");
  }),
);
byId("prev").onclick = () => renderGuide(-1);
byId("next").onclick = () => renderGuide(1);
byId("reset").onclick = reset;
byId("again").onclick = reset;
document.addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    renderGuide(e.key === "ArrowLeft" ? -1 : 1);
    return;
  }
  if (e.key === "Escape") {
    cancelHold("操作已取消，标本已放回。");
    return;
  }
  if (state.mode !== "practice" || state.sorted === samples.length) return;
  if (
    e.key === " " &&
    e.target.closest("button") &&
    ![specimen, ...bins].includes(e.target.closest("button"))
  )
    return;
  if (e.key === " ") {
    e.preventDefault();
    grab("键盘");
  }
  const bin = { 1: "metal", 2: "wood", 3: "glass" }[e.key];
  if (bin) {
    e.preventDefault();
    if (state.heldBy) drop(bin);
    else feedback("先按空格抓取标本，再选择托盘。");
  }
});
const handLines = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [5, 9, 10, 11, 12],
  [9, 13, 14, 15, 16],
  [13, 17, 18, 19, 20],
  [17, 0],
];
function drawHand({ points, width, height }) {
  const canvas = byId("overlay");
  const ctx = canvas.getContext("2d");
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  ctx.strokeStyle = "#ffed9f";
  ctx.lineWidth = Math.max(2, width * 0.006);
  ctx.setLineDash([width * 0.025, width * 0.012]);
  ctx.strokeRect(
    (1 - workRegion.right) * width,
    workRegion.top * height,
    (workRegion.right - workRegion.left) * width,
    (workRegion.bottom - workRegion.top) * height,
  );
  ctx.restore();
  if (!points) return;
  ctx.lineWidth = Math.max(2, width * 0.006);
  ctx.strokeStyle = "#cbef92";
  for (const chain of handLines) {
    ctx.beginPath();
    chain.forEach((i, j) =>
      j
        ? ctx.lineTo(points[i].x * width, points[i].y * height)
        : ctx.moveTo(points[i].x * width, points[i].y * height),
    );
    ctx.stroke();
  }
  ctx.fillStyle = "#f9f8ce";
  for (const i of [4, 8]) {
    ctx.beginPath();
    ctx.arc(points[i].x * width, points[i].y * height, width * 0.015, 0, 2 * Math.PI);
    ctx.fill();
  }
}
function updateAim(gesture, frame, point, area) {
  const clientX = area.left + point.x * area.width,
    clientY = area.top + point.y * area.height;
  const tip = frame.points[8];
  const raw = toWorkArea(1 - tip.x, tip.y);
  // A filtered cursor can still be over the object for a frame after the whole
  // hand moves away. Do not refresh the aim with that hand's new palm origin.
  const observedHit = contains(
    specimen,
    area.left + raw.x * area.width,
    area.top + raw.y * area.height,
    12,
  );
  if (observedHit && contains(specimen, clientX, clientY, 7)) {
    cameraAim = { x: gesture.x, y: gesture.y, palm: gesture.palm, time: frame.time };
  } else if (cameraAim) {
    const distance = Math.hypot(
      (gesture.palm.x - cameraAim.palm.x) * frame.width,
      (gesture.palm.y - cameraAim.palm.y) * frame.height,
    );
    // Closing a whole hand can fold the index before the classifier labels a fist.
    // Only keep its visible aim while the palm stays near the original location.
    if (frame.time - cameraAim.time > 850 || distance > Math.min(frame.width, frame.height) * 0.1) {
      cameraAim = null;
    }
  }
  byId("rest-mark").classList.toggle("aimed", !!cameraAim);
}

function beginHandDrag(area) {
  if (!cameraAim || !grab("手势")) return;
  engine.anchorDrag(cameraAim.x, cameraAim.y);
  const point = toWorkArea(cameraAim.x, cameraAim.y);
  const rect = specimen.getBoundingClientRect();
  // Preserve the touched part of the object, even for a grab close to its edge.
  cameraDrag = {
    dx: (rect.left + rect.width / 2 - area.left) / area.width - point.x,
    dy: (rect.top + rect.height / 2 - area.top) / area.height - point.y,
    tray: null,
  };
  cameraAim = null;
  byId("rest-mark").classList.remove("aimed");
}

// Prefer the object center, then its contact point. The wider exit margin keeps an
// already highlighted tray selected through small tremors at its rim.
function handTray(center, contact, previous) {
  const inside = (bin, point, pad) => contains(bin, point.x, point.y, pad);
  const centerHit = bins.find((bin) => inside(bin, center, 0));
  const hit = centerHit || bins.find((bin) => inside(bin, contact, 0));
  if (hit && hit !== previous && (inside(hit, center, -5) || inside(hit, contact, -5))) return hit;
  if (previous && (inside(previous, center, 21) || inside(previous, contact, 21))) return previous;
  if (hit) return hit;
  // In the narrow gap between trays, choose the nearest boundary.
  let nearest = null,
    best = 13;
  for (const bin of bins) {
    const r = bin.getBoundingClientRect();
    for (const point of [center, contact]) {
      const dx = Math.max(r.left - point.x, point.x - r.right, 0);
      const dy = Math.max(r.top - point.y, point.y - r.bottom, 0);
      const distance = Math.hypot(dx, dy);
      if (distance < best) {
        best = distance;
        nearest = bin;
      }
    }
  }
  return nearest;
}

function moveHandDrag(point, area) {
  const x = clamp(point.x + cameraDrag.dx),
    y = clamp(point.y + cameraDrag.dy);
  placeSample(x, y);
  const center = { x: area.left + x * area.width, y: area.top + y * area.height };
  const contact = { x: area.left + point.x * area.width, y: area.top + point.y * area.height };
  const tray = handTray(center, contact, cameraDrag.tray);
  if (cameraDrag.tray === tray) return;
  cameraDrag.tray = tray;
  bins.forEach((bin) => bin.classList.toggle("target", bin === tray));
  if (tray) feedback("已对准" + tray.querySelector(".bin-name").textContent + "托盘，张开手即可投放。");
  else feedback("已离开托盘，移到目标托盘上方再松手。");
}

function applyFrame(frame) {
  const gesture = engine.update(frame);
  const area = field.getBoundingClientRect();
  let point = toWorkArea(gesture.x, gesture.y);
  drawHand(frame);

  if (gesture.event === "cancel") {
    cancelHold("手部跟踪已中断，标本已放回。请重新瞄准。");
    cameraAim = null;
  } else if (gesture.event === "release") {
    if (cameraDrag) drop(cameraDrag.tray?.dataset.bin);
    cameraAim = null;
  } else if (frame.points && gesture.palm && state.sorted < samples.length) {
    if (!cameraDrag && (gesture.phase === "hover" || gesture.event === "grab")) {
      updateAim(gesture, frame, point, area);
      if (gesture.event === "grab" && cameraAim) {
        point = toWorkArea(cameraAim.x, cameraAim.y);
        beginHandDrag(area);
      }
    }
    if (cameraDrag) moveHandDrag(point, area);
  } else if (gesture.phase === "absent") {
    cameraAim = null;
    byId("rest-mark").classList.remove("aimed");
  }

  cursor.hidden = gesture.phase === "absent" || state.sorted === samples.length;
  cursor.style.left = point.x * 100 + "%";
  cursor.style.top = point.y * 100 + "%";
  cursor.classList.toggle("holding", !!cameraDrag);
  cursor.classList.toggle("occluded", !frame.points);
  let status = "等待手部入镜";
  if (frame.points && gesture.palm) {
    if (cameraDrag) status = "已抓住标本，移动整只手拖动";
    else if (gesture.phase === "holding") status = "请张开手，重新瞄准标本";
    else status = cameraAim ? "已瞄准标本，可以握拳或捏合" : "已识别手部";
  } else if (cameraDrag) status = "短暂丢失，保留当前目标";
  if (byId("camera-state").textContent !== status) byId("camera-state").textContent = status;
  if (!state.heldBy && (gesture.event === "swipeLeft" || gesture.event === "swipeRight")) {
    renderGuide(gesture.event === "swipeLeft" ? 1 : -1);
  }
}
function setMode(mode) {
  state.mode = mode;
  const practice = mode === "practice";
  byId("input-label").textContent = practice
    ? "鼠标 / 键盘"
    : mode === "loading"
      ? "正在连接"
      : "摄像头 / 手势";
  byId("practice").classList.toggle("active", practice);
  byId("camera").classList.toggle("active", !practice);
  byId("practice").setAttribute("aria-pressed", String(practice));
  byId("camera").setAttribute("aria-pressed", String(!practice));
  byId("camera").textContent = practice ? "开启摄像头" : mode === "loading" ? "正在连接…" : "摄像头模式";
  const icon = document.createElement("span");
  icon.className = "icon i-camera";
  byId("camera").prepend(icon);
  byId("camera-panel").hidden = practice;
}
function stopCamera(message, kind = "info") {
  cameraEpoch++;
  if (tracker) {
    tracker.stop();
    tracker = null;
  }
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  video.pause();
  video.srcObject = null;
  engine = null;
  cursor.hidden = true;
  clearHold();
  setMode("practice");
  feedback(message, kind);
}
async function startCamera() {
  if (state.mode !== "practice") return;
  clearHold();
  setMode("loading");
  const epoch = ++cameraEpoch;
  const pending = () => epoch === cameraEpoch;
  byId("camera-state").textContent = "等待摄像头授权";
  feedback("请在浏览器中允许使用摄像头。");
  let stage = "capture";
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("请通过启动脚本打开本机页面。");
    const nextStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
    });
    if (!pending()) {
      nextStream.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = nextStream;
    stream.getVideoTracks()[0]?.addEventListener("ended", () => {
      if (pending()) stopCamera("摄像头已断开，可继续练习。", "error");
    });
    video.srcObject = stream;
    await video.play();
    if (!pending()) return;
    stage = "model";
    const [{ createTracker }, { GestureEngine }] = await Promise.all([
      import("./vision/vision.js"),
      import("./vision/gesture.js"),
    ]);
    if (!pending()) return;
    engine = new GestureEngine();
    const nextTracker = await createTracker(
      video,
      (frame) => {
        if (pending()) applyFrame(frame);
      },
      (message, fatal) => {
        if (!pending()) return;
        if (fatal) stopCamera("视觉识别中断，已返回练习模式。", "error");
        else byId("camera-state").textContent = message;
      },
    );
    if (!pending()) {
      nextTracker.stop();
      return;
    }
    tracker = nextTracker;
    setMode("camera");
    feedback("瞄准框亮起后握拳或捏合。移动整只手，目标托盘高亮后张开。");
  } catch (err) {
    if (!pending()) return;
    const errors = {
      NotAllowedError: "摄像头权限未开启。",
      NotFoundError: "未找到摄像头。",
      NotReadableError: "摄像头可能被其他程序占用。",
    };
    const reason =
      errors[err.name] ||
      (stage === "model" ? "请先安装本地视觉模型，或使用练习模式。" : "摄像头未能启动。");
    stopCamera(reason + "可继续使用鼠标或键盘练习。", "error");
  }
}
byId("camera").onclick = startCamera;
byId("practice").onclick = () => stopCamera("练习模式已就绪，可使用鼠标或键盘分拣。");
document.addEventListener("visibilitychange", () => {
  if (document.hidden && state.mode !== "practice") stopCamera("已关闭摄像头，回到页面后可重新开启。");
  else if (document.hidden) cancelHold("已暂停操作，标本已放回。");
});
window.addEventListener("blur", () => {
  if (state.heldBy === "指针") cancelHold("操作已取消，标本已放回。");
});
window.addEventListener("pagehide", () => {
  if (state.mode !== "practice") stopCamera("已关闭摄像头。");
});
reset();
