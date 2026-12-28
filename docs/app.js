import { createGarden, SPOTS } from './scene.js';
import { measure, unavailable } from './compass.js';
const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CITIES = { '台北市': [25.04, 121.51], '新北市': [25.01, 121.46], '基隆市': [25.13, 121.74], '桃園市': [24.99, 121.3], '新竹': [24.81, 120.97], '苗栗縣': [24.56, 120.82], '台中市': [24.15, 120.67], '彰化縣': [24.08, 120.54], '南投縣': [23.91, 120.68], '雲林縣': [23.71, 120.54], '嘉義': [23.48, 120.45], '台南市': [23, 120.21], '高雄市': [22.63, 120.3], '屏東縣': [22.67, 120.49], '宜蘭縣': [24.75, 121.75], '花蓮縣': [23.98, 121.6], '台東縣': [22.76, 121.14], '澎湖縣': [23.57, 119.58], '金門縣': [24.43, 118.32], '連江縣': [26.16, 119.95] };
const ICON = { water: '<path d="M12 3s7 7.500 7 12a7 7 0 0 1-14 0c0-4.500 7-12 7-12z"/>', fertilize: '<path d="M11 21v-8C6 13 4 10 4 6c5 0 8 2 8 6 0-4 3-6 8-6 0 4-2 7-7 7v8z"/>', repot: '<path d="M4 5h16v4H4zM6 10h12l-2 10H8z"/>', move: '<circle cx="12" cy="12" r="5"/><path d="M11 1h2v4h-2zM11 19h2v4h-2zM1 11h4v2H1zM19 11h4v2h-4z"/>', photo: '<path d="M8 6l1.500-2h5L16 6h5v13H3V6zm4 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" fill-rule="evenodd"/>' };
const LOGNAME = { water: '澆水', stillwet: '土還濕，沒有澆', fertilize: '施肥', skipfert: '這次不施肥', repot: '換盆', skiprepot: '先不換盆', move: '移動位置', keep: '位置先不動', photo: '拍照紀錄', check: '健康檢查', note: '筆記' };

