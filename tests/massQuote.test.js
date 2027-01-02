// 量産見積もり（全体の割増・段取り費方式のロット割増・10円切り上げ・係数の読み書き）の単体テスト。
// ビルド環境を導入しない方針のため、sewing-tracker.jsx から関数ソースをそのまま抽出して Node で実行する。
// 実行: node tests/massQuote.test.js
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const src = fs.readFileSync(path.join(__dirname, "..", "sewing-tracker.jsx"), "utf8");

function extractFn(name) {
  const start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error(name + " が見つかりません");
  let i = src.indexOf("{", start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (depth === 0) break; }
  }
  return src.slice(start, i + 1);
}
const ds = src.indexOf("const QUOTE_DEFAULTS");
if (ds < 0) throw new Error("QUOTE_DEFAULTS が見つかりません");
const defaults = src.slice(ds, src.indexOf("\n};", ds) + 3);

// LOT_・MARKUP_ で始まる定数（1行で書いてある）は関数より前に置く
const consts = (src.match(/^const (LOT|MARKUP)_[A-Z_]+ = .*;.*$/gm) || []).join("\n");
const names = ["lotMulOf", "isMarkupPct", "calcQuoteView", "isLotK", "lotKOf", "lotKInvalid", "quoteCoefText", "roundUp10", "quoteInputOf", "quoteInputUnchanged", "quoteUntouched", "calcMassQuote", "lotPriceTable", "quoteSettingsOf", "quoteSettingsFor", "parseQuoteSettings", "massPartNoOf", "isLegacyLotQuote", "lotMulSample", "savedQuoteView", "quoteLotText"];
const api = new Function(defaults + "\n" + consts + "\n" + names.map(extractFn).join("\n") +
  "\nreturn { QUOTE_DEFAULTS, LOT_SAMPLE_MAX, " + names.join(", ") + " };")();

const S = api.quoteSettingsOf({});
const calc = (sewMin, lotQty, secondaryYen) => api.calcMassQuote({ sewMin, lotQty, secondaryYen: secondaryYen || 0 }, S);

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, (msg || "") + " " + a + " != " + b);

// 1) 想定枚数ごとの倍率と単価（全体の割増20%・係数40・縫製30分）
[[5, 4.6, 12920], [10, 4.6, 12920], [11, 1 + 40 * (1 / 11 - 1 / 100), 11900], [30, 1 + 40 * (1 / 30 - 1 / 100), 5430], [45, 1 + 40 * (1 / 45 - 1 / 100), 4190], [60, 1 + 40 * (1 / 60 - 1 / 100), 3560], [80, 1.1, 3090], [99, 1 + 40 * (1 / 99 - 1 / 100), 2820], [100, 1, 2810], [150, 1, 2810]]
  .forEach(([qty, mul, price]) => {
    near(api.lotMulOf(qty, S.lotK), mul, "qty=" + qty);
    assert.strictEqual(calc(30, qty).unitPrice, price, "qty=" + qty);
  });
[0, -5, "", undefined, NaN].forEach((v) => assert.strictEqual(api.lotMulOf(v, 40), 1, "qty=" + v));
assert.strictEqual(api.lotMulOf(50, null), 1);

// 判定額を0にすると、丸める前の総額は枚数とともに必ず増える（逆転しない）
const N = Object.assign({}, S, { cutMinTotal: 0 });
const total = (qty) => api.calcMassQuote({ sewMin: 30, secondaryYen: 0, lotQty: qty }, N).raw * qty;
for (let n = 2; n <= 120; n++) assert.ok(total(n) > total(n - 1), "逆転 qty=" + n);
// 境目がつながっている（10枚以下は10枚の倍率、100枚以上は1倍）
assert.strictEqual(api.lotMulOf(5, 40), api.lotMulOf(10, 40));
assert.strictEqual(api.lotMulOf(api.LOT_SAMPLE_MAX, 40), api.lotMulOf(10, 40));
near(api.lotMulOf(10, 40), 4.6);
assert.strictEqual(api.lotMulOf(100, 40), 1);
assert.strictEqual(api.lotMulOf(150, 40), 1);
assert.ok(total(99) < total(100));
assert.ok(total(10) < total(11));

