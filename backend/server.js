/* ===== 小農夫花園：雲端（Google Apps Script） =====
   保管花園資料、每天檢查一次植物、用 LINE 推播。
   指令碼屬性：
     LINE_CHANNEL_ACCESS_TOKEN、LINE_USER_ID  和「每日行程提醒小助手」用同一組
     GARDEN_KEY、SHEET_ID、FOLDER_ID           執行 setup 後自動產生，不用填 */
var MORNING_HOUR = 8, EVENING_HOUR = 18;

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
    var f = { sync: actSync, upload: actUpload, photo: actPhoto, testpush: function () { push('🌱 小農夫報到！推播設定成功。'); return {}; } }[b.action];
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
    return { records: all };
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
  var E = { water: '💧', fertilize: '🌾', repot: '🪴', move: '☀️', check: '🔍' };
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
