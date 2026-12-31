// 生産スケジュール（作業日を選ぶ方式）の共通ロジックの単体テスト
// ビルド環境を導入しない方針のため、sewing-tracker.jsx から関数ソースを
// そのまま抽出して Node で実行する。実行: node tests/schedCalc.test.js
"use strict";
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "sewing-tracker.jsx"), "utf8");

// function 宣言を波かっこの対応で抽出する（Babel不要・単一ファイル維持のため）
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

// 1行の const 定義を行ごと抽出する
function extractConstLine(name) {
  const m = new RegExp("^const " + name + " = .*$", "m").exec(src);
  if (!m) throw new Error(name + " が見つかりません");
  return m[0];
}

// const 定義（COMPANY_CALENDAR_DEFAULTS）をオブジェクトリテラルとして抽出する
function extractConstObj(name) {
  const start = src.indexOf("const " + name + " = {");
  if (start < 0) throw new Error(name + " が見つかりません");
  let i = src.indexOf("{", start), open = i, depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (depth === 0) break; }
  }
  return eval("(" + src.slice(open, i + 1) + ")");
}

/* eslint-disable no-eval */
const FNS = ["ymdLocal", "addDaysStr", "isWorkday", "expandLegacySched", "workdaysBack", "schedTargetOf", "schedDaysOf",
  "schedPerDayOf", "schedNeedDays", "calcEndDate", "schedPropose", "schedPlanQty", "schedProgress", "teamLoadByDay"];
// 互いに依存するので、まとめて同じスコープで評価する
const F = new Function(
  extractConstLine("SCHED_TARGET_BACK_DAYS") + "\n" + extractConstLine("SCHED_LOAD_WARN") + "\n" +
  FNS.map(extractFn).join("\n") +
  "\nreturn { " + FNS.join(", ") + ", SCHED_TARGET_BACK_DAYS, SCHED_LOAD_WARN };"
)();
const CAL = extractConstObj("COMPANY_CALENDAR_DEFAULTS");

let failed = 0;
function eq(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log((ok ? "OK " : "NG ") + label + (ok ? "" : "  actual=" + JSON.stringify(actual) + " expected=" + JSON.stringify(expected)));
}

eq("定数 目標は7稼働日前", F.SCHED_TARGET_BACK_DAYS, 7);
eq("定数 注意色は3品番以上", F.SCHED_LOAD_WARN, 3);

// ── workdaysBack ──
// 納期 2026-08-24 から前へ1日ずつ、isWorkday で稼働日だけを数える
const counted = [];
for (let d = F.addDaysStr("2026-08-24", -1); counted.length < 7; d = F.addDaysStr(d, -1)) {
  if (F.isWorkday(d, CAL)) counted.push(d);
}
// 8/23は休業、8/22(土)は一覧に無いので稼働日、8/9〜8/16はお盆休み
eq("数えた7稼働日", counted, ["2026-08-22", "2026-08-21", "2026-08-20", "2026-08-19", "2026-08-18", "2026-08-17", "2026-08-08"]);
eq("7稼働日前（お盆をまたぐ）", F.workdaysBack("2026-08-24", 7, CAL), "2026-08-08");
eq("基準日自身は数えない", F.workdaysBack("2026-08-24", 1, CAL), "2026-08-22");
eq("0日なら基準日のまま", F.workdaysBack("2026-08-24", 0, CAL), "2026-08-24");
eq("未登録年は全日稼働", F.workdaysBack("2028-01-12", 7, CAL), "2028-01-05");

// ── schedTargetOf ──
eq("目標の指定あり", F.schedTargetOf({ deadline: "2026-08-24", sched: { target: "2026-08-20" } }, CAL), "2026-08-20");
eq("納期から自動", F.schedTargetOf({ deadline: "2026-08-24" }, CAL), "2026-08-08");
eq("target が null なら自動", F.schedTargetOf({ deadline: "2026-08-24", sched: { target: null } }, CAL), "2026-08-08");
eq("納期なし", F.schedTargetOf({ deadline: null }, CAL), null);