// 2) 10円切り上げ
[[2541, 2550], [2540, 2540], [2540.01, 2550], [2540.0000001, 2540], [2242.5, 2250], [1, 10], [0, 0], [-30, 0], [NaN, 0]]
  .forEach(([yen, out]) => assert.strictEqual(api.roundUp10(yen), out, "yen=" + yen));

// 3) 検算（係数は既定値）
// 30枚: 縫製1950 + 裁断15% 292.5 + 仕上げ97.5 = 2340、全体の割増468、倍率1.9333…で小ロット割増2620.8
const c30 = calc(30, 30);
near(c30.lotMul, 1 + 40 * (1 / 30 - 1 / 100));
near(c30.lotUp, 2620.8);
near(c30.raw, 5428.8);
assert.deepStrictEqual([c30.sew, c30.cut, c30.cutBase, c30.cutStd, c30.cutPctUsed, c30.patternCut, c30.cutLow, c30.cutTotal, c30.finish, c30.subtotal, c30.markup, c30.secondary, c30.unitPrice, c30.noLot], [1950, 292.5, 195, 292.5, 15, 0, true, 5850, 97.5, 2340, 468, 0, 5430, false]);
assert.strictEqual("lotPct" in c30, false);
assert.strictEqual(calc(30, 100).unitPrice, 2810); // 2340 × 1.2 = 2808（裁断合計 19500 < 35000）
// 2次加工と柄合わせは割増なしでそのまま足す
const sec = api.calcMassQuote({ sewMin: 30, lotQty: 30, secondaryYen: 500, patternCutYen: 300 }, S);
near(sec.subtotal, 2340);
near(sec.lotUp, 2620.8);
near(sec.raw, 6228.8);
assert.strictEqual(sec.unitPrice, 6230);
// 係数25 と 全体の割増0
const k25 = Object.assign({}, S, { lotK: 25 }), m0 = Object.assign({}, S, { markupPct: 0 });
assert.deepStrictEqual([30, 10].map((n) => api.calcMassQuote({ sewMin: 30, lotQty: n }, k25).unitPrice), [4450, 9130]);
assert.deepStrictEqual([100, 30].map((n) => api.calcMassQuote({ sewMin: 30, lotQty: n }, m0).unitPrice), [2340, 4530]);

// 4) 枚数未入力・0・負は小ロット割増なし（全体の割増は掛かる）
["", 0, -1, undefined].forEach((q) => {
  const r = calc(30, q);
  assert.deepStrictEqual([r.noLot, r.cutPctUsed, r.lotMul, r.lotUp, r.unitPrice], [true, 10, 1, 0, 2700]);
  near(r.markup, 448.5);
});

// 5) 縫製時間
[0, 0.5, -1, NaN, "", "30", undefined, null].forEach((m) => assert.strictEqual(calc(m, 50), null, "sewMin=" + m));
assert.strictEqual(api.calcMassQuote(null, S), null);
assert.strictEqual(calc(29.5, 50).sew, 1917.5);
assert.strictEqual(calc(29.5, 50).unitPrice, 3870); // (1917.5+裁断15% 287.625+95.875)×1.2×1.4 = 3865.68

// 6) ロット別単価表
const table = api.lotPriceTable({ sewMin: 30, secondaryYen: 0, lotQty: 50 }, S);
assert.deepStrictEqual(table.map((r) => r.label), ["10枚以下", "30枚", "60枚", "80枚", "100枚以上"]);
assert.deepStrictEqual(table.map((r) => r.qty), [10, 30, 60, 80, 100]);
assert.deepStrictEqual(table.map((r) => r.unitPrice), [12920, 5430, 3560, 3090, 2810]);
assert.deepStrictEqual(api.lotPriceTable({ sewMin: 0 }, S), []);

