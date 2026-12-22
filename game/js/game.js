// Turbo Tropic Kart — race orchestration: input, physics, AI rivals,
// laps, positions, items, camera, HUD and the staged screenshot scenes.

import { buildTrack, buildScenery, trackPoint, nearestSample, seeded, ROAD_HALF, SAMPLES } from './track.js';
import { Scene } from './render3d.js';
import { RACERS, makeKart, drawKart } from './karts.js';
import { ITEM_DEFS, makeItemBoxes, makeBoostPads, drawItem, drawItemBox, drawOilSlick, drawRocket } from './items.js';

const TOTAL_LAPS = 3;
const canvas = document.getElementById('view');
const ctx = canvas.getContext('2d');
const el = (id) => document.getElementById(id);
const hud = {
  lap: el('lap-line'), pos: el('pos-line'), time: el('time-line'),
  speed: el('speed-num'), boost: el('boost-fill'), drift: el('drift-label'),
  itemIcon: el('item-icon'), itemName: el('item-name'),
  banner: el('center-banner'), toast: el('toast'),
  menu: el('menu'), finish: el('finish-panel'),
  finishTitle: el('finish-title'), finishList: el('finish-list'),
  minimap: el('minimap').getContext('2d'),
};

const track = buildTrack();
const scenery = buildScenery(track);
const rand = seeded(987654321);
let boxes = makeItemBoxes(track);
const pads = makeBoostPads(track);
let karts = [];
let slicks = [];
let rockets = [];
let confetti = [];
let state = 'menu';           // menu | countdown | racing | finished | shot
let paused = false;
let muted = false;
let countdownT = 0;
let raceTime = 0;
let bannerT = 0;
let toastT = 0;
let goT = 0;
let finishShownT = 0;
let camYawOff = 0;
let camZoom = 1;
let audioCtx = null;
const keys = new Set();

const player = () => karts[0];
const wrapDelta = (d) => {
  while (d > SAMPLES / 2) d -= SAMPLES;
  while (d < -SAMPLES / 2) d += SAMPLES;
  return d;
};
const fmtTime = (t) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
};
const ordinal = (n) => ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'][n - 1] || `${n}th`;

function beep(freq, dur = 0.14, type = 'square', gain = 0.05) {
  if (muted) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    osc.connect(g).connect(audioCtx.destination);
    osc.start(); osc.stop(audioCtx.currentTime + dur);
  } catch { /* sound is decoration; never break the race for it */ }
}

function showToast(text, dur = 2.2) {
  hud.toast.textContent = text;
  toastT = dur;
}
function showBanner(text, dur = 1) {
  hud.banner.textContent = text;
  bannerT = dur;
}

// Grid: rivals fill the front rows, the player starts last and fights through.
function placeOnGrid() {
  karts = RACERS.map((_, i) => makeKart(i));
  const order = [6, 3, 1, 5, 2, 4, 7, 0];
  order.forEach((slot, gridPos) => {
    const row = Math.floor(gridPos / 2);
    const side = gridPos % 2 === 0 ? -3.6 : 3.6;
    const kart = karts[slot];
    kart.s = -10 - row * 7 - (slot === 0 ? 1.6 : 0);
    kart.lateral = side;
    const p = trackPoint(track, kart.s, side);
    kart.x = p.x; kart.z = p.z; kart.y = p.y; kart.yaw = p.yaw;
    kart.nearIndex = ((Math.round(kart.s) % SAMPLES) + SAMPLES) % SAMPLES;
    kart.aiItemT = 6 + slot * 2.3;
  });
  boxes = makeItemBoxes(track);
  slicks = []; rockets = []; confetti = [];
  raceTime = 0; goT = 0; finishShownT = 0;
}

function startRace() {
  placeOnGrid();
  state = 'countdown';
  countdownT = 3.6;
  paused = false;
  hud.menu.hidden = true;
  hud.finish.hidden = true;
  showToast('PELICAN BAY CIRCUIT — 3 LAPS', 3);
  beep(440, 0.12);
}

function standings() {
  return [...karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.s - a.s;
  });
}
function positionOf(kart) {
  return standings().indexOf(kart) + 1;
}

function grantItem(kart) {
  if (kart.item) return;
  kart.item = drawItem(positionOf(kart), rand);
  if (kart.isPlayer) {
    showToast(`ITEM: ${ITEM_DEFS[kart.item].label}!  SPACE TO USE`);
    beep(880, 0.12, 'triangle', 0.07);
  }
}

function dropOil(kart) {
  const back = 3.4;
  slicks.push({
    x: kart.x - Math.sin(kart.yaw) * back,
    z: kart.z - Math.cos(kart.yaw) * back,
    y: kart.y, seed: rand() * 9, age: 0, owner: kart.slot,
  });
  if (slicks.length > 14) slicks.shift();
}

