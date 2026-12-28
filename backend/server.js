/* ===== 小農夫花園：雲端（Google Apps Script） =====
   保管花園資料、每天檢查一次植物、用 LINE 推播、幫忙看照片。
   指令碼屬性：
     LINE_CHANNEL_ACCESS_TOKEN、LINE_USER_ID  和「每日行程提醒小助手」用同一組
     ANTHROPIC_API_KEY                        選填，開啟照片分析
     GARDEN_KEY、SHEET_ID、FOLDER_ID           執行 setup 後自動產生，不用填 */
var MORNING_HOUR = 8, EVENING_HOUR = 18, MODEL = 'claude-opus-5-6';

/** 只需要執行一次：建立試算表、照片資料夾、花園密碼與排程 */
function setup() {
  if (Session.getScriptTimeZone() !== 'Asia/Taipei') throw new Error('請先到「專案設定」把時區改成 (GMT+08:00) 台北，再執行一次');
  var P = PropertiesService.getScriptProperties();
  if (!P.getProperty('SHEET_ID')) {
    var ss = SpreadsheetApp.create('小農夫花園資料');
    ss.getSheets()[0].setName('紀錄').appendRow(['編號', '種類', '更新時間', '已刪除', '摘要', '內容']);
    P.setProperty('SHEET_ID', ss.getId());
  }
  if (!P.getProperty('FOLDER_ID')) P.setProperty('FOLDER_ID', DriveApp.createFolder('小農夫花園照片').getId());
  if (!P.getProperty('GARDEN_KEY')) P.setProperty('GARDEN_KEY', Utilities.getUuid().replace(/-/g, ''));
  ScriptApp.getProjectTriggers().forEach(function (t) { if (/^garden(Morning|Evening)$/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('gardenMorning').timeBased().everyDays(1).atHour(MORNING_HOUR).nearMinute(0).create();
  ScriptApp.newTrigger('gardenEvening').timeBased().everyDays(1).atHour(EVENING_HOUR).nearMinute(0).create();
  console.log('完成！花園密碼（貼到網頁的設定裡，不要給別人）：' + P.getProperty('GARDEN_KEY'));
}

function doPost(e) {
  var out;
  try {
    var b = JSON.parse(e.postData.contents), key = prop('GARDEN_KEY');
    if (!key || b.key !== key) throw new Error('花園密碼不對');
    var f = { sync: actSync, upload: actUpload, photo: actPhoto, diagnose: actDiagnose, profile: actProfile, testpush: function () { push('🌱 小農夫報到！推播設定成功。'); return {}; } }[b.action];
    if (!f) throw new Error('不支援的動作');
    out = f(b); out.ok = true;
  } catch (err) { console.error(err); out = { ok: false, error: String(err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function prop(k) { return PropertiesService.getScriptProperties().getProperty(k); }

/* ---- 資料 ---- */
function sheet() { return SpreadsheetApp.openById(prop('SHEET_ID')).getSheets()[0]; }
function readAll(s) {
  var n = s.getLastRow() - 1; if (n < 1) return [];
  return s.getRange(2, 1, n, 6).getValues().map(function (r) { return { id: String(r[0]), kind: String(r[1]), updatedAt: Number(r[2]), deleted: String(r[3]).toLowerCase() === 'true', data: JSON.parse(r[5]) }; });
}
function summary(r) { var d = r.data || {}; return '・' + (r.kind === 'plant' ? d.name + '｜' + d.species : r.kind === 'log' ? (d.at || '') + '｜' + d.type : r.kind); }
function actSync(b) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var s = sheet(), map = {}, order = [], changed = false;
    readAll(s).forEach(function (r) { map[r.id] = r; order.push(r.id); });
    (b.records || []).forEach(function (r) {
      if (!r || !/^[\w-]{1,60}$/.test(r.id) || !/^(plant|log|setting)$/.test(r.kind) || !r.data) return;
      if (map[r.id] && map[r.id].updatedAt >= r.updatedAt) return;
      if (!map[r.id]) order.push(r.id);
      map[r.id] = { id: r.id, kind: r.kind, updatedAt: Number(r.updatedAt), deleted: !!r.deleted, data: r.data }; changed = true;
    });
    var all = order.map(function (id) { return map[id]; });
    if (changed) s.getRange(2, 1, all.length, 6).setNumberFormat('@').setValues(all.map(function (r) { return [r.id, r.kind, String(r.updatedAt), String(r.deleted), summary(r), JSON.stringify(r.data)]; }));
    return { records: all, ai: !!prop('ANTHROPIC_API_KEY') };
  } finally { lock.releaseLock(); }
}
function actUpload(b) {
  if (!/^[\w-]{1,60}$/.test(b.name)) throw new Error('檔名不對');
  return { driveId: DriveApp.getFolderById(prop('FOLDER_ID')).createFile(Utilities.newBlob(Utilities.base64Decode(b.image), 'image/jpeg', b.name + '.jpg')).getId() };
}
function actPhoto(b) {
  var f = DriveApp.getFileById(b.driveId), p = f.getParents();
  if (!p.hasNext() || p.next().getId() !== prop('FOLDER_ID')) throw new Error('找不到照片');
  return { image: Utilities.base64Encode(f.getBlob().getBytes()) };
}

/* ---- 每日檢查與推播 ---- */
function gardenMorning() { report(false); }
function gardenEvening() { report(true); }
/** 測試用：只顯示在執行記錄，不會傳 LINE */
function preview() { console.log(buildReport(false) || '今天沒有要做的事'); }
function report(evening) {
  try { var t = buildReport(evening); if (t) push(t); }
  catch (err) { console.error(err); push('⚠️ 小農夫今天檢查花園時出了問題：' + err.message); }
}
function buildReport(evening) {
  var R = readAll(sheet()).filter(function (r) { return !r.deleted; }), pick = function (k) { return R.filter(function (r) { return r.kind === k; }).map(function (r) { var o = { id: r.id }; for (var x in r.data) o[x] = r.data[x]; return o; }); };
  var plants = pick('plant'), logs = pick('log'), S = {}; pick('setting').forEach(function (s) { S[s.id] = s.v; });
  if (!plants.some(function (p) { return p.status !== 'gone'; })) return '';
  var loc = S['s-loc'] || { name: '台北市', lat: 25.04, lon: 121.51 }, now = new Date(), w = null;
  try { w = Care.parseWeather(JSON.parse(UrlFetchApp.fetch(Care.weatherUrl(loc)).getContentText())); } catch (err) { console.error(err); }
  var tasks = Care.allTasks(plants, logs, w, now, loc);
  if (evening) tasks = tasks.filter(function (t) { return t.urgency >= 2; });
  if (!tasks.length) return '';
  var d = w && w.days[Care.key(now)], L = [evening ? '🌙 小農夫提醒：這幾件事還沒回報' : '🌱 早安！小農夫巡完花園了'];
  if (!evening && d) L.push(loc.name + ' ' + Math.round(d.min) + '–' + Math.round(d.max) + '°C，濕度 ' + Math.round(d.hum) + '%' + (d.rain >= 1 ? '，會下雨' : ''));
  if (!w) L.push('（今天抓不到天氣，用平均值估算）');
  var E = { water: '💧', fertilize: '🌾', repot: '🪴', move: '☀️', photo: '📷' };
  tasks.slice(0, 8).forEach(function (t) { L.push('', E[t.type] + ' ' + t.plant + '：' + t.title, evening ? t.how : t.why + '\n' + t.how); });
  if (tasks.length > 8) L.push('', '還有 ' + (tasks.length - 8) + ' 件，打開花園看。');
  L.push('', '做完回報給我 👉 ' + (S['s-app'] || '打開小農夫花園'));
  return L.join('\n');
}
function push(text) {
  var token = prop('LINE_CHANNEL_ACCESS_TOKEN'), to = prop('LINE_USER_ID');
  if (!token || !to) throw new Error('還沒填 LINE 的指令碼屬性');
  var r = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', { method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + token }, payload: JSON.stringify({ to: to, messages: [{ type: 'text', text: text.slice(0, 4900) }] }), muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('LINE 傳送失敗 ' + r.getResponseCode());
}

/* ---- Claude ---- */
function claude(content, schema) {
  var key = prop('ANTHROPIC_API_KEY'); if (!key) throw new Error('還沒開啟照片分析');
  var r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
    payload: JSON.stringify({ model: MODEL, max_tokens: 16000, fallbacks: 'default', output_config: { effort: 'low', format: { type: 'json_schema', schema: schema } }, messages: [{ role: 'user', content: content }] })
  });
  var j = JSON.parse(r.getContentText());
  if (r.getResponseCode() !== 200) throw new Error('Claude 錯誤 ' + r.getResponseCode() + '：' + ((j.error && j.error.message) || ''));
  if (j.stop_reason !== 'end_turn') throw new Error('這次沒有得到完整的分析，請再試一次');
  return JSON.parse(j.content.filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join(''));
}
function obj(props) { return { type: 'object', properties: props, required: Object.keys(props), additionalProperties: false }; }
function clamp(n, a, b) { n = Number(n); return isNaN(n) ? a : Math.max(a, Math.min(b, n)); }
function actDiagnose(b) {
  var x = claude([
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b.image } },
    { type: 'text', text: '你是熟悉台灣氣候的園藝師，正在幫種植新手看植物照片。以下是這株植物的紀錄：\n' + JSON.stringify(b.context) + '\n\n請用繁體中文、白話、溫和的語氣回答。\nhealth：1（快不行）到 5（很健康）的整數。\nseen：一到兩句，只描述照片裡真的看得到的狀況；照片看不清楚或不是植物就直說。\nadvice：1 到 4 條具體做法，最重要的放前面。不確定的原因要說不確定，並告訴對方怎麼檢查。\nwater_factor：對目前澆水頻率的調整，1 是不變，0.75 是少澆，1.25 是多澆；證據不足就給 1。' }
  ], obj({ health: { type: 'integer' }, seen: { type: 'string' }, advice: { type: 'array', items: { type: 'string' } }, water_factor: { type: 'number' } }));
  return { result: { health: Math.round(clamp(x.health, 1, 5)), seen: x.seen, advice: x.advice.slice(0, 5), adj: clamp(x.water_factor, 0.7, 1.35) } };
}
function actProfile(b) {
  var N = { type: 'number' }, I = { type: 'array', items: { type: 'integer' } }, T = { type: 'string' };
  var x = claude([{ type: 'text', text: '請提供「' + String(b.name).slice(0, 30) + '」在台灣盆栽種植的照護資料，繁體中文。\nsun：每天需要的直射日照時數下限與上限。hum：適合濕度百分比。temp：適合溫度攝氏。\nkc：相對用水量，0.25（仙人掌）到 1.2（繡球花），一般觀葉 0.8。\nmad：澆水前土可以乾到的比例，0.35（要一直濕）到 0.97（完全乾透）。\nfert：生長季施肥間隔天數；fertM：施肥月份。repot：換盆間隔月數，一年生填 0；repotM：適合換盆的月份。\nsoil：土壤配方一句話。tip：新手最容易犯的錯一句話。color：花、果或葉的代表色，六位十六進位、不含井號。\nform 選外型最像的一種。' }],
    obj({ form: { type: 'string', enum: ['flower', 'herb', 'leafy', 'fern', 'sword', 'succulent', 'cactus', 'vine', 'shrub', 'fruit', 'orchid'] }, color: T, sun_min: N, sun_max: N, hum_min: N, hum_max: N, temp_min: N, temp_max: N, kc: N, mad: N, fert: N, fertM: I, repot: N, repotM: I, soil: T, tip: T }));
  var months = function (a) { a = a.filter(function (m) { return m >= 1 && m <= 12; }); return a.length ? a : [3, 4, 5, 9, 10]; }, pair = function (a, b, lo, hi) { a = clamp(a, lo, hi); b = clamp(b, lo, hi); return [Math.min(a, b), Math.max(a, b)]; };
  return { profile: { name: b.name, alias: [], form: x.form, color: /^[0-9a-f]{6}$/i.test(x.color) ? x.color : '7cc460', sun: pair(x.sun_min, x.sun_max, 0, 12), hum: pair(x.hum_min, x.hum_max, 10, 100), temp: pair(x.temp_min, x.temp_max, -5, 42), kc: clamp(x.kc, 0.2, 1.3), mad: clamp(x.mad, 0.3, 0.97), fert: clamp(x.fert, 7, 120), fertM: months(x.fertM), repot: clamp(x.repot, 0, 48), repotM: months(x.repotM), soil: x.soil, tip: x.tip } };
}
