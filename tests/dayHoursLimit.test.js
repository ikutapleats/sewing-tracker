// 作業時間の1日上限（同じ人・同じ日の合計が12時間以上は保存させない）の単体テスト。
// ビルド環境を導入しない方針のため、sewing-tracker.jsx から関数ソースを
// そのまま抽出して Node で実行する。実行: node tests/dayHoursLimit.test.js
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
const limitLine = src.match(/const DAY_HOURS_LIMIT = \d+;/);
if (!limitLine) throw new Error("DAY_HOURS_LIMIT が見つかりません");

const api = new Function(limitLine[0] + extractFn("dayHoursOf") + extractFn("dayHoursBlocked") +
  "return { DAY_HOURS_LIMIT, dayHoursOf, dayHoursBlocked };")();

const recs = [
  { id: "a", memberId: "m1", date: "2026-11-20", hours: 88 },
  { id: "b", memberId: "m1", date: "2026-11-20", hours: 3 },
  { id: "c", memberId: "m1", date: "2026-11-21", hours: 8 },
  { id: "d", memberId: "m2", date: "2026-11-20", hours: 7.5 },
];

assert.strictEqual(api.DAY_HOURS_LIMIT, 12);
// 合計：同じ人・同じ日だけを足す
assert.strictEqual(api.dayHoursOf(recs, "m1", "2026-11-20"), 91);
assert.strictEqual(api.dayHoursOf(recs, "m2", "2026-11-20"), 7.5);
assert.strictEqual(api.dayHoursOf(recs, "m1", "2026-11-22"), 0);
// 訂正のときは自分自身を除く（88h の記録を直すとき、残りは 3h）
assert.strictEqual(api.dayHoursOf(recs, "m1", "2026-11-20", "a"), 3);
assert.strictEqual(api.dayHoursOf(null, "m1", "2026-11-20"), 0);
// 上限：12ちょうどは不可、11.5 は可
assert.strictEqual(api.dayHoursBlocked(0, 11.5), false);
assert.strictEqual(api.dayHoursBlocked(0, 12), true);
assert.strictEqual(api.dayHoursBlocked(0, 88), true);
// 1日の合計で見る（8h 記録済みに 4h は不可、3.5h は可）
assert.strictEqual(api.dayHoursBlocked(8, 4), true);
assert.strictEqual(api.dayHoursBlocked(8, 3.5), false);
// 0・負・数値でないものは不可
assert.strictEqual(api.dayHoursBlocked(0, 0), true);
assert.strictEqual(api.dayHoursBlocked(0, -1), true);
assert.strictEqual(api.dayHoursBlocked(0, NaN), true);

console.log("dayHoursLimit: すべて成功");
