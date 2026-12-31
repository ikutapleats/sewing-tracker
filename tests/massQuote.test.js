// 量産見積もり（ロット割増・10円切り上げ・係数の読み書き）の単体テスト。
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

const api = new Function(defaults + "\n" +
  ["lotUpPct", "roundUp10", "quoteInputOf", "quoteInputUnchanged", "quoteUntouched", "calcMassQuote", "lotPriceTable", "quoteSettingsOf", "parseQuoteSettings", "massPartNoOf"].map(extractFn).join("\n") +
  "return { QUOTE_DEFAULTS, lotUpPct, roundUp10, quoteInputOf, quoteInputUnchanged, quoteUntouched, calcMassQuote, lotPriceTable, quoteSettingsOf, parseQuoteSettings, massPartNoOf };")();

const S = api.quoteSettingsOf({});
const calc = (sewMin, lotQty, secondaryYen) => api.calcMassQuote({ sewMin, lotQty, secondaryYen: secondaryYen || 0 }, S);

// 1) 枚数の境界
[[10, 50], [11, 30], [30, 30], [31, 15], [60, 15], [61, 10], [99, 10], [100, 0], [1, 50], [0, 0], [-5, 0], ["", 0], [undefined, 0]]
  .forEach(([qty, pct]) => assert.strictEqual(api.lotUpPct(qty, S.lotTiers), pct, "qty=" + qty));

// 2) 10円切り上げ
[[2541, 2550], [2540, 2540], [2540.01, 2550], [2540.0000001, 2540], [2242.5, 2250], [1, 10], [0, 0], [-30, 0], [NaN, 0]]
  .forEach(([yen, out]) => assert.strictEqual(api.roundUp10(yen), out, "yen=" + yen));

// 3) 検算（係数は既定値）
// 縫製1950 + 割増292.5 + 裁断(195 + 195×15%=29.25) + 仕上げ97.5 = 2564.25（裁断合計 195×50=9750 < 35000）
assert.deepStrictEqual(calc(30, 50), { sew: 1950, lotPct: 15, lotUp: 292.5, cut: 224.25, cutBase: 195, cutLotUp: 29.25, patternCut: 0, cutLow: true, cutTotal: 9750, finish: 97.5, secondary: 0, raw: 2564.25, unitPrice: 2570, noLot: false });
assert.strictEqual(calc(30, 100).unitPrice, 2250);
assert.strictEqual(calc(30, 10).unitPrice, 3320); // 1950+975+195+97.5(裁断割増50%)+97.5 = 3315
const sec = calc(30, 50, 300);
assert.strictEqual(sec.lotUp, 292.5); // 2次加工には割増を掛けない
assert.strictEqual(sec.raw, 2864.25); // 2564.25 + 300
assert.strictEqual(sec.unitPrice, 2870);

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
assert.strictEqual(calc(29.5, 50).unitPrice, 2530); // 2492.75 + 裁断割増 191.75×15%=28.7625 = 2521.5125

// 6) ロット別単価表
const table = api.lotPriceTable({ sewMin: 30, secondaryYen: 0, lotQty: 50 }, S);
assert.deepStrictEqual(table.map((r) => r.label), ["10枚以下", "11〜30枚", "31〜60枚", "61〜99枚", "100枚以上"]);
assert.deepStrictEqual(table.map((r) => r.qty), [10, 30, 60, 99, 100]);
assert.deepStrictEqual(table.map((r) => r.unitPrice), [3320, 2890, 2570, 2460, 2250]);
assert.deepStrictEqual(api.lotPriceTable({ sewMin: 0 }, S), []);

// 7) 係数の読み出し
assert.deepStrictEqual(S, api.QUOTE_DEFAULTS);
assert.deepStrictEqual(api.quoteSettingsOf(undefined), api.QUOTE_DEFAULTS);
assert.notStrictEqual(S.lotTiers[0], api.QUOTE_DEFAULTS.lotTiers[0]); // 写しを返す
const merged = api.quoteSettingsOf({ mqSettings: { quote: { yenPerMin: 70, cutPct: 0 } } });
assert.strictEqual(merged.yenPerMin, 70);
assert.strictEqual(merged.cutPct, 0);
assert.strictEqual(merged.finishPct, 5);
assert.deepStrictEqual(merged.lotTiers, api.QUOTE_DEFAULTS.lotTiers);
const broken = api.quoteSettingsOf({ mqSettings: { quote: { yenPerMin: 0, cutPct: "12", finishPct: NaN, lotTiers: [{ maxQty: 5, pct: 1 }] } } });
assert.deepStrictEqual(broken, api.QUOTE_DEFAULTS);