// 7) 係数の読み出し
assert.deepStrictEqual(S, api.QUOTE_DEFAULTS);
assert.deepStrictEqual(api.quoteSettingsOf(undefined), api.QUOTE_DEFAULTS);
assert.notStrictEqual(S, api.QUOTE_DEFAULTS); // 写しを返す
const merged = api.quoteSettingsOf({ mqSettings: { quote: { yenPerMin: 70, cutPct: 0, lotK: 25 } } });
assert.strictEqual(merged.markupPct, 20);
assert.strictEqual(merged.yenPerMin, 70);
assert.strictEqual(merged.cutPct, 0);
assert.strictEqual(merged.finishPct, 5);
assert.strictEqual(merged.lotK, 25);
[91, -1, "40", NaN].forEach((v) => assert.strictEqual(api.quoteSettingsOf({ mqSettings: { quote: { lotK: v } } }).lotK, 40, "lotK=" + v));
const broken = api.quoteSettingsOf({ mqSettings: { quote: { yenPerMin: 0, cutPct: "12", finishPct: NaN, lotTiers: [{ maxQty: 5, pct: 1 }] } } });
assert.deepStrictEqual(broken, api.QUOTE_DEFAULTS); // 以前の lotTiers は読まない
assert.strictEqual(api.quoteSettingsOf({ mqSettings: { quote: { markupPct: 0 } } }).markupPct, 0);
[201, -1, "20", NaN].forEach((v) => assert.strictEqual(api.quoteSettingsOf({ mqSettings: { quote: { markupPct: v } } }).markupPct, 20, "markupPct=" + v));

// 8) 設定画面の入力の検証
const form = () => ({ yenPerMin: "70", cutPct: "10", finishPct: "5", cutMinTotal: "35000", cutLowPct: "15", markupPct: "20", lotK: "40" });
assert.deepStrictEqual(api.parseQuoteSettings(form()).settings, { yenPerMin: 70, cutPct: 10, finishPct: 5, cutMinTotal: 35000, cutLowPct: 15, markupPct: 20, lotK: 40 });
const bad = (mut) => { const f = form(); mut(f); const r = api.parseQuoteSettings(f); assert.ok(r.error && !r.settings, JSON.stringify(f)); };
["91", "-1", "", "abc", undefined].forEach((v) => {
  const f = form(); f.lotK = v;
  assert.deepStrictEqual(api.parseQuoteSettings(f), { error: "小ロット割増の係数は0〜90で入力してください" }, "lotK=" + v);
});
["201", "-1", "", "abc", undefined].forEach((v) => {
  const f = form(); f.markupPct = v;
  assert.deepStrictEqual(api.parseQuoteSettings(f), { error: "全体の割増は0〜200%で入力してください" }, "markupPct=" + v);
});
const noMarkup = form(); noMarkup.markupPct = "0";
assert.strictEqual(api.parseQuoteSettings(noMarkup).settings.markupPct, 0);
bad((f) => { f.yenPerMin = "0.5"; });
bad((f) => { f.yenPerMin = ""; });
bad((f) => { f.cutPct = "abc"; });
bad((f) => { f.finishPct = "300"; });
assert.ok(api.parseQuoteSettings(null).error);

// 9) 入力の数値化
assert.deepStrictEqual(api.quoteInputOf({ sewMin: "30.0", secondaryYen: "-5", secondaryNote: " 刺しゅう ", lotQty: "0" }), { sewMin: 30, secondaryYen: 0, secondaryNote: "刺しゅう", lotQty: 0, patternCutYen: 0 });
assert.deepStrictEqual(api.quoteInputOf(undefined), { sewMin: 0, secondaryYen: 0, secondaryNote: "", lotQty: 0, patternCutYen: 0 });
assert.deepStrictEqual(api.quoteInputOf({ sewMin: "", secondaryYen: "abc" }), { sewMin: 0, secondaryYen: 0, secondaryNote: "", lotQty: 0, patternCutYen: 0 });

// 10) 保存済みの入力との比較
const mq = { sewMin: 30, secondaryYen: 0, secondaryNote: "", lotQty: 50 };
const same = (form, m) => api.quoteInputUnchanged(m === undefined ? mq : m, form);
assert.strictEqual(same({ sewMin: "30", secondaryYen: "", secondaryNote: "", lotQty: "50" }), true);
assert.strictEqual(same({ sewMin: "30.0", lotQty: "50" }), true); // undefined の欄は空欄と同じ
assert.strictEqual(same({ sewMin: "30", secondaryYen: "0", secondaryNote: "  ", lotQty: "50" }), true);
assert.strictEqual(same({ sewMin: "30", secondaryNote: " プリーツ " }, { sewMin: "30", secondaryNote: "プリーツ" }), true);
assert.strictEqual(same({ sewMin: "31", lotQty: "50" }), false);
assert.strictEqual(same({ sewMin: "30", lotQty: "" }), false);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", secondaryNote: "箔" }), false);
assert.strictEqual(same({ sewMin: "30", lotQty: "50" }, null), false);
assert.strictEqual(api.quoteInputUnchanged(undefined, {}), false);

