// Input landmarks are in camera space. Pointer and palm positions below are mirrored.
export const thresholds = Object.freeze({
  pinch: 0.48,
  open: 0.65,
  fist: 0.6,
  fistHold: 0.35,
  confirmFrames: 3,
  confirmMs: 65,
  lostMs: 420,
  frameGapMs: 1200,
  smoothMs: 45,
  swipeWidth: 0.22,
  swipeHeight: 0.12,
  swipeMinMs: 100,
  swipeMaxMs: 420,
  cooldownMs: 650,
});

const clamp = (value) => Math.max(0, Math.min(1, value));
const palmJoints = [0, 5, 9, 13, 17];

function screenDistance(a, b, width, height) {
  return Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
}

function hasGeometry(points, width, height) {
  return (
    width > 0 &&
    height > 0 &&
    points?.length === 21 &&
    points.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y)) &&
    screenDistance(points[5], points[17], width, height) >= 4
  );
}

function palmCenter(points) {
  let x = 0,
    y = 0;
  for (const i of palmJoints) {
    x += points[i].x;
    y += points[i].y;
  }
  return { x: 1 - x / palmJoints.length, y: y / palmJoints.length };
}

function median(a, b, c) {
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
}

// The model sometimes reports "None" for a fist seen from the back. A tucked
// thumb and fingertips folded towards the wrist give a second observation.
function fingerShape(points, width, height, palmWidth) {
  let extended = 0,
    curled = 0;
  let indexCurled = false;
  const d = (a, b) => screenDistance(points[a], points[b], width, height);
  for (const base of [5, 9, 13, 17]) {
    const tip = base + 3;
    const length = d(base, base + 1) + d(base + 1, base + 2) + d(base + 2, tip);
    if (length <= 0.35 * palmWidth) continue;
    const straightness = d(base, tip) / length;
    const reach = (d(0, tip) - d(0, base + 1)) / palmWidth;
    if (straightness > 0.84 && reach > 0.2) extended++;
    if (straightness < 0.86 && reach < -0.07) {
      curled++;
      if (base === 5) indexCurled = true;
    }
  }
  return { fist: indexCurled && curled >= 3 && d(4, 9) < 0.8 * palmWidth, extended: extended >= 2 };
}

export class GestureEngine {
  constructor() {
    this.reset();
  }

  reset() {
    this.phase = "absent";
    this.x = 0.5;
    this.y = 0.5;
    this.palm = null;
    this.anchor = null;
    this.grip = null;
    this.samples = [];
    this.lastSeen = -Infinity;
    this.occluded = false;
    this.frames = 0;
    this.since = 0;
    this.lastMatch = -Infinity;
    this.skipped = false;
    this.trail = [];
    this.allowSwipeAt = 0;
  }

  result(event = null) {
    return { x: this.x, y: this.y, palm: this.palm, grip: this.grip, phase: this.phase, event };
  }

  confirmed(condition, time, betweenThresholds = false) {
    if (!condition) {
      // An isolated reading in the neutral band is not evidence for either pose.
      if (betweenThresholds && this.frames && !this.skipped && time - this.lastMatch <= 100) {
        this.skipped = true;
      } else {
        this.frames = 0;
      }
      return false;
    }
    if (this.frames === 0) this.since = time;
    this.lastMatch = time;
    this.skipped = false;
    this.frames++;
    return this.frames >= thresholds.confirmFrames && time - this.since >= thresholds.confirmMs;
  }

  // Bind the pointer to a fixed palm origin so finger flexion cannot move the object.
  anchorDrag(x = this.x, y = this.y) {
    this.x = x;
    this.y = y;
    this.anchor = { x, y, palm: this.palm };
    this.samples = [];
  }

  move(point, elapsed, width, height) {
    this.samples.push(point);
    if (this.samples.length > 3) this.samples.shift();
    let { x, y } = point;
    if (this.samples.length === 3) {
      const [a, b, c] = this.samples;
      x = median(a.x, b.x, c.x);
      y = median(a.y, b.y, c.y);
    }
    const dx = clamp(x) - this.x,
      dy = clamp(y) - this.y;
    const distance = Math.hypot(dx * width, dy * height);
    const radius = Math.min(width, height) * 0.007;
    if (distance <= radius) return;
    const alpha = (1 - Math.exp(-elapsed / thresholds.smoothMs)) * (1 - radius / distance);
    this.x += dx * alpha;
    this.y += dy * alpha;
  }

  moveWithPalm(elapsed, width, height) {
    this.move(
      {
        x: this.anchor.x + this.palm.x - this.anchor.palm.x,
        y: this.anchor.y + this.palm.y - this.anchor.palm.y,
      },
      elapsed,
      width,
      height,
    );
  }