function fireRocket(kart) {
  const ahead = standings().filter((k) => k !== kart && k.s > kart.s && !k.finished);
  const target = ahead.length ? ahead[ahead.length - 1] : null;
  rockets.push({
    x: kart.x + Math.sin(kart.yaw) * 3, z: kart.z + Math.cos(kart.yaw) * 3,
    y: kart.y + 0.9, yaw: kart.yaw, s: kart.s + 4, lateral: kart.lateral,
    owner: kart.slot, target: target ? target.slot : -1, age: 0,
  });
}

function useItem(kart) {
  if (!kart.item || kart.spinT > 0) return;
  const item = kart.item;
  kart.item = null;
  if (item === 'turbo') {
    kart.boostT = Math.max(kart.boostT, 2.4);
    if (kart.isPlayer) { showToast('TURBO BOOST!'); beep(220, 0.35, 'sawtooth', 0.06); }
  } else if (item === 'shield') {
    kart.shieldT = 7;
    if (kart.isPlayer) { showToast('SHIELD UP!'); beep(660, 0.2, 'triangle', 0.07); }
  } else if (item === 'oil') {
    dropOil(kart);
    if (kart.isPlayer) { showToast('OIL SLICK DROPPED!'); beep(330, 0.18, 'triangle', 0.06); }
  } else if (item === 'rocket') {
    fireRocket(kart);
    if (kart.isPlayer) { showToast('ROCKET AWAY!'); beep(520, 0.3, 'sawtooth', 0.06); }
  }
}

function hitKart(kart, source) {
  if (kart.shieldT > 0) {
    kart.shieldT = 0;
    if (kart.isPlayer) showToast('SHIELD BLOCKED IT!');
    return;
  }
  kart.spinT = 1.5;
  kart.speed = Math.min(kart.speed, 5);
  kart.boostT = 0;
  if (kart.isPlayer) { showToast(source === 'oil' ? 'OIL! YOU SPUN OUT!' : 'ROCKET HIT! YOU SPUN OUT!'); beep(160, 0.4, 'sawtooth', 0.07); }
}

function stepPlayer(dt) {
  const p = player();
  const up = keys.has('KeyW') || keys.has('ArrowUp');
  const down = keys.has('KeyS') || keys.has('ArrowDown');
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  const driftKey = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const near = nearestSample(track, p.x, p.z, p.nearIndex);
  p.nearIndex = near.index;
  p.lateral = near.lateral;
  const offroad = Math.abs(near.lateral) > ROAD_HALF + 0.6;

  let maxSpeed = offroad ? 15 : 34;
  if (p.boostT > 0) maxSpeed = 47;
  if (p.spinT > 0) maxSpeed = 6;

  if (up) p.speed += (p.boostT > 0 ? 30 : 21) * dt;
  else if (down) p.speed -= 26 * dt;
  else p.speed -= p.speed * 0.55 * dt;
  if (down && p.speed < -10) p.speed = -10;
  if (p.speed > maxSpeed) p.speed = Math.max(maxSpeed, p.speed - 26 * dt);

  const steer = (left ? -1 : 0) + (right ? 1 : 0);
  p.steerVis = steer;
  const grip = Math.max(0.38, Math.min(1, Math.abs(p.speed) / 13));
  const drifting = driftKey && steer !== 0 && p.speed > 16 && p.spinT <= 0;
  if (drifting) {
    p.drift = Math.min(1, p.drift + dt * 0.85);
    p.speed -= 3.2 * dt;
  } else {
    if (p.drift > 0.35 && p.spinT <= 0) {
      p.boostT = Math.max(p.boostT, 0.7 + p.drift * 1.3);
      showToast('DRIFT BOOST!');
      beep(300, 0.25, 'sawtooth', 0.05);
    }
    p.drift = 0;
  }
  if (p.spinT <= 0) {
    p.yaw += steer * (drifting ? 2.35 : 1.72) * grip * dt * (p.speed < 0 ? -1 : 1);
  } else {
    p.yaw += 7.5 * dt;
  }

  p.x += Math.sin(p.yaw) * p.speed * dt;
  p.z += Math.cos(p.yaw) * p.speed * dt;

  // Grass slows you; the tyre wall at the edge stops you leaving the circuit.
  const after = nearestSample(track, p.x, p.z, p.nearIndex);
  const limit = ROAD_HALF + 5.5;
  if (Math.abs(after.lateral) > limit) {
    const smp = track.samples[after.index];
    const excess = after.lateral - Math.sign(after.lateral) * limit;
    p.x -= smp.nx * excess;
    p.z -= smp.nz * excess;
    p.speed *= 0.72;
    // Scrape along the wall instead of sticking to it: ease the nose
    // back toward the circuit direction so a hit never traps the kart.
    let yawErr = smp.yaw - p.yaw;
    while (yawErr > Math.PI) yawErr -= Math.PI * 2;
    while (yawErr < -Math.PI) yawErr += Math.PI * 2;
    p.yaw += yawErr * 0.22;
  }
  const delta = wrapDelta(after.index - (((Math.round(p.s) % SAMPLES) + SAMPLES) % SAMPLES));
  p.s += delta;
  p.nearIndex = after.index;
  p.lateral = after.lateral;
  const here = trackPoint(track, after.index, after.lateral);
  p.y = here.y;
}