/* ---- 資料：先存手機，有設定雲端時再同步 ---- */
const LS = { get(k, d) { try { return JSON.parse(localStorage.getItem('garden.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('garden.' + k, JSON.stringify(v)); return true; } catch { toast('手機空間不足，這次沒有存成功'); return false; } } };
let recs = LS.get('recs', {}), demo = null;
const box = () => demo || recs, uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function put(kind, id, data, deleted = false) { box()[id] = { kind, id, data, deleted, updatedAt: Date.now(), dirty: !demo }; if (!demo) { LS.set('recs', recs); syncSoon(); } }
const all = kind => Object.values(box()).filter(r => r.kind === kind && !r.deleted).map(r => ({ ...r.data, id: r.id }));
const plants = () => all('plant').filter(p => p.status !== 'gone').sort((a, b) => a.createdAt < b.createdAt ? -1 : 1), logs = () => all('log'), get = id => { const r = box()[id]; return r && !r.deleted ? { ...r.data, id } : null; };
const setting = (id, d) => recs['s-' + id]?.data?.v ?? d, setSetting = (id, v) => { const d = demo; demo = null; put('setting', 's-' + id, { v }); demo = d; };
const stamp = (d = new Date()) => Care.key(d) + 'T' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
function save(p) { const { id, ...d } = p; put('plant', id, d); }
function log(plantId, type, extra = {}) { const id = uid(); put('log', id, { plantId, type, at: stamp(), ...extra }); return id; }

const idb = new Promise(r => { try { const q = indexedDB.open('garden', 1); q.onupgradeneeded = () => q.result.createObjectStore('photos'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); } catch { r(null); } });
const photoDb = async (mode, fn) => { const d = await idb; if (!d) throw Error('這個瀏覽器不能存照片'); return new Promise((ok, no) => { const q = fn(d.transaction('photos', mode).objectStore('photos')); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); };

const cloud = () => LS.get('cloud', null);
async function api(action, body = {}, c = cloud()) {
  if (!c) throw Error('還沒有設定雲端');
  const r = await fetch(c.url, { method: 'POST', body: JSON.stringify({ key: c.key, action, ...body }) }), j = await r.json();
  if (!j.ok) throw Error(j.error || '雲端沒有回應'); return j;
}
let syncT, syncing = false;
function syncSoon() { clearTimeout(syncT); if (cloud()) syncT = setTimeout(sync, 1500); }
async function sync(c) {
  if (syncing || !(c || cloud())) return; syncing = true;
  try {
    const sent = Object.values(recs).filter(r => r.dirty), j = await api('sync', { records: sent.map(({ dirty, ...r }) => r) }, c);
    sent.forEach(r => { if (recs[r.id] === r) r.dirty = false; });
    let changed = false; j.records.forEach(r => { const mine = recs[r.id]; if (!mine || r.updatedAt > mine.updatedAt) { recs[r.id] = { ...r, dirty: false }; changed = true; } });
    LS.set('recs', recs); LS.set('synced', stamp()); LS.set('ai', !!j.ai); dropGps(); if (changed) refresh();
    for (const l of logs().filter(l => l.photoId && !l.driveId && !demo).slice(0, 5)) { const b = await photoDb('readonly', s => s.get(l.photoId)).catch(() => null); if (b) { const u = await api('upload', { name: l.photoId, image: await b64(b) }); const { id, ...d } = l; put('log', id, { ...d, driveId: u.driveId }); } }
  } catch (e) { if (c) throw e; } finally { syncing = false; }
}

/* ---- 天氣與位置 ---- */
// 只保留縣市：座標一律用上面 CITIES 的公開代表點，舊資料或備份裡若有定位座標也不採用
const cityOf = l => Object.keys(CITIES).find(n => l?.name?.startsWith(n)) || '台北市';
const loc = () => { const l = setting('loc', null), name = cityOf(l), [lat, lon] = CITIES[name]; return { name, lat, lon, ...(l ? {} : { guess: true }) }; };
function dropGps() { const l = setting('loc', null), c = loc(); if (l && (l.lat !== c.lat || l.lon !== c.lon || l.name !== c.name)) { setSetting('loc', c); weather = null; localStorage.removeItem('garden.weather'); } }
let weather = LS.get('weather', null);
async function loadWeather(force) {
  const l = loc(); if (!force && weather && Date.now() - weather.at < 36e5 && weather.for === l.lat + ',' + l.lon) return;
  try { const r = await fetch(Care.weatherUrl(l)); if (!r.ok) throw 0; weather = { ...Care.parseWeather(await r.json()), at: Date.now(), for: l.lat + ',' + l.lon }; LS.set('weather', weather); refresh(); } catch { if (force) toast('天氣暫時抓不到，先用平均值估算'); }
}
const SKY = c => c === undefined ? '' : c < 2 ? '晴' : c < 3 ? '多雲' : c < 4 ? '陰' : c < 50 ? '有霧' : c < 70 ? '下雨' : c < 80 ? '下雪' : c < 95 ? '陣雨' : '雷雨';
const wetSky = c => c >= 51 && c < 70 || c >= 80;

/* ---- 花園 ---- */
let garden = null, info = {}, tasks = [], view = 'today', editing = null, bubbleT = 0;
function compute() {
  const L = logs(), now = new Date(); info = {}; tasks = [];
  plants().forEach(p => { info[p.id] = Care.analyse(p, L, weather, now, loc()); tasks.push(...info[p.id].tasks); });
  tasks.sort((a, b) => b.urgency - a.urgency);
}
function paint() {
  if (garden) garden.setPlants(plants().map(p => { const a = info[p.id], t = a.tasks.slice().sort((x, y) => y.urgency - x.urgency)[0]; return { id: p.id, form: a.profile.form, color: p.color || a.profile.color, pot: p.pot, grow: Math.min(1, 0.62 + Math.max(0, a.age) / 300), droop: !a.moisture.unknown && a.moisture.over > 1.25, weak: p.health && p.health <= 2, task: t && t.type }; }));
  const s = Care.sunPos(new Date(), loc().lat, loc().lon), n = weather?.now, w = $('#world');
  garden?.setSky({ alt: s.alt, az: s.az, cloud: n?.cloud || 0, rain: n && wetSky(n.code) ? 1 : 0 });
  w.className = s.alt < -4 ? 'night' : s.alt < 9 ? 'dusk' : n && n.cloud > 80 ? 'grey' : '';
  const el = $('#weather'); el.hidden = !n; if (n) el.innerHTML = `<b>${Math.round(n.t)}°C ${SKY(n.code)}</b><br>${esc(loc().name)}・濕度 ${Math.round(n.hum)}%`;
}
function refresh() { compute(); paint(); if (!/^(form|check|gone)/.test(view) && !$('#view').contains(document.activeElement?.closest?.('input,select'))) render(); if (Date.now() > bubbleT) greet(); }
function say(text, ms = 9000) { const b = $('#bubble'); b.textContent = text; b.hidden = !garden; bubbleT = Date.now() + ms; }
let tipN = 0;
function greet() {
  const P = plants(), n = tasks.filter(t => t.urgency > 0);
  if (!P.length) return say('你好，我是小農夫！告訴我你種了什麼，我來幫你看著。');
  const h = new Date().getHours(), hi = h < 11 ? '早安' : h < 17 ? '午安' : '晚安';
  if (n.length && tipN % 2 === 0) { tipN++; return say(`${n[0].plant}：${n[0].title}${n.length > 1 ? `，還有 ${n.length - 1} 件事` : ''}`); }
  tipN++; const p = P[Math.floor(Math.random() * P.length)]; say(n.length || tipN % 2 ? `${p.name}小提醒：${info[p.id].profile.tip}` : `${hi}！大家今天都很好，不用澆水。`);
}

/* ---- 畫面 ---- */
const BTN = { water: [['water', '澆好了'], ['stillwet', '土還濕，先不澆'], ['toodry', '乾過頭了，已澆']], fertilize: [['fertilize', '施好了'], ['skipfert', '這次跳過']], repot: [['repot', '換好了'], ['skiprepot', '先不換']], move: [['move', '移好了'], ['keep', '先不移']], photo: [['photo', '拍照'], ['check', '用問的檢查']] };
const taskCard = t => `<article class="task"><div class="top"><span class="ico ${t.type}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[t.type]}</svg></span><div><h2>${esc(t.plant)}：${esc(t.title)}${t.urgency > 2 ? ' <span class="now">優先</span>' : ''}</h2><p>${esc(t.why)}</p><p class="how">${esc(t.how)}</p></div></div><div class="row">${BTN[t.type].map(([k, n], i) => `<button type="button" class="btn ${i ? 'alt' : ''}" data-do="${k}" data-id="${t.plantId}">${n}</button>`).join('')}</div></article>`;
const nice = k => { const d = Care.days(new Date(), k + 'T00:00'); return d <= 0 ? '今天' : d === 1 ? '明天' : d === 2 ? '後天' : `${+k.slice(5, 7)}/${+k.slice(8, 10)}（${d} 天後）`; };
const opt = (o, v) => Object.entries(o).map(([k, n]) => `<option value="${esc(k)}" ${String(v) === k ? 'selected' : ''}>${esc(n.name || n)}</option>`).join('');
/* 澆水防呆：只有小農夫判斷該澆水時，才會出現澆水按鈕、也才記得下來 */
const needsWater = id => !!info[id]?.tasks.some(t => t.type === 'water');
function dryNote(id) {
  const today = Care.key(new Date()), L = logs().filter(l => l.plantId === id && l.at.slice(0, 10) === today), due = info[id].moisture.due;
  if (L.some(l => l.type === 'water')) return '今天澆過水了。';
  if (L.some(l => l.type === 'stillwet')) return '今天檢查過，土還濕，先不用澆。';
  return due <= today ? '今天會淋到雨，先不用澆。' : '現在不用澆水。';
}
const VIEWS = {
  today() {
    const P = plants();
    if (!P.length) return `<div class="head"><h1>花園還是空的</h1></div><p>先加入你正在種的植物，小農夫會依照品種、位置和天氣，告訴你什麼時候該做什麼。</p><div class="row"><button class="btn" data-go="form">加入第一株植物</button><button class="btn alt" data-do="demo">先看示範花園</button></div>`;
    const next = P.map(p => ({ p, d: info[p.id].moisture.due })).filter(x => x.d > Care.key(new Date())).sort((a, b) => a.d < b.d ? -1 : 1).slice(0, 5);
    return `<div class="head"><h1>${tasks.length ? `今天有 ${tasks.length} 件事` : '今天都照顧好了'}</h1></div>${loc().guess && !demo ? '<div class="note" style="margin:0 0 12px"><p>目前先用台北市估算。選好你的縣市，日照和天氣才會準。</p><button class="link" data-go="settings">選擇縣市</button></div>' : ''}${tasks.map(taskCard).join('')}${next.length ? `<section class="block"><h2>接下來澆水</h2><ul class="log">${next.map(x => `<li><time>${nice(x.d)}</time><span>${esc(x.p.name)}</span></li>`).join('')}</ul></section>` : ''}`;
  },
  plants() {
    const P = plants(), G = all('plant').filter(p => p.status === 'gone');
    return `<div class="head"><h1>我的植物</h1><button class="btn" data-go="form">新增</button></div>${P.length > SPOTS.length ? `<p class="muted">花園裡最多顯示 ${SPOTS.length} 盆，其他的仍會照常提醒。</p>` : ''}<div class="list">${P.map(p => { const a = info[p.id]; return `<button type="button" data-go="plant:${p.id}"><span class="dot" style="--c:#${a.profile.color}"><i></i></span><span><h3>${esc(p.name)}</h3><small>${esc(Care.PLACES[p.place.kind].name)}・${a.tasks.length ? a.tasks.map(t => esc(t.title)).join('、') : '下次澆水 ' + nice(a.moisture.due)}</small></span><span class="muted">種了 ${Math.max(0, a.age)} 天</span></button>`; }).join('') || '<p>還沒有植物。</p>'}</div>${G.length ? `<section class="block"><h2>紀念角</h2><ul class="log">${G.map(p => `<li><time>${esc(p.name)}</time><span>${esc(p.lesson || '謝謝你陪過這座花園')}</span></li>`).join('')}</ul></section>` : `<section class="block"><button class="link" data-go="form-gone">把之前沒養活的植物放進紀念角</button></section>`}`;
  },
  plant(id) {
    const p = get(id); if (!p || !info[id]) return VIEWS.plants();
    const a = info[id], s = a.profile, m = a.moisture, L = logs().filter(l => l.plantId === id).sort((x, y) => x.at < y.at ? 1 : -1), ph = L.filter(l => l.photoId), top = Math.max(12, a.hours);
    const sun = p.place.kind === 'balcony' || p.place.kind === 'window' ? '朝' + Care.FACES[p.place.face] : '', shade = p.place.blocked ? `<p class="muted">已扣掉對面遮擋：太陽低於 ${+(p.place.blockAlt ?? 35)} 度不算${p.place.blockAlt == null ? '（假設值）' : ''}</p>` : '';
    return `<div class="head"><div><h1>${esc(p.name)}</h1><p>${esc(p.profile || p.guess ? '以' + (p.kind || p.species) + '照顧' : p.species)}・${sun}${esc(Care.PLACES[p.place.kind].name)}・種了 ${Math.max(0, a.age)} 天</p></div><button class="link" data-go="plants">返回</button></div>
${a.tasks.map(taskCard).join('')}
<div class="meter"><div><span>盆土水分（估計）</span><span>${m.unknown ? '還不知道' : Math.round(m.level * 100) + '%，下次澆水 ' + nice(m.due)}</span></div><u><i style="width:${m.unknown ? 0 : m.level * 100}%;--c:#3b9fdc"></i></u>${needsWater(id) ? '' : `<p class="muted" style="margin-top:6px">${dryNote(id)}</p>`}</div>
<div class="meter"><div><span>晴天直射日照</span><span>${a.hours} 小時，需要 ${s.sun[0]}–${s.sun[1]}</span></div><u><b style="left:${s.sun[0] / top * 100}%;width:${(s.sun[1] - s.sun[0]) / top * 100}%"></b><i style="width:${a.hours / top * 100}%;--c:#ffc93cbb"></i></u>${shade}</div>
<div class="meter"><div><span>今天戶外濕度</span><span>${a.humidity == null ? '沒有資料' : Math.round(a.humidity) + '%'}，喜歡 ${s.hum[0]}–${s.hum[1]}%</span></div><u><b style="left:${s.hum[0]}%;width:${s.hum[1] - s.hum[0]}%"></b><i style="width:${a.humidity || 0}%;--c:#7cc4cbbb"></i></u></div>
<div class="row"><button class="btn alt" data-do="photo" data-id="${id}">拍照</button><button class="btn alt" data-do="check" data-id="${id}">健康檢查</button><button class="btn alt" data-do="fertilize" data-id="${id}">我施肥了</button></div>
<section class="block"><h2>怎麼照顧</h2><p>${esc(s.tip)}</p><ul class="log" style="margin-top:9px"><li><time>土壤</time><span>${esc(s.soil)}</span></li><li><time>適合溫度</time><span>${s.temp[0]}–${s.temp[1]}°C</span></li><li><time>施肥</time><span>${s.fertM.join('、')} 月，每 ${s.fert} 天一次</span></li><li><time>換盆</time><span>${s.repot ? `約每 ${s.repot} 個月，適合 ${s.repotM.join('、')} 月` : '一年生，通常不用換盆'}</span></li></ul></section>
<section class="block"><h2>生長照片</h2>${ph.length ? `<div class="photos">${ph.map(l => `<figure><img alt="${esc(p.name)} ${l.at.slice(0, 10)}" data-photo="${esc(l.photoId)}" data-drive="${esc(l.driveId || '')}">${l.at.slice(5, 10).replace('-', '/')}${l.health ? `・健康 ${+l.health}/5` : ''}</figure>`).join('')}</div>` : '<p class="muted">還沒有照片。固定角度拍，最容易看出變化。</p>'}</section>
<section class="block"><h2>紀錄</h2><ul class="log">${L.slice(0, 40).map(l => `<li><time>${l.at.slice(5, 10).replace('-', '/')} ${l.at.slice(11)}</time><span>${esc(LOGNAME[l.type] || l.type)}${l.text ? '：' + esc(l.text) : ''}</span></li>`).join('') || '<li><time>還沒有</time><span>完成任務後會出現在這裡</span></li>'}</ul></section>
<div class="row"><button class="btn alt" data-go="form:${id}">編輯位置與盆器</button><button class="btn warn" data-go="gone:${id}">它離開了</button></div>`;
  },
  form(id) {
    const p = id ? get(id) : null, pl = p?.place || { kind: 'balcony', face: 4 };
    return `<div class="head"><h1>${p ? '編輯 ' + esc(p.name) : '新增植物'}</h1><button class="link" data-go="${p ? 'plant:' + id : 'plants'}">取消</button></div><form id="pform" data-heading="${pl.heading ?? ''}" data-alt="${pl.blockAlt ?? ''}">
<div class="combo"><label class="f">植物名稱<input id="f-name" required maxlength="30" role="combobox" aria-expanded="false" aria-controls="species" aria-autocomplete="list" autocomplete="off" placeholder="例如：九層塔" value="${esc(p?.name)}"></label><button type="button" id="f-open" tabindex="-1" aria-label="打開植物清單"><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button><ul id="species" role="listbox" aria-label="植物清單" hidden></ul></div><p class="muted" id="f-match" style="margin-top:6px"></p>
<label class="f" id="f-kindbox" hidden>它比較像哪一類<select id="f-kind">${Object.keys(Care.TYPES).map(k => `<option ${p?.kind === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></label>
<label class="f">放在哪裡<select id="f-place">${opt(Care.PLACES, pl.kind)}</select></label>
<label class="f" id="f-facebox">陽台或窗戶朝哪邊<select id="f-face">${Care.FACES.map((f, i) => `<option value="${i}" ${+pl.face === i ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
<div id="f-compass"><button type="button" class="btn alt" data-do="face" style="margin-top:9px">用手機量方向</button><p class="muted" id="f-heading" style="margin-top:7px"></p></div>
<label class="c" id="f-blockbox"><input type="checkbox" id="f-block" ${pl.blocked ? 'checked' : ''}>對面有大樓或樹擋住陽光</label><div id="f-altbox"><button type="button" class="btn alt" data-do="height">量擋住的高度</button><p class="muted" id="f-alt" style="margin-top:7px"></p></div><label class="c" id="f-rainbox"><input type="checkbox" id="f-rain" ${pl.rain ? 'checked' : ''}>淋得到雨</label>
<label class="f">盆子大小<select id="f-pot">${opt(Care.POTS, p?.pot || 'M')}</select></label>
<label class="f">什麼時候開始種<input type="date" id="f-date" max="${Care.key(new Date())}" value="${(p?.plantedAt || Care.key(new Date())).slice(0, 10)}"></label>
${p ? '' : `<label class="f">上次澆水<select id="f-water"><option value="0">今天</option><option value="1">昨天</option><option value="3">約 3 天前</option><option value="7">一週前</option><option value="" selected>不記得</option></select></label>`}
<div class="row"><button class="btn">${p ? '儲存' : '種進花園'}</button></div></form>`;
  },
  gone(id) {
    const p = id && get(id);
    return `<div class="head"><h1>${p ? esc(p.name) + '離開了' : '放進紀念角'}</h1><button class="link" data-go="plants">取消</button></div><p>每個會種花的人都種死過很多植物。把原因留下來，下一株就會更好。</p><form id="gform" data-id="${id || ''}">${p ? '' : '<label class="f">植物名稱<input id="g-name" required maxlength="30" placeholder="例如：萬壽菊"></label>'}<label class="f">最後看起來怎麼樣<select id="g-why"><option value="wet">葉子變黃、莖或根變軟變黑</option><option value="dry">整株乾枯、葉子脆掉</option><option value="dark">又細又長，慢慢倒下</option><option value="bug">有很多蟲或白粉</option><option value="end">開完花之後自然枯萎</option><option value="none">不知道</option></select></label><div class="row"><button class="btn">放進紀念角</button></div></form>`;
  },
  check(id) {
    const p = get(id); if (!p) return VIEWS.plants();
    const r = editing?.id === id ? editing : (editing = { id });
    if (r.busy) return `<div class="head"><h1>小農夫正在看照片</h1></div><p>大約需要半分鐘，請先不要關掉。</p>`;
    if (r.result) return `<div class="head"><h1>${esc(p.name)}：健康 ${+r.result.health}/5</h1></div>${r.result.seen ? `<p>${esc(r.result.seen)}</p>` : ''}<div class="note">${r.result.advice.map(t => `<p>${esc(t)}</p>`).join('')}</div>${Math.abs(r.result.adj - 1) > 0.03 ? `<p style="margin-top:12px">建議把澆水間隔${r.result.adj < 1 ? '拉長' : '縮短'}約 ${Math.round(Math.abs(1 / r.result.adj - 1) * 100)}%。</p>` : ''}<div class="row"><button class="btn" data-do="apply" data-id="${id}">存檔並套用</button><button class="btn alt" data-do="nosave" data-id="${id}">只存紀錄，不調整</button></div>`;
    return `<div class="head"><h1>${esc(p.name)}健康檢查</h1><button class="link" data-go="plant:${id}">取消</button></div>${r.url ? `<img src="${r.url}" alt="剛拍的照片" style="width:100%;max-height:230px;object-fit:cover;border-radius:18px">${LS.get('ai') && !demo ? `<div class="row"><button class="btn" data-do="ai" data-id="${id}">請小農夫看照片</button></div><p class="muted" style="margin-top:9px">照片會傳給 Claude 分析。也可以自己勾選：</p>` : ''}${r.error ? `<p class="now">${esc(r.error)}</p>` : ''}` : '<p>看看葉子正反面和土面，有出現的就勾起來。</p>'}<form id="cform" data-id="${id}">${Object.entries(Care.SYMPTOMS).map(([k, n]) => `<label class="c"><input type="checkbox" name="s" value="${k}">${n}</label>`).join('')}<label class="c" style="border-top:1px solid var(--line)"><input type="checkbox" id="c-wet">手指插進土裡 2 公分，摸起來是濕的</label><div class="row"><button class="btn">看建議</button></div></form>`;
  },
  sky() {
    const l = loc(), D = weather?.days || {}, t = new Date(), days = [...Array(7)].map((_, i) => Care.add(t, i)), s = Care.sunPos(t, l.lat, l.lon), H = Care.FACES.map((f, i) => [f, Care.sunHours({ kind: 'balcony', face: i }, t, l)]), max = Math.max(...H.map(h => h[1]), 1);
    return `<div class="head"><div><h1>${esc(l.name)}的天空</h1><p>${s.alt > 0 ? `太陽現在在${Care.FACES[Math.round(s.az / 45) % 8]}方，仰角 ${Math.round(s.alt)} 度` : '太陽已經下山了'}</p></div></div>
<div class="days">${days.map((d, i) => { const x = D[Care.key(d)] || {}; return `<div>${i ? ['日', '一', '二', '三', '四', '五', '六'][d.getDay()] : '今天'}<br>${x.max == null ? '–' : Math.round(x.max) + '°'}<br><span class="muted">${x.min == null ? '–' : Math.round(x.min) + '°'}</span><br>${x.hum == null ? '–' : Math.round(x.hum) + '%'}<br>${x.rain >= 1 ? Math.round(x.rain) + 'mm' : '無雨'}</div>`; }).join('')}</div><p class="muted" style="margin-top:6px">高溫、低溫、平均濕度、雨量</p>
<section class="block"><h2>這個季節，各方向陽台的直射日照</h2><div class="bars">${H.map(([f, h]) => `<div><span>${f}</span><u><i style="width:${h / max * 100}%"></i></u><span>${h} 小時</span></div>`).join('')}</div><p class="muted" style="margin-top:8px">以晴天、上方有遮蔽的陽台估算。附近的大樓不在計算內，可以在植物資料裡勾選「被擋住」。</p></section><p class="muted" style="margin-top:14px">天氣資料：<a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>（CC BY 4.0）</p>`;
  },
  settings() {
    const l = loc(), c = cloud(), g = garden?.stats();
    return `<div class="head"><h1>設定</h1></div><section><h2>我的位置</h2><p>${esc(l.name)}${l.guess ? '（預設）' : ''}</p><label class="f">選擇縣市<select id="city"><option value="">請選擇</option>${Object.keys(CITIES).map(n => `<option ${n === l.name ? 'selected' : ''}>${n}</option>`).join('')}</select></label><p class="muted" style="margin-top:7px">只用縣市查天氣和算太陽角度，不使用 GPS，也不會記錄你的住址。</p></section>
<section class="block"><h2>LINE 推播與雲端同步</h2>${c ? `<p>已連接${LS.get('synced') ? '，上次同步 ' + LS.get('synced').slice(5).replace('-', '/').replace('T', ' ') : ''}。${LS.get('ai') ? '照片分析已開啟。' : '照片分析還沒開啟。'}</p><div class="row"><button class="btn alt" data-do="sync">立即同步</button><button class="btn alt" data-do="testpush">傳測試推播</button><button class="btn warn" data-do="unlink">中斷連接</button></div>` : `<p>接上之後，手機和電腦會看到同一座花園，時間到了小農夫會傳 LINE 給你。</p><form id="lform"><label class="f">雲端網址<input id="l-url" type="url" required placeholder="https://script.google.com/macros/s/…/exec"></label><label class="f">花園密碼<input id="l-key" type="password" required autocomplete="off"></label><div class="row"><button class="btn">連接</button></div></form>`}</section>
<section class="block"><h2>備份</h2><div class="row"><button class="btn alt" data-do="md">匯出 Obsidian 筆記</button><button class="btn alt" data-do="json">下載備份</button><button class="btn alt" data-do="restore">從備份還原</button></div></section>${g ? `<p class="muted" style="margin-top:20px">畫面 ${g.fps} fps・畫質 ${['高', '中', '省電'][g.tier]}・${g.calls} 次繪製・${Math.round(g.triangles / 1000)}k 面</p>` : ''}`;
  }
};
function render() {
  const [n, id] = view.split(':'), v = $('#view'), key = v.dataset.key, y = v.scrollTop;
  v.innerHTML = VIEWS[n](id); v.dataset.key = view; v.scrollTop = key === view ? y : 0;
  document.querySelectorAll('#tabs button').forEach(b => { const on = b.dataset.go === n || (b.dataset.go === 'plants' && /^(plant|form|gone|check)$/.test(n)); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
  if (n === 'form') formUi(); loadPhotos();
}
function go(to) { if (to === 'form-gone') to = 'gone:'; compute(); view = to; const [n, id] = to.split(':'); if (/^(form|gone|check|settings)$/.test(n)) sheet('tall'); else sheet(''); garden?.look(n === 'plant' ? id : null); render(); }
async function loadPhotos() {
  for (const img of document.querySelectorAll('img[data-photo]')) {
    try { let b = await photoDb('readonly', s => s.get(img.dataset.photo)); if (!b && img.dataset.drive && cloud()) { const j = await api('photo', { driveId: img.dataset.drive }); b = toBlob(j.image); await photoDb('readwrite', s => s.put(b, img.dataset.photo)); } if (b) { img.onload = () => URL.revokeObjectURL(img.src); img.src = URL.createObjectURL(b); } } catch { /* 沒有照片就留空格 */ }
  }
}
function formUi() {
  const s = Care.match($('#f-name').value), k = $('#f-place').value, has = $('#f-name').value.trim();
  $('#f-match').textContent = !has ? '' : s ? `我認識它，會用「${s.name}」的方式照顧。` : LS.get('ai') ? '我還不認識它，種下後會去查資料。先選一個最像的類型：' : '我還不認識它，先選一個最像的類型：';
  $('#f-kindbox').hidden = !has || !!s; $('#f-facebox').hidden = !/balcony|window/.test(k); $('#f-blockbox').hidden = k === 'indoor'; $('#f-rainbox').hidden = k !== 'balcony';
  const { heading, alt } = $('#pform').dataset, no = unavailable(); $('#f-compass').hidden = $('#f-facebox').hidden; $('#f-altbox').hidden = k === 'indoor' || !$('#f-block').checked;
  document.querySelectorAll('#pform [data-do=face],#pform [data-do=height]').forEach(b => { b.hidden = !!no; });
  $('#f-heading').textContent = heading !== '' ? `實測：${Care.FACES[$('#f-face').value]}，${heading} 度` : no || '分不出方位的話，用指南針量最快。';
  $('#f-alt').textContent = alt !== '' ? `實測：太陽低於 ${alt} 度會被擋住` : '還沒量，先假設太陽低於 35 度會被擋住。' + no;
}
let undo = null, toastT;
function toast(text, back) { const t = $('#toast'); t.replaceChildren(document.createTextNode(text)); undo = back || null; if (back) { const b = document.createElement('button'); b.textContent = '復原'; b.dataset.do = 'undo'; t.append(b); } t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), back ? 7000 : 3500); }

/* ---- 動作 ---- */
const PRAISE = { water: '咕嚕咕嚕，謝謝你！', stillwet: '記住了，它喝得比我想的慢，我晚點再提醒。', toodry: '辛苦了，下次我會早一點提醒。', fertilize: '吃飽飽，會長得更好！', repot: '新家好寬敞！先讓它休息一週。', move: '新位置很適合它。', keep: '好，先觀察看看。', skipfert: '好，下次再施。', skiprepot: '好，兩個月後再看。' };
function report(id, act) {
  const p = get(id); if (!p) return;
  if (/^(water|toodry|stillwet)$/.test(act)) { compute(); if (!needsWater(id)) { const why = dryNote(id); refresh(); return toast(`${p.name}：${why}這次沒有重複記錄`); } }
  const old = p.adj || 1, type = act === 'toodry' ? 'water' : act, lid = log(id, type, act === 'toodry' ? { text: '乾過頭了' } : {});
  const adj = act === 'stillwet' ? old * 0.88 : act === 'toodry' ? old * 1.12 : old; if (adj !== old) save({ ...p, adj: Math.max(0.3, Math.min(2.5, adj)) });
  refresh(); toast(`${p.name}：${LOGNAME[type]}，已記下`, () => { put('log', lid, {}, true); if (adj !== old) save({ ...get(id), adj: old }); refresh(); });
  say(PRAISE[act], 6000); if (garden && !/^(stillwet|keep|skip)/.test(act)) { sheet(''); garden.act(id, type); }
  if (act === 'move' || act === 'repot') { go('form:' + id); say(act === 'move' ? '幫我更新它的新位置。' : '新盆子多大？幫我改一下。'); }
}
const b64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(b); });
const toBlob = s => new Blob([Uint8Array.from(atob(s), c => c.charCodeAt(0))], { type: 'image/jpeg' });
async function shrink(file) { const u = URL.createObjectURL(file), i = new Image(); try { i.src = u; await i.decode(); const k = Math.min(1, 1200 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas'); c.width = i.naturalWidth * k; c.height = i.naturalHeight * k; c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82)); } finally { URL.revokeObjectURL(u); } }
async function finish(id, apply) {
  const e = editing, p = get(id), r = e.result; let photoId;
  if (e.blob) { photoId = uid(); try { await photoDb('readwrite', s => s.put(e.blob, photoId)); } catch { photoId = undefined; toast('照片沒有存成功，文字紀錄有留下'); } }
  log(id, photoId ? 'photo' : 'check', { photoId, health: r.health, text: [r.seen, ...r.advice].filter(Boolean).join(' ').slice(0, 1500) });
  save({ ...p, health: r.health, adj: apply ? Math.max(0.3, Math.min(2.5, (p.adj || 1) * r.adj)) : p.adj });
  editing = null; compute(); paint(); go('plant:' + id); say(r.health > 3 ? '狀況不錯，繼續保持！' : '別擔心，我們一起把它救回來。'); garden?.act(id, 'photo');
}
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
function markdown() {
  const L = logs(); return `---\n類型: 花園紀錄\n日期: ${Care.key(new Date())}\n標籤: [植物, 花園]\n---\n\n# 我的花園\n\n` + all('plant').map(p => `## ${p.name}${p.status === 'gone' ? '（紀念角）' : ''}\n\n- 品種：${p.species}\n${p.status === 'gone' ? `- 學到的事：${p.lesson || ''}\n` : `- 位置：${Care.PLACES[p.place.kind].name}\n- 開始種：${(p.plantedAt || '').slice(0, 10)}\n`}\n` + L.filter(l => l.plantId === p.id).sort((a, b) => a.at < b.at ? -1 : 1).map(l => `- ${l.at.replace('T', ' ')} ${LOGNAME[l.type] || l.type}${l.text ? '：' + l.text : ''}`).join('\n')).join('\n\n') + '\n';
}
function makeDemo() {
  const t = new Date(), ago = n => stamp(Care.add(t, -n)); demo = {};
  [['萬壽菊', 'balcony', 4, 'M', 60, 12], ['九層塔', 'balcony', 4, 'M', 45, 2], ['黃金葛', 'window', 2, 'M', 200, 6], ['多肉', 'balcony', 3, 'S', 120, 9], ['小番茄', 'yard', 4, 'L', 50, 1], ['虎尾蘭', 'indoor', 0, 'M', 300, 20], ['繡球花', 'balcony', 2, 'L', 150, 3], ['蝴蝶蘭', 'window', 2, 'S', 90, 5], ['仙人掌', 'balcony', 4, 'S', 260, 30], ['玫瑰', 'balcony', 4, 'L', 180, 2]].forEach(([n, kind, face, pot, age, w], i) => {
    const id = 'demo' + i; put('plant', id, { name: n, species: n, place: { kind, face }, pot, plantedAt: ago(age), createdAt: ago(age), adj: 1, status: 'alive' }); put('log', id + 'w', { plantId: id, type: 'water', at: ago(w) }); put('log', id + 'p', { plantId: id, type: 'check', at: ago(4), text: '看起來很健康' }); put('log', id + 'm', { plantId: id, type: 'keep', at: ago(10) });
  });
}
const DO = {
  demo() { makeDemo(); $('#demo').hidden = false; go('today'); refresh(); }, 'demo-end'() { demo = null; $('#demo').hidden = true; go('today'); refresh(); },
  undo() { $('#toast').classList.remove('on'); undo && undo(); undo = null; },
  photo(id) { editing = { id }; $('#file').value = ''; $('#file').click(); }, check(id) { editing = { id }; go('check:' + id); }, apply: id => finish(id, true), nosave: id => finish(id, false),
  async ai(id) {
    const e = editing, p = get(id), a = info[id], w = Care.lastOf(logs().filter(l => l.plantId === id), ['water']); e.busy = true; e.error = ''; render();
    try { const j = await api('diagnose', { image: await b64(e.blob), context: { name: p.name, species: p.species, place: Care.PLACES[p.place.kind].name, sunHours: a.hours, needSun: a.profile.sun, pot: Care.POTS[p.pot].name, lastWater: w?.at || '不明', soilMoisture: a.moisture.unknown ? '不明' : Math.round(a.moisture.level * 100) + '%', humidity: a.humidity, ageDays: a.age, month: new Date().getMonth() + 1 } }); e.result = j.result; } catch (x) { e.error = '照片分析沒有成功：' + x.message; }
    e.busy = false; if (view === 'check:' + id && editing === e) render();
  },
  face() { measure('face', d => { const f = $('#pform'); if (!f) return; $('#f-face').value = Care.faceOf(d).face; f.dataset.heading = d; formUi(); toast(`朝向已填好：${Care.FACES[Care.faceOf(d).face]}`); }); },
  height() { measure('height', d => { const f = $('#pform'); if (!f) return; f.dataset.alt = d; formUi(); toast(`已記下：${d} 度以下會被擋住`); }); },
  async sync() { toast('同步中…'); try { await sync(cloud()); toast('同步完成'); render(); } catch (e) { toast('同步失敗：' + e.message); } },
  async testpush() { try { await api('testpush'); toast('已傳到你的 LINE'); } catch (e) { toast('傳送失敗：' + e.message); } },
  unlink() { localStorage.removeItem('garden.cloud'); LS.set('ai', false); render(); toast('已中斷，這台裝置上的資料還在'); },
  md() { download('我的花園 ' + Care.key(new Date()) + '.md', markdown(), 'text/markdown'); }, json() { download('花園備份 ' + Care.key(new Date()) + '.json', JSON.stringify(recs), 'application/json'); }, restore() { $('#restore').value = ''; $('#restore').click(); }
};
function setLoc(l) { setSetting('loc', l); refresh(); loadWeather(true); toast('位置已設定：' + l.name); }
document.addEventListener('click', e => { const b = e.target.closest('[data-go],[data-do]'); if (!b) return; if (b.dataset.go) return go(b.dataset.go); const f = DO[b.dataset.do]; f ? f(b.dataset.id, b) : report(b.dataset.id, b.dataset.do); });
/* 植物選單：固定顯示在欄位正下方，可以點選、打字篩選或用上下鍵 */
function species(open, all) {
  const box = $('#species'), i = $('#f-name'); if (!box) return;
  const t = i.value.trim(), list = !open ? [] : Care.SPECIES.filter(s => all || !t || [s.name, ...s.alias].some(n => n.includes(t)));
  box.innerHTML = list.map((s, k) => `<li role="option" id="sp-${k}" data-name="${s.name}" aria-selected="${s.name === t}">${s.name}</li>`).join('');
  box.hidden = !list.length; i.setAttribute('aria-expanded', !box.hidden); i.removeAttribute('aria-activedescendant');
  if (all) { const c = box.querySelector('[aria-selected=true]'); if (c) box.scrollTop = c.offsetTop - 60; else box.scrollTop = 0; }
}
function pickSpecies(li) { $('#f-name').value = li.dataset.name; species(false); formUi(); }
document.addEventListener('mousedown', e => { if (e.target.closest('#species,#f-open')) e.preventDefault(); });
document.addEventListener('pointerdown', e => { if (!e.target.closest('.combo')) species(false); });
document.addEventListener('focusout', e => { if (e.target.id === 'f-name') species(false); });
document.addEventListener('click', e => {
  const li = e.target.closest('#species li'); if (li) return pickSpecies(li);
  if (e.target.closest('#f-open')) species($('#species').hidden, true); else if (e.target.id === 'f-name' && $('#species').hidden) species(true, true);
});
document.addEventListener('keydown', e => {
  if (e.target.id !== 'f-name' || e.isComposing) return; const box = $('#species'), now = box?.querySelector('.on');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); if (box.hidden) species(true, true); const L = [...box.children]; if (!L.length) return;
    const n = L[(L.indexOf(now) + (e.key === 'ArrowDown' ? 1 : now ? -1 : 0) + L.length) % L.length]; now?.classList.remove('on'); n.classList.add('on'); n.scrollIntoView({ block: 'nearest' }); e.target.setAttribute('aria-activedescendant', n.id);
  } else if (e.key === 'Enter' && now) { e.preventDefault(); pickSpecies(now); } else if (e.key === 'Escape') species(false);
});
document.addEventListener('input', e => { if (e.target.id === 'f-name') species(true); if (e.target.closest('#pform')) formUi(); });
document.addEventListener('change', e => { if (e.target.id === 'f-face') { $('#pform').dataset.heading = ''; formUi(); } if (e.target.id === 'city' && e.target.value) { const [lat, lon] = CITIES[e.target.value]; setLoc({ name: e.target.value, lat, lon }); } });
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target;
  if (f.id === 'pform') {
    const name = $('#f-name').value.trim(); if (!name) return; const id = view.split(':')[1], old = id && get(id), s = Care.match(name), kind = $('#f-kind').value, k = $('#f-place').value;
    const p = { ...(old || { adj: 1, status: 'alive', createdAt: stamp() }), id: id || uid(), name, species: s ? s.name : Care.TYPES[kind], guess: !s, kind: s ? null : kind, profile: old && old.name === name ? old.profile : null, pot: $('#f-pot').value, plantedAt: ($('#f-date').value || Care.key(new Date())) + 'T09:00', place: { kind: k, face: +$('#f-face').value, blocked: k !== 'indoor' && $('#f-block').checked, ...(/balcony|window/.test(k) && f.dataset.heading !== '' ? { heading: +f.dataset.heading } : {}), ...(k !== 'indoor' && $('#f-block').checked && f.dataset.alt !== '' ? { blockAlt: +f.dataset.alt } : {}), rain: k === 'balcony' && $('#f-rain').checked } };
    const w = $('#f-water')?.value; save(p); if (w) log(p.id, 'water', { at: stamp(Care.add(new Date(), -w)) });
    compute(); paint(); go('plant:' + p.id); say(old ? '新位置記下了！' : `歡迎${name}！我會好好看著它。`);
    if (!s && !p.profile && LS.get('ai') && !demo) try { const j = await api('profile', { name }); const q = get(p.id); if (q) { save({ ...q, profile: j.profile }); refresh(); toast(`查到${name}的照顧方式了`); } } catch { toast('沒有查到資料，先用相近的類型照顧'); }
  }
  if (f.id === 'gform') { const id = f.dataset.id, why = $('#g-why').value, lesson = { wet: '多半是水太多、根悶壞了。下一株：土乾了才澆，底盤不留水，土裡多加珍珠石。', dry: '多半是缺水太久。下一株：跟著小農夫的提醒檢查土壤，出遠門前先澆透。', dark: '多半是陽光不夠。下一株：先看「日照天氣」，選最亮的位置。', bug: '病蟲害太晚發現。下一株：澆水時順便翻看葉背，並保持通風。', end: '一年生植物開完花就會結束，這是正常的，你沒有做錯。', none: '原因不明也沒關係。下一株每兩週拍張照，比較容易看出變化。' }[why], n = id ? get(id).name : $('#g-name').value.trim(); if (!n) return; save({ ...(id ? get(id) : { id: uid(), species: Care.match(n)?.name || n, createdAt: stamp(), place: { kind: 'balcony' } }), name: n, status: 'gone', lesson, goneAt: stamp() }); compute(); paint(); go('plants'); say('謝謝它陪過我們。下一株我們會更懂。'); }
  if (f.id === 'cform') { const id = f.dataset.id; editing.result = Care.diagnose(get(id), [...f.querySelectorAll('[name=s]:checked')].map(x => x.value), $('#c-wet').checked); render(); $('#view').scrollTop = 0; }
  if (f.id === 'lform') { const url = $('#l-url').value.trim(), c = { url, key: $('#l-key').value.trim() }, b = f.querySelector('.btn'); if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) return toast('網址不對，應該是 script.google.com 開頭、/exec 結尾'); b.disabled = true; try { setSetting('app', location.origin + location.pathname); await sync(c); LS.set('cloud', c); toast('連接成功'); render(); syncSoon(); } catch (x) { b.disabled = false; toast('連接失敗：' + x.message); } }
});
$('#file').addEventListener('change', async e => { const f = e.target.files[0]; if (!f || !editing) return; try { editing.blob = await shrink(f); editing.url = URL.createObjectURL(editing.blob); go('check:' + editing.id); } catch { toast('這張照片打不開，換一張試試'); } });
$('#restore').addEventListener('change', async e => { try { const j = JSON.parse(await e.target.files[0].text()), ok = Object.values(j).filter(r => r && r.id && r.kind && r.data && r.updatedAt); if (!ok.length) throw 0; let n = 0; ok.forEach(r => { if (!recs[r.id] || recs[r.id].updatedAt < r.updatedAt) { recs[r.id] = { ...r, dirty: true }; n++; } }); LS.set('recs', recs); dropGps(); refresh(); syncSoon(); toast(`還原完成，更新 ${n} 筆`); } catch { toast('這不是花園的備份檔'); } });
$('#grip').onclick = () => { const c = $('#panel').classList; sheet(c.contains('low') ? '' : c.contains('tall') ? '' : walking ? 'low' : 'tall'); };
/* 兩種看法：俯瞰、走進花園。走進去時手機面板先收起來，畫面比較大 */
let walking = false;
const MODE = ['<svg viewBox="0 0 24 24"><circle cx="13" cy="4.500" r="2"/><path d="M12 9l-3 3M12 9l1 6 3 6M13 15l-4 6M12 9l4 3h3"/></svg>走進花園', '<svg viewBox="0 0 24 24"><path d="M12 5 21 10 12 15 3 10zM3 14.500l9 5 9-5"/></svg>俯瞰花園'];
function sheet(to) { const c = $('#panel').classList; c.toggle('tall', to === 'tall'); c.toggle('low', to === 'low' && walking); document.body.classList.toggle('low', c.contains('low')); size(); }
function modeUi() { const b = $('#mode'); b.innerHTML = MODE[+walking]; b.hidden = !garden; }
$('#mode').onclick = () => { walking = !walking; garden.walk(walking); document.body.classList.toggle('walk', walking); modeUi(); sheet(walking ? 'low' : ''); $('#scene').focus({ preventScroll: true }); if (walking) toast(matchMedia('(pointer:fine)').matches ? '點地面走過去，拖曳看四周，也可以用方向鍵' : '點地面走過去，拖曳看四周'); };
$('#bubble').onclick = () => { tipN = 0; go('today'); };

/* ---- 啟動 ---- */
function size() { if (!garden) return; const wide = innerWidth >= 860; garden.resize(innerWidth, innerHeight, { bottom: wide ? 0 : $('#panel').classList.contains('low') ? $('#tabs').offsetHeight + 2 : Math.round(innerHeight * (innerHeight <= 480 ? 0.58 : 0.46)) - 24, right: wide ? 416 : 0 }); }
try {
  garden = createGarden($('#scene'), { onPick: id => go('plant:' + id), onFarmer: () => { bubbleT = 0; greet(); }, onWalk: () => sheet('low') }); modeUi();
  garden.onFrame = () => { const b = $('#bubble'); if (b.hidden) return; const p = garden.head(); if (p.off) { b.style.transform = 'translate(-999px,0)'; return; } const w = b.offsetWidth, room = innerWidth >= 860 ? innerWidth - 416 : innerWidth, x = Math.max(8, Math.min(room - w - 8, p.x - w / 2)), y = Math.max(76, p.y - b.offsetHeight - 10); b.style.transform = `translate(${x}px,${y}px)`; b.style.setProperty('--tail', Math.max(20, Math.min(w - 20, p.x - x)) + 'px'); };
  size(); addEventListener('resize', size); $('#loading').remove();
} catch (e) { console.error(e); $('#loading').textContent = '這台裝置開不了 3D 花園，但下方的照顧提醒都能用。'; }
window.gardenStats = () => garden && garden.stats();
const h = location.hash.slice(1); if (h.startsWith('plant:') && get(h.slice(6))) view = h;
dropGps(); refresh(); render(); loadWeather(); sync();
setInterval(() => { if (!document.hidden) { const over = Date.now() - bubbleT; if (over > 9000) greet(); else if (over > 0) $('#bubble').hidden = true; } }, 1000);
setInterval(() => { if (!document.hidden) paint(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { loadWeather(); sync(); refresh(); } });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
navigator.storage?.persist?.();
