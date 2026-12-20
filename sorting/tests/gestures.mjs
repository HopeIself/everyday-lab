// Run from the code directory: node --test tests/gestures.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { GestureEngine, thresholds } from '../vision/gesture.js';

// Synthetic landmarks isolate geometric and temporal decisions from model accuracy.
function frame(time, ratio = 0.9, x = 0.5, y = 0.4, opts = {}) {
  const { width = 640, height = 480, scale = 0.18, vertical = false } = opts;
  const points = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  points[5].x = 0.4;
  points[17].x = 0.4 + scale;
  points[8] = { x: 1 - x, y, z: 0 };
  points[4] = { x: 1 - x, y, z: 0 };
  if (vertical) points[4].y += ratio * scale * width / height;
  else points[4].x += ratio * scale;
  return { points, time, width, height };
}
const blank = time => ({ points: null, time, width: 640, height: 480 });
const run = (engine, frames) => frames.map(f => engine.update(f)).map(r => r.event).filter(Boolean);
const closed = [0, 34, 68].map(t => frame(t, 0.2));
const opened = [100, 134, 168].map(t => frame(t, 0.8));

test('镜像坐标只反转横轴', () => {
  const state = new GestureEngine().update(frame(0, 0.9, 0.8, 0.2));
  assert.ok(Math.abs(state.x - 0.8) < 1e-9 && Math.abs(state.y - 0.2) < 1e-9);
  assert.equal(state.phase, 'hover');
});
test('持续闭合只抓取一次，持续张开只释放一次', () => {
  const engine = new GestureEngine();
  assert.deepEqual(run(engine, [...closed, ...opened, frame(206)]), ['grab', 'release']);
});
test('单帧误判、较短的连续闭合、间断闭合均不能触发', () => {
  const engine = new GestureEngine();
  const values = [[0, 0.2], [10, 0.2], [25, 0.2], [45, 0.8], [74, 0.2], [180, 0.8]];
  assert.deepEqual(run(engine, values.map(([t, r]) => frame(t, r))), []);
});
test('极低采样率仅两帧闭合也不能触发', () => {
  assert.deepEqual(run(new GestureEngine(), [frame(0, 0.2), frame(130, 0.2)]), []);
});
test('磁滞区维持已有状态', () => {
  const engine = new GestureEngine();
  run(engine, closed);
  assert.deepEqual(run(engine, [90, 140, 190, 240].map(t => frame(t, 0.56))), []);
  assert.equal(engine.phase, 'holding');
});
test('宽屏画面的纵向距离及不同掌宽保持尺度一致', () => {
  for (const scale of [0.08, 0.25]) {
    const opts = { width: 1280, height: 480, scale, vertical: true };
    assert.deepEqual(run(new GestureEngine(), [0, 35, 70].map(t => frame(t, 0.28, 0.5, 0.3, opts))), ['grab']);
  }
});
test('短时遮挡冻结持物，重新看见闭合手后可以正常释放', () => {
  const engine = new GestureEngine();
  run(engine, closed);
  const held = engine.result();
  assert.deepEqual(engine.update(blank(108)), held);
  const later = [frame(150, 0.18), ...[185, 220, 255].map(t => frame(t, 0.9))];
  assert.deepEqual(run(engine, later), ['release']);
});
test('短时遮挡后原地张手，在已冻结的位置连续确认释放', () => {
  const engine = new GestureEngine();
  run(engine, closed);
  const before = engine.result();
  assert.deepEqual(run(engine, [blank(100), frame(145, 0.8, 0.85), frame(180, 0.8, 0.85), frame(220, 0.8, 0.85)]), ['release']);
  assert.equal(engine.x, before.x);
});
test('持续未检出手、长时间无新帧和重现过远都取消一次', () => {
  const last = closed.at(-1).time;
  const deadline = last + thresholds.lostMs;
  for (const frames of [
    [blank(150), blank(deadline), blank(deadline + 50)],
    [blank(150), frame(deadline + 10, 0.1)],
    [frame(last + thresholds.frameGapMs, 0.1)],
    [shiftPalm(frame(last + 692, 0.1), 0.30, 0)]
  ]) {
    const engine = new GestureEngine();
    run(engine, closed);
    assert.deepEqual(run(engine, frames), ['cancel']);
  }
});
test('浏览器卡顿但相邻有效帧掌心仍在原处时，保留标本直到张手', () => {
  const engine = new GestureEngine();
  run(engine, closed);
  const anchor = engine.result();
  // Reproduce the 692 ms gap observed in a real browser during a stationary grip.
  assert.deepEqual(run(engine, [frame(760, 0.43), frame(829, 0.42)]), []);
  assert.equal(engine.phase, 'holding');
  assert.deepEqual(run(engine, [1370, 1890, 2380].map(t => frame(t, 1.1, 0.81, 0.2))), ['release']);
  assert.equal(engine.x, anchor.x);
  assert.equal(engine.y, anchor.y);
});
test('左右横挥可区分且冷却期抑制来回重复', () => {
  for (const dir of [-1, 1]) {
    const engine = new GestureEngine();
    const frames = Array.from({ length: 16 }, (_, i) => frame(i * 25, 1, 0.5 + dir * Math.min(i, 8) * 0.05));
    frames.push(...Array.from({ length: 8 }, (_, i) => frame(400 + i * 25, 1, 0.5 + dir * (0.4 - i * 0.06))));
    assert.deepEqual(run(engine, frames), [dir > 0 ? 'swipeRight' : 'swipeLeft']);
  }
});
test('垂直移动、缓慢小范围移动和持物横移均不触发横挥', () => {
  const vertical = Array.from({ length: 10 }, (_, i) => frame(i * 30, 1, 0.5, 0.2 + 0.05 * i));
  const slow = Array.from({ length: 20 }, (_, i) => frame(i * 60, 1, 0.4 + i * 0.012));
  const drag = [...closed, ...Array.from({ length: 8 }, (_, i) => frame(100 + i * 30, 0.2, 0.35 + i * 0.06))];
  assert.deepEqual(run(new GestureEngine(), vertical), []);
  assert.deepEqual(run(new GestureEngine(), slow), []);
  assert.deepEqual(run(new GestureEngine(), drag), ['grab']);
});
test('异常关键点与退化掌宽视为丢手', () => {
  const invalid = frame(0);
  invalid.points[8].x = NaN;
  const flat = frame(1);
  flat.points[17] = flat.points[5];
  const engine = new GestureEngine();
  for (const f of [invalid, flat]) assert.equal(engine.update(f).phase, 'absent');
});