function stepAI(kart, dt) {
  const p = player();
  const sample = track.samples[((Math.round(kart.s) % SAMPLES) + SAMPLES) % SAMPLES];
  let target = 31.5 * kart.skill;
  target -= Math.min(9, Math.abs(sample.curve) * 16);
  const gap = kart.s - p.s;
  if (gap < -70) target += 2.4;        // rubber-band: trailers stay in the fight
  if (gap > 90) target -= 1.8;
  if (kart.boostT > 0) target = 44;
  if (kart.spinT > 0) target = 4;
  kart.speed += Math.max(-30 * dt, Math.min(17 * dt, target - kart.speed));
  kart.s += (kart.speed / track.step) * dt;
  const lane = Math.sin(kart.s * 0.021 + kart.laneSeed) * 4.6;
  kart.lateral += (lane - kart.lateral) * Math.min(1, dt * 1.4);
  const pt = trackPoint(track, kart.s, kart.lateral);
  kart.x = pt.x; kart.z = pt.z; kart.y = pt.y;
  kart.yaw = pt.yaw + Math.sin(kart.s * 0.021 + kart.laneSeed) * 0.06;
  kart.nearIndex = ((Math.round(kart.s) % SAMPLES) + SAMPLES) % SAMPLES;

  kart.aiItemT -= dt;
  if (kart.item && kart.aiItemT <= 0) {
    useItem(kart);
    kart.aiItemT = 7 + rand() * 8;
  }
}

function checkPickupsAndHazards(dt) {
  for (const box of boxes) {
    if (box.taken > 0) { box.taken -= dt; continue; }
    for (const kart of karts) {
      const d = Math.hypot(kart.x - box.x, kart.z - box.z);
      if (d < 2.7 && !kart.item) {
        grantItem(kart);
        box.taken = 6;
        break;
      }
    }
  }
  for (const pad of pads) {
    for (const kart of karts) {
      const ds = Math.abs(wrapDelta(kart.s - pad.s));
      if (ds < 2.4 && Math.abs(kart.lateral - pad.lateral) < 2.7 && kart.speed > 8) {
        if (kart.boostT < 0.85) {
          kart.boostT = 0.85;
          if (kart.isPlayer) showToast('BOOST PAD!', 1.1);
        }
      }
    }
  }
  for (const slick of slicks) {
    slick.age += dt;
    for (const kart of karts) {
      if (kart.slot === slick.owner && slick.age < 1.6) continue;
      if (kart.spinT > 0) continue;
      if (Math.hypot(kart.x - slick.x, kart.z - slick.z) < 2.1) {
        hitKart(kart, 'oil');
        slick.age = 999;
      }
    }
  }
  slicks = slicks.filter((s) => s.age < 26);
  for (const rocket of rockets) {
    rocket.age += dt;
    rocket.s += 95 * dt;
    const target = karts[rocket.target];
    if (target) rocket.lateral += (target.lateral - rocket.lateral) * Math.min(1, dt * 3);
    const pt = trackPoint(track, rocket.s, rocket.lateral);
    rocket.x = pt.x; rocket.z = pt.z; rocket.y = pt.y + 0.9; rocket.yaw = pt.yaw;
    for (const kart of karts) {
      if (kart.slot === rocket.owner) continue;
      if (Math.hypot(kart.x - rocket.x, kart.z - rocket.z) < 2.5) {
        hitKart(kart, 'rocket');
        rocket.age = 999;
      }
    }
  }
  rockets = rockets.filter((r) => r.age < 7);
  // Gentle kart-to-kart bumps: nobody drives through anybody.
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i], b = karts[j];
      const dx = b.x - a.x, dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.01 && d < 2.5) {
        const push = (2.5 - d) / 2;
        a.x -= (dx / d) * push; a.z -= (dz / d) * push;
        b.x += (dx / d) * push; b.z += (dz / d) * push;
      }
    }
  }
}