// 11) 見積もりの無いサンプルの初期値のままか
assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "40", secondaryYen: "", secondaryNote: "", lotQty: "" }), true);
assert.strictEqual(api.quoteUntouched(null, { sewMin: "" }), true);
assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "41" }), false);
assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "40", lotQty: "10" }), false);

// 12) calcMassQuote・roundUp10 の端
// 30分・50枚: 2340×1.2×1.4 = 3931.2
assert.strictEqual(calc(30, 50, "300").unitPrice, 4240);
near(calc(30, 50, "300").raw, 4231.2);
assert.strictEqual(calc(30, 50, -300).secondary, 0);
assert.strictEqual(calc(30, 50, -300).unitPrice, 3940);
near(calc(30, 10.5).lotMul, 1 + 40 * (1 / 10.5 - 1 / 100));
assert.ok(calc(30, 99.5).lotMul > 1);
assert.strictEqual(api.roundUp10(2535.0000001), 2540);

// 13) 2次加工ありの単価表
assert.deepStrictEqual(api.lotPriceTable({ sewMin: 30, secondaryYen: 300, lotQty: 0 }, S).map((r) => r.unitPrice), [13220, 5730, 3860, 3390, 3110]);

// 14) 係数の入力は前後の空白があってもよい
const spaced = form();
spaced.yenPerMin = " 70 "; spaced.lotK = " 40 ";
assert.strictEqual(api.parseQuoteSettings(spaced).settings.yenPerMin, 70);
assert.strictEqual(api.parseQuoteSettings(spaced).settings.lotK, 40);

// 15) 量産品番: 空・空白のみはサンプル品番、指定があればその品番
assert.strictEqual(api.massPartNoOf({ partNo: "26AW-001", massPartNo: null }), "26AW-001");
assert.strictEqual(api.massPartNoOf({ partNo: "26AW-001", massPartNo: "  " }), "26AW-001");
assert.strictEqual(api.massPartNoOf({ partNo: "26AW-001", massPartNo: " 26AW-001M " }), "26AW-001M");

