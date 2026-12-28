// 3D 花園。省效能的做法：每個物件合併成單一模型、共用材質、平常鎖 30fps、跑不動就自動降畫質。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const COLS = [0, -1, 1, -2, 2], GAP = 2.1, ROW0 = 3.1;
export const SPOTS = [];
for (let r = 0; r < 4; r++) for (const c of COLS) SPOTS.push({ x: c * GAP, z: ROW0 - r * GAP });

/* ---- 建模小工具 ---- */
const sph = (w = 10, h = 8) => new THREE.SphereGeometry(1, w, h);
const cyl = (a, b, h, s = 12) => new THREE.CylinderGeometry(a, b, h, s);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), W = new THREE.Vector3();
/** 零件 [幾何, 顏色, 位置, 縮放, 旋轉] 合併成一個幾何 */
function merge(parts) {
  const pos = [], nor = [], col = [], C = new THREE.Color();
  for (const [g, c, p = [0, 0, 0], s = 1, r = [0, 0, 0]] of parts) {
    const n = g.index ? g.toNonIndexed() : g.clone();
    M.compose(V.set(...p), Q.setFromEuler(E.set(...r)), Array.isArray(s) ? W.set(...s) : W.set(s, s, s));
    n.applyMatrix4(M);
    pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array);
    C.set(c); for (let i = 0; i < n.attributes.position.count; i++) col.push(C.r, C.g, C.b);
    n.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
function mesh(parts, m = mat, cast = true) { const o = new THREE.Mesh(merge(parts), m); o.castShadow = cast; o.receiveShadow = true; return o; }
function rng(str) { let h = 7; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) | 0; return () => ((h = Math.imul(h ^ (h >>> 15), 2246822519) + 1013904223 | 0) >>> 0) / 4294967296; }