function updateRace(dt) {
  raceTime += dt;
  for (const kart of karts) {
    kart.boostT = Math.max(0, kart.boostT - dt);
    kart.shieldT = Math.max(0, kart.shieldT - dt);
    kart.spinT = Math.max(0, kart.spinT - dt);
  }
  stepPlayer(dt);
  for (const kart of karts) if (!kart.isPlayer) stepAI(kart, dt);
  checkPickupsAndHazards(dt);

  for (const kart of karts) {
    const lapNow = Math.floor(kart.s / SAMPLES) + 1;
    if (kart.isPlayer && lapNow > kart.lap && lapNow <= TOTAL_LAPS && state === 'racing') {
      showBanner(lapNow === TOTAL_LAPS ? 'FINAL LAP!' : `LAP ${lapNow}!`, 1.5);
      beep(740, 0.18, 'triangle', 0.07);
    }
    kart.lap = Math.max(1, Math.min(TOTAL_LAPS, lapNow));
    if (!kart.finished && kart.s >= TOTAL_LAPS * SAMPLES) {
      kart.finished = true;
      kart.finishTime = raceTime;
      if (kart.isPlayer) finishRace();
    }
  }
}

function finishRace() {
  state = 'finished';
  finishShownT = 0;
  const pos = positionOf(player());
  showBanner(`FINISH ${ordinal(pos)}!`, 3.2);
  showToast(pos === 1 ? 'YOU WIN THE PELICAN BAY CUP!' : `${ordinal(pos)} PLACE — RACE AGAIN FOR THE CUP`, 4);
  beep(880, 0.3, 'triangle', 0.08);
  setTimeout(() => beep(1174, 0.4, 'triangle', 0.08), 220);
  for (let i = 0; i < 130; i++) {
    confetti.push({
      x: Math.random(), y: -Math.random() * 0.5, vy: 0.25 + Math.random() * 0.4,
      vx: (Math.random() - 0.5) * 0.12, rot: Math.random() * 6.3,
      color: ['#ff3355', '#ffe14d', '#12b5a5', '#2277ff', '#ff7ab6'][i % 5],
    });
  }
}

function showFinishPanel() {
  const order = standings();
  const pos = positionOf(player());
  hud.finishTitle.textContent = pos === 1 ? '🏆 YOU WIN!' : `FINISH — ${ordinal(pos)}`;
  hud.finishList.innerHTML = order.map((k, i) =>
    `<li class="${k.isPlayer ? 'me' : ''}">${k.name}${k.finished ? ` — ${fmtTime(k.finishTime)}` : ''}</li>`).join('');
  hud.finish.hidden = false;
}

// ---------- scene building ----------

function edgePoint(i, lateral) {
  const idx = ((Math.round(i) % SAMPLES) + SAMPLES) % SAMPLES;
  const smp = track.samples[idx];
  return [smp.x + smp.nx * lateral, smp.y + smp.bank * lateral, smp.z + smp.nz * lateral];
}

