// 量産見積もり（段取り費方式のロット割増・10円切り上げ・係数の読み書き）の単体テスト。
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

// LOT_ で始まる定数（1行で書いてある）は関数より前に置く
const consts = (src.match(/^const LOT_[A-Z_]+ = .*;.*$/gm) || []).join("\n");
const names = ["lotUpPct", "isLotK", "lotKOf", "lotKInvalid", "roundUp10", "quoteInputOf", "quoteInputUnchanged", "quoteUntouched", "calcMassQuote", "lotPriceTable", "quoteSettingsOf", "quoteSettingsFor", "parseQuoteSettings", "massPartNoOf", "isLegacyLotQuote", "lotMultiplierText", "savedQuoteView", "quoteLotText"];
const api = new Function(defaults + "\n" + consts + "\n" + names.map(extractFn).join("\n") +
  "\nreturn { QUOTE_DEFAULTS, LOT_SAMPLE_MAX, " + names.join(", ") + " };")();

const S = api.quoteSettingsOf({});
const calc = (sewMin, lotQty, secondaryYen) => api.calcMassQuote({ sewMin, lotQty, secondaryYen: secondaryYen || 0 }, S);

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, (msg || "") + " " + a + " != " + b);

// 1) 想定枚数ごとの割増率と単価（係数40・縫製30分）
[[5, 360, 9360], [10, 360, 9360], [11, 40 * (1 / 11 - 1 / 100) * 100, 8660], [30, 40 * (1 / 30 - 1 / 100) * 100, 4160], [50, 40, 3120], [60, 40 * (1 / 60 - 1 / 100) * 100, 2860], [80, 10, 2540], [99, 40 * (1 / 99 - 1 / 100) * 100, 2350], [100, 0, 2340], [150, 0, 2340]]
  .forEach(([qty, pct, price]) => {
    near(api.lotUpPct(qty, S.lotK), pct, "qty=" + qty);
    assert.strictEqual(calc(30, qty).unitPrice, price, "qty=" + qty);
  });
[0, -5, "", undefined, NaN].forEach((v) => assert.strictEqual(api.lotUpPct(v, 40), 0, "qty=" + v));
assert.strictEqual(api.lotUpPct(50, null), 0);

// 判定額を0にすると、丸める前の総額は枚数とともに必ず増える（逆転しない）
const N = Object.assign({}, S, { cutMinTotal: 0 });
const total = (qty) => api.calcMassQuote({ sewMin: 30, secondaryYen: 0, lotQty: qty }, N).raw * qty;
for (let n = 2; n <= 120; n++) assert.ok(total(n) > total(n - 1), "逆転 qty=" + n);
// 境目がつながっている（10枚以下は10枚の率、100枚以上は0%）
assert.strictEqual(api.lotUpPct(5, 40), api.lotUpPct(10, 40));
assert.strictEqual(api.lotUpPct(api.LOT_SAMPLE_MAX, 40), api.lotUpPct(10, 40));
assert.strictEqual(api.lotUpPct(100, 40), 0);
assert.strictEqual(api.lotUpPct(150, 40), 0);
assert.ok(total(99) < total(100));
assert.ok(total(10) < total(11));

// 2) 10円切り上げ
[[2541, 2550], [2540, 2540], [2540.01, 2550], [2540.0000001, 2540], [2242.5, 2250], [1, 10], [0, 0], [-30, 0], [NaN, 0]]
  .forEach(([yen, out]) => assert.strictEqual(api.roundUp10(yen), out, "yen=" + yen));

// 3) 検算（係数は既定値）
// 縫製1950 + 割増780（40%） + 裁断15% 292.5 + 仕上げ97.5 = 3120（裁断合計 195×50=9750 < 35000）
const c50 = calc(30, 50);
near(c50.lotPct, 40);
near(c50.lotUp, 780);
near(c50.raw, 3120);
assert.deepStrictEqual([c50.sew, c50.cut, c50.cutBase, c50.cutStd, c50.cutPctUsed, c50.patternCut, c50.cutLow, c50.cutTotal, c50.finish, c50.secondary, c50.unitPrice, c50.noLot], [1950, 292.5, 195, 292.5, 15, 0, true, 9750, 97.5, 0, 3120, false]);
assert.strictEqual(calc(30, 100).unitPrice, 2340); // 割増0: 1950+292.5+97.5 = 2340（裁断合計 19500 < 35000）
assert.strictEqual(calc(30, 10).unitPrice, 9360); // 1950+7020+292.5+97.5 = 9360
const sec = calc(30, 50, 300);
near(sec.lotUp, 780); // 2次加工には割増を掛けない
near(sec.raw, 3420); // 3120 + 300
assert.strictEqual(sec.unitPrice, 3420);

