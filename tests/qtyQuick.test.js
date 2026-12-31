// 完成枚数のまとめ入力（記録する行の取り出し・納期順・日付の表示）の単体テスト。
// ビルド環境を導入しない方針のため、sewing-tracker.jsx から関数ソースをそのまま抽出して Node で実行する。
// 実行: node tests/qtyQuick.test.js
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

const api = new Function(
  ["fmtMD", "sortByDeadline", "qtyQuickRows"].map(extractFn).join("\n") +
  "return { fmtMD, sortByDeadline, qtyQuickRows };")();

// ── qtyQuickRows ──
const parts = [{ id: "p1" }, { id: "p2" }, { id: "p3" }];
const rows = (vals) => api.qtyQuickRows(vals, parts);
// 空欄・0・負・小数・文字は数えない
["", "  ", "0", "00", "-3", "1.5", "2.0", "abc", "1e3", "3枚", undefined, null].forEach((v) => {
  assert.deepStrictEqual(rows({ p1: v }), [], "対象外のはず: " + v);
});
assert.deepStrictEqual(rows({}), []);
assert.deepStrictEqual(api.qtyQuickRows(undefined, parts), []);
assert.deepStrictEqual(api.qtyQuickRows({ p1: "1" }, undefined), []);
// 整数は数値にする（前後の空白・数値そのものも可）
assert.deepStrictEqual(rows({ p1: " 12 ", p2: 3 }), [{ partId: "p1", qty: 12 }, { partId: "p2", qty: 3 }]);
// parts に無い品番は捨て、並びは parts の順（入力した順ではない）
assert.deepStrictEqual(rows({ p3: "5", zz: "9", p1: "2" }), [{ partId: "p1", qty: 2 }, { partId: "p3", qty: 5 }]);

// ── sortByDeadline ──
const list = [
  { id: "none1", deadline: null },
  { id: "late", deadline: "2027-02-01" },
  { id: "same1", deadline: "2027-01-10" },
  { id: "none2" },
  { id: "soon", deadline: "2027-01-05" },
  { id: "same2", deadline: "2027-01-10" },
  { id: "none3", deadline: "" },
];
const before = list.map((p) => p.id);
assert.deepStrictEqual(api.sortByDeadline(list).map((p) => p.id), ["soon", "same1", "same2", "late", "none1", "none2", "none3"]);
assert.deepStrictEqual(list.map((p) => p.id), before, "元の配列は変えない");
assert.deepStrictEqual(api.sortByDeadline(undefined), []);

// ── fmtMD ──
assert.strictEqual(api.fmtMD("2026-01-06"), "1/6");
assert.strictEqual(api.fmtMD("2026-12-31"), "12/31");
["", null, undefined, "2026-1-6", "abc", "2026-01-06T00:00:00"].forEach((v) => assert.strictEqual(api.fmtMD(v), ""));

console.log("qtyQuick.test.js: OK");