function buildScene(time) {
  const scene = new Scene();
  const p = player();
  const camFocus = p ? p.nearIndex : 0;

  // Chequered grass apron under the whole circuit.
  for (let gx = -7; gx <= 7; gx++) {
    for (let gz = -7; gz <= 7; gz++) {
      const cx = gx * 52, cz = gz * 52;
      if (p && Math.hypot(cx - p.x, cz - p.z) > 430) continue;
      const c = (gx + gz) % 2 === 0 ? '#4cb35e' : '#45a856';
      scene.quad([cx - 26, -0.45, cz - 26], [cx + 26, -0.45, cz - 26],
                 [cx + 26, -0.45, cz + 26], [cx - 26, -0.45, cz + 26], c);
    }
  }

  for (const m of scenery.mountains) {
    scene.cone(m.x, -2, m.z, m.r, m.h, '#3d7ea6', 7);
    if (m.snow) scene.cone(m.x, m.h * 0.68, m.z, m.r * 0.34, m.h * 0.34, '#ffffff', 7);
  }
  for (const cloud of scenery.clouds) {
    scene.sphere(cloud.x, cloud.y + 26, cloud.z, cloud.r * 0.62, '#ffffff', true, 3, 7);
    scene.sphere(cloud.x + cloud.r * 0.5, cloud.y + 24, cloud.z, cloud.r * 0.44, '#f2fbff', true, 3, 7);
    scene.sphere(cloud.x - cloud.r * 0.5, cloud.y + 23, cloud.z, cloud.r * 0.38, '#e8f7ff', true, 3, 7);
  }

  // Road ribbon in a window around the player: asphalt, kerbs, dashes.
  for (let off = -36; off < 185; off++) {
    const i = camFocus + off;
    const asphalt = ((i % 2) + 2) % 2 === 0 ? '#3c4653' : '#424e5c';
    scene.quad(edgePoint(i, -ROAD_HALF), edgePoint(i, ROAD_HALF),
               edgePoint(i + 1, ROAD_HALF), edgePoint(i + 1, -ROAD_HALF), asphalt);
    const kerb = Math.floor((((i % 8) + 8) % 8) / 4) === 0 ? '#e63950' : '#f5f7fa';
    scene.quad(edgePoint(i, -ROAD_HALF - 1.3), edgePoint(i, -ROAD_HALF),
               edgePoint(i + 1, -ROAD_HALF), edgePoint(i + 1, -ROAD_HALF - 1.3), kerb);
    scene.quad(edgePoint(i, ROAD_HALF), edgePoint(i, ROAD_HALF + 1.3),
               edgePoint(i + 1, ROAD_HALF + 1.3), edgePoint(i + 1, ROAD_HALF), kerb);
    if ((((i % 6) + 6) % 6) === 0) {
      scene.quad(edgePoint(i, -0.32), edgePoint(i, 0.32),
                 edgePoint(i + 2, 0.32), edgePoint(i + 2, -0.32), '#ffe14d', true);
    }
  }

  // Chequered start/finish line.
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 9; col++) {
      const lat0 = -ROAD_HALF + col * 2;
      const dark = (row + col) % 2 === 0;
      scene.quad(edgePoint(row * 2 - 1, lat0), edgePoint(row * 2 - 1, lat0 + 2),
                 edgePoint(row * 2 + 1, lat0 + 2), edgePoint(row * 2 + 1, lat0),
                 dark ? '#14181d' : '#ffffff', true);
    }
  }

  // Boost pads: glowing orange chevrons.
  for (const pad of pads) {
    if (Math.abs(wrapDelta(pad.s - camFocus)) > 185) continue;
    for (let k = 0; k < 3; k++) {
      const s0 = pad.s - 2 + k * 1.7;
      scene.quad(edgePoint(s0, pad.lateral - 2.2), edgePoint(s0, pad.lateral + 2.2),
                 edgePoint(s0 + 1.1, pad.lateral + 2.2), edgePoint(s0 + 1.1, pad.lateral - 2.2),
                 k === 1 ? '#ffe14d' : '#ff8a00', true);
    }
    const pt = trackPoint(track, pad.s, pad.lateral);
    scene.label(pt.x, pt.y + 2.6, pt.z, 'BOOST »»', 1.0, '#ffffff', 'rgba(230,110,0,0.85)');
  }

  // Finish gantry with banner, flags and a grandstand beside the straight.
  if (Math.abs(wrapDelta(0 - camFocus)) < 200) {
    for (const side of [-1, 1]) {
      const base = trackPoint(track, 0, side * (ROAD_HALF + 2.4));
      scene.box(base.x, base.y, base.z, 1.1, 11.5, 1.1, base.yaw, '#08324a');
      scene.sphere(base.x, base.y + 12.1, base.z, 0.85, side < 0 ? '#ff3355' : '#ffe14d', true);
    }
    const mid = trackPoint(track, 0, 0);
    scene.box(mid.x, mid.y + 9.2, mid.z, (ROAD_HALF + 2.4) * 2, 2.7, 0.7, mid.yaw + Math.PI / 2, '#c62b5e', '#ff5d8f');
    scene.label(mid.x, mid.y + 10.6, mid.z, '★ FINISH ★', 2.5, '#ffffff');
    // Grandstand: stepped benches with a dotted crowd.
    const stand = trackPoint(track, -16, -27);
    for (let step = 0; step < 4; step++) {
      const pt = trackPoint(track, -16, -24 - step * 3.4);
      scene.box(pt.x, pt.y + step * 1.5, pt.z, 34, 1.5, 3.4, pt.yaw + Math.PI / 2,
        ['#2277ff', '#ff3355', '#ffb52e', '#12b5a5'][step]);
    }
    const crowdRand = seeded(4242);
    for (let i = 0; i < 90; i++) {
      const pt = trackPoint(track, -30 + crowdRand() * 28, -24 - Math.floor(crowdRand() * 4) * 3.4);
      scene.box(pt.x, pt.y + 1.9 + crowdRand() * 4.4, pt.z, 0.85, 0.95, 0.85, 0,
        ['#ffe14d', '#ffffff', '#ff7ab6', '#7df2ff', '#ffb52e'][i % 5]);
    }
    scene.label(stand.x, stand.y + 11, stand.z, 'PELICAN BAY', 2.0, '#ffffff', 'rgba(8,50,74,0.8)');
  }

  // Scenery near the camera.
  const near = (x, z, d = 235) => !p || Math.hypot(x - p.x, z - p.z) < d;
  for (const tree of scenery.trees) {
    if (!near(tree.x, tree.z)) continue;
    scene.box(tree.x, tree.y, tree.z, 0.55, tree.h * 0.55, 0.55, 0, '#7a4a21');
    if (tree.palm) {
      scene.cone(tree.x, tree.y + tree.h * 0.52, tree.z, 3.4, 1.5, '#1faa59', 8);
      scene.sphere(tree.x, tree.y + tree.h * 0.58, tree.z, 0.7, '#8a5a2b');
    } else {
      scene.cone(tree.x, tree.y + tree.h * 0.4, tree.z, 2.6, tree.h * 0.62, '#178a4c', 8);
      scene.cone(tree.x, tree.y + tree.h * 0.68, tree.z, 1.8, tree.h * 0.5, '#1faa59', 8);
    }
  }
  for (const house of scenery.houses) {
    if (!near(house.x, house.z)) continue;
    scene.box(house.x, house.y, house.z, house.w, 4.6, house.w * 0.85, house.yaw, house.color);
    scene.cone(house.x, house.y + 4.6, house.z, house.w * 0.72, 3.1, '#c62b5e', 4);
  }
  for (const rock of scenery.rocks) {
    if (!near(rock.x, rock.z)) continue;
    scene.sphere(rock.x, rock.y + rock.r * 0.4, rock.z, rock.r, '#8d99a6');
  }
  for (const lamp of scenery.lamps) {
    if (!near(lamp.x, lamp.z)) continue;
    scene.box(lamp.x, lamp.y, lamp.z, 0.32, 6.4, 0.32, 0, '#33414e');
    scene.sphere(lamp.x, lamp.y + 6.8, lamp.z, 0.62, '#fff3b0', true);
  }
  const boardWords = ['TURBO!', 'DRIFT » BOOST', 'ITEMS AHEAD ?', 'PELICAN BAY', 'OIL = SPIN!', 'FINAL LAP →'];
  for (const board of scenery.boards) {
    if (!near(board.x, board.z)) continue;
    scene.box(board.x, board.y, board.z, 0.4, 3.4, 0.4, 0, '#33414e');
    scene.box(board.x, board.y + 3.2, board.z, 7.6, 2.5, 0.35, board.yaw + Math.PI / 2, '#08324a', '#0d4a6e');
    scene.label(board.x, board.y + 4.45, board.z, boardWords[board.slot % boardWords.length], 1.15, '#ffe14d');
  }

  for (const box of boxes) {
    if (box.taken > 0) continue;
    if (Math.abs(wrapDelta(box.s - camFocus)) > 185) continue;
    drawItemBox(scene, box, time);
  }
  for (const slick of slicks) drawOilSlick(scene, slick);
  for (const rocket of rockets) drawRocket(scene, rocket);
  for (const kart of karts) drawKart(scene, kart, time);
  return scene;
}