// 4) 枚数未入力・0・負は割増なし
["", 0, -1, undefined].forEach((q) => {
  const r = calc(30, q);
  assert.strictEqual(r.noLot, true);
  assert.strictEqual(r.lotUp, 0);
  assert.strictEqual(r.unitPrice, 2250);
});

// 5) 縫製時間
[0, 0.5, -1, NaN, "", "30", undefined, null].forEach((m) => assert.strictEqual(calc(m, 50), null, "sewMin=" + m));
assert.strictEqual(api.calcMassQuote(null, S), null);
assert.strictEqual(calc(29.5, 50).sew, 1917.5);
assert.strictEqual(calc(29.5, 50).unitPrice, 3070); // 1917.5+767+裁断15% 287.625+95.875 = 3068

// 6) ロット別単価表
const table = api.lotPriceTable({ sewMin: 30, secondaryYen: 0, lotQty: 50 }, S);
assert.deepStrictEqual(table.map((r) => r.label), ["10枚以下", "30枚", "60枚", "80枚", "100枚以上"]);
assert.deepStrictEqual(table.map((r) => r.qty), [10, 30, 60, 80, 100]);
assert.deepStrictEqual(table.map((r) => r.unitPrice), [9360, 4160, 2860, 2540, 2340]);
assert.deepStrictEqual(api.lotPriceTable({ sewMin: 0 }, S), []);

// 7) 係数の読み出し
assert.deepStrictEqual(S, api.QUOTE_DEFAULTS);
assert.deepStrictEqual(api.quoteSettingsOf(undefined), api.QUOTE_DEFAULTS);
assert.notStrictEqual(S, api.QUOTE_DEFAULTS); // 写しを返す
const merged = api.quoteSettingsOf({ mqSettings: { quote: { yenPerMin: 70, cutPct: 0, lotK: 25 } } });
assert.strictEqual(merged.yenPerMin, 70);
assert.strictEqual(merged.cutPct, 0);
assert.strictEqual(merged.finishPct, 5);
assert.strictEqual(merged.lotK, 25);
[91, -1, "40", NaN].forEach((v) => assert.strictEqual(api.quoteSettingsOf({ mqSettings: { quote: { lotK: v } } }).lotK, 40, "lotK=" + v));
const broken = api.quoteSettingsOf({ mqSettings: { quote: { yenPerMin: 0, cutPct: "12", finishPct: NaN, lotTiers: [{ maxQty: 5, pct: 1 }] } } });
assert.deepStrictEqual(broken, api.QUOTE_DEFAULTS); // 以前の lotTiers は読まない

// 8) 設定画面の入力の検証
const form = () => ({ yenPerMin: "70", cutPct: "10", finishPct: "5", cutMinTotal: "35000", cutLowPct: "15", lotK: "40" });
assert.deepStrictEqual(api.parseQuoteSettings(form()).settings, { yenPerMin: 70, cutPct: 10, finishPct: 5, cutMinTotal: 35000, cutLowPct: 15, lotK: 40 });
const bad = (mut) => { const f = form(); mut(f); const r = api.parseQuoteSettings(f); assert.ok(r.error && !r.settings, JSON.stringify(f)); };
["91", "-1", "", "abc", undefined].forEach((v) => {
  const f = form(); f.lotK = v;
  assert.deepStrictEqual(api.parseQuoteSettings(f), { error: "小ロット割増の係数は0〜90で入力してください" }, "lotK=" + v);
});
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
assert.strictEqual(calc(30, 50, "300").unitPrice, 3420);
near(calc(30, 50, "300").raw, 3420);
assert.strictEqual(calc(30, 50, -300).secondary, 0);
assert.strictEqual(calc(30, 50, -300).unitPrice, 3120);
near(calc(30, 10.5).lotPct, 40 * (1 / 10.5 - 1 / 100) * 100);
assert.ok(calc(30, 99.5).lotPct > 0);
assert.strictEqual(api.roundUp10(2535.0000001), 2540);

