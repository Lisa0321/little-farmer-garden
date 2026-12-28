// 花園的黏土模型：木平台、陶磚地、白木餐桌、植物與小農夫。每組零件合併成單一模型，減少繪圖次數。
import * as T from 'three';
const { PI, sin, cos, abs, max, min } = Math, TAU = PI * 2;
export const rng = str => { let h = 7; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) | 0; return () => ((h = Math.imul(h ^ (h >>> 15), 2246822519) + 1013904223 | 0) >>> 0) / 4294967296; };

/* ---- 配置：後半木平台 10 盆、前半陶磚地 10 盆 ---- */
export const DECK = { y: 0.36, x: 4.5, z0: -4.55, z1: -0.62 };
/** 小農夫走的路：deck 平台中央、cross 平台前、left／right 餐桌兩側 */
export const LANES = { deck: { z: -2.55 }, cross: { z: 0 }, left: { x: -3.3 }, right: { x: 3.08 } }, GAPS = [-2.48, -0.83, 0.83, 2.48];
const deck = (x, z, lane) => ({ x, z, y: DECK.y, stand: [x + 0.82, z + 0.46], lane }), yard = (x, z, sx, sz, lane) => ({ x, z, y: 0.1, stand: [sx, sz], lane });
export const SPOTS = [
  ...[0, -1.65, 1.65, -3.3, 3.3].map(x => deck(x, -1.5, 'cross')),
  yard(3.95, 2.4, 3.12, 2.75, 'right'), yard(-2.5, 2.4, -3.3, 2.75, 'left'),
  ...[0, -1.65, 1.65, -3.3, 3.3].map(x => deck(x, -3.7, 'deck')),
  yard(3.95, 0.85, 3.12, 1.2, 'right'), yard(-2.5, 0.85, -3.3, 1.2, 'left'), yard(-4.15, 1.6, -3.3, 1.95, 'left'),
  yard(3.95, 3.95, 3.12, 4.3, 'right'), yard(-2.5, 3.95, -3.3, 4.3, 'left'), yard(-4.15, 3.2, -3.3, 3.55, 'left'), yard(0.3, 4.75, -0.55, 4.95, 'left'), yard(1.95, 4.7, 2.75, 4.95, 'right')
];
export const HOME = { x: -1.3, z: 4.75, lane: 'left' };
export const floorY = (x, z) => z < DECK.z1 && abs(x) < DECK.x ? DECK.y : abs(x) < 0.8 && z < -0.24 ? 0.18 : 0.1;