function cameraFor(time) {
  const p = player();
  if (state === 'menu' && p) {
    const sway = Math.sin(time * 0.22) * 7;
    const focus = trackPoint(track, -12, 0);
    const eye = trackPoint(track, -54, 13 + sway);
    return {
      x: eye.x, y: eye.y + 13, z: eye.z,
      yaw: Math.atan2(focus.x - eye.x, focus.z - eye.z),
      pitch: 0.30, focal: 0.92,
    };
  }
  const yaw = p.yaw + camYawOff;
  const dist = 13.5 * camZoom;
  return {
    x: p.x - Math.sin(yaw) * dist,
    y: p.y + 6.4 * camZoom,
    z: p.z - Math.cos(yaw) * dist,
    yaw, pitch: 0.30, focal: 0.92,
  };
}

function drawMinimap() {
  const c = hud.minimap;
  const w = 190, h = 150;
  c.clearRect(0, 0, w, h);
  const sx = (x) => w / 2 + x * 0.52;
  const sz = (z) => h / 2 + z * 0.46;
  c.beginPath();
  track.samples.forEach((smp, i) => {
    if (i % 4) return;
    if (i === 0) c.moveTo(sx(smp.x), sz(smp.z));
    else c.lineTo(sx(smp.x), sz(smp.z));
  });
  c.closePath();
  c.strokeStyle = '#ffffff'; c.lineWidth = 7; c.stroke();
  c.strokeStyle = '#3c4653'; c.lineWidth = 4.5; c.stroke();
  const start = track.samples[0];
  c.fillStyle = '#ffe14d';
  c.fillRect(sx(start.x) - 4, sz(start.z) - 4, 8, 8);
  for (const kart of karts) {
    c.beginPath();
    c.arc(sx(kart.x), sz(kart.z), kart.isPlayer ? 6 : 4.5, 0, Math.PI * 2);
    c.fillStyle = kart.body; c.fill();
    c.lineWidth = 2; c.strokeStyle = '#ffffff'; c.stroke();
  }
}

