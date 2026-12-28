// 由 build.sh 產生，請修改 docs/engine.js 與 backend/server.js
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
/* 照護引擎：網頁與 Google Apps Script 共用同一份，不依賴任何外部套件。
   土壤水分用「水桶模型」：每天依蒸發量（ET0）扣水，澆水或下雨補水，低於門檻就提醒。 */
var Care = (function () {
  var DAY = 86400000;

  // 名稱|別名|外型|花果色|直射日照時數 min-max|適合濕度 min-max|適溫 min-max|用水係數|可乾程度|施肥間隔天|施肥月份|換盆間隔月|換盆月份|土壤|重點
  var RAW = [
    '萬壽菊|孔雀草,金盞花|flower|ff9a1f|5-10|40-75|10-34|1|0.55|14|3-11|0|3-4|培養土 6：珍珠石 2：腐葉土 2，排水要好|怕積水爛根，澆在土上、不要淋到花；殘花剪掉會一直開',
    '玫瑰|月季,薔薇|flower|f0567a|5-10|45-70|5-33|1.05|0.5|14|2-5,9-11|18|1-2|疏鬆肥沃的培養土，加 2 成珍珠石|愛陽光和通風；葉子常濕容易得黑斑病，早上澆在土面',
    '九層塔|羅勒,塔香,甜羅勒|herb|7a5cc0|4-9|50-80|15-35|1.05|0.45|14|3-10|6|3-5|保水又排水的培養土|開花前把頂端剪掉，葉子才會一直長；冬天變弱是正常的',
    '薄荷|綠薄荷,胡椒薄荷|herb|b9a5e8|3-7|50-85|8-32|1.05|0.4|20|3-10|8|3-4,9-10|保水的培養土|不能太乾；根長得快，記得單獨一盆',
    '迷迭香||herb|8fa9f0|6-11|35-65|3-33|0.6|0.75|45|3-5,9-10|14|3-4|培養土 5：粗砂或珍珠石 5|喜歡偏乾，夏天悶熱潮濕最容易死，要通風',
    '薰衣草||flower|9b7be0|6-11|30-60|0-30|0.6|0.72|45|2-4,10-11|14|10-11|排水極好的砂質土|台灣平地夏天很難熬，梅雨前修剪、移到通風避雨處',
    '蔥|青蔥,珠蔥|sword|8ac45a|4-9|50-80|8-32|0.95|0.45|20|1-12|0|9-10|疏鬆的培養土|剪收時留 3 公分，會再長出來',
    '辣椒|朝天椒,甜椒|fruit|e8402a|6-10|45-75|15-34|1.05|0.5|14|3-10|0|3-4|培養土加 1 成有機肥|開花結果時不能斷水，會落花',
    '小番茄|番茄,聖女番茄|fruit|f0452e|6-10|45-70|13-31|1.15|0.45|12|9-12,1-4|0|9-10|肥沃的培養土、深盆|水分忽多忽少會裂果；記得立支柱',
    '草莓||fruit|e8304a|5-9|50-75|5-26|1|0.42|14|10-12,1-3|0|10-11|微酸、鬆軟的培養土|葉片中心不要埋進土裡，果實墊高才不會爛',
    '檸檬|金桔,柑橘,柳丁|shrub|ffd83a|6-11|45-75|10-35|0.85|0.55|30|3-10|24|2-3|排水好、微酸的培養土|開花期少移動；缺鐵時新葉會黃、葉脈綠',
    '黃金葛|綠蘿,心葉黃金葛|vine|a7d86a|0-2|50-85|13-34|0.8|0.62|30|3-10|18|3-5|一般培養土加珍珠石|放窗邊明亮處，不要直曬；寧可乾一點',
    '虎尾蘭|虎皮蘭|sword|d8d66a|0-5|30-70|12-35|0.35|0.92|60|4-9|30|4-5|多肉專用土或加 5 成粗砂|整盆乾透再澆，冬天幾乎不用澆',
    '龜背芋|電信蘭,龜背竹|leafy|5fae52|0-2.5|55-85|15-33|0.8|0.6|30|3-10|18|3-5|培養土加樹皮、珍珠石，要透氣|明亮散射光最好；葉緣發黑多半是水太多',
    '蔓綠絨|心葉蔓綠絨,喜林芋|leafy|6bb85c|0-2|55-85|15-33|0.8|0.6|30|3-10|18|3-5|透氣的培養土加樹皮|葉子下垂先摸土再決定要不要澆',
    '白鶴芋|苞葉芋,和平百合|leafy|ffffff|0-1.5|55-85|15-32|1|0.42|30|3-10|18|3-5|保水的培養土|缺水會整株垂下來，澆水後幾小時就站起來',
    '常春藤||vine|7fae62|0-3|50-80|5-28|0.8|0.55|30|2-5,9-11|18|2-3|排水好的培養土|怕夏天悶熱；太乾容易長紅蜘蛛，葉背常噴水',
    '波士頓蕨|腎蕨,蕨類,鐵線蕨|fern|7cc460|0-1.5|65-95|12-30|1|0.35|30|3-10|18|3-4|保水的培養土加泥炭土|空氣濕度比較重要，葉尖焦就是太乾',
    '發財樹|馬拉巴栗|leafy|69b04f|0-4|40-75|12-34|0.5|0.8|45|4-9|24|4-5|排水好的培養土|莖會存水，最常見的死因是澆太多',
    '琴葉榕|橡皮樹,橡膠樹|leafy|4f9a48|1-5|45-75|13-33|0.7|0.65|30|4-9|24|4-5|排水好的培養土|不喜歡搬家，換位置後掉幾片葉是正常的',
    '竹芋|孔雀竹芋,青蘋果竹芋|leafy|8fc99a|0-1|65-95|16-30|0.95|0.42|30|3-10|18|3-5|保水透氣的培養土|葉子捲起來代表太乾或太曬',
    '多肉|石蓮花,景天,熊童子,玉露|succulent|e58aa0|3-8|25-60|5-32|0.35|0.95|60|10-12,1-4|18|10-11|多肉專用顆粒土|夏天多數會休眠，減少澆水並遮陰；葉子變皺再澆',
    '仙人掌||cactus|ff7fae|5-10|20-60|5-38|0.25|0.97|60|3-9|30|3-4|顆粒土 7：培養土 3|整盆乾透後再等幾天才澆',
    '蘆薈||sword|ffb347|4-9|30-65|8-35|0.35|0.93|60|3-10|24|3-5|多肉專用土|葉子變薄變軟才需要水；葉心不要積水',
    '蝴蝶蘭|蘭花|orchid|e58ad8|0-2|60-90|15-32|0.55|0.7|20|3-10|24|4-5|水苔或蘭花專用樹皮，不能用一般土|水苔乾了再澆透；根變綠有水、變白才缺水',
    '長壽花|伽藍菜|succulent|ff5a4a|4-8|35-65|10-30|0.4|0.88|30|10-12,1-4|12|4-5,9-10|排水好的砂質培養土|葉子厚會存水，花開完剪掉花梗',
    '繡球花|紫陽花|shrub|7aa6f0|2-5|60-85|3-29|1.2|0.35|20|3-6,9-10|18|9-10|微酸、保水的培養土|非常愛喝水；花後馬上剪，太晚剪明年不開',
    '矮牽牛|牽牛花,朝顏|flower|c95be0|5-9|45-70|8-30|1.05|0.45|10|1-5,10-12|0|10-11|疏鬆的培養土|花和葉怕淋雨，殘花要常摘',
    '日日春|長春花|flower|ff7fb0|5-10|40-75|14-36|0.75|0.62|20|4-10|0|4-5|排水好的培養土|耐熱耐旱，最怕梅雨季積水',
    '茉莉花|茉莉|shrub|ffffff|5-9|55-80|10-35|0.95|0.48|14|4-10|18|3-4|微酸、肥沃的培養土|日照夠才會香；花謝後剪短會再開',
    '桂花||shrub|ffd27a|4-9|50-80|5-34|0.8|0.55|45|3-10|30|2-3|排水好、微酸的培養土|幼株怕積水，盆子不要一次換太大',
    '九重葛|三角梅|shrub|e8409a|6-11|40-70|8-36|0.65|0.8|30|3-10|24|2-3|排水好的培養土|要曬、要稍微乾一點才會開花',
    '沙漠玫瑰||succulent|f0507a|6-11|25-60|12-38|0.35|0.92|45|4-10|24|4-5|顆粒多的砂質土|基部軟掉就是爛根；冬天落葉時幾乎不澆',
    '聖誕紅||flower|e0283a|4-8|45-70|12-30|0.8|0.55|20|4-11|12|3-4|排水好的培養土|12 度以下移進室內；花期過後修剪',
    '向日葵|太陽花|flower|ffc21f|6-12|40-70|13-35|1.2|0.42|14|3-10|0|3-9|深盆、肥沃的培養土|一年生植物，開完花結束生命週期是正常的',
    '椒草|圓葉椒草,西瓜皮椒草|leafy|79b56a|0-2|45-75|13-32|0.5|0.8|45|3-10|24|3-5|排水好的培養土加珍珠石|葉子厚會存水，乾了再澆'
  ];
  // 找不到品種時可選的類型 → 借用相近植物的數值
  var TYPES = {
    '草花（會開花的小草本）': '日日春', '香草、葉菜': '九層塔', '觀葉植物': '蔓綠絨', '多肉': '多肉', '仙人掌': '仙人掌',
    '蔬果': '辣椒', '灌木、小樹': '桂花', '蕨類': '波士頓蕨', '蘭花': '蝴蝶蘭', '垂墜藤蔓': '黃金葛'
  };
  var PLACES = {
    yard: { name: '露天（院子、頂樓）', et: 1 }, balcony: { name: '陽台', et: 0.85 },
    window: { name: '室內窗邊', et: 0.55 }, indoor: { name: '室內、離窗較遠', et: 0.45 }
  };
  var POTS = { S: { name: '小盆（直徑 12 公分內）', cap: 14 }, M: { name: '中盆（13–20 公分）', cap: 24 }, L: { name: '大盆（21 公分以上）', cap: 38 }, G: { name: '直接種在地上', cap: 60 } };
  var FACES = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
  // 沒有天氣資料的日子用台灣各月平均蒸發量（公釐／天，約略值）
  var CLIM = [1.6, 1.9, 2.5, 3.2, 3.9, 4.3, 5, 4.6, 3.9, 3, 2.2, 1.6];

  function range(s) { return s.split('-').map(Number); }
  function months(s) {
    var out = [];
    s.split(',').forEach(function (p) { var r = range(p); for (var m = r[0]; m <= (r[1] || r[0]); m++) out.push(m); });
    return out;
  }
  var SPECIES = RAW.map(function (r) {
    var f = r.split('|');
    return { name: f[0], alias: f[1] ? f[1].split(',') : [], form: f[2], color: f[3], sun: range(f[4]), hum: range(f[5]), temp: range(f[6]), kc: +f[7], mad: +f[8], fert: +f[9], fertM: months(f[10]), repot: +f[11], repotM: months(f[12]), soil: f[13], tip: f[14] };
  });
  function byName(n) { return SPECIES.filter(function (s) { return s.name === n; })[0] || null; }
  function match(text) {
    var t = String(text || '').trim();
    if (!t) return null;
    var best = null, len = 0;
    SPECIES.forEach(function (s) {
      [s.name].concat(s.alias).forEach(function (n) { if ((t.indexOf(n) >= 0 || (t.length > 1 && n.indexOf(t) >= 0)) && n.length > len) { best = s; len = n.length; } });
    });
    return best;
  }
  function profile(p) { return p.profile || byName(p.species) || byName('日日春'); }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function key(d) { d = new Date(d); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function start(d) { d = new Date(d); d.setHours(0, 0, 0, 0); return d; }
  function add(d, n) { d = new Date(d); d.setDate(d.getDate() + n); return d; }
  function days(a, b) { return Math.round((start(b) - start(a)) / DAY); }

  /* ---- 太陽 ---- */
  function sunPos(date, lat, lon) {
    var r = Math.PI / 180, d = date.getTime() / DAY - 10957.5;
    var g = r * (357.529 + 0.98560028 * d), q = 280.459 + 0.98564736 * d;
    var L = r * (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)), e = r * 23.439;
    var ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
    var H = r * (280.46062 + 360.98564737 * d + lon) - ra, la = r * lat;
    var alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H));
    var az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(H));
    return { alt: alt / r, az: (az / r + 360) % 360 };
  }
  /** 度數 → 八方位；離交界 5 度內會標 edge */
  function faceOf(deg) {
    deg = ((deg % 360) + 360) % 360;
    var face = Math.round(deg / 45) % 8, off = ((deg - face * 45 + 540) % 360) - 180;
    return { face: face, edge: Math.abs(off) > 17.5, next: (face + (off < 0 ? 7 : 1)) % 8 };
  }
  /** 手機前後傾斜（beta）→ 手機頂端指向的仰角 */
  function tiltUp(beta) { var r = Math.PI / 180; return Math.asin(Math.sin(beta * r)) / r; }
  function isNum(n) { return typeof n === 'number' && isFinite(n); }
  function hits(place, s) {
    var low = place.blocked ? Math.max(8, isNum(place.blockAlt) ? place.blockAlt : 35) : 8; // 沒實測就假設 35 度
    var toward = isNum(place.heading) ? place.heading : (+place.face || 0) * 45;
    if (s.alt < low) return 0;
    if (place.kind === 'yard') return 1;
    if (place.kind === 'indoor') return 0;
    var diff = Math.abs(((s.az - toward + 540) % 360) - 180);
    if (place.kind === 'balcony') return diff < 80 && s.alt < 65 ? 1 : 0;
    return diff < 70 && s.alt < 55 ? 0.7 : 0; // 隔著玻璃打折
  }
  /** 晴天時這個位置一天照得到幾小時直射陽光 */
  function sunHours(place, date, loc) {
    var t = start(date).getTime(), h = 0;
    for (var i = 0; i < 144; i++) h += hits(place, sunPos(new Date(t + i * 600000), loc.lat, loc.lon)) / 6;
    return Math.round(h * 10) / 10;
  }

  /* ---- 天氣 ---- */
  function weatherUrl(loc) {
    return 'https://api.open-meteo.com/v1/forecast?latitude=' + loc.lat + '&longitude=' + loc.lon +
      '&daily=temperature_2m_max,temperature_2m_min,relative_humidity_2m_mean,precipitation_sum,sunshine_duration,et0_fao_evapotranspiration' +
      '&current=temperature_2m,relative_humidity_2m,weather_code,cloud_cover,precipitation&timezone=Asia%2FTaipei&past_days=31&forecast_days=7';
  }
  function parseWeather(j) {
    var out = { days: {}, now: null }, d = j.daily;
    d.time.forEach(function (t, i) {
      out.days[t] = { max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], hum: d.relative_humidity_2m_mean[i], rain: d.precipitation_sum[i], sun: d.sunshine_duration[i] === null ? null : d.sunshine_duration[i] / 3600, et0: d.et0_fao_evapotranspiration[i] };
    });
    if (j.current) out.now = { t: j.current.temperature_2m, hum: j.current.relative_humidity_2m, code: j.current.weather_code, cloud: j.current.cloud_cover, rain: j.current.precipitation };
    return out;
  }
  function wd(w, date) { return (w && w.days && w.days[key(date)]) || {}; }

  /* ---- 水分 ---- */
  function lastOf(logs, types) {
    var best = null;
    logs.forEach(function (l) { if (types.indexOf(l.type) >= 0 && (!best || l.at > best.at)) best = l; });
    return best;
  }
  function moisture(p, logs, w, today) {
    var sp = profile(p), cap = POTS[p.pot] ? POTS[p.pot].cap : 24, limit = cap * sp.mad;
    var last = lastOf(logs, ['water', 'stillwet', 'repot']);
    if (!last) return { unknown: true, level: 0.3, due: key(today), over: 0, limit: limit };
    var used = last.type === 'stillwet' ? limit * 0.6 : 0, place = p.place || { kind: 'balcony' };
    var rate = sp.kc * (PLACES[place.kind] || PLACES.balcony).et * (p.adj || 1);
    var d = start(last.at), n = 0, now = null, due = null, max = sp.mad > 0.7 ? 75 : 21;
    while (n < 120) {
      if (days(d, today) === 0) now = used;
      if (due === null && days(d, today) <= 0 && (used >= limit || n >= max)) due = d;
      if (now !== null && due !== null) break;
      var x = wd(w, d), et = typeof x.et0 === 'number' ? x.et0 : CLIM[d.getMonth()];
      used = Math.min(cap * 1.4, used + et * rate);
      if (place.kind === 'yard' || place.rain) used = Math.max(0, used - (x.rain || 0) * 0.8);
      d = add(d, 1); n++;
    }
    if (now === null) now = used;
    return { unknown: false, level: Math.max(0, Math.min(1, 1 - now / cap)), over: now / limit, due: key(due || add(today, 1)), limit: limit, last: last.at };
  }

  /* ---- 任務 ---- */
  function task(p, type, urgency, title, why, how) { return { id: p.id + ':' + type, plantId: p.id, plant: p.name, type: type, urgency: urgency, title: title, why: why, how: how }; }
  function bestFace(sp, today, loc) {
    var best = null;
    FACES.forEach(function (f, i) {
      ['balcony', 'window'].forEach(function (k) {
        var h = sunHours({ kind: k, face: i }, today, loc), mid = (sp.sun[0] + sp.sun[1]) / 2, gap = Math.abs(h - mid);
        if (!best || gap < best.gap) best = { gap: gap, text: '朝' + f + '的' + (k === 'balcony' ? '陽台' : '窗邊') + '（約 ' + h + ' 小時）' };
      });
    });
    return best.text;
  }
  function analyse(p, allLogs, w, today, loc) {
    var logs = allLogs.filter(function (l) { return l.plantId === p.id; }), sp = profile(p), T = [];
    var m = moisture(p, logs, w, today), hours = sunHours(p.place, today, loc), mon = new Date(today).getMonth() + 1;
    var dry = sp.mad >= 0.75, out = p.place.kind === 'yard' || p.place.kind === 'balcony';
    var age = days(p.plantedAt || p.createdAt, today), rainOn = p.place.kind === 'yard' || p.place.rain;
    function since(types) { var l = lastOf(logs, types); return l ? days(l.at, today) : null; }

    // 澆水
    var tomorrow = wd(w, add(today, 1)), todayW = wd(w, today);
    if (m.due <= key(today) && since(['stillwet']) !== 0) {
      if (rainOn && (todayW.rain || 0) >= 5) { /* 今天會淋到雨，先不澆 */ }
      else T.push(task(p, 'water', m.over > 1.35 ? 3 : 2, m.unknown ? '檢查土壤濕度' : '該澆水了',
        m.unknown ? '還沒有澆水紀錄' : '估計盆土剩約 ' + Math.round(m.level * 100) + '% 水分，距上次 ' + days(m.last, today) + ' 天',
        dry ? '用竹籤插到盆底，拔出來完全乾才澆。澆透後把底盤的水倒掉。' : '手指插進土裡 2 公分，覺得乾再澆。慢慢澆到盆底流水，再把底盤的水倒掉。'));
    }
    // 溫度與大雨
    var cold = null, hot = null, rain = 0;
    for (var i = 0; i < 4; i++) {
      var x = wd(w, add(today, i));
      if (typeof x.min === 'number' && x.min < sp.temp[0] && (cold === null || x.min < cold)) cold = x.min;
      if (typeof x.max === 'number' && x.max > sp.temp[1] + 1 && (hot === null || x.max > hot)) hot = x.max;
      if (i < 2) rain += x.rain || 0;
    }
    var moved = since(['move', 'keep']);
    if (out && cold !== null && (moved === null || moved > 5)) T.push(task(p, 'move', 3, '天冷，移進室內', '未來 4 天最低 ' + Math.round(cold) + '°C，它適合 ' + sp.temp[0] + '°C 以上', '移到室內明亮的窗邊，這幾天少澆水、先不要施肥。'));
    else if (out && hot !== null && (moved === null || moved > 5)) T.push(task(p, 'move', 2, '太熱，移到陰涼處', '未來 4 天最高 ' + Math.round(hot) + '°C，它適合 ' + sp.temp[1] + '°C 以下', '移到中午曬不到、通風的地方，改在清晨或傍晚澆水。'));
    else if (rainOn && rain >= 80 && p.pot !== 'G' && (moved === null || moved > 3)) T.push(task(p, 'move', 3, '大雨要來，移到有遮蔽的地方', '這兩天預估雨量約 ' + Math.round(rain) + ' 公釐', '搬到屋簷下，並清掉底盤積水。'));
    else if (p.pot !== 'G' && (moved === null || moved > 60)) {
      if (hours < sp.sun[0] * 0.6) T.push(task(p, 'move', 1, '日照不夠，換個位置', '現在位置晴天約 ' + hours + ' 小時直射，它需要 ' + sp.sun[0] + ' 小時以上', '比較適合：' + bestFace(sp, today, loc) + '。分 3–5 天慢慢移過去。'));
      else if (hours > sp.sun[1] + 1.5) T.push(task(p, 'move', 1, '太曬了，換個位置', '現在位置晴天約 ' + hours + ' 小時直射，它最多約 ' + sp.sun[1] + ' 小時', '比較適合：' + bestFace(sp, today, loc) + '，或加一層遮光網。'));
    }
    // 施肥：剛種、剛換盆、狀況差、非生長季都不施
    var fs = since(['fertilize', 'skipfert']), rp = since(['repot']), weak = p.health && p.health <= 2;
    if (sp.fertM.indexOf(mon) >= 0 && age >= 21 && !weak && cold === null && (rp === null || rp >= 30) && (fs === null || fs >= sp.fert))
      T.push(task(p, 'fertilize', 1, '可以施肥了', fs === null ? '生長季，還沒有施肥紀錄' : '距上次施肥 ' + fs + ' 天，建議每 ' + sp.fert + ' 天一次', '液肥照包裝濃度再稀釋一倍，土微濕時施。寧可淡，不要濃。'));
    // 換盆
    var base = rp !== null ? rp : age, skip = since(['skiprepot']), need = sp.repot * 30 * (p.pot === 'S' ? 0.7 : 1);
    if (sp.repot && p.pot !== 'G' && sp.repotM.indexOf(mon) >= 0 && base >= need && (skip === null || skip > 60) && !weak)
      T.push(task(p, 'repot', 1, '可以換盆了', '在這個盆子約 ' + Math.round(base / 30) + ' 個月，現在是適合換盆的季節', '看盆底有沒有竄根。換大一號（直徑多 3 公分）就好，用土：' + sp.soil + '。換完放陰涼處一週。'));
    // 拍照
    var ph = since(['photo', 'check']);
    if (weak && ph >= 5) T.push(task(p, 'photo', 1, '回診：拍張照看看恢復得如何', '上次檢查健康 ' + p.health + '/5，已經過 ' + ph + ' 天', '和上次同角度拍，重點看有沒有長新葉。'));
    else if ((ph === null && age >= 3) || ph >= 14) T.push(task(p, 'photo', 0, '拍張照給小農夫看', ph === null ? '還沒有生長紀錄' : '距上次紀錄 ' + ph + ' 天', '固定角度、白天自然光，拍整株加一張有狀況的葉子。'));
    return { tasks: T, moisture: m, hours: hours, profile: sp, age: age, humidity: todayW.hum, tomorrow: tomorrow };
  }
  function allTasks(plants, logs, w, today, loc) {
    var out = [];
    plants.forEach(function (p) { if (p.status !== 'gone') out = out.concat(analyse(p, logs, w, today, loc).tasks); });
    return out.sort(function (a, b) { return b.urgency - a.urgency; });
  }

  /* ---- 症狀自我檢查（沒有 AI 也能用） ---- */
  var SYMPTOMS = {
    yellow: '葉子變黃', brown: '葉尖或葉緣焦枯', droop: '整株下垂、軟軟的', leggy: '枝條又細又長', spots: '葉子有斑點',
    bugs: '有小蟲、白粉或蜘蛛網', nobloom: '不開花', mould: '土面發霉、有臭味'
  };
  function diagnose(p, list, wet) {
    var sp = profile(p), A = [], score = 5, adj = 1, has = function (s) { return list.indexOf(s) >= 0; };
    if (has('mould') || (wet && (has('yellow') || has('droop')))) { A.push('很像澆水太多、根部缺氧。先停止澆水，移到通風明亮處；如果有臭味，脫盆把黑軟的根剪掉，換乾淨的新土。'); score = 2; adj = 0.75; }
    else if (has('droop')) { A.push('土是乾的又下垂，多半是缺水。慢慢澆透，或整盆泡水 15 分鐘再瀝乾，幾小時內應該會站起來。'); score = 3; adj = 1.2; }
    else if (has('yellow')) { A.push('土不濕卻變黃：只有最下面的老葉黃是正常代謝；新葉也黃多半是缺肥，生長季補稀薄液肥。'); score = 4; }
    if (has('brown')) { A.push('葉尖焦枯通常是空氣太乾、太曬或肥太濃。它喜歡 ' + sp.hum[0] + '–' + sp.hum[1] + '% 的濕度，先暫停施肥、避開正午陽光。'); score = Math.min(score, 3); }
    if (has('leggy')) { A.push('細細長長是在找光。移到更亮的地方，把過長的枝條剪短，會長出側芽。'); score = Math.min(score, 3); }
    if (has('spots')) { A.push('先剪掉有斑點的葉子丟掉，不要留在盆裡；澆水只澆土面，並保持通風。'); score = Math.min(score, 3); }
    if (has('bugs')) { A.push('先和其他植物隔離，用濕布或水把葉背沖乾淨，再用稀釋的窄域油或葵無露，每 5–7 天一次、連續 3 次。'); score = Math.min(score, 2); }
    if (has('nobloom')) { A.push('不開花最常見是日照不足（它需要 ' + sp.sun[0] + ' 小時以上直射），其次是氮肥太多，改用含磷鉀較高的開花肥。'); score = Math.min(score, 4); }
    if (!A.length) A.push('看起來很健康，照現在的方式繼續就好。');
    return { health: score, advice: A, adj: adj };
  }

  return { SPECIES: SPECIES, TYPES: TYPES, PLACES: PLACES, POTS: POTS, FACES: FACES, SYMPTOMS: SYMPTOMS, match: match, byName: byName, profile: profile, key: key, start: start, add: add, days: days, sunPos: sunPos, faceOf: faceOf, tiltUp: tiltUp, sunHours: sunHours, weatherUrl: weatherUrl, parseWeather: parseWeather, moisture: moisture, analyse: analyse, allTasks: allTasks, diagnose: diagnose, lastOf: lastOf };
})();
