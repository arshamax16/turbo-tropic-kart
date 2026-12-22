// Item boxes, the three items they grant, oil slicks and boost pads.
// Items are the comeback engine: trailing racers draw stronger help.

import { trackPoint, seeded } from './track.js';

export const ITEM_DEFS = {
  turbo:  { label: 'TURBO',  icon: '»', color: '#ff8a00' },
  shield: { label: 'SHIELD', icon: '◉', color: '#22b8e6' },
  oil:    { label: 'OIL SLICK', icon: '●', color: '#5b4a8a' },
  rocket: { label: 'ROCKET', icon: '▲', color: '#ff3355' },
};

// Rows of floating prize boxes across the road at four points on the lap.
export function makeItemBoxes(track) {
  const boxes = [];
  const rows = [26, 148, 268, 392];
  for (const s of rows) {
    for (const lateral of [-5.2, 0, 5.2]) {
      const p = trackPoint(track, s, lateral);
      boxes.push({ s, lateral, x: p.x, z: p.z, y: p.y, taken: 0 });
    }
  }
  return boxes;
}

// Chevron boost pads on the racing line: free speed for a clean line.
export function makeBoostPads(track) {
  const pads = [];
  for (const s of [72, 196, 318, 428]) {
    for (const lateral of [-2.6, 2.6]) pads.push({ s, lateral });
  }
  return pads;
}

// Position-weighted draw: leaders mostly get defence, trailers get rockets.
export function drawItem(position, rand) {
  const r = rand();
  if (position <= 2) return r < 0.45 ? 'shield' : r < 0.8 ? 'oil' : 'turbo';
  if (position <= 5) return r < 0.4 ? 'turbo' : r < 0.7 ? 'shield' : r < 0.88 ? 'oil' : 'rocket';
  return r < 0.38 ? 'rocket' : r < 0.78 ? 'turbo' : 'shield';
}

export function drawItemBox(scene, box, time) {
  const spin = time * 1.9 + box.s;
  const bobY = box.y + 1.55 + Math.sin(time * 2.6 + box.s) * 0.22;
  scene.box(box.x, bobY - 0.75, box.z, 1.5, 1.5, 1.5, spin, '#ffb52e', '#ffe14d');
  scene.box(box.x, bobY - 0.78, box.z, 1.56, 0.34, 1.56, spin, '#ff5d8f');
  scene.label(box.x, bobY + 0.05, box.z, '?', 1.7, '#08324a');
}

export function drawOilSlick(scene, slick) {
  const y = slick.y + 0.06;
  const pts = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const r = 1.9 + Math.sin(a * 3 + slick.seed) * 0.45;
    pts.push([slick.x + Math.sin(a) * r, y, slick.z + Math.cos(a) * r]);
  }
  scene.add(pts, 'rgba(38,26,64,0.92)', true);
  scene.label(slick.x, y + 0.9, slick.z, 'OIL!', 0.8, '#ffffff', 'rgba(60,40,110,0.8)');
}

export function drawRocket(scene, rocket) {
  const s = Math.sin(rocket.yaw), c = Math.cos(rocket.yaw);
  scene.box(rocket.x, rocket.y, rocket.z, 0.55, 0.55, 1.7, rocket.yaw, '#ff3355', '#ffffff');
  const tip = [rocket.x + s * 1.35, rocket.y + 0.28, rocket.z + c * 1.35];
  scene.tri([rocket.x - c * 0.4, rocket.y, rocket.z + s * 0.4],
            [rocket.x + c * 0.4, rocket.y, rocket.z - s * 0.4], tip, '#ffe14d', true);
  const tail = [rocket.x - s * 1.7, rocket.y + 0.28, rocket.z - c * 1.7];
  scene.tri([rocket.x - c * 0.34, rocket.y + 0.05, rocket.z + s * 0.34],
            [rocket.x + c * 0.34, rocket.y + 0.05, rocket.z - s * 0.34], tail, '#ff8a00', true);
  scene.label(rocket.x, rocket.y + 1.5, rocket.z, 'ROCKET!', 0.85, '#ffffff', 'rgba(198,43,94,0.85)');
}

export { seeded };