// 16) 裁断賃の判定と柄合わせ裁断（社長決定 2026-12-31: 35,000円に満たない場合は裁断賃を縫製工賃の15%にする）
const q = (extra, settings) => api.calcMassQuote(Object.assign({ sewMin: 30, secondaryYen: 0, lotQty: 50 }, extra), settings || S);
// 30分・50枚: (1950+裁断15% 292.5+仕上げ97.5)×1.2×1.4 = 3931.2（裁断合計 9,750 < 35,000）
assert.deepStrictEqual([q({}).unitPrice, q({}).cutPctUsed], [3940, 15]);
near(q({}).raw, 3931.2);
// 30分・100枚: 2340×1.2 = 2808（裁断合計 19,500 < 35,000）
near(q({ lotQty: 100 }).raw, 2808);
assert.deepStrictEqual([q({ lotQty: 100 }).unitPrice, q({ lotQty: 100 }).cutLow], [2810, true]);
// 30分・50枚・柄合わせ100円: 3931.2+100 = 4031.2（上乗せに割増は掛けない）
near(q({ patternCutYen: 100 }).raw, 4031.2);
assert.strictEqual(q({ patternCutYen: 100 }).unitPrice, 4040);
assert.strictEqual(q({ patternCutYen: 100 }).cut, 392.5);   // 292.5 + 100
assert.strictEqual(q({ patternCutYen: -100 }).patternCut, 0);
// 300分・50枚: 裁断合計 1950×50 = 97,500 ≥ 35,000 → 裁断10%。(19500+1950+975)×1.2×1.4 = 37674
const big = q({ sewMin: 300 });
assert.deepStrictEqual([big.cutLow, big.cutPctUsed, big.cutStd, big.unitPrice], [false, 10, 1950, 37680]);
near(big.raw, 37674);
// 30分・枚数未入力: 裁断10%。2242.5×1.2 = 2691
const none = q({ lotQty: 0 });
assert.deepStrictEqual([none.cutLow, none.cutPctUsed, none.cutStd, none.unitPrice], [false, 10, 195, 2700]);
const at = (min) => q({}, Object.assign({}, S, { cutMinTotal: min }));
assert.strictEqual(at(9750).cutLow, false);                 // ちょうどは「下回る」ではない
assert.strictEqual(at(9751).cutLow, true);
assert.deepStrictEqual([at(0).cutLow, at(0).unitPrice], [false, 3770]); // 0 は判定しない: 3766.8
// 裁断賃の判定の境目（縫製30分）: 180枚は裁断10%、179枚は15%
assert.deepStrictEqual([q({ lotQty: 180 }).cutPctUsed, q({ lotQty: 179 }).cutPctUsed], [10, 15]);
assert.deepStrictEqual([q({ lotQty: 180 }).unitPrice, q({ lotQty: 179 }).unitPrice], [2700, 2810]);
assert.strictEqual(api.quoteSettingsOf({ mqSettings: { quote: { cutLowPct: 20 } } }).cutLowPct, 20);
[-1, "15", NaN].forEach((v) => assert.strictEqual(api.quoteSettingsOf({ mqSettings: { quote: { cutLowPct: v } } }).cutLowPct, 15, "cutLowPct=" + v));
["-1", "", "201"].forEach((v) => bad((f) => { f.cutLowPct = v; }));
assert.strictEqual(api.quoteSettingsOf({ mqSettings: { quote: { cutMinTotal: 0 } } }).cutMinTotal, 0);
[-1, "100", NaN].forEach((v) => assert.strictEqual(api.quoteSettingsOf({ mqSettings: { quote: { cutMinTotal: v } } }).cutMinTotal, 35000, "cutMinTotal=" + v));
["-1", "1.5", "", "abc"].forEach((v) => bad((f) => { f.cutMinTotal = v; }));
const zero = form(); zero.cutMinTotal = "0";
assert.strictEqual(api.parseQuoteSettings(zero).settings.cutMinTotal, 0);
assert.strictEqual(api.quoteInputOf({ patternCutYen: "100" }).patternCutYen, 100);
assert.strictEqual(api.quoteInputOf({ patternCutYen: "-1" }).patternCutYen, 0);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", patternCutYen: "0" }), true); // 以前の見積もりは 0 と同じ
assert.strictEqual(same({ sewMin: "30", lotQty: "50", patternCutYen: "100" }), false);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", patternCutYen: "100.0" }, Object.assign({ patternCutYen: 100 }, mq)), true);
assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "40", patternCutYen: "100" }), false);

// 17) 品番ごとの小ロット割増の係数の上書き
const own = api.quoteSettingsFor(S, 25);
assert.notStrictEqual(own, S);
assert.strictEqual(own.lotK, 25);
assert.strictEqual(S.lotK, 40); // 元の設定は変えない
[null, undefined, "25", 91, -1].forEach((v) => assert.strictEqual(api.quoteSettingsFor(S, v), S, "lotK=" + v));
assert.deepStrictEqual([q({ lotQty: 30 }, own).unitPrice, q({ lotQty: 10 }, own).unitPrice], [4450, 9130]);
assert.strictEqual(q({ lotQty: 100 }, own).unitPrice, 2810);
assert.strictEqual(api.lotKOf(undefined), null);
[[null, null], ["", null], [" ", null], ["91", null], ["-1", null], ["abc", null], ["25", 25], ["0", 0], [" 40 ", 40]]
  .forEach(([v, out]) => assert.strictEqual(api.lotKOf({ lotK: v }), out, "lotK=" + v));

const base = { sewMin: "30", lotQty: "50" };
const withK = (lotK) => Object.assign({ lotK }, base);
const with25 = Object.assign({ lotK: 25, settings: S }, mq), noK = Object.assign({ lotK: null, settings: S }, mq);
[["25", true], ["25.0", true], ["", false], [null, false]].forEach(([v, out]) => assert.strictEqual(same(withK(v), with25), out, "lotK=" + v));
[["", true], [null, true], ["25", false]].forEach(([v, out]) => assert.strictEqual(same(withK(v), noK), out, "lotK=" + v));
["", null, undefined].forEach((v) => assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "40", lotK: v }), true));
assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "40", lotK: "25" }), false);

