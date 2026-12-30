// 用手機感測器量「窗戶朝哪邊」和「對面擋到幾度」。數值只在這台手機上計算，不需要 GPS。
const touch = () => navigator.maxTouchPoints > 0;
/** 可以用就回傳 null，不能用就回傳 [標題, 原因] */
export function unavailable() {
  if (!touch()) return ['要用手機量', '這台裝置沒有方向感測器。用手機打開花園，就能量了。'];
  if (!isSecureContext) return ['測試機不能量', '功能還在，線上版可以用。手機規定網址有加密（https）才能讀取方向，測試機沒有加密。'];
  if (!('DeviceOrientationEvent' in window)) return ['這支手機不能量', '瀏覽器沒有提供方向感測器。'];
  return null;
}
const HELP = {
  face: ['窗戶朝哪邊', '站在窗邊，手機平放、頂端指向窗外。', '就是這個方向'],
  height: ['對面擋到多高', '手機頂端對準對面大樓或樹的最高處，眼睛沿著手機側邊看過去。', '記下這個高度']
};
const dial = `<svg viewBox="0 0 240 240" role="img" aria-label="指南針"><circle cx="120" cy="120" r="112" fill="#f8ecda" stroke="#5f7848" stroke-width="6"/><g id="c-rose">${Care.FACES.map((f, i) => `<g transform="rotate(${i * 45} 120 120)"><path d="M120 ${i % 2 ? 22 : 16}v${i % 2 ? 9 : 15}" stroke="${i ? '#77604f' : '#d9472b'}" stroke-width="5" stroke-linecap="round"/><text x="120" y="${i % 2 ? 50 : 56}" text-anchor="middle" font-size="${i % 2 ? 14 : 22}" fill="${i ? '#4a3226' : '#d9472b'}">${f}</text></g>`).join('')}</g><path d="M120 74l17 46-17-10-17 10z" fill="#5f7848"/><path d="M120 0l11 17h-22z" fill="#d9472b"/></svg>`;
const gauge = `<svg viewBox="0 0 240 180" role="img" aria-label="遮擋高度"><rect width="240" height="180" rx="20" fill="#cbd7b4"/><path id="c-shade" fill="#4a3226" opacity=".22"/><rect y="150" width="240" height="30" fill="#8fa870"/><path id="c-line" stroke="#d9472b" stroke-width="5" stroke-linecap="round"/><circle cx="34" cy="138" r="11" fill="#ffd9b8"/><path d="M14 133h40l-9-5a11 11 0 0 0-22 0z" fill="#f2c867"/></svg>`;

/** 開始量。必須直接在點擊事件裡呼叫，iPhone 才會跳出允許視窗。量好會呼叫 done(度數) */
export function measure(mode, done) {
  const ask = DeviceOrientationEvent.requestPermission, permit = ask ? ask.call(DeviceOrientationEvent) : Promise.resolve('granted');
  const [title, how, ok] = HELP[mode], box = document.createElement('dialog'); box.id = 'compass';
  box.innerHTML = `<h2>${title}</h2><p>${how}</p>${mode === 'face' ? dial : gauge}<p id="c-read" role="status">等待感測器…</p><p id="c-hint"></p><div class="row"><button type="button" class="btn" id="c-ok" disabled>${ok}</button><button type="button" class="btn alt" id="c-no">取消</button></div>`;
  document.body.append(box); box.showModal();
  const el = i => box.querySelector('#c-' + i), hint = t => { if (el('hint').textContent !== t) el('hint').textContent = t; };
  let x = 0, y = 0, n = 0, value = null, absolute = false, wait;
  const fail = t => { el('read').textContent = '量不到'; hint(t); el('ok').disabled = true; };
  function read(e) {
    let v, tilt = Math.max(Math.abs(e.beta || 0), Math.abs(e.gamma || 0));
    if (mode === 'height') { if (e.beta == null) return; v = Care.tiltUp(e.beta); }
    else if (typeof e.webkitCompassHeading === 'number') { if (e.webkitCompassHeading < 0 || e.webkitCompassAccuracy < 0) { n = 0; el('ok').disabled = true; return hint('指南針還沒準備好，拿著手機在空中畫幾次 8 字。'); } v = e.webkitCompassHeading; }
    else if (e.type === 'deviceorientationabsolute' && e.alpha != null) { absolute = true; v = 360 - e.alpha; }
    else return;
    clearTimeout(wait);
    // 用向量平均，避免 359 度和 1 度平均成 180 度
    const r = v * Math.PI / 180, k = n ? 0.15 : 1; x += (Math.cos(r) - x) * k; y += (Math.sin(r) - y) * k; n++;
    value = Math.atan2(y, x) * 180 / Math.PI; if (mode === 'face') value = (value + 360) % 360;
    const moving = Math.abs(((v - value + 540) % 360) - 180) > 6;
    if (mode === 'face') {
      const d = Math.round(value) % 360, f = Care.faceOf(value), flat = tilt < 40, side = (screen.orientation?.angle ?? window.orientation ?? 0) !== 0;
      el('rose').setAttribute('transform', `rotate(${-value} 120 120)`); el('read').textContent = `${Care.FACES[f.face]}　${d} 度`;
      hint(side ? '請把手機轉成直的再量。' : !flat ? '手機再放平一點。' : moving ? '先停住不動一下。' : f.edge ? `剛好在${Care.FACES[f.face]}和${Care.FACES[f.next]}的交界，建議換個位置再量一次。` : e.webkitCompassAccuracy > 25 ? '訊號不太穩，離鐵窗遠一點、拿掉磁吸手機殼。' : '很穩，可以記下來了。');
      el('ok').disabled = side || !flat || moving || n < 8;
    } else {
      const d = Math.round(value), a = Math.max(0, Math.min(89, value)) * Math.PI / 180, L = 330, px = 34 + Math.cos(a) * L, py = 138 - Math.sin(a) * L;
      el('line').setAttribute('d', `M34 138L${px} ${py}`); el('shade').setAttribute('d', `M34 138L${px} ${py}L364 138z`); el('read').textContent = d < 0 ? '往下了' : `仰角 ${d} 度`;
      hint(d < 0 || d > 85 ? '把手機頂端對準大樓最高處。' : moving ? '先停住不動一下。' : d <= 8 ? '幾乎沒有擋到，可以取消勾選「擋住陽光」。' : `太陽低於 ${d} 度時會被擋住。`);
      el('ok').disabled = d < 0 || d > 85 || moving || n < 8;
    }
  }
  const types = ['deviceorientation', 'deviceorientationabsolute'], on = e => { if (!(absolute && e.type === 'deviceorientation' && mode === 'face')) read(e); };
  const stop = () => { clearTimeout(wait); types.forEach(t => removeEventListener(t, on)); box.remove(); };
  box.addEventListener('close', stop); el('no').onclick = () => { box.close(); stop(); };
  el('ok').onclick = () => { const v = Math.round(value); box.close(); stop(); done(mode === 'face' ? v % 360 : v); };
  permit.then(p => {
    if (!box.open) return;
    if (p !== 'granted') return fail('你沒有允許使用方向感測器。想重新選擇，請把花園整個關掉再打開。也可以取消後手動選。');
    types.forEach(t => addEventListener(t, on)); wait = setTimeout(() => { if (!n) fail('這支手機沒有回傳方向，請取消後手動選。'); }, 5000);
  }).catch(() => fail('無法開啟方向感測器，請取消後手動選。'));
}