/* ---- 黏土工具：表面有手捏的起伏，朝下的面自然變暗 ---- */
const M4 = new T.Matrix4(), QU = new T.Quaternion(), EU = new T.Euler(), P3 = new T.Vector3(), S3 = new T.Vector3(), COL = new T.Color();
const bump = (x, y, z) => (sin(x * 3.1 + z * 1.7 + 1) + sin(y * 3.7 - x * 1.3 + 2) + sin(z * 3.3 + y * 1.9 + 4)) / 3;
export const CLAY = new T.MeshLambertMaterial({ vertexColors: true });
class Clay {
  constructor(dent = 0) { this.p = []; this.n = []; this.c = []; this.i = []; this.dent = dent; }
  add(g, color, pos = [0, 0, 0], s = 1, r = [0, 0, 0], dent = this.dent) {
    const q = g.clone(); M4.compose(P3.set(...pos), QU.setFromEuler(EU.set(...r)), Array.isArray(s) ? S3.set(...s) : S3.set(s, s, s)); q.applyMatrix4(M4);
    const P = q.attributes.position.array, N = q.attributes.normal.array, base = this.p.length / 3; COL.set(color);
    for (let k = 0; k < P.length; k += 3) {
      const x = P[k], y = P[k + 1], z = P[k + 2]; let nx = N[k], ny = N[k + 1], nz = N[k + 2], d = 0;
      if (dent) { const b = bump(x, y, z), e = 0.05, gx = (bump(x + e, y, z) - b) / e, gy = (bump(x, y + e, z) - b) / e, gz = (bump(x, y, z + e) - b) / e, t = gx * nx + gy * ny + gz * nz; d = b * dent; const ox = nx, oy = ny, oz = nz; nx -= dent * 2 * (gx - t * nx); ny -= dent * 2 * (gy - t * ny); nz -= dent * 2 * (gz - t * nz); const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; this.p.push(x + ox * d, y + oy * d, z + oz * d); } else this.p.push(x, y, z);
      this.n.push(nx, ny, nz); const a = 0.88 + 0.12 * ny; this.c.push(COL.r * a, COL.g * a, COL.b * a);
    }
    if (q.index) for (const v of q.index.array) this.i.push(v + base); else for (let k = 0; k < P.length / 3; k++) this.i.push(k + base);
    q.dispose(); return this;
  }
  mesh(mat = CLAY) {
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i);
    const m = new T.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
  }
}
const BALL = new T.SphereGeometry(1, 16, 12), BEAD = new T.SphereGeometry(1, 7, 5), CHUNK = new T.SphereGeometry(1, 10, 8);
const turn = (pts, seg = 18) => new T.LatheGeometry(pts.map(([x, y]) => new T.Vector2(x, y)), seg);
const soft = (pts, seg = 26, k = 3) => turn(new T.SplineCurve(pts.map(([x, y]) => new T.Vector2(x, y))).getPoints((pts.length - 1) * k).map(v => [max(0, v.x), v.y]), seg);
const disc = (r0, r1, h, b = 0.05, seg = 18) => turn([[0, 0], [r0 - b * 0.3, b * 0.3], [r0, b], [r1, h - b], [r1 - b * 0.3, h - b * 0.3], [r1 - b * 1.7, h], [0, h]], seg);
function rbox(w, h, d, r = 0.06) {
  const g = new T.BoxGeometry(2, 2, 2, 3, 3, 3), P = g.attributes.position, N = g.attributes.normal, H = [w / 2, h / 2, d / 2]; r = min(r, ...H);
  for (let i = 0; i < P.count; i++) { const v = [P.getX(i), P.getY(i), P.getZ(i)].map((t, k) => abs(t) > 0.9 ? Math.sign(t) * H[k] : Math.sign(t) * (H[k] - r)), c = v.map((t, k) => max(-H[k] + r, min(H[k] - r, t))), n = v.map((t, k) => t - c[k]), l = Math.hypot(...n) || 1; P.setXYZ(i, ...c.map((t, k) => t + n[k] / l * r)); N.setXYZ(i, ...n.map(t => t / l)); }
  return g;
}
const leafGeo = (w, h) => { const g = new T.SphereGeometry(1, w, h), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const t = (P.getY(i) + 1) / 2, k = 1.18 - 0.62 * t * t; P.setXYZ(i, P.getX(i) * k, t, P.getZ(i) * k + 0.32 * t * t); } g.computeVertexNormals(); return g; };
const LEAF = leafGeo(7, 6), PETAL = leafGeo(6, 4);
function slab(rf, h, b, seg = 72) {
  const g = new T.BufferGeometry(), p = [0, 0, 0], ix = [], rings = [[-b * 3, 0], [-b, -b * 0.08], [-b * 0.3, -b * 0.3], [0, -b], [-b * 0.4, -h + b], [-b * 1.6, -h], [-b * 6, -h]];
  rings.forEach(([o, y]) => { for (let i = 0; i < seg; i++) { const a = i / seg * TAU, r = rf(a) + o; p.push(cos(a) * r, y, sin(a) * r); } });
  for (let i = 0; i < seg; i++) { const j = (i + 1) % seg; ix.push(0, 1 + j, 1 + i); for (let k = 0; k < rings.length - 1; k++) { const a = 1 + k * seg + i, c = 1 + k * seg + j; ix.push(a, c, a + seg, c, c + seg, a + seg); } }
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
const squircle = (R, n) => a => R / Math.pow(Math.pow(abs(cos(a)), n) + Math.pow(abs(sin(a)), n), 1 / n);
/** 葉子往 ang 方向倒 tilt（0 是直立） */
const leaf = (B, x, y, z, ang, tilt, len, wid, c, th = 0.34, g = LEAF) => B.add(g, c, [x, y, z], [wid, len, wid * th], [tilt, ang, 0, 'YXZ'], 0);
const petals = (B, x, y, z, s, c, mid, n = 7, tilt = 1.15, rows = 1) => { for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) leaf(B, x, y + r * s * 0.07, z, (i + r * 0.5) / n * TAU, tilt - r * 0.4, s * (1 - r * 0.18), s * 0.3, c, 0.42, PETAL); B.add(BEAD, mid, [x, y + s * 0.13 + rows * s * 0.04, z], [s * 0.3, s * 0.2, s * 0.3]); };
const stem = (B, x, y, z, dx, h, dz, r, c) => B.add(BEAD, c, [x + dx / 2, y + h / 2, z + dz / 2], [r, Math.hypot(dx, h, dz) / 2, r], [Math.atan2(dz, h), 0, -Math.atan2(dx, h)], 0);