/* ---- 植物外型 ---- */
const S8 = sph(8, 6), S6 = sph(6, 5), LEAF = sph(6, 5);
const greens = ['#4f9a48', '#62ad54', '#78bd61'];
function leaf(P, x, y, z, ang, tilt, len, wid, c) {
  P.push([LEAF, c, [x + Math.sin(ang) * Math.sin(tilt) * len, y + Math.cos(tilt) * len, z + Math.cos(ang) * Math.sin(tilt) * len], [wid, len, wid * 0.28], [tilt, ang, 0, 'YXZ']]);
}
function bloom(P, x, y, z, c, s, R) {
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; P.push([S6, c, [x + Math.cos(a) * s * 0.75, y, z + Math.sin(a) * s * 0.75], [s * 0.55, s * 0.32, s * 0.55]]); }
  P.push([S6, c === '#ffffff' || c === '#ffc21f' ? '#a8662a' : '#ffe27a', [x, y + s * 0.16, z], s * 0.42]);
}
const FORMS = {
  flower(P, c, R) {
    for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.24 * R(); P.push([S8, greens[i % 3], [Math.cos(a) * r, 0.22 + R() * 0.3, Math.sin(a) * r], 0.17 + R() * 0.06]); }
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + R(), r = i ? 0.27 : 0, y = (i ? 0.58 : 0.78) + R() * 0.12; P.push([cyl(0.015, 0.02, 0.4, 5), '#4f9a48', [Math.cos(a) * r, y - 0.2, Math.sin(a) * r]]); bloom(P, Math.cos(a) * r, y, Math.sin(a) * r, c, 0.14, R); }
  },
  herb(P, c, R) {
    for (let i = 0; i < 16; i++) { const a = i * 2.4, r = 0.08 + 0.2 * R(), y = 0.12 + R() * 0.6; for (const k of [0, 3.14]) leaf(P, Math.cos(a) * r, y, Math.sin(a) * r, a + k, 1.05, 0.13, 0.08, greens[i % 3]); }
    for (let i = 0; i < 4; i++) P.push([S6, c, [R() * 0.4 - 0.2, 0.78 + R() * 0.12, R() * 0.4 - 0.2], [0.04, 0.09, 0.04]]);
  },
  leafy(P, c, R) { for (let i = 0; i < 13; i++) { const t = 0.2 + (i / 13) * 0.95; leaf(P, 0, 0.05, 0, i * 2.4, t, 0.42 - i * 0.008, 0.16, c === '#ffffff' ? greens[i % 3] : i % 3 ? c : greens[i % 3]); } if (c === '#ffffff') for (let i = 0; i < 3; i++) leaf(P, 0, 0.4, 0, i * 2.1, 0.35, 0.26, 0.11, '#fffdf2'); },
  fern(P, c) { for (let i = 0; i < 22; i++) { const t = 0.35 + (i % 4) * 0.32; leaf(P, 0, 0.05, 0, i * 2.4, t, 0.42, 0.055, i % 2 ? c : greens[i % 3]); } },
  sword(P, c, R) { for (let i = 0; i < 10; i++) leaf(P, 0, 0, 0, i * 2.4, 0.06 + R() * 0.38, 0.4 + R() * 0.12, 0.075, i % 3 ? '#4d9559' : c); },
  succulent(P, c) { for (let r = 0; r < 3; r++) for (let i = 0; i < 8 - r * 2; i++) leaf(P, 0, 0.06 + r * 0.07, 0, i / (8 - r * 2) * 6.283 + r * 0.4, 1.25 - r * 0.42, 0.2 - r * 0.035, 0.105, r === 2 ? c : r ? '#9ccf9e' : '#7fbf93'); P.push([S6, c, [0, 0.28, 0], 0.07]); },
  cactus(P, c) {
    P.push([sph(12, 10), '#4fa06a', [0, 0.36, 0], [0.22, 0.4, 0.22]], [S8, '#5bb078', [0.27, 0.42, 0], [0.09, 0.17, 0.09]], [S8, '#5bb078', [-0.25, 0.3, 0], [0.08, 0.14, 0.08]]);
    for (let i = 0; i < 26; i++) { const a = i * 2.4, y = 0.1 + i * 0.022; const r = 0.22 * Math.sqrt(Math.max(0.05, 1 - ((y - 0.36) / 0.4) ** 2)); P.push([S6, '#fff6d8', [Math.cos(a) * r, y, Math.sin(a) * r], 0.017]); }
    bloom(P, 0, 0.77, 0, c, 0.1);
  },
  vine(P, c, R) { for (let i = 0; i < 24; i++) { const a = i * 2.4, k = i % 4, r = 0.14 + k * 0.11; leaf(P, Math.cos(a) * r, 0.24 - k * 0.15 + R() * 0.08, Math.sin(a) * r, 1.57 - a, 1.4 + k * 0.28, 0.12, 0.1, i % 3 ? greens[i % 3] : c); } },
  shrub(P, c, R) {
    P.push([cyl(0.045, 0.07, 0.5, 7), '#8a6242', [0, 0.25, 0]]);
    for (let i = 0; i < 9; i++) { const a = i * 2.4, r = i ? 0.24 : 0; P.push([S8, greens[i % 3], [Math.cos(a) * r, 0.62 + R() * 0.25, Math.sin(a) * r], 0.2 + R() * 0.05]); }
    for (let i = 0; i < 12; i++) { const a = i * 2.4, r = 0.4; P.push([S6, c, [Math.cos(a) * r, 0.6 + R() * 0.32, Math.sin(a) * r], 0.065]); }
  },
  fruit(P, c, R) {
    P.push([cyl(0.018, 0.018, 1, 5), '#c49a62', [0.03, 0.5, 0]]);
    for (let i = 0; i < 14; i++) leaf(P, 0, 0.12 + i * 0.055, 0, i * 2.4, 1.15, 0.17, 0.1, greens[i % 3]);
    for (let i = 0; i < 8; i++) { const a = i * 2.4 + 1; P.push([S8, i % 4 ? c : '#ffc04a', [Math.cos(a) * 0.23, 0.22 + i * 0.07, Math.sin(a) * 0.23], [0.065, 0.078, 0.065]]); }
  },
  orchid(P, c) {
    for (let i = 0; i < 5; i++) leaf(P, 0, 0, 0, i * 1.26, 1.05, 0.28, 0.11, '#4f9a58');
    for (let i = 0; i < 7; i++) { const t = i / 6; P.push([S6, '#6b9a4a', [t * t * 0.4, 0.1 + t * 0.8, 0], [0.02, 0.09, 0.02], [0, 0, -t * 0.8]]); if (i > 2) bloom(P, t * t * 0.4, 0.12 + t * 0.78, 0.06, c, 0.11); }
  }
};
const POT_COLORS = ['#d9764a', '#f0b254', '#6fb3c8', '#e58c8c', '#f4ead6', '#8d9fd6'];
function plantGroup(v) {
  const R = rng(v.id), g = new THREE.Group(), k = { S: 0.75, M: 0.95, L: 1.2, G: 1 }[v.pot] || 1, pot = [];
  if (v.pot === 'G') pot.push([sph(12, 8), '#80583c', [0, 0, 0], [0.62, 0.14, 0.62]]);
  else {
    const c = POT_COLORS[Math.floor(R() * POT_COLORS.length)];
    pot.push([cyl(0.36, 0.26, 0.42, 16), c, [0, 0.23, 0], k], [cyl(0.4, 0.4, 0.09, 16), c, [0, 0.45, 0], k], [cyl(0.34, 0.34, 0.02, 14), '#6e4a33', [0, 0.5, 0], k], [cyl(0.38, 0.34, 0.05, 16), '#f7e7cf', [0, 0.025, 0], k]);
    pot.forEach(p => { p[2] = [0, p[2][1] * k, 0]; });
  }
  g.add(mesh(pot));
  const P = []; (FORMS[v.form] || FORMS.leafy)(P, '#' + v.color, R);
  const top = mesh(P, new THREE.MeshLambertMaterial({ vertexColors: true }));
  top.position.y = v.pot === 'G' ? 0.08 : 0.48 * k; g.add(top);
  g.userData = { id: v.id, top, k, phase: R() * 6 };
  const hit = new THREE.Mesh(cyl(0.75, 0.75, 1.9, 8), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = 0.95; hit.userData.id = v.id; g.add(hit);
  return g;
}

/* ---- 小農夫 ---- */
function farmer() {
  const g = new THREE.Group(), skin = '#ffd9b8', blue = '#3f78b5', shirt = '#fff1cf', straw = '#f2c867', part = (P, x, y, z) => { const m = mesh(P); m.position.set(x, y, z); g.add(m); return m; };
  const body = part([[sph(14, 10), blue, [0, 0.42, 0], [0.27, 0.3, 0.22]], [sph(14, 10), shirt, [0, 0.62, 0], [0.225, 0.17, 0.185]], [box(0.26, 0.2, 0.05), blue, [0, 0.62, 0.175]], [box(0.05, 0.26, 0.06), blue, [-0.12, 0.72, 0.13], 1, [-0.45, 0, 0]], [box(0.05, 0.26, 0.06), blue, [0.12, 0.72, 0.13], 1, [-0.45, 0, 0]], [S6, '#ffd84d', [-0.09, 0.68, 0.205], 0.025], [S6, '#ffd84d', [0.09, 0.68, 0.205], 0.025], [box(0.13, 0.09, 0.03), '#5a90cc', [0, 0.59, 0.205]], [new THREE.TorusGeometry(0.16, 0.05, 6, 14), '#ea5a47', [0, 0.77, 0], 1, [1.57, 0, 0]]], 0, 0, 0);
  const H = [[sph(18, 14), skin, [0, 0, 0], [0.33, 0.3, 0.3]], [S8, skin, [-0.33, -0.02, 0], 0.06], [S8, skin, [0.33, -0.02, 0], 0.06], [sph(14, 8), '#7a4a2c', [0, 0.07, -0.05], [0.345, 0.27, 0.3]]];
  for (const s of [-1, 1]) H.push([S8, '#3a2a22', [s * 0.115, -0.015, 0.284], [0.032, 0.046, 0.02]], [S6, '#ffffff', [s * 0.115 + 0.01, 0.005, 0.303], 0.011], [S8, '#ff9f8d', [s * 0.195, -0.095, 0.243], [0.05, 0.03, 0.02]]);
  H.push([S6, '#f7bd98', [0, -0.065, 0.305], 0.026], [new THREE.TorusGeometry(0.05, 0.011, 5, 10, Math.PI), '#b5533f', [0, -0.105, 0.282], 1, [0, 0, Math.PI]]);
  H.push([cyl(0.56, 0.58, 0.035, 24), straw, [0, 0.16, 0]], [sph(16, 10), straw, [0, 0.18, 0], [0.31, 0.24, 0.31]], [cyl(0.318, 0.322, 0.07, 20), '#ea5a47', [0, 0.22, 0]], [new THREE.TorusGeometry(0.565, 0.018, 5, 28), '#dcae4c', [0, 0.16, 0], 1, [1.57, 0, 0]]);
  const head = part(H, 0, 1.06, 0);
  const arm = [[cyl(0.06, 0.055, 0.2, 8), shirt, [0, -0.09, 0]], [S8, skin, [0, -0.23, 0], 0.065]];
  const armL = part(arm, -0.25, 0.7, 0), armR = part(arm, 0.25, 0.7, 0);
  const can = mesh([[cyl(0.12, 0.14, 0.2, 14), '#59b7b0', [0, 0, 0]], [cyl(0.02, 0.032, 0.28, 7), '#59b7b0', [0, 0.03, 0.2], 1, [1.0, 0, 0]], [cyl(0.055, 0.03, 0.05, 10), '#f4c95d', [0, 0.115, 0.33], 1, [1.0, 0, 0]], [new THREE.TorusGeometry(0.1, 0.017, 5, 14), '#3f968f', [0, 0.09, -0.06], 1, [0, 1.57, 0]]]); can.position.set(0, -0.36, 0.04); armR.add(can);
  const leg = [[cyl(0.085, 0.075, 0.2, 8), blue, [0, -0.08, 0]], [S8, '#8a4f35', [0, -0.19, 0.035], [0.09, 0.075, 0.13]]];
  const legL = part(leg, -0.115, 0.26, 0), legR = part(leg, 0.115, 0.26, 0);
  g.userData = { body, head, armL, armR, legL, legR, can }; g.scale.setScalar(1.4);
  return g;
}

/* ---- 固定景物（合併成一個模型） ---- */
function island() {
  const R = rng('island'), P = [];
  P.push([cyl(8.6, 8.2, 0.5, 48), '#8fce62', [0, -0.25, 0]], [cyl(8.2, 6.4, 1.1, 40), '#b67d4f', [0, -1.05, 0]], [cyl(6.4, 3.4, 1.1, 32), '#996440', [0, -2.15, 0]]);
  for (let r = 0; r < 4; r++) P.push([box(11.6, 0.07, 1.15), '#a5714a', [0, 0.015, ROW0 - r * GAP - 0.05]], [box(11.75, 0.05, 1.3), '#7cbd54', [0, 0.0, ROW0 - r * GAP - 0.05]]);
  for (let i = 0; i < 13; i++) P.push([cyl(0.3 + R() * 0.12, 0.34, 0.06, 9), i % 2 ? '#efe3c8' : '#dfd0b2', [Math.sin(i * 0.5) * 0.12, 0.02, 4.4 + i * 0.27]]);
  // 小屋
  const hx = -3.5, hz = -5.7;
  P.push([box(2.5, 1.5, 1.7), '#fff4dc', [hx, 0.75, hz]], [box(2.6, 0.16, 1.8), '#c98f62', [hx, 0.08, hz]]);
  for (const s of [-1, 1]) P.push([box(2.95, 0.14, 1.4), '#e8674f', [hx, 1.82, hz + s * 0.53], 1, [s * 0.72, 0, 0]]);
  for (const s of [-1, 1]) P.push([cyl(0.01, 1.2, 0.88, 4), '#fff4dc', [hx + s * 1.18, 1.86, hz], [0.08, 1, 1], [0, 0.785 * 0, 0]]);
  P.push([box(0.5, 0.95, 0.08), '#a5693f', [hx, 0.55, hz + 0.86]], [S6, '#ffd84d', [hx + 0.17, 0.55, hz + 0.92], 0.035], [box(0.32, 0.8, 0.32), '#c98f62', [hx + 0.75, 2.35, hz - 0.3]]);
  for (const s of [-0.82, 0.82]) P.push([box(0.5, 0.5, 0.06), '#ffffff', [hx + s, 0.9, hz + 0.86]], [box(0.4, 0.4, 0.08), '#8fd3ea', [hx + s, 0.9, hz + 0.865]], [box(0.55, 0.14, 0.18), '#b57a4c', [hx + s, 0.58, hz + 0.95]], [S6, '#ff7f8f', [hx + s - 0.14, 0.7, hz + 0.96], 0.08], [S6, '#ffd24d', [hx + s + 0.02, 0.71, hz + 0.97], 0.08], [S6, '#ff7f8f', [hx + s + 0.17, 0.7, hz + 0.96], 0.08]);
  // 樹
  for (const [x, z, k] of [[3.7, -5.9, 1.25], [5.7, -4.4, 0.95], [-6.6, -3.2, 0.9]]) {
    P.push([cyl(0.14 * k, 0.22 * k, 1.3 * k, 8), '#8f6240', [x, 0.65 * k, z]]);
    for (const [a, b, c, s] of [[0, 1.9, 0, 0.85], [0.55, 1.6, 0.2, 0.6], [-0.55, 1.65, 0.1, 0.62], [0.05, 1.6, 0.55, 0.6], [0.1, 2.45, 0, 0.55]]) P.push([sph(12, 9), b > 1.8 ? '#7cc65e' : '#66b552', [x + a * k, b * k, z + c * k], s * k]);
    for (let i = 0; i < 6; i++) { const a = i * 1.05; P.push([S6, '#ff6b57', [x + Math.cos(a) * 0.8 * k, (1.5 + (i % 3) * 0.35) * k, z + Math.sin(a) * 0.72 * k + 0.12], 0.09 * k]); }
  }
  // 圍籬
  for (let i = 0; i < 46; i++) { const a = i / 46 * 6.283; if (Math.abs(a - 1.571) < 0.16) continue; const x = Math.cos(a) * 7.95, z = Math.sin(a) * 7.95; P.push([box(0.2, 0.62, 0.07), '#fffaf0', [x, 0.31, z], 1, [0, 1.571 - a, 0]], [cyl(0.001, 0.14, 0.14, 4), '#fffaf0', [x, 0.69, z], [1, 1, 0.5], [0, 1.571 - a, 0]], [box(1.1, 0.07, 0.05), '#f3e8d5', [x, 0.42, z], 1, [0, 1.571 - a, 0]]); }
  // 水井與信箱
  P.push([cyl(0.6, 0.65, 0.55, 14), '#b9c0c4', [6, 0.27, 0.2]], [cyl(0.48, 0.48, 0.02, 14), '#4fb4dc', [6, 0.55, 0.2]]);
  for (const s of [-0.52, 0.52]) P.push([box(0.09, 1.3, 0.09), '#a5693f', [6 + s, 0.9, 0.2]]);
  P.push([cyl(0.02, 0.95, 0.5, 4), '#e8674f', [6, 1.75, 0.2], 1, [0, 0.785, 0]]);
  P.push([box(0.09, 0.7, 0.09), '#a5693f', [1.15, 0.35, 6.9]], [box(0.36, 0.28, 0.5), '#ea5a47', [1.15, 0.8, 6.9]], [box(0.03, 0.2, 0.06), '#ffd84d', [1.36, 0.95, 6.85]]);
  for (let i = 0; i < 9; i++) { const a = R() * 6.28, r = 6.9 + R() * 0.6; P.push([S6, '#c8cdca', [Math.cos(a) * r, 0.05, Math.sin(a) * r], [0.2 + R() * 0.15, 0.13, 0.18]]); }
  return mesh(P);
}
function tufts() {
  const R = rng('grass'), G = new THREE.Group(), D = new THREE.Object3D(), blade = merge([-1, 0, 1].map(i => [cyl(0.005, 0.035, 0.22, 3), '#6db84c', [i * 0.05, 0.1, 0], 1, [0, 0, -i * 0.35]]));
  const flower = merge([[cyl(0.01, 0.01, 0.16, 3), '#6db84c', [0, 0.08, 0]], [S6, '#ffffff', [0, 0.18, 0], [0.065, 0.035, 0.065]], [S6, '#ffd84d', [0, 0.205, 0], 0.028]]);
  for (const [g, n] of [[blade, 170], [flower, 46]]) {
    const I = new THREE.InstancedMesh(g, mat, n);
    for (let i = 0; i < n; i++) { const a = R() * 6.283, r = 6.3 + R() * 1.4; D.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); if (Math.abs(D.position.x) < 0.7 && D.position.z > 3) D.position.x += 1.4; D.rotation.y = R() * 6; D.scale.setScalar(0.8 + R() * 0.7); D.updateMatrix(); I.setMatrixAt(i, D.matrix); }
    I.receiveShadow = true; G.add(I);
  }
  return G;
}