// 13) 2次加工ありの単価表
assert.deepStrictEqual(api.lotPriceTable({ sewMin: 30, secondaryYen: 300, lotQty: 0 }, S).map((r) => r.unitPrice), [9660, 4460, 3160, 2840, 2640]);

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
// 30分・50枚: 1950+割増780+裁断15% 292.5+仕上げ97.5 = 3120（裁断合計 9,750 < 35,000）
assert.deepStrictEqual([q({}).unitPrice, q({}).cutPctUsed], [3120, 15]);
near(q({}).raw, 3120);
// 30分・100枚: 1950+0+292.5+97.5 = 2340（裁断合計 19,500 < 35,000）
assert.deepStrictEqual([q({ lotQty: 100 }).raw, q({ lotQty: 100 }).unitPrice, q({ lotQty: 100 }).cutLow], [2340, 2340, true]);
// 30分・50枚・柄合わせ100円: 3120+100 = 3220（上乗せに割増は掛けない）
near(q({ patternCutYen: 100 }).raw, 3220);
assert.strictEqual(q({ patternCutYen: 100 }).unitPrice, 3220);
assert.strictEqual(q({ patternCutYen: 100 }).cut, 392.5);   // 292.5 + 100
assert.strictEqual(q({ patternCutYen: -100 }).patternCut, 0);
// 300分・50枚: 裁断合計 1950×50 = 97,500 ≥ 35,000 → 裁断10%。19500+7800+1950+975 = 30225
const big = q({ sewMin: 300 });
assert.deepStrictEqual([big.cutLow, big.cutPctUsed, big.cutStd, big.unitPrice], [false, 10, 1950, 30230]);
near(big.raw, 30225);
// 30分・枚数未入力: 裁断10%。1950+195+97.5 = 2242.5
const none = q({ lotQty: 0 });
assert.deepStrictEqual([none.cutLow, none.cutPctUsed, none.cutStd, none.unitPrice], [false, 10, 195, 2250]);
const at = (min) => q({}, Object.assign({}, S, { cutMinTotal: min }));
assert.strictEqual(at(9750).cutLow, false);                 // ちょうどは「下回る」ではない
assert.strictEqual(at(9751).cutLow, true);
assert.deepStrictEqual([at(0).cutLow, at(0).unitPrice], [false, 3030]); // 0 は判定しない: 3022.5
// 裁断賃の判定の境目（縫製30分）: 180枚は裁断10%、179枚は15%
assert.deepStrictEqual([q({ lotQty: 180 }).cutPctUsed, q({ lotQty: 179 }).cutPctUsed], [10, 15]);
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
assert.deepStrictEqual([q({ lotQty: 30 }, own).unitPrice, q({ lotQty: 10 }, own).unitPrice], [3480, 6730]);
assert.strictEqual(q({ lotQty: 100 }, own).unitPrice, 2340);
assert.strictEqual(api.lotKOf(undefined), null);
[[null, null], ["", null], [" ", null], ["91", null], ["-1", null], ["abc", null], ["25", 25], ["0", 0], [" 40 ", 40]]
  .forEach(([v, out]) => assert.strictEqual(api.lotKOf({ lotK: v }), out, "lotK=" + v));

const base = { sewMin: "30", lotQty: "50" };
const withK = (lotK) => Object.assign({ lotK }, base);
const with25 = Object.assign({ lotK: 25 }, mq), noK = Object.assign({ lotK: null }, mq);
[["25", true], ["25.0", true], ["", false], [null, false]].forEach(([v, out]) => assert.strictEqual(same(withK(v), with25), out, "lotK=" + v));
[["", true], [null, true], ["25", false]].forEach(([v, out]) => assert.strictEqual(same(withK(v), noK), out, "lotK=" + v));
["", null, undefined].forEach((v) => assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "40", lotK: v }), true));
assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "40", lotK: "25" }), false);

// 18) 倍率の要約
assert.strictEqual(api.lotMultiplierText(40), "縫製料金の倍率　10枚以下 4.60倍 ・ 30枚 1.93倍 ・ 60枚 1.27倍 ・ 80枚 1.10倍 ・ 100枚以上 1.00倍");
assert.strictEqual(api.lotMultiplierText(91), "");