// 8) 設定画面の入力の検証
const form = () => ({ yenPerMin: "70", cutPct: "10", finishPct: "5", cutMinTotal: "35000", lotTiers: [{ maxQty: "10", pct: "50" }, { maxQty: "30", pct: "30" }, { maxQty: "60", pct: "15" }, { maxQty: "99", pct: "0" }] });
assert.deepStrictEqual(api.parseQuoteSettings(form()).settings, { yenPerMin: 70, cutPct: 10, finishPct: 5, cutMinTotal: 35000, lotTiers: [{ maxQty: 10, pct: 50 }, { maxQty: 30, pct: 30 }, { maxQty: 60, pct: 15 }, { maxQty: 99, pct: 0 }] });
const bad = (mut) => { const f = form(); mut(f); const r = api.parseQuoteSettings(f); assert.ok(r.error && !r.settings, JSON.stringify(f)); };
bad((f) => { f.lotTiers[1].maxQty = "10"; });   // 昇順でない（同じ）
bad((f) => { f.lotTiers[2].maxQty = "20"; });   // 昇順でない（逆）
bad((f) => { f.lotTiers[0].maxQty = "0"; });
bad((f) => { f.lotTiers[0].maxQty = "1.5"; });
bad((f) => { f.lotTiers[0].pct = "201"; });
bad((f) => { f.lotTiers[0].pct = "-1"; });
bad((f) => { f.lotTiers[0].pct = ""; });
bad((f) => { f.lotTiers.pop(); });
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

// 12) calcMassQuote・roundUp10・lotUpPct の端
assert.strictEqual(calc(30, 50, "300").unitPrice, 2870);
assert.strictEqual(calc(30, 50, "300").raw, 2864.25);
assert.strictEqual(calc(30, 50, -300).secondary, 0);
assert.strictEqual(calc(30, 50, -300).unitPrice, 2570);
assert.strictEqual(calc(30, 10.5).lotPct, 30);
assert.strictEqual(calc(30, 99.5).lotPct, 0);
assert.strictEqual(api.roundUp10(2535.0000001), 2540);
assert.strictEqual(api.lotUpPct(10, null), 0);
assert.strictEqual(api.lotUpPct(10, []), 0);

// 13) ロット別単価表（最後の段が199、2次加工あり）
const S199 = Object.assign({}, S, { lotTiers: S.lotTiers.slice(0, 3).concat([{ maxQty: 199, pct: 10 }]) });
const t199 = api.lotPriceTable({ sewMin: 30, secondaryYen: 300, lotQty: 0 }, S199);
assert.deepStrictEqual(t199.map((r) => r.label).slice(-2), ["61〜199枚", "200枚以上"]);
assert.strictEqual(t199[4].qty, 200);
assert.deepStrictEqual(t199.map((r) => r.unitPrice), [3620, 3190, 2870, 2740, 2550]);

// 14) 係数の入力は前後の空白があってもよい
const spaced = form();
spaced.yenPerMin = " 70 "; spaced.lotTiers[0].maxQty = " 10 ";
assert.strictEqual(api.parseQuoteSettings(spaced).settings.yenPerMin, 70);
assert.strictEqual(api.parseQuoteSettings(spaced).settings.lotTiers[0].maxQty, 10);

// 15) 量産品番: 空・空白のみはサンプル品番、指定があればその品番
assert.strictEqual(api.massPartNoOf({ partNo: "26AW-001", massPartNo: null }), "26AW-001");
assert.strictEqual(api.massPartNoOf({ partNo: "26AW-001", massPartNo: "  " }), "26AW-001");
assert.strictEqual(api.massPartNoOf({ partNo: "26AW-001", massPartNo: " 26AW-001M " }), "26AW-001M");

// 16) 裁断賃の割増と柄合わせ裁断（社長指示 2026-12-31）
const q = (extra, settings) => api.calcMassQuote(Object.assign({ sewMin: 30, secondaryYen: 0, lotQty: 50 }, extra), settings || S);
assert.strictEqual(q({}).unitPrice, 2570);                 // 2564.25
assert.strictEqual(q({ lotQty: 100 }).unitPrice, 2250);    // 割増0%: 1950+195+97.5 = 2242.5
assert.strictEqual(q({ lotQty: 100 }).cutLotUp, 0);
assert.strictEqual(q({ patternCutYen: 100 }).raw, 2664.25); // 2564.25 + 100（上乗せに割増は掛けない）
assert.strictEqual(q({ patternCutYen: 100 }).unitPrice, 2670);
assert.strictEqual(q({ patternCutYen: 100 }).cut, 324.25);  // 195 + 29.25 + 100
assert.strictEqual(q({ patternCutYen: -100 }).patternCut, 0);
const big = q({ sewMin: 300 });                             // 裁断合計 1950×50 = 97,500 ≥ 35,000
assert.deepStrictEqual([big.cutLow, big.cutLotUp, big.raw, big.unitPrice], [false, 0, 25350, 25350]); // 19500+2925+1950+975
assert.deepStrictEqual([q({ lotQty: 0 }).cutLow, q({ lotQty: 0 }).cutLotUp], [false, 0]); // 枚数未入力は割増なし
const at = (min) => q({}, Object.assign({}, S, { cutMinTotal: min }));
assert.strictEqual(at(9750).cutLow, false);                 // ちょうどは「下回る」ではない
assert.strictEqual(at(9751).cutLow, true);
assert.deepStrictEqual([at(0).cutLotUp, at(0).unitPrice], [0, 2540]); // 0 は判定しない: 2535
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

console.log("massQuote: OK");
