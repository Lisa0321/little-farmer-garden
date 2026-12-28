// 用假的 Google 服務測雲端程式。執行：osascript -l JavaScript tests/test_backend.js
ObjC.import('Foundation');
var here = ObjC.unwrap($.NSFileManager.defaultManager.currentDirectoryPath), out = [], bad = 0;
function ok(n, c, v) { if (!c) bad++; out.push((c ? 'ok   ' : 'FAIL ') + n + (v ? '  → ' + v : '')); }
var rows = [['h']], props = { GARDEN_KEY: 'k', SHEET_ID: 's', FOLDER_ID: 'f', LINE_CHANNEL_ACCESS_TOKEN: 't', LINE_USER_ID: 'u' }, sent = [], reply = null, G = this;
G.console = { log: function () {}, error: function () {} };
G.PropertiesService = { getScriptProperties: function () { return { getProperty: function (k) { return props[k] || null; }, setProperty: function (k, v) { props[k] = v; } }; } };
G.LockService = { getScriptLock: function () { return { waitLock: function () {}, releaseLock: function () {} }; } };
G.SpreadsheetApp = { openById: function () { return { getSheets: function () { return [{ getLastRow: function () { return rows.length; }, getRange: function (r, c, n) { return { getValues: function () { return rows.slice(r - 1, r - 1 + n); }, setNumberFormat: function () { return this; }, setValues: function (v) { v.forEach(function (x, i) { rows[r - 1 + i] = x.map(function (y) { return String(y).replace(/^'/, ''); }); }); } }; } }]; } }; } };
G.ContentService = { MimeType: {}, createTextOutput: function (t) { return { setMimeType: function () { return JSON.parse(t); } }; } };
G.UrlFetchApp = { fetch: function (u, o) { if (/line\.me/.test(u)) { sent.push(JSON.parse(o.payload).messages[0].text); return { getResponseCode: function () { return 200; } }; } if (/anthropic/.test(u)) { reply.req = JSON.parse(o.payload); return { getResponseCode: function () { return 200; }, getContentText: function () { return JSON.stringify(reply.body); } }; } throw new Error('offline'); } };
(0, eval)(ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(here + '/backend/Code.gs', 4, null)));
function call(b) { return doPost({ postData: { contents: JSON.stringify(b) } }); }
ok('密碼錯誤會拒絕', !call({ key: 'x', action: 'sync' }).ok); ok('空花園不推播', (gardenMorning(), sent.length === 0));
var P = { id: 'p1', kind: 'plant', updatedAt: 10, data: { name: '=九層塔', species: '九層塔', pot: 'M', place: { kind: 'balcony', face: 4 }, plantedAt: '2026-01-01T09:00', createdAt: '2026-01-01T09:00', adj: 1, status: 'alive' } };
var a = call({ key: 'k', action: 'sync', records: [P, { id: 'bad id!', kind: 'plant', updatedAt: 1, data: {} }] }); ok('存入一筆、擋掉壞資料', a.ok && a.records.length === 1 && a.ai === false, JSON.stringify(a.error || a.records.length));
var old = JSON.parse(JSON.stringify(P)); old.updatedAt = 5; old.data.name = '舊'; ok('舊資料不會蓋掉新的', call({ key: 'k', action: 'sync', records: [old] }).records[0].data.name === '=九層塔');
gardenMorning(); ok('早上會推播', sent.length === 1 && sent[0].indexOf('💧') > 0); out.push(sent[0].replace(/^/gm, '     | '));
var now = new Date(), at = Care.key(now) + 'T00:01'; call({ key: 'k', action: 'sync', records: [{ id: 'l1', kind: 'log', updatedAt: 20, data: { plantId: 'p1', type: 'water', at: at } }, { id: 'l2', kind: 'log', updatedAt: 20, data: { plantId: 'p1', type: 'photo', at: at } }] });
sent = []; gardenEvening(); ok('回報後晚上不再催', sent.length === 0, sent[0]);
props.ANTHROPIC_API_KEY = 'x'; reply = { body: { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"health":9,"seen":"葉黃","advice":["少澆水"],"water_factor":0.1}' }] } };
var d = call({ key: 'k', action: 'diagnose', image: 'AA', context: {} }); ok('診斷結果限制在合理範圍', d.ok && d.result.health === 5 && d.result.adj === 0.7, JSON.stringify(d.result || d.error));
reply.body.stop_reason = 'refusal'; ok('沒有完整回答時回報錯誤', !call({ key: 'k', action: 'diagnose', image: 'AA', context: {} }).ok);
out.push(bad ? bad + ' 項失敗' : '全部通過'); out.join('\n');
