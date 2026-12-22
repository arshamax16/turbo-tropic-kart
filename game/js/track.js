// Pelican Bay Circuit: a closed, banked, hilly loop built from control points.
// Everything here is deterministic so every race (and screenshot) matches.

const CONTROL = [
  [0, -128, 0], [72, -122, 0], [124, -86, 2], [140, -22, 5],
  [108, 24, 8], [134, 76, 6], [96, 122, 3], [36, 106, 1],
  [-6, 138, 0], [-62, 116, 2], [-118, 126, 5], [-144, 70, 9],
  [-108, 24, 12], [-138, -28, 8], [-112, -82, 4], [-56, -110, 1],
];

export const ROAD_HALF = 9;
export const SAMPLES = 480;

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    out[k] = 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t +
      (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
      (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
  }
  return out;
}

// Small seeded generator: scenery must land in the same place every load.
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildTrack() {
  const pts = [];
  const per = SAMPLES / CONTROL.length;
  for (let i = 0; i < CONTROL.length; i++) {
    const p0 = CONTROL[(i + CONTROL.length - 1) % CONTROL.length];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % CONTROL.length];
    const p3 = CONTROL[(i + 2) % CONTROL.length];
    for (let j = 0; j < per; j++) pts.push(catmull(p0, p1, p2, p3, j / per));
  }
  const samples = pts.map((p, i) => {
    const next = pts[(i + 1) % SAMPLES];
    const prev = pts[(i + SAMPLES - 1) % SAMPLES];
    let tx = next[0] - prev[0], tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len; tz /= len;
    return {
      x: p[0], z: p[1], y: p[2], tx, tz,
      nx: tz, nz: -tx,               // left-hand normal in plan view
      yaw: Math.atan2(tx, tz),
      bank: 0, curve: 0,
    };
  });
  for (let i = 0; i < SAMPLES; i++) {
    const a = samples[(i + SAMPLES - 6) % SAMPLES];
    const b = samples[(i + 6) % SAMPLES];
    let turn = b.yaw - a.yaw;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    samples[i].curve = turn;
    samples[i].bank = Math.max(-0.16, Math.min(0.16, turn * 0.55));
  }
  let length = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const a = samples[i], b = samples[(i + 1) % SAMPLES];
    length += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return { samples, length, step: length / SAMPLES };
}

// Position on the centre line (plus a sideways offset) at a fractional sample.
export function trackPoint(track, s, lateral = 0) {
  const n = track.samples.length;
  const wrapped = ((s % n) + n) % n;
  const i = Math.floor(wrapped);
  const f = wrapped - i;
  const a = track.samples[i];
  const b = track.samples[(i + 1) % n];
  const x = a.x + (b.x - a.x) * f;
  const z = a.z + (b.z - a.z) * f;
  const y = a.y + (b.y - a.y) * f;
  const nx = a.nx + (b.nx - a.nx) * f;
  const nz = a.nz + (b.nz - a.nz) * f;
  const bank = a.bank + (b.bank - a.bank) * f;
  return {
    x: x + nx * lateral,
    z: z + nz * lateral,
    y: y + bank * lateral,
    yaw: a.yaw + (b.yaw - a.yaw) * f,
    nx, nz, bank,
  };
}

// Nearest sample to a world position, searching a window around a guess so
// progress can never teleport across the infield to a parallel straight.
export function nearestSample(track, x, z, guess) {
  const n = track.samples.length;
  let best = guess, bestD = Infinity;
  for (let off = -70; off <= 70; off++) {
    const i = (((guess + off) % n) + n) % n;
    const p = track.samples[i];
    const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
    if (d < bestD) { bestD = d; best = i; }
  }
  const p = track.samples[best];
  const lateral = (x - p.x) * p.nx + (z - p.z) * p.nz;
  return { index: best, lateral, dist: Math.sqrt(bestD) };
}

export function buildScenery(track) {
  const rand = seeded(20261222);
  const trees = [], houses = [], rocks = [], lamps = [], boards = [];
  const houseColors = ['#ffd166', '#ff8fab', '#8ecae6', '#b8f1cc', '#f4a261', '#e9c46a'];
  for (let i = 0; i < SAMPLES; i += 7) {
    for (const side of [-1, 1]) {
      const r = rand();
      if (r < 0.52) {
        const lat = side * (16 + rand() * 34);
        const p = trackPoint(track, i + rand() * 5, lat);
        trees.push({ x: p.x, z: p.z, y: Math.max(0, p.y - 1.5), h: 5 + rand() * 5, palm: rand() < 0.45 });
      } else if (r < 0.62 && Math.abs(side) > 0) {
        const lat = side * (26 + rand() * 26);
        const p = trackPoint(track, i, lat);
        houses.push({ x: p.x, z: p.z, y: Math.max(0, p.y - 1), yaw: rand() * Math.PI,
          color: houseColors[Math.floor(rand() * houseColors.length)], w: 7 + rand() * 5 });
      } else if (r < 0.7) {
        const p = trackPoint(track, i + rand() * 4, side * (14 + rand() * 18));
        rocks.push({ x: p.x, z: p.z, y: Math.max(0, p.y - 0.5), r: 1.4 + rand() * 2.2 });
      }
    }
    if (i % 42 === 0) {
      const p = trackPoint(track, i, -12.5);
      lamps.push({ x: p.x, z: p.z, y: p.y, yaw: p.yaw });
    }
    if (i % 60 === 30) {
      const p = trackPoint(track, i, 13.5);
      boards.push({ x: p.x, z: p.z, y: p.y, yaw: p.yaw, slot: boards.length });
    }
  }
  const mountains = [];
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + rand() * 0.14;
    const dist = 330 + rand() * 130;
    mountains.push({ x: Math.sin(a) * dist, z: Math.cos(a) * dist,
      h: 46 + rand() * 58, r: 62 + rand() * 55, snow: rand() < 0.5 });
  }
  const clouds = [];
  for (let i = 0; i < 26; i++) {
    clouds.push({ x: (rand() - 0.5) * 640, z: (rand() - 0.5) * 640,
      y: 62 + rand() * 34, r: 13 + rand() * 20 });
  }
  return { trees, houses, rocks, lamps, boards, mountains, clouds };
}
