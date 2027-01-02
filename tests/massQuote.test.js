// 量産見積もり（全体の割増・段方式のロット割増・10円切り上げ・係数の読み書き）の単体テスト。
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
const names = ["lotStepOf", "lotMulOf", "lotStepLabel", "lotTableRows", "isLotStepPct", "lotStepPctOf", "lotStepPctInvalid", "isMarkupPct", "roundUp10", "quoteInputOf", "quoteInputUnchanged", "quoteUntouched", "calcMassQuote", "lotPriceTable", "quoteSettingsOf", "quoteSettingsFor", "parseQuoteSettings", "massPartNoOf", "isLegacyLotQuote", "lotMulSample", "savedQuoteView", "calcQuoteView", "quoteCoefText", "quoteLotText"];
const api = new Function(defaults + "\n" + consts + "\n" + names.map(extractFn).join("\n") +
  "\nreturn { QUOTE_DEFAULTS, " + names.join(", ") + " };")();

const S = api.quoteSettingsOf({});
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, (msg || "") + " " + a + " != " + b);
// 縫製30分・サンプル代12,000円を基本の入力にする
const q = (extra, settings) => api.calcMassQuote(Object.assign({ sewMin: 30, secondaryYen: 0, lotQty: 50, samplePrice: 12000 }, extra), settings || S);
const priceAt = (qty, settings) => q({ lotQty: qty }, settings).unitPrice;

// 1) 段の判定と倍率
[[100, 0], [99, 1], [61, 1], [60, 2], [31, 2], [30, 3], [11, 3], [10, null], [1, null], [0, 0], [NaN, 0], [150, 0], [10.5, 3], [-1, 0], ["", 0], [undefined, 0]]
  .forEach(([qty, step]) => assert.strictEqual(api.lotStepOf(qty), step, "qty=" + qty));
[[100, 1], [150, 1], [99, 1.25], [61, 1.25], [60, 1.5625], [31, 1.5625], [30, 1.953125], [11, 1.953125], [0, 1], [NaN, 1]]
  .forEach(([qty, mul]) => near(api.lotMulOf(qty, 25), mul, "qty=" + qty));
assert.strictEqual(api.lotMulOf(10, 25), null);
assert.strictEqual(api.lotMulOf(30, null), 1);
near(api.lotMulOf(30, "25"), 1.953125);
assert.deepStrictEqual([0, 1, 2, 3].map(api.lotStepLabel), ["100枚以上", "61〜99枚", "31〜60枚", "11〜30枚"]);
assert.deepStrictEqual(api.lotTableRows(), [
  { label: "10枚以下", qty: null, sample: true }, { label: "11〜30枚", qty: 30 }, { label: "31〜60枚", qty: 60 }, { label: "61〜99枚", qty: 99 }, { label: "100枚以上", qty: 100 },
]);

// 2) 10円切り上げ
[[2541, 2550], [2540, 2540], [2540.01, 2550], [2540.0000001, 2540], [2242.5, 2250], [1, 10], [0, 0], [-30, 0], [NaN, 0], [2535.0000001, 2540]]
  .forEach(([yen, out]) => assert.strictEqual(api.roundUp10(yen), out, "yen=" + yen));

// 3) 想定枚数ごとの単価（受け入れテスト §7-1）
[[1, 12000], [5, 12000], [10, 12000], [11, 5490], [30, 5490], [31, 4390], [60, 4390], [61, 3510], [99, 3510], [100, 2810], [150, 2810]]
  .forEach(([qty, price]) => assert.strictEqual(priceAt(qty), price, "qty=" + qty));
[1, 5, 10].forEach((n) => {
  const r = q({ lotQty: n });
  assert.deepStrictEqual([r.bySample, r.raw, r.lotStep, r.lotMul, r.lotUp, r.needSamplePrice, r.noLot], [true, 12000, null, null, 0, false, false]);
});
assert.strictEqual(q({ lotQty: 5, samplePrice: 12345 }).unitPrice, 12345); // サンプル代は丸めない