// ── expandLegacySched / schedDaysOf ──
eq("旧データ: 休業日を飛ばして日数ぶん", F.expandLegacySched("2026-08-07", 4, CAL), ["2026-08-07", "2026-08-08", "2026-08-17", "2026-08-18"]);
eq("旧データ: 開始日のみ", F.expandLegacySched("2026-08-07", null, CAL), ["2026-08-07"]);
eq("旧データ: なし", F.expandLegacySched(null, 5, CAL), []);
eq("sched があればそちら（重複除去・昇順）", F.schedDaysOf({ ganttStart: "2026-08-07", ganttDays: 3, sched: { days: ["2026-08-20", "2026-08-18", "2026-08-20"] } }, CAL), ["2026-08-18", "2026-08-20"]);
eq("sched の days が空なら未配置（旧データに戻らない）", F.schedDaysOf({ ganttStart: "2026-08-07", ganttDays: 3, sched: { days: [] } }, CAL), []);
eq("sched が無ければ旧データを展開", F.schedDaysOf({ ganttStart: "2026-08-07", ganttDays: 2 }, CAL), ["2026-08-07", "2026-08-08"]);
const src0 = { sched: { days: ["2026-08-18"] } };
F.schedDaysOf(src0, CAL).push("x");
eq("写しを返す（元は変わらない）", src0.sched.days, ["2026-08-18"]);

// ── schedPerDayOf / schedNeedDays ──
const sheets = [{ partId: "a", targetPerDay: "15" }, { partId: "b", targetPerDay: "" }];
eq("sched.perDay が優先", F.schedPerDayOf({ id: "a", sched: { perDay: 20 } }, sheets), { value: 20, source: "sched" });
eq("工程表の値", F.schedPerDayOf({ id: "a", sched: { perDay: null } }, sheets), { value: 15, source: "kotei" });
eq("工程表が空欄", F.schedPerDayOf({ id: "b" }, sheets), { value: null, source: null });
eq("工程表が無い", F.schedPerDayOf({ id: "c" }, undefined), { value: null, source: null });
eq("不正な perDay は工程表へ", F.schedPerDayOf({ id: "a", sched: { perDay: -1 } }, sheets), { value: 15, source: "kotei" });
eq("必要日数は切り上げ", F.schedNeedDays(100, 15), 7);
eq("割り切れる", F.schedNeedDays(90, 15), 6);
eq("受注数0", F.schedNeedDays(0, 15), null);
eq("1日目標なし", F.schedNeedDays(100, null), null);
eq("数値でない", F.schedNeedDays("abc", 15), null);

// ── schedPropose ──
eq("目標を含む3日", F.schedPropose("2026-08-21", 3, CAL, "2026-08-01"), { days: ["2026-08-19", "2026-08-20", "2026-08-21"], late: 0 });
eq("休業日を飛ばす", F.schedPropose("2026-08-18", 4, CAL, "2026-08-01"), { days: ["2026-08-07", "2026-08-08", "2026-08-17", "2026-08-18"], late: 0 });
eq("目標が休業日", F.schedPropose("2026-08-23", 2, CAL, "2026-08-01"), { days: ["2026-08-21", "2026-08-22"], late: 0 });
eq("最初の日が今日ちょうどなら前進しない", F.schedPropose("2026-08-21", 3, CAL, "2026-08-19"), { days: ["2026-08-19", "2026-08-20", "2026-08-21"], late: 0 });
eq("今日より前になるので前進・超過2日", F.schedPropose("2026-08-21", 4, CAL, "2026-08-20"), { days: ["2026-08-20", "2026-08-21", "2026-08-22", "2026-08-24"], late: 2 });
eq("目標が過去なら全部超過", F.schedPropose("2026-08-07", 2, CAL, "2026-08-20"), { days: ["2026-08-20", "2026-08-21"], late: 2 });
eq("目標なし", F.schedPropose(null, 3, CAL, "2026-08-01"), { days: [], late: 0 });
eq("必要日数なし", F.schedPropose("2026-08-21", null, CAL, "2026-08-01"), { days: [], late: 0 });

// ── schedPlanQty ──
const d3 = ["2026-08-19", "2026-08-20", "2026-08-21"];
eq("100枚3日は34/33/33", F.schedPlanQty(100, d3), { "2026-08-19": 34, "2026-08-20": 33, "2026-08-21": 33 });
eq("作業日なし", F.schedPlanQty(100, []), {});
eq("受注数なし", F.schedPlanQty(0, d3), {});

