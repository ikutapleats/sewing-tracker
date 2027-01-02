// 品番の途中アラーム（25%・50%・75%）の計算の単体テスト。
// ビルド環境を導入しない方針のため、sewing-tracker.jsx から関数ソースを
// そのまま抽出して Node で実行する。実行: node tests/alarmCalc.test.js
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
// 定数（オブジェクト・配列・数値）を "const NAME = ... ;" の形で抜き出す（行末の ; まで）
function extractConst(name) {
  const m = src.match(new RegExp("const " + name + " = [\\s\\S]*?;\\n(?=\\S|//)"));
  if (!m) throw new Error(name + " が見つかりません");
  return m[0];
}

const api = new Function(
  extractConst("RATE_TARGETS_DEFAULT") + extractConst("ALARM_SMALL_PART_HOURS") + extractConst("ALARM_LEVELS") +
  extractFn("sewSalesOf") + extractFn("quarterIndexOf") + extractFn("rateTargetOf") + extractFn("partStartDateOf") +
  extractFn("partHoursOf") + extractFn("expectedHoursOf") + extractFn("alarmLevelsFor") + extractFn("alarmReasonOf") + extractFn("alarmStateOf") +
  "return { RATE_TARGETS_DEFAULT, ALARM_SMALL_PART_HOURS, quarterIndexOf, rateTargetOf, partStartDateOf, partHoursOf, expectedHoursOf, alarmLevelsFor, alarmReasonOf, alarmStateOf };"
)();

let n = 0;
function ok(label, fn) { fn(); n++; console.log("OK " + label); }
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " ≠ " + b);

// 1. 四半期の番号
ok("四半期の番号", () => {
  assert.strictEqual(api.quarterIndexOf("2027-01-01"), 0);
  assert.strictEqual(api.quarterIndexOf("2027-03-31"), 0);
  assert.strictEqual(api.quarterIndexOf("2027-04-01"), 1);
  assert.strictEqual(api.quarterIndexOf("2027-12-31"), 3);
  assert.strictEqual(api.quarterIndexOf("2027-13-01"), null);
  assert.strictEqual(api.quarterIndexOf("20270101"), null);
  assert.strictEqual(api.quarterIndexOf(""), null);
  assert.strictEqual(api.quarterIndexOf(null), null);
});

// 2. 目標
ok("目標の時間あたり売上", () => {
  assert.strictEqual(api.rateTargetOf("Bチーム", "2027-02-10", {}), 2700);
  assert.strictEqual(api.rateTargetOf("Bチーム", "2027-04-01", {}), 2830);
  assert.strictEqual(api.rateTargetOf("Dチーム", "2027-03-31", {}), null);
  assert.strictEqual(api.rateTargetOf("Dチーム", "2027-04-01", {}), 2700);
  assert.strictEqual(api.rateTargetOf("サンプルチーム", "2027-05-01", {}), null);
  assert.strictEqual(api.rateTargetOf("Aチーム", "2028-01-10", {}), null);
  assert.strictEqual(api.rateTargetOf("Aチーム", "2027-01-10", null), 1840);
  assert.strictEqual(api.rateTargetOf("Eチーム", "2027-01-10", {}), null);
  assert.strictEqual(api.rateTargetOf("", "2027-01-10", {}), null);
});

// 3. 保存値の優先
ok("保存値の優先", () => {
  const ms = { rateTargets: { "2027": { "Bチーム": [2500, 2600, 2700, 2800] }, "2028": { "Aチーム": [2200, 2200, 2200, 2200] } } };
  assert.strictEqual(api.rateTargetOf("Bチーム", "2027-02-10", ms), 2500);
  assert.strictEqual(api.rateTargetOf("Aチーム", "2027-02-10", ms), 1840); // 保存の無いチームは既定値
  assert.strictEqual(api.rateTargetOf("Aチーム", "2028-02-10", ms), 2200); // 既定値に無い年も保存があれば使う
  assert.strictEqual(api.rateTargetOf("Bチーム", "2027-02-10", { rateTargets: { "2027": { "Bチーム": [0, "", null, 2800] } } }), null); // 0・空は「なし」
  assert.strictEqual(api.rateTargetOf("Bチーム", "2027-02-10", { rateTargets: { "2027": { "Bチーム": ["2650", 0, 0, 0] } } }), 2650); // 文字列の数字も読む
});