// 4) 30枚の内訳（§7-4）
const c30 = q({ lotQty: 30 });
assert.deepStrictEqual([c30.sew, c30.cutBase, c30.cutStd, c30.cut, c30.cutPctUsed, c30.cutLow, c30.cutTotal, c30.patternCut, c30.finish, c30.subtotal, c30.markup, c30.lotStep, c30.lotMul, c30.secondary, c30.unitPrice, c30.noLot, c30.bySample, c30.samplePrice, c30.needSamplePrice],
  [1950, 195, 292.5, 292.5, 15, true, 5850, 0, 97.5, 2340, 468, 3, 1.953125, 0, 5490, false, false, 0, false]);
near(c30.lotUp, 2676.375);
near(c30.raw, 5484.375);

// 5) 2次加工・柄合わせは割増なしでそのまま足す。10枚以下には足さない
const ex = { secondaryYen: 500, patternCutYen: 300 };
const sec = q(Object.assign({ lotQty: 30 }, ex));
near(sec.raw, 6284.375);
assert.deepStrictEqual([sec.unitPrice, sec.subtotal], [6290, 2340]);
near(sec.lotUp, 2676.375);
assert.strictEqual(q(Object.assign({ lotQty: 10 }, ex)).unitPrice, 12000);
assert.strictEqual(q({ secondaryYen: -300 }).secondary, 0);
assert.strictEqual(q({ patternCutYen: -100 }).patternCut, 0);
assert.strictEqual(q({ lotQty: 100, patternCutYen: 100 }).cut, 392.5); // 292.5 + 100

// 6) サンプル代が無い10枚以下は単価が出ない。11枚以上はサンプル代に関係ない
["", 0, undefined, -5].forEach((v) => {
  const r = q({ lotQty: 5, samplePrice: v });
  assert.deepStrictEqual([r.unitPrice, r.raw, r.needSamplePrice, r.bySample, r.samplePrice], [null, null, true, true, 0], "samplePrice=" + v);
});
assert.strictEqual(q({ lotQty: 30, samplePrice: 0 }).unitPrice, 5490);
assert.strictEqual(q({ lotQty: 30, samplePrice: 15000 }).unitPrice, 5490);
assert.strictEqual(q({ lotQty: 10, samplePrice: 15000 }).unitPrice, 15000);

// 7) 枚数未入力・0・負は小ロット割増なし（全体の割増は掛かる）
["", 0, -1, undefined].forEach((n) => {
  const r = q({ lotQty: n });
  assert.deepStrictEqual([r.noLot, r.cutPctUsed, r.lotStep, r.lotMul, r.lotUp, r.unitPrice, r.bySample], [true, 10, 0, 1, 0, 2700, false]);
  near(r.markup, 448.5);
});

// 8) 縫製時間
[0, 0.5, -1, NaN, "", "30", undefined, null].forEach((m) => assert.strictEqual(q({ sewMin: m }), null, "sewMin=" + m));
assert.strictEqual(api.calcMassQuote(null, S), null);
assert.strictEqual(q({ sewMin: 29.5 }).sew, 1917.5);

// 9) 段ごとの割増・全体の割増を変える（§7-8・9）
const s20 = Object.assign({}, S, { lotStepPct: 20 }), m0 = Object.assign({}, S, { markupPct: 0 });
assert.deepStrictEqual([99, 60, 30].map((n) => priceAt(n, s20)), [3370, 4050, 4860]);
assert.deepStrictEqual([100, 30].map((n) => priceAt(n, m0)), [2340, 4580]);

// 10) 裁断賃の判定
assert.deepStrictEqual([180, 179].map((n) => q({ lotQty: n }).cutPctUsed), [10, 15]);
assert.deepStrictEqual([180, 179].map((n) => priceAt(n)), [2700, 2810]);
const at = (min) => q({}, Object.assign({}, S, { cutMinTotal: min }));
assert.strictEqual(at(9750).cutLow, false); // ちょうどは「下回る」ではない
assert.strictEqual(at(9751).cutLow, true);
assert.strictEqual(at(0).cutLow, false);    // 0 は判定しない
const big = q({ sewMin: 300 });
assert.deepStrictEqual([big.cutLow, big.cutPctUsed, big.cutStd], [false, 10, 1950]);