  swipe(time) {
    if (time < this.allowSwipeAt) return null;
    this.trail.push({ x: this.x, y: this.y, time });
    this.trail = this.trail.filter((p) => time - p.time <= thresholds.swipeMaxMs);
    let minY = this.y,
      maxY = this.y;
    for (let i = this.trail.length - 1; i >= 0; i--) {
      const p = this.trail[i];
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
      if (maxY - minY > thresholds.swipeHeight) break;
      const dx = this.x - p.x;
      if (time - p.time >= thresholds.swipeMinMs && Math.abs(dx) >= thresholds.swipeWidth) {
        this.trail = [];
        this.allowSwipeAt = time + thresholds.cooldownMs;
        return dx > 0 ? "swipeRight" : "swipeLeft";
      }
    }
    return null;
  }

  finish(event, time) {
    this.anchor = null;
    this.grip = null;
    this.frames = 0;
    this.samples = [];
    this.trail = [];
    this.allowSwipeAt = time + thresholds.cooldownMs;
    this.phase = "hover";
    return this.result(event);
  }

  update({ points, time, width, height, pose }) {
    const elapsed = time - this.lastSeen;
    const expired = elapsed >= thresholds.lostMs;
    if (!hasGeometry(points, width, height)) {
      this.occluded = true;
      this.trail = [];
      this.frames = 0;
      if (this.phase === "holding" && !expired) return this.result();
      const event = this.phase === "holding" ? "cancel" : null;
      const nextSwipe = event ? time + thresholds.cooldownMs : this.allowSwipeAt;
      this.reset();
      this.allowSwipeAt = nextSwipe;
      return this.result(event);
    }

    const palmWidth = screenDistance(points[5], points[17], width, height);
    const previousPalm = this.palm;
    this.palm = palmCenter(points);
    // A busy browser can deliver two valid frames 600–700 ms apart while the
    // same closed hand is still in place. Explicit no-hand observations have
    // their own shorter timeout. Never reconnect a hand that reappears far away.
    const shortSide = Math.min(width, height);
    const recoveryDistance = this.occluded
      ? Math.max(0.85 * palmWidth, 0.075 * shortSide)
      : Math.max(1.4 * palmWidth, 0.18 * shortSide);
    const distant =
      (this.occluded || expired) &&
      previousPalm &&
      screenDistance(this.palm, previousPalm, width, height) > recoveryDistance;
    const disconnected = elapsed >= thresholds.frameGapMs || distant || (this.occluded && expired);
    const interrupted = this.occluded || disconnected;
    this.occluded = false;
    this.lastSeen = time;
    const tip = { x: clamp(1 - points[8].x), y: clamp(points[8].y) };
    if (interrupted) {
      this.frames = 0;
      this.trail = [];
      this.samples = [];
      if (this.phase === "holding") {
        if (disconnected) return this.finish("cancel", time);
        // Reacquisition starts from the last displayed position, including during release.
        this.anchorDrag();
      } else {
        this.x = tip.x;
        this.y = tip.y;
        this.anchor = null;
      }
    }

    const ratio = screenDistance(points[4], points[8], width, height) / palmWidth;
    const shape = fingerShape(points, width, height, palmWidth);
    const fistScore = pose?.categoryName === "Closed_Fist" ? pose.score : 0;
    const strongFist = fistScore >= thresholds.fist || shape.fist;
    const relaxed = fistScore < thresholds.fistHold && !shape.fist;
    const open = ratio >= thresholds.open && relaxed;
    const between = relaxed && ratio > thresholds.pinch && ratio < thresholds.open;
    if (this.phase === "holding") {
      if (strongFist) this.grip = "fist";
      const openPalm = pose?.categoryName === "Open_Palm" && pose.score >= 0.5;
      const opening = this.grip === "fist" ? relaxed && (openPalm || (open && shape.extended)) : open;
      // Freeze at the first opening frame. Confirmation must use the same drop point.
      if (this.confirmed(opening, time, between)) return this.finish("release", time);
      if (!this.frames) this.moveWithPalm(elapsed, width, height);
      return this.result();
    }

    this.phase = "hover";
    if (open) {
      this.frames = 0;
      if (this.anchor) this.samples = [];
      this.anchor = null;
      this.move(tip, elapsed, width, height);
      return this.result(this.swipe(time));
    }
    this.trail = [];
    if (!this.anchor) this.anchorDrag();
    else this.moveWithPalm(elapsed, width, height);
    if (this.confirmed(strongFist || ratio <= thresholds.pinch, time, between)) {
      this.phase = "holding";
      this.grip = strongFist ? "fist" : "pinch";
      this.frames = 0;
      this.anchorDrag();
      return this.result("grab");
    }
    return this.result();
  }
}
