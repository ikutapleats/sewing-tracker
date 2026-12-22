// 日付づくり（today / daysAgo / shiftDate / addDaysStr）の単体テスト。
// 以前は toISOString() で日付を作っていたため、日本時間では1日前にずれることがあった
// （朝9時前の「今日」が前日／shiftDate が常に1日前）。その再発を防ぐ。
// ビルド環境を導入しない方針のため、sewing-tracker.jsx から関数ソースをそのまま抽出して Node で実行する。
// 実行: TZ=Asia/Tokyo node tests/dateLocal.test.js   （TZ=UTC でも通ること）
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

// 「今」を差し替えられるように、Date を引数で受け取って関数を組み立てる
function build(FakeDate) {
  return new Function("Date",
    ["ymdLocal", "today", "isFutureDate", "daysAgo", "shiftDate", "addDaysStr"].map(extractFn).join("\n") +
    "return { today, isFutureDate, daysAgo, shiftDate, addDaysStr };")(FakeDate);
}
// 端末の時計が y/m/d h:mi（端末のタイムゾーン）のときの Date もどき
function clockAt(y, m, d, h, mi) {
  const fixed = new Date(y, m - 1, d, h, mi, 0).getTime();
  return class extends Date {
    constructor(...a) { if (a.length === 0) super(fixed); else super(...a); }
  };
}

// 1) 朝8:30でも夜23:30でも「今日」は端末の当日
[[8, 30], [0, 5], [23, 30], [12, 0]].forEach(([h, mi]) => {
  const api = build(clockAt(2026, 12, 21, h, mi));
  assert.strictEqual(api.today(), "2026-12-21", h + ":" + mi + " の today()");
  assert.strictEqual(api.daysAgo(6), "2026-12-15", h + ":" + mi + " の daysAgo(6)");
  assert.strictEqual(api.daysAgo(0), "2026-12-21");
  assert.strictEqual(api.isFutureDate("2026-12-21"), false, "当日は未来ではない");
  assert.strictEqual(api.isFutureDate("2026-12-22"), true, "明日は未来");
});

// 2) 日付をずらす（時刻に関係なく、ずらした日数ぶんだけ動く）
const api = build(Date);
assert.strictEqual(api.shiftDate("2026-12-21", -1), "2026-12-20");
assert.strictEqual(api.shiftDate("2026-12-21", 0), "2026-12-21");
assert.strictEqual(api.shiftDate("2026-12-21", 1), "2026-12-22");
assert.strictEqual(api.shiftDate("2027-01-01", -1), "2026-12-31", "年またぎ");
assert.strictEqual(api.shiftDate("2026-03-01", -1), "2026-02-28", "月またぎ（平年）");
assert.strictEqual(api.shiftDate("2028-03-01", -1), "2028-02-29", "月またぎ（うるう年）");
assert.strictEqual(api.shiftDate("2026-12-21", -30), "2026-11-21");
assert.strictEqual(api.addDaysStr("2026-12-31", 1), "2027-01-01");

// 3) 再発防止: 日付づくりに toISOString().slice(0, 10) を使っていない
assert.ok(src.indexOf("toISOString().slice(0, 10)") < 0, "toISOString() で日付を作っている箇所が残っています");

console.log("dateLocal.test.js: OK");