// 11) ロット別単価表
const tIn = { sewMin: 30, secondaryYen: 0, lotQty: 50, samplePrice: 12000 };
const table = api.lotPriceTable(tIn, S);
assert.deepStrictEqual(table.map((r) => r.label), ["10枚以下", "11〜30枚", "31〜60枚", "61〜99枚", "100枚以上"]);
assert.deepStrictEqual(table.map((r) => r.unitPrice), [12000, 5490, 4390, 3510, 2810]);
const noPrice = api.lotPriceTable(Object.assign({}, tIn, { samplePrice: 0 }), S);
assert.deepStrictEqual([noPrice[0].unitPrice, noPrice[0].sample, noPrice[1].unitPrice], [null, true, 5490]);
assert.deepStrictEqual(api.lotPriceTable({ sewMin: 0 }, S), []);

// 12) 係数の読み出し
assert.deepStrictEqual(S, api.QUOTE_DEFAULTS);
assert.deepStrictEqual(api.quoteSettingsOf(undefined), api.QUOTE_DEFAULTS);
assert.notStrictEqual(S, api.QUOTE_DEFAULTS); // 写しを返す
const saved = (quote) => api.quoteSettingsOf({ mqSettings: { quote: quote } });
const merged = saved({ yenPerMin: 70, cutPct: 0, lotStepPct: 20 });
assert.deepStrictEqual([merged.markupPct, merged.yenPerMin, merged.cutPct, merged.finishPct, merged.lotStepPct], [20, 70, 0, 5, 20]);
[0, 100].forEach((v) => assert.strictEqual(saved({ lotStepPct: v }).lotStepPct, v));
[101, -1, "25", NaN].forEach((v) => assert.strictEqual(saved({ lotStepPct: v }).lotStepPct, 25, "lotStepPct=" + v));
[0, 200].forEach((v) => assert.strictEqual(saved({ markupPct: v }).markupPct, v));
[201, -1, "20", NaN].forEach((v) => assert.strictEqual(saved({ markupPct: v }).markupPct, 20, "markupPct=" + v));
// 以前の lotTiers・lotK は読まない
assert.deepStrictEqual(saved({ yenPerMin: 0, cutPct: "12", finishPct: NaN, lotTiers: [{ maxQty: 5, pct: 1 }], lotK: 10 }), api.QUOTE_DEFAULTS);
assert.strictEqual(saved({ cutLowPct: 20 }).cutLowPct, 20);
[-1, "15", NaN].forEach((v) => assert.strictEqual(saved({ cutLowPct: v }).cutLowPct, 15, "cutLowPct=" + v));
assert.strictEqual(saved({ cutMinTotal: 0 }).cutMinTotal, 0);
[-1, "100", NaN].forEach((v) => assert.strictEqual(saved({ cutMinTotal: v }).cutMinTotal, 35000, "cutMinTotal=" + v));

// 13) 設定画面の入力の検証
const form = (patch) => Object.assign({ yenPerMin: "70", cutPct: "10", finishPct: "5", cutMinTotal: "35000", cutLowPct: "15", markupPct: "20", lotStepPct: "25" }, patch);
assert.deepStrictEqual(api.parseQuoteSettings(form()).settings, { yenPerMin: 70, cutPct: 10, finishPct: 5, cutMinTotal: 35000, cutLowPct: 15, markupPct: 20, lotStepPct: 25 });
["101", "-1", "", "abc", undefined].forEach((v) => assert.deepStrictEqual(api.parseQuoteSettings(form({ lotStepPct: v })), { error: "段ごとの割増は0〜100%で入力してください" }, "lotStepPct=" + v));
["201", "-1", "", "abc", undefined].forEach((v) => assert.deepStrictEqual(api.parseQuoteSettings(form({ markupPct: v })), { error: "全体の割増は0〜200%で入力してください" }, "markupPct=" + v));
assert.strictEqual(api.parseQuoteSettings(form({ markupPct: "0" })).settings.markupPct, 0);
assert.strictEqual(api.parseQuoteSettings(form({ markupPct: "200" })).settings.markupPct, 200);
assert.strictEqual(api.parseQuoteSettings(form({ lotStepPct: "100" })).settings.lotStepPct, 100);
assert.strictEqual(api.parseQuoteSettings(form({ cutMinTotal: "0" })).settings.cutMinTotal, 0);
const spaced = api.parseQuoteSettings(form({ yenPerMin: " 70 ", lotStepPct: " 25 " })).settings;
assert.deepStrictEqual([spaced.yenPerMin, spaced.lotStepPct], [70, 25]);
const bad = (patch) => { const r = api.parseQuoteSettings(form(patch)); assert.ok(r.error && !r.settings, JSON.stringify(patch)); };
[{ yenPerMin: "0.5" }, { yenPerMin: "" }, { cutPct: "abc" }, { finishPct: "300" }].forEach(bad);
["-1", "", "201"].forEach((v) => bad({ cutLowPct: v }));
["-1", "1.5", "", "abc"].forEach((v) => bad({ cutMinTotal: v }));
assert.ok(api.parseQuoteSettings(null).error);

