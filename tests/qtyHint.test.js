// 目安の枚数（最終工程まで済んで、まだ完成として入力していない枚数）の単体テスト。
// ビルド環境を導入しない方針のため、sewing-tracker.jsx から関数ソースをそのまま抽出して Node で実行する。
// 実行: node tests/qtyHint.test.js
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
  ["koteiSheetSteps", "qtyHintOf"].map(extractFn).join("\n") +
  "return { qtyHintOf };")();

const part = { id: "p1", qty: 100 };
const sheets = [{ id: "s1", partId: "p1", blocks: [
  { id: "k1", type: "step" },
  { id: "k2", type: "step" },
  { id: "img", type: "sketch" }, // 最後がスケッチでも、最終工程は k2
] }];
const rec = (stepId, qty, partId) => ({ partId: partId || "p1", stepId, qty });
const hint = (recs, done, sh, p) => api.qtyHintOf(p || part, sh || sheets, recs, done);

// 工程表が無い・step が無い → 0
assert.strictEqual(hint([rec("k2", 10)], 0, []), 0);
assert.strictEqual(api.qtyHintOf(part, undefined, [rec("k2", 10)], 0), 0);
assert.strictEqual(hint([rec("img", 10)], 0, [{ partId: "p1", blocks: [{ id: "img", type: "sketch" }] }]), 0);
assert.strictEqual(hint([rec("k2", 10)], 0, [{ partId: "p1" }]), 0);
// 最終工程の記録が無い → 0
assert.strictEqual(hint([rec("k1", 50)], 0), 0);
assert.strictEqual(hint([], 0), 0);
assert.strictEqual(api.qtyHintOf(part, sheets, undefined, 0), 0);
// 複数人の合算と、入力済みの差し引き
assert.strictEqual(hint([rec("k2", 10), rec("k2", 8), rec("k1", 99)], 0), 18);
assert.strictEqual(hint([rec("k2", 10), rec("k2", 8)], 5), 13);
// 0以下 → 0
assert.strictEqual(hint([rec("k2", 10)], 10), 0);
assert.strictEqual(hint([rec("k2", 10)], 30), 0);
// 受注数の残りで頭打ち
assert.strictEqual(hint([rec("k2", 130)], 0), 100);
assert.strictEqual(hint([rec("k2", 130)], 90), 10);
assert.strictEqual(hint([rec("k2", 130)], 110), 0);
// 今の工程表に無い stepId（作り直し前の記録）は無視
assert.strictEqual(hint([rec("old", 40), rec("k2", 3)], 0), 3);
// 他品番の記録は無視
assert.strictEqual(hint([rec("k2", 40, "p2"), rec("k2", 3)], 0), 3);
// qty が文字列・undefined・数字でないものでも落ちない
assert.strictEqual(hint([rec("k2", "7"), rec("k2", undefined), rec("k2", "abc"), null], undefined), 7);
assert.strictEqual(hint([rec("k2", 7)], 0, sheets, { id: "p1" }), 0, "受注数が無ければ残り0");

// 同じ品番の工程表が2件あるときは、先頭の工程表だけを使う
const second = { id: "s2", partId: "p1", blocks: [{ id: "k9", type: "step" }] };
assert.strictEqual(hint([rec("k2", 4), rec("k9", 30)], 0, sheets.concat([second])), 4);
assert.strictEqual(hint([rec("k2", 4), rec("k9", 30)], 0, [second].concat(sheets)), 30);
// 受注数が文字列なら数値として扱い、NaN なら 0
assert.strictEqual(hint([rec("k2", 130)], 0, sheets, { id: "p1", qty: "100" }), 100);
assert.strictEqual(hint([rec("k2", 10)], 0, sheets, { id: "p1", qty: NaN }), 0);
// completedQty が文字列なら差し引き、NaN なら 0 扱い
assert.strictEqual(hint([rec("k2", 12)], "5"), 7);
assert.strictEqual(hint([rec("k2", 12)], NaN), 12);
// 記録の qty が小数なら結果は切り捨て、NaN なら 0 扱い
assert.strictEqual(hint([rec("k2", 7.5)], 0), 7);
assert.strictEqual(hint([rec("k2", NaN), rec("k2", 3)], 0), 3);
// 工程表・記録・完成数がどれも undefined → 0
assert.strictEqual(api.qtyHintOf(part, undefined, undefined, undefined), 0);

console.log("qtyHint.test.js: OK");