// Translate the rigid palm independently from the fingertips.
function shiftPalm(sample, dx, dy) {
  for (const index of [0, 5, 9, 13, 17]) {
    sample.points[index].x -= dx;
    sample.points[index].y += dy;
  }
  return sample;
}

test('弯曲食指时抓住上一次瞄准的位置', () => {
  const engine = new GestureEngine();
  engine.update(frame(0, 1, 0.38, 0.3));
  const pose = [35, 70, 105].map(t => frame(t, 0.2, 0.59, 0.56));
  assert.deepEqual(run(engine, pose), ['grab']);
  assert.ok(Math.abs(engine.x - 0.38) < 1e-6);
  assert.equal(engine.y, 0.3);
});

test('持物时手指抖动保持原位，移动掌心仍能拖动', () => {
  const engine = new GestureEngine();
  run(engine, closed);
  const start = engine.result();
  for (let i=1; i<=14; i++) {
    const noise = i % 2 ? 0.002 : -0.002;
    engine.update(shiftPalm(frame(68+i*34, 0.2, i%2 ? 0.40 : 0.61), noise, -noise));
    assert.equal(engine.x, start.x);
    assert.equal(engine.y, start.y);
  }
  for (let i=1; i<=15; i++) engine.update(shiftPalm(frame(560+i*34, 0.22), 0.20, 0.24));
  assert.ok(Math.abs(engine.x - (start.x + 0.20)) < 0.008);
  assert.ok(Math.abs(engine.y - (start.y + 0.24)) < 0.009);
});

test('开始张手时冻结投放点，确认帧中的指尖与掌心漂移不改落点', () => {
  const engine = new GestureEngine();
  run(engine, closed);
  for (let i=1; i<=10; i++) engine.update(shiftPalm(frame(68+i*33, 0.2), -0.17, 0.23));
  const before = engine.result();
  const release = [440,480,520].map(t=>shiftPalm(frame(t,1.1,0.8,0.12), -0.13, 0.21));
  assert.deepEqual(run(engine, release), ['release']);
  assert.equal(engine.x, before.x);
  assert.equal(engine.y, before.y);
});

test('短时丢手后出现在远处时取消，不能隔空结算', () => {
  const engine = new GestureEngine();
  run(engine, closed);
  assert.deepEqual(run(engine, [blank(110), shiftPalm(frame(150),.34,0)]), ['cancel']);
});

test('握拳可在指尖分离时抓取，分类暂时不确定也持续持物', () => {
  const engine = new GestureEngine();
  const withPose = (t, categoryName, score) => ({...frame(t, 0.94), pose:{categoryName, score}});
  const fist = t => withPose(t,'Closed_Fist',.86);
  assert.deepEqual(run(engine, [fist(0),fist(36),fist(72)]), ['grab']);
  assert.deepEqual(run(engine, [110,150,190].map(t=>withPose(t,'None',.8))), []);
  assert.equal(engine.phase, 'holding');
  assert.deepEqual(run(engine, [230,270,305].map(t=>withPose(t,'Open_Palm',.82))), ['release']);
});

test('单帧定位跳点和小幅悬停抖动不把光标送到别处', () => {
  const engine = new GestureEngine();
  for (let i=0;i<14;i++) engine.update(frame(i*33,1,0.5,0.5));
  for (let i=14;i<30;i++) {
    const x = i===17 ? .88 : (i%2 ? .502 : .498);
    engine.update(frame(i*33,1,x,.5));
    assert.equal(engine.x,.5);
  }
});

test('捏合、松开时单帧中间值不打断确认，持续反向动作会清除候选', () => {
  const engine = new GestureEngine();
  const ratios = [0.44,0.57,0.43,0.42, 0.75,0.56,0.73,0.78];
  assert.deepEqual(run(engine, ratios.map((r,i) => frame(i*34,r))), ['grab','release']);
  engine.reset();
  assert.deepEqual(run(engine, [.44,.57,.57,.44,.8,.44,.45].map((r,i) => frame(i*34,r))), []);
});