function updateHud() {
  const p = player();
  if (!p) return;
  hud.lap.textContent = `LAP ${p.lap}/${TOTAL_LAPS}`;
  hud.pos.textContent = `POS ${positionOf(p)}/8`;
  hud.time.textContent = `TIME ${fmtTime(raceTime)}`;
  hud.speed.textContent = String(Math.round(Math.abs(p.speed) * 3.6));
  hud.boost.style.width = `${Math.round(Math.max(p.drift, Math.min(1, p.boostT / 2.4)) * 100)}%`;
  hud.drift.textContent = p.boostT > 0 ? 'TURBO!' : p.drift > 0.05 ? 'DRIFTING… RELEASE FOR BOOST' : 'SHIFT = DRIFT';
  if (p.item) {
    hud.itemIcon.textContent = ITEM_DEFS[p.item].icon;
    hud.itemIcon.style.background = ITEM_DEFS[p.item].color;
    hud.itemName.textContent = ITEM_DEFS[p.item].label;
  } else {
    hud.itemIcon.textContent = '?';
    hud.itemIcon.style.background = 'linear-gradient(145deg,#ffb52e,#ff5d8f)';
    hud.itemName.textContent = 'NO ITEM';
  }
  hud.banner.style.display = bannerT > 0 ? 'block' : 'none';
  hud.toast.style.display = toastT > 0 ? 'block' : 'none';
  drawMinimap();
}

function drawConfetti(dt) {
  if (!confetti.length) return;
  for (const bit of confetti) {
    bit.y += bit.vy * dt;
    bit.x += bit.vx * dt + Math.sin(bit.rot) * 0.0006;
    bit.rot += dt * 6;
    if (bit.y > 1.05) bit.y = -0.05;
    ctx.save();
    ctx.translate(bit.x * canvas.width, bit.y * canvas.height);
    ctx.rotate(bit.rot);
    ctx.fillStyle = bit.color;
    ctx.fillRect(-7, -4, 14, 8);
    ctx.restore();
  }
}

// ---------- staged screenshot scenes (real renders, frozen poses) ----------

function placeKart(kart, s, lateral, speed) {
  kart.s = s; kart.lateral = lateral; kart.speed = speed;
  const pt = trackPoint(track, s, lateral);
  kart.x = pt.x; kart.z = pt.z; kart.y = pt.y; kart.yaw = pt.yaw;
  kart.nearIndex = ((Math.round(s) % SAMPLES) + SAMPLES) % SAMPLES;
  kart.lap = Math.max(1, Math.min(TOTAL_LAPS, Math.floor(s / SAMPLES) + 1));
}

function stageShot(n) {
  placeOnGrid();
  hud.menu.hidden = true;
  hud.finish.hidden = true;
  state = 'shot';
  camYawOff = 0; camZoom = 1;
  const p = player();
  if (n === 1) {
    raceTime = 0;
    showBanner('3', 99);
    showToast('TURBO TROPIC KART — ON THE GRID!', 99);
  } else if (n === 2) {
    raceTime = 38.4;
    placeKart(p, 140, -1.5, 29);
    p.item = 'turbo';
    placeKart(karts[6], 149, 3.4, 30);
    placeKart(karts[3], 146, -4.2, 29);
    placeKart(karts[1], 133, 4.4, 28);
    placeKart(karts[5], 129, -3.2, 27);
    placeKart(karts[2], 124, 1.8, 27);
    placeKart(karts[4], 119, -4.6, 26);
    placeKart(karts[7], 114, 3.8, 25);
    showToast('ITEM BOXES AHEAD — GRAB ONE!', 99);
  } else if (n === 3) {
    raceTime = 74.2;
    placeKart(p, SAMPLES + 252, 0.6, 45);
    p.boostT = 2.2; p.shieldT = 5; p.item = 'rocket';
    placeKart(karts[6], SAMPLES + 264, -3.4, 31);
    placeKart(karts[3], SAMPLES + 259, 4.6, 12);
    karts[3].spinT = 1.2;
    placeKart(karts[1], SAMPLES + 243, -4.6, 28);
    placeKart(karts[5], SAMPLES + 238, 3.4, 27);
    placeKart(karts[2], SAMPLES + 230, -2.4, 26);
    placeKart(karts[4], SAMPLES + 222, 4.6, 25);
    placeKart(karts[7], SAMPLES + 214, -4.8, 24);
    const oilPt = trackPoint(track, SAMPLES + 256, 4.4);
    slicks = [{ x: oilPt.x, z: oilPt.z, y: oilPt.y, seed: 3, age: 3, owner: 0 }];
    fireRocket(p);
    p.item = 'rocket';
    showToast('LAP 2 — TURBO + SHIELD, OIL SPUN LAGOON!', 99);
  } else {
    raceTime = 118.6;
    placeKart(p, TOTAL_LAPS * SAMPLES + 4, 0, 38);
    p.finished = true; p.finishTime = 118.6; p.lap = TOTAL_LAPS;
    placeKart(karts[6], TOTAL_LAPS * SAMPLES - 8, 4.6, 30);
    placeKart(karts[3], TOTAL_LAPS * SAMPLES - 13, -4.6, 29);
    placeKart(karts[1], TOTAL_LAPS * SAMPLES - 30, -4.4, 28);
    placeKart(karts[5], TOTAL_LAPS * SAMPLES - 44, 2.4, 27);
    placeKart(karts[2], TOTAL_LAPS * SAMPLES - 58, -2.2, 26);
    placeKart(karts[4], TOTAL_LAPS * SAMPLES - 72, 4.6, 25);
    placeKart(karts[7], TOTAL_LAPS * SAMPLES - 86, -4.8, 24);
    camZoom = 1.5;
    showBanner('FINISH 1st!', 99);
    showToast('YOU WIN THE PELICAN BAY CUP!', 99);
    for (let i = 0; i < 110; i++) {
      confetti.push({
        x: (i * 0.618) % 1, y: ((i * 0.37) % 0.85), vy: 0.3, vx: 0,
        rot: i * 1.3, color: ['#ff3355', '#ffe14d', '#12b5a5', '#2277ff', '#ff7ab6'][i % 5],
      });
    }
  }
  updateHud();
}