// ── schedProgress ──
const part = { qty: 100, deadline: "2026-08-24" };
const plan = F.schedPlanQty(100, d3);
eq("作業日なしは none", F.schedProgress(part, [], {}, 10, "2026-08-20").status, "none");
eq("受注数に達したら done", F.schedProgress(part, d3, plan, 100, "2026-08-19").status, "done");
eq("予定より少なければ behind", F.schedProgress(part, d3, plan, 53, "2026-08-20", CAL),
  { planned: 67, done: 53, diff: -14, status: "behind", lastDay: "2026-08-21", target: "2026-08-08" });
eq("予定どおりは ok", F.schedProgress(part, d3, plan, 67, "2026-08-20").status, "ok");
eq("先行も ok", F.schedProgress(part, d3, plan, 90, "2026-08-20").diff, 23);
eq("開始前の予定は0", F.schedProgress(part, d3, plan, 0, "2026-08-18").planned, 0);
eq("cal 省略時は指定した目標だけ", F.schedProgress({ qty: 100, sched: { target: "2026-08-20" } }, d3, plan, 0, "2026-08-18").target, "2026-08-20");

// ── teamLoadByDay ──
const parts = [
  { assignee: "A", assigneeType: "team", d: ["2026-08-20", "2026-08-21", "2026-09-01"] },
  { assignee: "A", assigneeType: "team", d: ["2026-08-20"] },
  { assignee: "B", assigneeType: "team", d: ["2026-08-20"] },
  { assignee: "A", assigneeType: "outsource", d: ["2026-08-20"] },
];
eq("チームと月で絞って数える", F.teamLoadByDay(parts, "A", "2026-08", (p) => p.d), { "2026-08-20": 2, "2026-08-21": 1 });
eq("別の月", F.teamLoadByDay(parts, "A", "2026-09", (p) => p.d), { "2026-09-01": 1 });

// ── 追加の境界ケース ──
eq("target が空文字なら自動", F.schedTargetOf({ deadline: "2026-08-24", sched: { target: "" } }, CAL), "2026-08-08");
const legacy = { ganttStart: "2026-08-07", ganttDays: 2 };
eq("sched が {} なら旧データ展開", F.schedDaysOf(Object.assign({ sched: {} }, legacy), CAL), ["2026-08-07", "2026-08-08"]);
eq("days が null なら旧データ展開", F.schedDaysOf(Object.assign({ sched: { days: null } }, legacy), CAL), ["2026-08-07", "2026-08-08"]);
eq("days が空配列なら空", F.schedDaysOf(Object.assign({ sched: { days: [] } }, legacy), CAL), []);
eq("年またぎの逆算", F.workdaysBack("2027-01-12", 7, CAL), "2026-12-26");
// 8/23 は目標も今日も休業日。8/24 から前進する
eq("目標・今日が休業日なら次の稼働日へ前進", F.schedPropose("2026-08-23", 2, CAL, "2026-08-23"), { days: ["2026-08-24", "2026-08-25"], late: 2 });
eq("枚数が日数より少ないと後ろの日は0", F.schedPlanQty(2, ["a", "b", "c"]), { a: 1, b: 1, c: 0 });
eq("作業日が空なら完成済みでも none", F.schedProgress({ qty: 100 }, [], {}, 100, "2026-08-20").status, "none");
eq("受注数0で作業日あり", F.schedProgress({ qty: 0 }, d3, F.schedPlanQty(0, d3), 0, "2026-08-20").status, "ok");
eq("1日目標が文字列なら null", F.schedNeedDays(100, "abc"), null);
eq("1日目標0なら null", F.schedNeedDays(100, 0), null);
[["2026-08-07", 4], ["2026-12-25", 5], ["2026-04-28", 6]].forEach(([s, n]) => {
  const days = F.expandLegacySched(s, n, CAL);
  eq("旧データ展開の最終日は calcEndDate と一致 " + s + " / " + n, days[days.length - 1], F.calcEndDate(s, n, CAL));
});
eq("assigneeType が欠けた品番は数え、外注は数えない", F.teamLoadByDay([
  { assignee: "A", d: ["2026-08-20"] },
  { assignee: "A", assigneeType: "outsource", d: ["2026-08-20"] },
], "A", "2026-08", (p) => p.d), { "2026-08-20": 1 });
const long = F.schedPropose("2026-08-21", 500, CAL, "2026-08-01");
eq("400日で打ち切り", [long.days.length > 0, long.days.length <= 400, long.late >= 0], [true, true, true]);

console.log(failed ? "\n" + failed + " 件失敗" : "\nすべて成功");
process.exit(failed ? 1 : 0);
