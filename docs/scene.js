// 3D 花園的畫面與動作。省效能的做法：模型合併（見 models.js）、共用材質、平常鎖 30fps、跑不動就自動降畫質。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SPOTS, LANES, GAPS, HOME, FARMER_SCALE, floorY, plantGroup, farmer, island } from './models.js';
export { SPOTS };
const S6 = new THREE.SphereGeometry(1, 6, 5), V = new THREE.Vector3();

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
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(20, 1, 1, 130), ctl = new OrbitControls(cam, canvas);
  cam.position.setFromSphericalCoords(40, 0.93, 0.62); ctl.target.set(0, 0.4, 0.25); cam.position.add(ctl.target);
  Object.assign(ctl, { enablePan: false, enableDamping: true, dampingFactor: 0.08, minDistance: 13, maxDistance: 74, minPolarAngle: 0.3, maxPolarAngle: 1.36, rotateSpeed: 0.6 });
  const hemi = new THREE.HemisphereLight('#fffaf0', '#c0b088', 1.7), fill = new THREE.DirectionalLight('#fff4e4', 0.55), sun = new THREE.DirectionalLight('#fff3d6', 2.4);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -8.5, right: 8.5, top: 8.5, bottom: -8.5, near: 1, far: 50 }); sun.shadow.normalBias = 0.04; sun.shadow.radius = 4;
  scene.add(hemi, sun, fill, island());
  const F = farmer(); F.position.set(HOME.x, 0.1, HOME.z); F.rotation.y = 0.62; scene.add(F);
  // 雨與澆水的水滴
  const rainN = 260, rp = new Float32Array(rainN * 6), rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  const drops = Array.from({ length: rainN }, () => [Math.random() * 12 - 6, Math.random() * 7, Math.random() * 12 - 6]);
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
  function fit() { const vw = W0 - inset.right, vh = Math.max(80, H0 - inset.bottom), a = vw / vh, d = Math.min(72, Math.max(38, 39.5 / Math.min(1, a * 0.92))); cam.position.sub(ctl.target).setLength(d).add(ctl.target); }

  /* 農夫的動作：走道移動 → 做事 → 休息 */
  let q = [], cur = null, acting = null, step = 0, restUntil = performance.now() + 7000, facing = 0.62, lane = HOME.lane;
  const on = (l, x, z) => LANES[l].z != null ? [x, LANES[l].z] : [LANES[l].x, z];
  /** 沿著走道走到目的地，不穿過盆栽和餐桌 */
  function route(to, x, z) {
    const pts = [on(lane, F.position.x, F.position.z)], side = l => LANES[l].x != null;
    if (to !== lane) {
      const mid = (F.position.x + x) / 2, gap = GAPS.reduce((m, g) => Math.abs(g - mid) < Math.abs(m - mid) ? g : m);
      if (side(lane)) pts.push([LANES[lane].x, 0]); else if (lane === 'deck') pts.push([gap, LANES.deck.z], [gap, 0]);
      if (side(to)) pts.push([LANES[to].x, 0]); else if (to === 'deck') pts.push([gap, 0], [gap, LANES.deck.z]);
    }
    lane = to; pts.push(on(to, x, z), [x, z]); return pts;
  }
  function goPlant(id, act, cb) { const g = plants.get(id); if (!g) { cb && cb(); return; } const s = g.userData.spot; q = route(s.lane, ...s.stand); acting = { act, id, cb, until: 0 }; cur = null; restUntil = 0; }
  function wander(now) {
    const ids = [...plants.keys()], due = ids.filter(i => plants.get(i).userData.v.task);
    const pool = due.length && Math.random() < 0.6 ? due : ids;
    if (pool.length) goPlant(pool[Math.floor(Math.random() * pool.length)], 'look'); else { const [l, x, z] = [['left', HOME.x, HOME.z], ['cross', 1.6, 0], ['right', 3.08, 3], ['deck', -1.6, -2.55], ['left', -3.3, 2]][Math.floor(Math.random() * 5)]; q = route(l, x, z); }
  }
  function moveFarmer(dt, now) {
    const u = F.userData; let walking = false;
    if (!cur && q.length) cur = q.shift();
    if (cur) {
      const dx = cur[0] - F.position.x, dz = cur[1] - F.position.z, d = Math.hypot(dx, dz), sp = (acting && acting.act !== 'look' ? 3 : 1.35) * dt;
      if (d < 0.06) cur = null; else { walking = true; const k = Math.min(1, sp / d); F.position.x += dx * k; F.position.z += dz * k; facing = Math.atan2(dx, dz); step += sp * 5; }
      if (!cur && !q.length && acting && !acting.until) { acting.until = now + (acting.act === 'look' ? 2600 : 3000); const g = plants.get(acting.id); if (g) facing = Math.atan2(g.position.x - F.position.x, g.position.z - F.position.z); }
      else if (!cur && !q.length && !acting) { restUntil = now + 4000; facing = Math.atan2(cam.position.x - F.position.x, cam.position.z - F.position.z); }
    } else if (acting) {
      if (now > acting.until) { const cb = acting.cb; restUntil = now + 1400 + Math.random() * 1800; acting = null; cb && cb(); }
    } else if (now > restUntil && !still) wander(now);
    let da = facing - F.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da)); F.rotation.y += da * Math.min(1, dt * 9);
    const s = walking ? Math.sin(step) : 0, work = acting && acting.until && acting.act !== 'look';
    u.legL.rotation.x = s * 0.7; u.legR.rotation.x = -s * 0.7; u.armL.rotation.x = -s * 0.6; u.armL.rotation.z = -0.25;
    u.armR.rotation.x += ((work ? -1.35 : s * 0.3) - u.armR.rotation.x) * Math.min(1, dt * 8); u.armR.rotation.z = work ? 0 : 0.25;
    u.can.visible = !!(acting && acting.act === 'water'); u.basket.visible = !u.can.visible;
    u.can.rotation.x += ((work && acting.act === 'water' ? 1.75 : 0) - u.can.rotation.x) * Math.min(1, dt * 7);
    ground += (floorY(F.position.x, F.position.z) - ground) * Math.min(1, dt * 12); F.position.y = ground + (walking ? Math.abs(Math.cos(step)) * 0.05 : 0); u.body.scale.y = 1 + (still ? 0 : Math.sin(now / 450) * 0.008); u.head.rotation.z = Math.sin(now / 900) * 0.04; u.head.rotation.x = acting && acting.until ? 0.2 : 0;
    if (work) spray(acting);
    // 揮手
    if (!walking && !acting && q.length === 0 && restUntil - now > 300) u.armL.rotation.z = -2.5 + Math.sin(now / 130) * 0.25;
  }
  let sprayT = 0, ground = 0.1;
  function spray(a) { sprayT++; if (sprayT % 3) return; const f = fxs.find(f => f.t > 0.8), g = plants.get(a.id); if (!f || !g) return; const w = a.act === 'water'; f.t = 0; f.up = !w; f.x = g.position.x + (Math.random() - 0.5) * 0.5; f.z = g.position.z + (Math.random() - 0.5) * 0.4 + (w ? 0.1 : 0); f.y = g.position.y + (w ? 1.35 : 0.6); fx.material.color.set({ water: '#58bff0', fertilize: '#ffd84d', repot: '#d98a55', photo: '#ff9fb4', move: '#ffd84d' }[a.act] || '#ffd84d'); }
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
    if (rainL.visible) { drops.forEach((d, i) => { d[1] -= dt * 11; if (d[1] < 0) d[1] = 7; rp.set([d[0], d[1], d[2], d[0] + 0.03, d[1] + 0.3, d[2]], i * 6); }); rg.attributes.position.needsUpdate = true; }
    if (lookAt) { ctl.target.lerp(lookAt, Math.min(1, dt * 4)); if (ctl.target.distanceTo(lookAt) < 0.02) lookAt = null; }
    ctl.update(); fill.position.copy(cam.position); renderer.render(scene, cam); api.onFrame && api.onFrame();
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
        const u = g.userData, s = SPOTS[i]; g.position.set(s.x, s.y, s.z); u.spot = s; u.v = v; u.gs = v.grow * (0.55 + u.k * 0.5); u.dy = v.droop ? 0.8 : 1; u.top.scale.set(u.gs, u.gs * u.dy, u.gs); u.top.material.color.set(v.droop ? '#e8cf8a' : v.weak ? '#efe3a8' : '#ffffff');
        if (u.icon) { g.remove(u.icon); u.icon = null; }
        if (v.task) { u.icon = new THREE.Sprite(iconMat[v.task]); u.icon.scale.setScalar(0.62); u.iy = 0.43 * u.k + u.gs * 0.95 + 0.5; u.icon.position.y = u.iy; u.icon.renderOrder = 5; g.add(u.icon); }
      });
    },
    setSky({ alt, az, cloud = 0, rain = 0 }) {
      const day = Math.max(0, Math.min(1, (alt + 6) / 18)), a = az * Math.PI / 180, e = Math.max(alt, 24) * Math.PI / 180, gloom = 1 - cloud / 100 * 0.45;
      sun.position.set(-Math.sin(a) * 22 * Math.cos(e), 22 * Math.sin(e) + 3, Math.cos(a) * 22 * Math.cos(e)); // 南方朝向鏡頭
      if (alt < 0) sun.position.set(-8, 18, 10);
      sun.intensity = (0.7 + 1.9 * day) * gloom; sun.color.set(day < 0.1 ? '#a9c0ff' : alt < 14 ? '#ffcf9e' : '#fff0d8'); hemi.intensity = 1.45 + 0.3 * day; fill.intensity = 0.4 + 0.15 * day; hemi.color.set(day < 0.1 ? '#9db4ee' : '#fffaf0'); hemi.groundColor.set(day < 0.1 ? '#5a6a90' : '#c0b088');
      rainL.visible = rain > 0;
    },
    act(id, type, cb) { goPlant(id, type, () => { const g = plants.get(id); if (g) g.userData.pop = 1; cb && cb(); }); },
    look(id) { const g = plants.get(id); if (g) lookAt = new THREE.Vector3(g.position.x * 0.45, 0.4, g.position.z * 0.45); else lookAt = new THREE.Vector3(0, 0.4, 0.25); },
    head() { V.set(F.position.x, F.position.y + 1.85 * FARMER_SCALE, F.position.z).project(cam); return { x: (V.x + 1) / 2 * W0, y: (1 - V.y) / 2 * H0 }; },
    stats() { return { fps, tier, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, ratio: renderer.getPixelRatio() }; }
  };
  requestAnimationFrame(frame);
  return api;
}