// 18) 倍率の要約
assert.strictEqual(api.lotMulSample(40), "100枚の単価に対する倍率　10枚以下 4.60倍 ・ 30枚 1.93倍 ・ 60枚 1.27倍 ・ 80枚 1.10倍 ・ 100枚以上 1.00倍");
assert.strictEqual(api.lotMulSample(91), "");

// 19) 以前の方式（全体の割増なし・枚数の帯ごとの率）の見積もりは、保存時の値のまま表示する
const legacy = {
  sewMin: 30, lotQty: 50, sew: 1950, lotUp: 292.5, cut: 292.5, cutBase: 195, cutStd: 292.5, cutPctUsed: 15, cutLow: true, patternCut: 0, finish: 97.5, secondaryYen: 0, unitPrice: 2640, lotPcts: [50, 30, 20, 10],
  settings: { yenPerMin: 65, cutPct: 10, finishPct: 5, cutMinTotal: 35000, cutLowPct: 15, lotTiers: [{ maxQty: 10, pct: 50 }, { maxQty: 30, pct: 30 }, { maxQty: 60, pct: 15 }, { maxQty: 99, pct: 10 }] },
};
assert.strictEqual(api.isLegacyLotQuote(legacy), true);
const lv = api.savedQuoteView(legacy);
assert.deepStrictEqual([lv.lotPct, lv.lotUp, lv.unitPrice, lv.markup, lv.legacyLot], [15, 292.5, 2640, undefined, true]);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", lotK: null }, legacy), true);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", lotK: "" }, legacy), true);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", lotK: "25" }, legacy), false);
assert.strictEqual(api.quoteLotText(legacy.settings), "10枚以下50%・30枚以下30%・60枚以下15%・99枚以下10%");
const newStyle = Object.assign({}, legacy, { subtotal: 2340, markup: 468, lotMul: 1.9333, lotUp: 2620.8, lotK: null, lotPcts: undefined, settings: Object.assign({}, S) });
assert.strictEqual(api.isLegacyLotQuote(newStyle), false);
const nv = api.savedQuoteView(newStyle);
assert.deepStrictEqual([nv.lotMul, nv.markup, nv.markupPct, nv.lotPct, nv.legacyLot], [1.9333, 468, 20, undefined, false]);
assert.strictEqual(api.quoteLotText({ markupPct: 20, lotK: 40 }), "全体の割増 20%・小ロット割増の係数 40");
// 未保存の内訳表示には入力と係数を足す
const cv = api.calcQuoteView(c30, { sewMin: 30, lotQty: 30 }, S, "箔");
assert.deepStrictEqual([cv.sewMin, cv.lotQty, cv.yenPerMin, cv.finishPct, cv.markupPct, cv.cutMinTotal, cv.secondaryNote, cv.unitPrice], [30, 30, 65, 5, 20, 35000, "箔", 5430]);