/* ---- 植物：根部在原點，全長大約 1 ---- */
const G = { leaf: ['#5f9a4c', '#74ad55', '#4f8746'], deep: ['#4f7a4b', '#416b43', '#5f8a55'], sage: ['#8ba06a', '#7c945f', '#9db17a'], mint: ['#9fcfb2', '#86bf9f', '#b9dfc6'] };
const mid = c => /^#(ff|fe|f[0-9a-f])(f|e)/i.test(c) ? '#f3b63a' : '#ffe0a0';
const FORMS = {
  flower(B, c, R) { for (let i = 0; i < 10; i++) leaf(B, 0, 0, 0, i * 2.4, 0.7 + (i % 3) * 0.22, 0.44, 0.1, G.leaf[i % 3]); for (const [a, b, h, s] of [[0, 0, 0.68, 0.24], [0.24, 0.13, 0.5, 0.2], [-0.23, 0.12, 0.47, 0.2], [0.04, -0.25, 0.52, 0.18], [0.02, 0.29, 0.36, 0.17]]) { stem(B, 0, 0, 0, a, h, b, 0.028, '#6b9a4a'); petals(B, a, h, b, s * (0.92 + R() * 0.16), c, mid(c), 8, 1.2, 2); } },
  herb(B, c, R) { for (let t = 0; t < 4; t++) for (let i = 0; i < 7; i++) leaf(B, 0, t * 0.15, 0, (i + t * 0.5) / 7 * TAU, 1.08 - t * 0.2, 0.4 - t * 0.045, 0.125, G.leaf[(i + t) % 3], 0.4); for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) { const a = i * 2.1 + R(); B.add(BEAD, c, [cos(a) * 0.13, 0.66 + j * 0.05, sin(a) * 0.13], 0.045 - j * 0.006); } },
  leafy(B, c) { const w = c === '#ffffff'; for (let i = 0; i < 12; i++) leaf(B, 0, 0, 0, i * 2.4, 0.2 + (i % 4) * 0.3, 0.9 - (i % 4) * 0.13, 0.2, w || i % 3 === 0 ? G.deep[i % 3] : c, 0.24); if (w) for (let i = 0; i < 3; i++) { const a = i * 2.1; stem(B, 0, 0, 0, cos(a) * 0.2, 0.82, sin(a) * 0.2, 0.02, '#5f8a55'); leaf(B, cos(a) * 0.2, 0.78, sin(a) * 0.2, PI / 2 - a, 0.3, 0.3, 0.12, '#fffaf0'); B.add(BEAD, '#f3d27a', [cos(a) * 0.23, 0.92, sin(a) * 0.23], [0.025, 0.09, 0.025]); } },
  fern(B, c) { for (let i = 0; i < 20; i++) leaf(B, 0, 0, 0, i * 2.4, 0.3 + (i % 5) * 0.27, 0.74 - (i % 5) * 0.05, 0.07, i % 2 ? c : G.leaf[i % 3], 0.5); },
  sword(B, c, R) { for (let i = 0; i < 9; i++) leaf(B, 0, 0, 0, i * 2.4, 0.05 + (i % 3) * 0.17, 0.98 - (i % 3) * 0.16 + R() * 0.08, 0.1, i % 3 ? G.deep[i % 3] : c, 0.36); },
  succulent(B, c) { for (let r = 0; r < 4; r++) for (let i = 0; i < 9 - r * 2; i++) leaf(B, 0, r * 0.035, 0, (i + r * 0.5) / (9 - r * 2) * TAU, 1.3 - r * 0.33, 0.5 - r * 0.06, 0.145, r === 3 ? c : G.mint[r % 3], 0.5); },
  cactus(B, c) { B.add(soft([[0, 0], [0.2, 0.02], [0.26, 0.28], [0.24, 0.58], [0.14, 0.78], [0, 0.83]], 16, 2), '#5f8a55'); B.add(CHUNK, '#6f9b5f', [0.3, 0.44, 0], [0.1, 0.18, 0.1]); B.add(CHUNK, '#6f9b5f', [-0.28, 0.34, 0], [0.09, 0.15, 0.09]); for (let i = 0; i < 22; i++) { const a = i * 2.4; B.add(BEAD, '#fff3d8', [cos(a) * 0.255, 0.1 + i * 0.025, sin(a) * 0.255], 0.02); } petals(B, 0, 0.8, 0, 0.18, c, '#ffd36b', 7, 0.9); },
  vine(B, c, R) { for (let i = 0; i < 8; i++) leaf(B, 0, 0.02, 0, i * 2.4, 0.4 + (i % 3) * 0.3, 0.42, 0.13, i % 3 ? G.leaf[i % 3] : c); for (let s = 0; s < 6; s++) { const a = s / 6 * TAU + R() * 0.4; for (let j = 0; j < 4; j++) { const r = 0.4 + (j ? 0.05 : 0), y = 0.1 - j * 0.12; leaf(B, cos(a) * r, y, sin(a) * r, PI / 2 - a + (j % 2 ? 0.5 : -0.5), 1.5 + j * 0.2, 0.2, 0.09, (s + j) % 3 ? G.leaf[(s + j) % 3] : c, 0.4); } } },
  shrub(B, c) { B.add(turn([[0, 0], [0.09, 0], [0.06, 0.2], [0.05, 0.6]], 8), '#8a5c3c'); for (const [a, b, d, s] of [[0, 0.68, 0, 0.33], [0.24, 0.58, 0.08, 0.24], [-0.23, 0.6, 0.1, 0.25], [0.04, 0.56, 0.25, 0.24], [0, 0.6, -0.24, 0.24]]) B.add(CHUNK, G.leaf[Math.round(abs(a) * 9) % 3], [a, b, d], s); for (let i = 0; i < 9; i++) { const a = i * 2.4, h = 0.1 + (i % 3) * 0.42; petals(B, cos(a) * cos(h) * 0.45, 0.63 + sin(h) * 0.38, sin(a) * cos(h) * 0.45, 0.11, c, mid(c), 5, 1.0); } },
  fruit(B, c) { B.add(turn([[0, 0], [0.022, 0], [0.022, 1], [0, 1]], 6), '#c99a5c', [0.05, 0, -0.04]); for (let t = 0; t < 5; t++) for (let i = 0; i < 5; i++) leaf(B, 0, 0.06 + t * 0.16, 0, (i + t * 0.5) / 5 * TAU, 1.15 - t * 0.12, 0.36 - t * 0.035, 0.11, G.leaf[(i + t) % 3], 0.4); for (let i = 0; i < 7; i++) { const a = i * 2.4 + 1; B.add(CHUNK, i % 4 ? c : '#f3b63a', [cos(a) * 0.27, 0.2 + i * 0.085, sin(a) * 0.27], [0.08, 0.09, 0.08]); } },
  orchid(B, c) { for (let i = 0; i < 6; i++) leaf(B, 0, 0, 0, i * 1.05, 1.0, 0.44, 0.12, G.deep[i % 3], 0.4); for (const s of [1, -1]) { for (let i = 0; i < 6; i++) { const t = i / 6; stem(B, s * t * t * 0.42, 0.05 + t * 0.85, 0, s * 0.07 * (t + 0.3), 0.16, 0, 0.022, '#7c945f'); } for (let i = 0; i < 4; i++) { const t = 0.55 + i * 0.14; petals(B, s * t * t * 0.42, 0.08 + t * 0.85, 0.05, 0.15, c, mid(c), 5, 0.95); } } }
};
const POTS = ['#b8522f', '#c4623c', '#d98a62', '#c9704a', '#e6d5ba'];
const POT = turn([[0, 0], [0.25, 0], [0.29, 0.03], [0.35, 0.34], [0.4, 0.35], [0.43, 0.38], [0.43, 0.48], [0.4, 0.51], [0.35, 0.5], [0.33, 0.43]], 20), SOIL = disc(0.34, 0.34, 0.05, 0.02, 14);
export function plantGroup(v) {
  const R = rng(v.id), g = new T.Group(), ground = v.pot === 'G', k = { S: 0.74, M: 0.92, L: 1.12, G: 1 }[v.pot] || 0.92, pot = new Clay(0.012);
  if (ground) { pot.add(rbox(1.02, 0.36, 0.86, 0.06), '#b87b4b', [0, 0.18, 0]); pot.add(rbox(0.86, 0.06, 0.7, 0.03), '#5d4233', [0, 0.36, 0]); for (const s of [-1, 1]) pot.add(rbox(0.1, 0.42, 0.92, 0.04), '#94603a', [s * 0.47, 0.2, 0]); }
  else { pot.add(POT, POTS[Math.floor(R() * POTS.length)], [0, 0, 0], k); pot.add(SOIL, '#5d4233', [0, 0.4 * k, 0], k); }
  g.add(pot.mesh());
  const B = new Clay(); (FORMS[v.form] || FORMS.leafy)(B, '#' + v.color, R);
  const top = B.mesh(new T.MeshLambertMaterial({ vertexColors: true })); top.position.y = ground ? 0.38 : 0.43 * k; g.add(top);
  g.userData = { id: v.id, top, k, phase: R() * 6 };
  const hit = new T.Mesh(new T.CylinderGeometry(0.7, 0.7, 1.7, 8), new T.MeshBasicMaterial({ visible: false })); hit.position.y = 0.85; hit.userData.id = v.id; g.add(hit);
  return g;
}

