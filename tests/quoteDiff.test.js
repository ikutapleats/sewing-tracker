// サンプルと量産のズレ比較（quoteDiffRows）の単体テスト。
// ビルド環境を導入しない方針のため、sewing-tracker.jsx から関数ソースをそのまま抽出して Node で実行する。
// 実行: node tests/quoteDiff.test.js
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
const quoteDiffRows = new Function(extractFn("quoteDiffRows") + "return quoteDiffRows;")();

const sample = { id: "s1", kind: "sample", massQuote: { sewMin: 30, unitPrice: 2540, lotQty: 50 } };
const parts = [
  sample,
  { id: "m1", sampleId: "s1", estMinPerUnit: 30, unitPrice: 2700, qty: 60 },
  { id: "m2", sampleId: "s1", estMinPerUnit: 35, unitPrice: 2540, qty: 40 },
  { id: "m3", sampleId: "s2", estMinPerUnit: 10, unitPrice: 1000, qty: 5 }, // 他のサンプル
  { id: "m4", sampleId: null, estMinPerUnit: 10, unitPrice: 1000, qty: 5 },
  { id: "s9", sampleId: "s1", kind: "sample" }, // サンプルは行にしない
];
const summary = { m1: { totalHours: "33", completedQty: 60 }, m2: { totalHours: 12, completedQty: 0 } };

// 1) 2件（他サンプル・つながりなしは除外）
const rows = quoteDiffRows(sample, parts, summary);
assert.deepStrictEqual(rows.map((r) => r.part.id), ["m1", "m2"]);
assert.deepStrictEqual(rows[0].estMin, { sample: 30, mass: 30, actual: 33 }); // totalHours は文字列でも計算する
assert.deepStrictEqual(rows[0].unitPrice, { sample: 2540, mass: 2700 });
assert.deepStrictEqual(rows[0].qty, { sample: 50, mass: 60 });
assert.strictEqual(rows[1].estMin.actual, null); // 完成枚数 0

// 2) 量産 0 件
assert.deepStrictEqual(quoteDiffRows({ id: "none" }, parts, summary), []);
assert.deepStrictEqual(quoteDiffRows(sample, [], {}), []);
assert.deepStrictEqual(quoteDiffRows(null, parts, summary), []);

// 3) massQuote なし → sample 列は null
const noQuote = quoteDiffRows({ id: "s1" }, parts, summary)[0];
assert.strictEqual(noQuote.estMin.sample, null);
assert.strictEqual(noQuote.unitPrice.sample, null);
assert.strictEqual(noQuote.qty.sample, null);
assert.strictEqual(noQuote.estMin.mass, 30);

// 4) 集計が無い・作業記録が無い・量産側が未入力 → null
const empty = quoteDiffRows(sample, [{ id: "m5", sampleId: "s1", estMinPerUnit: 0, unitPrice: 0, qty: 0 }], { m5: { totalHours: 0, completedQty: 10 } })[0];
assert.deepStrictEqual(empty.estMin, { sample: 30, mass: null, actual: null });
assert.deepStrictEqual(empty.unitPrice, { sample: 2540, mass: null });
assert.strictEqual(quoteDiffRows(sample, parts, undefined)[0].estMin.actual, null);

console.log("quoteDiff: OK");