// 20) Opus レビュー（2027-01-02）で足した確認
// 20-1) 係数 0 の一巡（0 は「割増なし」という正当な上書き。空欄と区別する）
assert.strictEqual(api.quoteSettingsFor(S, 0).lotK, 0);
assert.strictEqual(api.quoteSettingsOf({ mqSettings: { quote: { lotK: 0 } } }).lotK, 0);
assert.strictEqual(api.calcMassQuote({ sewMin: 30, lotQty: 10 }, api.quoteSettingsFor(S, 0)).unitPrice, 2810);
const mq0 = { sewMin: 30, lotQty: 50, lotK: 0, lotMul: 1, settings: Object.assign({}, S, { lotK: 0 }) };
assert.strictEqual(api.quoteInputUnchanged(mq0, { sewMin: "30", lotQty: "50", lotK: "0" }), true);
assert.strictEqual(api.quoteInputUnchanged(mq0, { sewMin: "30", lotQty: "50", lotK: "" }), false);
assert.strictEqual(api.quoteInputUnchanged(mq0, { sewMin: "30", lotQty: "50", lotK: null }), false);
// 20-2) 単調増加（丸める前の総額）は係数 0・25・90 でも崩れない（判定額 0）
[0, 25, 40, 90].forEach((k) => {
  const Sk = Object.assign({}, N, { lotK: k });
  let prev = 0;
  for (let qty = 1; qty <= 200; qty++) {
    const total = api.calcMassQuote({ sewMin: 30, lotQty: qty }, Sk).raw * qty;
    assert.ok(total > prev, "k=" + k + " qty=" + qty + " total=" + total + " prev=" + prev);
    prev = total;
  }
});
// 20-3) 10→11 枚・99→100 枚の総額の段差は「1枚分」の範囲に収まる（上にも下にも飛ばない）
[[10, 11], [99, 100]].forEach(([a, b]) => {
  const ra = api.calcMassQuote({ sewMin: 30, lotQty: a }, N).raw, rb = api.calcMassQuote({ sewMin: 30, lotQty: b }, N).raw;
  const step = rb * b - ra * a;
  assert.ok(step > 0 && step <= rb * 1.0000001, a + "→" + b + " step=" + step + " unit=" + rb);
});
// 20-4) 範囲外の上書き値は保存を止める（空欄は通す）
[[undefined, false], [null, false], ["", false], [" ", false], ["25", false], ["0", false], ["90", false], ["91", true], ["-1", true], ["abc", true]]
  .forEach(([v, out]) => assert.strictEqual(api.lotKInvalid({ lotK: v }), out, "lotK=" + v));
assert.strictEqual(api.lotKInvalid(undefined), false);
// 20-5) 以前の方式の見積もりは savedQuoteView に legacyLot が立ち、新方式では立たない
assert.strictEqual(api.savedQuoteView({ sew: 1950, lotUp: 975, lotQty: 10, settings: Object.assign({}, S, { lotTiers: [], lotK: undefined }) }).legacyLot, true);
assert.strictEqual(api.savedQuoteView({ sew: 1950, lotUp: 7020, lotMul: 4.6, lotQty: 10, settings: S }).legacyLot, false);

// 19) Opus レビュー（2027-01-02 改訂）で足した確認
// 19-1) 単調増加（丸める前の総額）は全体の割増 0・200、2次加工・柄合わせありでも崩れない（判定額 0）
[[0, 0, 0], [200, 0, 0], [20, 500, 300], [200, 500, 300]].forEach(([m, sec, pat]) => {
  const Sm = Object.assign({}, N, { markupPct: m });
  let prev = 0;
  for (let qty = 1; qty <= 200; qty++) {
    const total = api.calcMassQuote({ sewMin: 30, lotQty: qty, secondaryYen: sec, patternCutYen: pat }, Sm).raw * qty;
    assert.ok(total > prev, "markup=" + m + " qty=" + qty);
    prev = total;
  }
});
// 19-2) 上限ちょうどの値は通る
assert.strictEqual(api.quoteSettingsOf({ mqSettings: { quote: { markupPct: 200, lotK: 90 } } }).markupPct, 200);
assert.strictEqual(api.quoteSettingsOf({ mqSettings: { quote: { markupPct: 200, lotK: 90 } } }).lotK, 90);
{ const f = form(); f.markupPct = "200"; f.lotK = "90"; assert.deepStrictEqual([api.parseQuoteSettings(f).settings.markupPct, api.parseQuoteSettings(f).settings.lotK], [200, 90]); }
// 19-3) 係数の無い古い見積もり・lotMul の無い見積もりでも表示用の値が作れる（落ちない）
{
  const v = api.savedQuoteView({ sewMin: 30, lotQty: 50, sew: 1950, lotUp: 292.5, cut: 292.5, finish: 97.5, unitPrice: 2640 });
  assert.deepStrictEqual([v.legacyLot, v.lotPct, v.cutStd, v.markup, v.yenPerMin], [true, 15, 292.5, undefined, undefined]);
  assert.strictEqual(api.quoteCoefText(undefined), "");
  assert.strictEqual(api.quoteLotText(undefined), "");
  assert.strictEqual(api.quoteCoefText({}), "");
}

console.log("massQuote: OK");