/* ---- 小農夫：草帽別小雛菊，平常提蔬果籃，澆水時換成澆水壺 ---- */
export const FARMER_SCALE = 1.28;
export function farmer() {
  const g = new T.Group(), D = 0.006, skin = '#f6cda9', hair = '#4f3324', blush = '#ea8f78', shirt = '#fffaf0', pants = '#c9704a', scarf = '#7c945f';
  const at = (B, x, y, z, to = g) => { const e = B.mesh(); e.position.set(x, y, z); to.add(e); return e; };
  const b = new Clay(D);
  b.add(soft([[0, 0.24], [0.2, 0.24], [0.3, 0.32], [0.33, 0.46], [0.28, 0.66], [0.2, 0.84], [0, 0.9]]), shirt);
  b.add(soft([[0, 0.22], [0.2, 0.22], [0.31, 0.31], [0.342, 0.46], [0.317, 0.6], [0.3, 0.605]]), pants);
  b.add(rbox(0.32, 0.24, 0.06, 0.03), pants, [0, 0.66, 0.285], 1, [-0.32, 0, 0]); b.add(rbox(0.16, 0.11, 0.04, 0.02), '#d98a62', [0, 0.5, 0.335]);
  for (const s of [-1, 1]) { b.add(new T.CapsuleGeometry(0.03, 0.22, 3, 7), pants, [s * 0.13, 0.79, 0.19], 1, [-0.85, 0, 0]); b.add(BEAD, '#fff3d8', [s * 0.12, 0.745, 0.3], 0.03); }
  b.add(new T.TorusGeometry(0.17, 0.065, 8, 18), scarf, [0, 0.87, 0], [1, 1, 0.8], [PI / 2, 0, 0]); b.add(CHUNK, scarf, [0.1, 0.83, 0.19], [0.07, 0.05, 0.05]); leaf(b, 0.1, 0.83, 0.2, 0.3, 2.6, 0.17, 0.06, scarf, 0.5);
  const body = at(b, 0, 0, 0), h = new Clay(D);
  h.add(new T.SphereGeometry(1, 22, 16), skin, [0, 0, 0], [0.42, 0.385, 0.385]); for (const s of [-1, 1]) h.add(BEAD, skin, [s * 0.415, -0.04, 0], [0.07, 0.085, 0.05]);
  h.add(BALL, hair, [0, 0.055, -0.05], [0.438, 0.375, 0.385]); for (const [x, w] of [[-0.24, 0.13], [-0.08, 0.14], [0.1, 0.15], [0.26, 0.12]]) h.add(CHUNK, hair, [x, 0.17, 0.27 - abs(x) * 0.35], [w, 0.09, 0.09], [0.5, 0, x]);
  for (const s of [-1, 1]) { h.add(CHUNK, '#33261f', [s * 0.15, -0.035, 0.352], [0.04, 0.055, 0.025], [0, s * 0.35, 0], 0); h.add(BEAD, '#ffffff', [s * 0.15 + 0.014, -0.012, 0.377], 0.013, [0, 0, 0], 0); h.add(CHUNK, blush, [s * 0.245, -0.125, 0.292], [0.062, 0.038, 0.02], [0, s * 0.65, 0], 0); }
  h.add(BEAD, blush, [0, -0.085, 0.385], [0.036, 0.028, 0.026], [0, 0, 0], 0); h.add(new T.TorusGeometry(0.052, 0.012, 5, 10, PI), '#8a4030', [0, -0.135, 0.363], 1, [0.15, 0, PI], 0);
  h.add(soft([[0.4, 0.03], [0.66, -0.04], [0.7, -0.02], [0.68, 0.025], [0.42, 0.09], [0.385, 0.2], [0.33, 0.32], [0.18, 0.38], [0, 0.39]], 30), '#e9c67c', [0, 0.15, -0.02], 1, [-0.12, 0, 0]);
  for (const [r, y] of [[0.6, 0.045], [0.52, 0.07]]) h.add(new T.TorusGeometry(r, 0.012, 4, 28), '#c79a50', [0, 0.15 + y, -0.02], 1, [PI / 2 - 0.12, 0, 0], 0);
  h.add(soft([[0.41, 0.085], [0.435, 0.1], [0.42, 0.18], [0.39, 0.19]], 28, 2), scarf, [0, 0.15, -0.02], 1, [-0.12, 0, 0]); for (const [x, y, z, s] of [[0.27, 0.31, 0.4, 0.15], [0.08, 0.33, 0.47, 0.11]]) petals(h, x, y, z, s, '#fffaf0', '#f3b63a', 7, 1.0);
  const head = at(h, 0, 1.24, 0); head.receiveShadow = false; // 帽影不要遮住臉
  const arm = s => { const a = new Clay(D); a.add(new T.CapsuleGeometry(0.078, 0.15, 4, 10), shirt, [0, -0.1, 0]); a.add(CHUNK, skin, [0, -0.27, 0], 0.085); return at(a, s * 0.3, 0.76, 0.02); }, armL = arm(-1), armR = arm(1);
  const c = new Clay(D), cc = '#7c945f';
  c.add(turn([[0, 0], [0.18, 0], [0.21, 0.04], [0.19, 0.3], [0.15, 0.34], [0.12, 0.34], [0.12, 0.3], [0, 0.29]], 18), cc, [0, -0.36, 0]); c.add(new T.TorusGeometry(0.17, 0.026, 6, 14, PI), cc, [0, -0.04, 0], 1, [0, PI / 2, 0]); c.add(new T.CapsuleGeometry(0.035, 0.26, 3, 8), cc, [0, -0.15, 0.27], 1, [0.85, 0, 0]); c.add(disc(0.045, 0.085, 0.07, 0.015, 12), '#e9c67c', [0, -0.06, 0.38], 1, [0.85, 0, 0]);
  const can = at(c, 0, -0.3, 0.05, armR); can.visible = false;
  const k = new Clay(D); k.add(turn([[0, 0], [0.19, 0], [0.24, 0.2], [0.27, 0.21], [0.27, 0.25], [0.22, 0.25], [0.2, 0.18], [0, 0.18]], 18), '#c99a5c', [0, -0.26, 0]); k.add(new T.TorusGeometry(0.22, 0.022, 6, 16, PI), '#b5834a', [0, -0.03, 0], [1, 1.05, 1]); for (const [x, z, q] of [[-0.08, 0.1, '#d9573f'], [0.08, 0.06, '#e9a13b'], [0, -0.05, '#d9573f'], [0.02, 0.15, '#86a85a']]) k.add(CHUNK, q, [x, -0.02, z], 0.085);
  const basket = at(k, 0, -0.3, 0.05, armR);
  const leg = s => { const l = new Clay(D); l.add(new T.CapsuleGeometry(0.105, 0.08, 4, 10), pants, [0, -0.06, 0]); l.add(CHUNK, '#7a4a34', [0, -0.19, 0.04], [0.125, 0.09, 0.17]); return at(l, s * 0.14, 0.27, 0); }, legL = leg(-1), legR = leg(1);
  g.userData = { body, head, armL, armR, legL, legR, can, basket }; g.scale.setScalar(FARMER_SCALE); return g;
}