// 4. 想定する総作業時間
const partB = { id: "p1", assigneeType: "team", assignee: "Bチーム", unitPrice: 10000, pleatsPrice: 0, qty: 100 };
const recsFeb = [{ id: "r1", partId: "p1", date: "2027-02-05", hours: 5 }];
ok("想定する総作業時間", () => {
  close(api.expectedHoursOf(partB, recsFeb, {}), 1000000 / 2700);
  close(api.expectedHoursOf(Object.assign({}, partB, { pleatsPrice: 2000 }), recsFeb, {}), 800000 / 2700);
  assert.strictEqual(api.expectedHoursOf(Object.assign({}, partB, { unitPrice: 0 }), recsFeb, {}), null);
  assert.strictEqual(api.expectedHoursOf(Object.assign({}, partB, { qty: 0 }), recsFeb, {}), null);
  assert.strictEqual(api.expectedHoursOf(partB, [], {}), null); // 記録なし
  assert.strictEqual(api.expectedHoursOf(Object.assign({}, partB, { assigneeType: "outsource" }), recsFeb, {}), null);
  assert.strictEqual(api.expectedHoursOf(Object.assign({}, partB, { assignee: "サンプルチーム" }), recsFeb, {}), null);
});

// 5. 端境期
ok("端境期は縫い始めた日の四半期", () => {
  const recs = [{ id: "a", partId: "p1", date: "2027-03-25", hours: 3 }, { id: "b", partId: "p1", date: "2027-04-10", hours: 4 }];
  close(api.expectedHoursOf(partB, recs, {}), 1000000 / 2700);
  close(api.expectedHoursOf(partB, recs.slice().reverse(), {}), 1000000 / 2700);
  assert.strictEqual(api.partStartDateOf("p1", recs.slice().reverse()), "2027-03-25");
  assert.strictEqual(api.partStartDateOf("p1", []), null);
  assert.strictEqual(api.partStartDateOf("p1", [{ id: "x", partId: "p2", date: "2027-01-01", hours: 1 }]), null);
  // 他の品番の記録は混ぜない
  assert.strictEqual(api.partHoursOf("p1", recs.concat([{ id: "c", partId: "p2", date: "2027-04-11", hours: 99 }])), 7);
  // 時間は hours の合計（工程外 otherHours を引かない＝完了分析と同じ）
  assert.strictEqual(api.partHoursOf("p1", [{ id: "d", partId: "p1", date: "2027-04-11", hours: 8, otherHours: 2 }]), 8);
  assert.strictEqual(api.partHoursOf("p1", null), 0);
});

// 6. 段階
ok("段階", () => {
  assert.deepStrictEqual(api.alarmLevelsFor(39.9), [50]);
  assert.deepStrictEqual(api.alarmLevelsFor(40), [25, 50, 75]);
  assert.deepStrictEqual(api.alarmLevelsFor(370), [25, 50, 75]);
});