/* ---- 待辦圖示 ---- */
const ICONS = {
  water: ['#2f9fe0', c => { c.beginPath(); c.moveTo(64, 26); c.bezierCurveTo(100, 68, 92, 98, 64, 98); c.bezierCurveTo(36, 98, 28, 68, 64, 26); c.fill(); }],
  fertilize: ['#8a5a34', c => { c.beginPath(); c.ellipse(46, 52, 20, 11, 0.6, 0, 7); c.ellipse(84, 44, 20, 11, -0.6, 0, 7); c.fill(); c.fillRect(60, 50, 8, 46); }],
  repot: ['#dc6b3f', c => { c.beginPath(); c.moveTo(34, 50); c.lineTo(94, 50); c.lineTo(84, 98); c.lineTo(44, 98); c.fill(); c.fillRect(28, 34, 72, 16); }],
  move: ['#f0a818', c => { c.beginPath(); c.arc(64, 64, 19, 0, 7); c.fill(); for (let i = 0; i < 8; i++) { const a = i * 0.785; c.beginPath(); c.lineWidth = 8; c.lineCap = 'round'; c.strokeStyle = '#fff'; c.moveTo(64 + Math.cos(a) * 29, 64 + Math.sin(a) * 29); c.lineTo(64 + Math.cos(a) * 38, 64 + Math.sin(a) * 38); c.stroke(); } }],
  photo: ['#e8607c', c => { c.fillRect(30, 46, 68, 46); c.fillRect(50, 36, 28, 14); c.fillStyle = '#e8607c'; c.beginPath(); c.arc(64, 69, 15, 0, 7); c.fill(); }]
};
const iconMat = {};
for (const k in ICONS) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.beginPath(); c.arc(64, 62, 60, 0, 7); c.fill(); c.fillStyle = ICONS[k][0]; c.beginPath(); c.arc(64, 62, 52, 0, 7); c.fill(); c.fillStyle = '#fff'; ICONS[k][1](c);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; iconMat[k] = new THREE.SpriteMaterial({ map: t, depthTest: false });
}