// 14) 品番ごとの段ごとの割増の上書き
const own = api.quoteSettingsFor(S, 20);
assert.notStrictEqual(own, S);
assert.deepStrictEqual([own.lotStepPct, S.lotStepPct, api.quoteSettingsFor(S, 0).lotStepPct], [20, 25, 0]);
[null, undefined, "20", 101, -1].forEach((v) => assert.strictEqual(api.quoteSettingsFor(S, v), S, "lotStepPct=" + v));
assert.strictEqual(priceAt(30, own), 4860);
[[undefined, null, false], [null, null, false], ["", null, false], [" ", null, false], ["25", 25, false], ["0", 0, false], [" 40 ", 40, false], ["100", 100, false], ["101", null, true], ["-1", null, true], ["abc", null, true]]
  .forEach(([v, out, invalid]) => {
    assert.strictEqual(api.lotStepPctOf({ lotStepPct: v }), out, "of " + v);
    assert.strictEqual(api.lotStepPctInvalid({ lotStepPct: v }), invalid, "invalid " + v);
  });
assert.strictEqual(api.lotStepPctOf(undefined), null);
assert.strictEqual(api.lotStepPctInvalid(undefined), false);

// 15) 入力の数値化
assert.deepStrictEqual(api.quoteInputOf({ sewMin: "30.0", secondaryYen: "-5", secondaryNote: " 刺しゅう ", lotQty: "0" }, "12000"), { sewMin: 30, secondaryYen: 0, secondaryNote: "刺しゅう", lotQty: 0, patternCutYen: 0, samplePrice: 12000 });
assert.deepStrictEqual(api.quoteInputOf(undefined), { sewMin: 0, secondaryYen: 0, secondaryNote: "", lotQty: 0, patternCutYen: 0, samplePrice: 0 });
assert.strictEqual(api.quoteInputOf({}, "-5").samplePrice, 0);
assert.strictEqual(api.quoteInputOf({ patternCutYen: "100" }).patternCutYen, 100);
assert.strictEqual(api.quoteInputOf({ patternCutYen: "-1" }).patternCutYen, 0);

// 16) 保存済みの入力との比較
const mq = { sewMin: 30, secondaryYen: 0, secondaryNote: "", lotQty: 50 };
const same = (f, m, price) => api.quoteInputUnchanged(m === undefined ? mq : m, f, price);
assert.strictEqual(same({ sewMin: "30", secondaryYen: "", secondaryNote: "", lotQty: "50" }), true);
assert.strictEqual(same({ sewMin: "30.0", lotQty: "50" }), true);
assert.strictEqual(same({ sewMin: "30", secondaryYen: "0", secondaryNote: "  ", lotQty: "50", patternCutYen: "0" }), true);
assert.strictEqual(same({ sewMin: "30", secondaryNote: " プリーツ " }, { sewMin: "30", secondaryNote: "プリーツ" }), true);
assert.strictEqual(same({ sewMin: "31", lotQty: "50" }), false);
assert.strictEqual(same({ sewMin: "30", lotQty: "" }), false);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", secondaryNote: "箔" }), false);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", patternCutYen: "100" }), false);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", patternCutYen: "100.0" }, Object.assign({ patternCutYen: 100 }, mq)), true);
assert.strictEqual(same({ sewMin: "30", lotQty: "50" }, null), false);
assert.strictEqual(api.quoteInputUnchanged(undefined, {}), false);
// サンプル代は10枚以下の見積もりのときだけ見る
const q30 = { sewMin: 30, lotQty: 30, bySample: false, samplePrice: 0, lotStepPct: null, settings: S };
const q5 = { sewMin: 30, lotQty: 5, bySample: true, samplePrice: 12000, lotStepPct: null, settings: S };
["12000", "15000", ""].forEach((v) => assert.strictEqual(same({ sewMin: "30", lotQty: "30" }, q30, v), true, "price=" + v));
assert.strictEqual(same({ sewMin: "30", lotQty: "5" }, q5, "12000"), true);
assert.strictEqual(same({ sewMin: "30", lotQty: "5" }, q5, 12000), true);
assert.strictEqual(same({ sewMin: "30", lotQty: "5" }, q5, "15000"), false);
assert.strictEqual(same({ sewMin: "30", lotQty: "5" }, q5, ""), false);
// 段ごとの割増の上書き
const base = { sewMin: "30", lotQty: "50" };
const withP = (lotStepPct) => Object.assign({ lotStepPct }, base);
const with20 = Object.assign({ lotStepPct: 20, settings: S }, mq), noP = Object.assign({ lotStepPct: null, settings: S }, mq);
[["20", true], ["20.0", true], ["", false], [null, false]].forEach(([v, out]) => assert.strictEqual(same(withP(v), with20), out, "lotStepPct=" + v));
[["", true], [null, true], ["20", false]].forEach(([v, out]) => assert.strictEqual(same(withP(v), noP), out, "lotStepPct=" + v));
const with0 = Object.assign({ lotStepPct: 0, settings: S }, mq); // 0% は空欄と区別する
assert.strictEqual(same(withP("0"), with0), true);
assert.strictEqual(same(withP(""), with0), false);