// 7〜9. 状態（想定100時間：単価2,700円・100枚・Bチーム・2月開始 → 270,000÷2,700 = 100h）
const part100 = { id: "p1", assigneeType: "team", assignee: "Bチーム", unitPrice: 2700, pleatsPrice: 0, qty: 100 };
const recsOf = (hours) => [{ id: "r1", partId: "p1", date: "2027-02-01", hours: hours }];
ok("達した段階", () => {
  let s = api.alarmStateOf(part100, recsOf(24.9), [], {});
  close(s.expectedHours, 100); close(s.hours, 24.9); close(s.ratio, 0.249);
  assert.deepStrictEqual(s.reached, []); assert.strictEqual(s.pending, null); assert.strictEqual(s.over, false); assert.strictEqual(s.reason, null);
  s = api.alarmStateOf(part100, recsOf(25), [], {});
  assert.deepStrictEqual(s.reached, [25]); assert.strictEqual(s.pending, 25);
  s = api.alarmStateOf(part100, recsOf(50), [], {});
  assert.deepStrictEqual(s.reached, [25, 50]); assert.strictEqual(s.pending, 50); // 25%の記録が無くても確認待ちは50だけ
  s = api.alarmStateOf(part100, recsOf(75), [], {});
  assert.deepStrictEqual(s.reached, [25, 50, 75]); assert.strictEqual(s.pending, 75);
  assert.deepStrictEqual(s.levels, [25, 50, 75]);
});
ok("確認の記録がある段階は確認待ちにならない", () => {
  const notes = [{ id: "n1", partId: "p1", level: 50 }];
  let s = api.alarmStateOf(part100, recsOf(50), notes, {});
  assert.strictEqual(s.pending, null);
  s = api.alarmStateOf(part100, recsOf(74.9), notes, {});
  assert.strictEqual(s.pending, null);
  s = api.alarmStateOf(part100, recsOf(75), notes, {});
  assert.strictEqual(s.pending, 75); // 次の段階に達したら、また確認待ちになる
  // 他の品番の記録は効かない
  s = api.alarmStateOf(part100, recsOf(50), [{ id: "n2", partId: "p9", level: 50 }], {});
  assert.strictEqual(s.pending, 50);
});
ok("100%超え", () => {
  const notes = [{ id: "n1", partId: "p1", level: 75 }];
  const s = api.alarmStateOf(part100, recsOf(120), notes, {});
  assert.strictEqual(s.over, true); close(s.ratio, 1.2);
  assert.deepStrictEqual(s.reached, [25, 50, 75]);
  assert.strictEqual(s.pending, null); // 75%より上の新しい確認待ちは出ない
  assert.strictEqual(api.alarmStateOf(part100, recsOf(100), notes, {}).over, true);
  assert.strictEqual(api.alarmStateOf(part100, recsOf(99.9), notes, {}).over, false);
});
ok("想定40時間未満は50%の1回だけ", () => {
  const small = Object.assign({}, part100, { qty: 10 }); // 27,000÷2,700 = 10h
  let s = api.alarmStateOf(small, recsOf(2.5), [], {});
  assert.deepStrictEqual(s.levels, [50]); assert.deepStrictEqual(s.reached, []); assert.strictEqual(s.pending, null);
  s = api.alarmStateOf(small, recsOf(5), [], {});
  assert.deepStrictEqual(s.reached, [50]); assert.strictEqual(s.pending, 50);
});

// 10. 出せない理由
ok("出せない理由", () => {
  const r = (part, recs) => api.alarmStateOf(part, recs, [], {}).reason;
  assert.strictEqual(r(Object.assign({}, part100, { unitPrice: 0 }), recsOf(10)), "no-price");
  assert.strictEqual(r(Object.assign({}, part100, { qty: 0 }), recsOf(10)), "no-price");
  assert.strictEqual(r(Object.assign({}, part100, { assigneeType: "outsource", assignee: "v1" }), recsOf(10)), "not-team");
  assert.strictEqual(r(Object.assign({}, part100, { assignee: "未割当" }), recsOf(10)), "not-team");
  assert.strictEqual(r(Object.assign({}, part100, { closedAt: "2027-02-20" }), recsOf(10)), "done");
  assert.strictEqual(r(part100, []), "no-records");
  assert.strictEqual(r(Object.assign({}, part100, { kind: "sample" }), recsOf(10)), "sample");
  assert.strictEqual(r(Object.assign({}, part100, { assignee: "サンプルチーム" }), recsOf(10)), "sample");
  assert.strictEqual(r(Object.assign({}, part100, { assignee: "Dチーム" }), recsOf(10)), "no-target"); // 1〜3月のDチームは目標なし
  assert.strictEqual(r(part100, [{ id: "r1", partId: "p1", date: "2028-02-01", hours: 10 }]), "no-target"); // 表に無い年
  // 出せないときも実際の時間は返す（品番の画面で使う）
  const s = api.alarmStateOf(Object.assign({}, part100, { unitPrice: 0 }), recsOf(10), [], {});
  assert.strictEqual(s.hours, 10); assert.strictEqual(s.expectedHours, null); assert.strictEqual(s.ratio, null);
});

console.log("alarmCalc: すべて成功（" + n + "件）");
