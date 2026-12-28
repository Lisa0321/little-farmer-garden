// 執行：osascript -l JavaScript tests/test_engine.js
ObjC.import('Foundation');
var here = ObjC.unwrap($.NSFileManager.defaultManager.currentDirectoryPath);
eval(ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError(here + '/docs/engine.js', 4, null)).replace('var Care', 'Care'));
var out = [], bad = 0, loc = { lat: 25.04, lon: 121.51 };
function ok(n, c, v) { if (!c) bad++; out.push((c ? 'ok   ' : 'FAIL ') + n + (v === undefined ? '' : '  → ' + v)); }
function P(o) { var b = { id: 'p', name: 'x', species: '萬壽菊', pot: 'M', place: { kind: 'balcony', face: 4 }, plantedAt: '2026-01-01T09:00', adj: 1 }; for (var k in o) b[k] = o[k]; return b; }
function L(t, at) { return { plantId: 'p', type: t, at: at }; }
function interval(p, at) { var d = Care.moisture(p, [L('water', at)], null, new Date(at)); return Care.days(at, d.due + 'T00:00'); }
var noon = Care.sunPos(new Date('2026-06-21T11:55:00+08:00'), 25.04, 121.51), win = Care.sunPos(new Date('2026-12-22T11:52:00+08:00'), 25.04, 121.51);
ok('夏至正午仰角約 88', Math.abs(noon.alt - 88.4) < 1, noon.alt.toFixed(1)); ok('冬至正午仰角約 41.5', Math.abs(win.alt - 41.5) < 1, win.alt.toFixed(1) + ' az ' + win.az.toFixed(0));
var am = Care.sunPos(new Date('2026-03-20T08:00:00+08:00'), 25.04, 121.51); ok('早上太陽在東邊', am.az > 80 && am.az < 120, am.az.toFixed(0));
['2026-06-21', '2026-12-22'].forEach(function (d) { out.push('     ' + d + ' 陽台直射 ' + Care.FACES.map(function (f, i) { return f + Care.sunHours({ kind: 'balcony', face: i }, new Date(d + 'T00:00'), loc); }).join(' ')); });
ok('冬天南面日照多於北面', Care.sunHours({ kind: 'balcony', face: 4 }, new Date('2026-12-22T00:00'), loc) > 6 && Care.sunHours({ kind: 'balcony', face: 0 }, new Date('2026-12-22T00:00'), loc) < 1);
[['萬壽菊', 'balcony', 2, 5, 5, 11], ['黃金葛', 'indoor', 6, 13, 14, 21], ['虎尾蘭', 'window', 15, 40, 40, 75], ['繡球花', 'balcony', 1, 4, 3, 8], ['仙人掌', 'balcony', 18, 45, 40, 75], ['薄荷', 'balcony', 2, 5, 4, 9]].forEach(function (r) {
  var s = interval(P({ species: r[0], place: { kind: r[1], face: 4 } }), '2026-07-05T09:00'), w = interval(P({ species: r[0], place: { kind: r[1], face: 4 } }), '2026-12-05T09:00');
  ok(r[0] + ' 澆水間隔合理', s >= r[2] && s <= r[3] && w >= r[4] && w <= r[5], '夏 ' + s + ' 天／冬 ' + w + ' 天');
});
var today = new Date('2026-12-22T09:00'), types = function (p, l, w) { return Care.analyse(p, l, w, today, loc).tasks.map(function (t) { return t.type; }).join(','); };
var recent = [L('water', '2026-12-22T08:00'), L('photo', '2026-12-20T08:00')];
ok('剛澆完不提醒澆水', types(P({}), recent).indexOf('water') < 0, types(P({}), recent) || '無任務');
ok('冬天萬壽菊不施肥', types(P({}), recent).indexOf('fertilize') < 0);
ok('提醒改成健康檢查，不再叫人拍照', types(P({}), [L('water', '2026-12-22T08:00')]).indexOf('check') >= 0 && types(P({}), [L('water', '2026-12-22T08:00')]).indexOf('photo') < 0);
var may = new Date('2026-05-10T09:00'), feed = function (l) { return Care.analyse(P({}), l, null, may, loc).tasks.some(function (t) { return t.type === 'fertilize'; }); };
ok('生長季會提醒施肥，施過就不再提醒', feed([]) && !feed([L('fertilize', '2026-05-10T08:00')]) && !feed([L('skipfert', '2026-05-10T08:00')]));
ok('回報還濕後當天不再提醒', types(P({}), [L('water', '2026-12-01T08:00'), L('stillwet', '2026-12-22T08:00'), L('photo', '2026-12-20T08:00')]).indexOf('water') < 0);
ok('兩週沒澆會提醒', types(P({}), [L('water', '2026-12-05T08:00')]).indexOf('water') >= 0);
var days = {}; days['2026-12-24'] = { min: 8, max: 14, rain: 0 }; ok('寒流提醒移入室內', types(P({}), recent, { days: days }).indexOf('move') >= 0);
ok('北面陽台日照不足', types(P({ place: { kind: 'balcony', face: 0 } }), recent).indexOf('move') >= 0);
var wet = {}; ['2026-12-19', '2026-12-20', '2026-12-21'].forEach(function (d) { wet[d] = { rain: 20, et0: 1, min: 15, max: 20 }; });
ok('露天下過雨不用澆', types(P({ place: { kind: 'yard' } }), [L('water', '2026-12-08T08:00'), L('photo', '2026-12-20T08:00')], { days: wet }).indexOf('water') < 0);
ok('別名辨識', Care.match('孔雀草').name === '萬壽菊' && Care.match('陽台的甜羅勒').name === '九層塔' && Care.match('不存在草') === null);
ok('每個品種資料完整', Care.SPECIES.every(function (s) { return s.tip && s.soil && s.kc > 0 && s.mad > 0 && s.sun[1] > s.sun[0] && s.temp[1] > s.temp[0] && s.fertM.length && s.repotM.length; }), Care.SPECIES.length + ' 種');
ok('類型對應存在', Object.keys(Care.TYPES).every(function (k) { return Care.byName(Care.TYPES[k]); }));
ok('濕＋黃葉＝過度澆水', Care.diagnose(P({}), ['yellow'], true).adj < 1);
[[0, 0], [359, 0], [337, 7], [338, 0], [128, 3], [180, 4], [-10, 0], [292, 6], [293, 7]].forEach(function (r) { ok('度數 ' + r[0] + ' 是' + Care.FACES[r[1]], Care.faceOf(r[0]).face === r[1]); });
ok('交界會提醒，並指出相鄰方位', Care.faceOf(157).edge && Care.faceOf(157).next === 4 && Care.faceOf(23).edge && Care.faceOf(23).next === 0 && !Care.faceOf(135).edge);
ok('手機傾斜換算仰角', Math.abs(Care.tiltUp(30) - 30) < 0.01 && Math.abs(Care.tiltUp(120) - 60) < 0.01 && Care.tiltUp(-10) < 0);
var D = new Date('2026-12-22T00:00'), H = function (o) { var b = { kind: 'balcony', face: 4 }; for (var k in o) b[k] = o[k]; return Care.sunHours(b, D, loc); };
ok('實測方向優先於八方位', H({ heading: 180 }) === H({}) && H({ face: 2, heading: 90 }) === H({ face: 2 }) && H({ face: 2, heading: 110 }) > H({ face: 2 }), '朝東 90 度 ' + H({ face: 2 }) + '／110 度 ' + H({ face: 2, heading: 110 }));
ok('沒實測時沿用 35 度', H({ blocked: true }) === H({ blocked: true, blockAlt: 35 }) && H({ blocked: true }) < H({}), H({ blocked: true }));
ok('遮擋越高日照越少', H({ blocked: true, blockAlt: 20 }) > H({ blocked: true, blockAlt: 38 }) && H({ blocked: true, blockAlt: 60 }) === 0, H({ blocked: true, blockAlt: 20 }) + ' / ' + H({ blocked: true, blockAlt: 38 }) + ' / 0');
out.push(bad ? bad + ' 項失敗' : '全部通過'); out.join('\n');