// 17) 見積もりの無いサンプルの初期値のままか
assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "40", secondaryYen: "", secondaryNote: "", lotQty: "" }), true);
assert.strictEqual(api.quoteUntouched(null, { sewMin: "" }), true);
assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "41" }), false);
assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "40", lotQty: "10" }), false);
assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "40", patternCutYen: "100" }), false);
["", null, undefined].forEach((v) => assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "40", lotStepPct: v }), true));
assert.strictEqual(api.quoteUntouched({ massEstMin: 40 }, { sewMin: "40", lotStepPct: "20" }), false);

// 18) 量産品番: 空・空白のみはサンプル品番、指定があればその品番
assert.strictEqual(api.massPartNoOf({ partNo: "26AW-001", massPartNo: null }), "26AW-001");
assert.strictEqual(api.massPartNoOf({ partNo: "26AW-001", massPartNo: "  " }), "26AW-001");
assert.strictEqual(api.massPartNoOf({ partNo: "26AW-001", massPartNo: " 26AW-001M " }), "26AW-001M");

// 19) 以前の方式の見積もりは、保存時の値のまま表示する
const legacy = {
  sewMin: 30, lotQty: 50, sew: 1950, lotUp: 292.5, cut: 292.5, cutBase: 195, cutStd: 292.5, cutPctUsed: 15, cutLow: true, patternCut: 0, finish: 97.5, secondaryYen: 0, unitPrice: 2640, lotPcts: [50, 30, 20, 10],
  settings: { yenPerMin: 65, cutPct: 10, finishPct: 5, cutMinTotal: 35000, cutLowPct: 15, lotTiers: [{ maxQty: 10, pct: 50 }, { maxQty: 30, pct: 30 }, { maxQty: 60, pct: 15 }, { maxQty: 99, pct: 10 }] },
};
assert.strictEqual(api.isLegacyLotQuote(legacy), true);
const lv = api.savedQuoteView(legacy);
assert.deepStrictEqual([lv.lotPct, lv.lotUp, lv.unitPrice, lv.markup, lv.legacyLot, lv.bySample], [15, 292.5, 2640, undefined, true, false]);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", lotStepPct: null }, legacy), true);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", lotStepPct: "" }, legacy), true);
assert.strictEqual(same({ sewMin: "30", lotQty: "50", lotStepPct: "20" }, legacy), false);
const legacy5 = Object.assign({}, legacy, { lotQty: 5 });
["", "12000", "15000"].forEach((v) => assert.strictEqual(same({ sewMin: "30", lotQty: "5" }, legacy5, v), true, "legacy price=" + v));
assert.strictEqual(api.quoteLotText(legacy.settings), "10枚以下50%・30枚以下30%・60枚以下15%・99枚以下10%");
// 係数の無い古い見積もりでも落ちない
{
  const v = api.savedQuoteView({ sewMin: 30, lotQty: 50, sew: 1950, lotUp: 292.5, cut: 292.5, finish: 97.5, unitPrice: 2640 });
  assert.deepStrictEqual([v.legacyLot, v.lotPct, v.cutStd, v.markup, v.yenPerMin], [true, 15, 292.5, undefined, undefined]);
  assert.strictEqual(api.quoteCoefText(undefined), "");
  assert.strictEqual(api.quoteCoefText({}), "");
  assert.strictEqual(api.quoteLotText(undefined), "");
}