// ---------- input ----------

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'Space' && state === 'racing') useItem(player());
  if (e.code === 'Enter' && state === 'menu') startRace();
  if (e.code === 'KeyR' && state !== 'menu') startRace();
  if (e.code === 'KeyP') togglePause();
  if (e.code === 'KeyM') toggleMute();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

let dragging = false, lastMouseX = 0;
canvas.addEventListener('pointerdown', (e) => { dragging = true; lastMouseX = e.clientX; });
window.addEventListener('pointerup', () => { dragging = false; camYawOff *= 0.4; });
window.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  camYawOff = Math.max(-1.15, Math.min(1.15, camYawOff + (e.clientX - lastMouseX) * 0.005));
  lastMouseX = e.clientX;
});
canvas.addEventListener('wheel', (e) => {
  camZoom = Math.max(0.72, Math.min(1.55, camZoom + Math.sign(e.deltaY) * 0.09));
}, { passive: true });

function togglePause() {
  if (state !== 'racing' && state !== 'countdown') return;
  paused = !paused;
  showBanner(paused ? 'PAUSED' : '', paused ? 99 : 0);
  el('pause-btn').textContent = paused ? 'RESUME' : 'PAUSE';
}
function toggleMute() {
  muted = !muted;
  el('mute-btn').textContent = muted ? 'SOUND OFF' : 'SOUND ON';
}
el('start-btn').addEventListener('click', startRace);
el('again-btn').addEventListener('click', startRace);
el('restart-btn').addEventListener('click', () => { if (state !== 'menu') startRace(); });
el('pause-btn').addEventListener('click', togglePause);
el('mute-btn').addEventListener('click', toggleMute);

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

// ---------- main loop ----------

placeOnGrid();
const shotParam = new URLSearchParams(location.search).get('shot');
if (shotParam) stageShot(Math.max(1, Math.min(4, parseInt(shotParam, 10) || 1)));

let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  const time = now / 1000;
  if (!paused) {
    bannerT = Math.max(0, bannerT - dt);
    toastT = Math.max(0, toastT - dt);
    if (state === 'countdown') {
      const before = Math.ceil(countdownT);
      countdownT -= dt;
      const after = Math.ceil(countdownT);
      if (after !== before && after > 0) beep(440, 0.12);
      if (countdownT <= 0) {
        state = 'racing';
        showBanner('GO!', 0.9);
        beep(880, 0.35, 'square', 0.07);
      } else {
        hud.banner.textContent = String(Math.ceil(countdownT));
        bannerT = Math.max(bannerT, 0.2);
      }
    } else if (state === 'racing') {
      updateRace(dt);
    } else if (state === 'finished') {
      finishShownT += dt;
      for (const kart of karts) if (!kart.isPlayer) stepAI(kart, dt);
      const p = player();
      p.speed = Math.max(0, p.speed - 9 * dt);
      p.x += Math.sin(p.yaw) * p.speed * dt;
      p.z += Math.cos(p.yaw) * p.speed * dt;
      p.nearIndex = nearestSample(track, p.x, p.z, p.nearIndex).index;
      if (finishShownT > 1.6 && hud.finish.hidden) showFinishPanel();
    }
  }
  const scene = buildScene(time);
  scene.render(ctx, canvas.width, canvas.height, cameraFor(time));
  drawConfetti(state === 'shot' ? 0 : dt);
  updateHud();
}
requestAnimationFrame(frame);

// Small handle for automated playtests: read state, start, use an item.
window.__kart = {
  get state() { return state; },
  get player() {
    const p = player();
    const trackYaw = track.samples[p.nearIndex].yaw;
    return { s: p.s, lap: p.lap, speed: p.speed, item: p.item, pos: positionOf(p),
      finished: p.finished, lateral: p.lateral, yaw: p.yaw, trackYaw, boostT: p.boostT };
  },
  start: startRace,
  useItem: () => useItem(player()),
  warp: (s, lateral = 0) => placeKart(player(), s, lateral, 26),
  stageShot,
};
