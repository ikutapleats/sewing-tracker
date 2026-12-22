// 完成枚数の訂正（最近の入力の取り出し・品番の選択肢・訂正内容の決定）の単体テスト。
// ビルド環境を導入しない方針のため、sewing-tracker.jsx から関数ソースをそのまま抽出して Node で実行する。
// 実行: node tests/qtyFix.test.js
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
const daysLine = src.match(/const QTY_RECENT_DAYS = \d+;/);
if (!daysLine) throw new Error("QTY_RECENT_DAYS が見つかりません");

const api = new Function(daysLine[0] +
  ["ymdLocal", "addDaysStr", "qtyRecentOf", "qtyFixPartOptions", "qtyFixPlan"].map(extractFn).join("\n") +
  "return { QTY_RECENT_DAYS, qtyRecentOf, qtyFixPartOptions, qtyFixPlan };")();

const parts = [
  { id: "pA1", partNo: "A-001", assigneeType: "team", assignee: "Aチーム" },
  { id: "pA2", partNo: "A-002", assigneeType: "team", assignee: "Aチーム" },
  { id: "pA3", partNo: "A-003", assigneeType: "team", assignee: "Aチーム", closedAt: "2026-12-18" }, // 完了済み
  { id: "pB1", partNo: "B-001", assigneeType: "team", assignee: "Bチーム" },
  { id: "pV1", partNo: "V-001", assigneeType: "vendor", assignee: "Aチーム" }, // 外注（チーム扱いではない）
  { id: "pS1", partNo: "S-001", assigneeType: "team", assignee: "Aチーム", kind: "sample" },
];
const TODAY = "2026-12-21";
const recs = [
  { id: "r1", partId: "pA1", qty: 10, date: "2026-12-15" }, // 今日を含めて7日目 → 出る
  { id: "r2", partId: "pA1", qty: 5, date: "2026-12-14" },  // 8日前 → 出ない
  { id: "r3", partId: "pB1", qty: 7, date: "2026-12-21" },  // ほかのチーム → 出ない
  { id: "r4", partId: "pA2", qty: 3, date: "2026-12-21" },
  { id: "r5", partId: "pA3", qty: 2, date: "2026-12-20" },  // 完了済みの品番 → 出る
  { id: "r6", partId: "pA1", qty: 8, date: "2026-12-21" },  // 同じ日のあとから入れた分 → r4 より上
  { id: "r7", partId: "gone", qty: 1, date: "2026-12-21" }, // 品番が無い → 出ない
  { id: "r8", partId: "pV1", qty: 1, date: "2026-12-21" },  // 外注 → 出ない
];

// 1) 最近の入力
assert.strictEqual(api.QTY_RECENT_DAYS, 7);
assert.deepStrictEqual(api.qtyRecentOf(recs, parts, "Aチーム", TODAY).map((r) => r.id), ["r6", "r4", "r5", "r1"]);
assert.deepStrictEqual(api.qtyRecentOf(recs, parts, "Bチーム", TODAY).map((r) => r.id), ["r3"]);
assert.deepStrictEqual(api.qtyRecentOf([], parts, "Aチーム", TODAY), []);
assert.deepStrictEqual(api.qtyRecentOf(undefined, parts, "Aチーム", TODAY), []);

// 2) 品番の選択肢：同じチームの進行中の品番（量産とサンプルは混ぜない）
assert.deepStrictEqual(api.qtyFixPartOptions(parts, recs[0]).map((p) => p.id), ["pA1", "pA2"]);
// いまの品番が完了済みなら、先頭に加える
assert.deepStrictEqual(api.qtyFixPartOptions(parts, recs[4]).map((p) => p.id), ["pA3", "pA1", "pA2"]);

// 3) 訂正内容の決定
const rec = { id: "r1", partId: "pA1", qty: 10, date: "2026-12-15" };
const same = { partId: "pA1", qty: "", date: "2026-12-15" };
assert.deepStrictEqual(api.qtyFixPlan(rec, same), { patch: {}, changed: false, err: "" }, "何も変えていない");
// 品番だけ変える（枚数は空欄のまま＝変えない）
assert.deepStrictEqual(api.qtyFixPlan(rec, Object.assign({}, same, { partId: "pA2" })), { patch: { partId: "pA2" }, changed: true, err: "" });
// 枚数だけ・日付だけ
assert.deepStrictEqual(api.qtyFixPlan(rec, Object.assign({}, same, { qty: "12" })).patch, { qty: 12 });
assert.deepStrictEqual(api.qtyFixPlan(rec, Object.assign({}, same, { date: "2026-12-16" })).patch, { date: "2026-12-16" });
// 同じ枚数を打っただけなら「変更なし」
assert.strictEqual(api.qtyFixPlan(rec, Object.assign({}, same, { qty: "10" })).changed, false);
// 3つとも変える
assert.deepStrictEqual(api.qtyFixPlan(rec, { partId: "pA2", qty: "4", date: "2026-12-20" }).patch, { qty: 4, partId: "pA2", date: "2026-12-20" });
// 誤り：0・マイナス・日付なし・品番なし
assert.ok(api.qtyFixPlan(rec, Object.assign({}, same, { qty: "0" })).err);
assert.ok(api.qtyFixPlan(rec, Object.assign({}, same, { qty: "-3" })).err);
assert.ok(api.qtyFixPlan(rec, Object.assign({}, same, { date: "" })).err);
assert.ok(api.qtyFixPlan(rec, Object.assign({}, same, { partId: "" })).err);
assert.strictEqual(api.qtyFixPlan(rec, Object.assign({}, same, { qty: "0" })).changed, false, "誤りがあるときは保存させない");

console.log("qtyFix.test.js: OK");
