// A tiny software 3D renderer on a 2D canvas: collect shaded polygons,
// sort them far-to-near, paint. No library, no network, runs anywhere.

export function shade(hex, f) {
  if (hex[0] !== '#') return hex;
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
  return `rgb(${r},${g},${b})`;
}

const SUN = (() => {
  const v = [-0.45, 0.85, -0.35];
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
})();

export class Scene {
  constructor() {
    this.polys = [];
    this.labels = [];
  }

  // pts: [[x,y,z], ...] in world space. flat=true keeps the colour unshaded.
  add(pts, color, flat = false) {
    let shadeF = 1;
    if (!flat && pts.length >= 3) {
      const [a, b, c] = pts;
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const dot = Math.abs(nx * SUN[0] + ny * SUN[1] + nz * SUN[2]);
      shadeF = 0.58 + 0.52 * dot;
    }
    this.polys.push({ pts, fill: shade(color, shadeF) });
  }

  quad(a, b, c, d, color, flat = false) { this.add([a, b, c, d], color, flat); }
  tri(a, b, c, color, flat = false) { this.add([a, b, c], color, flat); }

  // Axis-aligned box rotated by yaw around its centre base.
  box(cx, cy, cz, w, h, d, yaw, color, topColor = null) {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const corner = (lx, ly, lz) => [cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c];
    const x0 = -w / 2, x1 = w / 2, z0 = -d / 2, z1 = d / 2;
    this.quad(corner(x0, h, z0), corner(x1, h, z0), corner(x1, h, z1), corner(x0, h, z1), topColor || color);
    this.quad(corner(x0, 0, z1), corner(x1, 0, z1), corner(x1, h, z1), corner(x0, h, z1), color);
    this.quad(corner(x1, 0, z0), corner(x0, 0, z0), corner(x0, h, z0), corner(x1, h, z0), color);
    this.quad(corner(x1, 0, z1), corner(x1, 0, z0), corner(x1, h, z0), corner(x1, h, z1), color);
    this.quad(corner(x0, 0, z0), corner(x0, 0, z1), corner(x0, h, z1), corner(x0, h, z0), color);
  }

  cone(cx, cy, cz, r, h, color, sides = 8) {
    const tip = [cx, cy + h, cz];
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      this.tri([cx + Math.sin(a0) * r, cy, cz + Math.cos(a0) * r],
               [cx + Math.sin(a1) * r, cy, cz + Math.cos(a1) * r], tip, color);
    }
  }

  sphere(cx, cy, cz, r, color, flat = false, rings = 5, segs = 9) {
    const pt = (i, j) => {
      const phi = (i / rings) * Math.PI;
      const th = (j / segs) * Math.PI * 2;
      return [cx + r * Math.sin(phi) * Math.sin(th), cy + r * Math.cos(phi),
              cz + r * Math.sin(phi) * Math.cos(th)];
    };
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        this.quad(pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), pt(i + 1, j), color, flat);
      }
    }
  }

  label(x, y, z, text, size, color, bg = null) {
    this.labels.push({ x, y, z, text, size, color, bg });
  }

  render(ctx, w, h, cam) {
    // Sky, sun glow and the sea/grass base under the horizon.
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#2b9fd8');
    sky.addColorStop(0.45, '#8fdcff');
    sky.addColorStop(0.62, '#d8f6ff');
    sky.addColorStop(0.63, '#57b96a');
    sky.addColorStop(1, '#2e8b47');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
    const sp = Math.sin(cam.pitch), cp = Math.cos(cam.pitch);
    const right = [cy, 0, -sy];
    const up = [sy * sp, cp, cy * sp];
    const fwd = [sy * cp, -sp, cy * cp];
    const focal = h * cam.focal;
    const project = (p) => {
      const dx = p[0] - cam.x, dy = p[1] - cam.y, dz = p[2] - cam.z;
      const cz = dx * fwd[0] + dy * fwd[1] + dz * fwd[2];
      if (cz < 0.6) return null;
      const cx = dx * right[0] + dy * right[1] + dz * right[2];
      const cyy = dx * up[0] + dy * up[1] + dz * up[2];
      return { x: w / 2 + (focal * cx) / cz, y: h / 2 - (focal * cyy) / cz, z: cz };
    };

    const drawn = [];
    for (const poly of this.polys) {
      const pts = [];
      let zSum = 0, ok = true;
      for (const p of poly.pts) {
        const q = project(p);
        if (!q) { ok = false; break; }
        pts.push(q); zSum += q.z;
      }
      if (!ok) continue;
      const z = zSum / pts.length;
      if (z > 620) continue;
      // Cheap screen cull: skip polys entirely outside the frame.
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const q of pts) {
        if (q.x < minX) minX = q.x;
        if (q.x > maxX) maxX = q.x;
        if (q.y < minY) minY = q.y;
        if (q.y > maxY) maxY = q.y;
      }
      if (maxX < -40 || minX > w + 40 || maxY < -40 || minY > h + 40) continue;
      drawn.push({ pts, z, fill: poly.fill });
    }
    drawn.sort((a, b) => b.z - a.z);
    for (const d of drawn) {
      ctx.beginPath();
      ctx.moveTo(d.pts[0].x, d.pts[0].y);
      for (let i = 1; i < d.pts.length; i++) ctx.lineTo(d.pts[i].x, d.pts[i].y);
      ctx.closePath();
      ctx.fillStyle = d.fill;
      ctx.fill();
    }

    const labels = [];
    for (const lab of this.labels) {
      const q = project([lab.x, lab.y, lab.z]);
      if (q && q.z < 300) labels.push({ ...lab, sx: q.x, sy: q.y, z: q.z });
    }
    labels.sort((a, b) => b.z - a.z);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const lab of labels) {
      const px = Math.max(9, Math.min(120, (lab.size * focal) / lab.z));
      if (px < 10) continue;
      ctx.font = `900 ${px}px "Trebuchet MS", Verdana, sans-serif`;
      if (lab.bg) {
        const tw = ctx.measureText(lab.text).width;
        ctx.fillStyle = lab.bg;
        const pad = px * 0.22;
        ctx.beginPath();
        ctx.roundRect(lab.sx - tw / 2 - pad, lab.sy - px * 0.62, tw + pad * 2, px * 1.24, px * 0.24);
        ctx.fill();
      }
      ctx.fillStyle = lab.color;
      ctx.fillText(lab.text, lab.sx, lab.sy);
    }
  }
}