/* ---- 主程式 ---- */
export function createGarden(canvas, { onPick, onFarmer }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'default' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 1, 90), ctl = new OrbitControls(cam, canvas);
  cam.position.set(4, 13.5, 21); ctl.target.set(0, 0.4, 0);
  Object.assign(ctl, { enablePan: false, enableDamping: true, dampingFactor: 0.08, minDistance: 9, maxDistance: 44, minPolarAngle: 0.35, maxPolarAngle: 1.32, rotateSpeed: 0.6 });
  const hemi = new THREE.HemisphereLight('#ffffff', '#a8c878', 1.7), sun = new THREE.DirectionalLight('#fff3d6', 2.4);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 50 }); sun.shadow.normalBias = 0.05;
  const isl = island(); isl.castShadow = true; scene.add(hemi, sun, isl, tufts());
  const clouds = [[-7, 6.5, -9, 1.3], [8, 5.5, -10, 1], [10, -1.5, 5, 0.9], [-10.5, -1, 4, 1.1]].map(([x, y, z, k]) => { const m = mesh([[S8, '#fff', [0, 0, 0], [1.1, 0.6, 0.7]], [S8, '#fff', [0.9, -0.1, 0], [0.8, 0.45, 0.6]], [S8, '#fff', [-0.9, -0.12, 0.1], [0.8, 0.42, 0.55]]], new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#8a98a8' }), false); m.receiveShadow = false; m.position.set(x, y, z); m.scale.setScalar(k); scene.add(m); return m; });
  const F = farmer(); F.position.set(0, 0.05, ROW0 + 1.05); scene.add(F);
  // 雨與澆水的水滴
  const rainN = 260, rp = new Float32Array(rainN * 6), rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  const drops = Array.from({ length: rainN }, () => [Math.random() * 16 - 8, Math.random() * 9, Math.random() * 16 - 8]);
  const rainL = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: '#d8f0ff', transparent: true, opacity: 0.65 })); rainL.visible = false; rainL.frustumCulled = false; scene.add(rainL);
  const FX = 26, fx = new THREE.InstancedMesh(S6, new THREE.MeshBasicMaterial({ color: '#58bff0' }), FX), fxs = Array.from({ length: FX }, () => ({ t: 9 })); fx.frustumCulled = false; fx.visible = false; scene.add(fx);

  const plants = new Map(), O = new THREE.Object3D();
  let W0 = 1, H0 = 1, inset = { bottom: 0, right: 0 }, tier = 0, last = 0, busyUntil = 0, lookAt = null;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function layout() {
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, [2, 1.5, 1.2][tier])); renderer.setSize(W0, H0, false);
    renderer.shadowMap.enabled = sun.castShadow = tier < 2; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
    const vw = Math.max(80, W0 - inset.right), vh = Math.max(80, H0 - inset.bottom);
    // 讓花園落在沒有被面板擋住的區域正中央
    cam.aspect = vw / vh; cam.setViewOffset(vw, vh, 0, 0, W0, H0); cam.updateProjectionMatrix();
  }
  function fit() { const vw = W0 - inset.right, vh = Math.max(80, H0 - inset.bottom), a = vw / vh, d = Math.min(42, Math.max(23, 21.5 / Math.min(1, a * 0.86))); cam.position.sub(ctl.target).setLength(d).add(ctl.target); }

  /* 農夫的動作：走道移動 → 做事 → 休息 */
  let q = [], cur = null, acting = null, step = 0, restUntil = 0, facing = 0;
  const aisle = z => { let b = 99, r = ROW0 + 1.05; for (let i = -1; i < 4; i++) { const a = ROW0 - i * GAP - 1.05; if (Math.abs(a - z) < b) { b = Math.abs(a - z); r = a; } } return r; };
  function route(x, z) {
    const pts = [], a = aisle(F.position.z), b = aisle(z), gaps = [-1.5, -0.5, 0.5, 1.5].map(n => n * GAP);
    if (Math.abs(a - b) > 0.1) { const gx = gaps.reduce((m, g) => Math.abs(g - (F.position.x + x) / 2) < Math.abs(m - (F.position.x + x) / 2) ? g : m); pts.push([gx, a], [gx, b]); }
    else pts.push([F.position.x, a]);
    pts.push([x, b], [x, z]); return pts;
  }
  function goPlant(id, act, cb) { const g = plants.get(id); if (!g) { cb && cb(); return; } q = route(g.position.x + 0.8, g.position.z + 0.5); acting = { act, id, cb, until: 0 }; cur = null; restUntil = 0; }
  function wander(now) {
    const ids = [...plants.keys()], due = ids.filter(i => plants.get(i).userData.v.task);
    const pool = due.length && Math.random() < 0.6 ? due : ids;
    if (pool.length) goPlant(pool[Math.floor(Math.random() * pool.length)], 'look'); else q = route((Math.random() - 0.5) * 6, aisle(Math.random() * 6 - 3));
  }
  function moveFarmer(dt, now) {
    const u = F.userData; let walking = false;
    if (!cur && q.length) cur = q.shift();
    if (cur) {
      const dx = cur[0] - F.position.x, dz = cur[1] - F.position.z, d = Math.hypot(dx, dz), sp = (acting && acting.act !== 'look' ? 3 : 1.35) * dt;
      if (d < 0.06) cur = null; else { walking = true; const k = Math.min(1, sp / d); F.position.x += dx * k; F.position.z += dz * k; facing = Math.atan2(dx, dz); step += sp * 5; }
      if (!cur && !q.length && acting && !acting.until) { acting.until = now + (acting.act === 'look' ? 2600 : 3000); facing = -2.05; }
      else if (!cur && !q.length && !acting) restUntil = now + 2500;
    } else if (acting) {
      if (now > acting.until) { const cb = acting.cb; restUntil = now + 1400 + Math.random() * 1800; acting = null; cb && cb(); }
    } else if (now > restUntil && !still) wander(now);
    let da = facing - F.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da)); F.rotation.y += da * Math.min(1, dt * 9);
    const s = walking ? Math.sin(step) : 0, work = acting && acting.until && acting.act !== 'look';
    u.legL.rotation.x = s * 0.7; u.legR.rotation.x = -s * 0.7; u.armL.rotation.x = -s * 0.6; u.armL.rotation.z = -0.25;
    u.armR.rotation.x += ((work ? -1.35 : s * 0.3) - u.armR.rotation.x) * Math.min(1, dt * 8); u.armR.rotation.z = work ? 0 : 0.25;
    u.can.rotation.x += ((work && acting.act === 'water' ? 1.75 : 0) - u.can.rotation.x) * Math.min(1, dt * 7);
    F.position.y = 0.05 + (walking ? Math.abs(Math.cos(step)) * 0.05 : 0); u.head.rotation.z = Math.sin(now / 900) * 0.04; u.head.rotation.x = acting && acting.until ? 0.2 : 0;
    if (work) spray(acting);
    // 揮手
    if (!walking && !acting && q.length === 0 && restUntil - now > 300) u.armL.rotation.z = -2.5 + Math.sin(now / 130) * 0.25;
  }
  let sprayT = 0;
  function spray(a) { sprayT++; if (sprayT % 3) return; const f = fxs.find(f => f.t > 0.8), g = plants.get(a.id); if (!f || !g) return; const w = a.act === 'water'; f.t = 0; f.up = !w; f.x = g.position.x + (Math.random() - 0.5) * 0.5; f.z = g.position.z + (Math.random() - 0.5) * 0.4 + (w ? 0.1 : 0); f.y = w ? 1.45 : 0.6; fx.material.color.set({ water: '#58bff0', fertilize: '#ffd84d', repot: '#d98a55', photo: '#ff9fb4', move: '#ffd84d' }[a.act] || '#ffd84d'); }
  function updateFx(dt) { let any = false; fxs.forEach((f, i) => { f.t += dt; const on = f.t < 0.8; any = any || on; O.position.set(f.x || 0, on ? f.y + (f.up ? f.t * 1.1 : -f.t * f.t * 1.5) : -50, f.z || 0); O.scale.setScalar(on ? 0.045 * (1 - f.t * 0.6) : 0.001); O.updateMatrix(); fx.setMatrixAt(i, O.matrix); }); fx.visible = any; if (any) fx.instanceMatrix.needsUpdate = true; }

  /* 主迴圈：平常 30fps，操作或工作時 60fps */
  let slow = 0, frames = 0, fpsT = 0, fps = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const active = now < busyUntil || (acting && acting.act !== 'look'), gap = now - last;
    if (!active && gap < 31) return;
    const dt = Math.min(0.06, gap / 1000); last = now;
    frames++; if (now - fpsT > 1000) { fps = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now; slow = fps < 24 && fps > 7 ? slow + 1 : 0; if (slow >= 4 && tier < 2 && !document.hidden) { tier++; slow = 0; layout(); } }
    moveFarmer(dt, now); updateFx(dt);
    plants.forEach(g => { const u = g.userData, v = u.v; u.top.rotation.z = (still ? 0 : Math.sin(now / 1100 + u.phase) * 0.035) + (v.droop ? 0.22 : 0); if (u.icon) u.icon.position.y = u.iy + (still ? 0 : Math.sin(now / 350 + u.phase) * 0.06); if (u.pop > 0) { u.pop -= dt; const b = 1 + Math.sin(u.pop * 14) * 0.1 * Math.max(0, u.pop); u.top.scale.set(u.gs * b, u.gs * u.dy * (2 - b), u.gs * b); } });
    if (!still) clouds.forEach((c, i) => { c.position.x += dt * 0.08 * (i % 2 ? 1 : -1); if (Math.abs(c.position.x) > 13) c.position.x *= -0.98; });
    if (rainL.visible) { drops.forEach((d, i) => { d[1] -= dt * 11; if (d[1] < 0) d[1] = 9; rp.set([d[0], d[1], d[2], d[0] + 0.03, d[1] + 0.3, d[2]], i * 6); }); rg.attributes.position.needsUpdate = true; }
    if (lookAt) { ctl.target.lerp(lookAt, Math.min(1, dt * 4)); if (ctl.target.distanceTo(lookAt) < 0.02) lookAt = null; }
    ctl.update(); renderer.render(scene, cam); api.onFrame && api.onFrame();
  }
  document.addEventListener('visibilitychange', () => { last = fpsT = performance.now(); frames = slow = 0; });

  /* 點選 */
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2(); let down = null;
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; busyUntil = performance.now() + 4000; });
  canvas.addEventListener('pointermove', () => { busyUntil = performance.now() + 2000; }); canvas.addEventListener('wheel', () => { busyUntil = performance.now() + 2000; }, { passive: true });
  canvas.addEventListener('pointerup', e => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 9) return;
    const b = canvas.getBoundingClientRect(); ptr.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); ray.setFromCamera(ptr, cam);
    const h = ray.intersectObjects([F, ...plants.values()], true)[0]; if (!h) return;
    let o = h.object; while (o && o !== F && !o.userData.id) o = o.parent;
    if (o === F) onFarmer && onFarmer(); else if (o) onPick(o.userData.id);
  });

  const api = {
    onFrame: null,
    resize(w, h, ins) { const first = W0 === 1, ch = ins.bottom !== inset.bottom || ins.right !== inset.right || Math.abs(w - W0) > 40; W0 = w; H0 = h; inset = ins; layout(); if (first || ch) fit(); },
    setPlants(views) {
      const keep = new Set(views.map(v => v.id));
      plants.forEach((g, id) => { if (!keep.has(id)) { scene.remove(g); g.traverse(o => o.geometry && o.geometry.dispose()); plants.delete(id); } });
      views.slice(0, SPOTS.length).forEach((v, i) => {
        let g = plants.get(v.id); const sig = [v.form, v.color, v.pot].join();
        if (g && g.userData.sig !== sig) { scene.remove(g); plants.delete(v.id); g = null; }
        if (!g) { g = plantGroup(v); g.userData.sig = sig; g.userData.pop = 0.9; plants.set(v.id, g); scene.add(g); }
        const u = g.userData, s = SPOTS[i]; g.position.set(s.x, 0.05, s.z); u.v = v; u.gs = v.grow * (0.75 + u.k * 0.45); u.dy = v.droop ? 0.8 : 1; u.top.scale.set(u.gs, u.gs * u.dy, u.gs); u.top.material.color.set(v.droop ? '#e8cf8a' : v.weak ? '#efe3a8' : '#ffffff');
        if (u.icon) { g.remove(u.icon); u.icon = null; }
        if (v.task) { u.icon = new THREE.Sprite(iconMat[v.task]); u.icon.scale.setScalar(0.62); u.iy = 0.5 * u.k + u.gs * 0.95 + 0.55; u.icon.position.y = u.iy; u.icon.renderOrder = 5; g.add(u.icon); }
      });
    },
    setSky({ alt, az, cloud = 0, rain = 0 }) {
      const day = Math.max(0, Math.min(1, (alt + 6) / 18)), a = az * Math.PI / 180, e = Math.max(alt, 24) * Math.PI / 180, gloom = 1 - cloud / 100 * 0.45;
      sun.position.set(-Math.sin(a) * 22 * Math.cos(e), 22 * Math.sin(e) + 3, Math.cos(a) * 22 * Math.cos(e)); // 南方朝向鏡頭
      if (alt < 0) sun.position.set(-8, 18, 10);
      sun.intensity = (0.7 + 1.9 * day) * gloom; sun.color.set(day < 0.1 ? '#a9c0ff' : alt < 14 ? '#ffc58f' : '#fff3d6'); hemi.intensity = 0.95 + 0.95 * day; hemi.color.set(day < 0.1 ? '#9db4ee' : '#ffffff'); hemi.groundColor.set(day < 0.1 ? '#5a6a90' : '#a8c878');
      rainL.visible = rain > 0;
    },
    act(id, type, cb) { goPlant(id, type, () => { const g = plants.get(id); if (g) g.userData.pop = 1; cb && cb(); }); },
    look(id) { const g = plants.get(id); if (g) lookAt = new THREE.Vector3(g.position.x * 0.45, 0.4, g.position.z * 0.45); else lookAt = new THREE.Vector3(0, 0.4, 0); },
    head() { V.set(F.position.x, F.position.y + 2.3, F.position.z).project(cam); return { x: (V.x + 1) / 2 * W0, y: (1 - V.y) / 2 * H0 }; },
    stats() { return { fps, tier, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, ratio: renderer.getPixelRatio() }; }
  };
  requestAnimationFrame(frame);
  return api;
}
