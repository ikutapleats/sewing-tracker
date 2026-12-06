// 二重登録の確認（同じ人・同じ日・同じ品番に同じ時間がすでにあるか）の単体テスト。
// ビルド環境を導入しない方針のため、sewing-tracker.jsx から関数ソースを
// そのまま抽出して Node で実行する。実行: node tests/sameHoursRecorded.test.js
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
const same = new Function(extractFn("sameHoursRecorded") + "return sameHoursRecorded;")();

const recs = [
  { id: "a", memberId: "m1", date: "2026-12-03", partId: "p1", hours: 4 },
  { id: "b", memberId: "m1", date: "2026-12-03", partId: "p2", hours: 3 },
];
// 同じ人・同じ日・同じ品番・同じ時間 → 確認を出す
assert.strictEqual(same(recs, "m1", "2026-12-03", "p1", 4), true);
// 時間が違う／品番が違う／日が違う／人が違う → 出さない
assert.strictEqual(same(recs, "m1", "2026-12-03", "p1", 3.5), false);
assert.strictEqual(same(recs, "m1", "2026-12-03", "p2", 4), false);
assert.strictEqual(same(recs, "m1", "2026-12-04", "p1", 4), false);
assert.strictEqual(same(recs, "m2", "2026-12-03", "p1", 4), false);
// 時間が空・0・数値でない → 出さない（枚数だけの記録）
assert.strictEqual(same(recs, "m1", "2026-12-03", "p1", NaN), false);
assert.strictEqual(same(recs, "m1", "2026-12-03", "p1", 0), false);
assert.strictEqual(same(null, "m1", "2026-12-03", "p1", 4), false);

console.log("sameHoursRecorded: すべて成功");