// 20) 今の方式の見積もりの表示
const newStyle = Object.assign({ sewMin: 30, lotQty: 30, secondaryYen: 0, lotStepPct: null, settings: Object.assign({}, S) }, c30);
assert.strictEqual(api.isLegacyLotQuote(newStyle), false);
const nv = api.savedQuoteView(newStyle);
assert.deepStrictEqual([nv.lotMul, nv.lotStep, nv.markup, nv.markupPct, nv.lotStepPct, nv.bySample, nv.lotPct, nv.legacyLot], [1.953125, 3, 468, 20, 25, false, undefined, false]);
const sv = api.savedQuoteView(Object.assign({ sewMin: 30, lotQty: 5, settings: Object.assign({}, S) }, q({ lotQty: 5 })));
assert.deepStrictEqual([sv.bySample, sv.samplePrice, sv.unitPrice, sv.legacyLot], [true, 12000, 12000, false]);
const cv = api.calcQuoteView(c30, { sewMin: 30, lotQty: 30 }, S, "箔");
assert.deepStrictEqual([cv.sewMin, cv.lotQty, cv.yenPerMin, cv.finishPct, cv.markupPct, cv.lotStepPct, cv.cutMinTotal, cv.secondaryNote, cv.unitPrice], [30, 30, 65, 5, 20, 25, 35000, "箔", 5490]);
const cv5 = api.calcQuoteView(q({ lotQty: 5, samplePrice: 0 }), { sewMin: 30, lotQty: 5 }, S, "");
assert.deepStrictEqual([cv5.bySample, cv5.needSamplePrice, cv5.unitPrice], [true, true, null]);

// 21) 文字列の要約
assert.strictEqual(api.lotMulSample(25), "100枚以上の単価に対する倍率　61〜99枚 1.25倍 ・ 31〜60枚 1.56倍 ・ 11〜30枚 1.95倍");
[101, -1, null, "25"].forEach((v) => assert.strictEqual(api.lotMulSample(v), "", "v=" + v));
assert.strictEqual(api.quoteLotText({ markupPct: 20, lotStepPct: 25 }), "全体の割増 20%・段ごとの割増 25%");

// 20) Opus レビュー（2027-01-02 段方式）で足した確認
// 20-1) 10枚以下（サンプル代）の見積もりを 30枚に変えると「変更あり」
{
  const mq5 = { sewMin: 30, lotQty: 5, bySample: true, samplePrice: 12000, lotStepPct: null, settings: Object.assign({}, S) };
  assert.strictEqual(api.quoteInputUnchanged(mq5, { sewMin: "30", lotQty: "5" }, "12000"), true);
  assert.strictEqual(api.quoteInputUnchanged(mq5, { sewMin: "30", lotQty: "30" }, "12000"), false);
}
// 20-2) 段の途中で裁断賃の判定をまたぐ（縫製60分: 89枚は裁断15%で 7,020円、90枚は裁断10%で 6,730円）
assert.strictEqual(api.calcMassQuote({ sewMin: 60, lotQty: 89 }, S).unitPrice, 7020);
assert.strictEqual(api.calcMassQuote({ sewMin: 60, lotQty: 90 }, S).unitPrice, 6730);
// 20-3) 端数の枚数・文字列・端数の率
assert.strictEqual(api.lotStepOf(30.5), 3);
assert.strictEqual(api.lotStepOf("30"), 3);
assert.strictEqual(api.lotStepOf(10.5), 3);
assert.strictEqual(api.lotStepOf(0.5), null);
assert.ok(Math.abs(api.lotMulOf(30, 33.3) - Math.pow(1.333, 3)) < 1e-12);
assert.strictEqual(api.calcMassQuote({ sewMin: 30, lotQty: 30 }, Object.assign({}, S, { lotStepPct: 33.3 })).unitPrice, 6660); // 2808 × 1.333^3 = 6651.6…

console.log("massQuote: OK");