/* ---- 固定景物：全部合併成一個模型 ---- */
function daisy(B, x, z, k) { for (let i = 0; i < 5; i++) leaf(B, x, 0, z, i * 1.26, 0.9, k * 0.34, k * 0.08, G.deep[i % 3], 0.34, PETAL); for (const [a, b, h] of [[0, 0, 0.85], [0.22, 0.12, 0.6], [-0.18, 0.16, 0.5]]) { stem(B, x, 0, z, a * k, h * k, b * k, 0.026 * k, '#5f8a55'); petals(B, x + a * k, h * k, z + b * k, 0.2 * k, '#fffaf0', '#f3b63a', 7, 1.15); } }
export function island() {
  const B = new Clay(0.02), R = rng('tea garden'), pick = a => a[Math.floor(R() * a.length)];
  B.add(slab(squircle(6.15, 3.4), 0.7, 0.24), '#8fa870', [0, 0, 0.25], 1, [0, 0, 0], 0.03);
  // 木平台與一階踏板
  B.add(rbox(8.86, 0.3, 3.8, 0.05), '#94603a', [0, 0.13, -2.59]);
  for (let i = 0; i < 8; i++) B.add(rbox(9 + (i % 2) * 0.06, 0.15, 0.475, 0.045), ['#c68b58', '#bd8150', '#cf9663'][i % 3], [0, DECK.y - 0.07, -4.31 + i * 0.492], 1, [0, 0, 0], 0.006);
  B.add(rbox(1.6, 0.18, 0.4, 0.05), '#b87b4b', [0, 0.09, -0.43]);
  // 陶磚地，邊緣自然不整齊
  const tone = ['#c9704a', '#d98a62', '#b85f3e', '#d07c55', '#e0a07c'];
  for (let r = 0; r < 6; r++) for (let i = 0; i < 11; i++) { const x = -5.1 + i * 1.0 + (r % 2) * 0.5 + (R() - 0.5) * 0.1, z = 0.08 + r * 0.97 + (R() - 0.5) * 0.1, edge = Math.pow(abs(x) / 5.15, 4) + Math.pow(max(0, z) / 5.55, 5); if (edge > 0.82 + R() * 0.2) continue; B.add(rbox(0.89, 0.16, 0.85, 0.07), pick(tone), [x, 0.015 + R() * 0.02, z], 1, [0, (R() - 0.5) * 0.14, 0], 0.015); }
  // 白木餐桌、圓凳與午茶
  const tx = 0.55, tz = 2.35, wood = ['#f1e8d8', '#e9dcc7', '#f6eee0'];
  for (let i = 0; i < 4; i++) B.add(rbox(1.95, 0.14, 0.42, 0.05), wood[i % 3], [tx, 1.0, tz - 0.645 + i * 0.43], 1, [0, 0, 0], 0.012);
  for (const a of [-0.75, 0.75]) for (const b of [-0.5, 0.5]) B.add(rbox(0.2, 0.9, 0.2, 0.05), '#e4d6bf', [tx + a, 0.52, tz + b]);
  for (const [x, z] of [[2.05, 2.4], [0.55, 3.6], [-0.98, 2.3]]) { B.add(disc(0.42, 0.42, 0.17, 0.06), '#f1e8d8', [x, 0.52, z]); for (let i = 0; i < 3; i++) B.add(new T.CapsuleGeometry(0.075, 0.34, 3, 8), '#e4d6bf', [x + cos(i * 2.1 + 0.4) * 0.26, 0.32, z + sin(i * 2.1 + 0.4) * 0.26]); }
  B.add(turn([[0, 0], [0.34, 0], [0.52, 0.06], [0.54, 0.09], [0.48, 0.08], [0.32, 0.035], [0, 0.03]], 24), '#a9bcc8', [tx, 1.07, tz]);
  for (const [x, z, r] of [[-0.15, -0.1, 0.3], [0.17, -0.05, -0.6], [0, 0.22, 1.4]]) { B.add(rbox(0.34, 0.09, 0.2, 0.045), '#e5b878', [tx + x, 1.16, tz + z], 1, [0, r, 0.1]); for (const s of [-0.09, 0.02, 0.11]) B.add(BEAD, s > 0.1 ? '#7f9f52' : '#d2492f', [tx + x + cos(r) * s, 1.22, tz + z - sin(r) * s], [0.055, 0.035, 0.055]); }
  for (const [x, z] of [[-0.68, -0.4], [0.7, 0.35]]) { B.add(turn([[0, 0], [0.1, 0], [0.13, 0.28], [0.11, 0.28], [0.1, 0.24], [0, 0.24]], 14), '#eda544', [tx + x, 1.07, tz + z]); B.add(BEAD, '#fff6e0', [tx + x, 1.33, tz + z], [0.09, 0.04, 0.09]); }
  B.add(turn([[0, 0], [0.11, 0], [0.13, 0.12], [0.08, 0.24], [0.1, 0.28]], 12), '#c9704a', [tx + 0.63, 1.07, tz - 0.4]); for (const [a, h] of [[0, 0.34], [0.12, 0.24], [-0.11, 0.26]]) { stem(B, tx + 0.63, 1.3, tz - 0.4, a, h, a * 0.5, 0.014, '#5f8a55'); petals(B, tx + 0.63 + a, 1.3 + h, tz - 0.4 + a * 0.5, 0.11, '#fffaf0', '#f3b63a', 7, 1.1); }
  // 周圍的小雛菊、草叢與陶片
  for (const [x, z, k] of [[-5.25, -4.2, 1.45], [-5.45, -1.6, 1.2], [-5.4, 0.7, 1.0], [-5.1, 4.6, 1.2], [5.3, -3.9, 1.3], [5.45, -1.1, 1.1], [5.35, 1.7, 0.95], [5.0, 5.0, 1.15], [-0.9, 5.75, 0.8]]) daisy(B, x, z, k);
  for (let i = 0; i < 26; i++) { const a = i / 26 * TAU + R() * 0.2, s = squircle(5.6, 3.4)(a), x = cos(a) * s, z = sin(a) * s + 0.25; for (let j = 0; j < 4; j++) leaf(B, x, 0, z, j * 1.57 + i, 0.35 + R() * 0.3, 0.3, 0.06, G.deep[j % 3], 0.4, PETAL); }
  for (const [x, z, r] of [[-5.35, 2.5, 0.3], [5.4, 3.3, 0.28], [3.3, 5.7, 0.24], [-2.9, 5.65, 0.26], [5.35, 0.2, 0.2]]) B.add(disc(1, 0.96, 1, 0.3, 14), '#c9704a', [x, -0.03, z], [r, 0.12, r * 0.78], [0, x * 7, 0]);
  return B.mesh();
}