// 19) 以前の方式（枚数の帯ごとの率）の見積もりは、保存時の値のまま表示する
const legacy = {
  sewMin: 30, lotQty: 50, sew: 1950, lotUp: 292.5, cut: 292.5, cutBase: 195, cutStd: 292.5, cutPctUsed: 15, cutLow: true, patternCut: 0, finish: 97.5, secondaryYen: 0, unitPrice: 2640, lotPcts: [50, 30, 20, 10],
  settings: { yenPerMin: 65, cutPct: 10, finishPct: 5, cutMinTotal: 35000, cutLowPct: 15, lotTiers: [{ maxQty: 10, pct: 50 }, { maxQty: 30, pct: 30 }, { maxQty: 60, pct: 15 }, { maxQty: 99, pct: 10 }] },
};
assert.strictEqual(api.isLegacyLotQuote(legacy), true);
const lv = api.savedQuoteView(legacy);
assert.deepStrictEqual([lv.lotPct, lv.lotUp, lv.unitPrice, lv.legacyLot], [15, 292.5, 2640, true]);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", lotK: null }, legacy), true);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", lotK: "" }, legacy), true);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", lotK: "25" }, legacy), false);
assert.strictEqual(api.quoteLotText(legacy.settings), "10枚以下50%・30枚以下30%・60枚以下15%・99枚以下10%");
const newStyle = Object.assign({}, legacy, { lotPct: 40, lotK: null, lotPcts: undefined, settings: Object.assign({}, S) });
assert.strictEqual(api.isLegacyLotQuote(newStyle), false);
assert.deepStrictEqual([api.savedQuoteView(newStyle).lotPct, api.savedQuoteView(newStyle).legacyLot], [40, false]);
assert.strictEqual(api.quoteLotText({ lotK: 40 }), "小ロット割増の係数 40");

// 18) Opus レビュー（2027-01-02）で足した確認
// 18-1) 係数 0 の一巡（0 は「割増なし」という正当な上書き。空欄と区別する）
assert.strictEqual(api.quoteSettingsFor(S, 0).lotK, 0);
assert.strictEqual(api.quoteSettingsOf({ mqSettings: { quote: { lotK: 0 } } }).lotK, 0);
assert.strictEqual(api.calcMassQuote({ sewMin: 30, lotQty: 10 }, api.quoteSettingsFor(S, 0)).unitPrice, 2340);
const mq0 = { sewMin: 30, lotQty: 50, lotK: 0, lotPct: 0, settings: Object.assign({}, S, { lotK: 0 }) };
assert.strictEqual(api.quoteInputUnchanged(mq0, { sewMin: "30", lotQty: "50", lotK: "0" }), true);
assert.strictEqual(api.quoteInputUnchanged(mq0, { sewMin: "30", lotQty: "50", lotK: "" }), false);
assert.strictEqual(api.quoteInputUnchanged(mq0, { sewMin: "30", lotQty: "50", lotK: null }), false);
// 18-2) 単調増加（丸める前の総額）は係数 0・25・90 でも崩れない（判定額 0）
[0, 25, 40, 90].forEach((k) => {
  const Sk = Object.assign({}, N, { lotK: k });
  let prev = 0;
  for (let qty = 1; qty <= 200; qty++) {
    const total = api.calcMassQuote({ sewMin: 30, lotQty: qty }, Sk).raw * qty;
    assert.ok(total > prev, "k=" + k + " qty=" + qty + " total=" + total + " prev=" + prev);
    prev = total;
  }
});
// 18-3) 10→11 枚・99→100 枚の総額の段差は「1枚分」の範囲に収まる（上にも下にも飛ばない）
[[10, 11], [99, 100]].forEach(([a, b]) => {
  const ra = api.calcMassQuote({ sewMin: 30, lotQty: a }, N).raw, rb = api.calcMassQuote({ sewMin: 30, lotQty: b }, N).raw;
  const step = rb * b - ra * a;
  assert.ok(step > 0 && step <= rb * 1.0000001, a + "→" + b + " step=" + step + " unit=" + rb);
});
// 18-4) 範囲外の上書き値は保存を止める（空欄は通す）
[[undefined, false], [null, false], ["", false], [" ", false], ["25", false], ["0", false], ["90", false], ["91", true], ["-1", true], ["abc", true]]
  .forEach(([v, out]) => assert.strictEqual(api.lotKInvalid({ lotK: v }), out, "lotK=" + v));
assert.strictEqual(api.lotKInvalid(undefined), false);
// 18-5) 以前の方式の見積もりは savedQuoteView に legacyLot が立ち、新方式では立たない
assert.strictEqual(api.savedQuoteView({ sew: 1950, lotUp: 975, lotQty: 10, settings: Object.assign({}, S, { lotTiers: [], lotK: undefined }) }).legacyLot, true);
assert.strictEqual(api.savedQuoteView({ sew: 1950, lotUp: 7020, lotPct: 360, lotQty: 10, settings: S }).legacyLot, false);

console.log("massQuote: OK");
