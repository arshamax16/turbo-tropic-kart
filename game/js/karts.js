// The eight racers: names, colours, kart bodies and driver helmets.
// Every kart is built from shaded boxes and spheres in the 3D scene.

export const RACERS = [
  { name: 'YOU',      body: '#ff3355', trim: '#ffe14d', skill: 1.0 },
  { name: 'PELICAN',  body: '#ffb52e', trim: '#08324a', skill: 0.985 },
  { name: 'CORAL',    body: '#ff7ab6', trim: '#ffffff', skill: 0.975 },
  { name: 'LAGOON',   body: '#12b5a5', trim: '#ffe14d', skill: 0.99 },
  { name: 'MANGO',    body: '#ff7a1a', trim: '#08324a', skill: 0.965 },
  { name: 'ORCHID',   body: '#9b5de5', trim: '#ffffff', skill: 0.98 },
  { name: 'REEF',     body: '#2277ff', trim: '#7df2ff', skill: 0.995 },
  { name: 'PALM',     body: '#35c759', trim: '#08324a', skill: 0.955 },
];

export function makeKart(slot) {
  const def = RACERS[slot];
  return {
    slot, name: def.name, body: def.body, trim: def.trim, skill: def.skill,
    isPlayer: slot === 0,
    x: 0, z: 0, y: 0, yaw: 0, speed: 0,
    s: 0, lateral: 0, lap: 1, progress: 0,
    item: null, boostT: 0, shieldT: 0, spinT: 0, drift: 0,
    finished: false, finishTime: 0, laneSeed: slot * 1.7,
  };
}

function local(kart, lx, ly, lz) {
  const s = Math.sin(kart.yaw), c = Math.cos(kart.yaw);
  return [kart.x + lx * c + lz * s, kart.y + ly, kart.z - lx * s + lz * c];
}

// Draw one kart: chassis, nose, seat, spoiler, four wheels, driver, helmet.
// Boost flames and a shield bubble are added when those states are live.
export function drawKart(scene, kart, time) {
  const bob = Math.sin(time * 18 + kart.slot * 2.1) * 0.03 * Math.min(1, kart.speed / 20);
  const baseY = kart.y + 0.32 + bob;
  const yaw = kart.yaw + (kart.spinT > 0 ? Math.sin(time * 22) * 0.9 : 0);
  const ghost = { ...kart, yaw, y: baseY };

  // Soft shadow blob so karts sit on the road, not above it.
  scene.quad(local(ghost, -1.25, -0.28, -1.9), local(ghost, 1.25, -0.28, -1.9),
             local(ghost, 1.25, -0.28, 1.9), local(ghost, -1.25, -0.28, 1.9),
             'rgba(0,40,20,0.35)', true);

  // Chassis and nose cone.
  scene.box(ghost.x, baseY, ghost.z, 1.7, 0.42, 3.1, yaw, kart.body);
  const nose = local(ghost, 0, 0.1, 1.95);
  scene.box(nose[0], nose[1], nose[2], 1.05, 0.3, 0.95, yaw, kart.trim);
  const stripe = local(ghost, 0, 0.44, 0.55);
  scene.box(stripe[0], stripe[1], stripe[2], 0.55, 0.1, 2.1, yaw, kart.trim);

  // Side pods.
  for (const side of [-1, 1]) {
    const pod = local(ghost, side * 0.98, 0.05, -0.25);
    scene.box(pod[0], pod[1], pod[2], 0.42, 0.42, 1.7, yaw, kart.body);
  }

  // Seat back and rear spoiler on two struts.
  const seat = local(ghost, 0, 0.42, -0.95);
  scene.box(seat[0], seat[1], seat[2], 1.15, 0.95, 0.28, yaw, '#22303c');
  for (const side of [-1, 1]) {
    const strut = local(ghost, side * 0.62, 0.55, -1.62);
    scene.box(strut[0], strut[1], strut[2], 0.14, 0.85, 0.14, yaw, '#22303c');
  }
  const wing = local(ghost, 0, 1.38, -1.68);
  scene.box(wing[0], wing[1], wing[2], 2.05, 0.13, 0.62, yaw, kart.body, kart.trim);

  // Wheels: chunky dark boxes with bright hubs, fronts turned when steering.
  const steer = kart.isPlayer ? (kart.steerVis || 0) * 0.42 : 0;
  const wheels = [
    [-1.02, 1.18, steer], [1.02, 1.18, steer],
    [-1.06, -1.18, 0], [1.06, -1.18, 0],
  ];
  for (const [lx, lz, turn] of wheels) {
    const p = local(ghost, lx, -0.05, lz);
    scene.box(p[0], p[1], p[2], 0.46, 0.78, 0.78, yaw + turn, '#161c22');
    const hub = local(ghost, lx * 1.04, 0.16, lz);
    scene.box(hub[0], hub[1], hub[2], 0.5, 0.34, 0.34, yaw + turn, kart.trim);
  }

  // Driver: suit torso, arms to the wheel, glossy helmet with a visor.
  const torso = local(ghost, 0, 0.5, -0.45);
  scene.box(torso[0], torso[1], torso[2], 0.78, 0.72, 0.5, yaw, kart.trim);
  for (const side of [-1, 1]) {
    const arm = local(ghost, side * 0.5, 0.72, 0.12);
    scene.box(arm[0], arm[1], arm[2], 0.24, 0.24, 0.85, yaw, kart.body);
  }
  const wheel = local(ghost, 0, 0.86, 0.42);
  scene.box(wheel[0], wheel[1], wheel[2], 0.72, 0.5, 0.12, yaw, '#161c22');
  const head = local(ghost, 0, 1.52, -0.42);
  scene.sphere(head[0], head[1], head[2], 0.46, kart.body);
  const visor = local(ghost, 0, 1.56, -0.02);
  scene.box(visor[0], visor[1], visor[2], 0.66, 0.26, 0.3, yaw, '#bff3ff');

  // Exhaust flames while boosting: two flickering cones behind the kart.
  if (kart.boostT > 0) {
    for (const side of [-1, 1]) {
      const tail = local(ghost, side * 0.42, 0.28, -1.75);
      const flick = 1.5 + Math.sin(time * 40 + side) * 0.45;
      const tip = local(ghost, side * 0.42, 0.28, -1.75 - flick);
      scene.tri([tail[0] - 0.3, tail[1], tail[2]], [tail[0] + 0.3, tail[1], tail[2]], tip, '#ff8a00', true);
      scene.tri([tail[0], tail[1] - 0.3, tail[2]], [tail[0], tail[1] + 0.3, tail[2]], tip, '#ffe14d', true);
    }
  }

  // Shield bubble: a translucent sphere that reads at thumbnail size.
  if (kart.shieldT > 0) {
    scene.sphere(ghost.x, baseY + 0.85, ghost.z, 2.15, 'rgba(90,220,255,0.30)', true);
  }

  // Name plate above rival karts so the field reads in screenshots.
  if (!kart.isPlayer) {
    scene.label(ghost.x, baseY + 2.75, ghost.z, kart.name, 0.85, '#ffffff', 'rgba(4,32,48,0.72)');
  }
}
