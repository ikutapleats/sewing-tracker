const { useState, useMemo, useEffect, useCallback, useRef } = React;

const GAS_URL = "https://script.google.com/macros/s/AKfycbxN7_GWK5xxPJm79eq2uvA1AIVRI6x_g0fD1HHng_Eyo51JEw5JVC3021iYYz_Y3yjxcw/exec";

// Dチームは 2027年4月にできる。「サンプルチーム」は社内では「Sチーム」と呼ぶが、保存済みデータと合わなくなるため名前は変えない
const TEAMS = ["Aチーム", "Bチーム", "Cチーム", "Dチーム", "サンプルチーム"];
const TEAM_COLORS = {
  "Aチーム": "#3b6fd4",
  "Bチーム": "#2a7a2a",
  "Cチーム": "#c25000",
  "Dチーム": "#0f7b8a",
  "サンプルチーム": "#7a2a7a",
};
const STATUSES = ["未着手", "裁断済み", "仕掛り中", "完了"];

// ── 日付の文字列づくり（ここ1か所にまとめる） ──
// Date を、端末の日付（日本時間）で "YYYY-MM-DD" にする。
// 注意: toISOString() は UTC の日付を返すので、日本では1日前にずれることがある
// （朝9時前の「今日」が前日になる／0時ちょうどの日付が前日になる）。日付づくりには使わないこと。
function ymdLocal(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
// 今日（端末の日付）
function today() { return ymdLocal(new Date()); }
// 未来の日付かどうか（完了日のチェック用。当日は未来ではない）
function isFutureDate(ds) { return !!ds && ds > today(); }
// 今日からn日前
function daysAgo(n) { return addDaysStr(today(), -n); }
// 日付文字列(YYYY-MM-DD)をn日ずらす。成績表と個人推移で前期比の期間定義を一致させるため共通化
function shiftDate(ds, n) { return addDaysStr(ds, n); }
function genId() { return Math.random().toString(36).slice(2, 9); }
function fmt(d) { return d ? d.slice(5).replace("-", "/") : "—"; }
function diffDays(a, b) {
  if (!a || !b) return null;
  return Math.ceil((new Date(b) - new Date(a)) / 86400000);
}
// 一覧をキーごとに束ねる（完了ボックス・サンプル管理の月別グループで共用）
function groupByKey(items, keyOf) {
  const groups = {};
  items.forEach((p) => { const k = keyOf(p); (groups[k] = groups[k] || []).push(p); });
  return groups;
}
// "YYYY-MM" → "YYYY年M月"。それ以外のキー（未設定など）はそのまま返す
function ymLabel(k) { return /^\d{4}-\d{2}$/.test(k) ? k.slice(0, 4) + "年" + (+k.slice(5)) + "月" : k; }
// 月キーを新しい順に並べ、日付のないグループ（noDateKey）は最後に置く
function sortMonthKeys(keys, noDateKey) {
  const months = keys.filter((k) => k !== noDateKey).sort().reverse();
  return keys.indexOf(noDateKey) >= 0 ? months.concat([noDateKey]) : months;
}

const EMPTY_DATA = {
  parts: [], records: [], qtyRecords: [], members: [], vendors: [], brands: [], monthlyTargets: {}, saidanReports: [], koteiSheets: [], koteiRecords: [], companyCalendar: {},
  // MQ分析用の設定（閲覧コード・チーム別平均時給・段階2用の月次経費の入れ物）。未保存でも安全に動くよう空オブジェクトを既定にする
  mqSettings: {},
  // 途中アラームの確認の記録（品番×段階ごとに1件）
  alarmNotes: [],
};

// ── ガントチャート（生産スケジュール）────────────────────────────
// 会社カレンダー: 年をキー、休業日(YYYY-MM-DD)の配列を値とする。判定は「一覧にあるか」だけで、
// 曜日・祝日のルール判定はしない（稼働土曜が年24日あり、ルール化は破綻するため）。
// 2026年の初期データは実カレンダーxlsxの緑塗りセルから抽出した101日。
// 11/3(文化の日)は稼働日で正しい。2026年末の休業(12/27〜31)は2027年カレンダーxlsxに載っていた分を追加した。
// 2027年も同じく実カレンダーxlsxの緑塗りセルから抽出した100日（稼働土曜23日、11/23(勤労感謝の日)と12/26(日)は塗りなしのため稼働扱い）。
const COMPANY_CALENDAR_DEFAULTS = {
  "2026": ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04", "2026-01-11", "2026-01-12", "2026-01-18", "2026-01-24", "2026-01-25", "2026-02-01", "2026-02-07", "2026-02-08", "2026-02-11", "2026-02-15", "2026-02-22", "2026-02-23", "2026-03-01", "2026-03-07", "2026-03-08", "2026-03-15", "2026-03-20", "2026-03-21", "2026-03-22", "2026-03-29", "2026-04-04", "2026-04-05", "2026-04-11", "2026-04-12", "2026-04-18", "2026-04-19", "2026-04-25", "2026-04-26", "2026-04-29", "2026-05-02", "2026-05-03", "2026-05-04", "2026-05-05", "2026-05-06", "2026-05-10", "2026-05-16", "2026-05-17", "2026-05-24", "2026-05-30", "2026-05-31", "2026-06-07", "2026-06-13", "2026-06-14", "2026-06-21", "2026-06-27", "2026-06-28", "2026-07-05", "2026-07-12", "2026-07-18", "2026-07-19", "2026-07-20", "2026-07-26", "2026-08-02", "2026-08-09", "2026-08-10", "2026-08-11", "2026-08-12", "2026-08-13", "2026-08-14", "2026-08-15", "2026-08-16", "2026-08-23", "2026-08-30", "2026-09-05", "2026-09-06", "2026-09-13", "2026-09-19", "2026-09-20", "2026-09-21", "2026-09-22", "2026-09-23", "2026-09-27", "2026-10-03", "2026-10-04", "2026-10-10", "2026-10-11", "2026-10-12", "2026-10-17", "2026-10-18", "2026-10-24", "2026-10-25", "2026-10-31", "2026-11-01", "2026-11-02", "2026-11-07", "2026-11-08", "2026-11-14", "2026-11-15", "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-28", "2026-11-29", "2026-12-06", "2026-12-12", "2026-12-13", "2026-12-20", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"],
  "2027": ["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-10", "2027-01-11", "2027-01-17", "2027-01-23", "2027-01-24", "2027-01-31", "2027-02-06", "2027-02-07", "2027-02-11", "2027-02-14", "2027-02-21", "2027-02-23", "2027-02-28", "2027-03-06", "2027-03-07", "2027-03-14", "2027-03-20", "2027-03-21", "2027-03-22", "2027-03-28", "2027-04-03", "2027-04-04", "2027-04-10", "2027-04-11", "2027-04-17", "2027-04-18", "2027-04-24", "2027-04-25", "2027-04-29", "2027-04-30", "2027-05-01", "2027-05-02", "2027-05-03", "2027-05-04", "2027-05-05", "2027-05-09", "2027-05-15", "2027-05-16", "2027-05-22", "2027-05-23", "2027-05-29", "2027-05-30", "2027-06-06", "2027-06-12", "2027-06-13", "2027-06-20", "2027-06-26", "2027-06-27", "2027-07-04", "2027-07-11", "2027-07-17", "2027-07-18", "2027-07-19", "2027-07-25", "2027-07-31", "2027-08-01", "2027-08-08", "2027-08-11", "2027-08-12", "2027-08-13", "2027-08-14", "2027-08-15", "2027-08-16", "2027-08-22", "2027-08-29", "2027-09-04", "2027-09-05", "2027-09-12", "2027-09-18", "2027-09-19", "2027-09-20", "2027-09-23", "2027-09-26", "2027-10-02", "2027-10-03", "2027-10-09", "2027-10-10", "2027-10-11", "2027-10-16", "2027-10-17", "2027-10-23", "2027-10-24", "2027-10-30", "2027-10-31", "2027-11-03", "2027-11-06", "2027-11-07", "2027-11-14", "2027-11-20", "2027-11-21", "2027-11-22", "2027-11-27", "2027-11-28", "2027-12-05", "2027-12-11", "2027-12-12", "2027-12-19"],
};
// 保存済みカレンダー（data.companyCalendar）に内蔵初期値を下敷きとして重ねる。
// 保存済みの年は保存値が優先。未保存でも内蔵の 2026・2027 年分は動く。
function effectiveCalendar(data) {
  const cal = (data && data.companyCalendar && typeof data.companyCalendar === "object") ? data.companyCalendar : {};
  return Object.assign({}, COMPANY_CALENDAR_DEFAULTS, cal);
}
// 休業日判定: 一覧にあるかどうかだけ。未登録年は稼働扱い（ガント側で警告を出す）
function isWorkday(dateStr, companyCalendar) {
  const list = companyCalendar[dateStr.slice(0, 4)];
  if (!list) return true;
  return list.indexOf(dateStr) < 0;
}
function addDaysStr(dateStr, n) {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + n);
  return ymdLocal(d);
}
// 開始日から「稼働日数」ぶん進めた完了予定日（開始日が稼働日なら1日目と数える）。
// 完了予定日は保存しない: 真実は開始日+稼働日数+会社カレンダーだけ（カレンダー修正で全バーが自動追随）。
// アプリ本体では使わなくなった（作業日方式へ移行）。旧データの展開 expandLegacySched とテストが使うので残す
function calcEndDate(startStr, workDays, companyCalendar) {
  let cur = startStr, counted = 0, guard = 0;
  while (guard++ < 200) {
    if (isWorkday(cur, companyCalendar)) counted++;
    if (counted >= workDays) return cur;
    cur = addDaysStr(cur, 1);
  }
  return cur;
}
// ── 生産スケジュール（作業日を選ぶ方式）の共通ロジック ─────────────
// すべて純粋関数（tests/schedCalc.test.js の対象）。
// 予定・進捗は保存しない。常に計算で出す。集計・売上には使わない
// 納期の稼働日7日前を目標完了日にする（社長決定 2026-12-31）
const SCHED_TARGET_BACK_DAYS = 7;
// チームの同じ日の作業品番がこの数以上なら注意色にする
const SCHED_LOAD_WARN = 3;

// 旧方式（開始日＋稼働日数）を作業日の配列にする。sched が無い品番の表示用（保存はしない）
function expandLegacySched(ganttStart, ganttDays, cal) {
  if (!ganttStart) return [];
  const n = parseInt(ganttDays, 10);
  if (!(n > 0)) return [ganttStart];
  const days = [];
  let cur = ganttStart, guard = 0;
  // calcEndDate と同じ数え方（休業日は飛ばす・上限200日）
  while (guard++ < 200 && days.length < n) {
    if (isWorkday(cur, cal)) days.push(cur);
    cur = addDaysStr(cur, 1);
  }
  return days;
}
// 基準日から稼働日を n 日さかのぼった日。基準日自身は数えない。休業日は飛ばす（上限400日）
function workdaysBack(dateStr, n, cal) {
  let cur = dateStr, counted = 0, guard = 0;
  while (counted < n && guard++ < 400) {
    cur = addDaysStr(cur, -1);
    if (isWorkday(cur, cal)) counted++;
  }
  return cur;
}
// 品番の目標完了日。sched.target があればそれ、無ければ納期の稼働日7日前。納期が無ければ null
function schedTargetOf(part, cal) {
  if (part.sched && part.sched.target) return part.sched.target;
  return part.deadline ? workdaysBack(part.deadline, SCHED_TARGET_BACK_DAYS, cal) : null;
}
// 品番の作業日（重複なし・昇順の写し）。sched が無い品番は旧データから展開する
function schedDaysOf(part, cal) {
  if (part.sched && Array.isArray(part.sched.days)) {
    return part.sched.days.filter((d, i, a) => d && a.indexOf(d) === i).sort();
  }
  return expandLegacySched(part.ganttStart, part.ganttDays, cal);
}
// 1日目標枚数（チームで1日に作る枚数）。sched.perDay ＞ 工程表の targetPerDay の順。どちらも無ければ null
function schedPerDayOf(part, koteiSheets) {
  const own = Number(part.sched && part.sched.perDay);
  if (own > 0) return { value: own, source: "sched" };
  const sheet = (koteiSheets || []).find((s) => s.partId === part.id);
  const kv = Number(sheet && sheet.targetPerDay);
  if (kv > 0) return { value: kv, source: "kotei" };
  return { value: null, source: null };
}
// 必要日数 = 受注数 ÷ 1日目標（切り上げ）。どちらかが1未満・数値でないなら null
function schedNeedDays(qty, perDay) {
  const q = Number(qty), d = Number(perDay);
  if (!(q >= 1) || !(d >= 1)) return null;
  return Math.ceil(q / d);
}
// 目標完了日を最終日として、稼働日を needDays 日ぶんさかのぼって提案する。
// 最初の日が fromDate（今日）より前になるときは fromDate から前進して取り直し、
// 目標を超えた稼働日数を late に入れる（late が1以上なら「このままだと目標に間に合わない」）
function schedPropose(target, needDays, cal, fromDate) {
  if (!target || !(needDays >= 1)) return { days: [], late: 0 };
  const days = [];
  let cur = target, guard = 0;
  while (guard++ < 400 && days.length < needDays) {
    if (isWorkday(cur, cal)) days.unshift(cur);
    cur = addDaysStr(cur, -1);
  }
  if (!fromDate || !days.length || days[0] >= fromDate) return { days: days, late: 0 };
  const fwd = [];
  cur = fromDate; guard = 0;
  while (guard++ < 400 && fwd.length < needDays) {
    if (isWorkday(cur, cal)) fwd.push(cur);
    cur = addDaysStr(cur, 1);
  }
  return { days: fwd, late: fwd.filter((d) => d > target).length };
}
// 作業日ごとの予定枚数。受注数を日数で均等に割り、余りは前の日から1枚ずつ足す
function schedPlanQty(qty, days) {
  const plan = {};
  const q = Number(qty);
  if (!(q > 0) || !days || !days.length) return plan;
  const sorted = days.slice().sort();
  const base = Math.floor(q / sorted.length);
  const rest = q - base * sorted.length;
  sorted.forEach((d, i) => { plan[d] = base + (i < rest ? 1 : 0); });
  return plan;
}
// 今日までの予定累計と完成枚数を比べる。status は none / done / behind / ok（先行も ok）。
// cal を渡すと目標完了日の自動計算もする。省略時は手で指定した目標だけを返す
function schedProgress(part, days, planQty, completedQty, todayStr, cal) {
  const list = days || [];
  const done = Number(completedQty) || 0;
  const qty = Number(part.qty) || 0;
  let planned = 0;
  list.forEach((d) => { if (d <= todayStr) planned += (planQty && planQty[d]) || 0; });
  const diff = done - planned;
  let status = "ok";
  if (!list.length) status = "none";
  else if (qty > 0 && done >= qty) status = "done";
  else if (diff < 0) status = "behind";
  const lastDay = list.length ? list.slice().sort()[list.length - 1] : null;
  const target = cal ? schedTargetOf(part, cal) : ((part.sched && part.sched.target) || null);
  return { planned: planned, done: done, diff: diff, status: status, lastDay: lastDay, target: target };
}
// その月の各日に、チームが作業予定の品番数。monthStr は "YYYY-MM"、daysOfFn は品番の作業日を返す関数
function teamLoadByDay(parts, team, monthStr, daysOfFn) {
  const load = {};
  parts.forEach((p) => {
    if (p.assigneeType === "outsource" || p.assignee !== team) return;
    daysOfFn(p).forEach((d) => {
      if (d.indexOf(monthStr) === 0) load[d] = (load[d] || 0) + 1;
    });
  });
  return load;
}
// ガントの配色: 完了=緑 / 納期=赤 / 休業列=グレー（作業日のマスは iquta 青の CSS 変数を使う）
const GANTT_GREEN = "#1e8e3e", GANTT_RED = "#d93025", GANTT_OFF = "#eceef3";

// 指示枚数（色 × サイズ）: 品番マスターが唯一の情報源。裁断報告書・工程分析表はここを引く。
// 形は koteiSheet の colors と揃える（counts は sizes と位置で対応）。
const PLAN_SIZES_DEFAULT = ["XS", "S", "M", "L"];
function emptyPlan() { return { sizes: PLAN_SIZES_DEFAULT.slice(), colors: [{ name: "", counts: PLAN_SIZES_DEFAULT.map(function () { return ""; }) }] }; }
function normPlan(plan) {
  if (!plan || !Array.isArray(plan.sizes) || !plan.sizes.length || !Array.isArray(plan.colors) || !plan.colors.length) return emptyPlan();
  const sizes = plan.sizes.map(function (s) { return s == null ? "" : ("" + s); });
  const colors = plan.colors.map(function (c) {
    return { name: (c && c.name) || "", counts: sizes.map(function (_, i) { return (c && c.counts && c.counts[i] != null) ? ("" + c.counts[i]) : ""; }) };
  });
  return { sizes: sizes, colors: colors };
}
function planTotal(plan) {
  const p = normPlan(plan); let t = 0;
  p.colors.forEach(function (c) { c.counts.forEach(function (v) { const n = parseInt(v, 10); if (!isNaN(n)) t += n; }); });
  return t;
}
// 意味のある指示が入っているか（色名か枚数のどれかがある）。裁断報告書のグリッド表示可否に使う。
function planHasData(plan) {
  if (!plan || !Array.isArray(plan.colors)) return false;
  return plan.colors.some(function (c) { return (c && c.name) || (c && Array.isArray(c.counts) && c.counts.some(function (v) { return ("" + (v == null ? "" : v)).trim() !== ""; })); });
}

const INIT_UI = {
  screen: "home", selectedTeam: null, userRole: null,
  // 途中アラーム: alarmDlg は進み具合の入力欄（{ partId, level, ... }）、alarmNotice は作業記録の保存直後に出す1行、alarmAdminForm は管理者画面の目標表の編集中の値
  alarmDlg: null, alarmNotice: null, alarmAdminForm: null,
  addPartForm: { partNo: "", partName: "", unitPrice: "", pleatsPrice: "", qty: "", estMinPerUnit: "", deadline: "", status: "未着手", note: "", assignee: "未割当", assigneeType: "team", vendorId: "", sellPrice: "", vendorPrice: "", brandId: "", workMonth: today().slice(0, 7), plan: emptyPlan(), sampleId: null },
  editPartForm: null,
  memberForm: { memberId: "", partId: "", hours: "", other: "", otherOn: false, date: today() },
  // 完成枚数のまとめ入力（リーダー画面）。vals は 品番ID → 入力中の文字列。other は「ほかの日」の日付欄を開いているか。date は "" なら記録時点の今日（画面を開いたまま日付をまたいでも前日に入らないように）
  qtyQuick: { date: "", vals: {}, other: false },
  addMemberForm: { name: "" }, addVendorForm: { name: "" },
  targetForm: { month: today().slice(0, 7), team: TEAMS[0], sales: "", members: "", workDays: "", hoursPerDay: "" },
  activePartId: null, masterFilter: "all", summaryMonth: today().slice(0, 7),
  editMemberId: null, editMemberName: "", editVendorId: null, editVendorName: "",
  editBrandId: null, editBrandName: "",
  addBrandForm: { name: "" },
  prevScreen: "master",
  dashFilter: "active",
  selectedBrandId: null,
  activeBrandId: null,
  activeMemberId: null,
  activeVendorId: null,
  calMonth: null,
  calSelectedDate: null,
  saidanPartId: null,
  saidanForm: null,
  teamMonthTeam: null,
  teamMonthMonth: null,
  estPeople: 1,
  salesMonth: null,
  salesTeam: "all",
  salesSelectedDate: null,
  sampleForm: null, // サンプル編集の入力値。量産見積もり欄は sampleForm.quote（sewMin・secondaryYen・secondaryNote・lotQty の文字列）
  sampleDetailId: null, // サンプル詳細（ズレ比較）で開いているサンプルの id
  quoteForm: null, // MQ設定画面の見積もり係数の編集中の値（文字列）
  quoteSaved: false, // MQ設定画面で係数を保存した直後の表示
  koteiPartId: null,
  koteiReturn: "part_detail",
  koteiSearch: "",
  koteiPhCat: "アイロン",
  koteiPhInput: "",
  koteiDrag: null,
  koteiPartsInput: "",
  koteiPartsDrag: null,
  kEntryMode: "hours",
  kEntryPartId: "",
  kEntryQty: {},
  kEntryOff: {},
  kEntryOpen: {},
  kFixOpen: {},   // 記録一覧で開いている入力まとまり
  kFixDlg: null,  // 枚数修正ダイアログ { ids, title, sub, scope, qty }
  kFixProg: null, // 修正の進捗 { done, total, err }
  dupAsk: false,   // 二重登録の確認ダイアログを出しているか（作業記録画面）
  qtyFixDlg: null, // 完成枚数の訂正ダイアログ { id, partId, qty, date, err, busy, confirmDel }（qty は入力中の文字列）
  recFixDlg: null, // 作業時間の訂正ダイアログ { id, hours, err, busy, newRec, added, confirmDel }
  vvAxis: "member",
  vvPeriod: "month",
  vvMonth: today().slice(0, 7),
  vvDay: today(),
  vvFrom: daysAgo(6), // 期間で見るの初期値: 過去1週間
  vvTo: today(),
  vvExpanded: {},
  msFrom: daysAgo(6), msTo: today(), msSort: "rate", // 成績表（管理者向け）
  mtMemberId: null, // 個人推移画面の対象メンバー
  ganttMonth: null, // 生産スケジュール（ガント）の表示月 YYYY-MM
  ganttTeam: null, // ガントの絞り込みチーム。null = 全チーム（社長用）
  ganttLock: false, // true のときは ganttTeam 以外の品番を編集できない（リーダーから入ったとき）
  schedEdit: null, // スケジュール編集画面 { partId, month, target, perDay, days: {date: true}, back }
  ganttDlDate: null, // 納期行バッジで選択中の日（YYYY-MM-DD）。null=ポップオーバー非表示
  ccalMonth: null, // 会社カレンダー設定の表示月 YYYY-MM
  kbMode: "month", kbSearch: "", kbOpen: null, // 完了ボックス（表示切替・検索・グループ開閉。null=先頭のみ開く）
  smOpen: null, // サンプル管理 月グループ開閉（null=最新月のみ開く）
  kaTeams: [], kaMonth: "all", kaSort: "closed", // 完了分析（チーム絞り込み=複数選択の配列・空なら「全体」／納品月絞り込み・並び順）
  kaDetailId: null, // 完了分析: 詳細グラフ画面を表示中の品番ID（nullなら非表示）
  kaDetailFrom: null, // 詳細グラフ画面の戻り先（"kanryo_analysis" or "kanryo_box"。null=完了分析）
  kaBrand: "all", kaFrom: "", kaTo: "", // 完了分析（客先絞り込み・期間指定の開始日/終了日）
  kaShareMoney: true, // 共有出力: 金額を表示するか
  // MQ分析（段階1: 経費の代わりにチーム別平均時給×時間の人件費を使う。閲覧コード付き）
  mqTab: "all", mqMonth: "all", mqFrom: "", mqTo: "", mqPartId: null,
  mqCodeInput: "", mqCodeError: false, mqInitCode: "", mqUnlockTick: 0, mqSettingsForm: null,
  epVOpen: false, // 品番編集フォームの「変動費(MQ分析用)」折りたたみの開閉
  closeDateFor: null, closeDateInput: "", // 品番詳細の「完了にする」の完了日入力（対象品番ID・入力値。空=今日）
};

async function gasSave(data) {
  const json = JSON.stringify(data);
  const res = await fetch(GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ action: "save", data: json }),
  });
  const result = await res.json();
  if (result.status !== "saved") throw new Error("save failed: " + JSON.stringify(result));
}

// ── 保存失敗の安全網 ──
// 失敗した書き込みペイロードを端末(localStorage)に保持し（リロードしても消えない）、
// 「再試行」ボタン・起動時の自動再送で再送できるようにする。
// GASは応答が遅い/失敗に見えても書き込み自体は成功していることがあるため、再送で
// シートに二重行ができ得るが、読み込み時のID重複排除で画面・集計は正しく保たれる。
const PENDING_KEY = "iquta-pending-saves";
function loadPending() { try { return JSON.parse(localStorage.getItem(PENDING_KEY) || "[]"); } catch (e) { return []; } }
function storePending(list) { try { localStorage.setItem(PENDING_KEY, JSON.stringify(list)); } catch (e) {} }

// MQ分析ページの閲覧コート通過を端末に記憶するキー。
// 注意: これは簡易ゲートであり、データ自体は全端末に配信されている（見た目を隠すだけ）。
// 個人情報（個人別の時給など）はmqSettingsに絶対に追加してはならない
const MQ_UNLOCK_KEY = "iquta-mq-unlocked";
// チーム別平均時給の初期値（2026-09確定・賃金台帳から算出した社保込み実効時給）と全社平均。
// mqSettingsに保存値があればそちらを優先し、未設定のチームは全社平均(defaultWage)で計算する（0円で無視しない＝人件費の過小計上を防ぐ）。
// 時給は履歴を持たず現在値1本。異動・昇給時はMQ設定画面から上書きする
const MQ_DEFAULT_TEAM_WAGES = { "Aチーム": 1600, "Bチーム": 1700, "Cチーム": 1760, "サンプルチーム": 1920 };
const MQ_DEFAULT_WAGE = 1720;
// MQ設定で時給欄を出すチーム名の一覧。TEAMS固定ではなく、品番の担当チーム・保存済み時給のキーも合わせて動的に列挙する
// （将来プリーツ・パタン等のチームが増えても設定できるようにする。メンバーマスタにはチーム項目が無いため品番側から拾う）
function mqTeamList(parts, teamWages) {
  const set = {};
  TEAMS.forEach((t) => { set[t] = true; });
  (parts || []).forEach((p) => { if (p.assigneeType !== "outsource" && p.assignee && p.assignee !== "未割当") set[p.assignee] = true; });
  Object.keys(teamWages || {}).forEach((t) => { if (t) set[t] = true; });
  return Object.keys(set);
}
// そのチームに使う時給。保存値 > 初期値 > 全社平均 の順。返り値は必ず正の数
function mqWageForTeam(team, mqSettings) {
  const ms = mqSettings || {};
  const dflt = (ms.defaultWage > 0) ? ms.defaultWage : MQ_DEFAULT_WAGE;
  if (!team) return dflt;
  const saved = ms.teamWages && ms.teamWages[team];
  if (typeof saved === "number" && saved > 0) return saved;
  if (MQ_DEFAULT_TEAM_WAGES[team] > 0) return MQ_DEFAULT_TEAM_WAGES[team];
  return dflt;
}

// ── 量産見積もり ────────────────────────────────────────────
// 社長決定 2027-01-02（段方式）。単価＝（縫製＋裁断＋仕上げ）×全体の割増×段の倍率＋2次加工＋柄合わせ裁断。
// 段は ①100枚以上 ②61〜99枚 ③31〜60枚 ④11〜30枚。段が1つ下がるごとに段ごとの割増を重ねて掛ける。
// 10枚以下はサンプル扱いで、サンプル代（1着あたり）をそのまま単価にする（2次加工・柄合わせは足さない）。
// 2次加工と柄合わせ裁断には割増も倍率も掛けない。合計を10円単位で切り上げ（サンプル代は丸めない）。
// 段の境目で総額が逆転することは、社長が承知のうえ。
// 社長決定 2026-12-31。ロットの裁断賃合計が判定額に満たないときは、裁断賃を縫製工賃の 15%（cutLowPct）にする。
// 柄合わせ裁断は無条件で上乗せする（入力した額をそのまま足し、全体の割増も段の倍率も掛けない）。
// ここは既定値。mqSettings.quote に保存値があればそちらを使う（読み出しは quoteSettingsOf の1か所）
const QUOTE_DEFAULTS = {
  yenPerMin: 65,        // 分単価（円/分）
  cutPct: 10,           // 裁断賃（縫製料金に対する %）
  finishPct: 5,         // 仕上げ（縫製料金に対する %）
  cutMinTotal: 35000,   // 裁断賃の合計（1着の裁断賃 × 想定枚数）の判定額（円）。0 なら判定しない
  cutLowPct: 15,        // 裁断賃の合計（通常の裁断率 × 想定枚数）が cutMinTotal を下回るロットは、裁断率をこの値（縫製工賃に対する %）にする
  markupPct: 20, // 全体の割増（%）。縫製＋裁断＋仕上げの合計に、枚数に関係なく必ず掛ける（20 なら ×1.2）
  lotStepPct: 25, // 段ごとの割増（%）。100枚以上を基準に、段が1つ下がるごとにこの率を重ねて掛ける（25 なら ×1.25）
};
const LOT_STEP_MINS = [100, 61, 31, 11]; // 段の区切り（その段の最小枚数）。大きい順。①100枚以上 ②61〜99 ③31〜60 ④11〜30（設定画面には出さない）
const LOT_SAMPLE_MAX = 10; // この枚数以下はサンプル代をそのまま使う（設定画面には出さない）
const LOT_STEP_MAX = 100;  // 段ごとの割増の上限（%）
const MARKUP_MAX = 200;    // 全体の割増の上限（%）
// 枚数が何段目か（0 = ①100枚以上、3 = ④11〜30枚）。枚数が未入力（0以下・数値でない）なら基準の 0。
// LOT_SAMPLE_MAX 以下はサンプル相当なので null。区切りの隙間の小数（10.5 など）は一番下の段にする
function lotStepOf(qty) {
  if (!(qty > 0)) return 0;
  if (qty <= LOT_SAMPLE_MAX) return null;
  const i = LOT_STEP_MINS.findIndex((min) => qty >= min);
  return i < 0 ? LOT_STEP_MINS.length - 1 : i;
}
// 段の倍率（100枚以上を 1 として、段の数だけ段ごとの割増を重ねる）。サンプル相当は null。返り値は丸めない
function lotMulOf(qty, lotStepPct) {
  const step = lotStepOf(qty);
  return step === null ? null : Math.pow(1 + (Number(lotStepPct) || 0) / 100, step);
}
// 段の表示名。区切りの枚数は LOT_STEP_MINS から作る
function lotStepLabel(step) {
  return step === 0 ? LOT_STEP_MINS[0] + "枚以上" : LOT_STEP_MINS[step] + "〜" + (LOT_STEP_MINS[step - 1] - 1) + "枚";
}
// ロット別単価表の行（表示名と計算に使う枚数）。少ない枚数から並べ、枚数は各段の上限（①は100枚）
function lotTableRows() {
  const rows = [{ label: LOT_SAMPLE_MAX + "枚以下", qty: null, sample: true }];
  for (let i = LOT_STEP_MINS.length - 1; i >= 0; i--) {
    rows.push({ label: lotStepLabel(i), qty: i === 0 ? LOT_STEP_MINS[0] : LOT_STEP_MINS[i - 1] - 1 });
  }
  return rows;
}
// 全体の割増（%）として使える値か（0〜MARKUP_MAX の数値）
function isMarkupPct(v) {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MARKUP_MAX;
}
// 段ごとの割増（%）として使える値か（0〜LOT_STEP_MAX の数値）
function isLotStepPct(v) {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= LOT_STEP_MAX;
}
// 編集中の段ごとの割増（文字列）を数値にする。空欄・数値でない・範囲外は null（上書きなし）
function lotStepPctOf(form) {
  const v = form ? form.lotStepPct : null;
  if (String(v === undefined || v === null ? "" : v).trim() === "") return null;
  const n = Number(v);
  return isLotStepPct(n) ? n : null;
}
// 欄に値が入っているのに 0〜100 でないか（このときは保存を止める。空欄は「全体の設定に戻す」なので通す）
function lotStepPctInvalid(form) {
  const v = form ? form.lotStepPct : null;
  return String(v === undefined || v === null ? "" : v).trim() !== "" && lotStepPctOf(form) === null;
}
// 10円単位で切り上げ（2541 → 2550、2540 → 2540）。0 以下は 0。
// 小数の計算誤差（2540.0000001 など）で1段上がらないよう、先に 0.01 円で丸める
function roundUp10(yen) {
  if (!(yen > 0)) return 0;
  return Math.ceil(Math.round(yen * 100) / 1000) * 10;
}
// 見積もり欄の入力（文字列）を数値にそろえる。保存・画面の計算・変更の判定で同じ数値化を使う
function quoteInputOf(form, samplePrice) {
  const f = form || {};
  const pos = (v) => Number(v) > 0 ? Number(v) : 0;
  // samplePrice はサンプル代（1着あたり）。見積もり欄ではなくサンプルの欄にあるので、別の引数で受け取る
  return { sewMin: Number(f.sewMin) || 0, secondaryYen: pos(f.secondaryYen), secondaryNote: (f.secondaryNote || "").trim(), lotQty: pos(f.lotQty), patternCutYen: pos(f.patternCutYen), samplePrice: pos(samplePrice) };
}
// 量産見積もり（1着あたり）。input は数値の sewMin（分/着）・secondaryYen（2次加工 円/着）・lotQty（想定枚数）・patternCutYen（柄合わせ裁断の上乗せ 円/着）・samplePrice（サンプル代 円/着）。
// 縫製時間が 1 分未満・数値でないときは null。内訳は丸めず、丸めは単価の1回だけ。
// noLot は「枚数未入力のため割増なし」（100枚以上と同じ扱い）。
// 10枚以下はサンプル代がそのまま単価（bySample）。サンプル代が無ければ unitPrice は null で needSamplePrice が true
function calcMassQuote(input, settings) {
  const sewMin = input ? input.sewMin : null;
  if (typeof sewMin !== "number" || !Number.isFinite(sewMin) || sewMin < 1) return null;
  const sew = sewMin * settings.yenPerMin;
  const noLot = !(input.lotQty > 0);
  const step = lotStepOf(input.lotQty);
  const cutBase = sew * settings.cutPct / 100; // 裁断・仕上げは縫製料金に掛ける
  // 社長決定 2026-12-31: ロットの裁断賃合計が判定額に満たないときは裁断率を cutLowPct にする（枚数未入力なら通常の率）
  const cutTotal = noLot ? 0 : cutBase * input.lotQty;
  const cutLow = !noLot && settings.cutMinTotal > 0 && Math.round(cutTotal * 100) / 100 < settings.cutMinTotal; // 計算誤差は 0.01 円で丸めて比べる
  const cutPctUsed = cutLow ? settings.cutLowPct : settings.cutPct;
  const cutStd = sew * cutPctUsed / 100; // 柄合わせの上乗せを除いた裁断賃
  const patternCut = Number(input.patternCutYen) > 0 ? Number(input.patternCutYen) : 0; // 社長指示 2026-12-31: 柄合わせは無条件で上乗せ（全体の割増・段の倍率の対象外）
  const cut = cutStd + patternCut;
  const finish = sew * settings.finishPct / 100;
  const secondary = Number(input.secondaryYen) > 0 ? Number(input.secondaryYen) : 0; // 2次加工は割増の対象外
  const subtotal = sew + cutStd + finish; // 割増を掛ける合計（柄合わせは含めない）
  const markup = subtotal * settings.markupPct / 100; // 全体の割増。枚数に関係なく必ず掛ける
  const base = { sew: sew, cutBase: cutBase, cutStd: cutStd, cutPctUsed: cutPctUsed, cutLow: cutLow, cutTotal: cutTotal, patternCut: patternCut, cut: cut, finish: finish, subtotal: subtotal, markup: markup, secondary: secondary, noLot: noLot };
  if (step === null) {
    // サンプル相当: サンプル代をそのまま単価にする（丸めない。2次加工・柄合わせは足さない）
    const samplePrice = Number(input.samplePrice) > 0 ? Number(input.samplePrice) : 0;
    const price = samplePrice || null;
    return Object.assign(base, { lotStep: null, lotMul: null, lotUp: 0, bySample: true, samplePrice: samplePrice, raw: price, unitPrice: price, needSamplePrice: !samplePrice });
  }
  const lotMul = lotMulOf(input.lotQty, settings.lotStepPct); // 段の倍率
  const lotUp = (subtotal + markup) * (lotMul - 1);
  const raw = subtotal + markup + lotUp + patternCut + secondary; // 2次加工・柄合わせはそのまま足す
  return Object.assign(base, { lotStep: step, lotMul: lotMul, lotUp: lotUp, raw: raw, unitPrice: roundUp10(raw), bySample: false, samplePrice: 0, needSamplePrice: false });
}
// ロット別の単価表。lotTableRows() の各段で計算する。サンプル相当の行はサンプル代（無ければ null）。
// 見積もりできない入力（縫製時間なし）のときは空配列
function lotPriceTable(input, settings) {
  if (!calcMassQuote(input, settings)) return [];
  return lotTableRows().map((r) => Object.assign(r, {
    unitPrice: r.sample
      ? (Number(input.samplePrice) > 0 ? Number(input.samplePrice) : null)
      : calcMassQuote(Object.assign({}, input, { lotQty: r.qty }), settings).unitPrice,
  }));
}
// 保存されている係数（data.mqSettings.quote）に既定値を重ねて返す。数値でない値・負の値は既定値に戻す。
// 返り値は毎回新しいオブジェクト（見積もりに写しとして保存しても、既定値と共有しない）
function quoteSettingsOf(data) {
  const saved = (data && data.mqSettings && data.mqSettings.quote) || {};
  const isNum = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  const pick = (key) => isNum(saved[key]) ? saved[key] : QUOTE_DEFAULTS[key];
  return {
    yenPerMin: saved.yenPerMin > 0 ? pick("yenPerMin") : QUOTE_DEFAULTS.yenPerMin,
    cutPct: pick("cutPct"),
    finishPct: pick("finishPct"),
    cutMinTotal: pick("cutMinTotal"),
    cutLowPct: pick("cutLowPct"),
    markupPct: isMarkupPct(saved.markupPct) ? saved.markupPct : QUOTE_DEFAULTS.markupPct,
    lotStepPct: isLotStepPct(saved.lotStepPct) ? saved.lotStepPct : QUOTE_DEFAULTS.lotStepPct, // 以前の lotTiers が保存されていても読まない（係数を保存し直すまで残るが、使わない）
  };
}
// 品番ごとの段ごとの割増の上書き。lotStepPct が 0〜100 の数値なら差し替えた新しい settings、
// そうでなければ settings をそのまま返す
function quoteSettingsFor(settings, lotStepPct) {
  return isLotStepPct(lotStepPct) ? Object.assign({}, settings, { lotStepPct: lotStepPct }) : settings;
}
// 設定画面の入力（文字列）を数値にして検証する。
// form は yenPerMin・cutPct・finishPct・cutMinTotal・cutLowPct と、全体の割増 markupPct・段ごとの割増 lotStepPct。
// 返り値は settings を持つオブジェクト、不正なら error を持つオブジェクト
function parseQuoteSettings(form) {
  const f = form || {};
  const num = (v) => String(v === undefined || v === null ? "" : v).trim() === "" ? NaN : Number(v);
  const isPct = (v) => v >= 0 && v <= 200;
  const yenPerMin = num(f.yenPerMin), cutPct = num(f.cutPct), finishPct = num(f.finishPct);
  if (!(yenPerMin >= 1 && Number.isFinite(yenPerMin))) return { error: "分単価は1以上の数字で入力してください" };
  if (!isPct(cutPct)) return { error: "裁断賃は0〜200%で入力してください" };
  if (!isPct(finishPct)) return { error: "仕上げは0〜200%で入力してください" };
  const cutMinTotal = num(f.cutMinTotal);
  if (!(Number.isInteger(cutMinTotal) && cutMinTotal >= 0)) return { error: "裁断賃の割増判定額は0以上の整数で入力してください（0なら判定しません）" };
  const cutLowPct = num(f.cutLowPct);
  if (!isPct(cutLowPct)) return { error: "判定額未満のときの裁断率は0〜200%で入力してください" };
  const markupPct = num(f.markupPct);
  if (!isMarkupPct(markupPct)) return { error: "全体の割増は0〜200%で入力してください" };
  const lotStepPct = num(f.lotStepPct);
  if (!isLotStepPct(lotStepPct)) return { error: "段ごとの割増は0〜100%で入力してください" };
  return { settings: { yenPerMin: yenPerMin, cutPct: cutPct, finishPct: finishPct, cutMinTotal: cutMinTotal, cutLowPct: cutLowPct, markupPct: markupPct, lotStepPct: lotStepPct } };
}
// 量産に使う品番。空ならサンプル品番をそのまま使う
function massPartNoOf(sample) {
  return (sample.massPartNo || "").trim() || sample.partNo || "";
}
// サンプルの見積もりと、紐づく量産品番の見積もり時の値・実績を並べる。
// ※参考表示のみ。集計・売上・MQ に使わない。
// summaryById は品番IDごとの totalHours（作業記録の合計h）と completedQty（完成枚数）を持つもの。
// 値が無い（未入力・実績なし）ところは null にする
function quoteDiffRows(sample, parts, summaryById) {
  if (!sample) return [];
  const q = sample.massQuote || null;
  const pos = (v) => Number(v) > 0 ? Number(v) : null;
  return (parts || []).filter((p) => p.sampleId === sample.id && p.kind !== "sample").map((part) => {
    const s = (summaryById && summaryById[part.id]) || {};
    const hours = pos(s.totalHours), done = pos(s.completedQty);
    return {
      part: part,
      estMin: { sample: q ? pos(q.sewMin) : null, mass: pos(part.estMinPerUnit), actual: hours && done ? hours * 60 / done : null },
      unitPrice: { sample: q ? pos(q.unitPrice) : null, mass: pos(part.unitPrice) },
      qty: { sample: q ? pos(q.lotQty) : null, mass: pos(part.qty) },
    };
  });
}
// サンプルの見積もり欄（文字列）が、保存済みの massQuote の入力と同じかどうか。
// 同じなら保存時の値（係数・単価・日付）をそのまま残す。備考だけ直したときに単価が変わらないようにするため。
// 数値は数値で、内容欄は前後の空白を除いて比べる（"30.0" と 30、"0" と空欄は同じ）
function quoteInputUnchanged(mq, form, samplePrice) {
  if (!mq) return false;
  const a = quoteInputOf(form, samplePrice);
  const num = (v) => Number(v) || 0;
  const legacy = isLegacyLotQuote(mq);
  // 品番ごとの上書き。以前の方式の見積もりに残る lotPcts は引き継がないので、上書き欄が空欄なら「変更なし」
  const p = legacy ? null : (typeof mq.lotStepPct === "number" ? mq.lotStepPct : null);
  const sameStep = p === lotStepPctOf(form);
  // サンプル代が単価になる見積もり（10枚以下）だけ、サンプル代の変更も見る。
  // 11枚以上と以前の方式の見積もりはサンプル代を使わないので、変えても保存時の値を残す
  const usesSample = !legacy && !!(mq.bySample || (mq.lotQty > 0 && mq.lotQty <= LOT_SAMPLE_MAX));
  const sameSample = !usesSample || a.samplePrice === num(mq.samplePrice);
  return sameStep
    && sameSample
    && a.sewMin === num(mq.sewMin)
    && a.secondaryYen === num(mq.secondaryYen)
    && a.secondaryNote === (mq.secondaryNote || "").trim()
    && a.lotQty === num(mq.lotQty)
    && a.patternCutYen === num(mq.patternCutYen);
}
// 見積もり欄が、見積もりを持たないサンプルを開いたときの初期値のまま（縫製時間は massEstMin、他は空欄）かどうか
function quoteUntouched(part, form) {
  const f = form || {};
  return (f.sewMin || "") === String((part && part.massEstMin) || "") && !f.secondaryYen && !f.secondaryNote && !f.lotQty && !f.patternCutYen && (f.lotStepPct === undefined || f.lotStepPct === null || String(f.lotStepPct).trim() === "");
}
// 係数の表示用の文字列
function quoteCoefText(s) {
  if (!s || s.yenPerMin === undefined) return ""; // 係数の無い古い見積もりは出さない
  // 判定額か裁断率が無い（以前の見積もり）・判定額が 0 のときは出さない
  return s.yenPerMin + "円/分・裁断" + s.cutPct + "%・仕上げ" + s.finishPct + "%" + (s.cutMinTotal > 0 && s.cutLowPct !== undefined ? "・" + s.cutMinTotal.toLocaleString() + "円未満は裁断" + s.cutLowPct + "%" : "");
}
// 全体の割増と段ごとの割増の表示用の文字列。以前の方式の見積もりの係数は、帯ごとの率を今までの文言で出す
function quoteLotText(s) {
  if (!s) return "";
  if (s.lotStepPct !== undefined) return "全体の割増 " + (s.markupPct === undefined ? 0 : s.markupPct) + "%・段ごとの割増 " + s.lotStepPct + "%";
  return s.lotTiers ? s.lotTiers.map((t) => t.maxQty + "枚以下" + t.pct + "%").join("・") : "";
}
// 以前の方式（全体の割増なし・枚数の帯ごとの率）で計算した見積もりか。保存した係数に lotStepPct が無ければ以前の方式
function isLegacyLotQuote(q) {
  return !!(q && !(q.settings && q.settings.lotStepPct !== undefined));
}
// 段ごとの割増の「100枚以上の単価に対する倍率」の要約。設定画面とサンプル編集の上書き欄で同じ形で出す。値が不正なら ""
function lotMulSample(lotStepPct) {
  if (!isLotStepPct(lotStepPct)) return "";
  const rows = lotTableRows().filter((r) => !r.sample && lotStepOf(r.qty) > 0).reverse(); // 枚数の多い段から
  return "100枚以上の単価に対する倍率　" + rows.map((r) => r.label + " " + lotMulOf(r.qty, lotStepPct).toFixed(2) + "倍").join(" ・ ");
}
// 保存済みの massQuote を内訳表示の形にする。金額は保存値のまま出し、計算し直さない。
// 以前の方式の見積もりは全体の割増の項目が無く、小ロット割増は率（lotUp ÷ sew）で表示する
function savedQuoteView(q) {
  const legacy = isLegacyLotQuote(q);
  const s = q.settings || {}; // 係数の無い古い見積もりでも落ちないようにする
  return {
    sew: q.sew, sewMin: q.sewMin, yenPerMin: s.yenPerMin, finishPct: s.finishPct,
    cutStd: q.cutStd === undefined ? (q.cut || 0) - (q.patternCut || 0) : q.cutStd, // cutStd の無い以前の見積もりは、裁断の合計から柄合わせを除く
    cutPctUsed: q.cutPctUsed, cutLow: q.cutLow, cutTotal: (q.cutBase || 0) * (q.lotQty || 0), cutMinTotal: s.cutMinTotal,
    finish: q.finish, subtotal: q.subtotal, markup: q.markup, markupPct: s.markupPct,
    bySample: !!q.bySample, samplePrice: q.samplePrice, lotStep: q.lotStep, lotMul: q.lotMul, lotStepPct: s.lotStepPct,
    lotUp: q.lotUp, lotPct: legacy ? (q.sew > 0 ? (q.lotUp || 0) / q.sew * 100 : 0) : undefined,
    patternCut: q.patternCut, secondary: q.secondaryYen, secondaryNote: q.secondaryNote, unitPrice: q.unitPrice,
    noLot: !(q.lotQty > 0), lotQty: q.lotQty, legacyLot: legacy,
  };
}
// 未保存の計算結果（calcMassQuote の返り値）に、内訳表示で使う入力と係数を足す
function calcQuoteView(calc, input, settings, secondaryNote) {
  return Object.assign({}, calc, {
    secondaryNote: secondaryNote, lotQty: input.lotQty, sewMin: input.sewMin,
    yenPerMin: settings.yenPerMin, finishPct: settings.finishPct, markupPct: settings.markupPct, cutMinTotal: settings.cutMinTotal,
    lotStepPct: settings.lotStepPct, // bySample・samplePrice・needSamplePrice は calc の値をそのまま使う
  });
}
function pushPending(body) { const l = loadPending(); l.push({ body: body, ts: Date.now() }); storePending(l); try { window.dispatchEvent(new CustomEvent("iquta-pending")); } catch (e) {} }
async function gasPostRaw(body) {
  const res = await fetch(GAS_URL, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body) });
  const text = await res.text();
  let result = null;
  try { result = JSON.parse(text); } catch (e) {} // GASの302先がHTML等を返すことがある
  if (!result || result.status !== "saved") throw new Error((body.action || "save") + " failed: HTTP " + res.status + " " + text.slice(0, 120));
  return result;
}
// 同一IDのレコードを1件に（再送や過去の二重送信でシートに重複行があっても集計を壊さない）
function dedupById(arr) { const seen = {}; return (arr || []).filter(function (r) { if (!r || !r.id) return true; if (seen[r.id]) return false; seen[r.id] = true; return true; }); }

// ── 保存成功の最終判定 ──
// 書き込みの成否はGAS側で決まるが、応答は302リダイレクト経由で失われることがある
// （電波切れ・タブ退避・302先の非JSON応答）。IDはアプリ側で生成しているので、
// 応答が受け取れなかったときはサーバーのデータに該当IDが載ったかをGETで確認して判定する。
const ADD_LISTS = { addRecord: "records", addQtyRecord: "qtyRecords", addKoteiRecords: "koteiRecords" };
function bodyIds(body) {
  if (body.action === "addKoteiRecords") return (body.records || []).map(function (r) { return r && r.id; });
  return body.record && body.record.id ? [body.record.id] : [];
}
function idsOnServer(data, body) {
  const list = ADD_LISTS[body.action];
  if (!list) return false;
  const arr = (data && data[list]) || [];
  const ids = bodyIds(body);
  return ids.length > 0 && ids.every(function (id) { return arr.some(function (r) { return r && r.id === id; }); });
}
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
// noQueue=true のときは、失敗しても再送の待ち行列に積まない（訂正用。後から勝手に再送されると
// 「古い記録＋新しい記録」の二重計上になるため、やり直しは利用者の再操作に任せる）
async function gasAddSafe(body, noQueue) {
  try { await gasPostRaw(body); return; }
  catch (err) {
    await sleep(1500); // 実行中のdoPost（1〜3秒）が書き終わるのを待ってから確認
    try { if (idsOnServer(await gasLoad(), body)) return; } catch (e) {} // 実は保存成功（応答だけ失われた）
    if (!noQueue) pushPending(body);
    throw err;
  }
}

async function gasAddRecord(record, noQueue) {
  await gasAddSafe({ action: "addRecord", record: record }, noQueue);
}

async function gasDeleteRecord(recordId) {
  const res = await fetch(GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ action: "deleteRecord", recordId }),
  });
  const result = await res.json();
  if (result.status !== "saved") throw new Error("deleteRecord failed");
}

async function gasAddQtyRecord(record) {
  await gasAddSafe({ action: "addQtyRecord", record: record });
}

async function gasAddKoteiRecords(records) {
  await gasAddSafe({ action: "addKoteiRecords", records: records });
}

async function gasAddPart(part) {
  const res = await fetch(GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ action: "addPart", part }),
  });
  const result = await res.json();
  if (result.status !== "saved") throw new Error("addPart failed");
}

async function gasUpdatePart(part) {
  const res = await fetch(GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ action: "updatePart", part }),
  });
  const result = await res.json();
  if (result.status !== "saved") throw new Error("updatePart failed");
}

async function gasDeletePart(partId) {
  const res = await fetch(GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ action: "deletePart", partId }),
  });
  const result = await res.json();
  if (result.status !== "saved") throw new Error("deletePart failed");
}

async function gasUpsertItem(list, item) {
  const res = await fetch(GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ action: "upsertItem", list, item }),
  });
  const result = await res.json();
  if (result.status !== "saved") throw new Error("upsertItem failed: " + JSON.stringify(result));
}

async function gasDeleteItem(list, itemId) {
  const res = await fetch(GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ action: "deleteItem", list, itemId }),
  });
  const result = await res.json();
  if (result.status !== "saved") throw new Error("deleteItem failed: " + JSON.stringify(result));
}

async function gasSetTarget(month, team, value) {
  const res = await fetch(GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({ action: "setTarget", month, team, value }),
  });
  const result = await res.json();
  if (result.status !== "saved") throw new Error("setTarget failed: " + JSON.stringify(result));
}

async function gasLoad() {
  const res = await fetch(GAS_URL);
  return await res.json();
}

// 生産価値 = 工程の実測秒数 × 枚数 × レート
// レート = 縫製工賃 ÷ 1着総工数（秒）。単価が無い品番は暫定レート 1秒=1円。
// 1回の記録操作で作られたレコードのまとまり（＝日報の1入力ぶん）を表すキー。
// 新しいレコードは同じ entryId を持つ。entryId が無い過去のレコードは
// 「日付＋メンバー＋品番＋パーツ＋枚数」が同じものを1回ぶんとみなす（フォールバック）。
function koteiEntryKey(r) {
  if (r && r.entryId) return "e:" + r.entryId;
  return "f:" + [r.date, r.memberId, r.partId, r.stepPart || "", r.qty].join("|");
}

// レコード配列を入力1回ぶんずつにまとめる。並びは元の配列の順を保つ。
function koteiEntryGroups(recs) {
  const idx = {};
  const out = [];
  (recs || []).forEach(function (r) {
    const k = koteiEntryKey(r);
    if (idx[k] === undefined) { idx[k] = out.length; out.push({ key: k, date: r.date, memberId: r.memberId, partId: r.partId, recs: [] }); }
    out[idx[k]].recs.push(r);
  });
  out.forEach(function (g) {
    const parts = [];
    const qtys = [];
    g.recs.forEach(function (r) {
      if (parts.indexOf(r.stepPart || "") < 0) parts.push(r.stepPart || "");
      if (qtys.indexOf(r.qty) < 0) qtys.push(r.qty);
    });
    g.parts = parts;                                   // このまとまりが触ったパーツ（ふつうは1つ）
    g.partLabel = parts.filter(function (x) { return x; }).join("・");
    g.sameQty = qtys.length === 1 ? qtys[0] : null;    // 枚数が揃っていなければ null
    g.totalQty = g.recs.reduce(function (a, r) { return a + (r.qty || 0); }, 0);
  });
  return out;
}

// 工程をパーツごとのくくりに分ける（印刷・日報と同じ継承ルール）
function koteiStepGroups(steps) {
  const gs = [];
  let g = null;
  (steps || []).forEach(function (b) {
    if (b.part) { if (!g || g.part !== b.part) { g = { part: b.part, steps: [] }; gs.push(g); } }
    else { if (!g) { g = { part: "—", steps: [] }; gs.push(g); } }
    g.steps.push(b);
  });
  return gs;
}

// 工程表の工程行と、工程→パーツ名の対応（パーツ名は空欄なら直前行を継承する既存ルール）
function koteiSheetSteps(sheets, partId) {
  const sh = (sheets || []).find(function (x) { return x.partId === partId; });
  return sh ? (sh.blocks || []).filter(function (b) { return b.type === "step"; }) : [];
}
function koteiStepPartMap(steps) {
  const m = {};
  let cur = "";
  (steps || []).forEach(function (b) { if (b.part) cur = b.part; m[b.id] = cur; });
  return m;
}

// 日報のパーツまとめ入力：記録する工程の判定。チェックを外した工程（＝担当していない）は
// レコードを作らない。枚数の条件は従来どおり「1枚以上」。保存も画面のサマリーもこの判定を見る。
function koteiStepPicked(offMap, stepId, qty) {
  if ((offMap || {})[stepId]) return false;
  return qty > 0;
}

// ── 作業時間の1日上限 ──
// 同じ人・同じ日の合計がこの時間以上になる記録は保存させない（「88」「810」のような打ち間違いを防ぐ）。
// 1日に10時間を超えて打つことはない、という前提（2026-12 社長決定）。
const DAY_HOURS_LIMIT = 12;

// ── 完成枚数（qtyRecords）の訂正 ──
// リーダー画面の「最近の入力」に出す日数（今日を含む）
const QTY_RECENT_DAYS = 7;

// そのチームが担当する品番の完成枚数の記録を、直近 QTY_RECENT_DAYS 日ぶん、新しい順で返す。
// ・完了済みの品番も含める（間違えた先が完了済みでも直せるように）
// ・同じ日の中では、あとから入れたものが上
// ・品番が見つからない記録は出さない
function qtyRecentOf(qtyRecords, parts, team, todayStr) {
  const from = addDaysStr(todayStr, -(QTY_RECENT_DAYS - 1)); // この日以降を出す
  const isTeamPart = {};
  (parts || []).forEach(function (p) { if (p && p.assigneeType === "team" && p.assignee === team) isTeamPart[p.id] = true; });
  return (qtyRecords || [])
    .map(function (r, i) { return { r: r, i: i }; }) // i = 入力した順（配列の並び）
    .filter(function (x) { return x.r && x.r.date >= from && isTeamPart[x.r.partId]; })
    .sort(function (a, b) { return a.r.date === b.r.date ? b.i - a.i : (a.r.date < b.r.date ? 1 : -1); })
    .map(function (x) { return x.r; });
}

// ── 完成枚数のまとめ入力（リーダー画面）──
// "YYYY-MM-DD" を "M/D"（ゼロ埋めなし）にする。空や形が違うときは ""
function fmtMD(ds) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(ds || "");
  return m ? Number(m[1]) + "/" + Number(m[2]) : "";
}

// 品番を納期の近い順に並べる。納期なしは最後、同じ納期は元の順。元の配列は変えない
function sortByDeadline(parts) {
  return (parts || []).slice().sort(function (a, b) {
    const x = a.deadline || "", y = b.deadline || "";
    if (x === y) return 0;
    if (!x) return 1;
    if (!y) return -1;
    return x < y ? -1 : 1;
  });
}

// 入力中の値から、記録する行だけを取り出す。1以上の整数だけが対象
// （空欄・0・負の数・小数・数字でないものは、エラーにせず数えない。parts に無い品番の値は捨てる）
// 返り値: [{ partId, qty }]（parts の並び順）
function qtyQuickRows(vals, parts) {
  const rows = [];
  (parts || []).forEach(function (p) {
    const raw = (vals || {})[p.id];
    const s = String(raw === undefined || raw === null ? "" : raw).trim();
    if (!/^\d+$/.test(s)) return;
    const qty = parseInt(s, 10);
    if (qty >= 1) rows.push({ partId: p.id, qty: qty });
  });
  return rows;
}

// 【注意】これは完成の確定値ではない。結果を集計・売上・進捗に使ってはならない。リーダー画面の目安ボタン専用。
// （最終工程が終わった＝完成、ではないため。押すと枚数欄に入るだけで、記録はリーダーが確かめて行う）
// 「最終工程まで終わっていて、まだ完成として入力されていない枚数」を返す。
// 最終工程＝今の工程表の type==="step" の最後。工程表を作り直す前の記録（今の工程表に無い stepId）は数えない。
// 工程表が無い・最終工程の記録が無い・結果が0以下 のときは 0。受注数の残りを超えるときは残りで頭打ち
function qtyHintOf(part, koteiSheets, koteiRecords, completedQty) {
  const steps = koteiSheetSteps(koteiSheets, part.id);
  if (steps.length === 0) return 0;
  const lastId = steps[steps.length - 1].id;
  const made = (koteiRecords || []).reduce(function (a, r) {
    return r && r.partId === part.id && r.stepId === lastId ? a + (Number(r.qty) || 0) : a;
  }, 0);
  const done = Number(completedQty) || 0;
  const remain = Math.max((Number(part.qty) || 0) - done, 0);
  return Math.max(0, Math.floor(Math.min(made - done, remain)));
}

// 訂正ダイアログの品番の選択肢。いまの品番と同じ担当（チーム）の進行中の品番を出す。
// いまの品番が完了済みで選択肢に入らないときは、先頭に加える（選択欄が空にならないように）。
function qtyFixPartOptions(parts, rec) {
  const all = parts || [];
  const cur = all.find(function (p) { return p.id === rec.partId; });
  if (!cur) return all.filter(function (p) { return !p.closedAt; });
  const list = all.filter(function (p) {
    return !p.closedAt && p.assigneeType === cur.assigneeType && p.assignee === cur.assignee && (p.kind || "") === (cur.kind || "");
  });
  return list.some(function (p) { return p.id === cur.id; }) ? list : [cur].concat(list);
}

// 訂正ダイアログの入力（form = { partId, qty, date }。qty は入力中の文字列）から、
// 「どこを変えるか（patch）」「何か変わったか（changed）」「入力の誤り（err）」を決める。
// ・枚数が空欄なら枚数は変えない（品番だけ直すときに打ち直させない）
function qtyFixPlan(rec, form) {
  const patch = {};
  if (!form.partId) return { patch: patch, changed: false, err: "品番を選んでください" };
  if (!form.date) return { patch: patch, changed: false, err: "日付を入れてください" };
  if (form.qty !== "" && form.qty != null) {
    const q = parseFloat(form.qty);
    if (!(q >= 1)) return { patch: patch, changed: false, err: "枚数は1以上の数字を入れてください" };
    if (q !== rec.qty) patch.qty = q;
  }
  if (form.partId !== rec.partId) patch.partId = form.partId;
  if (form.date !== rec.date) patch.date = form.date;
  return { patch: patch, changed: Object.keys(patch).length > 0, err: "" };
}

// 同じ人・同じ日の作業時間の合計。exceptId を渡すとその記録を除く（訂正のとき自分自身を数えないため）
function dayHoursOf(records, memberId, date, exceptId) {
  return (records || []).reduce(function (a, r) {
    if (!r || r.memberId !== memberId || r.date !== date || r.id === exceptId) return a;
    return a + (r.hours || 0);
  }, 0);
}

// 保存してはいけない時間か。otherTotal＝その日のほかの記録の合計、hours＝今回入れる時間。
// 数値でない・0以下・合計が上限以上（12ちょうども不可）のとき true。
function dayHoursBlocked(otherTotal, hours) {
  if (!(hours > 0)) return true;
  return (otherTotal || 0) + hours >= DAY_HOURS_LIMIT;
}

// 二重登録の疑い：同じ人・同じ日・同じ品番に、同じ時間の記録がすでにあるか（「4h＋4h」のような重複）。
// 午前4h＋午後4h のように正しい場合もあるので、止めずに確認を挟む。
function sameHoursRecorded(records, memberId, date, partId, hours) {
  if (!(hours > 0)) return false;
  return (records || []).some(function (r) {
    return r && r.memberId === memberId && r.date === date && r.partId === partId && r.hours === hours;
  });
}

// 訂正の保存が進行中か（二度押しによる二重保存を防ぐ。再描画を待たずに効かせるため state ではなく変数で持つ）
let recFixInFlight = false;

// 縫製工賃 = 受注単価 − プリーツ加工賃（加工賃込みの単価の品番は、加工分を除いて
// 縫製の時間単価を出す。プリーツ品の1時間あたりが不当に高く出ないように）。
// 単価は品番（live）優先。総工数・単価・加工賃は日報レコードにも写してあり、工程表が消えても壊れない。
function koteiValue(rec, parts) {
  const part = (parts || []).find(function (p) { return p.id === rec.partId; });
  const gross = part ? (part.unitPrice || 0) : (rec.unitPrice || 0);
  const pleats = part ? (part.pleatsPrice || 0) : (rec.pleatsPrice || 0);
  const unit = Math.max(0, gross - pleats);
  const total = rec.totalSec || 0;
  const rate = (unit > 0 && total > 0) ? unit / total : 1; // 暫定1秒1円
  return (rec.stepSec || 0) * (rec.qty || 0) * rate;
}

// 1時間あたりの共通計算。（人×日）単位で「生産価値」と「工程表あり品番の時間」の両方が
// 入っている日だけを対象にする。時間だけで工程枚数が入っていない日（工程表が間に合わなかった
// 等）は、数字を不当に下げないよう分母からも分子からも外す。
function rateOf(recsArr, kersArr, parts, hasSheet) {
  const cell = {}; // key: memberId|date
  (recsArr || []).forEach(function (r) {
    if (!hasSheet[r.partId]) return;
    const k = r.memberId + "|" + r.date;
    // 工程外の作業時間（otherHours・内数）は分母に入れない
    (cell[k] = cell[k] || { h: 0, v: 0 }).h += Math.max(0, (r.hours || 0) - (r.otherHours || 0));
  });
  (kersArr || []).forEach(function (r) {
    const k = r.memberId + "|" + r.date;
    (cell[k] = cell[k] || { h: 0, v: 0 }).v += koteiValue(r, parts);
  });
  let h = 0, v = 0;
  Object.keys(cell).forEach(function (k) { if (cell[k].h > 0 && cell[k].v > 0) { h += cell[k].h; v += cell[k].v; } });
  return { hours: h, value: v, rate: h > 0 ? v / h : 0 };
}

// 縫製売上(プリーツ加工賃を除いた売上)と、それベースの1時間当たり。
// 完了分析・共有用出力で共通利用（DRY・計算は1箇所だけに置く）。
function sewSalesOf(x) { return Math.max(0, (x.unitPrice || 0) - (x.pleatsPrice || 0)) * (x.qty || 0); }
function sewRateOf(x) { return x.totalHours > 0 ? sewSalesOf(x) / x.totalHours : 0; }

// ── 品番の途中アラーム（25%・50%・75%）────────────────────────────
// 品番ごとに「想定する総作業時間 ＝ 縫製売上 ÷ チームの目標の時間あたり売上」を出し、
// 実際の作業時間がその 25%・50%・75% に達したら知らせる。金額は画面に出さず、時間と割合だけを見せる。
// 人を責めるための仕組みではない。言葉は「達しました」「確認待ち」だけにし、「遅れ」「未達」は使わない。
// チームの目標の時間あたり売上（円）。年 → チーム → [1〜3月, 4〜6月, 7〜9月, 10〜12月]。null は「目標なし」。
// 経営指針書に載せている数字で個人情報ではない。管理者が画面で書き換えると mqSettings.rateTargets に同じ形で保存され、そちらを優先する。
const RATE_TARGETS_DEFAULT = {
  "2027": {
    "Aチーム": [1840, 1930, 2010, 2100],
    "Bチーム": [2700, 2830, 2960, 3090],
    "Cチーム": [2430, 2430, 2550, 2670],
    "Dチーム": [null, 2700, 2920, 3130],
    "サンプルチーム": [null, null, null, null],
  },
};
// 想定時間がこれより短い品番は 50% の1回だけ知らせる（仮の値。リーダーと相談して決める予定）
const ALARM_SMALL_PART_HOURS = 40;
const ALARM_LEVELS = [25, 50, 75];
const ALARM_NOTE_LABELS = { 25: "流れの確認", 50: "半分の確認", 75: "仕上がりの確認" };

// "YYYY-MM-DD" → 四半期の番号（0〜3）。形が違う・月が不正なら null
function quarterIndexOf(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || "");
  if (!m) return null;
  const mon = Number(m[2]);
  if (!(mon >= 1 && mon <= 12)) return null;
  return Math.floor((mon - 1) / 3);
}
// チームと日付から、その四半期の目標の時間あたり売上（円）を返す。無ければ null。
// mqSettings.rateTargets にその年・そのチームの保存値があれば既定値より優先する
function rateTargetOf(team, dateStr, mqSettings) {
  const q = quarterIndexOf(dateStr);
  if (q === null || !team) return null;
  const year = dateStr.slice(0, 4);
  const saved = (mqSettings && mqSettings.rateTargets) || {};
  const row = (saved[year] && Array.isArray(saved[year][team])) ? saved[year][team]
    : (RATE_TARGETS_DEFAULT[year] && RATE_TARGETS_DEFAULT[year][team]) || null;
  if (!row) return null;
  const v = Number(row[q]);
  return (Number.isFinite(v) && v > 0) ? v : null;
}
// その品番を縫い始めた日（作業記録のうち一番早い日付）。記録が無ければ null
function partStartDateOf(partId, records) {
  let first = null;
  (records || []).forEach(function (r) {
    if (!r || r.partId !== partId || !r.date) return;
    if (first === null || r.date < first) first = r.date;
  });
  return first;
}
// その品番の実際の作業時間。完了分析の totalHours と同じく hours の合計（工程外 otherHours も含む）
function partHoursOf(partId, records) {
  return (records || []).reduce(function (a, r) { return a + (r && r.partId === partId ? (Number(r.hours) || 0) : 0); }, 0);
}
// 想定する総作業時間。縫い始めた日の四半期の目標で計算し、途中で四半期が替わっても変えない。出せないときは null
function expectedHoursOf(part, records, mqSettings) {
  if (!part || part.assigneeType !== "team") return null;
  const sales = sewSalesOf(part);
  if (!(sales > 0)) return null;
  const start = partStartDateOf(part.id, records);
  if (!start) return null;
  const target = rateTargetOf(part.assignee, start, mqSettings);
  if (!target) return null;
  return sales / target;
}
// 知らせる段階。想定時間が短い品番は 50% の1回だけ
function alarmLevelsFor(expectedHours) {
  return expectedHours >= ALARM_SMALL_PART_HOURS ? ALARM_LEVELS.slice() : [50];
}
// アラームを出せない理由（出せるなら null）。管理者向けの一覧でも使う
function alarmReasonOf(part, records, mqSettings) {
  if (!part) return "not-team";
  if (part.kind === "sample" || part.assignee === "サンプルチーム") return "sample";
  if (part.assigneeType !== "team" || !part.assignee || part.assignee === "未割当") return "not-team";
  if (part.closedAt) return "done";
  if (!(sewSalesOf(part) > 0)) return "no-price";
  if (!partStartDateOf(part.id, records)) return "no-records";
  if (!rateTargetOf(part.assignee, partStartDateOf(part.id, records), mqSettings)) return "no-target";
  return null;
}
// 品番のアラームの状態（計算で出す。保存しない）
//   expectedHours: 想定する総作業時間 / hours: 実際の作業時間 / ratio: hours÷expected（出せないときは null）
//   levels: この品番で知らせる段階 / reached: 達した段階 / pending: 確認待ちの段階（達した中で一番上に記録が無いとき）
//   over: 想定時間を超えている / reason: 出せない理由（出せるなら null）
function alarmStateOf(part, records, alarmNotes, mqSettings) {
  const hours = part ? partHoursOf(part.id, records) : 0;
  const reason = alarmReasonOf(part, records, mqSettings);
  const base = { expectedHours: null, hours: hours, ratio: null, levels: [], reached: [], pending: null, over: false, reason: reason };
  if (reason) return base;
  const expected = expectedHoursOf(part, records, mqSettings);
  if (!(expected > 0)) return Object.assign(base, { reason: "no-target" });
  const levels = alarmLevelsFor(expected);
  const reached = levels.filter(function (l) { return hours + 1e-9 >= expected * l / 100; });
  const top = reached.length ? reached[reached.length - 1] : null;
  const noted = function (l) { return (alarmNotes || []).some(function (n) { return n && n.partId === part.id && n.level === l; }); };
  return { expectedHours: expected, hours: hours, ratio: hours / expected, levels: levels, reached: reached,
    pending: (top !== null && !noted(top)) ? top : null, over: hours + 1e-9 >= expected, reason: null };
}
// 時間の表示（小数1桁まで。整数なら小数を出さない）
function fmtAlarmH(h) { const r = Math.round((h || 0) * 10) / 10; return (Number.isInteger(r) ? "" + r : r.toFixed(1)) + "時間"; }

// 完了分析の絞り込み（チーム→客先→期間の順）。f にはui（kaTeams/kaBrand/kaMonth/kaFrom/kaTo）をそのまま渡せる。
// 段階ごとの中間結果（teamFiltered/brandFiltered）も返す: 絞り込み後の選択肢(客先・月)づくりに使うため
// チームは複数選択（配列）。空配列=「全体」。旧形式の f.kaTeam（文字列）が来ても動くようにしておく（MQ等の呼び出し元の互換）
function kanryoTeamsOf(f) {
  if (Array.isArray(f.kaTeams)) return f.kaTeams;
  return (f.kaTeam && f.kaTeam !== "all") ? [f.kaTeam] : [];
}
// 完了分析・共有用出力の「総作業時間」に付ける注記（文言は1か所で持ち、両方の画面で同じものを出す）。
// 総作業時間は完了月で集めた数字で、月の稼働時間と読み違えやすいため。
const KA_HOURS_NOTE = "※総作業時間は、完了した品番にかけた時間の合計です（その月に作業した時間ではありません）";

// 共有用出力の「チーム」列に出す担当名。紙幅を節約するため「Aチーム」→「A」と短く出す。
// 外注は「外注」、担当が決まっていない品番は「—」。
function shareTeamLabel(part) {
  if (!part || !part.assignee || part.assignee === "未割当") return "—";
  if (part.assigneeType === "outsource") return "外注";
  return part.assignee.replace(/チーム$/, "") || part.assignee;
}

function kanryoFiltered(kaAll, f) {
  // チーム絞り込み: 「全体」(未選択)は外注も含む全件。チーム選択時は選んだチームの自社分のみ（外注は除く）
  const teams = kanryoTeamsOf(f);
  const teamFiltered = teams.length === 0 ? kaAll : kaAll.filter((p) => p.assigneeType !== "outsource" && teams.indexOf(p.assignee) >= 0);
  // 客先絞り込み: all=全件、none=客先未設定のみ、それ以外はbrandId一致
  const brandFiltered = f.kaBrand === "all" ? teamFiltered
    : f.kaBrand === "none" ? teamFiltered.filter((p) => !p.brandId)
    : teamFiltered.filter((p) => p.brandId === f.kaBrand);
  // kaMonth==="custom"のときはkaFrom/kaTo（完了日の範囲、文字列比較でOK）で絞る。空側は無制限
  const filtered = f.kaMonth === "all" ? brandFiltered
    : f.kaMonth === "custom" ? brandFiltered.filter((p) => (!f.kaFrom || (p.closedAt || "") >= f.kaFrom) && (!f.kaTo || (p.closedAt || "") <= f.kaTo))
    : brandFiltered.filter((p) => (p.closedAt || "").slice(0, 7) === f.kaMonth);
  return { teamFiltered: teamFiltered, brandFiltered: brandFiltered, filtered: filtered };
}

// 完了分析の合計カード用の集計（絞り込み後の配列を渡す）
function kanryoTotals(filtered) {
  const count = filtered.length;
  const totalQty = filtered.reduce((a, p) => a + (p.qty || 0), 0);
  const totalSales = filtered.reduce((a, p) => a + (p.totalSales || 0), 0);
  const totalHours = filtered.reduce((a, p) => a + (p.totalHours || 0), 0);
  const withHours = filtered.filter((p) => p.totalHours > 0);
  const hoursSum = withHours.reduce((a, p) => a + p.totalHours, 0);
  // 合計の1時間当たりも縫製工賃ベース（プリーツ加工賃を除く）
  const salesWithHoursSum = withHours.reduce((a, p) => a + sewSalesOf(p), 0);
  const avgRate = hoursSum > 0 ? salesWithHoursSum / hoursSum : null;
  return { count: count, totalQty: totalQty, totalSales: totalSales, totalHours: totalHours, withHours: withHours, hoursSum: hoursSum, salesWithHoursSum: salesWithHoursSum, avgRate: avgRate };
}

// ── MQ分析（段階1）: 変動費VQ・人件費の計算 ──────────────────────
// VQ(変動費) = 糸・副資材 + 外注加工費 + 運賃・送料（いずれも品番の総額・円、未入力=0）
// 注意: プリーツ加工賃(pleatsPrice)はMQ計算では控除しない。プリーツは内部工程であり社外流出費ではないため。
// 完了分析のsewRate（プリーツ加工賃を除いた縫製工賃）とは目的が違う数字であることに注意（実装メモ4節）
function mqVqOf(p) { return (p.vMaterial || 0) + (p.vOutsource || 0) + (p.vShipping || 0); }

// 品番の集合からPQ/VQ/MQ/人件費/残りを集計する。allSummaryの要素（totalSales・totalHours付き）を渡す
// 全体・チーム・品番一覧・品番詳細のすべてでこの1関数を共通利用する
function mqOfParts(parts, mqSettings) {
  // 人件費 = Σ(その品番の作業時間 × 担当チームの平均時給)
  // 社長決定（実装メモ4節の「記録者の所属チーム」を上書き）: メンバーにはチーム所属の項目が無いため、
  // 記録者ではなく「品番の担当チーム」(part.assignee / assigneeType)の平均時給を使う。
  // チームが特定できない品番（外注・未割当）や時給未設定のチームの時間は全社平均(defaultWage)で計算する（0円で無視しない）
  const wageOf = (p) => {
    if (!p || p.assigneeType === "outsource" || !p.assignee || p.assignee === "未割当") return mqWageForTeam(null, mqSettings);
    return mqWageForTeam(p.assignee, mqSettings);
  };
  let pq = 0, vq = 0, labor = 0, hours = 0;
  (parts || []).forEach((p) => {
    pq += p.totalSales || 0;
    vq += mqVqOf(p);
    hours += p.totalHours || 0;
    labor += (p.totalHours || 0) * wageOf(p);
  });
  const mq = pq - vq;
  const g = mq - labor;
  return { pq: pq, vq: vq, mq: mq, labor: labor, g: g, hours: hours };
}

// 成績表（管理者向け）の期間集計を1人ぶん計算する。member_stats・個人推移画面で共通利用
function memberPeriodStats(data, hasSheet, mid, from, to) {
  const filt = (d) => (d || "") >= from && (d || "") <= to;
  const rs = data.records.filter((r) => r.memberId === mid && filt(r.date));
  const ks = (data.koteiRecords || []).filter((r) => r.memberId === mid && filt(r.date));
  const hoursAll = rs.reduce((a, r) => a + (r.hours || 0), 0);
  const sheetH = rs.reduce((a, r) => a + (hasSheet[r.partId] ? (r.hours || 0) : 0), 0);
  const value = ks.reduce((a, r) => a + koteiValue(r, data.parts), 0);
  const qty = ks.reduce((a, r) => a + (r.qty || 0), 0);
  const dset = {};
  rs.forEach((r) => { if (r.date) dset[r.date] = 1; });
  ks.forEach((r) => { if (r.date) dset[r.date] = 1; });
  const otherH = rs.reduce((a, r) => a + (r.otherHours || 0), 0); // 工程外（芯貼り・裁断・サポート等）
  // 1時間あたりは共通計算（工程表あり時間のみ・工程外の内数と工程枚数が入っていない日は除外）
  return { hoursAll: hoursAll, noSheetH: hoursAll - sheetH, otherH: otherH, value: value, qty: qty, days: Object.keys(dset).length, rate: rateOf(rs, ks, data.parts, hasSheet).rate };
}

// ── MQ分析（段階1）STRAC図の共通部品 ────────────────────────────
// 承認済みモック(mq-box-mock.html)をそのまま移植。div+flexboxのみ（ライブラリ禁止）。
// props: { pq(売上高), vq(変動費), f(人件費 or 段階2の経費), fLabel, gLabel, lossLabel, hours }
// 段階2予告: 将来mqSettings.monthlyF(月次経費)を導入したら、呼び出し側がf・fLabel・gLabelを
// 「経費」「利益」用に差し替えるだけでよいよう、これらは引数化してある（このコンポーネント自体は変更不要）
function MqBox(props) {
  const pq = props.pq || 0, vq = props.vq || 0, f = props.f || 0, hours = props.hours || 0;
  const fLabel = props.fLabel || "人件費(時給換算)";
  const gLabel = props.gLabel || "残り(家賃・光熱費等)";
  const lossLabel = props.lossLabel || "人件費割れ";
  const mq = pq - vq;
  const g = mq - f;
  const loss = g < 0;
  const yen = (n) => "¥" + Math.round(n).toLocaleString();
  // 高さ比率(%)。最小12%を保証してラベルが読めるようにする（モック踏襲）。pq/mqが0以下でもNaN/Infinityにしない
  const pct = pq > 0 ? Math.max(12, Math.round(vq / pq * 100)) : 12;
  const fH = mq > 0 ? (loss ? 100 : Math.max(15, Math.round(f / mq * 100))) : 100;
  const mqRate = hours > 0 ? mq / hours : 0;
  const beRate = hours > 0 ? f / hours : 0;
  const diff = mqRate - beRate;
  const fontFamily = "'BIZ UDPGothic','BIZ UDGothic','Hiragino Kaku Gothic ProN','Noto Sans JP',sans-serif";
  const boxBase = { border: "2px solid #9aa1ad", borderRadius: 6, background: "#f7f8fb", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 4, textAlign: "center" };
  const nm = (small) => ({ fontSize: small ? 10 : 12, fontWeight: 700 });
  const vv = (small) => ({ fontSize: small ? 10 : 13, fontWeight: 700 });
  const stCard = { flex: 1, background: "#f7f8fb", borderRadius: 8, padding: "8px 10px", minWidth: 0 };
  return React.createElement("div", { style: { fontFamily: fontFamily } },
    React.createElement("div", { style: { display: "flex", gap: 6, height: 280 } },
      React.createElement("div", { style: { width: "38%" } },
        React.createElement("div", { style: Object.assign({}, boxBase, { height: "100%", background: "#eaf0fd", borderColor: "var(--iquta)" }) },
          React.createElement("div", { style: nm(false) }, "売上高"),
          React.createElement("div", { style: vv(false) }, yen(pq))
        )
      ),
      React.createElement("div", { style: { flex: 1, display: "flex", flexDirection: "column", gap: 6 } },
        React.createElement("div", { style: Object.assign({}, boxBase, { height: pct + "%", background: "#fff" }) },
          React.createElement("div", { style: nm(pct <= 14) }, "変動費(原価)"),
          React.createElement("div", { style: vv(pct <= 14) }, yen(vq))
        ),
        React.createElement("div", { style: { flex: 1, display: "flex", gap: 6 } },
          React.createElement("div", { style: Object.assign({}, boxBase, { width: "46%", background: "#eaf0fd", borderColor: "var(--iquta)" }) },
            React.createElement("div", { style: nm(false) }, "粗利(MQ)"),
            React.createElement("div", { style: vv(false) }, yen(mq))
          ),
          React.createElement("div", { style: { flex: 1, display: "flex", flexDirection: "column", gap: 6 } },
            React.createElement("div", { style: Object.assign({}, boxBase, { height: fH + "%", background: "#fff" }) },
              React.createElement("div", { style: nm(false) }, fLabel),
              React.createElement("div", { style: vv(false) }, yen(f))
            ),
            React.createElement("div", { style: Object.assign({}, boxBase, { flex: 1 }, loss ? { background: "#fdecea", borderColor: "#d93025", color: "#d93025" } : { background: "#e9f5ec", borderColor: "#1e8e3e" }) },
              React.createElement("div", { style: nm(false) }, loss ? lossLabel : gLabel),
              React.createElement("div", { style: vv(false) }, yen(g))
            )
          )
        )
      )
    ),
    React.createElement("div", { style: { display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" } },
      React.createElement("div", { style: stCard },
        React.createElement("div", { style: { fontSize: 10, color: "#6b7280" } }, "時間"),
        React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, (Math.round(hours * 10) / 10).toLocaleString() + "h")
      ),
      React.createElement("div", { style: stCard },
        React.createElement("div", { style: { fontSize: 10, color: "#6b7280" } }, "時間あたりMQ"),
        React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, yen(mqRate))
      ),
      React.createElement("div", { style: stCard },
        React.createElement("div", { style: { fontSize: 10, color: "#6b7280" } }, "人件費ライン"),
        React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, yen(beRate) + "/h")
      ),
      React.createElement("div", { style: stCard },
        React.createElement("div", { style: { fontSize: 10, color: "#6b7280" } }, "差"),
        React.createElement("div", { style: { fontSize: 14, fontWeight: 700, color: diff < 0 ? "#d93025" : undefined } }, (diff >= 0 ? "+" : "") + yen(diff))
      )
    ),
    React.createElement("div", { style: { marginTop: 10, fontSize: 11, color: "#6b7280", lineHeight: 1.7 } },
      "※人件費=チーム別平均時給×作業時間(個人の時給は使わない)。家賃・光熱費等の経費は未算入のため、「残り」がそのまま利益ではない。月次経費の入力を始めたら正式なMQ図(経費・利益)に切り替わる。"
    )
  );
}

// 金額のカウントアップ演出（表示のみ）。値が変わったら前の値からスーッと伸びる。
function CountUpYen(p) {
  const [disp, setDisp] = useState(p.value);
  const prev = useRef(p.value);
  useEffect(() => {
    const from = prev.current, to = p.value;
    prev.current = to;
    if (from === to) return;
    const t0 = performance.now(), dur = 700;
    let raf;
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      setDisp(from + (to - from) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [p.value]);
  return "¥" + Math.round(disp).toLocaleString();
}

function App() {
  const [data, setData] = useState(EMPTY_DATA);
  const [ui, setUi] = useState(INIT_UI);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // 完成枚数のまとめ送信中か（saving はほかの保存が終わると false になるので、二度押し防止は専用に持つ）
  const [qtySending, setQtySending] = useState(false);
  const qtySendingRef = useRef(false); // 再描画より先に次の押下が来ても二重に送らないための印
  const [saveError, setSaveError] = useState(false);
  const saveQueue = useRef(null);
  const savingRef = useRef(false);

  const set = (patch) => setUi((p) => Object.assign({}, p, patch));
  const setAP = (patch) => setUi((p) => Object.assign({}, p, { addPartForm: Object.assign({}, p.addPartForm, patch) }));
  const setEP = (patch) => setUi((p) => Object.assign({}, p, { editPartForm: Object.assign({}, p.editPartForm, patch) }));
  const setMF = (patch) => setUi((p) => Object.assign({}, p, { memberForm: Object.assign({}, p.memberForm, patch) }));
  const setQQ = (patch) => setUi((p) => Object.assign({}, p, { qtyQuick: Object.assign({}, p.qtyQuick, patch) }));
  const setTF = (patch) => setUi((p) => Object.assign({}, p, { targetForm: Object.assign({}, p.targetForm, patch) }));
  const setKQ = (patch) => setUi((p) => Object.assign({}, p, { kEntryQty: Object.assign({}, p.kEntryQty, patch) }));

  useEffect(() => {
    gasLoad().then((d) => {
      const merged = Object.assign({}, EMPTY_DATA, d);
      if (!Array.isArray(merged.members)) merged.members = [];
      if (!Array.isArray(merged.vendors)) merged.vendors = [];
      if (!Array.isArray(merged.brands)) merged.brands = [];
      if (!Array.isArray(merged.parts)) merged.parts = [];
      if (!Array.isArray(merged.records)) merged.records = [];
      if (!Array.isArray(merged.qtyRecords)) merged.qtyRecords = [];
      if (!Array.isArray(merged.saidanReports)) merged.saidanReports = [];
      if (!Array.isArray(merged.koteiSheets)) merged.koteiSheets = [];
      if (!Array.isArray(merged.koteiRecords)) merged.koteiRecords = [];
      if (!merged.companyCalendar || typeof merged.companyCalendar !== "object") merged.companyCalendar = {};
      if (!merged.mqSettings || typeof merged.mqSettings !== "object") merged.mqSettings = {};
      if (!Array.isArray(merged.alarmNotes)) merged.alarmNotes = []; // GAS が未対応でも空配列で動く
      // 二重送信・再送でシートに重複行があっても、画面と集計はIDで1件に正規化する
      merged.records = dedupById(merged.records);
      merged.qtyRecords = dedupById(merged.qtyRecords);
      merged.koteiRecords = dedupById(merged.koteiRecords);
      merged.alarmNotes = dedupById(merged.alarmNotes);
      setData(merged);
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  // 共通ヘッダーのロゴ（ホームへ戻る）を1箇所で受ける。未保存確認はHeader側で済ませてから飛んでくる。
  useEffect(() => {
    const goHome = () => setUi((p) => Object.assign({}, p, { screen: "home" }));
    window.addEventListener("iquta-home", goHome);
    return () => window.removeEventListener("iquta-home", goHome);
  }, []);

  // ── タブが再アクティブになったら最新データを取り直す（古い画面対策）
  const reloadData = useCallback(async () => {
    if (savingRef.current) return; // 保存中・保存待ちのときは触らない
    try {
      const d = await gasLoad();
      if (savingRef.current) return; // 読み込み中に保存が始まっていたら、古い内容で上書きしない
      const merged = Object.assign({}, EMPTY_DATA, d);
      if (!Array.isArray(merged.members)) merged.members = [];
      if (!Array.isArray(merged.vendors)) merged.vendors = [];
      if (!Array.isArray(merged.brands)) merged.brands = [];
      if (!Array.isArray(merged.parts)) merged.parts = [];
      if (!Array.isArray(merged.records)) merged.records = [];
      if (!Array.isArray(merged.qtyRecords)) merged.qtyRecords = [];
      if (!Array.isArray(merged.saidanReports)) merged.saidanReports = [];
      if (!Array.isArray(merged.koteiSheets)) merged.koteiSheets = [];
      if (!Array.isArray(merged.koteiRecords)) merged.koteiRecords = [];
      if (!merged.companyCalendar || typeof merged.companyCalendar !== "object") merged.companyCalendar = {};
      if (!merged.mqSettings || typeof merged.mqSettings !== "object") merged.mqSettings = {};
      if (!Array.isArray(merged.alarmNotes)) merged.alarmNotes = []; // GAS が未対応でも空配列で動く
      // 二重送信・再送でシートに重複行があっても、画面と集計はIDで1件に正規化する
      merged.records = dedupById(merged.records);
      merged.qtyRecords = dedupById(merged.qtyRecords);
      merged.koteiRecords = dedupById(merged.koteiRecords);
      merged.alarmNotes = dedupById(merged.alarmNotes);
      setData(merged);
    } catch (e) {}
  }, []);

  // ── 未送信キュー（保存失敗の安全網）──
  // 失敗ペイロードは localStorage に残っているので、リロードしても消えない。
  const [pendingN, setPendingN] = useState(loadPending().length);
  useEffect(() => {
    const onPending = () => setPendingN(loadPending().length);
    window.addEventListener("iquta-pending", onPending);
    return () => window.removeEventListener("iquta-pending", onPending);
  }, []);
  const retryingRef = useRef(false); // 再送の多重実行防止（連打・自動再送との競合で二重送信しない）
  const retryPending = useCallback(async () => {
    if (retryingRef.current) return;
    retryingRef.current = true;
    try {
      let list = loadPending();
      if (list.length === 0) { setSaveError(false); return; }
      setSaving(true); setSaveError(false);
      // 再送の前にサーバーを確認し、実は保存済みだった分は再送しない（シートに二重行を作らない）
      try {
        const server = await gasLoad();
        list = list.filter((item) => !idsOnServer(server, item.body));
        storePending(list);
        setPendingN(list.length);
      } catch (e) {}
      const remain = [];
      for (const item of list) {
        try { await gasPostRaw(item.body); } catch (e) { console.error("resend failed", e); remain.push(item); }
      }
      storePending(remain);
      setPendingN(remain.length);
      setSaving(false);
      if (remain.length > 0) setSaveError(true);
      else reloadData(); // 全件送れたらサーバー状態を取り直す（万一の二重行はID重複排除で吸収）
    } finally { retryingRef.current = false; }
  }, [reloadData]);
  // 起動時: 前回失敗して残った未送信分を自動で再送する
  useEffect(() => { if (loadPending().length > 0) retryPending(); }, []); // eslint-disable-line

  // まとめ送信中も「保存中」とみなす（別の保存が先に終わっても、再読込で未送信の行が消えたり、再試行が重なったりしないように）
  useEffect(() => { savingRef.current = saving || qtySending; }, [saving, qtySending]);

  useEffect(() => {
    let last = 0;
    const onActive = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - last < 2000) return; // 連続発火を抑制
      last = now;
      reloadData();
    };
    document.addEventListener("visibilitychange", onActive);
    window.addEventListener("focus", onActive);
    return () => {
      document.removeEventListener("visibilitychange", onActive);
      window.removeEventListener("focus", onActive);
    };
  }, [reloadData]);

  const save = useCallback((nd) => {
    if (saveQueue.current) clearTimeout(saveQueue.current);
    setSaving(true);
    setSaveError(false);
    saveQueue.current = setTimeout(async () => {
      try {
        await gasSave(nd);
      } catch(e) {
        console.error("save error", e);
        setSaveError(true);
      } finally {
        setSaving(false);
      }
    }, 800);
  }, []);

  function updateData(patch) {
    const nd = Object.assign({}, data, patch);
    setData(nd);
    save(nd);
  }

  // ローカル状態を更新しつつ、1件単位のGAS操作を呼ぶ（古いクライアントが全体を巻き戻さない）
  function applyLocal(patch, gasFn) {
    setData(Object.assign({}, data, patch));
    setSaving(true);
    setSaveError(false);
    gasFn().catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  // ── サンプルと量産品番のつながり（量産品番側に sampleId を持つ）──
  // 量産品番にサンプルをつなぐ。sampleId が null なら外す
  function linkPartToSample(partId, sampleId) {
    const part = data.parts.find((p) => p.id === partId);
    if (!part || part.kind === "sample") return;
    const updatedPart = Object.assign({}, part, { sampleId: sampleId || null });
    applyLocal({ parts: data.parts.map((p) => p.id === partId ? updatedPart : p) }, () => gasUpdatePart(updatedPart));
  }
  function unlinkPart(partId) { linkPartToSample(partId, null); }

  // サンプルの見積もりを引き継いで量産品番の登録フォームを開く（見積もりが無ければ品番・品名・ブランドだけ）
  function openAddPartFromSample(sample) {
    const q = sample.massQuote || null;
    const str = (v) => v > 0 ? String(v) : "";
    const form = Object.assign({}, INIT_UI.addPartForm, {
      workMonth: today().slice(0, 7), plan: emptyPlan(),
      partNo: massPartNoOf(sample), partName: sample.partName || "", brandId: sample.brandId || "",
      estMinPerUnit: q ? str(q.sewMin) : "", unitPrice: q ? str(q.unitPrice) : "", qty: q ? str(q.lotQty) : "",
      sampleId: sample.id,
    });
    set({ addPartForm: form, screen: "add_part", prevScreen: "sample_list" });
  }

  // 見積もり係数を保存する（mqSettings.quote に入れ子。GASは mqSettings を丸ごと保存する）
  // 返り値は parseQuoteSettings の結果（error があれば何も保存していない）
  function saveQuoteSettings(form) {
    const parsed = parseQuoteSettings(form);
    if (parsed.error) return parsed;
    const nms = Object.assign({}, data.mqSettings, { quote: parsed.settings });
    const nd = Object.assign({}, data, { mqSettings: nms });
    applyLocal({ mqSettings: nms }, () => gasSave(nd));
    return parsed;
  }

  // スケジュール編集画面を開く。back は戻り先の画面（"gantt" | "part_detail" | "edit_part"）
  function openSchedEdit(part, back) {
    const cal = effectiveCalendar(data);
    const days = {};
    schedDaysOf(part, cal).forEach((d) => { days[d] = true; });
    set({
      screen: "sched_edit",
      schedEdit: {
        partId: part.id,
        month: (schedTargetOf(part, cal) || today()).slice(0, 7),
        target: part.sched ? (part.sched.target || "") : "",
        perDay: part.sched && part.sched.perDay ? String(part.sched.perDay) : "",
        days: days,
        team: "", // 担当チーム（未割当の品番だけ、この画面で選べる）
        back: back || "gantt",
      },
    });
  }

  // 品番の sched を更新して1件保存する。patch には作業日 days も含めて渡す（重複除去・昇順にして保存）
  // extra は sched と一緒に更新する品番の項目（担当チームなど）。保存は1回にまとめる
  function saveSched(partId, patch, extra) {
    const part = data.parts.find((p) => p.id === partId);
    if (!part) return;
    const sched = Object.assign({ target: null, perDay: null, days: [], updatedAt: "" }, part.sched, patch, { updatedAt: today() });
    sched.days = (sched.days || []).filter((d, i, a) => d && a.indexOf(d) === i).sort();
    const updatedPart = Object.assign({}, part, extra, { sched: sched });
    applyLocal({ parts: data.parts.map((p) => p.id === partId ? updatedPart : p) }, () => gasUpdatePart(updatedPart));
  }

  const allSummary = useMemo(() => data.parts.map((part) => {
    const recs = data.records.filter((r) => r.partId === part.id);
    const totalHours = recs.reduce((a, r) => a + r.hours, 0);
    const totalSales = (part.unitPrice || 0) * (part.qty || 0);
    const hourlyRate = totalHours > 0 ? totalSales / totalHours : 0;
    const estHoursPerUnit = (part.estMinPerUnit || 0) / 60;
    const estTotalHours = estHoursPerUnit * (part.qty || 0);
    const progress = estTotalHours > 0 ? Math.min(totalHours / estTotalHours, 1) : null;
    const workerMap = {};
    for (const r of recs) workerMap[r.memberName] = (workerMap[r.memberName] || 0) + r.hours;
    const remainDays = diffDays(today(), part.deadline);
    const remainHours = estTotalHours - totalHours;
    const dailyNeeded = (remainDays && remainDays > 0 && remainHours > 0) ? remainHours / remainDays : null;
    const qtyRecs = (data.qtyRecords || []).filter((r) => r.partId === part.id);
    const completedQty = qtyRecs.reduce((a, r) => a + (r.qty || 0), 0);
    const remainQty = Math.max((part.qty || 0) - completedQty, 0);
    const qtyProgress = part.qty > 0 ? Math.min(completedQty / part.qty, 1) : null;
    const profit = part.assigneeType === "outsource" && part.sellPrice && part.vendorPrice
      ? (part.sellPrice - part.vendorPrice) * part.qty : null;
    const profitRate = profit !== null && part.sellPrice > 0
      ? ((part.sellPrice - part.vendorPrice) / part.sellPrice) * 100 : null;
    const vendorName = part.assigneeType === "outsource"
      ? ((data.vendors.find((v) => v.id === part.assignee) || {}).name || "未設定") : null;
    const brandName = (data.brands.find((b) => b.id === part.brandId) || {}).name || null;
    return Object.assign({}, part, { totalHours, totalSales, hourlyRate, estHoursPerUnit, estTotalHours, progress, workerMap, recs, remainDays, dailyNeeded, completedQty, remainQty, qtyProgress, profit, profitRate, vendorName, brandName });
  }), [data.parts, data.records, data.qtyRecords, data.vendors]);

  // 量産のみ（既存の集計・カレンダー類はこちらを使う）
  const partSummary = useMemo(() => allSummary.filter((p) => p.kind !== "sample"), [allSummary]);
  // サンプルのみ
  const sampleSummary = useMemo(() => allSummary.filter((p) => p.kind === "sample"), [allSummary]);
  // 途中アラームの状態（品番ID → alarmStateOf の結果）。画面ごとに計算し直さないよう1か所で持つ
  const alarmStates = useMemo(() => {
    const m = {};
    data.parts.forEach((p) => { m[p.id] = alarmStateOf(p, data.records, data.alarmNotes, data.mqSettings); });
    return m;
  }, [data.parts, data.records, data.alarmNotes, data.mqSettings]);

  const activePart = allSummary.find((p) => p.id === ui.activePartId);
  const teamParts = useMemo(() => {
    if (!ui.selectedTeam) return [];
    return partSummary.filter((p) => p.assigneeType === "team" && p.assignee === ui.selectedTeam && !p.closedAt);
  }, [partSummary, ui.selectedTeam]);

  const dashItems = useMemo(() => partSummary.filter((p) => !p.closedAt).sort((a, b) => {
    if (!a.deadline) return 1; if (!b.deadline) return -1;
    return a.deadline.localeCompare(b.deadline);
  }), [partSummary]);

  // 品番マスター一覧は進行中のみ（完了品番は完了ボックスで見る。完了操作自体は既存のまま）
  const filteredMaster = useMemo(() => {
    const openParts = partSummary.filter((p) => !p.closedAt);
    if (ui.masterFilter === "all") return openParts;
    if (ui.masterFilter === "未割当") return openParts.filter((p) => !p.assignee || p.assignee === "未割当");
    if (ui.masterFilter === "外注") return openParts.filter((p) => p.assigneeType === "outsource");
    return openParts.filter((p) => p.assignee === ui.masterFilter);
  }, [partSummary, ui.masterFilter]);

  function addPart() {
    const f = ui.addPartForm;
    if (!f.partNo) return;
    const isOut = f.assigneeType === "outsource";
    const np = {
      id: genId(), partNo: f.partNo.trim(), partName: f.partName.trim(),
      unitPrice: parseFloat(f.unitPrice) || 0, pleatsPrice: parseFloat(f.pleatsPrice) || 0, qty: parseFloat(f.qty) || 0,
      estMinPerUnit: isOut ? 0 : (parseFloat(f.estMinPerUnit) || 0),
      deadline: f.deadline || null, status: f.status || "未着手", note: f.note.trim(),
      assignee: isOut ? f.vendorId : (f.assignee || "未割当"),
      assigneeType: f.assigneeType || "team",
      sellPrice: isOut ? (parseFloat(f.sellPrice) || 0) : 0,
      vendorPrice: isOut ? (parseFloat(f.vendorPrice) || 0) : 0,
      brandId: f.brandId || null,
      workMonth: f.workMonth || null,
      plan: normPlan(f.plan),
      sampleId: f.sampleId || null, // 元になったサンプル（量産 → サンプルの向き）
      createdAt: today(), closedAt: null,
    };
    const nd = Object.assign({}, data, { parts: data.parts.concat([np]) });
    setData(nd);
    set({ addPartForm: { partNo: "", partName: "", unitPrice: "", pleatsPrice: "", qty: "", estMinPerUnit: "", deadline: "", status: "未着手", note: "", assignee: "未割当", assigneeType: "team", vendorId: "", sellPrice: "", vendorPrice: "", brandId: "", workMonth: today().slice(0, 7), plan: emptyPlan(), sampleId: null }, screen: "master" });
    setSaving(true); setSaveError(false);
    gasAddPart(np).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  function savePart() {
    const f = ui.editPartForm;
    if (!f) return;
    const isOut = f.assigneeType === "outsource";
    // 完了済み品番だけ完了日を修正できる。空にして進行中へ戻すのは「再開する」の仕事なのでここでは不可。未来日も不可
    if (f.isClosed) {
      if (!f.closedAt) { window.alert("完了日は空にできません。進行中に戻すには「再開する」を使ってください"); return; }
      if (isFutureDate(f.closedAt)) { window.alert("完了日に未来の日付は入れられません"); return; }
    }
    const updatedPart = Object.assign({}, data.parts.find((p) => p.id === f.id), {
      partName: f.partName.trim(), unitPrice: parseFloat(f.unitPrice) || 0,
      pleatsPrice: parseFloat(f.pleatsPrice) || 0,
      qty: parseFloat(f.qty) || 0, estMinPerUnit: isOut ? 0 : (parseFloat(f.estMinPerUnit) || 0),
      deadline: f.deadline || null, status: f.status || "未着手", note: f.note.trim(),
      sellPrice: isOut ? (parseFloat(f.sellPrice) || 0) : 0,
      vendorPrice: isOut ? (parseFloat(f.vendorPrice) || 0) : 0,
      workMonth: f.workMonth || null, brandId: f.brandId || null,
      plan: normPlan(f.plan),
      // MQ分析用の変動費3項目（品番の総額・円。未入力=0）。プリーツ加工賃(pleatsPrice)とは別枠
      vMaterial: parseFloat(f.vMaterial) || 0, vOutsource: parseFloat(f.vOutsource) || 0, vShipping: parseFloat(f.vShipping) || 0,
    });
    // 完了日の修正（完了済みのみ）。進行中の品番は closedAt に触れない（この欄から完了にする裏口は作らない）
    if (f.isClosed) updatedPart.closedAt = f.closedAt;
    const nd = Object.assign({}, data, { parts: data.parts.map((p) => p.id === f.id ? updatedPart : p) });
    setData(nd);
    set({ editPartForm: null, screen: "part_detail" });
    setSaving(true); setSaveError(false);
    gasUpdatePart(updatedPart).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  // 指示枚数（色×サイズ）エディタ。品番マスターの登録/編集フォームで共用。onChange には新しい plan を渡す。
  function renderPlanEditor(rawPlan, onChange) {
    const p = normPlan(rawPlan);
    const sizes = p.sizes, colors = p.colors;
    const emit = (sz, cols) => onChange({ sizes: sz, colors: cols });
    const setSizeName = (i, v) => { const ns = sizes.slice(); ns[i] = v; emit(ns, colors); };
    const addSizeCol = () => emit(sizes.concat([""]), colors.map((c) => ({ name: c.name, counts: c.counts.concat([""]) })));
    const removeSizeCol = (i) => { if (sizes.length <= 1) return; emit(sizes.filter((_, k) => k !== i), colors.map((c) => ({ name: c.name, counts: c.counts.filter((_, k) => k !== i) }))); };
    const setColorName = (ci, v) => emit(sizes, colors.map((c, k) => k === ci ? { name: v, counts: c.counts } : c));
    const setCount = (ci, si, v) => emit(sizes, colors.map((c, k) => { if (k !== ci) return c; const nc = c.counts.slice(); nc[si] = v; return { name: c.name, counts: nc }; }));
    const addColorRow = () => emit(sizes, colors.concat([{ name: "", counts: sizes.map(() => "") }]));
    const removeColorRow = (ci) => { if (colors.length <= 1) return; emit(sizes, colors.filter((_, k) => k !== ci)); };
    const total = planTotal(p);
    const cellW = 54;
    const hCell = { width: cellW, minWidth: cellW, flex: "none" };
    const numCell = Object.assign({}, st.input, { textAlign: "center", padding: "8px 2px", width: cellW });
    const smallX = { border: "none", background: "none", color: "#c00", fontSize: 12, cursor: "pointer", padding: 2, lineHeight: 1 };
    return React.createElement("div", { style: { border: "1px solid var(--line)", borderRadius: 10, padding: 12, marginBottom: 14, background: "#fafbff" } },
      React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 } },
        React.createElement("div", { style: { fontSize: 12, fontWeight: 700, color: "var(--iquta)" } }, "指示枚数（色 × サイズ）"),
        React.createElement("div", { style: { fontSize: 12, color: "#666" } }, "合計 " + total + "枚")
      ),
      React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginBottom: 10, lineHeight: 1.5 } }, "ここに入れた色・サイズ・枚数が、裁断報告書と工程分析表の基準（指示数）になります。"),
      React.createElement("div", { style: { overflowX: "auto", paddingBottom: 4 } },
        React.createElement("div", { style: { display: "inline-block", minWidth: "100%" } },
          React.createElement("div", { style: { display: "flex", gap: 4, marginBottom: 6, alignItems: "flex-end" } },
            React.createElement("div", { style: { width: 96, minWidth: 96, flex: "none", fontSize: 10, color: "#aaa", alignSelf: "center" } }, "色 ＼ サイズ"),
            sizes.map((s, i) =>
              React.createElement("div", { key: i, style: Object.assign({}, hCell, { display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }) },
                sizes.length > 1 && React.createElement("button", { style: smallX, onClick: () => removeSizeCol(i) }, "✕"),
                React.createElement("input", { style: Object.assign({}, st.input, { textAlign: "center", padding: "6px 1px", width: cellW, fontSize: 16, fontWeight: 700 }), value: s, placeholder: "size", onChange: (e) => setSizeName(i, e.target.value) })
              )
            ),
            React.createElement("button", { style: Object.assign({}, st.ghostBtn, { flex: "none", padding: "6px 10px", alignSelf: "flex-end" }), onClick: addSizeCol }, "＋列")
          ),
          colors.map((c, ci) =>
            React.createElement("div", { key: ci, style: { display: "flex", gap: 4, marginBottom: 6, alignItems: "center" } },
              React.createElement("div", { style: { width: 96, minWidth: 96, flex: "none", display: "flex", alignItems: "center", gap: 2 } },
                colors.length > 1 && React.createElement("button", { style: smallX, onClick: () => removeColorRow(ci) }, "✕"),
                React.createElement("input", { style: Object.assign({}, st.input, { padding: "8px 6px", fontSize: 16 }), placeholder: "色名", value: c.name, onChange: (e) => setColorName(ci, e.target.value) })
              ),
              c.counts.map((v, si) =>
                React.createElement("input", { key: si, style: numCell, type: "number", min: "0", inputMode: "numeric", placeholder: "0", value: v, onChange: (e) => setCount(ci, si, e.target.value) })
              )
            )
          )
        )
      ),
      React.createElement("button", { style: Object.assign({}, st.ghostBtn, { marginTop: 4 }), onClick: addColorRow }, "＋ 色を追加")
    );
  }

  function updatePartAssignee(id, assignee, assigneeType) {
    const updatedPart = Object.assign({}, data.parts.find((p) => p.id === id), { assignee, assigneeType });
    const nd = Object.assign({}, data, { parts: data.parts.map((p) => p.id === id ? updatedPart : p) });
    setData(nd);
    setSaving(true); setSaveError(false);
    gasUpdatePart(updatedPart).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  // 完了にする。closedAt のみ設定（statusは触らない・従来どおり）。
  // closedAt は省略可で、省略時は従来と同じ今日。形式は既存レコードと同じ "YYYY-MM-DD"（完了分析・完了ボックス・CSVが文字列比較するため揃える）
  function closePart(id, closedAt) {
    const updatedPart = Object.assign({}, data.parts.find((p) => p.id === id), { closedAt: closedAt || today() });
    const nd = Object.assign({}, data, { parts: data.parts.map((p) => p.id === id ? updatedPart : p) });
    setData(nd);
    setSaving(true); setSaveError(false);
    gasUpdatePart(updatedPart).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  // 「完了にする」ボタンの入口（品番詳細・チームリーダー画面で共用）。
  // 完了日が未入力なら今日＝従来と同じ1タップ。未来日は保存せず知らせる。保存できたら true
  function submitClose(id, dateStr) {
    const d = dateStr || today();
    if (isFutureDate(d)) { window.alert("完了日に未来の日付は入れられません"); return false; }
    closePart(id, d);
    set({ closeDateFor: null, closeDateInput: "" });
    return true;
  }

  function reopenPart(id) {
    const updatedPart = Object.assign({}, data.parts.find((p) => p.id === id), { closedAt: null });
    const nd = Object.assign({}, data, { parts: data.parts.map((p) => p.id === id ? updatedPart : p) });
    setData(nd);
    setSaving(true); setSaveError(false);
    gasUpdatePart(updatedPart).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  function deletePart(id) {
    const nd = Object.assign({}, data, {
      parts: data.parts.filter((p) => p.id !== id),
      records: data.records.filter((r) => r.partId !== id),
      qtyRecords: (data.qtyRecords || []).filter((r) => r.partId !== id)
    });
    setData(nd);
    setSaving(true); setSaveError(false);
    gasDeletePart(id).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  function startEdit(part) {
    set({ editPartForm: { id: part.id, partName: part.partName || "", unitPrice: part.unitPrice || "", pleatsPrice: part.pleatsPrice || "", qty: part.qty || "", estMinPerUnit: part.estMinPerUnit || "", deadline: part.deadline || "", status: part.status || "未着手", note: part.note || "", sellPrice: part.sellPrice || "", vendorPrice: part.vendorPrice || "", assigneeType: part.assigneeType || "team", workMonth: part.workMonth || "", brandId: part.brandId || "", plan: normPlan(part.plan),
      // MQ分析用の変動費3項目（品番の総額・円。未入力=0）
      vMaterial: part.vMaterial || "", vOutsource: part.vOutsource || "", vShipping: part.vShipping || "",
      // 完了日の修正用。isClosed は「フォームを開いた時点で完了済みか」（入力欄を空にしても欄が消えないよう値とは別に持つ）
      isClosed: !!part.closedAt, closedAt: part.closedAt || "" }, screen: "edit_part" });
  }

  function addRecord() {
    const f = ui.memberForm;
    const member = data.members.find((m) => m.id === f.memberId);
    if (!member || !f.partId || !f.hours) return;
    const newRecord = { id: genId(), partId: f.partId, memberId: f.memberId, memberName: member.name, hours: parseFloat(f.hours), date: f.date };
    const nd = Object.assign({}, data, { records: data.records.concat([newRecord]) });
    setData(nd);
    setMF({ hours: "" });
    setSaving(true); setSaveError(false);
    gasAddRecord(newRecord).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  function deleteRecord(id) {
    const nd = Object.assign({}, data, { records: data.records.filter((r) => r.id !== id) });
    setData(nd);
    setSaving(true);
    setSaveError(false);
    gasDeleteRecord(id).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  // 作業時間の訂正（個人ページの行タップ）。GASに上書きアクションが無いため、
  // 「新しい記録を追加 → 成功したら古い記録を削除」の順で行う。
  // 逆順にしない：途中で失敗したとき、記録が消えるより重複が残る方が安全（重複は画面から消せる）。
  // dlg＝いまのダイアログの状態。やり直しのときは同じ新レコード（同じid）を使い、二重追加を防ぐ。
  function fixRecordHours(dlg) {
    const old = data.records.find((r) => r.id === dlg.id);
    if (!old || dlg.busy || recFixInFlight) return;
    const h = parseFloat(dlg.hours);
    // 追加済み（残りは古い記録の削除だけ）のときは、上限の再判定をしない（新レコードが合計に入っているため）
    if (!dlg.added && dayHoursBlocked(dayHoursOf(data.records, old.memberId, old.date, old.id), h)) return;
    recFixInFlight = true; // 画面の再描画より先に2回目が押されても、二重に保存しない
    // 追加済み（前回は削除だけ失敗）ならそのレコードを使う。未追加なら作る（やり直し時は同じidで時間だけ差し替え）
    const rec = dlg.added
      ? dlg.newRec
      : Object.assign({}, old, { id: (dlg.newRec && dlg.newRec.id) || genId(), hours: h });
    // 工程外の時間は内数なので、訂正後の時間を超えないよう切り詰める
    if (!dlg.added && rec.otherHours > h) rec.otherHours = h;
    const base = Object.assign({}, dlg, { newRec: rec, confirmDel: false });
    set({ recFixDlg: Object.assign({}, base, { busy: true, err: "" }) });
    setSaving(true); setSaveError(false);
    const addStep = dlg.added ? Promise.resolve() : gasAddRecord(rec, true).then(() => {
      setData((prev) => Object.assign({}, prev, { records: prev.records.filter((r) => r.id !== rec.id).concat([rec]) }));
    });
    addStep.then(
      () => gasDeleteRecord(old.id).then(
        () => {
          setData((prev) => Object.assign({}, prev, { records: prev.records.filter((r) => r.id !== old.id) }));
          set({ recFixDlg: null });
        },
        (e) => {
          console.error(e);
          set({ recFixDlg: Object.assign({}, base, { busy: false, added: true, err: "新しい時間は保存できましたが、古い記録を消せませんでした。電波を確かめて、もう一度「保存」を押してください" }) });
        }
      ),
      (e) => {
        console.error(e);
        set({ recFixDlg: Object.assign({}, base, { busy: false, err: "保存できませんでした。電波を確かめて、もう一度「保存」を押してください" }) });
      }
    ).finally(() => { recFixInFlight = false; setSaving(false); });
  }

  // 完成枚数をまとめて記録する（リーダー画面）。画面へは一度に足し、サーバーへは1件ずつ順番に送る。
  // 再送や成否の判定は gasAddSafe に任せる（失敗した分は未送信の待ち行列に積まれる）
  async function saveQtyQuick() {
    if (qtySendingRef.current || saving) return; // 二度押し防止
    const rows = qtyQuickRows(ui.qtyQuick.vals, sortByDeadline(teamParts));
    if (rows.length === 0) return;
    const date = ui.qtyQuick.date || today();
    const newRecords = rows.map((r) => ({ id: genId(), partId: r.partId, qty: r.qty, date }));
    setData((d) => Object.assign({}, d, { qtyRecords: (d.qtyRecords || []).concat(newRecords) }));
    setQQ({ vals: {} }); // 日付は変えない
    qtySendingRef.current = true;
    setQtySending(true);
    setSaving(true);
    setSaveError(false);
    let failed = false;
    try {
      for (const rec of newRecords) {
        // 1件失敗しても残りは続ける
        try { await gasAddQtyRecord(rec); } catch (e) { console.error(e); failed = true; }
      }
      if (failed) setSaveError(true);
    } finally {
      qtySendingRef.current = false;
      setQtySending(false);
      setSaving(false);
    }
  }

  // ── 完成枚数の訂正（品番・枚数・日付）と削除 ──
  // 保存に失敗したときの文言（訂正・削除で共通）
  const QTY_FIX_ERR = "保存できませんでした。電波を確かめて、もう一度押してください";

  // GASは保存できているのに、応答だけ受け取れないことがある（302リダイレクト経由で失われる）。
  // そのときはサーバーのデータを読み直し、check(サーバー上のその記録 or undefined) が true なら成功とみなす。
  function qtyServerCheck(id, check) {
    return gasLoad().then((d) => {
      const found = ((d && d.qtyRecords) || []).find((r) => r && r.id === id);
      if (!check(found)) throw new Error("qtyRecords: サーバーに反映されていません");
    });
  }

  // 訂正の保存。id は変えず、既存の upsertItem で上書きする。
  // 画面のデータは「保存できてから」書き換える（先に変えると、失敗時に画面だけ直って見えるため）。
  function fixQtyRecord(d) {
    const rec = (data.qtyRecords || []).find((r) => r.id === d.id);
    if (!rec || d.busy) return;
    const plan = qtyFixPlan(rec, d);
    if (plan.err) { set({ qtyFixDlg: Object.assign({}, d, { err: plan.err }) }); return; }
    if (!plan.changed) return;
    const next = Object.assign({}, rec, plan.patch);
    set({ qtyFixDlg: Object.assign({}, d, { busy: true, err: "", confirmDel: false }) });
    setSaving(true);
    gasUpsertItem("qtyRecords", next)
      .catch((e) => {
        console.error(e);
        // 応答が受け取れなかっただけかもしれないので、サーバーの値が訂正後と同じかを確かめる
        return qtyServerCheck(rec.id, (r) => !!r && r.partId === next.partId && r.qty === next.qty && r.date === next.date);
      })
      .then(() => {
        setData((prev) => Object.assign({}, prev, { qtyRecords: (prev.qtyRecords || []).map((x) => (x.id === rec.id ? next : x)) }));
        set({ qtyFixDlg: null });
      })
      .catch((e) => {
        console.error(e);
        set({ qtyFixDlg: Object.assign({}, d, { busy: false, err: QTY_FIX_ERR, confirmDel: false }) });
      })
      .finally(() => setSaving(false));
  }

  // 削除。こちらも「消せてから」画面のデータから外す。
  function deleteQtyRecord(d) {
    if (d.busy) return;
    set({ qtyFixDlg: Object.assign({}, d, { busy: true, err: "" }) });
    setSaving(true);
    gasDeleteItem("qtyRecords", d.id)
      .catch((e) => { console.error(e); return qtyServerCheck(d.id, (r) => !r); })
      .then(() => {
        setData((prev) => Object.assign({}, prev, { qtyRecords: (prev.qtyRecords || []).filter((x) => x.id !== d.id) }));
        set({ qtyFixDlg: null });
      })
      .catch((e) => {
        console.error(e);
        set({ qtyFixDlg: Object.assign({}, d, { busy: false, err: QTY_FIX_ERR, confirmDel: false }) });
      })
      .finally(() => setSaving(false));
  }

  // ── 途中アラーム: 進み具合の入力（リーダーの確認の記録）──
  // 誰でも入力できる（既存アプリに権限の仕組みが無いため）。同じ品番・同じ段階は1件だけ（入れ直したら上書き）。
  function openAlarmDlg(partId, level) {
    const ex = (data.alarmNotes || []).find((n) => n.partId === partId && n.level === level);
    set({ alarmDlg: {
      partId: partId, level: level,
      flowOk: ex ? ex.flowOk : null, stuckStep: ex ? (ex.stuckStep || "") : "",
      progress: (ex && ex.progress !== null && ex.progress !== undefined) ? String(ex.progress) : "",
      onTime: ex ? ex.onTime : null, needHelp: !!(ex && ex.needHelp), memo: ex ? (ex.memo || "") : "",
      memberId: (ex && ex.memberId) || ui.memberForm.memberId || "", err: "", busy: false,
    } });
  }
  // 入力の不足を文で返す（無ければ ""）
  function alarmDlgCheck(d) {
    if (!d.memberId) return "入力した人の名前を選んでください";
    if (d.level === 25 && d.flowOk === null) return "「流れはできましたか」を選んでください";
    const pr = Number(d.progress);
    if (d.level !== 25 && !(d.progress !== "" && Number.isInteger(pr) && pr >= 0 && pr <= 10)) return "「全体の何割くらいが済みましたか」を選んでください";
    if (d.level === 75 && d.onTime === null) return "「納期に間に合いそうですか」を選んでください";
    return "";
  }
  // 保存。完成枚数の訂正と同じ経路（upsertItem）。画面のデータは保存できてから書き換える。
  // GAS が未対応なら保存は失敗するが、入力欄にその旨を出すだけでアプリは落ちない（既存の保存失敗の表示にも乗せる）
  function saveAlarmNote() {
    const d = ui.alarmDlg;
    if (!d || d.busy) return;
    const err = alarmDlgCheck(d);
    if (err) { set({ alarmDlg: Object.assign({}, d, { err: err }) }); return; }
    const part = data.parts.find((p) => p.id === d.partId);
    const member = data.members.find((m) => m.id === d.memberId);
    if (!part || !member) return;
    const state = alarmStateOf(part, data.records, data.alarmNotes, data.mqSettings);
    const ex = (data.alarmNotes || []).find((n) => n.partId === d.partId && n.level === d.level);
    const note = {
      id: ex ? ex.id : genId(), partId: d.partId, level: d.level, date: today(),
      flowOk: d.level === 25 ? !!d.flowOk : null,
      stuckStep: d.level === 25 ? (d.stuckStep || "").trim() : "",
      progress: d.level === 25 ? null : Number(d.progress),
      onTime: d.level === 75 ? !!d.onTime : null,
      needHelp: !!d.needHelp, memo: (d.memo || "").trim(),
      memberId: member.id, memberName: member.name,
      hoursAt: state.hours, expectedHours: state.expectedHours,
    };
    set({ alarmDlg: Object.assign({}, d, { busy: true, err: "" }) });
    setSaving(true); setSaveError(false);
    gasUpsertItem("alarmNotes", note)
      .then(() => {
        setData((prev) => Object.assign({}, prev, { alarmNotes: (prev.alarmNotes || []).filter((n) => n.id !== note.id).concat([note]) }));
        set({ alarmDlg: null });
      })
      .catch((e) => {
        console.error(e);
        setSaveError(true);
        set({ alarmDlg: Object.assign({}, d, { busy: false, err: "保存できませんでした。電波のよいところで、もう一度「保存する」を押してください" }) });
      })
      .finally(() => setSaving(false));
  }
  // 進み具合の入力欄（ホームと品番の詳細で共通。見た目は完成枚数の訂正に揃える）
  function alarmDlgEl() {
    const d = ui.alarmDlg;
    if (!d) return null;
    const part = data.parts.find((p) => p.id === d.partId);
    if (!part) return null;
    const state = alarmStates[part.id] || alarmStateOf(part, data.records, data.alarmNotes, data.mqSettings);
    const close = () => { if (!d.busy) set({ alarmDlg: null }); };
    const patch = (x) => set({ alarmDlg: Object.assign({}, d, { err: "" }, x) });
    const labelSt = { fontSize: 11, color: "#888", margin: "14px 0 6px" };
    const choice = (on, label, onClick) => React.createElement("button", {
      type: "button", disabled: d.busy, "aria-pressed": on,
      style: Object.assign({}, st.assignBtn, { minHeight: 44, padding: "8px 18px", fontSize: 14, flex: 1 }, on ? st.assignBtnActive : {}),
      onClick: onClick,
    }, label);
    const row = (children) => React.createElement("div", { style: { display: "flex", gap: 8 } }, children);
    const errBox = { background: "#fdf6f6", border: "1px solid #f0dbdb", borderRadius: 8, padding: "10px 12px", fontSize: 12, color: "var(--aka)", fontWeight: 600, lineHeight: 1.6, marginTop: 12 };
    return React.createElement("div", {
      style: { position: "fixed", inset: 0, background: "rgba(28,35,51,.4)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 },
      onClick: (e) => { if (e.target === e.currentTarget) close(); },
    },
      React.createElement("div", { style: { background: "#fff", borderRadius: 14, width: "100%", maxWidth: 420, maxHeight: "100%", overflowY: "auto", padding: 20, boxSizing: "border-box" } },
        React.createElement("div", { style: { fontSize: 17, fontWeight: 700 } }, part.partNo + "　" + d.level + "%の確認"),
        React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginTop: 6, lineHeight: 1.6 } },
          (part.partName ? part.partName + "　" : "") + "実績" + fmtAlarmH(state.hours) + (state.expectedHours ? "／想定" + fmtAlarmH(state.expectedHours) : "")),
        d.level === 25 && React.createElement(React.Fragment, null,
          React.createElement("div", { style: labelSt }, "流れはできましたか"),
          row([choice(d.flowOk === true, "はい", () => patch({ flowOk: true })), choice(d.flowOk === false, "まだ", () => patch({ flowOk: false }))]),
          React.createElement("div", { style: labelSt }, "止まっている工程（あれば）"),
          React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 46 }), type: "text", value: d.stuckStep, disabled: d.busy, onChange: (e) => patch({ stuckStep: e.target.value }) })
        ),
        d.level !== 25 && React.createElement(React.Fragment, null,
          React.createElement("div", { style: labelSt }, "全体の何割くらいが済みましたか"),
          React.createElement("select", { style: Object.assign({}, st.input, { minHeight: 46 }), value: d.progress, disabled: d.busy, onChange: (e) => patch({ progress: e.target.value }) },
            React.createElement("option", { value: "" }, "選んでください"),
            [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => React.createElement("option", { key: v, value: String(v) }, v === 10 ? "10割（ぜんぶ）" : v + "割"))
          )
        ),
        d.level === 75 && React.createElement(React.Fragment, null,
          React.createElement("div", { style: labelSt }, "納期に間に合いそうですか"),
          row([choice(d.onTime === true, "はい", () => patch({ onTime: true })), choice(d.onTime === false, "きびしい", () => patch({ onTime: false }))])
        ),
        React.createElement("div", { style: labelSt }, "ひとこと（あれば）"),
        React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 46 }), type: "text", value: d.memo, disabled: d.busy, onChange: (e) => patch({ memo: e.target.value }) }),
        React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 10, minHeight: 44, marginTop: 14, fontSize: 14, fontWeight: 700, cursor: "pointer" } },
          React.createElement("input", { type: "checkbox", checked: !!d.needHelp, disabled: d.busy, style: { width: 20, height: 20 }, onChange: (e) => patch({ needHelp: e.target.checked }) }),
          "対策が必要（社長に相談する）"
        ),
        React.createElement("div", { style: labelSt }, "入力した人"),
        React.createElement("select", { style: Object.assign({}, st.input, { minHeight: 46 }), value: d.memberId, disabled: d.busy, onChange: (e) => patch({ memberId: e.target.value }) },
          React.createElement("option", { value: "" }, "選択してください"),
          data.members.map((m) => React.createElement("option", { key: m.id, value: m.id }, m.name))
        ),
        d.busy && React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginTop: 10 } }, "保存中…"),
        d.err && React.createElement("div", { style: errBox }, d.err),
        React.createElement("div", { style: { display: "flex", gap: 8, marginTop: 16 } },
          React.createElement("button", { type: "button", style: Object.assign({}, st.ghostBtn, { flex: 1, minHeight: 48, fontSize: 14 }), disabled: d.busy, onClick: close }, "閉じる"),
          React.createElement("button", { type: "button", style: Object.assign({}, st.primaryBtn, { flex: 2, marginTop: 0, minHeight: 48 }, d.busy ? { opacity: 0.5, cursor: "default" } : {}), disabled: d.busy, onClick: saveAlarmNote }, "保存する")
        )
      )
    );
  }
  // 確認の記録1件の中身を1行の文にする（品番の詳細・管理者向けの一覧で共通）
  function alarmNoteText(n) {
    const parts = [];
    if (n.level === 25) { parts.push("流れ：" + (n.flowOk ? "できた" : "まだ")); if (n.stuckStep) parts.push("止まっている工程：" + n.stuckStep); }
    else {
      if (n.progress !== null && n.progress !== undefined) parts.push("済み：" + n.progress + "割");
      if (n.expectedHours > 0) parts.push("時間" + Math.round((n.hoursAt || 0) / n.expectedHours * 100) + "%");
      if (n.level === 75 && n.onTime !== null && n.onTime !== undefined) parts.push("納期：" + (n.onTime ? "間に合いそう" : "きびしい"));
    }
    return parts.join("　");
  }
  // 品番のアラームの経過（品番の詳細に出す）。時間の割合と済んだ割合を並べて見せるだけで、良い・悪いの判定文は出さない
  function alarmHistoryEl(p) {
    const s = alarmStates[p.id];
    if (!s) return null;
    const notes = (data.alarmNotes || []).filter((n) => n.partId === p.id);
    if (s.reason && notes.length === 0) return null; // 対象外の品番（外注・サンプル・完了・単価なし など）には出さない
    const levels = s.levels.length ? s.levels : ALARM_LEVELS.filter((l) => notes.some((n) => n.level === l));
    const lineSt = { display: "flex", alignItems: "center", gap: 8, minHeight: 36, fontSize: 13, lineHeight: 1.6, borderTop: "1px solid var(--line-soft)", padding: "6px 0" };
    return React.createElement("div", { style: Object.assign({}, st.card, { marginBottom: 16 }) },
      React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8, gap: 8, flexWrap: "wrap" } },
        React.createElement("span", { style: { fontSize: 13, fontWeight: 700 } }, "途中の確認"),
        s.expectedHours > 0 && React.createElement("span", { style: { fontSize: 12, color: "var(--soft)" } }, "実績" + fmtAlarmH(s.hours) + "／想定" + fmtAlarmH(s.expectedHours) + "（" + Math.round(s.ratio * 100) + "%）")
      ),
      s.over && React.createElement("div", { style: { fontSize: 13, fontWeight: 700, color: "var(--iquta)", background: "var(--iquta-bg)", borderRadius: 8, padding: "8px 12px", marginBottom: 8 } }, "想定時間を超えています（実績" + fmtAlarmH(s.hours) + "／想定" + fmtAlarmH(s.expectedHours) + "）"),
      levels.map((l) => {
        const n = notes.find((x) => x.level === l);
        if (n) return React.createElement("div", { key: l, style: Object.assign({}, lineSt, { alignItems: "flex-start" }) },
          React.createElement("span", { style: { fontWeight: 700, flex: "none", minWidth: 36 } }, l + "%"),
          React.createElement("span", { style: { flex: 1, minWidth: 0 } },
            React.createElement("div", { style: { color: "var(--soft)" } }, "（" + fmtMD(n.date) + "　" + (n.memberName || "") + "）"),
            React.createElement("div", null, alarmNoteText(n),
              n.needHelp && React.createElement("span", { style: { display: "inline-block", marginLeft: 6, fontSize: 11, color: "var(--iquta)", border: "1px solid var(--line)", borderRadius: 4, padding: "1px 5px", whiteSpace: "nowrap" } }, "社長に相談")),
            n.memo && React.createElement("div", { style: { fontSize: 12, color: "var(--soft)" } }, "「" + n.memo + "」")
          ),
          !p.closedAt && React.createElement("button", { type: "button", style: Object.assign({}, st.detailLink, { fontSize: 12, flex: "none", minHeight: 36 }), onClick: () => openAlarmDlg(p.id, l) }, "直す")
        );
        if (s.reached.indexOf(l) >= 0) return React.createElement("div", { key: l, style: lineSt },
          React.createElement("span", { style: { fontWeight: 700, flex: "none", minWidth: 36 } }, l + "%"),
          React.createElement("span", { style: { flex: 1 } }, "達しました" + (s.pending === l ? "（確認待ち）" : "")),
          React.createElement("button", { type: "button", style: Object.assign({}, st.inlineBtn, { padding: "8px 12px", fontSize: 13, flex: "none" }), onClick: () => openAlarmDlg(p.id, l) }, "進み具合を入力")
        );
        return React.createElement("div", { key: l, style: Object.assign({}, lineSt, { color: "var(--faint)" }) },
          React.createElement("span", { style: { fontWeight: 700, flex: "none", minWidth: 36 } }, l + "%"),
          React.createElement("span", null, "まだ達していません")
        );
      })
    );
  }

  // 完成枚数の記録1行（リーダー画面の「最近の入力」と、品番詳細の「入力履歴」で共通）。
  // 行を押すと訂正ダイアログが開く。showPart=true のとき品番も出す。
  function qtyRowEl(r, showPart) {
    const part = data.parts.find((p) => p.id === r.partId);
    // まとめ送信中は、まだサーバーに無い行を直せてしまうため押せなくする
    return React.createElement("button", {
      key: r.id, type: "button", disabled: qtySending,
      style: { display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 44, background: "none", border: "none", borderBottom: "1px solid #f0eeea", padding: "6px 0", fontSize: 14, color: "var(--ink)", textAlign: "left", cursor: qtySending ? "default" : "pointer", opacity: qtySending ? 0.6 : 1, fontFamily: "inherit" },
      onClick: () => set({ qtyFixDlg: { id: r.id, partId: r.partId, qty: "", date: r.date, err: "", busy: false, confirmDel: false } }),
    },
      React.createElement("span", { style: { flex: "0 0 auto", color: "var(--soft)", fontSize: 13 } }, r.date.slice(5).replace("-", "/")),
      showPart
        ? React.createElement("span", { style: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } },
            part ? part.partNo + (part.partName ? "（" + part.partName + "）" : "") : "削除済みの品番",
            part && part.closedAt && React.createElement("span", { style: { marginLeft: 6, fontSize: 10, color: "#777", background: "#eeece6", borderRadius: 4, padding: "2px 5px" } }, "完了")
          )
        : React.createElement("span", { style: { flex: 1 } }),
      React.createElement("span", { style: { flex: "0 0 auto", fontWeight: 700 } }, (showPart ? "" : "+") + r.qty + "枚"),
      React.createElement("span", { style: { flex: "0 0 auto", color: "#bbb", fontSize: 18 } }, "›")
    );
  }

  // 完成枚数の訂正ダイアログ（リーダー画面と品番詳細で共通。見た目は作業時間の訂正に揃える）
  function qtyFixDlgEl() {
    const d = ui.qtyFixDlg;
    if (!d) return null;
    const rec = (data.qtyRecords || []).find((r) => r.id === d.id);
    if (!rec) return null;
    const cur = data.parts.find((p) => p.id === rec.partId);
    const partLabel = (p) => p.partNo + (p.partName ? "（" + p.partName + "）" : "") + (p.closedAt ? "　※完了" : "");
    const options = qtyFixPartOptions(data.parts, rec);
    const plan = qtyFixPlan(rec, d);
    const canSave = !d.busy && !plan.err && plan.changed;
    const close = () => { if (!d.busy) set({ qtyFixDlg: null }); };
    const patch = (x) => set({ qtyFixDlg: Object.assign({}, d, { err: "", confirmDel: false }, x) });
    const labelSt = { fontSize: 11, color: "#888", margin: "12px 0 4px" };
    const redBox = { background: "#fdf6f6", border: "1px solid #f0dbdb", borderRadius: 8, padding: "10px 12px", fontSize: 12, color: "var(--aka)", fontWeight: 600, lineHeight: 1.6, marginTop: 12 };
    return React.createElement("div", {
      style: { position: "fixed", inset: 0, background: "rgba(28,35,51,.4)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 },
      onClick: (e) => { if (e.target === e.currentTarget) close(); },
    },
      React.createElement("div", { style: { background: "#fff", borderRadius: 14, width: "100%", maxWidth: 420, maxHeight: "100%", overflowY: "auto", padding: 20, boxSizing: "border-box" } },
        React.createElement("div", { style: { fontSize: 17, fontWeight: 700 } }, "完成枚数の訂正"),
        React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginTop: 6, lineHeight: 1.6 } },
          "現在　" + rec.date.slice(5).replace("-", "/") + " ・ " + (cur ? cur.partNo : "削除済みの品番") + " ・ " + rec.qty + "枚"),
        React.createElement("div", { style: labelSt }, "品番"),
        React.createElement("select", { style: Object.assign({}, st.input, { minHeight: 46 }), value: d.partId, disabled: d.busy, onChange: (e) => patch({ partId: e.target.value }) },
          options.map((p) => React.createElement("option", { key: p.id, value: p.id }, partLabel(p)))
        ),
        // 枚数は空で開く（今の値の後ろに打ち足して「1010」のようになる事故を防ぐ）。空欄のままなら枚数は変えない
        React.createElement("div", { style: labelSt }, "枚数（変えないときは空欄のまま）"),
        React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 46 }), type: "number", inputMode: "numeric", min: "1", placeholder: "いまは " + rec.qty + "枚", value: d.qty, disabled: d.busy, onChange: (e) => patch({ qty: e.target.value }) }),
        React.createElement("div", { style: labelSt }, "日付"),
        React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 46 }), type: "date", value: d.date, disabled: d.busy, onChange: (e) => patch({ date: e.target.value }) }),
        plan.err && !d.err && React.createElement("div", { style: redBox }, plan.err),
        d.busy && React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginTop: 10 } }, "保存中…"),
        d.err && React.createElement("div", { style: redBox }, d.err),
        React.createElement("div", { style: { display: "flex", gap: 10, marginTop: 16 } },
          React.createElement("button", { style: Object.assign({}, st.ghostBtn, { flex: 1, minHeight: 46 }), disabled: d.busy, onClick: close }, "やめる"),
          React.createElement("button", { style: Object.assign({}, st.primaryBtn, { flex: 1, marginTop: 0, minHeight: 46, opacity: canSave ? 1 : 0.35 }), disabled: !canSave, onClick: () => fixQtyRecord(d) }, "保存")
        ),
        // 削除は誤タップ防止のため2段階（1回目で文言が変わり、2回目で消す）
        React.createElement("div", { style: { textAlign: "center", marginTop: 18 } },
          React.createElement("button", {
            style: { background: d.confirmDel ? "var(--aka)" : "none", color: d.confirmDel ? "#fff" : "var(--aka)", border: "none", borderRadius: 8, padding: "10px 16px", fontSize: 13, fontWeight: 600, cursor: "pointer", minHeight: 44 },
            disabled: d.busy,
            onClick: () => { if (!d.confirmDel) { set({ qtyFixDlg: Object.assign({}, d, { confirmDel: true, err: "" }) }); return; } deleteQtyRecord(d); }
          }, d.confirmDel ? "本当に削除する（もう一度押す）" : "この記録を削除")
        )
      )
    );
  }

  // 生産価値の日報：選択中の品番の工程表から、枚数を入れた工程だけを一括追記
  function addKoteiRecords() {
    const partId = ui.kEntryPartId;
    const member = data.members.find((m) => m.id === ui.memberForm.memberId);
    if (!partId || !member) return;
    const sheet = (data.koteiSheets || []).find((s) => s.partId === partId);
    if (!sheet) return;
    const part = data.parts.find((p) => p.id === partId) || {};
    const date = ui.memberForm.date || today();
    const totalSec = sheet.totalSec || 0;
    const steps = (sheet.blocks || []).filter((b) => b.type === "step");
    let curPart = "";
    const newRecs = [];
    const entryId = Date.now().toString(36) + genId(); // この1回の記録でできる全レコードに同じ値を付ける
    steps.forEach((b) => {
      if (b.part) curPart = b.part;
      const q = parseFloat((ui.kEntryQty || {})[b.id]);
      if (!koteiStepPicked(ui.kEntryOff, b.id, q)) return;
      newRecs.push({
        id: genId(), entryId: entryId, date: date, memberId: member.id, memberName: member.name,
        partId: partId, stepId: b.id, stepPart: curPart, stepAct: b.act || "",
        stepSec: parseKoteiTime(b.time), qty: q,
        totalSec: totalSec, unitPrice: part.unitPrice || 0, pleatsPrice: part.pleatsPrice || 0,
      });
    });
    if (newRecs.length === 0) return;
    const nd = Object.assign({}, data, { koteiRecords: (data.koteiRecords || []).concat(newRecs) });
    setData(nd);
    set({ kEntryQty: {}, kEntryOff: {}, kEntryPartId: "" });
    setSaving(true); setSaveError(false);
    gasAddKoteiRecords(newRecs).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  // 記録済みの枚数を直す。既存の upsertItem に1件ずつ乗せる（idはそのまま・qtyだけ変える）。
  // 途中で失敗したらそこで止め、どこまで直せたかを出す。同じ操作をもう一度実行すれば残りが直る。
  function fixKoteiQty(ids, qty) {
    const q = parseFloat(qty);
    if (!(q >= 1)) return;
    const targets = (data.koteiRecords || []).filter((r) => ids.indexOf(r.id) >= 0);
    if (targets.length === 0) return;
    set({ kFixProg: { done: 0, total: targets.length, err: "" } });
    setSaving(true); setSaveError(false);
    let done = 0;
    targets.reduce((p, r) => p.then(() => gasUpsertItem("koteiRecords", Object.assign({}, r, { qty: q })).then(() => {
      done++;
      // 1件ごとに画面へ反映する（途中で失敗しても、直った分だけが残る）
      setData((prev) => Object.assign({}, prev, { koteiRecords: (prev.koteiRecords || []).map((x) => (x.id === r.id ? Object.assign({}, x, { qty: q }) : x)) }));
      set({ kFixProg: { done: done, total: targets.length, err: "" } });
    })), Promise.resolve())
      .then(() => { set({ kFixDlg: null, kFixProg: null }); })
      .catch((e) => {
        console.error(e);
        setSaveError(true);
        set({ kFixProg: { done: done, total: targets.length, err: done + "件まで修正済み、残り" + (targets.length - done) + "件は未修正です。もう一度「修正する」を押してください" } });
      })
      .finally(() => setSaving(false));
  }

  function deleteKoteiRecord(id) {
    const nd = Object.assign({}, data, { koteiRecords: (data.koteiRecords || []).filter((r) => r.id !== id) });
    setData(nd);
    setSaving(true); setSaveError(false);
    gasDeleteItem("koteiRecords", id).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  // 統合入力：選択した品番について、時間（あれば）と工程の枚数（あれば）を1回で保存
  // mode：ボタンから直接呼ばれたときはイベントが入るので、文字列のときだけ意味を持たせる
  //   "force"   … 二重登録の確認で「追加で記録する」を選んだ（時間も足す）
  //   "noHours" … 「時間は足さず、枚数だけ記録」を選んだ
  function saveEntry(mode) {
    const f = ui.memberForm;
    const member = data.members.find((m) => m.id === f.memberId);
    if (!member || !f.partId) return;
    const date = f.date || today();
    let newRecord = null;
    const koteiRecs = [];
    const skipHours = mode === "noHours";
    // 同じ品番に同じ時間がすでにある → 保存せず、確認ダイアログを出す（確認済みなら通す）
    if (!skipHours && mode !== "force" && sameHoursRecorded(data.records, f.memberId, date, f.partId, parseFloat(f.hours))) {
      set({ dupAsk: true });
      return;
    }
    // 時間（工程外＝芯貼り・裁断・サポートなど工程表に載らない作業の時間を内数で持つ）
    if (!skipHours && f.hours && parseFloat(f.hours) > 0) {
      // 1日の合計が上限以上になる時間は保存しない（画面側でもボタンを止めているが、ここが最終の砦）
      if (dayHoursBlocked(dayHoursOf(data.records, f.memberId, date), parseFloat(f.hours))) return;
      const oh = f.otherOn ? Math.min(Math.max(parseFloat(f.other) || 0, 0), parseFloat(f.hours)) : 0;
      newRecord = { id: genId(), partId: f.partId, memberId: f.memberId, memberName: member.name, hours: parseFloat(f.hours), otherHours: oh, date: date };
    }
    // 工程の枚数（工程表がある品番のみ）
    const sheet = (data.koteiSheets || []).find((s) => s.partId === f.partId);
    if (sheet) {
      const part = data.parts.find((p) => p.id === f.partId) || {};
      const totalSec = sheet.totalSec || 0;
      const steps = (sheet.blocks || []).filter((b) => b.type === "step");
      let curPart = "";
      const entryId = Date.now().toString(36) + genId(); // この1回の記録でできる全レコードに同じ値を付ける
      steps.forEach((b) => {
        if (b.part) curPart = b.part;
        const q = parseFloat((ui.kEntryQty || {})[b.id]);
        if (!koteiStepPicked(ui.kEntryOff, b.id, q)) return;
        koteiRecs.push({
          id: genId(), entryId: entryId, date: date, memberId: member.id, memberName: member.name,
          partId: f.partId, stepId: b.id, stepPart: curPart, stepAct: b.act || "",
          stepSec: parseKoteiTime(b.time), qty: q,
          totalSec: totalSec, unitPrice: part.unitPrice || 0, pleatsPrice: part.pleatsPrice || 0,
        });
      });
    }
    if (!newRecord && koteiRecs.length === 0) return;
    let nd = data;
    if (newRecord) nd = Object.assign({}, nd, { records: nd.records.concat([newRecord]) });
    if (koteiRecs.length) nd = Object.assign({}, nd, { koteiRecords: (nd.koteiRecords || []).concat(koteiRecs) });
    // 途中アラーム: この保存で品番が新しい段階に達したら、保存後のメッセージに1行足す（達していなければ前の表示は消す）
    let alarmNotice = null;
    if (newRecord) {
      const part = data.parts.find((p) => p.id === f.partId);
      const before = alarmStateOf(part, data.records, data.alarmNotes, data.mqSettings);
      const after = alarmStateOf(part, nd.records, data.alarmNotes, data.mqSettings);
      const topB = before.reached.length ? before.reached[before.reached.length - 1] : 0;
      const topA = after.reached.length ? after.reached[after.reached.length - 1] : 0;
      if (!after.reason && topA > topB) alarmNotice = { partNo: part.partNo, level: topA, hours: after.hours, expectedHours: after.expectedHours };
    }
    setData(nd);
    setMF({ hours: "", other: "", otherOn: false });
    set({ kEntryQty: {}, kEntryOff: {}, dupAsk: false, alarmNotice: alarmNotice });
    setSaving(true); setSaveError(false);
    const ps = [];
    if (newRecord) ps.push(gasAddRecord(newRecord));
    if (koteiRecs.length) ps.push(gasAddKoteiRecords(koteiRecs));
    Promise.all(ps).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
    // 記録後はヒーロー（今日の生産価値）へ滑らかにスクロール。フォームが畳まれた後の位置に合わせる
    setTimeout(() => {
      const el = document.getElementById("entry-hero");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  function addMember() {
    const name = ui.addMemberForm.name.trim();
    if (!name) return;
    const m = { id: genId(), name };
    applyLocal({ members: data.members.concat([m]) }, () => gasUpsertItem("members", m));
    set({ addMemberForm: { name: "" } });
  }
  function deleteMember(id) { applyLocal({ members: data.members.filter((m) => m.id !== id) }, () => gasDeleteItem("members", id)); }
  function saveMemberName() {
    const name = ui.editMemberName.trim();
    if (!name) return;
    const updated = data.members.map((m) => m.id === ui.editMemberId ? Object.assign({}, m, { name }) : m);
    const item = updated.find((m) => m.id === ui.editMemberId);
    applyLocal({ members: updated }, () => gasUpsertItem("members", item));
    set({ editMemberId: null, editMemberName: "" });
  }

  function addVendor() {
    const name = ui.addVendorForm.name.trim();
    if (!name) return;
    const v = { id: genId(), name };
    applyLocal({ vendors: data.vendors.concat([v]) }, () => gasUpsertItem("vendors", v));
    set({ addVendorForm: { name: "" } });
  }
  function deleteVendor(id) { applyLocal({ vendors: data.vendors.filter((v) => v.id !== id) }, () => gasDeleteItem("vendors", id)); }
  function saveVendorName() {
    const name = ui.editVendorName.trim();
    if (!name) return;
    const updated = data.vendors.map((v) => v.id === ui.editVendorId ? Object.assign({}, v, { name }) : v);
    const item = updated.find((v) => v.id === ui.editVendorId);
    applyLocal({ vendors: updated }, () => gasUpsertItem("vendors", item));
    set({ editVendorId: null, editVendorName: "" });
  }

  function addBrand() {
    const name = ui.addBrandForm.name.trim();
    if (!name) return;
    const b = { id: genId(), name };
    applyLocal({ brands: (data.brands || []).concat([b]) }, () => gasUpsertItem("brands", b));
    set({ addBrandForm: { name: "" } });
  }
  function deleteBrand(id) { applyLocal({ brands: (data.brands || []).filter((b) => b.id !== id) }, () => gasDeleteItem("brands", id)); }
  function saveBrandName() {
    const name = ui.editBrandName.trim();
    if (!name) return;
    const updated = (data.brands || []).map((b) => b.id === ui.editBrandId ? Object.assign({}, b, { name }) : b);
    const item = updated.find((b) => b.id === ui.editBrandId);
    applyLocal({ brands: updated }, () => gasUpsertItem("brands", item));
    set({ editBrandId: null, editBrandName: "" });
  }

  const setSF = (patch) => setUi((p) => Object.assign({}, p, { saidanForm: Object.assign({}, p.saidanForm, patch) }));

  const SAIDAN_METHODS = ["CAM", "手裁断"];
  const SAIDAN_NEXT = ["Aチーム", "Bチーム", "Cチーム", "Dチーム", "サンプルチーム", "外注"];
  const SAIDAN_FABRIC_PRESETS = ["表地", "表地B", "裏地", "芯地A", "芯地B", "スレキ"];
  const emptySaidanFabric = (name) => ({ id: genId(), name: name || "", yousaku: "", cut: {} });

  function openSaidan(part) {
    const existing = (data.saidanReports || []).find((r) => r.partId === part.id);
    let form;
    if (existing) {
      form = Object.assign({}, existing);
      // 旧フォーマット（生地グリッド無し）は、生地を1つ用意して移行する（既存フィールドは温存）。
      if (!Array.isArray(form.fabrics)) form.fabrics = [emptySaidanFabric(form.fabric || "表地")];
    } else {
      form = {
        id: null, partId: part.id,
        date: today(), cutter: "", method: "CAM", lot: "",
        fabrics: [emptySaidanFabric("表地")],
        nextTeam: part.assignee && part.assigneeType === "team" ? part.assignee : "Aチーム",
        vendorName: "", note: "",
      };
    }
    set({ saidanPartId: part.id, saidanForm: form, screen: "saidan_report" });
  }

  function saveSaidan() {
    const f = ui.saidanForm;
    if (!f) return;
    const list = (data.saidanReports || []).slice();
    let rec;
    if (f.id) {
      rec = Object.assign({}, f, { updatedAt: today() });
      const idx = list.findIndex((r) => r.id === f.id);
      if (idx >= 0) list[idx] = rec;
      else list.push(rec);
    } else {
      rec = Object.assign({}, f, { id: genId(), createdAt: today(), updatedAt: today() });
      const idx = list.findIndex((r) => r.partId === f.partId);
      if (idx >= 0) { rec = Object.assign(rec, { id: list[idx].id }); list[idx] = rec; }
      else list.push(rec);
    }
    applyLocal({ saidanReports: list }, () => gasUpsertItem("saidanReports", rec));
    set({ screen: "part_detail" });
  }

  function deleteSaidan(partId) {
    const rep = (data.saidanReports || []).find((r) => r.partId === partId);
    applyLocal({ saidanReports: (data.saidanReports || []).filter((r) => r.partId !== partId) }, () => rep ? gasDeleteItem("saidanReports", rep.id) : Promise.resolve());
  }

  function openKotei(part) {
    // 工程表がまだ無い品番は「白紙／テンプレ／メモ取込」を選ばせる（テンプレ0件でも白紙・メモ取込は選べる）
    const sheet = (data.koteiSheets || []).find(function (r) { return r.partId === part.id; });
    if (!sheet) { set({ koteiNewPartId: part.id, screen: "kotei_new_choice" }); return; }
    set({ koteiPartId: part.id, koteiReturn: "part_detail", screen: "kotei_edit" });
  }
  function saveKotei(rec) {
    const list = (data.koteiSheets || []).slice();
    const idx = list.findIndex((r) => r.id === rec.id);
    if (idx >= 0) list[idx] = rec; else list.push(rec);
    applyLocal({ koteiSheets: list }, () => gasUpsertItem("koteiSheets", rec));
  }
  function deleteKotei(id) {
    applyLocal({ koteiSheets: (data.koteiSheets || []).filter((r) => r.id !== id) }, () => gasDeleteItem("koteiSheets", id));
  }

  // ── 工程表テンプレ：partIdがnullの工程表＝テンプレ（既存画面はpartIdで引くため互いに干渉しない）
  function koteiTemplates() {
    return (data.koteiSheets || []).filter(function (r) { return !r.partId; });
  }

  // KoteiEditorに渡す共通コンテキスト（パーツ名・作業候補の辞書）を組み立てる
  function buildKoteiCtx() {
    const partList = (data.koteiParts && data.koteiParts.length) ? data.koteiParts : KOTEI_PARTS;
    const stdSet = {}; partList.forEach(function (p) { stdSet[p] = true; });
    const extraParts = [];
    const phraseCats = (data.koteiPhrases && Object.keys(data.koteiPhrases).length) ? data.koteiPhrases : KOTEI_PHRASE_CATS;
    const phSet = {}; Object.keys(phraseCats).forEach(function (c) { (phraseCats[c] || []).forEach(function (p) { phSet[p] = true; }); });
    const extraPhrases = [];
    (data.koteiSheets || []).forEach(function (s) { (s.blocks || []).forEach(function (b) {
      if (b.type === "step") {
        if (b.part && !stdSet[b.part] && extraParts.indexOf(b.part) < 0) extraParts.push(b.part);
        if (b.act) b.act.split(/[、・\n\s]+/).forEach(function (w) { w = w.trim(); if (w.length >= 2 && !phSet[w]) { phSet[w] = true; extraPhrases.push(w); } });
      }
    }); });
    return { partList: partList, extraParts: extraParts, phraseCats: phraseCats, extraPhrases: extraPhrases };
  }

  // テンプレから品番の工程表を作る：全工程をコピーして新しいIDを振る（テンプレ本体は変えない）
  function createSheetFromTemplate(tpl, partId) {
    const rec = Object.assign({}, tpl, {
      id: genId(),
      partId: partId,
      blocks: (tpl.blocks || []).map(function (b) { return Object.assign({}, b, { id: genId() }); }),
      updatedAt: today(),
    });
    delete rec.templateName;
    saveKotei(rec);
    set({ koteiPartId: partId, koteiReturn: "part_detail", screen: "kotei_edit", koteiNewPartId: null });
  }

  // 過去の品番の工程表をコピーして、別の品番の工程表を新規作成する：
  // 全工程・図・数量などをまるごと複製し、新しいIDを振る（コピー元の工程表は変えない）。
  // 図のimgId／designImgIdはGASの共有ファイルIDなので、そのまま参照する（再アップロード不要）。
  function copySheetFromPart(srcSheet, destPartId) {
    const rec = Object.assign({}, srcSheet, {
      id: genId(),
      partId: destPartId,
      blocks: (srcSheet.blocks || []).map(function (b) { return Object.assign({}, b, { id: genId() }); }),
      updatedAt: today(),
    });
    delete rec.templateName;
    saveKotei(rec);
    set({ koteiPartId: destPartId, koteiReturn: "part_detail", screen: "kotei_edit", koteiNewPartId: null });
  }

  // 手書きメモの解析結果から品番の工程表を作る（P2）：行にIDを振ってそのままblocks化。
  // 清書・並べ替えはしない。保存は既存のsaveKotei（=既存upsertItem機構）に乗せる。
  function createSheetFromMemo(rows, partId) {
    const blocks = rows.map(function (r) { return { id: genId(), type: "step", part: r.part, act: r.act, time: r.time, note: r.note || "" }; });
    // parseKoteiTimeは読めないコロン表記（例 xx:yy）でNaNを返すため、合計はNaNガードする
    let tot = 0; blocks.forEach(function (b) { tot += parseKoteiTime(b.time) || 0; });
    const rec = { id: genId(), partId: partId, needle: "", unten: "", thread: "", headNote: "", targetPerDay: "", workMin: 420,
      sizes: ["XS", "S", "M", "L"], colors: [{ name: "", counts: ["", "", "", ""] }],
      blocks: blocks, totalSec: tot, designImgId: "", updatedAt: today() };
    saveKotei(rec);
    set({ koteiPartId: partId, koteiReturn: "part_detail", screen: "kotei_edit", koteiNewPartId: null });
  }

  // テンプレの全削除：partIdがnullの工程表だけを消す。品番の工程表・日報には一切触れない。
  // 旧形式のテンプレが残ってしまった時に、消して一括登録し直すための導線。
  function deleteAllTemplates() {
    const tpls = koteiTemplates();
    if (tpls.length === 0) return;
    applyLocal({ koteiSheets: (data.koteiSheets || []).filter(function (r) { return r.partId; }) }, function () {
      return tpls.reduce(function (p, t) { return p.then(function () { return gasDeleteItem("koteiSheets", t.id); }); }, Promise.resolve());
    });
  }

  // 標準9テンプレの一括登録（テンプレが1つも無い時だけ一覧にボタンが出る）
  function seedStandardTemplates() {
    const recs = STD_KOTEI_TEMPLATES.map(function (t) {
      return { id: genId(), partId: null, templateName: t.name,
        // 作業内容は実文で入れず、hint（グレーの例文）として持つ。入力すると消える。
        blocks: t.steps.map(function (s) { return { id: genId(), type: "step", part: s[0], act: "", hint: s[1], time: "", note: "" }; }),
        totalSec: 0, updatedAt: today() };
    });
    const list = (data.koteiSheets || []).concat(recs);
    // GASへは1件ずつ順番に送る（既存のupsertItemに乗せる・同時多発の書き込みを避ける）
    applyLocal({ koteiSheets: list }, function () {
      return recs.reduce(function (p, r) { return p.then(function () { return gasUpsertItem("koteiSheets", r); }); }, Promise.resolve());
    });
  }

  function printSaidan(form) {
    const f = form;
    const part = data.parts.find((x) => x.id === f.partId) || {};
    const brandName = ((data.brands || []).find((b) => b.id === part.brandId) || {}).name || "";
    const num = (v) => { const x = parseInt(v, 10); return isNaN(x) ? 0 : x; };
    const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const plan = normPlan(part.plan);
    const sizes = plan.sizes;
    const fabrics = Array.isArray(f.fabrics) ? f.fabrics : [];
    const colKey = (ci) => (plan.colors[ci].name || ("#" + ci));
    const sizeKey = (si) => (plan.sizes[si] || ("#" + si));
    const getCell = (fab, ck, sk) => ((fab.cut || {})[ck] || {})[sk] || { n: "", done: false };
    const isCut = (cell) => !!cell.done || (("" + (cell.n == null ? "" : cell.n)).trim() !== "");
    const effCount = (cell, ins) => { const s = ("" + (cell.n == null ? "" : cell.n)).trim(); if (s !== "") return num(cell.n); return cell.done ? ins : 0; };

    const fabHtml = fabrics.map((fab) => {
      const colTotals = sizes.map(() => 0);
      let grand = 0, insGrand = 0;
      const rows = plan.colors.map((c, ci) => {
        let rt = 0;
        const cells = plan.sizes.map((s, si) => {
          const ins = num(plan.colors[ci].counts[si]);
          const cell = getCell(fab, colKey(ci), sizeKey(si));
          const eff = effCount(cell, ins);
          rt += eff; colTotals[si] += eff; insGrand += ins;
          const cut = isCut(cell);
          return "<td class='c" + (cut ? " done" : "") + "'>" + (eff || (cut ? 0 : "")) + (ins ? "<span class='ins'>/" + ins + "</span>" : "") + "</td>";
        }).join("");
        grand += rt;
        return "<tr><td class='cn'>" + esc(c.name || "—") + "</td>" + cells + "<td class='rt'>" + (rt || "") + "</td></tr>";
      }).join("");
      return "<div class='fab'><div class='fabhd'><span class='fabname'>" + esc(fab.name || "—") + "</span>" + (fab.yousaku ? "<span class='you'>用尺 " + esc(fab.yousaku) + "</span>" : "") + "<span class='fabsum'>裁断 " + grand + " / 指示 " + insGrand + "枚</span></div>" +
        "<table><tr><th class='cnh'>色 ＼ サイズ</th>" + sizes.map((s) => "<th>" + esc(s || "—") + "</th>").join("") + "<th>計</th></tr>" +
        rows +
        "<tr class='sum-row'><td>合計</td>" + colTotals.map((n) => "<td>" + (n || "") + "</td>").join("") + "<td>" + (grand || "") + "</td></tr></table></div>";
    }).join("");
    const nextLabel = f.nextTeam === "外注" ? ("外注" + (f.vendorName ? "（" + f.vendorName + "）" : "")) : (f.nextTeam || "");
    const html = `<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8">
<title>裁断報告書 ${esc(part.partNo || "")}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Hiragino Sans','Noto Sans JP',sans-serif;font-size:11pt;color:#1a1a1a;padding:12mm 14mm;max-width:210mm}
h1{font-size:15pt;font-weight:700;margin-bottom:6mm;border-bottom:2px solid #1a1a1a;padding-bottom:2mm}
.meta{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4mm 8mm;margin-bottom:6mm}
.meta-item label{font-size:8pt;color:#888;display:block;margin-bottom:1mm}
.meta-item .val{font-size:11pt;font-weight:600}
.fab{margin-bottom:6mm;break-inside:avoid;page-break-inside:avoid}
.fabhd{display:flex;align-items:baseline;gap:6mm;margin-bottom:2mm}
.fabhd .fabname{font-size:12pt;font-weight:700}
.fabhd .you{font-size:9pt;color:#666}
.fabhd .fabsum{font-size:9pt;color:#666;margin-left:auto}
table{width:100%;border-collapse:collapse;font-size:10pt}
th,td{border:1px solid #ccc;padding:2mm 3mm;text-align:center}
th{background:#f0eeea;font-weight:700;font-size:9pt}
th.cnh,td.cn{text-align:left;font-weight:600}
td.rt{font-weight:700;background:#f5f4f0}
td.c .ins{font-size:7pt;color:#aaa;margin-left:1px}
td.c.done{background:#eaf6ee}
.sum-row td{background:#e8e6e0;font-weight:700}
.note{border:1px solid #ccc;border-radius:4px;padding:3mm;min-height:12mm;font-size:10pt}
.footer{display:flex;justify-content:space-between;font-size:9pt;color:#888;margin-top:6mm;border-top:1px solid #ddd;padding-top:2mm}
@media print{body{padding:8mm 10mm}button{display:none}}
</style></head><body>
<h1>裁断報告書</h1>
<div class="meta">
  <div class="meta-item"><label>品番</label><div class="val">${esc(part.partNo || "")}</div></div>
  <div class="meta-item"><label>品名</label><div class="val">${esc(part.partName || "—")}</div></div>
  <div class="meta-item"><label>ブランド・客先</label><div class="val">${esc(brandName || "—")}</div></div>
  <div class="meta-item"><label>裁断日</label><div class="val">${esc(f.date || "")}</div></div>
  <div class="meta-item"><label>裁断者</label><div class="val">${esc(f.cutter || "")}</div></div>
  <div class="meta-item"><label>裁断方法</label><div class="val">${esc(f.method || "")}</div></div>
  <div class="meta-item"><label>ロット番号</label><div class="val">${esc(f.lot || "—")}</div></div>
  <div class="meta-item"><label>次工程</label><div class="val">${esc(nextLabel)}</div></div>
</div>
${fabHtml}
${f.note ? "<div style='margin-bottom:4mm'><div style='font-size:9pt;color:#888;margin-bottom:1mm'>特記事項・申し送り</div><div class='note'>" + esc(f.note) + "</div></div>" : ""}
<div class="footer"><span>株式会社生田プリーツ</span><span>出力: ${today()}</span></div>
<script>window.onload=function(){setTimeout(function(){window.focus();window.print();},250)}<\/script>
</body></html>`;
    let frame = document.getElementById("saidan-print-frame");
    if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
    frame = document.createElement("iframe");
    frame.id = "saidan-print-frame";
    frame.setAttribute("style", "position:fixed;left:-9999px;top:0;width:1px;height:1px;border:0;");
    document.body.appendChild(frame);
    const d = frame.contentWindow.document;
    d.open(); d.write(html); d.close();
  }

  function openSampleNew() {
    set({ sampleForm: { id: null, partNo: "", massPartNo: "", partName: "", brandId: "", qty: "", samplePrice: "", actualHours: "", massEstMin: "", assignee: "サンプルチーム", tantousha: "", note: "", workMonth: today().slice(0, 7), deadline: "", closedAt: null, quote: { sewMin: "", secondaryYen: "", secondaryNote: "", lotQty: "", patternCutYen: "", lotStepPct: null, recalc: false } }, screen: "sample_edit" });
  }

  function openSampleEdit(part) {
    // 以前の方式の見積もりの lotPcts（4段の上書き）は引き継がず、上書き欄は閉じた状態にする
    // 量産見積もり欄は保存済みの massQuote から復元する。未保存なら縫製時間に massEstMin を入れておく
    const q = part.massQuote;
    const str = (v) => v ? String(v) : "";
    const quote = q
      ? { sewMin: str(q.sewMin), secondaryYen: str(q.secondaryYen), secondaryNote: q.secondaryNote || "", lotQty: str(q.lotQty), patternCutYen: str(q.patternCutYen), lotStepPct: typeof q.lotStepPct === "number" ? String(q.lotStepPct) : null, recalc: false }
      : { sewMin: str(part.massEstMin), secondaryYen: "", secondaryNote: "", lotQty: "", patternCutYen: "", lotStepPct: null, recalc: false };
    set({ sampleForm: { id: part.id, partNo: part.partNo || "", massPartNo: part.massPartNo || "", partName: part.partName || "", brandId: part.brandId || "", qty: part.qty || "", samplePrice: part.unitPrice || "", actualHours: part.actualHours || "", massEstMin: part.massEstMin || "", assignee: part.assignee || "サンプルチーム", tantousha: part.tantousha || "", note: part.note || "", workMonth: part.workMonth || today().slice(0, 7), deadline: part.deadline || "", closedAt: part.closedAt || null, quote: quote }, screen: "sample_edit" });
  }

  // thenCreatePart が真なら、保存したサンプルからそのまま量産品番の登録画面へ進む
  // （「この見積もりで量産品番を作る」は先に保存する。未保存の量産品番や見積もりが消えないようにするため）
  function saveSample(thenCreatePart) {
    const f = ui.sampleForm;
    if (!f.partNo) return;
    if (lotStepPctInvalid(f.quote)) return; // 品番ごとの段ごとの割増が 0〜100 でない（欄の赤字のとおり保存しない。黙って全体の係数で計算し直さないため）
    const createPart = thenCreatePart === true; // 「保存する」は onClick にそのまま渡されてイベントが入るので、true のときだけ
    const afterSave = (saved) => { if (createPart) { set({ sampleForm: null }); openAddPartFromSample(saved); } else set({ sampleForm: null, screen: "sample_list" }); };
    // 量産見積もりは「保存した時点の値」（入力・係数・結果・担当者名・日付）を持つ。縫製時間が無ければ持たない
    const qf = f.quote || {};
    const input = quoteInputOf(qf, f.samplePrice);
    const sewMin = input.sewMin;
    const lotStepPct = lotStepPctOf(qf);
    const settings = quoteSettingsFor(quoteSettingsOf(data), lotStepPct); // この品番の段ごとの割増の上書きを反映した係数
    const calc = calcMassQuote(input, settings);
    const part = f.id ? data.parts.find((p) => p.id === f.id) : null;
    const prev = part ? part.massQuote : null;
    const tantousha = (f.tantousha || "").trim();
    const massPartNo = (f.massPartNo || "").trim() || null; // 空ならサンプル品番を量産でも使う
    let massQuote;
    if (prev && !qf.recalc && quoteInputUnchanged(prev, qf, f.samplePrice)) {
      // 入力が同じで計算し直しの指定も無ければ、単価・係数・日付は保存時のまま（係数を変えた後に備考だけ直しても単価が変わらない）。
      // 担当者名だけは今の値を写す（§7-14）
      massQuote = Object.assign({}, prev, { tantousha: tantousha });
    } else if (!prev && !qf.recalc && quoteUntouched(part, qf)) {
      // 見積もりの無い旧サンプルで欄に触っていないときは作らない。備考を直しただけで、今の係数の単価が記録されないようにする
      massQuote = null;
    } else if (calc && calc.needSamplePrice) {
      // 10枚以下でサンプル代が無いときは単価が出ないので、見積もりは作らない。保存済みがあれば残す
      massQuote = prev || null;
    } else {
      // 見積もりが無い・入力が変わった・計算し直しの指定があるときは、今の係数・担当者名・今日の日付で作る
      massQuote = calc ? Object.assign({}, input, {
        settings: settings, sew: calc.sew, lotUp: calc.lotUp, cut: calc.cut, cutBase: calc.cutBase, cutStd: calc.cutStd, cutPctUsed: calc.cutPctUsed, cutLow: calc.cutLow, patternCut: calc.patternCut, finish: calc.finish, unitPrice: calc.unitPrice,
        subtotal: calc.subtotal, markup: calc.markup, lotStep: calc.lotStep, lotMul: calc.lotMul, bySample: calc.bySample, samplePrice: calc.samplePrice, // samplePrice はサンプル代を使ったときだけ金額（他は 0）
        lotStepPct: lotStepPct, tantousha: tantousha, at: today(), // lotStepPct は品番ごとの上書きが無ければ null
      }) : null;
    }
    if (f.id) {
      const updated = Object.assign({}, data.parts.find((p) => p.id === f.id), {
        partNo: f.partNo.trim(), massPartNo: massPartNo, partName: f.partName.trim(), brandId: f.brandId || null,
        qty: parseFloat(f.qty) || 0, unitPrice: parseFloat(f.samplePrice) || 0,
        actualHours: parseFloat(f.actualHours) || 0, massEstMin: sewMin, massQuote: massQuote, // massEstMin は縫製時間と同じ値にそろえる
        assignee: f.assignee || "サンプルチーム", tantousha: (f.tantousha || "").trim(), note: f.note.trim(),
        workMonth: f.workMonth || null, deadline: f.deadline || null,
      });
      const nd = Object.assign({}, data, { parts: data.parts.map((p) => p.id === f.id ? updated : p) });
      setData(nd);
      afterSave(updated);
      setSaving(true); setSaveError(false);
      gasUpdatePart(updated).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
    } else {
      const np = {
        id: genId(), kind: "sample", partNo: f.partNo.trim(), massPartNo: massPartNo, partName: f.partName.trim(),
        brandId: f.brandId || null, qty: parseFloat(f.qty) || 0, unitPrice: parseFloat(f.samplePrice) || 0,
        actualHours: parseFloat(f.actualHours) || 0, massEstMin: sewMin, massQuote: massQuote, // massEstMin は縫製時間と同じ値にそろえる
        estMinPerUnit: 0, assignee: f.assignee || "サンプルチーム", assigneeType: "team", tantousha: (f.tantousha || "").trim(),
        note: f.note.trim(), workMonth: f.workMonth || null, deadline: f.deadline || null,
        status: "未着手", sellPrice: 0, vendorPrice: 0, createdAt: today(), closedAt: null,
      };
      const nd = Object.assign({}, data, { parts: data.parts.concat([np]) });
      setData(nd);
      afterSave(np);
      setSaving(true); setSaveError(false);
      gasAddPart(np).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
    }
  }

  // 量産見積もりの内訳と1枚単価（編集中の計算結果と、保存済みの見積もりの両方で使う）
  function quoteBreakdownEl(v) {
    const yen = (n) => Math.round(n || 0).toLocaleString() + "円";
    const subNote = { fontSize: 11, color: "var(--soft)", textAlign: "right" }; // 単価の下の小さい注記
    const line = (label, n) => React.createElement("div", { style: Object.assign({}, st.previewRow, { gap: 8 }) },
      React.createElement("span", { style: { minWidth: 0, overflowWrap: "anywhere" } }, label),
      React.createElement("span", { style: { color: "var(--ink)", whiteSpace: "nowrap" } }, yen(n)));
    // 単価の行。金額が無い（サンプル代が未入力）ときは「—」
    const priceLine = (n) => React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "baseline", borderTop: "1px solid var(--line)", paddingTop: 8, marginTop: 6 } },
      React.createElement("span", { style: { fontSize: 13, fontWeight: 700 } }, "1枚単価"),
      React.createElement("b", { style: { fontSize: 24, color: "var(--iquta)" } }, n === null ? "—" : yen(n))
    );
    // 10枚以下（サンプル代を使う）は内訳の行が無く、単価と注記だけ
    if (v.needSamplePrice) return React.createElement("div", null,
      priceLine(null),
      React.createElement("div", { style: subNote }, LOT_SAMPLE_MAX + "枚以下はサンプル代を使います。上の「サンプル代」を入れてください"));
    if (v.bySample) return React.createElement("div", null,
      priceLine(v.samplePrice),
      React.createElement("div", { style: subNote }, LOT_SAMPLE_MAX + "枚以下はサンプル代をそのまま使います"));
    // 行の並びは指示書 §5-3。各行は表示のときだけ四捨五入する
    const pct = (label, p) => p === undefined ? label : label + "（" + p + "%）";
    // 小ロット割増の行。以前の方式は帯の上限が100枚を超えていたこともあるので、割増の額があれば出す
    const showLot = v.legacyLot ? v.lotUp > 0 : !v.noLot && v.lotStep > 0;
    return React.createElement("div", null,
      line(v.sewMin && v.yenPerMin ? "縫製（" + v.sewMin + "分 × " + v.yenPerMin + "円）" : "縫製", v.sew),
      line(v.cutLow && v.cutPctUsed !== undefined ? "裁断（" + v.cutPctUsed + "%・裁断合計 " + yen(v.cutTotal) + " < " + yen(v.cutMinTotal) + "のため）" : pct("裁断", v.cutPctUsed), v.cutStd),
      line(pct("仕上げ", v.finishPct), v.finish),
      typeof v.markup === "number" && line(pct("全体の割増", v.markupPct), v.markup), // 以前の方式の見積もりには無い
      showLot && line("小ロット割増（" + (v.legacyLot ? v.lotQty + "枚・" + Math.round(v.lotPct * 10) / 10 + "%" : lotStepLabel(v.lotStep) + "・" + v.lotMul.toFixed(2) + "倍") + "）", v.lotUp),
      v.patternCut > 0 && line("柄合わせ裁断", v.patternCut),
      v.secondary > 0 && line("2次加工" + (v.secondaryNote ? "（" + v.secondaryNote + "）" : ""), v.secondary),
      priceLine(v.unitPrice || 0),
      v.noLot && React.createElement("div", { style: subNote }, "枚数未入力のため割増なし"),
      v.legacyLot && React.createElement("div", { style: subNote }, "以前の方式で計算した見積もりです。サンプル編集で枚数を変えるか『今の係数で計算し直す』を押すと、今の方式で計算し直します")
    );
  }
  function toggleSampleDone(part) {
    const updated = Object.assign({}, part, { closedAt: part.closedAt ? null : today() });
    const nd = Object.assign({}, data, { parts: data.parts.map((p) => p.id === part.id ? updated : p) });
    setData(nd);
    setSaving(true); setSaveError(false);
    gasUpdatePart(updated).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  function deleteSample(id) {
    const nd = Object.assign({}, data, { parts: data.parts.filter((p) => p.id !== id) });
    setData(nd);
    setSaving(true); setSaveError(false);
    gasDeletePart(id).catch((e) => { console.error(e); setSaveError(true); }).finally(() => setSaving(false));
  }

  function saveTarget() {
    const f = ui.targetForm;
    if (!f.month || !f.team) return;
    const value = {
      sales: parseFloat(f.sales) || 0,
      members: parseFloat(f.members) || 0,
      workDays: parseFloat(f.workDays) || 0,
      hoursPerDay: parseFloat(f.hoursPerDay) || 0,
    };
    const nt = Object.assign({}, data.monthlyTargets);
    nt[f.month] = Object.assign({}, nt[f.month] || {});
    nt[f.month][f.team] = value;
    applyLocal({ monthlyTargets: nt }, () => gasSetTarget(f.month, f.team, value));
    setTF({ sales: "", members: "", workDays: "", hoursPerDay: "" });
  }

  function downloadCSV() {
    let csv = "\uFEFF品番,品名,担当,数量,完成枚数,残り枚数,納期,総作業時間,売上,時間単価,ステータス,登録日,完了日\n";
    partSummary.forEach((p) => {
      const assignee = p.assigneeType === "outsource" ? "外注:" + (p.vendorName || "?") : (p.assignee || "未割当");
      csv += [p.partNo, p.partName || "", assignee, p.qty, p.completedQty, p.remainQty, p.deadline || "", p.totalHours.toFixed(1), Math.round(p.totalSales), p.totalHours > 0 ? Math.round(p.hourlyRate) : "", p.status || "", p.createdAt || "", p.closedAt || ""].join(",") + "\n";
    });
    csv += "\n\nメンバー別作業記録\n氏名,品番,日付,作業時間\n";
    data.records.forEach((r) => {
      const part = data.parts.find((p) => p.id === r.partId);
      csv += [r.memberName, part ? part.partNo : "?", r.date, r.hours].join(",") + "\n";
    });
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "作業実績_" + today() + ".csv"; a.click();
    URL.revokeObjectURL(url);
  }

  function exportToSheet() {
    const month = ui.summaryMonth;
    fetch(GAS_URL, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ action: "report", month: month, data: data }) })
      .then((res) => res.json()).then(() => alert("スプレッドシートに出力しました！\nGoogleスプレッドシートの「月次レポート」シートを確認してください。"))
      .catch(() => alert("出力に失敗しました。"));
  }

  if (loading) return React.createElement("div", { style: { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100vh", gap: 16, fontFamily: "'Hiragino Sans', sans-serif" } },
    React.createElement("div", { style: st.spinner }),
    React.createElement("div", { style: { color: "#aaa", fontSize: 14 } }, "読み込み中...")
  );

  // bottom: 画面下に固定ボタンがある画面では、重ならないように高さを指定する
  const SI = (p) => {
    const busy = saving || qtySending; // まとめ送信中も保存中として扱う
    return React.createElement("div", { style: { position: "fixed", bottom: (p && p.bottom) || 16, right: 16, zIndex: 100 } },
      busy && React.createElement("div", { style: st.saveBadge }, "保存中..."),
      // 未送信キューがあるときはボタン化: タップで再送（入力内容は端末に保持されているので消えない）
      !busy && pendingN > 0 && React.createElement("button", { style: Object.assign({}, st.saveBadge, { background: "var(--aka)", border: "none", cursor: "pointer" }), onClick: retryPending }, "保存失敗 - 未送信" + pendingN + "件を再試行"),
      !busy && pendingN === 0 && saveError && React.createElement("div", { style: Object.assign({}, st.saveBadge, { background: "var(--aka)" }) }, "保存失敗 - もう一度お試しください")
    );
  };

  if (ui.screen === "home") {
    const unassigned = partSummary.filter((p) => (!p.assignee || p.assignee === "未割当") && !p.closedAt).length;
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "iquta生産管理" }),
      React.createElement(Body, null,
        // 途中アラームの確認待ち（チームごと）。進み具合を入力すると行が消える
        (() => {
          const pend = partSummary.filter((p) => alarmStates[p.id] && alarmStates[p.id].pending !== null);
          if (pend.length === 0) return null;
          const teams = TEAMS.slice();
          pend.forEach((p) => { if (teams.indexOf(p.assignee) < 0) teams.push(p.assignee); });
          return React.createElement("div", { style: { marginBottom: 16 } }, teams.map((team) => {
            const list = sortByDeadline(pend.filter((p) => p.assignee === team));
            if (list.length === 0) return null;
            return React.createElement("div", { key: team, style: { background: "var(--iquta-bg)", border: "1px solid var(--line)", borderRadius: 12, padding: "12px 14px", marginBottom: 8 } },
              React.createElement("div", { style: { fontSize: 13, fontWeight: 700, color: "var(--iquta)", marginBottom: 4 } }, "確認待ち（" + team + "）"),
              list.map((p) => {
                const s = alarmStates[p.id];
                return React.createElement("div", { key: p.id, style: { display: "flex", alignItems: "center", gap: 10, minHeight: 48, fontSize: 13, lineHeight: 1.6, padding: "4px 0" } },
                  React.createElement("div", { style: { flex: 1, minWidth: 0 } },
                    React.createElement("div", null, React.createElement("b", null, p.partNo), "　" + s.pending + "%に達しました"),
                    React.createElement("div", { style: { color: "var(--soft)", fontSize: 12 } }, "実績" + fmtAlarmH(s.hours) + "／想定" + fmtAlarmH(s.expectedHours))
                  ),
                  React.createElement("button", { type: "button", style: Object.assign({}, st.inlineBtn, { padding: "10px 12px", fontSize: 13, flex: "none" }), onClick: () => openAlarmDlg(p.id, s.pending) }, "進み具合を入力")
                );
              })
            );
          }));
        })(),
        React.createElement(BigBtn, { label: "集計・仕事量管理", sub: "全体・チーム別の実績と予算", onClick: () => set({ screen: "summary" }) }),
        React.createElement(Spacer, { h: 8 }),
        React.createElement(BigBtn, { label: "生産スケジュール", sub: "チーム×日付のガントチャートで納期・進捗・負荷を確認", onClick: () => set({ screen: "gantt", ganttMonth: today().slice(0, 7), ganttTeam: null, ganttLock: false, ganttDlDate: null }) }),
        React.createElement(Spacer, { h: 8 }),
        React.createElement(BigBtn, { label: "売上カレンダー", sub: "日ごとの完成売上を全体・チーム別で確認", onClick: () => set({ screen: "sales_calendar", salesMonth: today().slice(0, 7), salesTeam: "all" }) }),
        React.createElement(Spacer, { h: 8 }),
        React.createElement(BigBtn, { label: "ダッシュボード", sub: "納期・進捗を一目で確認", onClick: () => set({ screen: "dashboard" }) }),
        React.createElement(Spacer, { h: 8 }),
        React.createElement(BigBtn, { label: "ブランド別仕事一覧", sub: "客先ごとの納品前・納品済みを確認", onClick: () => set({ screen: "brand_jobs", selectedBrandId: null }) }),
        React.createElement(Spacer, { h: 8 }),
        React.createElement(BigBtn, { label: "サンプル管理", sub: "サンプル作成の記録・実働時間・サンプル代", onClick: () => set({ screen: "sample_list", smOpen: null }) }),
        React.createElement(Spacer, { h: 8 }),
        React.createElement(BigBtn, { label: "工程分析表", sub: "品番ごとの工程・時間・図を一覧／作成・印刷", onClick: () => set({ screen: "kotei_list", koteiSearch: "" }) }),
        React.createElement(Spacer, { h: 8 }),
        React.createElement(BigBtn, { label: "生産価値", sub: "人・日・品番ごとの時間と生産価値を振り返る", onClick: () => set({ screen: "value_view", vvAxis: "member", vvPeriod: "month", vvMonth: today().slice(0, 7), vvExpanded: {} }) }),
        React.createElement(Spacer, { h: 8 }),
        React.createElement(BigBtn, { label: "品番マスター", sub: "進行中の品番の登録・割当管理" + (unassigned > 0 ? "　未割当 " + unassigned + "件" : ""), onClick: () => set({ screen: "master", masterFilter: "all" }) }),
        React.createElement(Spacer, { h: 8 }),
        React.createElement(BigBtn, { label: "完了ボックス", sub: "完了した品番を納品月別・客先別・チーム別に確認", onClick: () => set({ screen: "kanryo_box", kbMode: "month", kbSearch: "", kbOpen: null }) }),
        React.createElement(Spacer, { h: 8 }),
        React.createElement(BigBtn, { label: "MQ分析", sub: "売上・変動費・粗利・人件費をSTRAC図で確認（閲覧コード付き）", onClick: () => set({ screen: "mq_analysis", mqTab: "all", mqPartId: null, mqCodeInput: "", mqCodeError: false }) }),
        React.createElement(Spacer, { h: 12 }),
        React.createElement(Divider, { label: "チームを選ぶ" }),
        TEAMS.map((team) => {
          const cnt = partSummary.filter((p) => p.assignee === team && !p.closedAt).length;
          return React.createElement("div", { key: team, style: { marginBottom: 12 } },
            React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 6 } },
              React.createElement(TeamBadge, { team }),
              cnt > 0 && React.createElement("span", { style: { fontSize: 11, color: "#aaa" } }, cnt + "品番進行中")
            ),
            React.createElement("div", { style: { display: "flex", gap: 8 } },
              React.createElement(RoleBtn, { label: "リーダー", onClick: () => set({ selectedTeam: team, userRole: "leader", screen: "team_leader", qtyQuick: { date: "", vals: {}, other: false } }) }),
              React.createElement(RoleBtn, { label: "メンバー", onClick: () => set({ selectedTeam: team, userRole: "member", screen: "member_entry", memberForm: { memberId: "", partId: "", hours: "", other: "", otherOn: false, date: today() } }) })
            )
          );
        }),
        React.createElement(Spacer, { h: 8 }),
        React.createElement(Divider, { label: "管理設定" }),
        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 8 } },
          React.createElement(QuickBtn, { label: "メンバー管理", onClick: () => set({ screen: "member_mgmt" }) }),
          React.createElement(QuickBtn, { label: "外注先管理", onClick: () => set({ screen: "vendor_mgmt" }) })
        ),
        React.createElement("div", { style: { display: "flex", gap: 8 } },
          React.createElement(QuickBtn, { label: "ブランド管理", onClick: () => set({ screen: "brand_mgmt" }) }),
          React.createElement(QuickBtn, { label: "会社カレンダー", onClick: () => set({ screen: "company_calendar", ccalMonth: today().slice(0, 7) }) })
        ),
        React.createElement("div", { style: { display: "flex", gap: 8, marginTop: 8 } },
          React.createElement(QuickBtn, { label: "途中アラーム（管理者向け）", onClick: () => set({ screen: "alarm_admin", alarmAdminForm: null }) })
        )
      ),
      alarmDlgEl(),
      React.createElement(SI)
    );
  }

  if (ui.screen === "master") {
    const filters = ["all", "未割当"].concat(TEAMS).concat(["外注"]);
    const unassigned = partSummary.filter((p) => (!p.assignee || p.assignee === "未割当") && !p.closedAt);
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "品番マスター", back: () => set({ screen: "home" }) }),
      React.createElement(Body, null,
        React.createElement("button", { style: st.dashedBtn, onClick: () => set(ui.addPartForm.sampleId ? { screen: "add_part", addPartForm: Object.assign({}, INIT_UI.addPartForm, { plan: emptyPlan() }) } : { screen: "add_part" }) }, "＋ 新しい品番を登録する"),
        unassigned.length > 0 && React.createElement("div", { style: { background: "#fdf6f6", border: "1px solid #f0dbdb", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13, color: "var(--aka)", fontWeight: 600 } }, "担当未割当の品番が " + unassigned.length + " 件あります"),
        React.createElement("div", { style: st.filterRow }, filters.map((f) => React.createElement("button", { key: f, style: Object.assign({}, st.filterBtn, ui.masterFilter === f ? st.filterBtnActive : {}), onClick: () => set({ masterFilter: f }) }, f === "all" ? "全体" : f))),
        React.createElement("div", { style: { fontSize: 12, color: "#aaa", marginBottom: 12 } }, filteredMaster.length + "件"),
        filteredMaster.length === 0 && React.createElement(Empty, null, "品番がありません"),
        filteredMaster.map((p) => React.createElement("button", { key: p.id, style: Object.assign({}, st.summaryCard, { textAlign: "left" }), onClick: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "master" }) },
          React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 } },
            React.createElement("div", null, React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, p.partNo), p.partName && React.createElement("div", { style: { fontSize: 12, color: "#888", marginTop: 2 } }, p.partName)),
            React.createElement("div", { style: { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" } },
              React.createElement(Badge, { part: p }),
              React.createElement(AssigneeBadge, { part: p, vendors: data.vendors }),
              React.createElement("span", { style: { color: "#ccc" } }, "›")
            )
          ),
          p.qtyProgress !== null && React.createElement("div", { style: { marginBottom: 8 } },
            React.createElement("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 12, color: "#555", marginBottom: 3 } },
              React.createElement("span", null, "完成 " + p.completedQty + "枚 / " + p.qty + "枚"),
              React.createElement("span", { style: { color: p.remainQty === 0 ? "var(--iquta-d)" : "var(--soft)" } }, "残り " + p.remainQty + "枚")
            ),
            React.createElement(ProgressBar, { value: p.qtyProgress, color: p.remainQty === 0 ? "var(--iquta-d)" : "var(--iquta)" })
          ),
          React.createElement("div", { style: { display: "flex", gap: 8, fontSize: 12, color: "#aaa", flexWrap: "wrap" } },
            p.brandName && React.createElement("span", { style: { color: "#888", fontWeight: 600 } }, "🏷 " + p.brandName),
            p.workMonth && React.createElement("span", { style: { color: "var(--iquta)", fontWeight: 600 } }, p.workMonth.replace("-", "年") + "月仕掛り"),
            React.createElement("span", null, p.qty + "枚"),
            p.deadline && React.createElement("span", { style: { color: p.remainDays !== null && p.remainDays <= 3 ? "#c00" : p.remainDays !== null && p.remainDays <= 7 ? "#c25000" : "#aaa" } }, "納期: " + fmt(p.deadline) + (p.remainDays !== null ? "（あと" + p.remainDays + "日）" : "")),
            p.status && React.createElement("span", null, p.status)
          )
        ))
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "add_part") {
    const f = ui.addPartForm;
    const isOut = f.assigneeType === "outsource";
    const estHoursPerUnit = (parseFloat(f.estMinPerUnit) || 0) / 60;
    const estTotal = (!isOut && f.unitPrice && f.qty && f.estMinPerUnit) ? { sales: parseFloat(f.unitPrice) * parseFloat(f.qty), hours: estHoursPerUnit * parseFloat(f.qty) } : null;
    const profit = (isOut && f.sellPrice && f.vendorPrice && f.qty) ? (parseFloat(f.sellPrice) - parseFloat(f.vendorPrice)) * parseFloat(f.qty) : null;
    const ready = f.partNo;
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "品番を登録", back: () => set({ screen: f.sampleId ? "sample_list" : "master" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: st.card },
          // サンプルから作るときの帯
          f.sampleId && (() => {
            const sm = data.parts.find((p) => p.id === f.sampleId);
            if (!sm) return null;
            const q = sm.massQuote;
            return React.createElement("div", { style: { background: "var(--iquta-bg)", color: "var(--iquta)", borderRadius: 8, padding: "10px 12px", marginBottom: 14, fontSize: 13, fontWeight: 600, lineHeight: 1.6 } },
              "サンプル " + sm.partNo + (sm.partName ? " " + sm.partName : "") + " から作成" + (q ? "（見積もり " + q.unitPrice.toLocaleString() + "円/着・" + q.sewMin + "分/着）" : ""),
              f.partNo && f.partNo !== sm.partNo && React.createElement("div", null, "→ 量産品番 " + f.partNo));
          })(),
          React.createElement(FormRow, { label: "品番 ＊" }, React.createElement("input", { style: st.input, placeholder: "例: A-2024-001", value: f.partNo, onChange: (e) => setAP({ partNo: e.target.value }) })),
          React.createElement(FormRow, { label: "品名" }, React.createElement("input", { style: st.input, placeholder: "例: プリーツスカート", value: f.partName, onChange: (e) => setAP({ partName: e.target.value }) })),
          React.createElement(FormRow, { label: "ブランド（客先名）" },
            (data.brands || []).length === 0
              ? React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
                  React.createElement("div", { style: { color: "#bbb", fontSize: 13 } }, "ブランドが未登録です"),
                  React.createElement("button", { style: Object.assign({}, st.ghostBtn, { fontSize: 11 }), onClick: () => set({ screen: "brand_mgmt" }) }, "登録する →")
                )
              : React.createElement("select", { style: st.input, value: f.brandId, onChange: (e) => setAP({ brandId: e.target.value }) },
                  React.createElement("option", { value: "" }, "選択しない"),
                  (data.brands || []).map((b) => React.createElement("option", { key: b.id, value: b.id }, b.name))
                )
          ),
          React.createElement(FormRow, { label: "仕掛り月 ＊" },
            React.createElement("input", { style: st.input, type: "month", value: f.workMonth, onChange: (e) => setAP({ workMonth: e.target.value }) }),
            React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginTop: 4 } }, "月次集計・目標の基準月になります")
          ),
          React.createElement(FormRow, { label: "ステータス" }, React.createElement("select", { style: st.input, value: f.status, onChange: (e) => setAP({ status: e.target.value }) }, STATUSES.map((s) => React.createElement("option", { key: s }, s)))),
          React.createElement(FormRow, { label: "数量（枚）" }, React.createElement("input", { style: st.input, type: "number", placeholder: "例: 50", value: f.qty, onChange: (e) => setAP({ qty: e.target.value }) })),
          renderPlanEditor(f.plan, (np) => { const patch = { plan: np }; const t = planTotal(np); if (t > 0) patch.qty = "" + t; setAP(patch); }),
          React.createElement(FormRow, { label: "納期（任意）" }, React.createElement("input", { style: st.input, type: "date", value: f.deadline, onChange: (e) => setAP({ deadline: e.target.value }) })),
          React.createElement(FormRow, { label: "担当" },
            React.createElement("div", { style: { display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 } },
              React.createElement("button", { style: Object.assign({}, st.assignBtn, f.assigneeType === "team" && f.assignee === "未割当" ? st.assignBtnActive : {}), onClick: () => setAP({ assigneeType: "team", assignee: "未割当" }) }, "未割当"),
              TEAMS.map((t) => React.createElement("button", { key: t, style: Object.assign({}, st.assignBtn, f.assigneeType === "team" && f.assignee === t ? st.assignBtnActive : {}), onClick: () => setAP({ assigneeType: "team", assignee: t }) }, t)),
              React.createElement("button", { style: Object.assign({}, st.assignBtn, f.assigneeType === "outsource" ? st.assignBtnActive : {}), onClick: () => setAP({ assigneeType: "outsource" }) }, "外注")
            ),
            f.assigneeType === "outsource" && (data.vendors.length === 0
              ? React.createElement("div", { style: { color: "#bbb", fontSize: 13 } }, "外注先が登録されていません")
              : React.createElement("select", { style: st.input, value: f.vendorId, onChange: (e) => setAP({ vendorId: e.target.value }) },
                  React.createElement("option", { value: "" }, "外注先を選択"),
                  data.vendors.map((v) => React.createElement("option", { key: v.id, value: v.id }, v.name))
                ))
          ),
          !isOut && React.createElement("div", null,
            React.createElement(FormRow, { label: "製品単価（円）" }, React.createElement("input", { style: st.input, type: "number", placeholder: "例: 3000", value: f.unitPrice, onChange: (e) => setAP({ unitPrice: e.target.value }) })),
            React.createElement(FormRow, { label: "うちプリーツ加工賃（円・任意）" },
              React.createElement("input", { style: st.input, type: "number", placeholder: "例: 1500", value: f.pleatsPrice, onChange: (e) => setAP({ pleatsPrice: e.target.value }) }),
              React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginTop: 4, lineHeight: 1.5 } }, "単価にプリーツ加工賃が含まれる場合に入力。生産価値（1時間あたり）は加工賃を除いた縫製工賃で計算されます")
            ),
            React.createElement(FormRow, { label: "1着あたりの見積もり時間（分）" },
              React.createElement("input", { style: st.input, type: "number", placeholder: "例: 45", min: "0", step: "1", value: f.estMinPerUnit, onChange: (e) => setAP({ estMinPerUnit: e.target.value }) }),
              f.estMinPerUnit && React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginTop: 4 } }, "→ " + estHoursPerUnit.toFixed(2) + "h/着")
            )
          ),
          isOut && React.createElement("div", null,
            React.createElement(FormRow, { label: "販売単価（円）" }, React.createElement("input", { style: st.input, type: "number", placeholder: "例: 5000", value: f.sellPrice, onChange: (e) => setAP({ sellPrice: e.target.value }) })),
            React.createElement(FormRow, { label: "外注単価（円）" }, React.createElement("input", { style: st.input, type: "number", placeholder: "例: 3000", value: f.vendorPrice, onChange: (e) => setAP({ vendorPrice: e.target.value }) }))
          ),
          React.createElement(FormRow, { label: "備考" }, React.createElement("input", { style: st.input, placeholder: "メモなど", value: f.note, onChange: (e) => setAP({ note: e.target.value }) })),
          estTotal && React.createElement("div", { style: Object.assign({}, st.previewBox, { background: "#f0f8f0" }) },
            React.createElement("div", { style: st.previewRow }, React.createElement("span", null, "合計売上予定"), React.createElement("b", null, "¥" + Math.round(estTotal.sales).toLocaleString())),
            React.createElement("div", { style: st.previewRow }, React.createElement("span", null, "総見積もり時間"), React.createElement("b", null, estTotal.hours.toFixed(1) + "h")),
            estTotal.hours > 0 && React.createElement("div", { style: st.previewRow }, React.createElement("span", null, "目標時間単価"), React.createElement("b", { style: { color: "var(--iquta-d)" } }, "¥" + Math.round(estTotal.sales / estTotal.hours).toLocaleString() + "/h"))
          ),
          profit !== null && React.createElement("div", { style: Object.assign({}, st.previewBox, { background: profit >= 0 ? "#f0f8f0" : "#fff0f0" }) },
            React.createElement("div", { style: st.previewRow }, React.createElement("span", null, "売上合計"), React.createElement("b", null, "¥" + Math.round(parseFloat(f.sellPrice) * parseFloat(f.qty)).toLocaleString())),
            React.createElement("div", { style: st.previewRow }, React.createElement("span", null, "外注費合計"), React.createElement("b", null, "¥" + Math.round(parseFloat(f.vendorPrice) * parseFloat(f.qty)).toLocaleString())),
            React.createElement("div", { style: st.previewRow }, React.createElement("span", null, "利益"), React.createElement("b", { style: { color: profit >= 0 ? "var(--iquta-d)" : "#c00" } }, "¥" + Math.round(profit).toLocaleString()))
          ),
          React.createElement("button", { style: Object.assign({}, st.primaryBtn, { opacity: ready ? 1 : 0.35 }), disabled: !ready, onClick: addPart }, "登録する")
        )
      )
    );
  }

  if (ui.screen === "edit_part" && ui.editPartForm) {
    const f = ui.editPartForm;
    const isOut = f.assigneeType === "outsource";
    const estHoursPerUnit = (parseFloat(f.estMinPerUnit) || 0) / 60;
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "品番を編集", back: () => set({ screen: "part_detail", editPartForm: null }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: st.card },
          React.createElement(FormRow, { label: "品名" }, React.createElement("input", { style: st.input, value: f.partName, onChange: (e) => setEP({ partName: e.target.value }) })),
          React.createElement(FormRow, { label: "ブランド（客先名）" },
            (data.brands || []).length === 0
              ? React.createElement("div", { style: { color: "#bbb", fontSize: 13 } }, "ブランド未登録（ホーム→ブランド管理から登録）")
              : React.createElement("select", { style: st.input, value: f.brandId || "", onChange: (e) => setEP({ brandId: e.target.value }) },
                  React.createElement("option", { value: "" }, "選択しない"),
                  (data.brands || []).map((b) => React.createElement("option", { key: b.id, value: b.id }, b.name))
                )
          ),
          React.createElement(FormRow, { label: "仕掛り月" },
            React.createElement("input", { style: st.input, type: "month", value: f.workMonth || "", onChange: (e) => setEP({ workMonth: e.target.value }) })
          ),
          React.createElement(FormRow, { label: "ステータス" }, React.createElement("select", { style: st.input, value: f.status, onChange: (e) => setEP({ status: e.target.value }) }, STATUSES.map((s) => React.createElement("option", { key: s }, s)))),
          React.createElement(FormRow, { label: "数量（枚）" }, React.createElement("input", { style: st.input, type: "number", value: f.qty, onChange: (e) => setEP({ qty: e.target.value }) })),
          renderPlanEditor(f.plan, (np) => { const patch = { plan: np }; const t = planTotal(np); if (t > 0) patch.qty = "" + t; setEP(patch); }),
          React.createElement(FormRow, { label: "納期" }, React.createElement("input", { style: st.input, type: "date", value: f.deadline || "", onChange: (e) => setEP({ deadline: e.target.value }) })),
          // 完了日の修正。完了済み（closedAtあり）の品番だけ表示。進行中の品番には出さない（完了は必ず「完了にする」操作から）
          f.isClosed && React.createElement(FormRow, { label: "完了日（さかのぼって修正できます・未来日は不可）" },
            React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 44 }), type: "date", max: today(), value: f.closedAt || "", onChange: (e) => setEP({ closedAt: e.target.value }) }),
            React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginTop: 4, lineHeight: 1.5 } }, "完了分析・完了ボックスの月はこの日付で集計されます。進行中に戻すには品番詳細の「再開する」を使ってください")
          ),
          // スケジュールは専用の編集画面で作業日を選ぶ（このフォームでは表示だけ）
          !isOut && (() => {
            const schedPart = data.parts.find((p) => p.id === f.id);
            if (!schedPart || schedPart.kind === "sample") return null; // サンプルはスケジュール対象外
            const days = schedDaysOf(schedPart, effectiveCalendar(data));
            return React.createElement(FormRow, { label: "スケジュール" },
              React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" } },
                React.createElement("div", { style: { fontSize: 14 } }, days.length
                  ? "作業日 " + days.length + "日（" + fmtMD(days[0]) + "〜" + fmtMD(days[days.length - 1]) + "）"
                  : "未設定"),
                React.createElement("button", { style: Object.assign({}, st.ghostBtn, { minHeight: 44, padding: "0 14px" }), onClick: () => openSchedEdit(schedPart, "edit_part") }, "スケジュールを編集")
              )
            );
          })(),
          !isOut && React.createElement("div", null,
            React.createElement(FormRow, { label: "製品単価（円）" }, React.createElement("input", { style: st.input, type: "number", value: f.unitPrice, onChange: (e) => setEP({ unitPrice: e.target.value }) })),
            React.createElement(FormRow, { label: "うちプリーツ加工賃（円・任意）" },
              React.createElement("input", { style: st.input, type: "number", placeholder: "例: 1500", value: f.pleatsPrice, onChange: (e) => setEP({ pleatsPrice: e.target.value }) }),
              React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginTop: 4, lineHeight: 1.5 } }, "単価にプリーツ加工賃が含まれる場合に入力。生産価値（1時間あたり）は加工賃を除いた縫製工賃で計算されます")
            ),
            React.createElement(FormRow, { label: "1着あたりの見積もり時間（分）" },
              React.createElement("input", { style: st.input, type: "number", min: "0", step: "1", value: f.estMinPerUnit, onChange: (e) => setEP({ estMinPerUnit: e.target.value }) }),
              f.estMinPerUnit && React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginTop: 4 } }, "→ " + estHoursPerUnit.toFixed(2) + "h/着")
            )
          ),
          isOut && React.createElement("div", null,
            React.createElement(FormRow, { label: "販売単価（円）" }, React.createElement("input", { style: st.input, type: "number", value: f.sellPrice, onChange: (e) => setEP({ sellPrice: e.target.value }) })),
            React.createElement(FormRow, { label: "外注単価（円）" }, React.createElement("input", { style: st.input, type: "number", value: f.vendorPrice, onChange: (e) => setEP({ vendorPrice: e.target.value }) }))
          ),
          React.createElement(FormRow, { label: "備考" }, React.createElement("input", { style: st.input, value: f.note, onChange: (e) => setEP({ note: e.target.value }) })),
          // MQ分析用の変動費3項目。通常入力の邪魔にならないよう折りたたみ、既定は閉じておく
          React.createElement("div", { style: { marginBottom: 14 } },
            React.createElement("button", { type: "button", style: { minHeight: 44, width: "100%", textAlign: "left", background: "#fff", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", fontSize: 13, fontWeight: 600, color: "var(--iquta)", cursor: "pointer" }, onClick: () => set({ epVOpen: !ui.epVOpen }) }, "変動費(MQ分析用) " + (ui.epVOpen ? "▾" : "▸")),
            ui.epVOpen && React.createElement("div", { style: { marginTop: 10 } },
              React.createElement(FormRow, { label: "糸・副資材（品番の総額・円）" }, React.createElement("input", { style: st.input, type: "number", min: "0", value: f.vMaterial, onChange: (e) => setEP({ vMaterial: e.target.value }) })),
              React.createElement(FormRow, { label: "外注加工費（品番の総額・円）" }, React.createElement("input", { style: st.input, type: "number", min: "0", value: f.vOutsource, onChange: (e) => setEP({ vOutsource: e.target.value }) })),
              React.createElement(FormRow, { label: "運賃・送料（自社負担・品番の総額・円）" }, React.createElement("input", { style: st.input, type: "number", min: "0", value: f.vShipping, onChange: (e) => setEP({ vShipping: e.target.value }) }))
            )
          ),
          React.createElement("button", { style: st.primaryBtn, onClick: savePart }, "保存する")
        )
      )
    );
  }

  if (ui.screen === "part_detail" && activePart) {
    const p = activePart;
    const isOut = p.assigneeType === "outsource";
    const estRate = p.estTotalHours > 0 ? p.totalSales / p.estTotalHours : null;
    return React.createElement(Shell, null,
      React.createElement(Header, { title: p.partNo, back: () => set({ screen: ui.prevScreen || "master", qtyFixDlg: null }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 } },
          React.createElement("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" } },
            React.createElement(Badge, { part: p }),
            React.createElement(AssigneeBadge, { part: p, vendors: data.vendors }),
            p.status && React.createElement(StatusBadge, { status: p.status })
          ),
          React.createElement("button", { style: st.editBtn, onClick: () => p.kind === "sample" ? openSampleEdit(p) : startEdit(p) }, "✏️ 編集")
        ),
        p.partName && React.createElement("div", { style: { fontSize: 15, color: "#555", marginBottom: 4 } }, p.partName),
        p.brandName && React.createElement("div", { style: { fontSize: 13, color: "#888", fontWeight: 600, marginBottom: 12 } }, "🏷 " + p.brandName),
        !p.partName && p.brandName && React.createElement("div", { style: { height: 0 } }),
        React.createElement("div", { style: Object.assign({}, st.card, { padding: "12px 16px" }) },
          React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginBottom: 8 } }, "担当を変更する"),
          React.createElement("div", { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
            React.createElement("button", { style: Object.assign({}, st.assignBtn, (!p.assignee || p.assignee === "未割当") ? st.assignBtnActive : {}), onClick: () => updatePartAssignee(p.id, "未割当", "team") }, "未割当"),
            TEAMS.map((t) => React.createElement("button", { key: t, style: Object.assign({}, st.assignBtn, p.assignee === t && p.assigneeType === "team" ? st.assignBtnActive : {}), onClick: () => updatePartAssignee(p.id, t, "team") }, t)),
            data.vendors.map((v) => React.createElement("button", { key: v.id, style: Object.assign({}, st.assignBtn, p.assignee === v.id && p.assigneeType === "outsource" ? st.assignBtnActive : {}), onClick: () => updatePartAssignee(p.id, v.id, "outsource") }, "外注: " + v.name))
          )
        ),
        React.createElement("div", { style: Object.assign({}, st.card, { padding: "12px 16px", marginBottom: 16 }) },
          React.createElement("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 13 } },
            React.createElement("div", null, React.createElement("div", { style: st.cellLabel }, "仕掛り月"), React.createElement("div", { style: { fontWeight: 700, color: p.workMonth ? "var(--iquta)" : "var(--faint)" } }, p.workMonth ? p.workMonth.replace("-", "年") + "月" : "未設定")),
            React.createElement("div", null, React.createElement("div", { style: st.cellLabel }, "登録日"), React.createElement("div", { style: { fontWeight: 700 } }, fmt(p.createdAt))),
            p.deadline && React.createElement("div", null, React.createElement("div", { style: st.cellLabel }, "納期"), React.createElement("div", { style: { fontWeight: 700, color: p.closedAt ? "#aaa" : (p.remainDays <= 3 ? "#c00" : "#c25000") } }, fmt(p.deadline))),
            React.createElement("div", null, React.createElement("div", { style: st.cellLabel }, "完了日"), React.createElement("div", { style: { fontWeight: 700, color: p.closedAt ? "var(--iquta-d)" : "var(--faint)" } }, p.closedAt ? fmt(p.closedAt) : ((p.status || "未着手") === "未着手" ? "裁断前" : "進行中")))
          ),
          p.deadline && !p.closedAt && React.createElement("div", { style: { marginTop: 8, fontSize: 12, color: p.remainDays <= 3 ? "#c00" : "#888" } }, "納期まであと ", React.createElement("b", null, p.remainDays), " 日"),
          // 元になったサンプルへのリンク
          (() => {
            const sm = p.sampleId && data.parts.find((x) => x.id === p.sampleId);
            if (!sm) return null;
            return React.createElement("button", {
              style: { display: "block", width: "100%", minHeight: 44, marginTop: 8, textAlign: "left", background: "#fff", border: "1px solid var(--line)", borderRadius: 8, padding: "8px 12px", fontSize: 13, fontWeight: 600, color: "var(--iquta)", cursor: "pointer" },
              onClick: () => set({ sampleDetailId: sm.id, screen: "sample_detail" })
            }, "元サンプル：" + sm.partNo + (sm.partName ? " " + sm.partName : "") + " ›");
          })()
        ),
        // 予定と進捗の1行。押すとスケジュール編集へ（サンプル・外注はスケジュール対象外）
        !isOut && p.kind !== "sample" && (() => {
          const cal = effectiveCalendar(data);
          const days = schedDaysOf(p, cal);
          const pr = schedProgress(p, days, schedPlanQty(p.qty, days), p.completedQty, today(), cal);
          const behind = pr.status === "behind" && !p.closedAt; // 完了済みの品番には遅れを出さない
          return React.createElement("button", {
            style: { display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 44, boxSizing: "border-box", textAlign: "left", background: "#fff", border: "1px solid var(--line)", borderRadius: 10, padding: "8px 12px", marginBottom: 16, cursor: "pointer", fontSize: 13, lineHeight: 1.6, color: behind ? "var(--aka)" : "var(--ink)", fontWeight: behind ? 700 : 400 },
            onClick: () => openSchedEdit(p, "part_detail")
          },
            React.createElement("span", { style: { flex: 1, minWidth: 0 } }, days.length
              ? "予定 " + fmtMD(days[0]) + "〜" + fmtMD(days[days.length - 1]) + " の " + days.length + "日　目標 " + (pr.target ? fmtMD(pr.target) : "—") + "　今日までの予定 " + pr.planned + "枚 / 完成 " + pr.done + "枚"
              : "スケジュール未設定"),
            React.createElement("span", { style: { color: "var(--faint)", flex: "none" } }, "›")
          );
        })(),
        p.qtyProgress !== null && React.createElement("div", { style: Object.assign({}, st.card, { marginBottom: 16 }) },
          React.createElement("div", { style: { display: "flex", justifyContent: "space-between", marginBottom: 6 } },
            React.createElement("span", { style: { fontSize: 13, fontWeight: 700 } }, "📦 完成枚数"),
            React.createElement("span", { style: { fontSize: 13, color: "#555" } }, p.completedQty + "枚 / " + p.qty + "枚")
          ),
          React.createElement(ProgressBar, { value: p.qtyProgress, color: p.remainQty === 0 ? "var(--iquta-d)" : "var(--iquta)" }),
          React.createElement("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 12, color: "#aaa", marginTop: 6 } },
            React.createElement("span", null, Math.round(p.qtyProgress * 100) + "% 完了"),
            React.createElement("span", { style: { color: p.remainQty === 0 ? "var(--iquta-d)" : "var(--aka)", fontWeight: 700 } }, "残り " + p.remainQty + "枚")
          ),
          (data.qtyRecords || []).filter((r) => r.partId === p.id).length > 0 && React.createElement("div", { style: { marginTop: 10, borderTop: "1px solid #f0eeea", paddingTop: 10 } },
            React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginBottom: 6 } }, "入力履歴（行を押すと直せます）"),
            (data.qtyRecords || []).filter((r) => r.partId === p.id).slice().sort((a, b) => a.date.localeCompare(b.date)).map((r) => qtyRowEl(r, false))
          )
        ),
        // 途中アラームの経過（対象の品番だけ。外注・サンプル・完了済みで記録も無い品番には出ない）
        alarmHistoryEl(p),
        React.createElement("div", { style: st.grid2 },
          React.createElement(SBox, { label: "総数量", value: p.qty + "枚" }),
          isOut ? React.createElement(SBox, { label: "外注先", value: p.vendorName || "未設定" }) : React.createElement(SBox, { label: "製品単価", value: "¥" + (p.unitPrice || 0).toLocaleString() }),
          isOut ? React.createElement(SBox, { label: "見込み利益", value: p.profit !== null ? "¥" + Math.round(p.profit).toLocaleString() : "—", dark: p.profit > 0 }) : React.createElement(SBox, { label: "総売上", value: "¥" + Math.round(p.totalSales).toLocaleString() }),
          isOut ? React.createElement(SBox, { label: "利益率", value: p.profitRate !== null ? p.profitRate.toFixed(1) + "%" : "—" }) : React.createElement(SBox, { label: "総作業時間", value: p.totalHours.toFixed(1) + "h" })
        ),
        !isOut && (p.estMinPerUnit > 0) && React.createElement("div", { style: Object.assign({}, st.card, { marginBottom: 16 }) },
          React.createElement("div", { style: { fontSize: 13, fontWeight: 700, marginBottom: 10 } }, "⏱ 見積もりベースの試算"),
          React.createElement("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 } },
            React.createElement("div", { style: { background: "#f5f4f0", borderRadius: 10, padding: "10px 12px", textAlign: "center" } },
              React.createElement("div", { style: { fontSize: 10, color: "#aaa", marginBottom: 4 } }, "1着あたり見積もり"),
              React.createElement("div", { style: { fontSize: 16, fontWeight: 700 } }, p.estMinPerUnit + "分"),
              React.createElement("div", { style: { fontSize: 10, color: "#aaa", marginTop: 2 } }, "= " + p.estHoursPerUnit.toFixed(2) + "h/着")
            ),
            React.createElement("div", { style: { background: "#f5f4f0", borderRadius: 10, padding: "10px 12px", textAlign: "center" } },
              React.createElement("div", { style: { fontSize: 10, color: "#aaa", marginBottom: 4 } }, "見積もり総時間"),
              React.createElement("div", { style: { fontSize: 16, fontWeight: 700 } }, p.estTotalHours.toFixed(1) + "h"),
              React.createElement("div", { style: { fontSize: 10, color: "#aaa", marginTop: 2 } }, (p.qty || 0) + "枚ぶん")
            )
          ),
          (() => {
            const perHour = p.estHoursPerUnit > 0 ? (p.unitPrice || 0) / p.estHoursPerUnit : 0;
            const perDay8 = perHour * 8;
            const piecesPerDay = p.estHoursPerUnit > 0 ? 8 / p.estHoursPerUnit : 0;
            const people = Math.max(1, parseInt(ui.estPeople, 10) || 1);
            const teamPerDay = perDay8 * people;
            const teamPieces = piecesPerDay * people;
            return React.createElement("div", null,
              React.createElement("div", { style: { background: "#14555a", color: "#fff", borderRadius: 10, padding: "12px 16px", marginBottom: 8 } },
                React.createElement("div", { style: { fontSize: 11, opacity: 0.7, marginBottom: 4 } }, "見積もり通りなら 1人・1日8時間で"),
                React.createElement("div", { style: { fontSize: 22, fontWeight: 700 } }, "¥" + Math.round(perDay8).toLocaleString()),
                React.createElement("div", { style: { fontSize: 11, opacity: 0.7, marginTop: 4 } },
                  "時間単価 ¥" + Math.round(perHour).toLocaleString() + "/h　・　1日 約" + piecesPerDay.toFixed(1) + "着"
                )
              ),
              React.createElement("div", { style: { background: "#0f3d40", color: "#fff", borderRadius: 10, padding: "12px 16px" } },
                React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8 } },
                  React.createElement("span", { style: { fontSize: 12, opacity: 0.7 } }, "この品番に"),
                  React.createElement("input", {
                    style: { width: 56, textAlign: "center", padding: "6px 4px", borderRadius: 8, border: "none", fontSize: 16, fontWeight: 700 },
                    type: "number", min: "1", value: ui.estPeople,
                    onChange: (e) => set({ estPeople: e.target.value })
                  }),
                  React.createElement("span", { style: { fontSize: 12, opacity: 0.7 } }, "人で取り組むと 1日")
                ),
                React.createElement("div", { style: { fontSize: 26, fontWeight: 700 } }, "¥" + Math.round(teamPerDay).toLocaleString()),
                React.createElement("div", { style: { fontSize: 11, opacity: 0.7, marginTop: 4 } },
                  "1日 約" + teamPieces.toFixed(1) + "着　・　" + (p.qty > 0 && teamPieces > 0 ? "全" + p.qty + "枚で約" + Math.ceil(p.qty / teamPieces) + "日" : "")
                )
              )
            );
          })()
        ),
        !isOut && p.progress !== null && React.createElement("div", { style: Object.assign({}, st.card, { marginBottom: 16 }) },
          React.createElement("div", { style: { display: "flex", justifyContent: "space-between", marginBottom: 6 } },
            React.createElement("span", { style: { fontSize: 13, fontWeight: 700 } }, "⏱ 時間進捗"),
            React.createElement("span", { style: { fontSize: 13, color: "#555" } }, Math.round(p.progress * 100) + "%")
          ),
          React.createElement(ProgressBar, { value: p.progress }),
          React.createElement("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 11, color: "#aaa", marginTop: 4 } },
            React.createElement("span", null, "実績 " + p.totalHours.toFixed(1) + "h"),
            React.createElement("span", null, "見積もり " + p.estTotalHours.toFixed(1) + "h（" + (p.estMinPerUnit || 0) + "分/着）")
          )
        ),
        !isOut && React.createElement("div", { style: Object.assign({}, st.rateBox, { background: p.closedAt ? "var(--iquta-d)" : "var(--iquta-bg)", color: p.closedAt ? "#fff" : "var(--ink)", marginBottom: 16 }) },
          React.createElement("div", { style: { fontSize: 11, opacity: 0.55, marginBottom: 4 } }, p.closedAt ? "時間あたり売上（確定）" : "現時点の時間あたり売上"),
          React.createElement("div", { style: { fontSize: 28, fontWeight: 700 } }, p.totalHours > 0 ? "¥" + Math.round(p.hourlyRate).toLocaleString() + "/h" : "—"),
          estRate && p.totalHours > 0 && React.createElement("div", { style: { fontSize: 12, opacity: 0.6, marginTop: 4 } }, "目標: ¥" + Math.round(estRate).toLocaleString() + "/h ",
            React.createElement("span", { style: { color: p.hourlyRate >= estRate ? "#7dff7d" : "#ffaaaa" } }, p.hourlyRate >= estRate ? "▲ 目標超え" : "▼ 目標未達")
          )
        ),
        p.note && React.createElement("div", { style: Object.assign({}, st.card, { fontSize: 13, color: "#555", marginBottom: 16 }) }, "📝 " + p.note),
        !isOut && React.createElement("div", null,
          React.createElement(SectionLabel, null, "縫製士別 作業時間"),
          React.createElement("div", { style: st.card },
            Object.keys(p.workerMap).length === 0 && React.createElement("div", { style: { color: "#bbb", fontSize: 13 } }, "まだ記録がありません"),
            Object.entries(p.workerMap).map(([worker, hours]) => {
              const pct = p.totalHours > 0 ? (hours / p.totalHours) * 100 : 0;
              return React.createElement("div", { key: worker, style: { marginBottom: 14 } },
                React.createElement("div", { style: { display: "flex", justifyContent: "space-between", marginBottom: 4 } },
                  React.createElement("span", { style: { fontSize: 13 } }, worker),
                  React.createElement("span", { style: { fontSize: 13, fontWeight: 700 } }, hours.toFixed(1) + "h")
                ),
                React.createElement(ProgressBar, { value: pct / 100 })
              );
            })
          ),
          React.createElement(SectionLabel, null, "作業明細"),
          p.recs.length === 0 && React.createElement(Empty, null, "まだ記録がありません"),
          (() => {
            const byDate = {};
            p.recs.forEach((r) => {
              if (!byDate[r.date]) byDate[r.date] = [];
              byDate[r.date].push(r);
            });
            return Object.entries(byDate).sort((a, b) => b[0].localeCompare(a[0])).map(([date, recs]) => {
              const dayTotal = recs.reduce((a, r) => a + r.hours, 0);
              return React.createElement("div", { key: date, style: { background: "#fff", borderRadius: 10, padding: "10px 14px", marginBottom: 8, boxShadow: "0 1px 3px rgba(0,0,0,.04)" } },
                React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 } },
                  React.createElement("span", { style: { fontSize: 12, fontWeight: 700, color: "#555" } }, date.slice(5).replace("-", "/") + "（" + ["日","月","火","水","木","金","土"][new Date(date).getDay()] + "）"),
                  React.createElement("span", { style: { fontSize: 12, color: "#aaa" } }, "計 " + dayTotal.toFixed(1) + "h")
                ),
                React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 6 } },
                  recs.map((r) =>
                    React.createElement("div", { key: r.id, style: { background: "#f5f4f0", borderRadius: 20, padding: "4px 12px", fontSize: 12, display: "flex", gap: 6, alignItems: "center" } },
                      React.createElement("span", { style: { fontWeight: 600 } }, r.memberName),
                      React.createElement("span", { style: { color: "var(--iquta)", fontWeight: 700 } }, r.hours + "h")
                    )
                  )
                )
              );
            });
          })()
        ),
        // 完了にする（完了日つき）。既定は今日なので、そのままボタンを押せば従来と同じ1タップ。
        // 完了を忘れていた品番は日付を実際の完了日に変えてから押す（さかのぼり登録）。入力値は品番IDに紐づけ、別の品番に持ち越さない
        !p.closedAt && React.createElement("div", { style: { marginTop: 20 } },
          React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, marginBottom: 8 } },
            React.createElement("div", { style: { fontSize: 12, color: "#888", whiteSpace: "nowrap" } }, "完了日"),
            React.createElement("input", { style: Object.assign({}, st.input, { flex: 1, minHeight: 44 }), type: "date", max: today(), value: (ui.closeDateFor === p.id && ui.closeDateInput) || today(), onChange: (e) => set({ closeDateFor: p.id, closeDateInput: e.target.value }) })
          ),
          React.createElement("button", { style: Object.assign({}, st.closeBtn, { minHeight: 44 }), onClick: () => { if (submitClose(p.id, ui.closeDateFor === p.id ? ui.closeDateInput : "")) set({ screen: "master" }); } }, "この品番を完了にする")
        ),
        React.createElement("button", { style: Object.assign({}, st.closeBtn, { background: "#14555a", marginTop: 8 }), onClick: () => openSaidan(p) }, "✂️ 裁断報告書" + ((data.saidanReports || []).find((r) => r.partId === p.id) ? "　（登録済み）" : "")),
        React.createElement("button", { style: Object.assign({}, st.closeBtn, { background: "var(--iquta)", marginTop: 8 }), onClick: () => openKotei(p) }, "工程分析表" + ((data.koteiSheets || []).find((r) => r.partId === p.id) ? "　（登録済み）" : "")),
        p.closedAt && React.createElement("button", { style: Object.assign({}, st.closeBtn, { background: "#e8e6e0", color: "#777", marginTop: 16 }), onClick: () => reopenPart(p.id) }, "再開する"),
        React.createElement("button", { style: Object.assign({}, st.closeBtn, { background: "#fff0f0", color: "#c00", marginTop: 8 }), onClick: () => { if (window.confirm("この品番を削除しますか？")) { deletePart(p.id); set({ screen: "master" }); } } }, "削除する")
      ),
      qtyFixDlgEl(),
      alarmDlgEl(),
      React.createElement(SI)
    );
  }

  if (ui.screen === "dashboard") {
    const isDelivered = ui.dashFilter === "delivered";
    const baseItems = isDelivered
      ? partSummary.filter((p) => p.closedAt)
      : partSummary.filter((p) => !p.closedAt);
    const sortedItems = baseItems.slice().sort((a, b) => {
      if (!a.deadline) return 1; if (!b.deadline) return -1;
      return a.deadline.localeCompare(b.deadline);
    });
    const urgent = sortedItems.filter((p) => !isDelivered && p.remainDays !== null && p.remainDays <= 3);
    const caution = sortedItems.filter((p) => !isDelivered && p.remainDays !== null && p.remainDays > 3 && p.remainDays <= 7);
    const normal = sortedItems.filter((p) => isDelivered || p.remainDays === null || p.remainDays > 7);
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "ダッシュボード", back: () => set({ screen: "home" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 16 } },
          React.createElement("button", {
            style: Object.assign({}, st.filterBtn, { flex: 1, padding: "10px", fontSize: 13, fontWeight: 700 }, !isDelivered ? st.filterBtnActive : {}),
            onClick: () => set({ dashFilter: "active" })
          }, "📦 納品前"),
          React.createElement("button", {
            style: Object.assign({}, st.filterBtn, { flex: 1, padding: "10px", fontSize: 13, fontWeight: 700 }, isDelivered ? Object.assign({}, st.filterBtnActive, { background: "var(--iquta-d)", borderColor: "var(--iquta-d)" }) : {}),
            onClick: () => set({ dashFilter: "delivered" })
          }, "✅ 納品済み")
        ),
        React.createElement("div", { style: { fontSize: 12, color: "#aaa", marginBottom: 16 } }, "本日: " + today() + "　" + (isDelivered ? "納品済み" : "進行中") + ": " + sortedItems.length + "件"),
        !isDelivered && urgent.length > 0 && React.createElement("div", null,
          React.createElement("div", { style: Object.assign({}, st.alertBanner, { background: "#fff0f0", color: "#c00", borderColor: "#ffcccc" }) }, "🔴 緊急 — 納期まで3日以内"),
          urgent.map((p) => React.createElement(DashCard, { key: p.id, item: p, vendors: data.vendors, level: "red", onClick: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "dashboard" }) }))
        ),
        !isDelivered && caution.length > 0 && React.createElement("div", null,
          React.createElement("div", { style: Object.assign({}, st.alertBanner, { background: "#fffbf0", color: "#b07000", borderColor: "#ffe599" }) }, "🟡 要注意 — 納期まで7日以内"),
          caution.map((p) => React.createElement(DashCard, { key: p.id, item: p, vendors: data.vendors, level: "yellow", onClick: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "dashboard" }) }))
        ),
        normal.length > 0 && React.createElement("div", null,
          !isDelivered && React.createElement("div", { style: Object.assign({}, st.alertBanner, { background: "var(--iquta-bg)", color: "var(--iquta)", borderColor: "var(--line)" }) }, "余裕あり"),
          normal.map((p) => React.createElement(DashCard, { key: p.id, item: p, vendors: data.vendors, level: isDelivered ? "done" : "green", onClick: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "dashboard" }) }))
        ),
        sortedItems.length === 0 && React.createElement(Empty, null, isDelivered ? "納品済みの品番がありません" : "進行中の品番がありません")
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "team_leader") {
    const myOpen = sortByDeadline(teamParts); // 納期の近い順
    const myDone = partSummary.filter((p) => p.assignee === ui.selectedTeam && p.assigneeType === "team" && p.closedAt);
    const qtyRecent = qtyRecentOf(data.qtyRecords, data.parts, ui.selectedTeam, today()); // 最近の入力（訂正用）
    const qq = ui.qtyQuick;
    const todayStr = today();
    const yesterdayStr = addDaysStr(todayStr, -1);
    const qqDate = qq.date || todayStr; // 記録する日
    const qqCount = qtyQuickRows(qq.vals, myOpen).length;
    const qqDisabled = qqCount === 0 || qtySending || saving;
    // 行に出す参考の予定枚数（今日ぶん・今日までの累計）。作業日が無い品番は出さない
    const qqCal = effectiveCalendar(data);
    const todayPlanOf = (p) => {
      const days = schedDaysOf(p, qqCal);
      if (!days.length) return null;
      const plan = schedPlanQty(p.qty, days);
      return { today: plan[todayStr] || 0, cum: schedProgress(p, days, plan, p.completedQty, todayStr).planned };
    };
    // 「今日」「昨日」のボタン（選んでいる方を塗りつぶす）
    const dayBtn = (label, ds) => React.createElement("button", {
      style: { minHeight: 44, borderRadius: 22, padding: "0 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap", border: "1px solid var(--iquta)", background: qqDate === ds ? "var(--iquta)" : "#fff", color: qqDate === ds ? "#fff" : "var(--iquta-d)" },
      "aria-pressed": qqDate === ds,
      // 「今日」は "" にして、記録する時点の今日を使う
      onClick: () => setQQ({ date: ds === todayStr ? "" : ds, other: false })
    }, label + " " + fmtMD(ds));
    return React.createElement(Shell, null,
      React.createElement(Header, { title: ui.selectedTeam + "　リーダー", back: () => set({ screen: "home", qtyFixDlg: null }) }),
      React.createElement(Body, null,
        // 自チームに絞った生産スケジュールへ（他チームは開けない）
        React.createElement("button", { style: Object.assign({}, st.ghostBtn, { width: "100%", minHeight: 44, fontSize: 14, fontWeight: 700, color: "var(--iquta)", marginBottom: 12 }), onClick: () => set({ screen: "gantt", ganttTeam: ui.selectedTeam, ganttLock: true, ganttMonth: today().slice(0, 7), ganttDlDate: null }) }, "スケジュール"),
        React.createElement("div", { style: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 } },
          React.createElement("div", { style: { fontSize: 14, fontWeight: 700, marginRight: "auto" } }, "完成枚数を入力"),
          dayBtn("今日", todayStr),
          dayBtn("昨日", yesterdayStr)
        ),
        qqDate !== todayStr && qqDate !== yesterdayStr && React.createElement("div", { style: { fontSize: 13, fontWeight: 700, color: "var(--iquta-d)", marginTop: 4 } }, "記録日: " + fmtMD(qqDate)),
        // さかのぼって入力するときの日付欄（明日以降は選べない）
        React.createElement("div", { style: { textAlign: "right", marginBottom: 8 } },
          React.createElement("button", { style: Object.assign({}, st.detailLink, { fontSize: 12, padding: "8px 0 4px 12px" }), onClick: () => setQQ({ other: !qq.other }) }, "ほかの日"),
          qq.other && React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 44, marginTop: 4 }), type: "date", max: todayStr, value: qqDate, "aria-label": "記録日", onChange: (e) => { const v = e.target.value; if (!isFutureDate(v)) setQQ({ date: v === todayStr ? "" : v }); } }) // 今日を選んだら ""（＝記録時点の今日）に戻す
        ),
        // 進行中の品番：行ごとに枚数を入れて、下のボタンでまとめて記録する
        myOpen.map((p) => React.createElement(QtyQuickRow, {
          key: p.id, p,
          val: qq.vals[p.id] || "",
          hint: qtyHintOf(p, data.koteiSheets, data.koteiRecords, p.completedQty),
          todayPlan: todayPlanOf(p),
          onChange: (v) => setQQ({ vals: Object.assign({}, qq.vals, { [p.id]: v }) }),
          onDetail: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "team_leader" }),
          onClose: (closeDate) => submitClose(p.id, closeDate)
        })),
        myOpen.length === 0 && React.createElement(Empty, null, "進行中の品番はありません"),
        // 最近の入力。入れた内容がその場で見え、間違いは行を押して直せる
        React.createElement("div", { style: Object.assign({}, st.card, { marginTop: 18 }) },
          React.createElement("div", { style: { fontSize: 13, fontWeight: 700, color: "var(--iquta)" } }, "最近の入力（" + QTY_RECENT_DAYS + "日分）"),
          React.createElement("div", { style: { fontSize: 11, color: "#888", margin: "4px 0 8px" } }, "間違えたときは行を押して直せます"),
          qtyRecent.length === 0
            ? React.createElement("div", { style: { color: "#bbb", fontSize: 13, padding: "8px 0" } }, "この" + QTY_RECENT_DAYS + "日間の入力はありません")
            : qtyRecent.map((r) => qtyRowEl(r, true))
        ),
        React.createElement(SectionLabel, null, "完了済み"),
        myDone.length === 0 && React.createElement(Empty, null, "完了済みの品番はありません"),
        myDone.map((p) => React.createElement(PartCard, { key: p.id, p, done: true, onDetail: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "team_leader" }), onReopen: () => reopenPart(p.id) })),
        // 下の固定ボタンに最後の行が隠れないための余白
        React.createElement("div", { style: { height: 96 } })
      ),
      // 画面下に固定する「まとめて記録する」
      React.createElement("div", { style: { position: "fixed", left: 0, right: 0, bottom: 0, maxWidth: st.root.maxWidth, margin: "0 auto", boxSizing: "border-box", background: "#fff", borderTop: "1px solid var(--line)", padding: "12px 16px 20px", zIndex: 20 } },
        React.createElement("button", {
          style: Object.assign({}, st.primaryBtn, { marginTop: 0, minHeight: 56, borderRadius: 12, fontSize: 17 }, qqDisabled ? { background: "#dfe6f5", color: "#414b5e", cursor: "default" } : {}),
          disabled: qqDisabled,
          onClick: saveQtyQuick
        }, qtySending ? "記録しています…" : qqCount > 0 ? "まとめて記録する（" + qqCount + "件）" : "枚数を入れてください")
      ),
      qtyFixDlgEl(),
      React.createElement(SI, { bottom: 100 })
    );
  }

  if (ui.screen === "member_entry") {
    const f = ui.memberForm;
    const selSheet = f.partId ? (data.koteiSheets || []).find((s) => s.partId === f.partId) : null;
    const selSteps = selSheet ? (selSheet.blocks || []).filter((b) => b.type === "step") : [];
    // パーツごとにグループ化（印刷と同じ継承ルール）
    const kGroups = koteiStepGroups(selSteps);
    // ── 工程チェック（パーツ内の一部工程だけ担当した日のため）──
    // 初期状態は全チェック。全工程を担当する日が多数派なので、共通ケースのタップ数を増やさない。
    // チェックを外した工程は kEntryOff に入り、保存時に koteiStepPicked で落ちる（記録されない）。
    // 枚数はパーツごとにまとめて入れ、工程ごとに違う日はその工程の欄だけ直す（1回の記録で済ませる）。
    const kOff = ui.kEntryOff || {};
    const isOn = (id) => !kOff[id];
    const toggleStep = (id) => set({ kEntryOff: Object.assign({}, kOff, { [id]: isOn(id) }) });
    const setGroupOn = (steps, on) => { const patch = {}; steps.forEach((s) => { patch[s.id] = !on; }); set({ kEntryOff: Object.assign({}, kOff, patch) }); };
    const qtyOf = (id) => parseFloat((ui.kEntryQty || {})[id]);
    const qtyStrOf = (id) => { const v = (ui.kEntryQty || {})[id]; return v === undefined || v === null ? "" : "" + v; };
    // まとめ入力はチェック済みの工程にだけ書く（外した工程＝担当していないので枚数を持たせない）
    const setGroupQty = (steps, v) => { const patch = {}; steps.forEach((s) => { if (isOn(s.id)) patch[s.id] = v; }); setKQ(patch); };
    // まとめ欄は「チェックした工程に入っている枚数」。工程ごとに直して揃っていないときは空にする
    // （実際より多く見せない。各工程の枚数は行の欄に出ているので、そちらが正）
    const groupQtyStr = (steps) => {
      const on = steps.filter((x) => isOn(x.id));
      if (on.length === 0) return "";
      const v = qtyStrOf(on[0].id);
      return on.every((x) => qtyStrOf(x.id) === v) ? v : "";
    };
    const pickedOf = (steps) => steps.filter((s) => koteiStepPicked(kOff, s.id, qtyOf(s.id)));
    // 全工程に上から通し番号
    const stepNo = {}; selSteps.forEach((b, i) => { stepNo[b.id] = i + 1; });
    // 案1：その人がその品番で過去に入力した工程（＝いつもの持ち場）。今も存在する工程だけ。
    const usualIds = {};
    if (f.memberId && f.partId) {
      (data.koteiRecords || []).forEach((r) => { if (r.memberId === f.memberId && r.partId === f.partId) usualIds[r.stepId] = true; });
    }
    const usualSteps = selSteps.filter((b) => usualIds[b.id]);
    // ── 前回の続き ──
    // 「昨日」ではなく自分の直近の入力日を見る（休業日・欠勤明けでも空振りしない）。
    // 今日ぶんは対象にしない（同じ内容をもう一度記録してしまうのを防ぐ）。
    const prevAll = f.memberId ? (data.koteiRecords || []).filter((r) => r.memberId === f.memberId && (r.date || "") < (f.date || today())) : [];
    const prevDate = prevAll.reduce((a, r) => ((r.date || "") > a ? (r.date || "") : a), "");
    const prevGroups = (prevDate ? koteiEntryGroups(prevAll.filter((r) => r.date === prevDate)) : [])
      .filter((g) => teamParts.some((p) => p.id === g.partId)); // 進行中の品番だけ（完了した品番は出さない）
    // 品番・パーツ・工程チェックだけを前回のまま戻す。枚数は今日ぶんを入れてもらうので空のまま。
    const applyPrev = (g) => {
      const steps = koteiSheetSteps(data.koteiSheets, g.partId);
      const partOf = koteiStepPartMap(steps);
      const inEntry = (pn) => g.parts.indexOf(pn || "") >= 0;
      const recorded = {};
      g.recs.forEach((r) => { recorded[r.stepId] = true; });
      const off = {};
      steps.forEach((b) => { if (inEntry(partOf[b.id]) && !recorded[b.id]) off[b.id] = true; });
      const open = {};
      koteiStepGroups(steps).forEach((grp, gi) => { if (inEntry(grp.part === "—" ? "" : grp.part)) open["g" + gi] = true; });
      setMF({ partId: g.partId });
      set({ kEntryQty: {}, kEntryOff: off, kEntryOpen: open });
    };
    // 前回の1回ぶんを表すチップ（品番＋パーツ／工程数／前回の枚数）
    const prevChip = (g) => {
      const part = data.parts.find((p) => p.id === g.partId);
      const steps = koteiSheetSteps(data.koteiSheets, g.partId);
      const partOf = koteiStepPartMap(steps);
      const total = steps.filter((b) => g.parts.indexOf(partOf[b.id] || "") >= 0).length;
      const n = g.recs.length;
      return React.createElement("button", {
        key: g.key, onClick: () => applyPrev(g),
        style: { textAlign: "left", background: "var(--iquta-bg)", border: "1px solid var(--line)", borderRadius: 10, padding: "8px 14px", minHeight: 52, cursor: "pointer", flex: "1 1 auto", minWidth: 0 }
      },
        React.createElement("div", { style: { fontSize: 13, fontWeight: 700, color: "var(--iquta)" } }, (part ? part.partNo : "?") + (g.partLabel ? "　" + g.partLabel : "")),
        React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginTop: 2 } },
          ((total > 0 && n < total) ? n + "/" + total + "工程" : n + "工程") + " ・ " + (g.sameQty != null ? "前回" + g.sameQty + "枚" : "前回のべ" + g.totalQty + "枚"))
      );
    };
    const toggleOpen = (key) => set({ kEntryOpen: Object.assign({}, ui.kEntryOpen, { [key]: !ui.kEntryOpen[key] }) });
    // 工程1行（チェック＋番号＋作業内容＋秒/枚）。行のどこをタップしても切り替わる（iPad想定・行高52px）
    const stepRow = (s) => {
      const on = isOn(s.id);
      return React.createElement("div", {
        key: s.id, role: "button", "aria-pressed": on, onClick: () => toggleStep(s.id),
        style: { display: "flex", alignItems: "center", gap: 10, minHeight: 52, padding: "6px 10px", marginBottom: 6, borderRadius: 10, cursor: "pointer", boxSizing: "border-box", WebkitTapHighlightColor: "transparent", background: on ? "#fff" : "#eceae4", border: "1px solid " + (on ? "var(--line)" : "transparent") }
      },
        React.createElement("input", { type: "checkbox", checked: on, readOnly: true, tabIndex: -1, style: { width: 22, height: 22, flex: "none", accentColor: "var(--iquta)", pointerEvents: "none", margin: 0 } }),
        React.createElement("div", { style: { width: 22, textAlign: "center", fontSize: 12, fontWeight: 600, color: "var(--faint)", flex: "none", fontVariantNumeric: "tabular-nums" } }, stepNo[s.id]),
        React.createElement("div", { style: { flex: 1, minWidth: 0 } },
          React.createElement("div", { style: { fontSize: 14, color: on ? "var(--ink)" : "var(--faint)", textDecoration: on ? "none" : "line-through", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, s.act || "（無題の工程）"),
          React.createElement("div", { style: { fontSize: 10, color: "var(--faint)" } }, (s.part ? s.part + "　" : "") + fmtKoteiTime(parseKoteiTime(s.time)) + "／枚")
        ),
        // 枚数はまとめ入力で入るが、その工程だけ枚数が違う日はここで直せる（記録を分けなくてよい）
        // 枚数欄のタップで行のチェックが切り替わらないよう、ここでイベントを止める
        React.createElement("div", { style: { flex: "none" }, onClick: (e) => e.stopPropagation() },
          React.createElement("input", {
            type: "number", min: "1", placeholder: "枚", disabled: !on, value: qtyStrOf(s.id),
            onChange: (e) => setKQ({ [s.id]: e.target.value }),
            style: { width: 64, textAlign: "center", border: "1px solid var(--line)", borderRadius: 8, padding: "0 4px", minHeight: 40, fontSize: 16, fontWeight: 700, boxSizing: "border-box", background: on ? "var(--paper)" : "transparent", color: on ? "var(--iquta)" : "var(--faint)", opacity: on ? 1 : 0.4 }
          })
        )
      );
    };
    // パーツごとの見出し（担当カウンタ＋全部外す/全部チェック）
    const kCheckHead = (steps) => {
      const on = steps.filter((x) => isOn(x.id)).length;
      return React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, margin: "2px 0 8px", flexWrap: "wrap" } },
        React.createElement("span", { style: { fontSize: 12, fontWeight: 700, color: on === 0 ? "var(--aka)" : "var(--iquta)" } }, on + " / 全" + steps.length + " 工程を担当"),
        React.createElement("button", { style: { border: "1px solid var(--line)", background: "#fff", color: "var(--soft)", fontSize: 12, fontWeight: 700, borderRadius: 8, padding: "0 14px", minHeight: 44, cursor: "pointer" }, onClick: () => setGroupOn(steps, on === 0) }, on > 0 ? "全部外す" : "全部チェック")
      );
    };
    // まとめ入力。チェックした全工程に同じ枚数を入れ、違う工程だけ行の欄で直す
    const kQtyRow = (steps) => {
      const anyOn = steps.some((x) => isOn(x.id));
      return React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6, marginBottom: 8, opacity: anyOn ? 1 : 0.4 } },
        React.createElement("span", { style: { fontSize: 11, color: "var(--soft)" } }, "チェックした工程にまとめて"),
        React.createElement("input", { style: { width: 72, textAlign: "center", border: "1px solid var(--line)", borderRadius: 8, padding: "0 4px", minHeight: 44, fontSize: 16, background: "#fff", color: "var(--iquta)", fontWeight: 700, boxSizing: "border-box" }, type: "number", min: "1", placeholder: "枚", disabled: !anyOn, value: groupQtyStr(steps), onChange: (e) => setGroupQty(steps, e.target.value) }),
        React.createElement("span", { style: { fontSize: 11, color: "var(--soft)" } }, "枚")
      );
    };
    const hasQty = Object.keys(ui.kEntryQty || {}).some((id) => parseFloat((ui.kEntryQty || {})[id]) > 0);
    // 作業時間は必須項目。時間を入れるまで枚数入力を出さず（忘れ防止の導線）、記録するも時間必須。
    // ただし同じ日・同じ品番で時間を記録済みなら必須を解く。同じパーツの中で工程ごとに枚数が
    // 違う日は記録を分ける運用のため、2回目に時間を入れ直させると時間が二重に積まれてしまう。
    const hoursEntered = !!(f.hours && parseFloat(f.hours) > 0);
    const doneHours = data.records.reduce((a, r) => a + ((r.memberId === f.memberId && r.partId === f.partId && r.date === f.date) ? (r.hours || 0) : 0), 0);
    const hoursOk = hoursEntered || doneHours > 0;
    // 1日の上限：この人・この日のすでに記録済みの合計に、今回の時間を足して上限以上なら記録させない
    const dayDoneHours = dayHoursOf(data.records, f.memberId, f.date);
    const hoursOver = hoursEntered && dayHoursBlocked(dayDoneHours, parseFloat(f.hours));
    // 枚数を入れたのにチェック0件／枚数が1未満のパーツがあれば、記録するを止めて赤で知らせる。
    // 枚数を1つも入れていない日は従来どおり「時間だけの記録」として保存できる（既存の導線を変えない）。
    const kWarn = (function () {
      for (let i = 0; i < kGroups.length; i++) {
        const g = kGroups[i];
        const qs = g.steps.map((x) => qtyStrOf(x.id)).filter((v) => v !== "");
        if (qs.length === 0) continue;
        if (!qs.some((v) => parseFloat(v) >= 1)) return g.part + "の枚数は1枚以上を入れてください";
        if (pickedOf(g.steps).length === 0) return g.part + "は担当した工程にチェックを入れてください";
      }
      return "";
    })();
    // サマリー: ◯工程 × ◯枚（＝Σ(チェック工程の秒)×枚数÷60 分ぶんの生産価値）
    const kPicked = pickedOf(selSteps);
    const kQtyVals = [];
    kPicked.forEach((x) => { const q = qtyOf(x.id); if (kQtyVals.indexOf(q) < 0) kQtyVals.push(q); });
    const kMinutes = Math.round(kPicked.reduce((a, x) => a + parseKoteiTime(x.time) * qtyOf(x.id), 0) / 60);
    // 枚数がいくつかに分かれている日は「3工程 × 10枚 ＋ 2工程 × 5枚」と並べる。
    // 種類が多すぎて読めなくなるときだけ、のべ枚数にまとめる。
    const kSummary = kPicked.length === 0 ? ""
      : (kQtyVals.length <= 3
          ? kQtyVals.map((q) => kPicked.filter((x) => qtyOf(x.id) === q).length + "工程 × " + q + "枚").join(" ＋ ")
          : kPicked.length + "工程 ・のべ" + kPicked.reduce((a, x) => a + qtyOf(x.id), 0) + "枚")
        + " を記録します（計 約" + kMinutes + "分ぶんの生産価値）";
    const ready = f.memberId && f.partId && hoursOk && !hoursOver && !kWarn && (hoursEntered || kPicked.length > 0);

    // 本日・本人の記録
    const myRecs = f.memberId ? data.records.filter((r) => r.memberId === f.memberId && r.date === f.date) : [];
    const myKotei = f.memberId ? (data.koteiRecords || []).filter((r) => r.memberId === f.memberId && r.date === f.date) : [];
    const dayHours = myRecs.reduce((a, r) => a + (r.hours || 0), 0);
    const dayValue = myKotei.reduce((a, r) => a + koteiValue(r, data.parts), 0);
    // 1時間あたり = 生産価値 ÷ 工程表がある品番の時間（生産価値が付かない時間は分母に入れない）
    const hasSheetMap = {};
    (data.koteiSheets || []).forEach((s) => { hasSheetMap[s.partId] = true; });
    const daySheetHours = myRecs.reduce((a, r) => a + (hasSheetMap[r.partId] ? Math.max(0, (r.hours || 0) - (r.otherHours || 0)) : 0), 0);
    const dayRate = daySheetHours > 0 ? dayValue / daySheetHours : 0;
    const dayOther = myRecs.reduce((a, r) => a + (r.otherHours || 0), 0); // 工程外（芯貼り・裁断・サポート等）の内数
    const myMemberName = (data.members.find((m) => m.id === f.memberId) || {}).name || "";

    // ── 前向きになれる一言（表示のみ）──
    // 優先: 週ベスト → 昨日超え → 日替わりの励まし（日付×人で固定なので、その日は同じ言葉が出続ける）
    const rateOn = (ds) => {
      const v = (data.koteiRecords || []).reduce((a, r) => a + (r.memberId === f.memberId && r.date === ds ? koteiValue(r, data.parts) : 0), 0);
      const h = data.records.reduce((a, r) => a + (r.memberId === f.memberId && r.date === ds && hasSheetMap[r.partId] ? Math.max(0, (r.hours || 0) - (r.otherHours || 0)) : 0), 0);
      return (h > 0 && v > 0) ? v / h : 0;
    };
    const dsAt = (off) => addDaysStr(f.date || today(), -off); // 選んでいる日からoff日前
    // 大事にする順: 無理をなくす → 効率の伸びを認める → 無理なく・無駄なく・効率よくの日替わり
    const cheer = (() => {
      if (dayValue <= 0) return "";
      if (dayHours >= 8) return "今日は十分がんばりました。無理は禁物です";
      const prevRates = [1, 2, 3, 4, 5, 6].map((o) => rateOn(dsAt(o)));
      const prevBest = Math.max.apply(null, prevRates.concat([0]));
      if (dayRate > 0 && prevBest > 0 && dayRate > prevBest) return "この1週間でいちばん効率よく動けています";
      if (dayRate > 0 && prevRates[0] > 0 && dayRate > prevRates[0]) return "昨日より効率よく動けています";
      const msgs = [
        "無理なく、無駄なく、その調子",
        "焦らず確実に。それがいちばん速い",
        "急がば回れ。段取りが効率をつくります",
        "いいペース。休憩も仕事のうち",
        "小さな無駄とりが、大きな効率になります",
        "今日の積み重ねが、明日の段取りを楽にします",
        "動きやすい工夫をひとつ。明日がもう一歩楽になります",
      ];
      const s = (f.date || today()) + f.memberId;
      let seed = 0;
      for (let i = 0; i < s.length; i++) seed = (seed + s.charCodeAt(i)) % 997;
      return msgs[seed % msgs.length];
    })();

    return React.createElement(Shell, null,
      // ヘッダーの「記録」は最下部の記録するボタンと同じsaveEntryを呼ぶ（入口2つ・処理1つ）
      React.createElement(Header, { title: ui.selectedTeam + "　作業記録", back: () => set({ screen: "home", alarmNotice: null }), actions: [{ label: "記録", onClick: saveEntry, primary: true, disabled: !ready }] }),
      React.createElement(Body, null,
        data.members.length === 0
          ? React.createElement("div", { style: Object.assign({}, st.card, { textAlign: "center", color: "#aaa", padding: 24 }) }, "メンバーが登録されていません。", React.createElement("br"), "ホーム→メンバー管理から登録してください。")
          : React.createElement("div", null,
              React.createElement("div", { style: st.card },
                React.createElement(FormRow, { label: "日付" }, React.createElement("input", { style: st.input, type: "date", value: f.date, onChange: (e) => setMF({ date: e.target.value }) })),
                React.createElement(FormRow, { label: "自分の名前" }, React.createElement("select", { style: st.input, value: f.memberId, onChange: (e) => setMF({ memberId: e.target.value }) },
                  React.createElement("option", { value: "" }, "選択してください"),
                  data.members.map((m) => React.createElement("option", { key: m.id, value: m.id }, m.name))
                ))
              ),

              prevGroups.length > 0 && React.createElement("div", { style: st.card },
                React.createElement("div", { style: { fontSize: 13, fontWeight: 700, color: "var(--iquta)" } }, "前回の続き"),
                React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", margin: "4px 0 10px", lineHeight: 1.6 } }, fmt(prevDate) + "に記録したぶんです。押すと品番と工程のチェックがそのまま入ります（枚数は今日のぶんを入れてください）"),
                React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 8 } }, prevGroups.map(prevChip))
              ),

              React.createElement("div", { style: st.card },
                React.createElement(FormRow, { label: "品番を選ぶ" },
                  teamParts.length === 0
                    ? React.createElement("div", { style: { color: "#bbb", fontSize: 13, padding: "8px 0" } }, "進行中の品番がありません")
                    : React.createElement("select", { style: st.input, value: f.partId, onChange: (e) => { setMF({ partId: e.target.value }); set({ kEntryQty: {}, kEntryOff: {} }); } },
                        React.createElement("option", { value: "" }, "選択してください"),
                        teamParts.map((p) => React.createElement("option", { key: p.id, value: p.id }, p.partNo + (p.partName ? " (" + p.partName + ")" : "")))
                      )
                ),
                f.partId && React.createElement(FormRow, { label: doneHours > 0 ? "作業時間（h）" : "作業時間（h）＊必須" }, React.createElement("input", { style: st.input, type: "number", placeholder: doneHours > 0 ? "追加の時間があれば" : "例: 3.5", min: "0", max: String(DAY_HOURS_LIMIT - 0.5), step: "0.5", value: f.hours, onChange: (e) => setMF({ hours: e.target.value }) })),
                f.partId && hoursOver && React.createElement("div", { style: { background: "#fdf6f6", border: "1px solid #f0dbdb", borderRadius: 10, padding: "10px 12px", margin: "-4px 0 10px", fontSize: 13, fontWeight: 600, color: "var(--aka)", lineHeight: 1.6 } }, "1日の合計が" + DAY_HOURS_LIMIT + "時間以上になるため記録できません" + (dayDoneHours > 0 ? "（この日はすでに " + (Math.round(dayDoneHours * 10) / 10) + "時間 記録済み）" : "") + "。時間を確かめてください"),
                // 枚数が違う工程を続けて記録するときは、時間は空欄のまま。入れると同じ時間がもう一度積まれる
                f.partId && doneHours > 0 && React.createElement("div", { style: { fontSize: 12, color: "var(--iquta)", background: "var(--iquta-bg)", borderRadius: 8, padding: "8px 12px", margin: "-4px 0 10px", lineHeight: 1.6 } }, "この品番の時間は今日すでに " + (Math.round(doneHours * 10) / 10) + "時間 記録済みです。枚数だけ足すときは空欄のままで記録できます"),
                // 工程外の作業（芯貼り・裁断・サポートなど）は内数で申告 → 1時間あたりの分母から除外される
                f.partId && React.createElement("div", { style: { margin: "2px 0 10px" } },
                  React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--ink)", cursor: "pointer" } },
                    React.createElement("input", { type: "checkbox", checked: !!f.otherOn, onChange: (e) => setMF({ otherOn: e.target.checked, other: e.target.checked ? (f.other || "") : "" }) }),
                    "工程以外の作業があった（芯貼り・裁断・サポートなど）"
                  ),
                  f.otherOn && React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginTop: 8, paddingLeft: 26 } },
                    React.createElement("span", { style: { fontSize: 13, color: "var(--soft)" } }, parseFloat(f.hours) > 0 ? parseFloat(f.hours) + "時間のうち" : "作業時間のうち"),
                    React.createElement("input", { style: Object.assign({}, st.input, { width: 90 }), type: "number", min: "0", step: "0.5", placeholder: "例: 1", value: f.other || "", onChange: (e) => setMF({ other: e.target.value }) }),
                    React.createElement("span", { style: { fontSize: 13, color: "var(--soft)" } }, "時間")
                  )
                ),
                // 作業時間を入れるまで工程枚数の入力は出さない（必須項目の入力忘れ防止・案内文は出さない）
                f.partId && selSheet && hoursOk && React.createElement("div", null,
                  usualSteps.length > 0 && React.createElement("div", { style: { background: "var(--iquta-bg)", borderRadius: 10, padding: "10px 12px", marginBottom: 10, border: "1px solid var(--line)" } },
                    React.createElement("div", { style: { fontSize: 12, color: "var(--iquta)", fontWeight: 700, marginBottom: 8 } }, "最近やった工程"),
                    // パーツごとに区切る：作業はパーツ単位で進む＝同パーツは同枚数・パーツが違えば枚数が変わることが
                    // 多いため、まとめ入力（既存setGroupQty流用）もパーツ単位に付ける。一括後の個別上書きは従来どおり。
                    (function () {
                      const partOf = {}; let curP = "—";
                      selSteps.forEach((b) => { if (b.part) curP = b.part; partOf[b.id] = curP; });
                      const ugs = []; const ugIdx = {};
                      usualSteps.forEach((s) => { const pn = partOf[s.id] || "—"; if (!(pn in ugIdx)) { ugIdx[pn] = ugs.length; ugs.push({ part: pn, steps: [] }); } ugs[ugIdx[pn]].steps.push(s); });
                      return ugs.map((g, gi) => React.createElement("div", { key: gi, style: gi > 0 ? { borderTop: "1px solid var(--line)", paddingTop: 8, marginTop: 4 } : null },
                        React.createElement("div", { style: { fontSize: 12, fontWeight: 700, color: "var(--iquta)", marginBottom: 6 } }, g.part + "（" + g.steps.length + "工程）"),
                        kCheckHead(g.steps),
                        kQtyRow(g.steps),
                        g.steps.map((s) => stepRow(s))
                      ));
                    })()
                  ),
                  React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", margin: "4px 0 8px" } }, "すべての工程（パーツ名をタップで開く）"),
                  kGroups.length === 0 && React.createElement("div", { style: { color: "#bbb", fontSize: 13 } }, "この品番の工程表に工程がありません"),
                  kGroups.map((grp, gi) => {
                    const gkey = "g" + gi;
                    const gopen = !!ui.kEntryOpen[gkey];
                    const gfilled = pickedOf(grp.steps).length;
                    return React.createElement("div", { key: gi, style: { background: "#f5f4f0", borderRadius: 10, marginBottom: 8, overflow: "hidden" } },
                      React.createElement("button", { style: { width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "12px", background: "none", border: "none", cursor: "pointer" }, onClick: () => toggleOpen(gkey) },
                        React.createElement("span", { style: { fontSize: 13, fontWeight: 700, color: "var(--iquta)" } }, grp.part + "（" + grp.steps.length + "工程）"),
                        React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
                          gfilled > 0 && React.createElement("span", { style: { fontSize: 11, color: "var(--iquta)", fontWeight: 700, background: "var(--iquta-bg)", borderRadius: 10, padding: "2px 8px" } }, gfilled + "件入力済"),
                          React.createElement("span", { style: { color: "#999", fontSize: 13 } }, gopen ? "▼" : "▶")
                        )
                      ),
                      gopen && React.createElement("div", { style: { padding: "0 12px 10px" } },
                        kCheckHead(grp.steps),
                        kQtyRow(grp.steps),
                        grp.steps.map((s) => stepRow(s))
                      )
                    );
                  })
                ),
                f.partId && !selSheet && React.createElement("div", { style: { fontSize: 11, color: "#bbb", margin: "4px 0 8px" } }, "この品番は工程表がないため、時間のみ記録します"),
                f.partId && selSheet && hoursOk && kWarn && React.createElement("div", { style: { background: "#fdf6f6", border: "1px solid #f0dbdb", borderRadius: 10, padding: "10px 12px", margin: "4px 0 8px", fontSize: 13, fontWeight: 600, color: "var(--aka)" } }, kWarn),
                f.partId && selSheet && hoursOk && !kWarn && kSummary && React.createElement("div", { style: { background: "var(--iquta-bg)", borderRadius: 10, padding: "10px 12px", margin: "4px 0 8px", fontSize: 13, fontWeight: 700, color: "var(--iquta)" } }, kSummary),
                f.partId && React.createElement("button", { style: Object.assign({}, st.primaryBtn, { opacity: ready ? 1 : 0.35 }), disabled: !ready, onClick: saveEntry }, "記録する")
              )
            ),

        // 名前を選んだら常に表示（記録0でも昨日までの1週間が見え、"昨日の自分"を意識してから仕事に入れる）
        f.memberId && React.createElement("div", null,
          // ── 作業記録ヒーロー（iqutaモック）: 今日の生産価値を青の大きな数字で主役に ──
          React.createElement("div", { id: "entry-hero", style: { textAlign: "center", padding: "24px 8px 4px", scrollMarginTop: 64 } },
            myMemberName && React.createElement("div", { style: { fontSize: 13, color: "var(--soft)", letterSpacing: ".04em" } }, myMemberName + "さん"),
            React.createElement("div", { style: { fontSize: 10, color: "var(--faint)", letterSpacing: ".2em", marginTop: 14 } }, "今日の1時間あたり"),
            React.createElement("div", { style: { fontSize: 46, fontWeight: 800, color: "var(--iquta)", letterSpacing: "-.02em", lineHeight: 1.05, marginTop: 4, fontVariantNumeric: "tabular-nums" } }, React.createElement(CountUpYen, { value: dayRate })),
            // 1日の合計も準主役として大きめに（主役の1時間あたりの下に並べる）
            React.createElement("div", { style: { marginTop: 12, display: "flex", alignItems: "baseline", justifyContent: "center", gap: 8 } },
              React.createElement("span", { style: { fontSize: 10, color: "var(--faint)", letterSpacing: ".14em" } }, "今日の生産価値"),
              React.createElement("span", { style: { fontSize: 25, fontWeight: 800, color: "var(--iquta)", letterSpacing: "-.01em", fontVariantNumeric: "tabular-nums" } }, React.createElement(CountUpYen, { value: dayValue }))
            ),
            React.createElement("div", { style: { fontSize: 13, color: "var(--soft)", marginTop: 8, letterSpacing: ".02em" } }, myKotei.reduce(function (a, r) { return a + (r.qty || 0); }, 0) + "枚 ・ " + dayHours.toFixed(1) + "時間" + (dayOther > 0 ? "（うち工程外 " + dayOther.toFixed(1) + "h）" : "")),
            cheer && React.createElement("div", { style: { display: "inline-block", marginTop: 14, fontSize: 13, fontWeight: 700, color: "var(--iquta)", background: "var(--iquta-bg)", borderRadius: 20, padding: "7px 16px", letterSpacing: ".03em" } }, cheer),
            // 途中アラーム: 保存した記録で新しい段階に達したときの1行（一言の下に出し、一言は邪魔しない）
            ui.alarmNotice && React.createElement("div", { role: "status", style: { marginTop: 12, fontSize: 13, lineHeight: 1.7, color: "var(--ink)", background: "#fff", border: "1px solid var(--line)", borderRadius: 10, padding: "10px 14px", textAlign: "left" } },
              ui.alarmNotice.partNo + " は、想定時間の" + ui.alarmNotice.level + "%に達しました（実績" + fmtAlarmH(ui.alarmNotice.hours) + "／想定" + fmtAlarmH(ui.alarmNotice.expectedHours) + "）。リーダーが進み具合を確認します。")
          ),
          // ── 襞グラフ（直近1週間・1時間あたり/金額/枚数トグル）──
          (function () {
            const mode = ui.heroMode === "qty" ? "qty" : ui.heroMode === "yen" ? "yen" : "rate";
            const week = [];
            for (let i = 6; i >= 0; i--) {
              const ds = addDaysStr(f.date || today(), -i); // 選んでいる日が右端（i=0）になる
              const d = new Date(ds + "T00:00:00"); // 曜日の表示用（dsと同じ日）
              const recs = (data.koteiRecords || []).filter(function (r) { return r.memberId === f.memberId && r.date === ds; });
              const yenSum = recs.reduce(function (a, r) { return a + koteiValue(r, data.parts); }, 0);
              const hSum = data.records.reduce(function (a, r) { return a + (r.memberId === f.memberId && r.date === ds && hasSheetMap[r.partId] ? Math.max(0, (r.hours || 0) - (r.otherHours || 0)) : 0); }, 0);
              week.push({ ds: ds, label: i === 0 ? (ds === today() ? "今日" : ds.slice(5).replace("-", "/")) : "日月火水木金土"[d.getDay()],
                yen: yenSum,
                // 時間だけで工程枚数が入っていない日は1時間あたりの計算対象外（0本にする）
                rate: (hSum > 0 && yenSum > 0) ? yenSum / hSum : 0,
                qty: recs.reduce(function (a, r) { return a + (r.qty || 0); }, 0) });
            }
            const val = function (w) { return mode === "yen" ? w.yen : mode === "qty" ? w.qty : w.rate; };
            const maxV = Math.max.apply(null, week.map(val).concat([1]));
            const togBtn = function (on) { return { border: "none", background: on ? "#fff" : "none", color: on ? "var(--iquta)" : "var(--soft)", fontSize: 12, fontWeight: 700, padding: "5px 10px", borderRadius: 7, cursor: "pointer", boxShadow: on ? "0 1px 3px rgba(43,92,230,.12)" : "none", whiteSpace: "nowrap" }; };
            return React.createElement("div", { style: { padding: "8px 4px 6px", marginBottom: 10 } },
              React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14, gap: 8, flexWrap: "wrap" } },
                React.createElement("div", { style: { fontSize: 10, color: "var(--faint)", letterSpacing: ".2em" } }, "直近1週間"),
                React.createElement("div", { style: { display: "inline-flex", background: "var(--iquta-bg)", borderRadius: 9, padding: 2 } },
                  React.createElement("button", { style: togBtn(mode === "rate"), onClick: function () { set({ heroMode: "rate" }); } }, "1時間あたり"),
                  React.createElement("button", { style: togBtn(mode === "yen"), onClick: function () { set({ heroMode: "yen" }); } }, "金額"),
                  React.createElement("button", { style: togBtn(mode === "qty"), onClick: function () { set({ heroMode: "qty" }); } }, "枚数")
                )
              ),
              React.createElement("div", { style: { display: "flex", alignItems: "flex-end", gap: 6, height: 116 } },
                week.map(function (w, i) {
                  const v = val(w);
                  const isToday = i === 6;
                  const h = Math.max(2, Math.round(92 * v / maxV));
                  const vLabel = mode !== "qty" ? (v >= 1000 ? "¥" + (Math.round(v / 100) / 10) + "k" : (v ? "¥" + Math.round(v) : "")) : (v || "");
                  return React.createElement("div", { key: w.ds, style: { flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" } },
                    React.createElement("div", { style: { fontSize: 9, color: isToday ? "var(--iquta)" : "var(--faint)", fontWeight: isToday ? 700 : 400, marginBottom: 4, whiteSpace: "nowrap" } }, vLabel),
                    React.createElement("div", { style: { width: "100%", maxWidth: 15, height: h, borderRadius: "4px 4px 0 0", background: isToday ? "linear-gradient(180deg,#4f7ef0,var(--iquta))" : "#dbe4fb" } }),
                    React.createElement("div", { style: { fontSize: 11, color: isToday ? "var(--iquta)" : "var(--faint)", fontWeight: isToday ? 700 : 400, marginTop: 8 } }, w.label)
                  );
                })
              )
            );
          })(),
          myRecs.length > 0 && React.createElement("div", null,
            React.createElement("div", { style: { fontSize: 10, color: "var(--faint)", letterSpacing: ".14em", marginBottom: 6, fontWeight: 600 } }, "時間"),
            myRecs.map((r) => { const part = data.parts.find((x) => x.id === r.partId); return React.createElement("div", { key: r.id, style: st.recRow }, React.createElement("span", { style: { fontSize: 13, fontWeight: 700, flex: 1 } }, part ? part.partNo : "?"), React.createElement("span", { style: { fontSize: 13, color: "#555" } }, r.hours + "h"), React.createElement("button", { style: st.deleteBtn, onClick: () => deleteRecord(r.id) }, "✕")); })
          ),
          myKotei.length > 0 && React.createElement("div", { style: { marginTop: 10 } },
            React.createElement("div", { style: { fontSize: 10, color: "var(--faint)", letterSpacing: ".14em", marginBottom: 6, fontWeight: 600 } }, "生産価値"),
            // 記録した1回ぶんを1行にまとめる（枚数を直すときも、その1回ぶんをまとめて直せる）
            koteiEntryGroups(myKotei).map((g) => {
              const part = data.parts.find((p) => p.id === g.partId);
              const gOpen = !!(ui.kFixOpen || {})[g.key];
              const gVal = g.recs.reduce((a, r) => a + koteiValue(r, data.parts), 0);
              const gTitle = (part ? part.partNo : "?") + (g.partLabel ? "　" + g.partLabel : "");
              return React.createElement("div", { key: g.key, style: Object.assign({}, st.recRow, { flexDirection: "column", alignItems: "stretch", gap: 0 }) },
                React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10 } },
                  React.createElement("button", { style: { flex: 1, minWidth: 0, textAlign: "left", background: "none", border: "none", padding: 0, minHeight: 44, cursor: "pointer" }, onClick: () => set({ kFixOpen: Object.assign({}, ui.kFixOpen, { [g.key]: !gOpen }) }) },
                    React.createElement("div", { style: { fontSize: 13, fontWeight: 700, color: "var(--ink)" } }, gTitle),
                    React.createElement("div", { style: { fontSize: 12, color: "#777" } }, g.recs.length + "工程 ・ " + (g.sameQty != null ? g.sameQty + "枚" : "工程ごとに異なる") + "　" + (gOpen ? "▼" : "▶"))
                  ),
                  React.createElement("div", { style: { fontSize: 14, fontWeight: 700, color: "var(--iquta)", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" } }, "¥" + Math.round(gVal).toLocaleString()),
                  React.createElement("button", {
                    style: Object.assign({}, st.ghostBtn, { minHeight: 44, whiteSpace: "nowrap" }),
                    onClick: () => set({ kFixDlg: { ids: g.recs.map((r) => r.id), title: gTitle, sub: g.recs.length + "工程 ・ " + (g.sameQty != null ? "現在 " + g.sameQty + "枚" : "枚数は工程ごとに異なります"), qty: g.sameQty != null ? "" + g.sameQty : "" }, kFixProg: null })
                  }, "枚数修正")
                ),
                // 開くと工程ごと。1件だけ直したいときと、消したいときはこちら
                gOpen && React.createElement("div", { style: { marginTop: 8, borderTop: "1px solid var(--line-soft)", paddingTop: 8 } },
                  g.recs.map((r) => React.createElement("div", { key: r.id, style: { display: "flex", alignItems: "center", gap: 8, minHeight: 44 } },
                    React.createElement("div", { style: { flex: 1, minWidth: 0 } },
                      React.createElement("div", { style: { fontSize: 12, color: "#555", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, (r.stepAct || "（無題の工程）")),
                      React.createElement("div", { style: { fontSize: 11, color: "var(--faint)" } }, "×" + r.qty + "枚 ・ ¥" + Math.round(koteiValue(r, data.parts)).toLocaleString())
                    ),
                    React.createElement("button", {
                      style: Object.assign({}, st.ghostBtn, { minHeight: 44, whiteSpace: "nowrap", fontSize: 11 }),
                      onClick: () => set({ kFixDlg: { ids: [r.id], title: gTitle, sub: (r.stepAct || "（無題の工程）") + " ・ 現在 " + r.qty + "枚", qty: "" + r.qty }, kFixProg: null })
                    }, "この工程だけ修正"),
                    React.createElement("button", { style: st.deleteBtn, onClick: () => deleteKoteiRecord(r.id) }, "✕")
                  ))
                )
              );
            })
          )
        )
      ),
      // 枚数の修正。直せるのは枚数だけ（工程・日付を間違えたときは従来どおり消して入れ直す）
      // 二重登録の確認。同じ品番に同じ時間がすでにあるときだけ出る
      ui.dupAsk && (function () {
        const h = parseFloat(f.hours);
        const part = data.parts.find((p) => p.id === f.partId);
        const close = () => set({ dupAsk: false });
        // 1日の上限に引っかかる場合は「追加で記録する」を出さない（押しても保存されないため）
        const canAdd = hoursEntered && !hoursOver;
        const btnBase = { width: "100%", minHeight: 50, marginTop: 10, fontSize: 15 };
        return React.createElement("div", {
          style: { position: "fixed", inset: 0, background: "rgba(28,35,51,.4)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 },
          onClick: (e) => { if (e.target === e.currentTarget) close(); },
        },
          React.createElement("div", { style: { background: "#fff", borderRadius: 14, width: "100%", maxWidth: 420, padding: 20, boxSizing: "border-box" } },
            React.createElement("div", { style: { fontSize: 17, fontWeight: 700, color: "var(--aka)" } }, "二重登録ではありませんか？"),
            React.createElement("div", { style: { fontSize: 13, color: "var(--ink)", fontWeight: 700, marginTop: 10 } }, part ? part.partNo + (part.partName ? "　" + part.partName : "") : ""),
            React.createElement("div", { style: { background: "#fdf6f6", border: "1px solid #f0dbdb", borderRadius: 8, padding: "10px 12px", fontSize: 13, lineHeight: 1.7, color: "var(--ink)", marginTop: 10 } },
              "この品番には、この日すでに ", React.createElement("b", null, h + "時間"), " が記録されています。",
              React.createElement("br"),
              "もう一度記録すると、この品番の合計は ", React.createElement("b", { style: { color: "var(--aka)" } }, (Math.round((doneHours + h) * 100) / 100) + "時間"), " になります。"
            ),
            // 工程の枚数を入れているとき：時間を足さずに枚数だけ記録できる（二重登録のいちばん多い原因への近道）
            kPicked.length > 0 && !kWarn && React.createElement("button", { style: Object.assign({}, st.primaryBtn, btnBase), onClick: () => saveEntry("noHours") }, "時間は足さず、枚数だけ記録"),
            React.createElement("button", { style: Object.assign({}, st.ghostBtn, btnBase), onClick: close }, "やめる（入力に戻る）"),
            canAdd && React.createElement("button", { style: Object.assign({}, st.ghostBtn, btnBase, { color: "var(--aka)" }), onClick: () => saveEntry("force") }, "追加で " + h + "時間 を記録する")
          )
        );
      })(),
      ui.kFixDlg && (function () {
        const d = ui.kFixDlg;
        const prog = ui.kFixProg;
        const q = parseFloat(d.qty);
        const busy = !!(prog && !prog.err && prog.done < prog.total);
        const canFix = q >= 1 && !busy;
        return React.createElement("div", {
          style: { position: "fixed", inset: 0, background: "rgba(28,35,51,.4)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 },
          onClick: (e) => { if (e.target === e.currentTarget && !busy) set({ kFixDlg: null, kFixProg: null }); },
        },
          React.createElement("div", { style: { background: "#fff", borderRadius: 14, width: "100%", maxWidth: 420, padding: 20, boxSizing: "border-box" } },
            React.createElement("div", { style: { fontSize: 17, fontWeight: 700 } }, "枚数の修正"),
            React.createElement("div", { style: { fontSize: 13, color: "var(--ink)", fontWeight: 700, marginTop: 10 } }, d.title),
            React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginTop: 2 } }, d.sub),
            React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, margin: "14px 0 10px" } },
              React.createElement("span", { style: { fontSize: 13, color: "var(--soft)" } }, "新しい枚数"),
              React.createElement("input", { style: Object.assign({}, st.input, { width: 100, textAlign: "center", fontWeight: 700, color: "var(--iquta)", height: 46 }), type: "number", min: "1", placeholder: "枚", value: d.qty, disabled: busy, onChange: (e) => set({ kFixDlg: Object.assign({}, d, { qty: e.target.value }) }) }),
              React.createElement("span", { style: { fontSize: 13, color: "var(--soft)" } }, "枚")
            ),
            React.createElement("div", { style: { background: "var(--iquta-bg)", borderRadius: 8, padding: "10px 12px", fontSize: 13, lineHeight: 1.7, color: "var(--ink)" } },
              q >= 1
                ? [
                    (d.ids.length > 1 ? "この" + d.ids.length + "工程すべての枚数を " : "この工程の枚数を "),
                    React.createElement("b", { key: "q", style: { color: "var(--iquta)", fontSize: 15 } }, q + "枚"),
                    " に変えます",
                  ]
                : "1枚以上の枚数を入れてください"),
            prog && !prog.err && React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginTop: 10 } }, "修正中… " + prog.done + "/" + prog.total),
            prog && prog.err && React.createElement("div", { style: { background: "#fdf6f6", border: "1px solid #f0dbdb", borderRadius: 8, padding: "10px 12px", fontSize: 12, color: "var(--aka)", fontWeight: 600, marginTop: 10, lineHeight: 1.6 } }, prog.err),
            React.createElement("div", { style: { display: "flex", gap: 10, marginTop: 16 } },
              React.createElement("button", { style: Object.assign({}, st.ghostBtn, { flex: 1, minHeight: 46 }), disabled: busy, onClick: () => set({ kFixDlg: null, kFixProg: null }) }, "やめる"),
              React.createElement("button", { style: Object.assign({}, st.primaryBtn, { flex: 1, marginTop: 0, minHeight: 46, opacity: canFix ? 1 : 0.35 }), disabled: !canFix, onClick: () => fixKoteiQty(d.ids, d.qty) }, "修正する")
            )
          )
        );
      })(),
      React.createElement(SI)
    );
  }

  if (ui.screen === "value_view") {
    const inPeriod = (d) => ui.vvPeriod === "day" ? d === ui.vvDay
      : ui.vvPeriod === "range" ? ((d || "") >= ui.vvFrom && (d || "") <= ui.vvTo)
      : (d || "").slice(0, 7) === ui.vvMonth;
    const recs = data.records.filter((r) => inPeriod(r.date));
    const kers = (data.koteiRecords || []).filter((r) => inPeriod(r.date));
    const yen = (v) => "¥" + Math.round(v).toLocaleString();
    const partLabel = (id) => { const p = data.parts.find((x) => x.id === id); return p ? (p.partNo + (p.partName ? " " + p.partName : "")) : "（削除済み品番）"; };
    const memberLabel = (id) => (data.members.find((m) => m.id === id) || {}).name || "（不明）";
    const toggle = (k) => set({ vvExpanded: Object.assign({}, ui.vvExpanded, { [k]: !ui.vvExpanded[k] }) });

    let primKey, primLabel, secKey, secLabel;
    if (ui.vvAxis === "member") { primKey = (r) => r.memberId; primLabel = memberLabel; secKey = (r) => r.partId; secLabel = partLabel; }
    else if (ui.vvAxis === "date") { primKey = (r) => r.date; primLabel = (d) => d; secKey = (r) => r.memberId; secLabel = memberLabel; }
    else { primKey = (r) => r.partId; primLabel = partLabel; secKey = (r) => r.memberId; secLabel = memberLabel; }

    const prim = {};
    const ensure = (m, k) => { if (!m[k]) m[k] = { hours: 0, value: 0, sub: {} }; return m[k]; };
    const ensureSub = (p, k) => { if (!p.sub[k]) p.sub[k] = { hours: 0, value: 0 }; return p.sub[k]; };
    recs.forEach((r) => { const p = ensure(prim, primKey(r)); p.hours += (r.hours || 0); ensureSub(p, secKey(r)).hours += (r.hours || 0); });
    kers.forEach((r) => { const p = ensure(prim, primKey(r)); const v = koteiValue(r, data.parts); p.value += v; ensureSub(p, secKey(r)).value += v; });

    let primKeys = Object.keys(prim);
    if (ui.vvAxis === "date") primKeys.sort((a, b) => b.localeCompare(a));
    else primKeys.sort((a, b) => String(primLabel(a)).localeCompare(String(primLabel(b)), "ja"));

    const totHours = primKeys.reduce((a, k) => a + prim[k].hours, 0);
    const totValue = primKeys.reduce((a, k) => a + prim[k].value, 0);

    // 期間全体の日平均（記録がある日で割る。休みの日を混ぜて平均を薄めない）
    const dayTotals = {};
    kers.forEach((r) => { dayTotals[r.date] = (dayTotals[r.date] || 0) + koteiValue(r, data.parts); });
    const recDaysAll = Object.keys(dayTotals).filter((d) => dayTotals[d] > 0).length;

    // 「1時間あたり」は共通計算rateOf: 工程表あり品番の時間のみ・工程枚数が入っていない日は除外
    const hasSheet = {};
    (data.koteiSheets || []).forEach((s) => { hasSheet[s.partId] = true; });
    const rateAll = rateOf(recs, kers, data.parts, hasSheet);

    // ── 人ごとの日別棒グラフ（金額のみ・表示専用）──
    // 記録がない日も高さ0の棒として必ず並べ、休み・記録漏れ・生産の谷が見えるようにする。
    // 92日を超える期間（過去1年など）は月別に集計する。
    const dstr = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const periodDays = () => {
      let from, to;
      if (ui.vvPeriod === "month") {
        from = ui.vvMonth + "-01";
        to = ui.vvMonth + "-" + String(new Date(+ui.vvMonth.slice(0, 4), +ui.vvMonth.slice(5, 7), 0).getDate()).padStart(2, "0");
      } else { from = ui.vvFrom; to = ui.vvTo; }
      if (!from || !to || from > to) return [];
      const out = [];
      const d = new Date(from + "T00:00:00");
      for (let i = 0; i < 400; i++) {
        const ds = dstr(d);
        if (ds > to) break;
        out.push(ds);
        d.setDate(d.getDate() + 1);
      }
      return out;
    };
    const memberGraph = (pk) => {
      if (ui.vvAxis !== "member" || ui.vvPeriod === "day") return null;
      const days = periodDays();
      if (days.length < 2) return null;
      const gmode = ui.vvGraphMode === "yen" ? "yen" : "rate"; // 棒の値: 1時間あたり（既定） or 金額
      const byDay = {};
      kers.forEach((r) => { if (r.memberId === pk) byDay[r.date] = (byDay[r.date] || 0) + koteiValue(r, data.parts); });
      const hByDay = {}; // その日の工程表あり品番の時間（1時間あたりの分母。工程外の内数は除く）
      recs.forEach((r) => { if (r.memberId === pk && hasSheet[r.partId]) hByDay[r.date] = (hByDay[r.date] || 0) + Math.max(0, (r.hours || 0) - (r.otherHours || 0)); });
      // 1時間あたりは「生産価値と時間の両方がある日」だけで計算（時間のみの日は0本＝対象外）
      const dayRateOf = (ds) => (byDay[ds] > 0 && hByDay[ds] > 0) ? byDay[ds] / hByDay[ds] : 0;
      const monthly = days.length > 92;
      let bars;
      if (monthly) {
        const m = {}; const order = [];
        days.forEach((ds) => {
          const k = ds.slice(0, 7);
          if (!(k in m)) { m[k] = { v: 0, qv: 0, qh: 0 }; order.push(k); }
          m[k].v += (byDay[ds] || 0);
          if (byDay[ds] > 0 && hByDay[ds] > 0) { m[k].qv += byDay[ds]; m[k].qh += hByDay[ds]; }
        });
        bars = order.map((k) => ({ label: String(+k.slice(5, 7)) + "月", v: gmode === "rate" ? (m[k].qh > 0 ? m[k].qv / m[k].qh : 0) : m[k].v, yen: m[k].v, weekend: false }));
      } else {
        bars = days.map((ds) => {
          const dt = new Date(ds + "T00:00:00");
          const v = gmode === "rate" ? dayRateOf(ds) : (byDay[ds] || 0);
          return { label: String(+ds.slice(8, 10)), youbi: "日月火水木金土"[dt.getDay()], v: v, yen: byDay[ds] || 0, weekend: dt.getDay() === 0 || dt.getDay() === 6 };
        });
      }
      const total = bars.reduce((a, b) => a + b.yen, 0);
      const workedDays = Object.keys(byDay).filter((ds) => byDay[ds] > 0).length;
      const avg = workedDays > 0 ? total / workedDays : 0;
      // この人の1時間あたり（共通計算: 工程表あり時間のみ・工程枚数が入っていない日は除外）
      const mrate = rateOf(recs.filter((r) => r.memberId === pk), kers.filter((r) => r.memberId === pk), data.parts, hasSheet);
      const maxV = Math.max.apply(null, bars.map((b) => b.v).concat([1]));
      const few = bars.length <= 10;
      const scroll = bars.length > 40;
      const compact = (v) => v <= 0 ? "0" : v < 10000 ? Math.round(v / 1000) + "千" : (Math.round(v / 1000) / 10) + "万";
      const gtogBtn = (on) => ({ border: "none", background: on ? "#fff" : "none", color: on ? "var(--iquta)" : "var(--soft)", fontSize: 11, fontWeight: 700, padding: "4px 9px", borderRadius: 7, cursor: "pointer", boxShadow: on ? "0 1px 3px rgba(43,92,230,.12)" : "none", whiteSpace: "nowrap" });
      return React.createElement("div", { style: { padding: "12px 0 4px" } },
        React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8, flexWrap: "wrap" } },
          React.createElement("div", { style: { fontSize: 10, color: "var(--faint)", letterSpacing: ".14em", fontWeight: 600 } }, (monthly ? "月別" : "日別") + "の" + (gmode === "rate" ? "1時間あたり" : "生産価値")),
          React.createElement("div", { style: { display: "inline-flex", background: "var(--iquta-bg)", borderRadius: 9, padding: 2 } },
            React.createElement("button", { style: gtogBtn(gmode === "rate"), onClick: () => set({ vvGraphMode: "rate" }) }, "1時間あたり"),
            React.createElement("button", { style: gtogBtn(gmode === "yen"), onClick: () => set({ vvGraphMode: "yen" }) }, "金額")
          )
        ),
        React.createElement("div", { style: { display: "flex", alignItems: "baseline", gap: 12, marginBottom: 10, flexWrap: "wrap" } },
          React.createElement("div", { style: { fontSize: 12, color: "var(--soft)" } }, "合計 ", React.createElement("b", { style: { color: "var(--iquta)" } }, yen(total))),
          React.createElement("div", { style: { fontSize: 12, color: "var(--soft)" } }, "日平均 ", React.createElement("b", { style: { color: "var(--iquta)" } }, yen(avg)), "（記録" + workedDays + "日）"),
          mrate.hours > 0 && React.createElement("div", { style: { fontSize: 12, color: "var(--soft)" } }, "1時間あたり ", React.createElement("b", { style: { color: "var(--iquta)" } }, yen(mrate.rate)), "（対象 " + mrate.hours.toFixed(1) + "h）")
        ),
        React.createElement("div", { style: { overflowX: scroll ? "auto" : "visible", WebkitOverflowScrolling: "touch" } },
          React.createElement("div", { style: { display: "flex", alignItems: "flex-end", gap: bars.length > 16 ? 2 : 5, height: 106, minWidth: scroll ? bars.length * 9 : 0 } },
            bars.map((b, i) => {
              const h = b.v > 0 ? Math.max(3, Math.round(72 * b.v / maxV)) : 2;
              const showLabel = bars.length <= 16 || i % 5 === 0 || i === bars.length - 1;
              return React.createElement("div", { key: i, style: { flex: scroll ? "none" : 1, width: scroll ? 7 : "auto", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", gap: 3, minWidth: 0 } },
                few && React.createElement("div", { style: { fontSize: 9, color: b.v > 0 ? "var(--iquta)" : "transparent", fontWeight: 700, whiteSpace: "nowrap" } }, compact(b.v)),
                React.createElement("div", { style: { width: "100%", maxWidth: 26, height: h, borderRadius: "3px 3px 0 0", background: b.v > 0 ? (b.weekend ? "var(--faint)" : "var(--iquta)") : "var(--line)" } }),
                React.createElement("div", { style: { fontSize: 8.5, color: b.weekend ? "var(--faint)" : "var(--soft)", whiteSpace: "nowrap", visibility: showLabel ? "visible" : "hidden" } }, b.label + (few && b.youbi ? "(" + b.youbi + ")" : ""))
              );
            })
          )
        )
      );
    };

    const axisBtn = (key, label) => React.createElement("button", { key: key, style: Object.assign({}, st.filterBtn, ui.vvAxis === key ? st.filterBtnActive : {}), onClick: () => set({ vvAxis: key, vvExpanded: {} }) }, label);

    const headRow = React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, padding: "0 16px 6px", fontSize: 10, color: "#aaa" } },
      React.createElement("div", { style: { flex: 1 } }, ui.vvAxis === "member" ? "名前" : ui.vvAxis === "date" ? "日付" : "品番"),
      React.createElement("div", { style: { width: 56, textAlign: "right" } }, "時間"),
      React.createElement("div", { style: { width: 90, textAlign: "right" } }, "生産価値"),
      React.createElement("div", { style: { width: 14 } }, "")
    );

    return React.createElement(Shell, null,
      React.createElement(Header, { title: "💴 生産価値", back: () => set({ screen: "home" }) }),
      React.createElement(Body, null,

        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 10 } },
          React.createElement("button", { style: Object.assign({}, st.filterBtn, { flex: 1, padding: "9px", fontWeight: 700 }, ui.vvPeriod === "month" ? st.filterBtnActive : {}), onClick: () => set({ vvPeriod: "month", vvExpanded: {} }) }, "月で見る"),
          React.createElement("button", { style: Object.assign({}, st.filterBtn, { flex: 1, padding: "9px", fontWeight: 700 }, ui.vvPeriod === "day" ? st.filterBtnActive : {}), onClick: () => set({ vvPeriod: "day", vvExpanded: {} }) }, "日で見る"),
          React.createElement("button", { style: Object.assign({}, st.filterBtn, { flex: 1, padding: "9px", fontWeight: 700 }, ui.vvPeriod === "range" ? st.filterBtnActive : {}), onClick: () => set({ vvPeriod: "range", vvExpanded: {} }) }, "期間で見る")
        ),
        ui.vvPeriod === "month"
          ? React.createElement("input", { style: Object.assign({}, st.input, { marginBottom: 10 }), type: "month", value: ui.vvMonth, onChange: (e) => set({ vvMonth: e.target.value, vvExpanded: {} }) })
          : ui.vvPeriod === "day"
          ? React.createElement("input", { style: Object.assign({}, st.input, { marginBottom: 10 }), type: "date", value: ui.vvDay, onChange: (e) => set({ vvDay: e.target.value, vvExpanded: {} }) })
          : React.createElement("div", { style: { marginBottom: 10 } },
              React.createElement("div", { style: { display: "flex", gap: 6, marginBottom: 8 } },
                React.createElement("button", { style: st.filterBtn, onClick: () => set({ vvFrom: daysAgo(6), vvTo: today(), vvExpanded: {} }) }, "過去1週間"),
                React.createElement("button", { style: st.filterBtn, onClick: () => set({ vvFrom: daysAgo(29), vvTo: today(), vvExpanded: {} }) }, "過去1ヶ月"),
                React.createElement("button", { style: st.filterBtn, onClick: () => set({ vvFrom: daysAgo(364), vvTo: today(), vvExpanded: {} }) }, "過去1年")
              ),
              React.createElement("div", { style: { display: "flex", gap: 6, alignItems: "center" } },
                React.createElement("input", { style: Object.assign({}, st.input, { flex: 1, minWidth: 0 }), type: "date", value: ui.vvFrom, onChange: (e) => set({ vvFrom: e.target.value, vvExpanded: {} }) }),
                React.createElement("span", { style: { color: "var(--soft)", flex: "none" } }, "〜"),
                React.createElement("input", { style: Object.assign({}, st.input, { flex: 1, minWidth: 0 }), type: "date", value: ui.vvTo, onChange: (e) => set({ vvTo: e.target.value, vvExpanded: {} }) })
              )
            ),

        React.createElement("div", { style: { display: "flex", gap: 6, marginBottom: 12 } },
          axisBtn("member", "人ごと"), axisBtn("date", "日ごと"), axisBtn("part", "品番ごと")
        ),

        React.createElement("div", { style: { background: "var(--iquta)", color: "#fff", borderRadius: 12, padding: "14px 18px", marginBottom: 14, display: "flex", justifyContent: "space-between", alignItems: "center" } },
          React.createElement("div", null,
            React.createElement("div", { style: { fontSize: 11, opacity: 0.55, marginBottom: 2 } }, "この期間の合計"),
            React.createElement("div", { style: { fontSize: 24, fontWeight: 700 } }, yen(totValue)),
            ui.vvPeriod !== "day" && recDaysAll > 0 && React.createElement("div", { style: { fontSize: 11, opacity: 0.75, marginTop: 3 } }, "日平均 " + yen(totValue / recDaysAll) + "（記録" + recDaysAll + "日）"),
            rateAll.hours > 0 && React.createElement("div", { style: { fontSize: 11, opacity: 0.75, marginTop: 2 } }, "1時間あたり " + yen(rateAll.rate) + "（対象 " + rateAll.hours.toFixed(1) + "h）")
          ),
          React.createElement("div", { style: { fontSize: 13, opacity: 0.8 } }, totHours.toFixed(1) + "h")
        ),

        primKeys.length === 0
          ? React.createElement(Empty, null, "この期間の記録はありません")
          : React.createElement("div", null,
              headRow,
              primKeys.map((pk) => {
                const o = prim[pk];
                const exp = !!ui.vvExpanded[pk];
                const subKeys = Object.keys(o.sub).sort((a, b) => o.sub[b].value - o.sub[a].value);
                return React.createElement("div", { key: pk },
                  React.createElement("button", { style: Object.assign({}, st.summaryCard, { textAlign: "left", marginBottom: exp ? 0 : 10 }), onClick: () => toggle(pk) },
                    React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
                      React.createElement("div", { style: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, ui.vvAxis === "date" ? (primLabel(pk).slice(5).replace("-", "/") + "（" + ["日","月","火","水","木","金","土"][new Date(primLabel(pk)).getDay()] + "）") : primLabel(pk)),
                      React.createElement("div", { style: { width: 56, textAlign: "right", fontSize: 13, color: "#555" } }, o.hours.toFixed(1) + "h"),
                      React.createElement("div", { style: { width: 90, textAlign: "right", fontSize: 15, fontWeight: 700, color: "var(--iquta)", fontVariantNumeric: "tabular-nums" } }, yen(o.value)),
                      React.createElement("span", { style: { width: 14, textAlign: "center", color: "#ccc" } }, exp ? "▼" : "▶")
                    )
                  ),
                  exp && React.createElement("div", { style: { background: "#fff", borderRadius: "0 0 12px 12px", margin: "0 0 10px", padding: "2px 14px 10px", border: "1px solid var(--line-soft)", borderTop: "none" } },
                    memberGraph(pk),
                    subKeys.map((sk) => {
                      // ── 3階層目（工程明細）: 品番行をタップで開閉。既存koteiRecordsを絞るだけ・金額はkoteiValue流用 ──
                      const dkey = pk + "|" + sk;
                      const dexp = !!ui.vvExpanded[dkey];
                      const details = kers.filter((r) => primKey(r) === pk && secKey(r) === sk).slice().sort((a, b) => (a.date || "").localeCompare(b.date || ""));
                      // 品番でグループ化（人ごと/品番ごとの軸では自ずと1品番。日ごと軸では複数品番になり得る）
                      const dgroups = []; const gIdx = {};
                      details.forEach((r) => { const k = r.partId || "?"; if (!(k in gIdx)) { gIdx[k] = dgroups.length; dgroups.push({ partId: k, rows: [] }); } dgroups[gIdx[k]].rows.push(r); });
                      return React.createElement("div", { key: sk },
                        React.createElement("button", { style: { width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "8px 0", background: "none", border: "none", borderTop: "1px solid var(--line-soft)", cursor: "pointer", textAlign: "left" }, onClick: () => toggle(dkey) },
                          React.createElement("div", { style: { flex: 1, minWidth: 0, fontSize: 13, color: "var(--ink)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, secLabel(sk)),
                          React.createElement("div", { style: { width: 56, textAlign: "right", fontSize: 12, color: "var(--soft)" } }, o.sub[sk].hours.toFixed(1) + "h"),
                          React.createElement("div", { style: { width: 90, textAlign: "right", fontSize: 13, fontWeight: 700, color: "var(--iquta)", fontVariantNumeric: "tabular-nums" } }, yen(o.sub[sk].value)),
                          React.createElement("span", { style: { width: 14, textAlign: "center", color: "var(--faint)", fontSize: 11 } }, dexp ? "▼" : "▶")
                        ),
                        dexp && React.createElement("div", { style: { padding: "0 0 10px 10px" } },
                          details.length === 0
                            ? React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", background: "var(--iquta-bg)", borderRadius: 8, padding: "9px 12px", lineHeight: 1.6 } }, "この品番は工程表が未登録のため、生産価値が計算されていません（時間のみの記録です）")
                            : dgroups.map((g, gi) => React.createElement("div", { key: gi },
                                (dgroups.length > 1 || ui.vvAxis === "date") && React.createElement("div", { style: { fontSize: 10.5, color: "var(--iquta)", fontWeight: 700, letterSpacing: ".04em", padding: "5px 0 2px" } }, partLabel(g.partId)),
                                g.rows.map((r) => React.createElement("div", { key: r.id, style: { display: "flex", alignItems: "center", gap: 8, padding: "5px 0", borderTop: "1px solid var(--line-soft)" } },
                                  React.createElement("div", { style: { flex: 1, minWidth: 0 } },
                                    React.createElement("div", { style: { fontSize: 12.5, color: "var(--ink)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, r.stepAct || "（無題の工程）"),
                                    (r.stepPart || ui.vvPeriod === "month") && React.createElement("div", { style: { fontSize: 10, color: "var(--faint)" } }, (ui.vvPeriod === "month" && r.date ? r.date.slice(5).replace("-", "/") + "　" : "") + (r.stepPart || ""))
                                  ),
                                  React.createElement("div", { style: { width: 52, textAlign: "right", fontSize: 12, color: "var(--soft)", fontVariantNumeric: "tabular-nums", flex: "none" } }, "×" + r.qty + "枚"),
                                  React.createElement("div", { style: { width: 90, textAlign: "right", fontSize: 12.5, fontWeight: 700, color: "var(--iquta)", fontVariantNumeric: "tabular-nums", flex: "none" } }, yen(koteiValue(r, data.parts)))
                                ))
                              ))
                        )
                      );
                    })
                  )
                );
              })
            )
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "summary") {
    const sm = ui.summaryMonth;
    const monthParts = partSummary.filter((p) => p.workMonth === sm);
    const allMonths = Array.from(new Set(partSummary.map((p) => p.workMonth).filter(Boolean))).sort().reverse();

    const mTotalQty = monthParts.reduce((a, p) => a + (p.qty || 0), 0);
    const mCompletedQty = monthParts.reduce((a, p) => a + p.completedQty, 0);
    const mTotalSales = monthParts.filter((p) => p.assigneeType !== "outsource").reduce((a, p) => a + p.totalSales, 0);
    const mTotalHours = monthParts.filter((p) => p.assigneeType !== "outsource").reduce((a, p) => a + p.totalHours, 0);
    const mTotalProfit = monthParts.filter((p) => p.assigneeType === "outsource" && p.profit !== null).reduce((a, p) => a + p.profit, 0);
    const mOutsourceSales = monthParts.filter((p) => p.assigneeType === "outsource").reduce((a, p) => a + (p.sellPrice || 0) * (p.qty || 0), 0);
    const mHourlyRate = mTotalHours > 0 ? mTotalSales / mTotalHours : 0;
    const mPlannedSales = monthParts.filter((p) => p.assigneeType !== "outsource").reduce((a, p) => a + (p.unitPrice || 0) * (p.qty || 0), 0);

    return React.createElement(Shell, null,
      React.createElement(Header, { title: "集計・仕事量管理", back: () => set({ screen: "home" }) }),
      React.createElement(Body, null,

        React.createElement("div", { style: Object.assign({}, st.card, { padding: "12px 16px", marginBottom: 12 }) },
          React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginBottom: 8 } }, "仕掛り月を選択"),
          React.createElement("div", { style: { display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 } },
            allMonths.map((m) => React.createElement("button", {
              key: m,
              style: Object.assign({}, st.filterBtn, sm === m ? st.filterBtnActive : {}),
              onClick: () => set({ summaryMonth: m })
            }, m.replace("-", "年") + "月"))
          ),
          React.createElement("input", { style: Object.assign({}, st.input, { marginTop: 4 }), type: "month", value: sm, onChange: (e) => set({ summaryMonth: e.target.value }) })
        ),

        monthParts.length === 0
          ? React.createElement("div", { style: Object.assign({}, st.card, { textAlign: "center", color: "#bbb", padding: 24 }) },
              sm.replace("-", "年") + "月の仕掛り品番はありません"
            )
          : React.createElement("div", null,

              React.createElement("div", { style: { fontSize: 13, fontWeight: 700, color: "#555", marginBottom: 8 } },
                sm.replace("-", "年") + "月仕掛り — " + monthParts.length + "品番"
              ),

              React.createElement("div", { style: { background: "var(--iquta)", borderRadius: 12, padding: "16px 18px", marginBottom: 12, color: "#fff" } },
                React.createElement("div", { style: { fontSize: 11, opacity: 0.55, marginBottom: 4 } }, "この月の予定売上合計（社内・単価×数量）"),
                React.createElement("div", { style: { fontSize: 28, fontWeight: 700 } }, "¥" + Math.round(mPlannedSales).toLocaleString()),
                React.createElement("div", { style: { fontSize: 12, opacity: 0.6, marginTop: 6, borderTop: "1px solid #444", paddingTop: 8 } },
                  "外注 売上 ¥" + Math.round(mOutsourceSales).toLocaleString() + "　/　利益 ¥" + Math.round(mTotalProfit).toLocaleString()
                )
              ),

              React.createElement("div", { style: st.grid2 },
                React.createElement(SBox, { label: "総枚数", value: mTotalQty.toLocaleString() + "枚" }),
                React.createElement(SBox, { label: "完成枚数", value: mCompletedQty.toLocaleString() + "枚" }),
                React.createElement(SBox, { label: "社内 売上実績", value: "¥" + Math.round(mTotalSales).toLocaleString() }),
                React.createElement(SBox, { label: "時間単価（実績）", value: mTotalHours > 0 ? "¥" + Math.round(mHourlyRate).toLocaleString() + "/h" : "—" })
              ),

              React.createElement(SectionLabel, null, "チーム別 予定 / 割当 / 実績"),
              TEAMS.map((team) => {
                const tParts = monthParts.filter((p) => p.assignee === team && p.assigneeType === "team");
                const tHours = tParts.reduce((a, p) => a + p.totalHours, 0);
                const tSales = tParts.reduce((a, p) => a + p.totalSales, 0);
                const tQty = tParts.reduce((a, p) => a + (p.qty || 0), 0);
                const tCompletedQty = tParts.reduce((a, p) => a + p.completedQty, 0);
                const tAssignedHours = tParts.reduce((a, p) => a + (p.estTotalHours || 0), 0);
                const tRate = tHours > 0 ? tSales / tHours : 0;
                const tPlannedSales = tParts.reduce((a, p) => a + (p.unitPrice || 0) * (p.qty || 0), 0);
                const tRealSales = tParts.reduce((a, p) => a + (p.unitPrice || 0) * (p.completedQty || 0), 0);
                const salesProgress = tPlannedSales > 0 ? Math.min(tRealSales / tPlannedSales, 1) : null;
                if (tParts.length === 0) return null;
                return React.createElement("div", { key: team, style: st.monthlyCard },
                  React.createElement("button", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, width: "100%", background: "none", border: "none", cursor: "pointer", padding: 0 }, onClick: () => set({ screen: "team_month", teamMonthTeam: team, teamMonthMonth: sm }) },
                    React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
                      React.createElement(TeamBadge, { team, small: true }),
                      React.createElement("span", { style: { fontSize: 11, color: "var(--iquta)" } }, "品番を見る ›")
                    ),
                    React.createElement("span", { style: { fontSize: 12, color: "#aaa" } }, tParts.length + "品番 / " + tQty + "枚")
                  ),

                  React.createElement("div", { style: { background: "var(--iquta)", borderRadius: 10, padding: "14px 16px", marginBottom: 12, color: "#fff" } },
                    React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } },
                      React.createElement("div", null,
                        React.createElement("div", { style: { fontSize: 10, opacity: 0.55, marginBottom: 2 } }, "予定売上（目標）"),
                        React.createElement("div", { style: { fontSize: 22, fontWeight: 700 } }, "¥" + Math.round(tPlannedSales).toLocaleString())
                      ),
                      React.createElement("div", { style: { textAlign: "right" } },
                        React.createElement("div", { style: { fontSize: 10, opacity: 0.55, marginBottom: 2 } }, "達成（完成分）"),
                        React.createElement("div", { style: { fontSize: 16, fontWeight: 700, color: salesProgress !== null && salesProgress >= 1 ? "#7dff7d" : "#fff" } }, "¥" + Math.round(tRealSales).toLocaleString())
                      )
                    ),
                    salesProgress !== null && React.createElement("div", { style: { marginTop: 8 } },
                      React.createElement(ProgressBar, { value: salesProgress, color: salesProgress >= 1 ? "#7dff7d" : "var(--iquta)" })
                    )
                  ),

                  React.createElement("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 } },
                    React.createElement("div", { style: { background: "#f0f4ff", borderRadius: 10, padding: "10px 12px", textAlign: "center" } },
                      React.createElement("div", { style: { fontSize: 10, color: "#aaa", marginBottom: 4 } }, "見込み時間"),
                      React.createElement("div", { style: { fontSize: 16, fontWeight: 700, color: "var(--iquta)" } },
                        tAssignedHours > 0 ? tAssignedHours.toFixed(0) + "h" : "—"
                      )
                    ),
                    React.createElement("div", { style: { background: "#f0f8f0", borderRadius: 10, padding: "10px 12px", textAlign: "center" } },
                      React.createElement("div", { style: { fontSize: 10, color: "#aaa", marginBottom: 4 } }, "実績時間"),
                      React.createElement("div", { style: { fontSize: 16, fontWeight: 700, color: "var(--iquta-d)" } },
                        tHours > 0 ? tHours.toFixed(1) + "h" : "—"
                      ),
                      tHours > 0 && React.createElement("div", { style: { fontSize: 10, color: "#aaa", marginTop: 2 } },
                        "¥" + Math.round(tRate).toLocaleString() + "/h"
                      )
                    )
                  ),

                  React.createElement("div", null,
                    React.createElement("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 11, color: "#aaa", marginBottom: 3 } },
                      React.createElement("span", null, "完成枚数"),
                      React.createElement("span", { style: { fontWeight: 700 } }, tCompletedQty + "枚 / " + tQty + "枚")
                    ),
                    React.createElement(ProgressBar, { value: tQty > 0 ? tCompletedQty / tQty : 0, color: "var(--iquta-d)" })
                  )
                );
              }),

              monthParts.some((p) => p.assigneeType === "outsource") && React.createElement("div", null,
                React.createElement(SectionLabel, null, "外注 サマリー"),
                React.createElement("button", { style: Object.assign({}, st.monthlyCard, { width: "100%", border: "none", textAlign: "left", cursor: "pointer", display: "block" }), onClick: () => set({ screen: "team_month", teamMonthTeam: "__outsource__", teamMonthMonth: sm }) },
                  React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 } },
                    React.createElement("span", { style: { fontSize: 13, fontWeight: 700 } }, "🏢 外注品番を見る"),
                    React.createElement("span", { style: { fontSize: 11, color: "var(--iquta)" } }, "一覧 ›")
                  ),
                  React.createElement("div", { style: st.grid2 },
                    React.createElement(SBox, { label: "外注品番数", value: monthParts.filter((p) => p.assigneeType === "outsource").length + "件" }),
                    React.createElement(SBox, { label: "売上合計", value: "¥" + Math.round(mOutsourceSales).toLocaleString() }),
                    React.createElement(SBox, { label: "利益合計", value: "¥" + Math.round(mTotalProfit).toLocaleString(), dark: mTotalProfit > 0 }),
                    React.createElement(SBox, { label: "利益率", value: mOutsourceSales > 0 ? Math.round(mTotalProfit / mOutsourceSales * 100) + "%" : "—" })
                  )
                )
              ),

              React.createElement(SectionLabel, null, "品番一覧"),
              monthParts.map((p) => React.createElement("button", {
                key: p.id,
                style: Object.assign({}, st.summaryCard, { textAlign: "left" }),
                onClick: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "summary" })
              },
                React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } },
                  React.createElement("div", null,
                    React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, (p.kind === "sample" ? "✂ " : "") + p.partNo + (p.partName ? " " + p.partName : "")),
                    p.brandName && React.createElement("div", { style: { fontSize: 11, color: "#888", marginTop: 2 } }, "🏷 " + p.brandName)
                  ),
                  React.createElement("div", { style: { textAlign: "right", fontSize: 12, color: "#aaa" } },
                    React.createElement(Badge, { part: p }),
                    React.createElement("div", { style: { marginTop: 4 } }, p.assigneeType === "outsource" ? ("外注 / 利益¥" + (p.profit !== null ? Math.round(p.profit).toLocaleString() : "—")) : (p.totalHours > 0 ? "¥" + Math.round(p.hourlyRate).toLocaleString() + "/h" : "未記録"))
                  )
                )
              ))
            ),

        React.createElement(Spacer, { h: 16 }),
        React.createElement("div", { style: { display: "flex", gap: 8 } },
          React.createElement("button", { style: Object.assign({}, st.quickBtn, { color: "var(--iquta)" }), onClick: downloadCSV }, "CSVダウンロード"),
          React.createElement("button", { style: Object.assign({}, st.quickBtn, { background: "var(--iquta)", color: "#fff" }), onClick: exportToSheet }, "スプレッドシートに出力")
        )
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "member_mgmt") {
    const am = ui.activeMemberId;
    const activeMember = data.members.find((m) => m.id === am);

    if (am && activeMember) {
      const calMonth = ui.calMonth || today().slice(0, 7);
      const memberRecs = data.records.filter((r) => r.memberId === am);
      const monthRecs = memberRecs.filter((r) => r.date && r.date.slice(0, 7) === calMonth);

      const dayMap = {};
      monthRecs.forEach((r) => {
        if (!dayMap[r.date]) dayMap[r.date] = [];
        const part = data.parts.find((p) => p.id === r.partId);
        dayMap[r.date].push({ ...r, part });
      });

      const [year, month] = calMonth.split("-").map(Number);
      const firstDay = new Date(year, month - 1, 1).getDay();
      const daysInMonth = new Date(year, month, 0).getDate();
      const totalHours = memberRecs.reduce((a, r) => a + r.hours, 0);
      const monthHours = monthRecs.reduce((a, r) => a + r.hours, 0);

      const prevMonth = month === 1 ? year - 1 + "-12" : year + "-" + String(month - 1).padStart(2, "0");
      const nextMonth = month === 12 ? year + 1 + "-01" : year + "-" + String(month + 1).padStart(2, "0");
      const isCurrentMonth = calMonth === today().slice(0, 7);

      const days = [];
      for (let i = 0; i < firstDay; i++) days.push(null);
      for (let d = 1; d <= daysInMonth; d++) days.push(d);

      const todayStr = today();

      // 1日の合計が上限以上＝打ち間違いの疑いがある日（赤で知らせる）
      const dayTotal = (recs) => (recs || []).reduce((a, r) => a + (r.hours || 0), 0);
      const isOverDay = (recs) => dayTotal(recs) >= DAY_HOURS_LIMIT;
      // 記録1行。タップで時間の訂正ダイアログを開く（「今月の作業一覧」と「日付で絞り込み」の両方で使う）
      const recRowEl = (r, selected) => React.createElement("button", {
        key: r.id,
        style: Object.assign({}, st.recRow, { width: "100%", minHeight: 48, textAlign: "left", cursor: "pointer", font: "inherit", color: "inherit", background: selected ? "#f0f4ff" : "#fff" }),
        onClick: () => set({ recFixDlg: { id: r.id, hours: "", err: "", busy: false, newRec: null, added: false, confirmDel: false } })
      },
        React.createElement("div", { style: { flex: 1 } },
          React.createElement("div", { style: { fontSize: 13, fontWeight: 700 } }, r.part ? r.part.partNo : "削除済み"),
          r.part && r.part.partName && React.createElement("div", { style: { fontSize: 11, color: "#888" } }, r.part.partName)
        ),
        React.createElement("div", { style: { fontSize: 15, fontWeight: 700, color: r.hours >= DAY_HOURS_LIMIT ? "var(--aka)" : selected ? "var(--iquta)" : "inherit" } }, r.hours + "h"),
        React.createElement("span", { style: { fontSize: 16, color: "#bbb" } }, "›")
      );
      const overNote = React.createElement("span", { style: { color: "var(--aka)", fontWeight: 700, marginLeft: 8 } }, "時間を確認（タップで訂正）");

      return React.createElement(Shell, null,
        React.createElement(Header, { title: activeMember.name, back: () => set({ activeMemberId: null, calMonth: null, recFixDlg: null }) }),
        React.createElement(Body, null,

          React.createElement("div", { style: st.grid2 },
            React.createElement(SBox, { label: "累計作業時間", value: totalHours.toFixed(1) + "h" }),
            React.createElement(SBox, { label: calMonth.replace("-", "年") + "月の作業時間", value: monthHours > 0 ? monthHours.toFixed(1) + "h" : "—" })
          ),

          React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 } },
            React.createElement("button", { style: Object.assign({}, st.ghostBtn, { padding: "8px 16px", fontSize: 16 }), onClick: () => set({ calMonth: prevMonth }) }, "‹"),
            React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, year + "年" + month + "月"),
            React.createElement("button", { style: Object.assign({}, st.ghostBtn, { padding: "8px 16px", fontSize: 16, opacity: isCurrentMonth ? 0.3 : 1 }), disabled: isCurrentMonth, onClick: () => !isCurrentMonth && set({ calMonth: nextMonth }) }, "›")
          ),

          React.createElement("div", { style: { background: "#fff", borderRadius: 12, padding: "12px", boxShadow: "0 1px 4px rgba(0,0,0,.06)", marginBottom: 16 } },
            React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", marginBottom: 6 } },
              ["日", "月", "火", "水", "木", "金", "土"].map((d, i) =>
                React.createElement("div", { key: d, style: { textAlign: "center", fontSize: 11, fontWeight: 700, color: i === 0 ? "#c00" : i === 6 ? "var(--iquta)" : "#aaa", padding: "4px 0" } }, d)
              )
            ),
            React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 3 } },
              days.map((d, i) => {
                if (!d) return React.createElement("div", { key: "empty-" + i });
                const dateStr = year + "-" + String(month).padStart(2, "0") + "-" + String(d).padStart(2, "0");
                const recs = dayMap[dateStr] || [];
                const dayHours = recs.reduce((a, r) => a + r.hours, 0);
                const isToday = dateStr === todayStr;
                const dow = (firstDay + d - 1) % 7;
                const hasWork = recs.length > 0;
                const over = dayHours >= DAY_HOURS_LIMIT; // 打ち間違いの疑い → 赤
                return React.createElement("div", {
                  key: "day-" + i,
                  style: {
                    minHeight: 52, borderRadius: 8, padding: "4px 3px",
                    background: over ? "#fdf6f6" : isToday ? "var(--iquta)" : hasWork ? "var(--iquta-bg)" : "var(--paper)",
                    border: over ? "2px solid var(--aka)" : isToday ? "none" : hasWork ? "1px solid #c8d8ff" : "1px solid #f0eeea",
                    cursor: hasWork ? "pointer" : "default",
                  },
                  onClick: () => hasWork && set({ calSelectedDate: dateStr })
                },
                  React.createElement("div", { style: { textAlign: "center", fontSize: 11, fontWeight: isToday ? 700 : 400, color: over ? "var(--aka)" : isToday ? "#fff" : dow === 0 ? "#c00" : dow === 6 ? "var(--iquta)" : "#555", marginBottom: 2 } }, d),
                  hasWork && React.createElement("div", { style: { textAlign: "center" } },
                    React.createElement("div", { style: { fontSize: 11, fontWeight: 700, color: over ? "var(--aka)" : isToday ? "#7df" : "var(--iquta)" } }, dayHours.toFixed(1) + "h"),
                    recs.length > 1 && React.createElement("div", { style: { fontSize: 9, color: isToday ? "#adf" : "#aaa" } }, recs.length + "件")
                  )
                );
              })
            )
          ),

          ui.calSelectedDate && ui.calSelectedDate.slice(0, 7) === calMonth
            ? React.createElement("div", null,
                React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 } },
                  React.createElement("div", { style: st.sectionLabel }, ui.calSelectedDate.slice(5).replace("-", "/") + " の作業", isOverDay(dayMap[ui.calSelectedDate]) && overNote),
                  React.createElement("button", { style: st.ghostBtn, onClick: () => set({ calSelectedDate: null }) }, "✕")
                ),
                (dayMap[ui.calSelectedDate] || []).map((r) => recRowEl(r, true))
              )
            : monthRecs.length > 0 && React.createElement("div", null,
                React.createElement(SectionLabel, null, "今月の作業一覧（行をタップで時間を訂正）"),
                Object.entries(dayMap).sort((a, b) => b[0].localeCompare(a[0])).map(([date, recs]) =>
                  React.createElement("div", { key: date, style: { marginBottom: 10 } },
                    React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginBottom: 4 } },
                      date.slice(5).replace("-", "/") + "（" + ["日","月","火","水","木","金","土"][new Date(date).getDay()] + "）",
                      isOverDay(recs) && overNote
                    ),
                    recs.map((r) => recRowEl(r, false))
                  )
                )
              )
        ),
        // 作業時間の訂正。直せるのは時間だけ（日付・品番を間違えたときは削除して入れ直す）
        ui.recFixDlg && (function () {
          const d = ui.recFixDlg;
          // 追加済みで古い記録の削除だけ残っているときも、元の記録は data に残っているのでそのまま引ける
          const rec = data.records.find((r) => r.id === d.id);
          if (!rec) return null;
          const part = data.parts.find((p) => p.id === rec.partId);
          const others = dayHoursOf(data.records, rec.memberId, rec.date, rec.id) - (d.added && d.newRec ? d.newRec.hours : 0);
          const h = parseFloat(d.hours);
          const typed = d.hours !== "";
          const blocked = dayHoursBlocked(others, h);
          const canSave = !d.busy && (d.added || !blocked);
          const close = () => { if (!d.busy) set({ recFixDlg: null }); };
          const patch = (x) => set({ recFixDlg: Object.assign({}, d, x) });
          return React.createElement("div", {
            style: { position: "fixed", inset: 0, background: "rgba(28,35,51,.4)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 },
            onClick: (e) => { if (e.target === e.currentTarget) close(); },
          },
            React.createElement("div", { style: { background: "#fff", borderRadius: 14, width: "100%", maxWidth: 420, padding: 20, boxSizing: "border-box" } },
              React.createElement("div", { style: { fontSize: 17, fontWeight: 700 } }, "作業時間の訂正"),
              React.createElement("div", { style: { fontSize: 13, color: "var(--ink)", fontWeight: 700, marginTop: 10 } }, part ? part.partNo + (part.partName ? "　" + part.partName : "") : "削除済みの品番"),
              React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginTop: 2 } }, rec.date.slice(5).replace("-", "/") + " ・ 現在 " + rec.hours + "h"),
              // 入力欄は空で開く（今の値の後ろに打ち足して「810」のようになる事故を防ぐ）
              React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, margin: "14px 0 10px" } },
                React.createElement("span", { style: { fontSize: 13, color: "var(--soft)" } }, "正しい時間"),
                React.createElement("input", { style: Object.assign({}, st.input, { width: 110, textAlign: "center", fontWeight: 700, color: "var(--iquta)", height: 46 }), type: "number", inputMode: "decimal", min: "0", max: String(DAY_HOURS_LIMIT - 0.5), step: "0.5", placeholder: "例: 8", value: d.hours, disabled: d.busy || d.added, onChange: (e) => patch({ hours: e.target.value, err: "", confirmDel: false }) }),
                React.createElement("span", { style: { fontSize: 13, color: "var(--soft)" } }, "時間")
              ),
              !d.err && React.createElement("div", { style: Object.assign({ borderRadius: 8, padding: "10px 12px", fontSize: 13, lineHeight: 1.7 }, typed && blocked ? { background: "#fdf6f6", border: "1px solid #f0dbdb", color: "var(--aka)", fontWeight: 600 } : { background: "var(--iquta-bg)", color: "var(--ink)" }) },
                !typed ? "正しい時間を入れてください"
                  : !(h > 0) ? "0より大きい時間を入れてください"
                  : blocked ? "この日の合計が" + DAY_HOURS_LIMIT + "時間以上になるため保存できません" + (others > 0 ? "（ほかの記録 " + (Math.round(others * 10) / 10) + "h）" : "")
                  : [rec.hours + "h を ", React.createElement("b", { key: "h", style: { color: "var(--iquta)", fontSize: 15 } }, h + "h"), " に直します"]
              ),
              d.busy && React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginTop: 10 } }, "保存中…"),
              d.err && React.createElement("div", { style: { background: "#fdf6f6", border: "1px solid #f0dbdb", borderRadius: 8, padding: "10px 12px", fontSize: 12, color: "var(--aka)", fontWeight: 600, lineHeight: 1.6 } }, d.err),
              React.createElement("div", { style: { display: "flex", gap: 10, marginTop: 16 } },
                React.createElement("button", { style: Object.assign({}, st.ghostBtn, { flex: 1, minHeight: 46 }), disabled: d.busy, onClick: close }, "やめる"),
                React.createElement("button", { style: Object.assign({}, st.primaryBtn, { flex: 1, marginTop: 0, minHeight: 46, opacity: canSave ? 1 : 0.35 }), disabled: !canSave, onClick: () => fixRecordHours(d) }, "保存")
              ),
              // 削除は誤タップ防止のため2段階（1回目で文言が変わり、2回目で消す）
              !d.added && React.createElement("div", { style: { textAlign: "center", marginTop: 18 } },
                React.createElement("button", {
                  style: { background: d.confirmDel ? "var(--aka)" : "none", color: d.confirmDel ? "#fff" : "var(--aka)", border: "none", borderRadius: 8, padding: "10px 16px", fontSize: 13, fontWeight: 600, cursor: "pointer", minHeight: 44 },
                  disabled: d.busy,
                  onClick: () => { if (!d.confirmDel) { patch({ confirmDel: true }); return; } deleteRecord(rec.id); set({ recFixDlg: null }); }
                }, d.confirmDel ? "本当に削除する（もう一度押す）" : "この記録を削除")
              )
            )
          );
        })(),
        React.createElement(SI)
      );
    }

    return React.createElement(Shell, null,
      React.createElement(Header, { title: "メンバー管理", back: () => set({ screen: "home" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: st.card },
          React.createElement(FormRow, { label: "新しいメンバーを追加" },
            React.createElement("div", { style: { display: "flex", gap: 8 } },
              React.createElement("input", { style: Object.assign({}, st.input, { flex: 1 }), placeholder: "名前を入力", value: ui.addMemberForm.name, onChange: (e) => set({ addMemberForm: { name: e.target.value } }) }),
              React.createElement("button", { style: st.inlineBtn, onClick: addMember }, "追加")
            )
          )
        ),
        React.createElement("button", { style: Object.assign({}, st.filterBtn, { width: "100%", padding: "11px", fontWeight: 700, marginBottom: 12 }), onClick: () => set({ screen: "member_stats" }) }, "数字を見る（管理者向け）"),
        React.createElement(SectionLabel, null, "メンバー一覧（" + data.members.length + "人）　タップで作業履歴を確認"),
        data.members.length === 0 && React.createElement(Empty, null, "メンバーがいません"),
        data.members.map((m) => {
          const mHours = data.records.filter((r) => r.memberId === m.id).reduce((a, r) => a + r.hours, 0);
          const mParts = new Set(data.records.filter((r) => r.memberId === m.id).map((r) => r.partId)).size;
          return React.createElement("div", { key: m.id, style: Object.assign({}, st.memberRow, { flexWrap: "wrap", gap: 6 }) },
            ui.editMemberId === m.id
              ? React.createElement(React.Fragment, null,
                  React.createElement("input", { style: Object.assign({}, st.input, { flex: 1, fontSize: 16 }), value: ui.editMemberName, onChange: (e) => set({ editMemberName: e.target.value }) }),
                  React.createElement("button", { style: st.inlineBtn, onClick: saveMemberName }, "保存"),
                  React.createElement("button", { style: st.ghostBtn, onClick: () => set({ editMemberId: null }) }, "取消")
                )
              : React.createElement(React.Fragment, null,
                  React.createElement("button", { style: { flex: 1, background: "none", border: "none", textAlign: "left", cursor: "pointer", padding: 0 }, onClick: () => set({ activeMemberId: m.id }) },
                    React.createElement("div", { style: { fontSize: 14, fontWeight: 600 } }, m.name),
                    mHours > 0 && React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginTop: 2 } }, "累計 " + mHours.toFixed(1) + "h　" + mParts + "品番")
                  ),
                  React.createElement("button", { style: st.ghostBtn, onClick: () => set({ editMemberId: m.id, editMemberName: m.name }) }, "編集"),
                  React.createElement("button", { style: Object.assign({}, st.ghostBtn, { color: "#c00" }), onClick: () => deleteMember(m.id) }, "削除")
                )
          );
        })
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "member_stats") {
    // ── 成績表（管理者向け）: 期間内の人ごとの数字を1つの表で冷静に比較する ──
    const hasSheet = {};
    (data.koteiSheets || []).forEach((s) => { hasSheet[s.partId] = true; });
    const spanDays = Math.max(1, Math.round((new Date(ui.msTo + "T00:00:00") - new Date(ui.msFrom + "T00:00:00")) / 86400000) + 1);
    const pFrom = shiftDate(ui.msFrom, -spanDays), pTo = shiftDate(ui.msFrom, -1); // 直前の同じ長さの期間（前期比の物差し）
    const rows = data.members.map((m) => {
      // 期間集計は個人推移画面と共通の関数を使う（DRY・数字を絶対にズレさせない）
      const cur = memberPeriodStats(data, hasSheet, m.id, ui.msFrom, ui.msTo);
      const prev = memberPeriodStats(data, hasSheet, m.id, pFrom, pTo);
      return Object.assign({ id: m.id, name: m.name, trend: (cur.rate > 0 && prev.rate > 0) ? (cur.rate / prev.rate - 1) * 100 : null }, cur);
    });
    const sortKey = ui.msSort || "rate";
    rows.sort((a, b) => (b[sortKey] || 0) - (a[sortKey] || 0));
    const yen = (v) => "¥" + Math.round(v).toLocaleString();
    const preset = (label, days) => React.createElement("button", { key: label, style: st.filterBtn, onClick: () => set({ msFrom: daysAgo(days), msTo: today() }) }, label);
    const thBase = { padding: "8px 10px", fontSize: 10.5, fontWeight: 700, whiteSpace: "nowrap", borderBottom: "1px solid var(--line)", background: "var(--paper)", textAlign: "right" };
    const th = (key, label, align) => React.createElement("th", {
      key: label,
      style: Object.assign({}, thBase, { textAlign: align || "right", cursor: key ? "pointer" : "default", color: key && sortKey === key ? "var(--iquta)" : "var(--soft)" }),
      onClick: key ? () => set({ msSort: key }) : undefined,
    }, label + (key && sortKey === key ? " ▼" : ""));
    const tdBase = { padding: "9px 10px", fontSize: 12.5, whiteSpace: "nowrap", borderBottom: "1px solid var(--line-soft)", textAlign: "right", fontVariantNumeric: "tabular-nums" };
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "数字を見る（管理者向け）", back: () => set({ screen: "member_mgmt" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: { display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" } },
          preset("過去1週間", 6), preset("過去1ヶ月", 29), preset("過去3ヶ月", 89)
        ),
        React.createElement("div", { style: { display: "flex", gap: 6, alignItems: "center", marginBottom: 12 } },
          React.createElement("input", { style: Object.assign({}, st.input, { flex: 1, minWidth: 0 }), type: "date", value: ui.msFrom, onChange: (e) => set({ msFrom: e.target.value }) }),
          React.createElement("span", { style: { color: "var(--soft)", flex: "none" } }, "〜"),
          React.createElement("input", { style: Object.assign({}, st.input, { flex: 1, minWidth: 0 }), type: "date", value: ui.msTo, onChange: (e) => set({ msTo: e.target.value }) })
        ),
        React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginBottom: 8 } }, "前期比は直前の同じ長さの期間（" + pFrom.slice(5).replace("-", "/") + "〜" + pTo.slice(5).replace("-", "/") + "）の1時間あたりとの比較。見出しタップで並び替え"),
        data.members.length === 0
          ? React.createElement(Empty, null, "メンバーがいません")
          : React.createElement("div", { style: { overflowX: "auto", WebkitOverflowScrolling: "touch", background: "#fff", border: "1px solid var(--line-soft)", borderRadius: 12 } },
              React.createElement("table", { style: { borderCollapse: "collapse", width: "100%", minWidth: 620 } },
                React.createElement("thead", null, React.createElement("tr", null,
                  th(null, "", "center"),
                  th(null, "名前", "left"),
                  th("rate", "1時間あたり"),
                  th("trend", "前期比"),
                  th("value", "生産価値"),
                  th("hoursAll", "時間"),
                  th("days", "稼働日"),
                  th("qty", "枚数"),
                  th("otherH", "工程外"),
                  th("noSheetH", "工程表なし")
                )),
                React.createElement("tbody", null, rows.map((r, i) => React.createElement("tr", { key: r.id, onClick: () => set({ screen: "member_trend", mtMemberId: r.id }), style: { cursor: "pointer" } },
                  React.createElement("td", { style: Object.assign({}, tdBase, { textAlign: "center", color: "var(--faint)", fontSize: 11 }) }, i + 1),
                  React.createElement("td", { style: Object.assign({}, tdBase, { textAlign: "left", fontWeight: 700 }) }, r.name),
                  React.createElement("td", { style: Object.assign({}, tdBase, { fontWeight: 700, color: r.rate > 0 ? "var(--iquta)" : "var(--faint)" }) }, r.rate > 0 ? yen(r.rate) : "—"),
                  React.createElement("td", { style: Object.assign({}, tdBase, { fontWeight: 700, color: r.trend == null ? "var(--faint)" : r.trend >= 0 ? "var(--iquta)" : "var(--aka)" }) }, r.trend == null ? "—" : (r.trend >= 0 ? "+" : "−") + Math.abs(Math.round(r.trend)) + "%"),
                  React.createElement("td", { style: tdBase }, r.value > 0 ? yen(r.value) : "—"),
                  React.createElement("td", { style: tdBase }, r.hoursAll > 0 ? r.hoursAll.toFixed(1) + "h" : "—"),
                  React.createElement("td", { style: tdBase }, r.days > 0 ? r.days + "日" : "—"),
                  React.createElement("td", { style: tdBase }, r.qty > 0 ? r.qty + "枚" : "—"),
                  React.createElement("td", { style: Object.assign({}, tdBase, { color: r.otherH > 0 ? "var(--ink)" : "var(--faint)" }) }, r.otherH > 0 ? r.otherH.toFixed(1) + "h" : "—"),
                  React.createElement("td", { style: Object.assign({}, tdBase, { color: r.noSheetH > 0 ? "var(--ink)" : "var(--faint)" }) }, r.noSheetH > 0 ? r.noSheetH.toFixed(1) + "h" : "—")
                )))
              )
            ),
        React.createElement("div", { style: { fontSize: 10.5, color: "var(--faint)", marginTop: 10, lineHeight: 1.7 } },
          "1時間あたり＝生産価値÷工程表がある品番の時間。作業時間だけで工程枚数が入っていない日は計算から除外。「工程外」は芯貼り・裁断・サポートなど工程表に載らない作業の時間（内数。1時間あたりの分母に入れない）。「工程表なし」はその期間に工程表未登録の品番へ使った時間。")
      ),
      React.createElement(SI)
    );
  }

  // ── 成績表：メンバータップで開く個人推移画面 ────────────────────
  // 直近30日の数字と、当月＋直前6ヶ月の月別推移を1人ぶんまとめる。面談用の印刷を想定した見た目。
  // 数字は成績表と同じ memberPeriodStats を使い、新しい集計はしない（DRY・数字を絶対にズレさせない）。
  if (ui.screen === "member_trend") {
    const member = data.members.find((m) => m.id === ui.mtMemberId);
    if (!member) {
      return React.createElement(Shell, null,
        React.createElement(Header, { title: "個人推移", back: () => set({ screen: "member_stats" }) }),
        React.createElement(Body, null,
          React.createElement("div", { style: { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, padding: 24, textAlign: "center", color: "var(--soft)", fontSize: 14 } }, "メンバーが見つかりません")
        ),
        React.createElement(SI)
      );
    }
    const hasSheet = {};
    (data.koteiSheets || []).forEach((s) => { hasSheet[s.partId] = true; });
    // 直近30日／その前の30日（前期比の物差し）。前期の境界は成績表と同じshiftDateで求め、
    // 「過去1ヶ月」プリセット選択時の成績表の前期比と完全に一致させる（独自計算だとタイムゾーンで1日ズレる）
    const mtFrom = daysAgo(29), mtTo = today();
    const cur = memberPeriodStats(data, hasSheet, member.id, mtFrom, mtTo);
    const prev = memberPeriodStats(data, hasSheet, member.id, shiftDate(mtFrom, -30), shiftDate(mtFrom, -1));
    const trend = (cur.rate > 0 && prev.rate > 0) ? (cur.rate / prev.rate - 1) * 100 : null;
    // 月別推移: 当月＋直前6ヶ月の7本（古い→新しい）。当月だけ「月初〜本日」で締め、それ以外は月末まで
    const curYm = today().slice(0, 7);
    const shiftYm = (ym, n) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5) - 1 + n, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
    const monthEnd = (ym) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5), 0); return ym + "-" + String(d.getDate()).padStart(2, "0"); };
    const months = [];
    for (let i = 6; i >= 0; i--) months.push(shiftYm(curYm, -i));
    const series = months.map((m) => {
      const from = m + "-01";
      const to = m === curYm ? today() : monthEnd(m);
      return Object.assign({ month: m, isCurrent: m === curYm }, memberPeriodStats(data, hasSheet, member.id, from, to));
    });
    // 前月比: 直前の月（配列の1つ前）との比較。先頭（一番古い月）は比較対象がないのでnull
    const withMom = series.map((s, i) => {
      const p = i > 0 ? series[i - 1] : null;
      const momPct = (p && s.rate > 0 && p.rate > 0) ? Math.round((s.rate / p.rate - 1) * 100) : null;
      return Object.assign({}, s, { momPct: momPct });
    });
    const maxRate = Math.max.apply(null, withMom.map((s) => s.rate).concat([1]));
    const yen = (v) => "¥" + Math.round(v).toLocaleString();
    const momLabel = (v) => v == null ? "—" : (v >= 0 ? "+" : "−") + Math.abs(v) + "%";
    const monthLabel = (s) => (+s.month.slice(5)) + "月" + (s.isCurrent ? "(途中)" : "");
    const monthLabelFull = (s) => s.month.slice(0, 4) + "年" + (+s.month.slice(5)) + "月" + (s.isCurrent ? "（途中）" : "");
    // チームバッジ（表示のみの補完）: メンバーにはteam属性が無いため、この人の作業記録がついた
    // 品番のassignee（自社チームのみ・外注は除く）の最頻値を「推定チーム」として表示する。
    // 記録からの推定に過ぎないので、該当する記録が無ければバッジ自体を出さない。
    const estimatedTeam = (() => {
      const partIds = new Set(data.records.filter((r) => r.memberId === member.id).map((r) => r.partId));
      const counts = {};
      data.parts.forEach((p) => {
        if (partIds.has(p.id) && p.assigneeType !== "outsource" && TEAMS.indexOf(p.assignee) >= 0) counts[p.assignee] = (counts[p.assignee] || 0) + 1;
      });
      let best = null, bestN = 0;
      Object.keys(counts).forEach((k) => { if (counts[k] > bestN) { best = k; bestN = counts[k]; } });
      return best;
    })();
    const thBase = { padding: "8px 10px", fontSize: 10.5, fontWeight: 700, whiteSpace: "nowrap", borderBottom: "1px solid var(--line)", background: "var(--paper)", textAlign: "right" };
    const th = (label, align) => React.createElement("th", { key: label, style: Object.assign({}, thBase, { textAlign: align || "right" }) }, label);
    const tdBase = { padding: "9px 10px", fontSize: 12.5, whiteSpace: "nowrap", borderBottom: "1px solid var(--line-soft)", textAlign: "right", fontVariantNumeric: "tabular-nums" };
    const td = (val, align, color) => React.createElement("td", { style: Object.assign({}, tdBase, { textAlign: align || "right" }, color ? { color: color } : {}) }, val);
    const statCardStyle = { flex: "1 1 150px", background: "#f7f9ff", border: "1px solid var(--line)", borderRadius: 10, padding: "12px 14px" };
    return React.createElement(Shell, null,
      React.createElement(Header, { title: member.name + "さんの推移", back: () => set({ screen: "member_stats" }) }),
      React.createElement(Body, null,
        // コントロールバー: Shell/Header/このバー自体はprint-areaの外なので、印刷時は自動的に除外される
        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 14 } },
          React.createElement("button", { style: { height: 44, padding: "0 16px", borderRadius: 22, fontSize: 14, cursor: "pointer", border: "1px solid var(--line)", background: "#fff", color: "var(--ink)" }, onClick: () => window.print() }, "🖨 面談用に印刷")
        ),
        React.createElement("div", { className: "print-area", style: { fontFamily: "'BIZ UDPGothic','BIZ UDGothic','Hiragino Kaku Gothic ProN','Noto Sans JP',sans-serif", background: "#fff", padding: 16, borderRadius: 12, border: "1px solid var(--line)" } },
          React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 16, flexWrap: "wrap", gap: 8 } },
            React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
              React.createElement("div", { style: { fontSize: 20, fontWeight: 700 } }, member.name),
              estimatedTeam && React.createElement(TeamBadge, { team: estimatedTeam, small: true })
            ),
            React.createElement("div", { style: { fontSize: 11, color: "var(--faint)" } }, "出力日: " + today())
          ),
          React.createElement("div", { style: { fontSize: 13, fontWeight: 700, marginBottom: 8 } }, "直近30日"),
          React.createElement("div", { style: { display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 20 } },
            React.createElement("div", { style: statCardStyle },
              React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", display: "flex", alignItems: "center", gap: 6 } },
                "1時間あたり(直近30日)",
                React.createElement("span", { style: { fontSize: 10, fontWeight: 700, color: trend == null ? "var(--faint)" : trend >= 0 ? "var(--iquta)" : "var(--aka)" } }, trend == null ? "前期比 —" : "前期比 " + (trend >= 0 ? "+" : "−") + Math.abs(Math.round(trend)) + "%")
              ),
              React.createElement("div", { style: { fontSize: 18, fontWeight: 700, color: "var(--iquta)" } }, cur.rate > 0 ? yen(cur.rate) : "—")
            ),
            React.createElement("div", { style: statCardStyle },
              React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "生産価値"),
              React.createElement("div", { style: { fontSize: 18, fontWeight: 700 } }, cur.value > 0 ? yen(cur.value) : "—")
            ),
            React.createElement("div", { style: statCardStyle },
              React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "時間"),
              React.createElement("div", { style: { fontSize: 18, fontWeight: 700 } }, cur.hoursAll > 0 ? cur.hoursAll.toFixed(1) + "h" : "—")
            )
          ),
          React.createElement("div", { style: { fontSize: 13, fontWeight: 700, marginBottom: 10 } }, "1時間あたりの月別推移(直近6ヶ月)"),
          React.createElement("div", { style: { display: "flex", alignItems: "flex-end", gap: 10, height: 130, marginBottom: 10 } },
            withMom.map((s) => {
              const h = s.rate > 0 ? Math.max(6, Math.round(90 * s.rate / maxRate)) : 2;
              return React.createElement("div", { key: s.month, style: { flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" } },
                React.createElement("div", { style: { fontSize: 10, fontWeight: 700, whiteSpace: "nowrap" } }, s.rate > 0 ? "¥" + Math.round(s.rate).toLocaleString() : "—"),
                React.createElement("div", { style: { fontSize: 9, color: s.momPct == null ? "var(--faint)" : s.momPct >= 0 ? "var(--iquta)" : "var(--aka)", marginBottom: 4, whiteSpace: "nowrap" } }, momLabel(s.momPct)),
                React.createElement("div", { style: { width: "100%", maxWidth: 28, height: h, borderRadius: "4px 4px 0 0", background: "var(--iquta)", opacity: s.isCurrent ? 0.45 : 1 } }),
                React.createElement("div", { style: { fontSize: 10, color: s.isCurrent ? "var(--soft)" : "var(--ink)", marginTop: 4, whiteSpace: "nowrap" } }, monthLabel(s))
              );
            })
          ),
          React.createElement("div", { style: { fontSize: 13, fontWeight: 700, marginBottom: 10 } }, "月別の数字(数字を見ると同じ計算)"),
          React.createElement("div", { className: "ka-tablescroll", style: { overflowX: "auto", WebkitOverflowScrolling: "touch" } },
            React.createElement("table", { style: { borderCollapse: "collapse", width: "100%", minWidth: 520 } },
              React.createElement("thead", null, React.createElement("tr", null,
                th("月", "left"), th("1時間あたり"), th("前月比"), th("生産価値"), th("時間")
              )),
              React.createElement("tbody", null, withMom.slice().reverse().map((s) =>
                React.createElement("tr", { key: s.month },
                  td(monthLabelFull(s), "left", s.isCurrent ? "var(--soft)" : undefined),
                  td(s.rate > 0 ? yen(s.rate) : "—"),
                  td(momLabel(s.momPct), undefined, s.momPct == null ? "var(--faint)" : s.momPct >= 0 ? "var(--iquta)" : "var(--aka)"),
                  td(s.value > 0 ? yen(s.value) : "—"),
                  td(s.hoursAll > 0 ? s.hoursAll.toFixed(1) + "h" : "—")
                )
              ))
            )
          ),
          React.createElement("div", { style: { fontSize: 10.5, color: "var(--faint)", marginTop: 10, lineHeight: 1.7 } },
            "1時間あたり＝生産価値÷工程表がある品番の時間。作業時間だけで工程枚数が入っていない日は計算から除外。当月は月初〜本日までの途中集計。前期比は直前30日間との比較。")
        )
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "vendor_mgmt") return React.createElement(Shell, null,
    React.createElement(Header, { title: "外注先管理", back: () => set({ screen: "home" }) }),
    React.createElement(Body, null,
      React.createElement("div", { style: st.card },
        React.createElement(FormRow, { label: "新しい外注先を追加" },
          React.createElement("div", { style: { display: "flex", gap: 8 } },
            React.createElement("input", { style: Object.assign({}, st.input, { flex: 1 }), placeholder: "会社名を入力", value: ui.addVendorForm.name, onChange: (e) => set({ addVendorForm: { name: e.target.value } }) }),
            React.createElement("button", { style: st.inlineBtn, onClick: addVendor }, "追加")
          )
        )
      ),
      React.createElement(SectionLabel, null, "外注先一覧（" + data.vendors.length + "社）　タップで売上・利益・進捗を確認"),
      data.vendors.length === 0 && React.createElement(Empty, null, "外注先がいません"),
      data.vendors.map((v) => React.createElement("div", { key: v.id, style: st.memberRow },
        ui.editVendorId === v.id
          ? React.createElement(React.Fragment, null, React.createElement("input", { style: Object.assign({}, st.input, { flex: 1, fontSize: 16 }), value: ui.editVendorName, onChange: (e) => set({ editVendorName: e.target.value }) }), React.createElement("button", { style: st.inlineBtn, onClick: saveVendorName }, "保存"), React.createElement("button", { style: st.ghostBtn, onClick: () => set({ editVendorId: null }) }, "取消"))
          : React.createElement(React.Fragment, null,
              React.createElement("button", { style: { flex: 1, background: "none", border: "none", textAlign: "left", cursor: "pointer", padding: 0, fontSize: 14, fontWeight: 600 }, onClick: () => set({ activeVendorId: v.id, screen: "vendor_detail" }) }, v.name),
              React.createElement("button", { style: st.ghostBtn, onClick: () => set({ editVendorId: v.id, editVendorName: v.name }) }, "編集"),
              React.createElement("button", { style: Object.assign({}, st.ghostBtn, { color: "#c00" }), onClick: () => deleteVendor(v.id) }, "削除")
            )
      ))
    ),
    React.createElement(SI)
  );

  if (ui.screen === "vendor_detail" && ui.activeVendorId) {
    const vid = ui.activeVendorId;
    const vendor = data.vendors.find((v) => v.id === vid);
    if (!vendor) { set({ activeVendorId: null, screen: "vendor_mgmt" }); return null; }
    const vparts = partSummary.filter((p) => p.assigneeType === "outsource" && p.assignee === vid && p.closedAt);
    const sale = (p) => (p.sellPrice || 0) * (p.qty || 0);
    const cost = (p) => (p.vendorPrice || 0) * (p.qty || 0);
    const totSale = vparts.reduce((a, p) => a + sale(p), 0);
    const totCost = vparts.reduce((a, p) => a + cost(p), 0);
    const totProfit = vparts.reduce((a, p) => a + (p.profit || 0), 0);
    const totRate = totSale > 0 ? totProfit / totSale * 100 : 0;

    const byMonth = {};
    vparts.forEach((p) => { const m = p.workMonth || "未設定"; if (!byMonth[m]) byMonth[m] = []; byMonth[m].push(p); });
    const months = Object.keys(byMonth).sort((a, b) => b.localeCompare(a));
    const monthLabel = (m) => m === "未設定" ? "仕掛り月 未設定" : (m.replace("-", "年") + "月");

    return React.createElement(Shell, null,
      React.createElement(Header, { title: vendor.name, back: () => set({ activeVendorId: null, screen: "vendor_mgmt" }) }),
      React.createElement(Body, null,

        React.createElement("div", { style: { fontSize: 11, color: "#999", marginBottom: 10 } }, "※「完了（納品済み）」を押した品番のみ集計しています"),

        vparts.length === 0
          ? React.createElement("div", { style: Object.assign({}, st.card, { textAlign: "center", color: "#bbb", padding: 24 }) }, "完了した品番がありません")
          : React.createElement("div", null,

              React.createElement("div", { style: { background: "var(--iquta)", color: "#fff", borderRadius: 12, padding: "16px 18px", marginBottom: 12 } },
                React.createElement("div", { style: { fontSize: 11, opacity: 0.55, marginBottom: 4 } }, "本体に残る利益（完了品番）"),
                React.createElement("div", { style: { fontSize: 28, fontWeight: 700, color: totProfit >= 0 ? "#7dff7d" : "#ff8a8a" } }, "¥" + Math.round(totProfit).toLocaleString()),
                React.createElement("div", { style: { fontSize: 12, opacity: 0.6, marginTop: 6, borderTop: "1px solid #444", paddingTop: 8 } },
                  "売上 ¥" + Math.round(totSale).toLocaleString() + "　/　外注費 ¥" + Math.round(totCost).toLocaleString() + "　/　利益率 " + (totSale > 0 ? totRate.toFixed(1) + "%" : "—")
                )
              ),
              React.createElement("div", { style: st.grid2 },
                React.createElement(SBox, { label: "完了品番数", value: vparts.length + "件" }),
                React.createElement(SBox, { label: "売上合計", value: "¥" + Math.round(totSale).toLocaleString() })
              ),

              React.createElement(SectionLabel, null, "月ごと"),
              months.map((m) => {
                const list = byMonth[m].slice().sort((a, b) => { if (!a.deadline) return 1; if (!b.deadline) return -1; return a.deadline.localeCompare(b.deadline); });
                const mSale = list.reduce((a, p) => a + sale(p), 0);
                const mCost = list.reduce((a, p) => a + cost(p), 0);
                const mProfit = list.reduce((a, p) => a + (p.profit || 0), 0);
                const mRate = mSale > 0 ? mProfit / mSale * 100 : 0;
                const mQty = list.reduce((a, p) => a + (p.qty || 0), 0);
                const mDone = list.filter((p) => p.closedAt).length;
                const mCompleted = list.reduce((a, p) => a + p.completedQty, 0);
                return React.createElement("div", { key: m, style: st.monthlyCard },
                  React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 } },
                    React.createElement("span", { style: { fontSize: 14, fontWeight: 700 } }, monthLabel(m)),
                    React.createElement("span", { style: { fontSize: 12, color: "#aaa" } }, list.length + "品番 / " + mQty + "枚")
                  ),
                  React.createElement("div", { style: { background: "#0f3d40", color: "#fff", borderRadius: 10, padding: "12px 14px", marginBottom: 10 } },
                    React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } },
                      React.createElement("div", null,
                        React.createElement("div", { style: { fontSize: 10, opacity: 0.6, marginBottom: 2 } }, "利益"),
                        React.createElement("div", { style: { fontSize: 20, fontWeight: 700 } }, "¥" + Math.round(mProfit).toLocaleString())
                      ),
                      React.createElement("div", { style: { textAlign: "right", fontSize: 11, opacity: 0.85 } },
                        React.createElement("div", null, "売上 ¥" + Math.round(mSale).toLocaleString()),
                        React.createElement("div", null, "外注費 ¥" + Math.round(mCost).toLocaleString()),
                        React.createElement("div", null, "利益率 " + (mSale > 0 ? mRate.toFixed(1) + "%" : "—"))
                      )
                    )
                  ),
                  React.createElement("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 12, color: "#555", marginBottom: 10 } },
                    React.createElement("span", null, "完了 " + list.length + "品番・" + mQty + "枚"),
                    React.createElement("span", null, "")
                  ),
                  list.map((p) => React.createElement("button", { key: p.id, style: Object.assign({}, st.summaryCard, { textAlign: "left", marginBottom: 8, borderLeft: "3px solid " + (p.closedAt ? "var(--iquta-d)" : (p.remainDays !== null && p.remainDays <= 3 ? "#c00" : p.remainDays !== null && p.remainDays <= 7 ? "var(--aka)" : "var(--line)")) }), onClick: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "vendor_detail" }) },
                    React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start" } },
                      React.createElement("div", null,
                        React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, (p.kind === "sample" ? "✂ " : "") + p.partNo + (p.partName ? " " + p.partName : "")),
                        p.brandName && React.createElement("div", { style: { fontSize: 11, color: "#888", marginTop: 2 } }, "🏷 " + p.brandName)
                      ),
                      React.createElement("div", { style: { textAlign: "right" } },
                        p.closedAt
                          ? React.createElement("div", { style: { fontSize: 11, color: "#2a7a2a", fontWeight: 700 } }, "納品済み " + fmt(p.closedAt))
                          : (p.deadline && React.createElement("div", { style: { fontSize: 12, fontWeight: 700, color: p.remainDays <= 3 ? "#c00" : p.remainDays <= 7 ? "#c25000" : "#aaa" } }, "あと" + p.remainDays + "日")),
                        React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginTop: 2 } }, "利益 ¥" + (p.profit !== null ? Math.round(p.profit).toLocaleString() : "—"))
                      )
                    ),
                    React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginTop: 4 } },
                      p.qty + "枚　売上¥" + Math.round(sale(p)).toLocaleString() + "　外注費¥" + Math.round(cost(p)).toLocaleString()
                    )
                  ))
                );
              })
            )
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "brand_mgmt") return React.createElement(Shell, null,
    React.createElement(Header, { title: "ブランド管理（客先名）", back: () => set({ screen: "home" }) }),
    React.createElement(Body, null,
      React.createElement("div", { style: st.card },
        React.createElement(FormRow, { label: "新しいブランドを追加" },
          React.createElement("div", { style: { display: "flex", gap: 8 } },
            React.createElement("input", { style: Object.assign({}, st.input, { flex: 1 }), placeholder: "ブランド・メーカー名", value: ui.addBrandForm.name, onChange: (e) => set({ addBrandForm: { name: e.target.value } }) }),
            React.createElement("button", { style: st.inlineBtn, onClick: addBrand }, "追加")
          )
        )
      ),
      React.createElement(SectionLabel, null, "ブランド一覧（" + (data.brands || []).length + "件）　タップで品番ごとの時間単価を確認"),
      (data.brands || []).length === 0 && React.createElement(Empty, null, "ブランドが登録されていません"),
      (data.brands || []).map((b) => {
        const bp = partSummary.filter((p) => p.brandId === b.id && p.assigneeType !== "outsource" && p.closedAt);
        const sales = bp.reduce((a, p) => a + p.totalSales, 0);
        const hrs = bp.reduce((a, p) => a + p.totalHours, 0);
        const rate = hrs > 0 ? sales / hrs : null;
        return React.createElement("div", { key: b.id, style: st.memberRow },
          ui.editBrandId === b.id
            ? React.createElement(React.Fragment, null, React.createElement("input", { style: Object.assign({}, st.input, { flex: 1, fontSize: 16 }), value: ui.editBrandName, onChange: (e) => set({ editBrandName: e.target.value }) }), React.createElement("button", { style: st.inlineBtn, onClick: saveBrandName }, "保存"), React.createElement("button", { style: st.ghostBtn, onClick: () => set({ editBrandId: null }) }, "取消"))
            : React.createElement(React.Fragment, null,
                React.createElement("button", { style: { flex: 1, background: "none", border: "none", textAlign: "left", cursor: "pointer", padding: 0 }, onClick: () => set({ activeBrandId: b.id, screen: "brand_detail" }) },
                  React.createElement("div", { style: { fontSize: 14, fontWeight: 600 } }, b.name),
                  React.createElement("div", { style: { fontSize: 11, color: rate !== null ? "#2a7a2a" : "#bbb", marginTop: 2, fontWeight: 700 } }, rate !== null ? "時間単価 ¥" + Math.round(rate).toLocaleString() + "/h" : "実績なし")
                ),
                React.createElement("button", { style: st.ghostBtn, onClick: () => set({ editBrandId: b.id, editBrandName: b.name }) }, "編集"),
                React.createElement("button", { style: Object.assign({}, st.ghostBtn, { color: "#c00" }), onClick: () => deleteBrand(b.id) }, "削除")
              )
        );
      }),
      (function () {
        const bp = partSummary.filter((p) => !p.brandId && p.assigneeType !== "outsource" && p.closedAt);
        if (bp.length === 0) return null;
        const sales = bp.reduce((a, p) => a + p.totalSales, 0);
        const hrs = bp.reduce((a, p) => a + p.totalHours, 0);
        const rate = hrs > 0 ? sales / hrs : null;
        return React.createElement("button", { style: Object.assign({}, st.memberRow, { width: "100%", border: "none", cursor: "pointer", background: "#f5f4f0" }), onClick: () => set({ activeBrandId: "__none__", screen: "brand_detail" }) },
          React.createElement("div", { style: { flex: 1, textAlign: "left" } },
            React.createElement("div", { style: { fontSize: 14, fontWeight: 600, color: "#888" } }, "（ブランド未設定）"),
            React.createElement("div", { style: { fontSize: 11, color: rate !== null ? "#2a7a2a" : "#bbb", marginTop: 2, fontWeight: 700 } }, rate !== null ? "時間単価 ¥" + Math.round(rate).toLocaleString() + "/h" : "実績なし")
          ),
          React.createElement("span", { style: { color: "#ccc" } }, "›")
        );
      })()
    ),
    React.createElement(SI)
  );

  if (ui.screen === "brand_detail" && ui.activeBrandId) {
    const bid = ui.activeBrandId;
    const isNone = bid === "__none__";
    const brand = isNone ? { name: "（ブランド未設定）" } : (data.brands || []).find((b) => b.id === bid);
    if (!brand) { set({ activeBrandId: null, screen: "brand_mgmt" }); return null; }
    const bparts = partSummary.filter((p) => (isNone ? !p.brandId : p.brandId === bid) && p.closedAt);
    const inHouse = bparts.filter((p) => p.assigneeType !== "outsource");
    const outParts = bparts.filter((p) => p.assigneeType === "outsource");

    const totSales = inHouse.reduce((a, p) => a + p.totalSales, 0);
    const totHours = inHouse.reduce((a, p) => a + p.totalHours, 0);
    const totRate = totHours > 0 ? totSales / totHours : null;
    const outProfit = outParts.reduce((a, p) => a + (p.profit || 0), 0);

    const byMonth = {};
    bparts.forEach((p) => { const m = p.workMonth || "未設定"; if (!byMonth[m]) byMonth[m] = []; byMonth[m].push(p); });
    const months = Object.keys(byMonth).sort((a, b) => b.localeCompare(a));
    const monthLabel = (m) => m === "未設定" ? "仕掛り月 未設定" : (m.replace("-", "年") + "月");

    return React.createElement(Shell, null,
      React.createElement(Header, { title: "🏷 " + brand.name, back: () => set({ activeBrandId: null, screen: "brand_mgmt" }) }),
      React.createElement(Body, null,

        React.createElement("div", { style: { fontSize: 11, color: "#999", marginBottom: 10 } }, "※「完了（納品済み）」を押した品番のみ集計しています"),

        bparts.length === 0
          ? React.createElement("div", { style: Object.assign({}, st.card, { textAlign: "center", color: "#bbb", padding: 24 }) }, "完了した品番がありません")
          : React.createElement("div", null,

              React.createElement("div", { style: { background: "var(--iquta)", color: "#fff", borderRadius: 12, padding: "16px 18px", marginBottom: 12 } },
                React.createElement("div", { style: { fontSize: 11, opacity: 0.55, marginBottom: 4 } }, "自社縫製の時間単価（売上 ÷ 作業時間／完了品番）"),
                React.createElement("div", { style: { fontSize: 28, fontWeight: 700, color: "#7dff7d" } }, totRate !== null ? "¥" + Math.round(totRate).toLocaleString() + "/h" : "—"),
                React.createElement("div", { style: { fontSize: 12, opacity: 0.6, marginTop: 6, borderTop: "1px solid #444", paddingTop: 8 } },
                  "社内 売上 ¥" + Math.round(totSales).toLocaleString() + "　/　作業 " + totHours.toFixed(1) + "h" + (outParts.length ? "　/　外注利益 ¥" + Math.round(outProfit).toLocaleString() : "")
                )
              ),
              React.createElement("div", { style: st.grid2 },
                React.createElement(SBox, { label: "完了品番数", value: bparts.length + "件" }),
                React.createElement(SBox, { label: "社内 売上合計", value: "¥" + Math.round(totSales).toLocaleString() })
              ),

              React.createElement(SectionLabel, null, "月ごと・品番ごとの時間単価"),
              months.map((m) => {
                const list = byMonth[m].slice().sort((a, b) => { if (!a.deadline) return 1; if (!b.deadline) return -1; return a.deadline.localeCompare(b.deadline); });
                const mIn = list.filter((p) => p.assigneeType !== "outsource");
                const mSales = mIn.reduce((a, p) => a + p.totalSales, 0);
                const mHours = mIn.reduce((a, p) => a + p.totalHours, 0);
                const mRate = mHours > 0 ? mSales / mHours : null;
                return React.createElement("div", { key: m, style: st.monthlyCard },
                  React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 } },
                    React.createElement("span", { style: { fontSize: 14, fontWeight: 700 } }, monthLabel(m)),
                    React.createElement("span", { style: { fontSize: 13, fontWeight: 700, color: mRate !== null ? "#2a7a2a" : "#bbb" } }, mRate !== null ? "¥" + Math.round(mRate).toLocaleString() + "/h" : "実績なし")
                  ),
                  list.map((p) => {
                    const isOut = p.assigneeType === "outsource";
                    return React.createElement("button", { key: p.id, style: Object.assign({}, st.summaryCard, { textAlign: "left", marginBottom: 8 }), onClick: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "brand_detail" }) },
                      React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start" } },
                        React.createElement("div", { style: { flex: 1, minWidth: 0 } },
                          React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, (p.kind === "sample" ? "✂ " : "") + p.partNo + (p.partName ? " " + p.partName : "")),
                          React.createElement("div", { style: { fontSize: 11, color: "#888", marginTop: 2 } }, (isOut ? "外注: " + (p.vendorName || "?") : (p.assignee || "未割当")) + "　" + p.qty + "枚" + (p.closedAt ? "　✅納品済み" : ""))
                        ),
                        React.createElement("div", { style: { textAlign: "right" } },
                          isOut
                            ? React.createElement(React.Fragment, null,
                                React.createElement("div", { style: { fontSize: 14, fontWeight: 700, color: "#0f3d4a" } }, "利益 ¥" + (p.profit !== null ? Math.round(p.profit).toLocaleString() : "—")),
                                React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginTop: 2 } }, p.profitRate !== null ? "利益率 " + p.profitRate.toFixed(1) + "%" : "")
                              )
                            : React.createElement(React.Fragment, null,
                                React.createElement("div", { style: { fontSize: 14, fontWeight: 700, color: p.totalHours > 0 ? "#2a7a2a" : "#bbb" } }, p.totalHours > 0 ? "¥" + Math.round(p.hourlyRate).toLocaleString() + "/h" : "実績なし"),
                                React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginTop: 2 } }, "売上¥" + Math.round(p.totalSales).toLocaleString() + "・" + p.totalHours.toFixed(1) + "h")
                              )
                        )
                      )
                    );
                  })
                );
              })
            )
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "brand_jobs") {
    const brands = data.brands || [];
    const sb = ui.selectedBrandId;
    const selectedBrand = brands.find((b) => b.id === sb);

    if (!sb) {
      const brandCounts = {};
      partSummary.forEach((p) => {
        if (!p.brandId) return;
        if (!brandCounts[p.brandId]) brandCounts[p.brandId] = { active: 0, done: 0 };
        if (p.closedAt) brandCounts[p.brandId].done++;
        else brandCounts[p.brandId].active++;
      });
      const noBrandActive = partSummary.filter((p) => !p.brandId && !p.closedAt).length;
      const noBrandDone = partSummary.filter((p) => !p.brandId && p.closedAt).length;

      return React.createElement(Shell, null,
        React.createElement(Header, { title: "ブランド別仕事一覧", back: () => set({ screen: "home" }) }),
        React.createElement(Body, null,
          brands.length === 0
            ? React.createElement("div", { style: Object.assign({}, st.card, { textAlign: "center", color: "#aaa", padding: 24 }) },
                "ブランドが登録されていません。",
                React.createElement("br"),
                React.createElement("button", { style: Object.assign({}, st.ghostBtn, { marginTop: 12 }), onClick: () => set({ screen: "brand_mgmt" }) }, "🏷️ ブランドを登録する")
              )
            : React.createElement("div", null,
                React.createElement(SectionLabel, null, "ブランドを選ぶ"),
                brands.map((b) => {
                  const cnt = brandCounts[b.id] || { active: 0, done: 0 };
                  return React.createElement("button", {
                    key: b.id,
                    style: Object.assign({}, st.bigBtn, { marginBottom: 10, background: "#fff", color: "#1a1a1a", border: "1px solid #e0deda", justifyContent: "space-between" }),
                    onClick: () => set({ selectedBrandId: b.id })
                  },
                    React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 12 } },
                      React.createElement("span", { style: { fontSize: 20 } }, "🏷️"),
                      React.createElement("div", { style: { textAlign: "left" } },
                        React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, b.name),
                        React.createElement("div", { style: { fontSize: 11, color: "#999", marginTop: 2 } },
                          cnt.active > 0 ? "納品前 " + cnt.active + "件" : "納品前なし",
                          cnt.done > 0 ? "　納品済み " + cnt.done + "件" : ""
                        )
                      )
                    ),
                    React.createElement("span", { style: { color: "#ccc", fontSize: 18 } }, "›")
                  );
                }),
                (noBrandActive > 0 || noBrandDone > 0) && React.createElement("button", {
                  style: Object.assign({}, st.bigBtn, { marginBottom: 10, background: "#f5f4f0", color: "#888", border: "1px solid #e0deda", justifyContent: "space-between" }),
                  onClick: () => set({ selectedBrandId: "__none__" })
                },
                  React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 12 } },
                    React.createElement("span", { style: { fontSize: 20 } }, "📋"),
                    React.createElement("div", { style: { textAlign: "left" } },
                      React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, "ブランド未設定"),
                      React.createElement("div", { style: { fontSize: 11, color: "#999", marginTop: 2 } },
                        noBrandActive > 0 ? "納品前 " + noBrandActive + "件" : "",
                        noBrandDone > 0 ? "　納品済み " + noBrandDone + "件" : ""
                      )
                    )
                  ),
                  React.createElement("span", { style: { color: "#ccc", fontSize: 18 } }, "›")
                )
              )
        ),
        React.createElement(SI)
      );
    }

    const isNone = sb === "__none__";
    const filtered = isNone
      ? partSummary.filter((p) => !p.brandId)
      : partSummary.filter((p) => p.brandId === sb);
    const activeList = filtered.filter((p) => !p.closedAt).sort((a, b) => {
      if (!a.deadline) return 1; if (!b.deadline) return -1;
      return a.deadline.localeCompare(b.deadline);
    });
    const doneList = filtered.filter((p) => p.closedAt).sort((a, b) =>
      (b.closedAt || "").localeCompare(a.closedAt || "")
    );

    const activeSales = activeList.filter((p) => p.assigneeType !== "outsource").reduce((a, p) => a + p.totalSales, 0);
    const activeHours = activeList.filter((p) => p.assigneeType !== "outsource").reduce((a, p) => a + p.totalHours, 0);
    const doneSales = doneList.filter((p) => p.assigneeType !== "outsource").reduce((a, p) => a + p.totalSales, 0);

    return React.createElement(Shell, null,
      React.createElement(Header, {
        title: isNone ? "ブランド未設定" : selectedBrand ? selectedBrand.name : "",
        back: () => set({ selectedBrandId: null })
      }),
      React.createElement(Body, null,

        React.createElement("div", { style: st.grid2 },
          React.createElement(SBox, { label: "納品前 品番数", value: activeList.length + "件" }),
          React.createElement(SBox, { label: "納品済み 品番数", value: doneList.length + "件" }),
          React.createElement(SBox, { label: "納品前 売上合計", value: "¥" + Math.round(activeSales).toLocaleString() }),
          React.createElement(SBox, { label: "納品済み 売上合計", value: "¥" + Math.round(doneSales).toLocaleString(), dark: true })
        ),

        React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8, marginTop: 8 } },
          React.createElement("div", { style: { background: "#fff3e0", color: "#c25000", fontSize: 12, fontWeight: 700, padding: "4px 12px", borderRadius: 20 } }, "📦 納品前　" + activeList.length + "件")
        ),
        activeList.length === 0
          ? React.createElement(Empty, null, "納品前の品番はありません")
          : activeList.map((p) => React.createElement("button", {
              key: p.id,
              style: Object.assign({}, st.summaryCard, { textAlign: "left", borderLeft: "3px solid " + (p.remainDays !== null && p.remainDays <= 3 ? "#c00" : p.remainDays !== null && p.remainDays <= 7 ? "#c25000" : "#e0deda") }),
              onClick: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "brand_jobs" })
            },
              React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 4 } },
                React.createElement("div", null,
                  React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, (p.kind === "sample" ? "✂ " : "") + p.partNo + (p.partName ? " " + p.partName : "")),
                  p.workMonth && React.createElement("div", { style: { fontSize: 11, color: "var(--iquta)", marginTop: 2 } }, p.workMonth.replace("-", "年") + "月仕掛り")
                ),
                React.createElement("div", { style: { textAlign: "right" } },
                  p.deadline && React.createElement("div", { style: { fontSize: 12, fontWeight: 700, color: p.remainDays <= 3 ? "#c00" : p.remainDays <= 7 ? "#c25000" : "#aaa" } },
                    "あと" + p.remainDays + "日"
                  ),
                  p.deadline && React.createElement("div", { style: { fontSize: 11, color: "#aaa" } }, "納期 " + fmt(p.deadline))
                )
              ),
              p.qtyProgress !== null && React.createElement("div", { style: { marginBottom: 6 } },
                React.createElement("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 11, color: "#aaa", marginBottom: 3 } },
                  React.createElement("span", null, "完成 " + p.completedQty + "枚 / " + p.qty + "枚"),
                  React.createElement("span", { style: { color: p.remainQty === 0 ? "#2a7a2a" : "#888", fontWeight: 700 } }, "残り " + p.remainQty + "枚")
                ),
                React.createElement(ProgressBar, { value: p.qtyProgress })
              ),
              React.createElement("div", { style: { display: "flex", gap: 8, fontSize: 11, color: "#aaa" } },
                React.createElement(AssigneeBadge, { part: p, vendors: data.vendors }),
                p.totalHours > 0 && React.createElement("span", null, "¥" + Math.round(p.hourlyRate).toLocaleString() + "/h")
              )
            )),

        React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8, marginTop: 20 } },
          React.createElement("div", { style: { background: "#e8f5e8", color: "#2a7a2a", fontSize: 12, fontWeight: 700, padding: "4px 12px", borderRadius: 20 } }, "✅ 納品済み　" + doneList.length + "件")
        ),
        doneList.length === 0
          ? React.createElement(Empty, null, "納品済みの品番はありません")
          : doneList.map((p) => React.createElement("button", {
              key: p.id,
              style: Object.assign({}, st.summaryCard, { textAlign: "left", opacity: 0.8, borderLeft: "3px solid #2a7a2a" }),
              onClick: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "brand_jobs" })
            },
              React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start" } },
                React.createElement("div", null,
                  React.createElement("div", { style: { fontSize: 14, fontWeight: 700, color: "#555" } }, p.partNo + (p.partName ? " " + p.partName : "")),
                  p.workMonth && React.createElement("div", { style: { fontSize: 11, color: "var(--iquta)", marginTop: 2 } }, p.workMonth.replace("-", "年") + "月仕掛り")
                ),
                React.createElement("div", { style: { textAlign: "right" } },
                  React.createElement("div", { style: { fontSize: 11, color: "#2a7a2a", fontWeight: 700 } }, "完了 " + fmt(p.closedAt)),
                  p.totalHours > 0 && React.createElement("div", { style: { fontSize: 11, color: "#aaa" } }, "¥" + Math.round(p.hourlyRate).toLocaleString() + "/h")
                )
              ),
              React.createElement("div", { style: { display: "flex", gap: 6, marginTop: 6 } },
                React.createElement(AssigneeBadge, { part: p, vendors: data.vendors }),
                React.createElement("span", { style: { fontSize: 11, color: "#aaa" } }, p.qty + "枚")
              )
            ))
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "team_month" && ui.teamMonthTeam && ui.teamMonthMonth) {
    const tm = ui.teamMonthTeam;
    const mm = ui.teamMonthMonth;
    const isOutView = tm === "__outsource__";
    const tmParts = (isOutView
      ? partSummary.filter((p) => p.assigneeType === "outsource" && p.workMonth === mm)
      : partSummary.filter((p) => p.assignee === tm && p.assigneeType === "team" && p.workMonth === mm))
      .sort((a, b) => {
        if (!a.deadline) return 1; if (!b.deadline) return -1;
        return a.deadline.localeCompare(b.deadline);
      });
    const tmActive = tmParts.filter((p) => !p.closedAt);
    const tmDone = tmParts.filter((p) => p.closedAt);
    const tmPlannedSales = isOutView
      ? tmParts.reduce((a, p) => a + (p.sellPrice || 0) * (p.qty || 0), 0)
      : tmParts.reduce((a, p) => a + (p.unitPrice || 0) * (p.qty || 0), 0);
    const tmProfit = tmParts.reduce((a, p) => a + (p.profit || 0), 0);
    const tmQty = tmParts.reduce((a, p) => a + (p.qty || 0), 0);
    const tmCompletedQty = tmParts.reduce((a, p) => a + p.completedQty, 0);

    const renderPart = (p) => React.createElement("button", {
      key: p.id,
      style: Object.assign({}, st.summaryCard, { textAlign: "left", opacity: p.closedAt ? 0.75 : 1, borderLeft: "3px solid " + (p.closedAt ? "var(--iquta-d)" : (p.remainDays !== null && p.remainDays <= 3 ? "#c00" : p.remainDays !== null && p.remainDays <= 7 ? "var(--aka)" : "var(--line)")) }),
      onClick: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "team_month" })
    },
      React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 4 } },
        React.createElement("div", null,
          React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, (p.kind === "sample" ? "✂ " : "") + p.partNo + (p.partName ? " " + p.partName : "")),
          isOutView && React.createElement("div", { style: { fontSize: 11, color: "#888", marginTop: 2 } }, "外注: " + (p.vendorName || "?")),
          p.brandName && React.createElement("div", { style: { fontSize: 11, color: "#888", marginTop: 2 } }, "🏷 " + p.brandName)
        ),
        React.createElement("div", { style: { textAlign: "right" } },
          p.closedAt
            ? React.createElement("div", { style: { fontSize: 11, color: "#2a7a2a", fontWeight: 700 } }, "完了 " + fmt(p.closedAt))
            : (p.deadline && React.createElement("div", { style: { fontSize: 12, fontWeight: 700, color: p.remainDays <= 3 ? "#c00" : p.remainDays <= 7 ? "#c25000" : "#aaa" } }, "あと" + p.remainDays + "日")),
          p.deadline && React.createElement("div", { style: { fontSize: 11, color: "#aaa" } }, "納期 " + fmt(p.deadline))
        )
      ),
      isOutView
        ? React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginTop: 4 } },
            p.qty + "枚　売上¥" + Math.round((p.sellPrice || 0) * (p.qty || 0)).toLocaleString() + "　利益¥" + (p.profit !== null ? Math.round(p.profit).toLocaleString() : "—")
          )
        : (p.qtyProgress !== null && React.createElement("div", { style: { marginTop: 6 } },
            React.createElement("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 11, color: "#aaa", marginBottom: 3 } },
              React.createElement("span", null, "完成 " + p.completedQty + "枚 / " + p.qty + "枚"),
              React.createElement("span", null, "¥" + Math.round((p.unitPrice || 0) * (p.qty || 0)).toLocaleString())
            ),
            React.createElement(ProgressBar, { value: p.qtyProgress, color: p.remainQty === 0 ? "var(--iquta-d)" : "var(--iquta)" })
          ))
    );

    return React.createElement(Shell, null,
      React.createElement(Header, { title: (isOutView ? "外注" : tm) + "　" + mm.replace("-", "年") + "月", back: () => set({ screen: "summary" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: st.grid2 },
          React.createElement(SBox, { label: "品番数", value: tmParts.length + "件" }),
          isOutView
            ? React.createElement(SBox, { label: "利益合計", value: "¥" + Math.round(tmProfit).toLocaleString(), dark: true })
            : React.createElement(SBox, { label: "予定売上", value: "¥" + Math.round(tmPlannedSales).toLocaleString(), dark: true }),
          React.createElement(SBox, { label: "総枚数", value: tmQty + "枚" }),
          isOutView
            ? React.createElement(SBox, { label: "売上合計", value: "¥" + Math.round(tmPlannedSales).toLocaleString() })
            : React.createElement(SBox, { label: "完成枚数", value: tmCompletedQty + "枚" })
        ),
        React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8, marginTop: 8 } },
          React.createElement("div", { style: { background: "#fff3e0", color: "#c25000", fontSize: 12, fontWeight: 700, padding: "4px 12px", borderRadius: 20 } }, "📦 進行中　" + tmActive.length + "件")
        ),
        tmActive.length === 0 ? React.createElement(Empty, null, "進行中の品番はありません") : tmActive.map(renderPart),
        React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8, marginTop: 20 } },
          React.createElement("div", { style: { background: "#e8f5e8", color: "#2a7a2a", fontSize: 12, fontWeight: 700, padding: "4px 12px", borderRadius: 20 } }, "✅ 完了　" + tmDone.length + "件")
        ),
        tmDone.length === 0 ? React.createElement(Empty, null, "完了済みの品番はありません") : tmDone.map(renderPart)
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "sales_calendar") {
    const sMonth = ui.salesMonth || today().slice(0, 7);
    const sTeam = ui.salesTeam || "all";
    const [year, month] = sMonth.split("-").map(Number);
    const firstDay = new Date(year, month - 1, 1).getDay();
    const daysInMonth = new Date(year, month, 0).getDate();
    const prevMonth = month === 1 ? (year - 1) + "-12" : year + "-" + String(month - 1).padStart(2, "0");
    const nextMonth = month === 12 ? (year + 1) + "-01" : year + "-" + String(month + 1).padStart(2, "0");

    const salesByDate = {};
    (data.qtyRecords || []).forEach((r) => {
      if (!r.date || r.date.slice(0, 7) !== sMonth) return;
      const part = data.parts.find((p) => p.id === r.partId);
      if (!part || part.kind === "sample") return;
      if (sTeam !== "all") {
        if (part.assigneeType !== "team" || part.assignee !== sTeam) return;
      }
      const sale = (part.unitPrice || 0) * (r.qty || 0);
      if (!salesByDate[r.date]) salesByDate[r.date] = { sales: 0, qty: 0, items: [] };
      salesByDate[r.date].sales += sale;
      salesByDate[r.date].qty += (r.qty || 0);
      salesByDate[r.date].items.push({ part, qty: r.qty, sale, team: part.assignee });
    });
    data.parts.forEach((part) => {
      if (part.kind !== "sample" || !part.closedAt) return;
      if (part.closedAt.slice(0, 7) !== sMonth) return;
      if (sTeam !== "all" && part.assignee !== sTeam) return;
      const sale = (part.unitPrice || 0) * (part.qty || 0);
      const d = part.closedAt;
      if (!salesByDate[d]) salesByDate[d] = { sales: 0, qty: 0, items: [] };
      salesByDate[d].sales += sale;
      salesByDate[d].qty += (part.qty || 0);
      salesByDate[d].items.push({ part, qty: part.qty, sale, team: part.assignee, isSample: true });
    });

    const monthSales = Object.values(salesByDate).reduce((a, d) => a + d.sales, 0);
    const monthQty = Object.values(salesByDate).reduce((a, d) => a + d.qty, 0);

    const days = [];
    for (let i = 0; i < firstDay; i++) days.push(null);
    for (let d = 1; d <= daysInMonth; d++) days.push(d);
    const todayStr = today();

    const maxDaySales = Math.max(1, ...Object.values(salesByDate).map((d) => d.sales));

    const fmtMan = (v) => {
      if (v >= 10000) return (v / 10000).toFixed(v >= 100000 ? 0 : 1) + "万";
      return Math.round(v / 1000) + "千";
    };

    return React.createElement(Shell, null,
      React.createElement(Header, { title: "💰 売上カレンダー", back: () => set({ screen: "home" }) }),
      React.createElement(Body, null,

        React.createElement("div", { style: st.filterRow },
          React.createElement("button", { style: Object.assign({}, st.filterBtn, sTeam === "all" ? st.filterBtnActive : {}), onClick: () => set({ salesTeam: "all", salesSelectedDate: null }) }, "社内全体"),
          TEAMS.map((t) => React.createElement("button", { key: t, style: Object.assign({}, st.filterBtn, sTeam === t ? st.filterBtnActive : {}), onClick: () => set({ salesTeam: t, salesSelectedDate: null }) }, t))
        ),

        React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 } },
          React.createElement("button", { style: Object.assign({}, st.ghostBtn, { padding: "8px 16px", fontSize: 16 }), onClick: () => set({ salesMonth: prevMonth, salesSelectedDate: null }) }, "‹"),
          React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, year + "年" + month + "月"),
          React.createElement("button", { style: Object.assign({}, st.ghostBtn, { padding: "8px 16px", fontSize: 16 }), onClick: () => set({ salesMonth: nextMonth, salesSelectedDate: null }) }, "›")
        ),

        React.createElement("div", { style: { background: "var(--iquta)", color: "#fff", borderRadius: 12, padding: "16px 18px", marginBottom: 12 } },
          React.createElement("div", { style: { fontSize: 11, opacity: 0.55, marginBottom: 4 } }, (sTeam === "all" ? "社内全体" : sTeam) + "　" + month + "月の完成売上"),
          React.createElement("div", { style: { fontSize: 28, fontWeight: 700 } }, "¥" + Math.round(monthSales).toLocaleString()),
          React.createElement("div", { style: { fontSize: 12, opacity: 0.6, marginTop: 4 } }, "完成 " + monthQty.toLocaleString() + "枚")
        ),

        React.createElement("div", { style: { background: "#fff", borderRadius: 12, padding: "10px", boxShadow: "0 1px 4px rgba(0,0,0,.06)", marginBottom: 16 } },
          React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", marginBottom: 6 } },
            ["日","月","火","水","木","金","土"].map((d, i) =>
              React.createElement("div", { key: d, style: { textAlign: "center", fontSize: 11, fontWeight: 700, color: i === 0 ? "#c00" : i === 6 ? "var(--iquta)" : "#aaa", padding: "4px 0" } }, d)
            )
          ),
          React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 } },
            days.map((d, i) => {
              if (!d) return React.createElement("div", { key: "e" + i, style: { minHeight: 56 } });
              const dateStr = year + "-" + String(month).padStart(2, "0") + "-" + String(d).padStart(2, "0");
              const dd = salesByDate[dateStr];
              const isToday = dateStr === todayStr;
              const dow = (firstDay + d - 1) % 7;
              const intensity = dd ? dd.sales / maxDaySales : 0;
              return React.createElement("div", {
                key: "d" + i,
                style: {
                  minHeight: 56, borderRadius: 6, padding: "3px 2px",
                  background: dd ? "rgba(20,85,90," + (0.12 + intensity * 0.5) + ")" : (isToday ? "#fff8e0" : "#fafafa"),
                  border: isToday ? "2px solid #ffd060" : "1px solid #f0eeea",
                  cursor: dd ? "pointer" : "default",
                },
                onClick: () => dd && set({ salesSelectedDate: dateStr })
              },
                React.createElement("div", { style: { textAlign: "center", fontSize: 11, fontWeight: 700, color: dow === 0 ? "#c00" : dow === 6 ? "var(--iquta)" : "#555" } }, d),
                dd && React.createElement("div", { style: { textAlign: "center", marginTop: 2 } },
                  React.createElement("div", { style: { fontSize: 10, fontWeight: 700, color: intensity > 0.6 ? "#fff" : "#14555a" } }, "¥" + fmtMan(dd.sales)),
                  React.createElement("div", { style: { fontSize: 9, color: intensity > 0.6 ? "#cde" : "#888" } }, dd.qty + "枚")
                )
              );
            })
          )
        ),

        ui.salesSelectedDate && salesByDate[ui.salesSelectedDate] && React.createElement("div", null,
          React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 } },
            React.createElement("div", { style: st.sectionLabel }, ui.salesSelectedDate.slice(5).replace("-", "/") + " の完成売上"),
            React.createElement("button", { style: st.ghostBtn, onClick: () => set({ salesSelectedDate: null }) }, "✕")
          ),
          React.createElement("div", { style: Object.assign({}, st.card, { padding: "12px 16px", marginBottom: 12 }) },
            React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } },
              React.createElement("span", { style: { fontSize: 13, color: "#888" } }, "合計"),
              React.createElement("span", { style: { fontSize: 20, fontWeight: 700 } }, "¥" + Math.round(salesByDate[ui.salesSelectedDate].sales).toLocaleString())
            )
          ),
          salesByDate[ui.salesSelectedDate].items.slice().sort((a, b) => b.sale - a.sale).map((it, idx) =>
            React.createElement("button", { key: idx, style: Object.assign({}, st.summaryCard, { textAlign: "left" }), onClick: () => set({ activePartId: it.part.id, screen: "part_detail", prevScreen: "sales_calendar" }) },
              React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } },
                React.createElement("div", null,
                  React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, it.part.partNo + (it.part.partName ? " " + it.part.partName : "")),
                  React.createElement("div", { style: { fontSize: 11, color: "#888", marginTop: 2 } },
                    (it.team || "未割当") + "　" + (it.isSample ? "✂️サンプル " : "") + it.qty + "枚 × ¥" + (it.part.unitPrice || 0).toLocaleString()
                  )
                ),
                React.createElement("div", { style: { fontSize: 15, fontWeight: 700, color: "#14555a" } }, "¥" + Math.round(it.sale).toLocaleString())
              )
            )
          )
        ),

        !ui.salesSelectedDate && monthSales === 0 && React.createElement(Empty, null, "この月の完成記録はありません")
      ),
      React.createElement(SI)
    );
  }

  // ── サンプル詳細: 見積もりの固定値と、紐づく量産品番とのズレ ──
  // 対象が見つからないときは下のサンプル一覧を表示する
  if (ui.screen === "sample_detail" && sampleSummary.some((p) => p.id === ui.sampleDetailId)) {
    const sp = sampleSummary.find((p) => p.id === ui.sampleDetailId);
    const q = sp.massQuote;
    const summaryById = {};
    allSummary.forEach((p) => { summaryById[p.id] = p; });
    const rows = quoteDiffRows(sp, data.parts, summaryById);
    const bigBtnStyle = Object.assign({}, st.primaryBtn, { minHeight: 52 });
    const info = (label, value) => React.createElement("div", { style: { minWidth: 0 } },
      React.createElement("div", { style: st.cellLabel }, label),
      React.createElement("div", { style: { fontSize: 14, fontWeight: 700, overflowWrap: "anywhere" } }, value));
    const heading = (t) => React.createElement("div", { style: { fontSize: 14, fontWeight: 700, marginBottom: 10 } }, t);
    const num = (v, unit) => v === null ? "—" : (Math.round(v * 10) / 10).toLocaleString() + unit;
    // 量産側の値と、サンプル時の見積もりとの差（量産 − サンプル）。増は赤、減は緑
    const cellWithDiff = (base, v, unit) => {
      if (v === null) return "—";
      if (base === null || !(base > 0)) return num(v, unit);
      const d = Math.round((v - base) * 10) / 10;
      const sign = d > 0 ? "＋" : d < 0 ? "−" : "±";
      const pct = Math.abs(Math.round((v - base) / base * 1000) / 10);
      return React.createElement("div", null,
        num(v, unit),
        React.createElement("div", { style: { fontSize: 11, fontWeight: 700, color: d > 0 ? "var(--aka)" : d < 0 ? "#2a7a2a" : "var(--soft)" } }, React.createElement("span", { style: { display: "inline-block" } }, sign + Math.abs(d).toLocaleString() + unit), React.createElement("span", { style: { display: "inline-block" } }, "（" + sign + pct + "%）")));
    };
    const td = { padding: "6px 3px", borderBottom: "1px solid var(--line-soft)", textAlign: "right", verticalAlign: "top", fontSize: 13 };
    const th = Object.assign({}, td, { fontSize: 11, color: "var(--soft)", fontWeight: 600 });
    const head = Object.assign({}, td, { textAlign: "left", fontSize: 12, color: "var(--soft)" });
    const tr = (label, a, b, c) => React.createElement("tr", null,
      React.createElement("td", { style: head }, label),
      React.createElement("td", { style: td }, a),
      React.createElement("td", { style: td }, b),
      React.createElement("td", { style: td }, c));

    return React.createElement(Shell, null,
      React.createElement(Header, { title: "サンプル詳細", back: () => set({ screen: "sample_list" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: st.card },
          React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 12 } },
            React.createElement("div", { style: { minWidth: 0 } },
              React.createElement("div", { style: st.partNoText }, sp.partNo),
              sp.partName && React.createElement("div", { style: { fontSize: 14, color: "var(--soft)" } }, sp.partName)
            ),
            React.createElement("button", { style: Object.assign({}, st.editBtn, { minHeight: 44, flex: "none" }), onClick: () => openSampleEdit(sp) }, "✏️ 編集")
          ),
          React.createElement("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 } },
            info("ブランド", sp.brandName || "—"),
            info("担当者", sp.tantousha || "—"),
            info("作成日", sp.createdAt ? sp.createdAt.replace(/-/g, "/") : "未設定"),
            info("サンプル代", "¥" + Math.round((sp.unitPrice || 0) * (sp.qty || 0)).toLocaleString())
          ),
          massPartNoOf(sp) !== (sp.partNo || "") && React.createElement("div", { style: { fontSize: 13, fontWeight: 700, marginTop: 10, overflowWrap: "anywhere" } }, "量産品番 " + massPartNoOf(sp))
        ),
        React.createElement("div", { style: st.card },
          heading("量産見積もり"),
          q ? React.createElement("div", null,
            React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginBottom: 8 } }, "縫製 " + q.sewMin + "分/着・想定 " + (q.lotQty ? q.lotQty.toLocaleString() + "枚" : "未入力")),
            quoteBreakdownEl(savedQuoteView(q)),
            React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginTop: 10, lineHeight: 1.7 } },
              quoteCoefText(q.settings) ? "係数：" + quoteCoefText(q.settings) + (quoteLotText(q.settings) ? "・" + (isLegacyLotQuote(q) ? "割増 " : "") + quoteLotText(q.settings) : "") : "係数：記録なし", // 係数の無い古い見積もり
              React.createElement("br"),
              typeof q.lotStepPct === "number"
                ? React.createElement("div", null, "段ごとの割増：この品番の値 " + q.lotStepPct + "%")
                // 以前の方式の見積もりは、保存されている値のまま今までの文言で出す
                : (q.lotPcts && q.settings && Array.isArray(q.settings.lotTiers) ? React.createElement("div", null, "ロット割増：この品番の値 " + q.settings.lotTiers.map((t) => t.pct).join("/") + "%") : null),
              "担当者 " + (q.tantousha || "—") + "　保存日 " + (q.at ? q.at.replace(/-/g, "/") : "—"))
          ) : React.createElement("div", null,
            React.createElement("div", { style: st.empty }, "見積もりはまだありません"),
            React.createElement("button", { style: bigBtnStyle, onClick: () => openSampleEdit(sp) }, "見積もりを入れる")
          )
        ),
        React.createElement("div", { style: st.card },
          heading("量産とのズレ"),
          rows.length === 0 ? React.createElement("div", null,
            React.createElement("div", { style: st.empty }, "量産品番はまだありません"),
            React.createElement("button", { style: bigBtnStyle, onClick: () => openAddPartFromSample(sp) }, q ? "この見積もりで量産品番を作る" : "量産品番を作る")
          ) : React.createElement("div", null,
            rows.map((r) => React.createElement("div", { key: r.part.id, style: { marginBottom: 14 } },
              React.createElement("button", {
                style: { display: "block", width: "100%", minHeight: 44, textAlign: "left", background: "#fff", border: "1px solid var(--line)", borderRadius: 8, padding: "8px 12px", fontSize: 13, fontWeight: 700, color: "var(--iquta)", cursor: "pointer", marginBottom: 4 },
                onClick: () => set({ activePartId: r.part.id, screen: "part_detail", prevScreen: "sample_detail" })
              }, r.part.partNo + (r.part.partName ? " " + r.part.partName : "") + " ›"),
              React.createElement("div", { style: { overflowX: "auto" } },
                React.createElement("table", { style: { width: "100%", minWidth: 300, borderCollapse: "collapse" } },
                  React.createElement("thead", null, React.createElement("tr", null,
                    React.createElement("th", { style: Object.assign({}, th, { textAlign: "left" }) }, "項目"),
                    React.createElement("th", { style: th }, "サンプル時の見積もり"),
                    React.createElement("th", { style: th }, "量産の見積もり時"),
                    React.createElement("th", { style: th }, "量産の実績"))),
                  React.createElement("tbody", null,
                    tr("縫製時間（分/着）", num(r.estMin.sample, "分"), cellWithDiff(r.estMin.sample, r.estMin.mass, "分"), cellWithDiff(r.estMin.sample, r.estMin.actual, "分")),
                    tr("1枚単価", num(r.unitPrice.sample, "円"), cellWithDiff(r.unitPrice.sample, r.unitPrice.mass, "円"), "—"),
                    tr("枚数", num(r.qty.sample, "枚"), num(r.qty.mass, "枚"), "完成 " + ((summaryById[r.part.id] || {}).completedQty || 0).toLocaleString())
                  )
                )
              )
            )),
            React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "実績 ＝ 作業記録の合計時間 ÷ 完成枚数。参考値です")
          )
        )
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "sample_list" || ui.screen === "sample_detail") {
    const samples = sampleSummary.slice().sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    const active = samples.filter((p) => !p.closedAt);
    const done = samples.filter((p) => p.closedAt);
    const totalSamplePrice = samples.reduce((a, p) => a + (p.unitPrice || 0) * (p.qty || 0), 0);
    const doneSamplePrice = done.reduce((a, p) => a + (p.unitPrice || 0) * (p.qty || 0), 0);
    const NO_DATE = "日付未設定";
    const doneGroups = groupByKey(done, (p) => (p.createdAt || "").slice(0, 7) || NO_DATE);
    const doneKeys = sortMonthKeys(Object.keys(doneGroups), NO_DATE);
    const smOpenMap = ui.smOpen || (doneKeys.length ? { [doneKeys[0]]: true } : {});

    const renderSample = (p) => React.createElement("div", { key: p.id, style: Object.assign({}, st.card, { padding: "14px 16px", marginBottom: 10, opacity: p.closedAt ? 0.8 : 1 }) },
      React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 8, cursor: "pointer", minHeight: 44 }, role: "button", tabIndex: 0, "aria-label": p.partNo + " の詳細", onClick: () => set({ sampleDetailId: p.id, screen: "sample_detail" }), onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); set({ sampleDetailId: p.id, screen: "sample_detail" }); } } },
        React.createElement("div", { style: { minWidth: 0 } },
          React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, p.partNo + (p.partName ? " " + p.partName : "") + " ›"),
          p.brandName && React.createElement("div", { style: { fontSize: 11, color: "#888", marginTop: 2 } }, "🏷 " + p.brandName),
          React.createElement("div", { style: { fontSize: 11, color: "#888", marginTop: 2 } }, "📅 作成日 " + (p.createdAt ? p.createdAt.replace(/-/g, "/") : "未設定"))
        ),
        React.createElement("div", { style: { display: "flex", gap: 6, flex: "none" } },
          (() => {
            const n = partSummary.filter((x) => x.sampleId === p.id).length;
            return n > 0 && React.createElement("span", { style: { background: "var(--iquta-bg)", color: "var(--iquta)", fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 700, whiteSpace: "nowrap" } }, "量産 " + n + "件");
          })(),
          p.closedAt
            ? React.createElement("span", { style: { background: "#e8f5e8", color: "#2a7a2a", fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 700, whiteSpace: "nowrap" } }, "完了")
            : React.createElement("span", { style: { background: "#fff3e0", color: "#c25000", fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 700, whiteSpace: "nowrap" } }, "作成中")
        )
      ),
      React.createElement("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 10 } },
        React.createElement("div", { style: { background: "#f5f4f0", borderRadius: 8, padding: "8px", textAlign: "center" } },
          React.createElement("div", { style: { fontSize: 10, color: "#aaa" } }, "枚数"),
          React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, (p.qty || 0) + "枚")
        ),
        React.createElement("div", { style: { background: "#f5f4f0", borderRadius: 8, padding: "8px", textAlign: "center" } },
          React.createElement("div", { style: { fontSize: 10, color: "#aaa" } }, "実働"),
          React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, (p.actualHours || 0) + "h")
        ),
        React.createElement("div", { style: { background: "#f5f4f0", borderRadius: 8, padding: "8px", textAlign: "center" } },
          React.createElement("div", { style: { fontSize: 10, color: "#aaa" } }, "サンプル代"),
          React.createElement("div", { style: { fontSize: 14, fontWeight: 700, color: "#14555a" } }, "¥" + Math.round((p.unitPrice || 0) * (p.qty || 0)).toLocaleString())
        )
      ),
      massPartNoOf(p) !== (p.partNo || "") && React.createElement("div", { style: { fontSize: 13, color: "var(--ink)", marginBottom: 8, overflowWrap: "anywhere" } },
        "量産品番 ", React.createElement("b", null, massPartNoOf(p))
      ),
      p.massQuote && React.createElement("div", { style: { fontSize: 13, color: "var(--ink)", marginBottom: 8 } },
        "量産見積もり ", React.createElement("b", null, p.massQuote.unitPrice.toLocaleString() + "円/着"), p.massQuote.lotQty ? "（" + p.massQuote.lotQty.toLocaleString() + "枚想定）" : "（枚数未定）"
      ),
      (p.massEstMin > 0) && React.createElement("div", { style: { fontSize: 12, color: "#555", background: "#eef4ff", borderRadius: 8, padding: "8px 10px", marginBottom: 10 } },
        "📋 量産見積もり時間 ", React.createElement("b", null, p.massEstMin + "分/着")
      ),
      React.createElement("div", { style: { display: "flex", gap: 8 } },
        React.createElement("button", { style: Object.assign({}, st.ghostBtn, { flex: 1 }), onClick: () => openSampleEdit(p) }, "✏️ 編集"),
        React.createElement("button", { style: Object.assign({}, st.ghostBtn, { flex: 1, color: p.closedAt ? "#777" : "#2a7a2a" }), onClick: () => toggleSampleDone(p) }, p.closedAt ? "作成中に戻す" : "✓ 完了にする"),
        React.createElement("button", { style: Object.assign({}, st.ghostBtn, { color: "#c00" }), onClick: () => { if (window.confirm("削除しますか？")) deleteSample(p.id); } }, "削除")
      )
    );

    return React.createElement(Shell, null,
      React.createElement(Header, { title: "✂️ サンプル管理", back: () => set({ screen: "home" }) }),
      React.createElement(Body, null,
        React.createElement("button", { style: st.dashedBtn, onClick: openSampleNew }, "＋ 新しいサンプルを登録する"),
        React.createElement("div", { style: st.grid2 },
          React.createElement(SBox, { label: "サンプル件数", value: samples.length + "件" }),
          React.createElement(SBox, { label: "完了 サンプル代", value: "¥" + Math.round(doneSamplePrice).toLocaleString(), dark: true })
        ),
        React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8, marginTop: 8 } },
          React.createElement("div", { style: { background: "#fff3e0", color: "#c25000", fontSize: 12, fontWeight: 700, padding: "4px 12px", borderRadius: 20 } }, "✂️ 作成中　" + active.length + "件")
        ),
        active.length === 0 ? React.createElement(Empty, null, "作成中のサンプルはありません") : active.map(renderSample),
        React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8, marginTop: 20 } },
          React.createElement("div", { style: { background: "#e8f5e8", color: "#2a7a2a", fontSize: 12, fontWeight: 700, padding: "4px 12px", borderRadius: 20 } }, "✅ 完了　" + done.length + "件")
        ),
        doneKeys.length === 0 ? React.createElement(Empty, null, "完了したサンプルはありません") : doneKeys.map((k) => {
          const items = doneGroups[k];
          const hours = items.reduce((a, p) => a + (p.actualHours || 0), 0);
          const price = items.reduce((a, p) => a + (p.unitPrice || 0) * (p.qty || 0), 0);
          const open = !!smOpenMap[k];
          return React.createElement("div", { key: k, style: { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, marginBottom: 10, overflow: "hidden" } },
            React.createElement(GroupHead, { open, label: ymLabel(k), onClick: () => set({ smOpen: Object.assign({}, smOpenMap, { [k]: !open }) }) },
              React.createElement("span", { style: { color: "var(--ink)", fontWeight: 700 } }, items.length + "件"),
              " / 実働 " + (Math.round(hours * 10) / 10) + "h",
              React.createElement("br"),
              "サンプル代 ¥" + Math.round(price).toLocaleString()
            ),
            open && React.createElement("div", { style: { borderTop: "1px solid var(--line)", padding: "10px 10px 0" } }, items.map(renderSample))
          );
        })
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "sample_edit" && ui.sampleForm) {
    const f = ui.sampleForm;
    const setSampleF = (patch) => set({ sampleForm: Object.assign({}, f, patch) });
    const actualPerUnit = (parseFloat(f.qty) > 0 && parseFloat(f.actualHours) > 0) ? (parseFloat(f.actualHours) * 60 / parseFloat(f.qty)) : 0;
    // 量産見積もり: 入力中の値を今の係数でその場で計算する
    const qf = f.quote || { sewMin: "", secondaryYen: "", secondaryNote: "", lotQty: "", patternCutYen: "", lotStepPct: null, recalc: false };
    const setQuote = (patch) => setSampleF({ quote: Object.assign({}, qf, patch) });
    const baseSettings = quoteSettingsOf(data); // MQ設定の係数
    const lotStepPct = lotStepPctOf(qf); // この品番の段ごとの割増の上書き（無ければ null）
    const stepInvalid = lotStepPctInvalid(qf); // 上書き欄が 0〜100 でない（保存を止める）
    const settings = quoteSettingsFor(baseSettings, lotStepPct);
    const qInput = quoteInputOf(qf, f.samplePrice);
    const calc = calcMassQuote(qInput, settings);
    const table = lotPriceTable(qInput, settings);
    const saved = f.id ? sampleSummary.find((p) => p.id === f.id) : null; // 保存済みのサンプル
    const mq = saved && saved.massQuote;
    const oldCoef = mq && (quoteCoefText(mq.settings) !== quoteCoefText(settings) || quoteLotText(mq.settings) !== quoteLotText(settings));
    const linked = saved ? partSummary.filter((p) => p.sampleId === saved.id) : [];
    // 保存するときに保存時の値を残すか（残すなら画面にも保存時の単価を出す）
    const keepSaved = !!mq && !qf.recalc && quoteInputUnchanged(mq, qf, f.samplePrice);
    // 10枚以下でサンプル代が無い（単価が出ない）ので、保存しても保存済みの見積もりがそのまま残る状態
    const keepOld = !!mq && !keepSaved && !!calc && calc.needSamplePrice;
    // 見積もりの無い旧サンプルで欄に触っていない（保存しても見積もりを作らない）
    const untouched = !mq && !qf.recalc && quoteUntouched(saved, qf);
    const tooShort = qInput.sewMin > 0 && qInput.sewMin < 1;
    const sewHint = tooShort ? "縫製時間は1分以上で入れてください" : "縫製時間を入れると単価が出ます";
    // 削除したサンプルに紐づいたままの品番も候補に戻す
    const linkable = partSummary.filter((p) => !p.sampleId || !sampleSummary.some((s) => s.id === p.sampleId));
    // 量産品番が一致する候補を先頭に並べる。一致が1件だけなら最初から選んでおく
    const massNo = massPartNoOf(f).trim();
    const isMatch = (p) => !!massNo && (p.partNo || "").trim() === massNo;
    const matched = linkable.filter(isMatch);
    const linkOptions = matched.concat(linkable.filter((p) => !isMatch(p)));
    const linkPick = f.linkPick || (matched.length === 1 ? matched[0].id : "");
    // 量産品番を作るときは、未保存の品番・量産品番の入力を反映する
    const newFrom = saved && Object.assign({}, saved, { partNo: f.partNo.trim() || saved.partNo, massPartNo: f.massPartNo });
    const boxStyle = Object.assign({}, st.card, { padding: "14px 12px", marginBottom: 14, border: "1px solid var(--line)" });
    const boxTitle = { fontSize: 14, fontWeight: 700, marginBottom: 10 };
    const note = { fontSize: 11, color: "var(--soft)", marginTop: 4, lineHeight: 1.6 };
    const quoteNum = (key, label, placeholder) => React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 44 }), type: "number", inputMode: "decimal", min: "0", placeholder: placeholder, "aria-label": label, value: qf[key], onChange: (e) => setQuote({ [key]: e.target.value }) });
    return React.createElement(Shell, null,
      React.createElement(Header, { title: f.id ? "サンプルを編集" : "サンプルを登録", back: () => set({ screen: "sample_list", sampleForm: null }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: st.card },
          React.createElement(FormRow, { label: "品番 ＊" }, React.createElement("input", { style: st.input, placeholder: "例: SP-2026-001", value: f.partNo, onChange: (e) => setSampleF({ partNo: e.target.value }) })),
          React.createElement(FormRow, { label: "量産品番（サンプルと変わる場合だけ）" },
            React.createElement("input", { style: st.input, placeholder: f.partNo || "例: 26AW-001", "aria-label": "量産品番", value: f.massPartNo || "", onChange: (e) => setSampleF({ massPartNo: e.target.value }) }),
            f.partNo && React.createElement("div", { style: note }, "空のままならサンプル品番 " + f.partNo + " をそのまま量産品番にします")
          ),
          React.createElement(FormRow, { label: "品名" }, React.createElement("input", { style: st.input, placeholder: "例: タックブラウス", value: f.partName, onChange: (e) => setSampleF({ partName: e.target.value }) })),
          React.createElement(FormRow, { label: "ブランド（客先名）" },
            (data.brands || []).length === 0
              ? React.createElement("div", { style: { color: "#bbb", fontSize: 13 } }, "ブランド未登録")
              : React.createElement("select", { style: st.input, value: f.brandId || "", onChange: (e) => setSampleF({ brandId: e.target.value }) },
                  React.createElement("option", { value: "" }, "選択しない"),
                  (data.brands || []).map((b) => React.createElement("option", { key: b.id, value: b.id }, b.name))
                )
          ),
          React.createElement(FormRow, { label: "仕掛り月" }, React.createElement("input", { style: st.input, type: "month", value: f.workMonth || "", onChange: (e) => setSampleF({ workMonth: e.target.value }) })),
          React.createElement(FormRow, { label: "納期" }, React.createElement("input", { style: st.input, type: "date", value: f.deadline || "", onChange: (e) => setSampleF({ deadline: e.target.value }) })),
          React.createElement(FormRow, { label: "枚数" }, React.createElement("input", { style: st.input, type: "number", min: "0", placeholder: "例: 2", value: f.qty, onChange: (e) => setSampleF({ qty: e.target.value }) })),
          React.createElement(FormRow, { label: "サンプル代（円・1着あたり）" }, React.createElement("input", { style: st.input, type: "number", min: "0", placeholder: "例: 8000", value: f.samplePrice, onChange: (e) => setSampleF({ samplePrice: e.target.value }) })),
          React.createElement(FormRow, { label: "実働時間（h・合計）" }, React.createElement("input", { style: st.input, type: "number", min: "0", step: "0.5", placeholder: "例: 6", value: f.actualHours, onChange: (e) => setSampleF({ actualHours: e.target.value }) })),
          React.createElement(FormRow, { label: "担当（チーム / 外注先）" },
            React.createElement("select", { style: st.input, value: f.assignee, onChange: (e) => setSampleF({ assignee: e.target.value }) },
              React.createElement("optgroup", { label: "社内チーム" },
                TEAMS.map((t) => React.createElement("option", { key: t, value: t }, t))
              ),
              data.vendors.length > 0 && React.createElement("optgroup", { label: "外注先" },
                data.vendors.map((v) => React.createElement("option", { key: v.id, value: v.name }, "外注: " + v.name))
              )
            )
          ),
          React.createElement(FormRow, { label: "担当者名" },
            (data.members || []).length === 0
              ? React.createElement("div", { style: { color: "#bbb", fontSize: 13 } }, "メンバー未登録")
              : React.createElement("select", { style: st.input, value: f.tantousha || "", onChange: (e) => setSampleF({ tantousha: e.target.value }) },
                  React.createElement("option", { value: "" }, "選択しない"),
                  (data.members || []).map((m) => React.createElement("option", { key: m.id, value: m.name }, m.name))
                )
          ),
          React.createElement("div", { style: boxStyle },
            React.createElement("div", { style: boxTitle }, "量産見積もり"),
            React.createElement(FormRow, { label: "縫製時間（分/着）" },
              quoteNum("sewMin", "縫製時間（分/着）", "例: 45"),
              actualPerUnit > 0 && React.createElement("div", { style: note }, "参考: このサンプルの実働は1着あたり約" + actualPerUnit.toFixed(0) + "分"),
              (!(qInput.sewMin > 0) || tooShort) && React.createElement("div", { style: note }, tooShort ? sewHint : sewHint + "（空のままだと見積もりは保存されません）")
            ),
            React.createElement(FormRow, { label: "2次加工（円/着）" }, quoteNum("secondaryYen", "2次加工（円/着）", "例: 200")),
            React.createElement(FormRow, { label: "2次加工の内容" }, React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 44 }), placeholder: "プリーツ、刺しゅう など", "aria-label": "2次加工の内容", value: qf.secondaryNote, onChange: (e) => setQuote({ secondaryNote: e.target.value }) })),
            React.createElement(FormRow, { label: "柄合わせ裁断の上乗せ（円/着）" },
              quoteNum("patternCutYen", "柄合わせ裁断の上乗せ（円/着）", "柄合わせ裁断のときだけ"),
              React.createElement("div", { style: note }, "入れた額をそのまま単価に足します（全体の割増も枚数による割増も掛けません）")
            ),
            React.createElement(FormRow, { label: "想定枚数" }, quoteNum("lotQty", "想定枚数", "例: 50")),
            // 品番ごとの段ごとの割増（null なら欄を閉じて全体の設定を使う）
            qf.lotStepPct !== null && qf.lotStepPct !== undefined
              ? React.createElement("div", { style: { marginBottom: 14 } },
                  React.createElement("div", { style: { fontSize: 13, fontWeight: 700, marginBottom: 8 } }, "この品番の段ごとの割増（%）"),
                  React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 44 }), type: "number", inputMode: "decimal", min: "0", max: String(LOT_STEP_MAX), placeholder: String(baseSettings.lotStepPct), "aria-label": "段ごとの割増（この品番）", value: qf.lotStepPct, onChange: (e) => setQuote({ lotStepPct: e.target.value }) }),
                  stepInvalid && React.createElement("div", { style: Object.assign({}, note, { color: "var(--aka)" }) }, "0〜100で入力してください（このままでは保存できません）"),
                  // 倍率は入力中の値で出す。空欄なら全体の設定の値、範囲外なら出さない（lotMulSample が "" を返す）
                  React.createElement("div", { style: Object.assign({}, note, { marginBottom: 8 }) }, lotMulSample(stepInvalid ? null : lotStepPct === null ? baseSettings.lotStepPct : lotStepPct)),
                  React.createElement("button", { style: Object.assign({}, st.ghostBtn, { minHeight: 44, width: "100%" }), onClick: () => setQuote({ lotStepPct: null }) }, "全体の設定に戻す"))
              : React.createElement("button", { style: Object.assign({}, st.ghostBtn, { minHeight: 44, width: "100%", marginBottom: 14 }), onClick: () => setQuote({ lotStepPct: "" }) }, "この品番だけ段ごとの割増を変える"),
            keepSaved
              ? quoteBreakdownEl(savedQuoteView(mq))
              : calc
                ? quoteBreakdownEl(calcQuoteView(calc, qInput, settings, qf.secondaryNote))
                : React.createElement("div", { style: st.empty }, sewHint),
            keepSaved && calc && calc.unitPrice !== null && calc.unitPrice !== mq.unitPrice && React.createElement("div", { style: Object.assign({}, note, { textAlign: "right" }) }, "今の係数なら " + calc.unitPrice.toLocaleString() + "円"),
            // 10枚以下でサンプル代が無いとき、保存済みの見積もりは計算し直せずそのまま残る（saveSample と同じ判定）
            keepOld && React.createElement("div", { style: note }, "サンプル代が無いので計算し直せません。保存済みの見積もり（" + (mq.lotQty ? mq.lotQty.toLocaleString() + "枚・" : "") + mq.unitPrice.toLocaleString() + "円/着）をそのまま残します"),
            !mq && calc && (calc.needSamplePrice
              ? React.createElement("div", { style: note }, "サンプル代が無いので、この枚数では見積もりは保存されません")
              : untouched
              ? React.createElement("div", { style: { marginTop: 8 } },
                  React.createElement("div", { style: note }, "見積もりとして保存するには、枚数を入れるか『この内容で見積もりを保存する』を押してください"),
                  React.createElement("button", { style: Object.assign({}, st.ghostBtn, { minHeight: 44, width: "100%", marginTop: 6 }), onClick: () => setQuote({ recalc: true }) }, "この内容で見積もりを保存する"))
              : React.createElement("div", { style: note }, "保存すると、この内容で見積もりが保存されます")),
            React.createElement("div", { style: Object.assign({}, note, { textAlign: "right", marginTop: 12 }) }, (keepSaved && oldCoef ? "今の係数：" : "係数：") + quoteCoefText(settings) + "・" + quoteLotText(settings) + (lotStepPct !== null ? "（この品番の値）" : "")),
            table.length > 0 && React.createElement("table", { style: { width: "100%", borderCollapse: "collapse", fontSize: 13 } },
              React.createElement("thead", null, React.createElement("tr", null,
                React.createElement("th", { style: { textAlign: "left", fontSize: 11, color: "var(--soft)", borderBottom: "1px solid var(--line)", padding: "4px 0" } }, "区分"),
                React.createElement("th", { style: { textAlign: "right", fontSize: 11, color: "var(--soft)", borderBottom: "1px solid var(--line)", padding: "4px 0" } }, "1枚単価"))),
              React.createElement("tbody", null, table.map((r) => React.createElement("tr", { key: r.label },
                React.createElement("td", { style: { padding: "5px 0", borderBottom: "1px solid var(--line-soft)" } }, r.label),
                React.createElement("td", { style: { padding: "5px 0", borderBottom: "1px solid var(--line-soft)", textAlign: "right", fontWeight: 700 } },
                  r.unitPrice === null
                    ? React.createElement("span", { style: { fontSize: 11, fontWeight: 400, color: "var(--soft)" } }, "サンプル代を入れると出ます")
                    : r.unitPrice.toLocaleString() + "円"))))
            ),
            table.length > 0 && React.createElement("div", { style: note }, "各段の上限の枚数（100枚以上は100枚）で計算しています。裁断賃の判定で段の途中の枚数は変わることがあるので、正確な単価は想定枚数に入れて確認してください"),
            // 保存済みの見積もりが今の係数と違うとき
            oldCoef && React.createElement("div", { style: Object.assign({}, note, { marginTop: 8 }) },
              "保存時の係数：" + quoteCoefText(mq.settings) + (quoteLotText(mq.settings) !== quoteLotText(settings) ? "・" + (isLegacyLotQuote(mq) ? "割増 " : "") + quoteLotText(mq.settings) : "") + "（" + (mq.at || "").replace(/-/g, "/") + " 保存・" + mq.unitPrice.toLocaleString() + "円/着）",
              qf.recalc && !keepOld
                ? React.createElement("div", null, "保存すると今の係数で計算し直します")
                : keepSaved && React.createElement("div", null,
                    React.createElement("div", null, "見積もりの入力を変えずに保存すると、保存時の単価のまま残ります"),
                    React.createElement("button", { style: Object.assign({}, st.ghostBtn, { minHeight: 44, marginTop: 6 }), onClick: () => setQuote({ recalc: true }) }, "今の係数で計算し直す")))
          ),
          saved && React.createElement("div", { style: boxStyle },
            React.createElement("div", { style: boxTitle }, "つながり"),
            React.createElement("button", { style: Object.assign({}, st.primaryBtn, { minHeight: 52, marginTop: 0 }), onClick: () => saveSample(true), disabled: saving || !f.partNo || stepInvalid || keepOld }, mq || (calc && !calc.needSamplePrice) ? "この見積もりで量産品番を作る" : "量産品番を作る"),
            React.createElement("div", { style: note }, "サンプルを保存してから、量産品番の登録画面に進みます"),
            React.createElement("div", { style: Object.assign({}, note, { overflowWrap: "anywhere" }) }, "量産品番：" + massPartNoOf(newFrom)),
            React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", margin: "14px 0 6px" } }, "既存の量産品番をつなぐ"),
            React.createElement("div", { style: { display: "flex", gap: 8 } },
              React.createElement("select", { style: Object.assign({}, st.input, { minHeight: 44, flex: 1, width: "auto" }), "aria-label": "つなぐ量産品番", value: linkPick, onChange: (e) => setSampleF({ linkPick: e.target.value }) },
                React.createElement("option", { value: "" }, "選んでください"),
                linkOptions.map((p) => React.createElement("option", { key: p.id, value: p.id }, p.partNo + (p.partName ? "（" + p.partName + "）" : "") + (isMatch(p) ? "（品番一致）" : "")))
              ),
              React.createElement("button", {
                style: Object.assign({}, st.inlineBtn, { minHeight: 44, flex: "none", opacity: linkPick ? 1 : 0.35 }), disabled: !linkPick,
                onClick: () => { linkPartToSample(linkPick, saved.id); setSampleF({ linkPick: "" }); }
              }, "つなぐ")
            ),
            linked.length > 0 && React.createElement("div", { style: { marginTop: 14 } },
              React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginBottom: 6 } }, "紐づく量産品番 " + linked.length + "件"),
              linked.map((p) => React.createElement("div", { key: p.id, style: { display: "flex", gap: 8, alignItems: "stretch", marginBottom: 8 } },
                React.createElement("button", {
                  style: { flex: 1, minWidth: 0, minHeight: 44, textAlign: "left", background: "#fff", border: "1px solid var(--line)", borderRadius: 8, padding: "8px 10px", cursor: "pointer", color: "var(--ink)" },
                  onClick: () => set({ activePartId: p.id, screen: "part_detail", prevScreen: "sample_edit" })
                },
                  React.createElement("div", { style: { fontSize: 13, fontWeight: 700, overflowWrap: "anywhere" } }, p.partNo + (p.partName ? " " + p.partName : "")),
                  React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "受注 " + (p.qty || 0).toLocaleString() + "枚・単価 " + (p.unitPrice || 0).toLocaleString() + "円・作成 " + (p.createdAt ? p.createdAt.replace(/-/g, "/") : "—"))
                ),
                React.createElement("button", { style: Object.assign({}, st.ghostBtn, { minHeight: 44, minWidth: 52, flex: "none" }), "aria-label": p.partNo + " を外す", onClick: () => unlinkPart(p.id) }, "外す")
              ))
            )
          ),
          React.createElement(FormRow, { label: "備考" }, React.createElement("input", { style: st.input, value: f.note, onChange: (e) => setSampleF({ note: e.target.value }) })),
          (parseFloat(f.samplePrice) > 0 && parseFloat(f.qty) > 0) && React.createElement("div", { style: { background: "#f0f8f0", borderRadius: 8, padding: "10px 14px", marginBottom: 12, display: "flex", justifyContent: "space-between" } },
            React.createElement("span", { style: { fontSize: 13, color: "#555" } }, "サンプル代合計"),
            React.createElement("b", null, "¥" + Math.round(parseFloat(f.samplePrice) * parseFloat(f.qty)).toLocaleString())
          ),
          React.createElement("button", { style: Object.assign({}, st.primaryBtn, { opacity: f.partNo && !stepInvalid ? 1 : 0.35 }), disabled: !f.partNo || stepInvalid, onClick: () => saveSample(false) }, "保存する")
        )
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "saidan_report" && ui.saidanForm) {
    const f = ui.saidanForm;
    const part = data.parts.find((p) => p.id === f.partId) || {};
    const plan = normPlan(part.plan);
    const hasPlan = planHasData(part.plan);
    const fabrics = Array.isArray(f.fabrics) ? f.fabrics : [];
    const num = (v) => { const x = parseInt(v, 10); return isNaN(x) ? 0 : x; };

    // 品番マスターに指示枚数が無いときは、まず入力を促す（指示数は品番マスターが情報源）。
    if (!hasPlan) {
      return React.createElement(Shell, null,
        React.createElement(Header, { title: "✂️ 裁断報告書", back: () => set({ screen: "part_detail" }) }),
        React.createElement(Body, null,
          React.createElement("div", { style: { fontSize: 13, color: "#555", marginBottom: 12 } }, part.partNo + (part.partName ? " " + part.partName : "")),
          React.createElement("div", { style: st.card },
            React.createElement("div", { style: { fontSize: 14, fontWeight: 700, marginBottom: 8 } }, "指示枚数が未入力です"),
            React.createElement("div", { style: { fontSize: 13, color: "#666", lineHeight: 1.6, marginBottom: 14 } }, "この品番の色・サイズ別の指示枚数を品番マスターに入力すると、ここに裁断チェック表（生地 × 色 × サイズ）が表示されます。"),
            React.createElement("button", { style: st.primaryBtn, onClick: () => part.kind === "sample" ? openSampleEdit(part) : startEdit(part) }, "品番マスターで指示枚数を入力する")
          )
        ),
        React.createElement(SI)
      );
    }

    // cut は color名/size名でキー付け（色・サイズを入れ替えても対応が崩れにくい）。空名はindexで代替。
    const colKey = (ci) => (plan.colors[ci].name || ("#" + ci));
    const sizeKey = (si) => (plan.sizes[si] || ("#" + si));
    const instructedAt = (ci, si) => num(plan.colors[ci].counts[si]);
    const getCell = (fab, ck, sk) => ((fab.cut || {})[ck] || {})[sk] || { n: "", done: false };
    // 裁断済み判定：チェック済み(done) か、実数が入力されていれば済み扱い。
    const cellDone = (cell) => !!cell.done || (("" + (cell.n == null ? "" : cell.n)).trim() !== "");
    const effCount = (cell, instructed) => { const s = ("" + (cell.n == null ? "" : cell.n)).trim(); if (s !== "") return num(cell.n); return cell.done ? instructed : 0; };

    const updateFabric = (fid, patch) => setSF({ fabrics: fabrics.map((fb) => fb.id === fid ? Object.assign({}, fb, patch) : fb) });
    const removeFabric = (fid) => setSF({ fabrics: fabrics.filter((fb) => fb.id !== fid) });
    const addFabric = (name) => setSF({ fabrics: fabrics.concat([emptySaidanFabric(name)]) });
    // 複数マスの done をまとめて更新（生地ごと・サイズ列ごと・色行ごと・1マスごと で共用）。
    const patchCells = (fid, pairs, cellPatch) => setSF({ fabrics: fabrics.map((fb) => {
      if (fb.id !== fid) return fb;
      const cut = Object.assign({}, fb.cut);
      pairs.forEach((pr) => { const ck = pr[0], sk = pr[1]; const col = Object.assign({}, cut[ck] || {}); col[sk] = Object.assign({ n: "", done: false }, col[sk], cellPatch); cut[ck] = col; });
      return Object.assign({}, fb, { cut });
    }) });
    const setCellField = (fid, ck, sk, patch) => patchCells(fid, [[ck, sk]], patch);
    const groupAllDone = (fab, pairs) => pairs.length > 0 && pairs.every((pr) => cellDone(getCell(fab, pr[0], pr[1])));
    const toggleGroup = (fab, pairs) => { const allDone = groupAllDone(fab, pairs); patchCells(fab.id, pairs, { done: !allDone }); };
    const allPairs = () => { const ps = []; plan.colors.forEach((c, ci) => plan.sizes.forEach((s, si) => ps.push([colKey(ci), sizeKey(si)]))); return ps; };

    const cellW = 58;
    const chkStyle = { width: 22, height: 22, accentColor: "var(--iquta)", cursor: "pointer", flex: "none", margin: 0 };

    return React.createElement(Shell, null,
      React.createElement(Header, { title: "✂️ 裁断報告書", back: () => set({ screen: "part_detail" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: { fontSize: 13, color: "#555", marginBottom: 12 } }, part.partNo + (part.partName ? " " + part.partName : "")),

        React.createElement("div", { style: st.card },
          React.createElement(FormRow, { label: "裁断日" }, React.createElement("input", { style: st.input, type: "date", value: f.date || today(), onChange: (e) => setSF({ date: e.target.value }) })),
          React.createElement(FormRow, { label: "裁断者" }, React.createElement("input", { style: st.input, placeholder: "氏名", value: f.cutter || "", onChange: (e) => setSF({ cutter: e.target.value }) })),
          React.createElement(FormRow, { label: "裁断方法" },
            React.createElement("div", { style: { display: "flex", gap: 8 } },
              SAIDAN_METHODS.map((m) => React.createElement("button", { key: m, style: Object.assign({}, st.assignBtn, f.method === m ? st.assignBtnActive : {}), onClick: () => setSF({ method: m }) }, m))
            )
          ),
          React.createElement(FormRow, { label: "ロット番号" }, React.createElement("input", { style: st.input, placeholder: "例: L2406-01", value: f.lot || "", onChange: (e) => setSF({ lot: e.target.value }) }))
        ),

        React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", margin: "0 2px 8px", lineHeight: 1.6 } }, "各マスの数字は指示数（薄い字）。裁断できたら数を入力するか、指示どおりならチェックを入れてください。行・列・生地の見出しのチェックでまとめて済みにできます。"),

        fabrics.map((fab) => {
          const pairsAll = allPairs();
          let cutSum = 0, planSum = 0;
          plan.colors.forEach((c, ci) => plan.sizes.forEach((s, si) => { const ins = instructedAt(ci, si); planSum += ins; cutSum += effCount(getCell(fab, colKey(ci), sizeKey(si)), ins); }));
          const fabDone = groupAllDone(fab, pairsAll);
          return React.createElement("div", { key: fab.id, style: Object.assign({}, st.card, { padding: 12 }) },
            React.createElement("div", { style: { display: "flex", gap: 8, alignItems: "center", marginBottom: 8 } },
              React.createElement("input", { style: Object.assign({}, st.input, { flex: 1, fontWeight: 700, fontSize: 16 }), placeholder: "生地種類（例: 表地）", value: fab.name, onChange: (e) => updateFabric(fab.id, { name: e.target.value }) }),
              fabrics.length > 1 && React.createElement("button", { style: Object.assign({}, st.ghostBtn, { color: "#c00" }), onClick: () => { if (window.confirm("この生地を削除しますか？")) removeFabric(fab.id); } }, "✕")
            ),
            React.createElement("div", { style: { display: "flex", gap: 8, alignItems: "center", marginBottom: 10 } },
              React.createElement("span", { style: { fontSize: 11, color: "#888", flex: "none" } }, "用尺"),
              React.createElement("input", { style: Object.assign({}, st.input, { padding: "6px 8px" }), placeholder: "〇〇m / 〇人取り", value: fab.yousaku || "", onChange: (e) => updateFabric(fab.id, { yousaku: e.target.value }) })
            ),
            React.createElement("div", { style: { overflowX: "auto", paddingBottom: 4 } },
              React.createElement("div", { style: { display: "inline-block", minWidth: "100%" } },
                React.createElement("div", { style: { display: "flex", gap: 4, marginBottom: 6, alignItems: "flex-end" } },
                  React.createElement("div", { style: { width: 96, minWidth: 96, flex: "none" } },
                    React.createElement("label", { style: { display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: "#888", cursor: "pointer" } },
                      React.createElement("input", { type: "checkbox", style: chkStyle, checked: fabDone, onChange: () => toggleGroup(fab, pairsAll) }), "生地ごと"
                    )
                  ),
                  plan.sizes.map((s, si) => {
                    const colPairs = plan.colors.map((c, ci) => [colKey(ci), sizeKey(si)]);
                    const colDone = groupAllDone(fab, colPairs);
                    return React.createElement("div", { key: si, style: { width: cellW, minWidth: cellW, flex: "none", display: "flex", flexDirection: "column", alignItems: "center", gap: 3 } },
                      React.createElement("div", { style: { fontSize: 12, fontWeight: 700, color: "var(--iquta)" } }, s || "—"),
                      React.createElement("input", { type: "checkbox", style: chkStyle, checked: colDone, onChange: () => toggleGroup(fab, colPairs), title: "この列をまとめて裁断済み" })
                    );
                  })
                ),
                plan.colors.map((c, ci) => {
                  const rowPairs = plan.sizes.map((s, si) => [colKey(ci), sizeKey(si)]);
                  const rowDone = groupAllDone(fab, rowPairs);
                  return React.createElement("div", { key: ci, style: { display: "flex", gap: 4, marginBottom: 4, alignItems: "center" } },
                    React.createElement("div", { style: { width: 96, minWidth: 96, flex: "none", display: "flex", alignItems: "center", gap: 4 } },
                      React.createElement("input", { type: "checkbox", style: chkStyle, checked: rowDone, onChange: () => toggleGroup(fab, rowPairs), title: "この色をまとめて裁断済み" }),
                      React.createElement("span", { style: { fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, c.name || "—")
                    ),
                    plan.sizes.map((s, si) => {
                      const ck = colKey(ci), sk = sizeKey(si);
                      const cell = getCell(fab, ck, sk);
                      const ins = instructedAt(ci, si);
                      const done = cellDone(cell);
                      return React.createElement("div", { key: si, style: { width: cellW, minWidth: cellW, flex: "none", display: "flex", flexDirection: "column", alignItems: "center", gap: 3, background: done ? "#e9f7ec" : "transparent", borderRadius: 8, padding: "3px 2px" } },
                        React.createElement("input", { style: Object.assign({}, st.input, { textAlign: "center", padding: "6px 2px", width: cellW - 6 }), type: "number", min: "0", inputMode: "numeric", placeholder: ins ? ("" + ins) : "0", value: cell.n || "", onChange: (e) => setCellField(fab.id, ck, sk, { n: e.target.value }) }),
                        React.createElement("input", { type: "checkbox", style: chkStyle, checked: !!cell.done, onChange: () => setCellField(fab.id, ck, sk, { done: !cell.done }), title: "指示どおり裁断済み" })
                      );
                    })
                  );
                })
              )
            ),
            React.createElement("div", { style: { fontSize: 12, color: cutSum === planSum ? "var(--iquta)" : "#555", marginTop: 8, textAlign: "right", fontWeight: 600 } }, "裁断 " + cutSum + " / 指示 " + planSum + "枚")
          );
        }),

        React.createElement("div", { style: Object.assign({}, st.card, { padding: 12 }) },
          React.createElement("div", { style: { fontSize: 11, color: "#888", marginBottom: 8 } }, "生地種類を追加"),
          React.createElement("div", { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
            SAIDAN_FABRIC_PRESETS.map((n) => React.createElement("button", { key: n, style: st.assignBtn, onClick: () => addFabric(n) }, "＋ " + n)),
            React.createElement("button", { style: Object.assign({}, st.assignBtn, { fontWeight: 700 }), onClick: () => addFabric("") }, "＋ その他")
          )
        ),

        React.createElement("div", { style: st.card },
          React.createElement(FormRow, { label: "次工程チーム" },
            React.createElement("div", { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
              SAIDAN_NEXT.map((t) => React.createElement("button", { key: t, style: Object.assign({}, st.assignBtn, f.nextTeam === t ? st.assignBtnActive : {}), onClick: () => setSF({ nextTeam: t }) }, t))
            ),
            f.nextTeam === "外注" && React.createElement("input", { style: Object.assign({}, st.input, { marginTop: 8 }), placeholder: "外注先名を入力", value: f.vendorName || "", onChange: (e) => setSF({ vendorName: e.target.value }) })
          ),
          React.createElement(FormRow, { label: "特記事項・申し送り" }, React.createElement("textarea", { style: Object.assign({}, st.input, { minHeight: 70, resize: "vertical", fontFamily: "inherit" }), value: f.note || "", onChange: (e) => setSF({ note: e.target.value }) }))
        ),

        React.createElement("button", { style: st.primaryBtn, onClick: saveSaidan }, "保存する"),
        React.createElement("button", { style: Object.assign({}, st.closeBtn, { background: "#14555a", marginTop: 8 }), onClick: () => printSaidan(f) }, "🖨 印刷 / PDF保存"),
        f.id && React.createElement("button", { style: Object.assign({}, st.closeBtn, { background: "#fff0f0", color: "#c00", marginTop: 8 }), onClick: () => { if (window.confirm("この裁断報告書を削除しますか？")) { deleteSaidan(f.partId); set({ screen: "part_detail" }); } } }, "削除する")
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "kotei_parts") {
    const plist = (data.koteiParts && data.koteiParts.length) ? data.koteiParts : KOTEI_PARTS;
    const commitP = function (arr) { const nd = Object.assign({}, data, { koteiParts: arr }); applyLocal({ koteiParts: arr }, () => gasSave(nd)); };
    const addP = function () { const w = (ui.koteiPartsInput || "").trim(); if (!w) return; if (plist.indexOf(w) < 0) commitP(plist.concat([w])); set({ koteiPartsInput: "" }); };
    const delP = function (w) { commitP(plist.filter(function (x) { return x !== w; })); };
    const reorderP = function (from, to) { if (from == null || from === to) return; const arr = plist.slice(); const item = arr.splice(from, 1)[0]; arr.splice(to, 0, item); commitP(arr); };
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "パーツ名の編集", back: () => set({ screen: "kotei_list" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: { fontSize: 12, color: "#888", marginBottom: 12 } }, "工程表で選ぶパーツ名を、追加・削除・並べ替えできます。ドラッグで順番を変えられます（PC）。ここで変えた内容は全員・全工程表に反映されます。"),
        React.createElement("button", { style: { width: "100%", border: "1px solid #d9d5c8", background: "#fff", color: "#555", borderRadius: 8, padding: 10, fontSize: 12, fontWeight: 700, marginBottom: 12 }, onClick: function () { if (window.confirm("パーツ名の候補を標準の並び（" + KOTEI_PARTS.length + "件）に戻しますか？\n自分で追加した名前は消えますが、工程表で使用中の名前は候補に残り続けます。")) { commitP(KOTEI_PARTS.slice()); } } }, "↺ 標準の並びに戻す"),
        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 16 } },
          React.createElement("input", { style: Object.assign({}, st.input, { flex: 1, marginBottom: 0 }), placeholder: "追加するパーツ名", value: ui.koteiPartsInput, onChange: (e) => set({ koteiPartsInput: e.target.value }), onKeyDown: function (e) { if (e.key === "Enter") addP(); } }),
          React.createElement("button", { style: { border: "none", background: "#0f3d4a", color: "#fff", borderRadius: 8, padding: "0 18px", fontSize: 14, fontWeight: 700 }, onClick: addP }, "追加")
        ),
        React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 8 } },
          plist.map(function (w, i) { return React.createElement("div", {
            key: w, draggable: true,
            onDragStart: function (e) { e.dataTransfer.effectAllowed = "move"; set({ koteiPartsDrag: i }); },
            onDragOver: function (e) { e.preventDefault(); },
            onDrop: function (e) { e.preventDefault(); reorderP(ui.koteiPartsDrag, i); set({ koteiPartsDrag: null }); },
            onDragEnd: function () { set({ koteiPartsDrag: null }); },
            style: { display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid " + (ui.koteiPartsDrag === i ? "#0f3d4a" : "#d9d5c8"), borderRadius: 16, padding: "6px 6px 6px 8px", fontSize: 13, cursor: "grab", background: ui.koteiPartsDrag === i ? "var(--iquta-bg)" : "#fff" }
          },
            React.createElement("span", { style: { color: "#bbb", fontSize: 13, cursor: "grab", userSelect: "none" } }, "⠿"),
            w,
            React.createElement("button", { style: { border: "none", background: "none", color: "#c0271d", fontSize: 16, cursor: "pointer", padding: "0 4px", lineHeight: 1 }, onClick: () => delP(w) }, "✕")
          ); })
        )
      ),
      React.createElement(SI)
    );
  }

  // ── 完了ボックス ────────────────────────────────────────────
  // 完了操作（closedAt）をした品番が自動でここに入る（格納の手作業なし）。
  // 仕分けは既存データから自動: 納品月=deadlineの年月（closedAtの月ではない・決定済み）、
  // 客先=brandName、チーム=assignee。データが欠けている品番は「未設定」グループに入れる（隠さない）。
  if (ui.screen === "kanryo_box") {
    const kbAll = allSummary.filter((p) => p.closedAt);
    const q = (ui.kbSearch || "").trim().toLowerCase();
    const kbFiltered = kbAll.filter((p) => !q || (p.partNo || "").toLowerCase().indexOf(q) >= 0 || (p.partName || "").toLowerCase().indexOf(q) >= 0);
    const kbMode = ui.kbMode || "month";
    const teamLabel = (p) => p.assigneeType === "outsource" ? "外注: " + (p.vendorName || "未設定") : ((p.assignee && p.assignee !== "未割当") ? p.assignee : "チーム未設定");
    const keyOf = (p) => {
      if (kbMode === "month") return (p.deadline || "").slice(0, 7) || "納期未設定";
      if (kbMode === "brand") return p.brandName || "客先未設定";
      return teamLabel(p);
    };
    const labelOf = (k) => kbMode === "month" ? ymLabel(k) : k;
    const groups = groupByKey(kbFiltered, keyOf);
    const keys = Object.keys(groups);
    if (kbMode === "month") keys.sort().reverse(); else keys.sort((a, b) => a.localeCompare(b, "ja"));
    // 表示切替直後（kbOpen=null）は先頭グループのみ開いた状態
    const openMap = ui.kbOpen || (keys.length ? { [keys[0]]: true } : {});
    const modeBtn = (m, label) => React.createElement("button", {
      key: m,
      style: { height: 44, padding: "0 18px", borderRadius: 22, fontSize: 14, cursor: "pointer", border: "1px solid " + (kbMode === m ? "var(--iquta)" : "var(--line)"), background: kbMode === m ? "var(--iquta)" : "#fff", color: kbMode === m ? "#fff" : "var(--ink)", fontWeight: kbMode === m ? 700 : 400 },
      onClick: () => set({ kbMode: m, kbOpen: null }),
    }, label);
    // 「戻す」は既存の完了操作の逆＝reopenPart（closedAtクリア→updatePart）をそのまま使う。確認ダイアログを1回挟む
    const restorePart = (p) => { if (window.confirm(p.partNo + " を進行中に戻しますか？")) reopenPart(p.id); };
    const tagStyle = { display: "inline-block", fontSize: 11, padding: "2px 8px", borderRadius: 10, background: "var(--iquta-bg)", color: "var(--iquta)", marginRight: 4, marginTop: 2 };
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "完了ボックス", back: () => set({ screen: "home" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap", alignItems: "center" } },
          modeBtn("month", "納品月別"), modeBtn("brand", "客先別"), modeBtn("team", "チーム別"),
          React.createElement("button", {
            style: { height: 44, padding: "0 18px", borderRadius: 22, fontSize: 14, cursor: "pointer", border: "1px solid var(--iquta)", background: "var(--iquta-bg)", color: "var(--iquta)", fontWeight: 700 },
            onClick: () => set({ screen: "kanryo_analysis" }),
          }, "📊 分析"),
          React.createElement("input", { style: Object.assign({}, st.input, { marginLeft: "auto", width: 220, maxWidth: "100%", height: 44 }), placeholder: "品番・品名で検索", value: ui.kbSearch || "", onChange: (e) => set({ kbSearch: e.target.value }) })
        ),
        keys.length === 0 && React.createElement("div", { style: { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, padding: 24, textAlign: "center", color: "var(--soft)", fontSize: 14 } }, "該当する完了品番はありません"),
        keys.map((k) => {
          const items = groups[k];
          const totalQty = items.reduce((a, p) => a + (p.qty || 0), 0);
          // 売上は既存集計の totalSales（unitPrice×qty）を再利用（重複実装しない）
          const sales = items.reduce((a, p) => a + (p.totalSales || 0), 0);
          const open = !!openMap[k];
          return React.createElement("div", { key: k, style: { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, marginBottom: 10, overflow: "hidden" } },
            React.createElement(GroupHead, { open, label: labelOf(k), onClick: () => set({ kbOpen: Object.assign({}, openMap, { [k]: !open }) }) },
              React.createElement("span", { style: { color: "var(--ink)", fontWeight: 700 } }, items.length + "件"),
              " / " + totalQty + "枚",
              React.createElement("br"),
              "売上 ¥" + Math.round(sales).toLocaleString()
            ),
            open && React.createElement("div", { style: { borderTop: "1px solid var(--line)" } },
              // 行タップでその品番の詳細分析（グラフ）画面へ。kaDetailFromで戻り先を完了ボックスに指定
              items.map((p) => React.createElement("div", { key: p.id, style: { display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", borderBottom: "1px solid var(--line-soft)", flexWrap: "wrap", cursor: "pointer" }, onClick: () => set({ screen: "kanryo_analysis_detail", kaDetailId: p.id, kaDetailFrom: "kanryo_box" }) },
                React.createElement("div", { style: { fontWeight: 700, fontSize: 14, minWidth: 130 } }, (p.kind === "sample" ? "✂ " : "") + p.partNo),
                React.createElement("div", { style: { color: "var(--soft)", fontSize: 13, flex: 1, minWidth: 140 } },
                  p.partName || "",
                  React.createElement("br"),
                  React.createElement("span", { style: tagStyle }, p.brandName || "客先未設定"),
                  React.createElement("span", { style: tagStyle }, teamLabel(p))
                ),
                React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", textAlign: "right", lineHeight: 1.5 } },
                  "納期 " + (p.deadline || "-"),
                  React.createElement("br"),
                  "完了 " + (p.closedAt || "-") + " / " + (p.qty || 0) + "枚"
                ),
                // 「戻す」ボタンは行タップ（詳細へ）と別の操作なので、クリックが行に伝わらないよう止める
                React.createElement("button", { style: { minHeight: 44, padding: "0 12px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff", fontSize: 12, color: "var(--soft)", cursor: "pointer", flex: "none" }, onClick: (e) => { e.stopPropagation(); restorePart(p); } }, "戻す"),
                React.createElement("div", { style: { fontSize: 18, color: "var(--faint)", flex: "none" } }, "›")
              ))
            )
          );
        })
      ),
      React.createElement(SI)
    );
  }

  // ── 完了分析 ────────────────────────────────────────────────
  // 完了ボックスの一覧をさらに「稼ぎの良し悪し」で見る画面。新しい集計は作らず、
  // allSummary が既に持つ totalSales(単価×枚数)・totalHours(作業記録の合計時間)を再利用する。
  // totalHours は作業記録の hours 合計なので、縫製以外の作業も含む「品番にかかった全時間」。
  // 【1時間当たりの計算】単価にはプリーツ加工賃(pleatsPrice)が含まれるが、作業記録の時間は
  // 縫製の時間でプリーツ加工の時間は入っていない。そのままだとプリーツ品の1時間当たりが
  // 不当に高く出るため、生産価値画面(koteiValue)と同じく「縫製工賃 = 単価 − プリーツ加工賃」
  // で計算する。売上表示は会社の売上なので総額(単価×枚数)のまま。
  if (ui.screen === "kanryo_analysis") {
    const kaAll = allSummary.filter((p) => p.closedAt);
    const teamLabel = (p) => p.assigneeType === "outsource" ? "外注: " + (p.vendorName || "未設定") : ((p.assignee && p.assignee !== "未割当") ? p.assignee : "チーム未設定");
    const tagStyle = { display: "inline-block", fontSize: 11, padding: "2px 8px", borderRadius: 10, background: "var(--iquta-bg)", color: "var(--iquta)", marginRight: 4, marginTop: 2 };
    // 絞り込み（チーム→客先→期間）は共有出力画面と同じ関数を使う（DRY・数字を絶対にズレさせない）
    const kaFilterResult = kanryoFiltered(kaAll, ui);
    const kaTeamFiltered = kaFilterResult.teamFiltered, kaBrandFiltered = kaFilterResult.brandFiltered, kaFiltered = kaFilterResult.filtered;
    // 客先(ブランド)の選択肢はチーム絞り込み後の対象から作る（選んでも0件にならないように）。
    // brandIdが無い品番が対象に含まれる場合だけ「客先未設定」も選べるようにする
    const kaBrandOptions = (() => {
      const map = {};
      let hasNone = false;
      kaTeamFiltered.forEach((p) => { if (p.brandId) map[p.brandId] = p.brandName || "客先未設定"; else hasNone = true; });
      const arr = Object.keys(map).map((id) => ({ id: id, name: map[id] })).sort((a, b) => a.name.localeCompare(b.name, "ja"));
      if (hasNone) arr.push({ id: "none", name: "客先未設定" });
      return arr;
    })();
    // 期間・月は完了日(closedAt)基準（社長決定）。選択肢は客先絞り込み後の対象から作る（選んでも0件にならないように）
    const kaMonths = Array.from(new Set(kaBrandFiltered.map((p) => (p.closedAt || "").slice(0, 7)).filter(Boolean))).sort().reverse();
    // 並び順: 完了日順は単純降順。時間当たり順は「時間記録がある品番だけ」を高い順に並べ、記録なしは末尾にまとめる
    let kaSorted;
    if (ui.kaSort === "rate") {
      const withHours = kaFiltered.filter((p) => p.totalHours > 0).sort((a, b) => sewRateOf(b) - sewRateOf(a));
      const noHours = kaFiltered.filter((p) => p.totalHours === 0).sort((a, b) => (b.closedAt || "").localeCompare(a.closedAt || ""));
      kaSorted = withHours.concat(noHours);
    } else {
      kaSorted = kaFiltered.slice().sort((a, b) => (b.closedAt || "").localeCompare(a.closedAt || ""));
    }
    // 合計カード用の集計（絞り込み後）も共有出力画面と同じ関数を使う
    const kaTotals = kanryoTotals(kaFiltered);
    const kaCount = kaTotals.count, kaTotalQty = kaTotals.totalQty, kaTotalSales = kaTotals.totalSales, kaTotalHours = kaTotals.totalHours;
    const kaWithHours = kaTotals.withHours, kaAvgRate = kaTotals.avgRate;
    // 総時間の表示: 小数1桁までだが、ちょうど整数なら整数で表示（見た目をすっきりさせる）
    const fmtHours = (h) => { const r = Math.round(h * 10) / 10; return (Number.isInteger(r) ? "" + r : r.toFixed(1)) + "h"; };
    // チームは複数選択。「全体」= 何も選んでいない状態（kaTeams が空）。チームをタップで追加/解除、全部解除すると「全体」に戻る
    const kaTeams = ui.kaTeams || [];
    const kaTeamBtn = (team, label, color) => {
      const active = team === "all" ? kaTeams.length === 0 : kaTeams.indexOf(team) >= 0;
      const next = team === "all" ? [] : (active ? kaTeams.filter((t) => t !== team) : kaTeams.concat([team]));
      return React.createElement("button", {
        key: team,
        style: { height: 44, padding: "0 16px", borderRadius: 22, fontSize: 14, cursor: "pointer", border: "1px solid " + (active ? color : "var(--line)"), background: active ? color : "#fff", color: active ? "#fff" : "var(--ink)", fontWeight: active ? 700 : 400, flex: "none" },
        onClick: () => set({ kaTeams: next, kaMonth: "all", kaBrand: "all" }),
      }, (team !== "all" && active ? "✓ " : "") + label);
    };
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "完了分析", back: () => set({ screen: "kanryo_box" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap", alignItems: "center" } },
          kaTeamBtn("all", "全体", "var(--iquta)"),
          TEAMS.map((t) => kaTeamBtn(t, t, TEAM_COLORS[t])),
          kaTeams.length > 0 && React.createElement("span", { style: { fontSize: 11, color: "var(--soft)" } }, "複数選択できます")
        ),
        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap", alignItems: "center" } },
          React.createElement("select", { style: Object.assign({}, st.input, { height: 44, width: 160, maxWidth: "100%" }), value: ui.kaBrand, onChange: (e) => set({ kaBrand: e.target.value, kaMonth: "all" }) },
            React.createElement("option", { value: "all" }, "全客先"),
            kaBrandOptions.map((b) => React.createElement("option", { key: b.id, value: b.id }, b.name))
          ),
          React.createElement("select", { style: Object.assign({}, st.input, { height: 44, width: 180, maxWidth: "100%" }), value: ui.kaMonth, onChange: (e) => set({ kaMonth: e.target.value }) },
            React.createElement("option", { value: "all" }, "全期間"),
            kaMonths.map((m) => React.createElement("option", { key: m, value: m }, m.slice(0, 4) + "年" + (+m.slice(5)) + "月")),
            React.createElement("option", { value: "custom" }, "期間を指定…")
          ),
          React.createElement("button", {
            style: { height: 44, padding: "0 16px", borderRadius: 22, fontSize: 14, cursor: "pointer", border: "1px solid var(--line)", background: "#fff", color: "var(--ink)" },
            onClick: () => set({ kaSort: ui.kaSort === "closed" ? "rate" : "closed" }),
          }, ui.kaSort === "closed" ? "並び順: 完了日順" : "並び順: 時間当たり順"),
          // 客先などへの共有用に、この絞り込み条件のまま印刷向けレイアウトで出力する画面へ（フィルタはui state経由でそのまま引き継ぐ）
          React.createElement("button", {
            style: { height: 44, padding: "0 16px", borderRadius: 22, fontSize: 14, cursor: "pointer", border: "1px solid var(--line)", background: "#fff", color: "var(--ink)" },
            onClick: () => set({ screen: "kanryo_share", kaShareMoney: true }),
          }, "共有用に出力")
        ),
        // 「期間を指定…」選択時だけ表示する完了日の範囲指定（他の選択肢に戻してもkaFrom/kaToの値は残したままでよい）
        ui.kaMonth === "custom" && React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap", alignItems: "center" } },
          React.createElement("input", { type: "date", style: Object.assign({}, st.input, { height: 44, width: 150 }), value: ui.kaFrom, onChange: (e) => set({ kaFrom: e.target.value }) }),
          React.createElement("span", { style: { color: "var(--soft)" } }, "〜"),
          React.createElement("input", { type: "date", style: Object.assign({}, st.input, { height: 44, width: 150 }), value: ui.kaTo, onChange: (e) => set({ kaTo: e.target.value }) })
        ),
        // 合計カード: 品番ごとの白い行と一目で区別できるよう、濃い青の塗りつぶし＋白文字にする
        React.createElement("div", { style: { background: "var(--iquta)", borderRadius: 12, padding: "14px 16px", marginBottom: 14, color: "#fff" } },
          React.createElement("div", { style: { fontSize: 12, fontWeight: 700, letterSpacing: 1, marginBottom: 10, display: "flex", alignItems: "center", gap: 8 } },
            "合計",
            React.createElement("span", { style: { fontWeight: 400, fontSize: 11, color: "rgba(255,255,255,.8)" } }, kaCount + "件 / " + kaTotalQty + "枚")
          ),
          React.createElement("div", { style: { display: "flex", gap: 24, flexWrap: "wrap", alignItems: "flex-end" } },
            React.createElement("div", null,
              React.createElement("div", { style: { fontSize: 11, color: "rgba(255,255,255,.8)" } }, "売上合計"),
              React.createElement("div", { style: { fontSize: 18, fontWeight: 700 } }, "¥" + Math.round(kaTotalSales).toLocaleString())
            ),
            React.createElement("div", null,
              React.createElement("div", { style: { fontSize: 11, color: "rgba(255,255,255,.8)" } }, "総作業時間"),
              React.createElement("div", { style: { fontSize: 18, fontWeight: 700 } }, fmtHours(kaTotalHours))
            ),
            React.createElement("div", null,
              React.createElement("div", { style: { fontSize: 11, color: "rgba(255,255,255,.8)" } }, "1時間当たり"),
              React.createElement("div", { style: { fontSize: 22, fontWeight: 700 } }, kaAvgRate !== null ? "¥" + Math.round(kaAvgRate).toLocaleString() : "—")
            )
          ),
          // 総作業時間は「完了月」で集めた数字。月の稼働時間と読み違えやすいので、必ず一行で断っておく
          React.createElement("div", { style: { fontSize: 11, color: "rgba(255,255,255,.9)", marginTop: 10, lineHeight: 1.6 } }, KA_HOURS_NOTE),
          kaAvgRate !== null && React.createElement("div", { style: { fontSize: 10, color: "rgba(255,255,255,.75)", marginTop: 8 } }, "※プリーツ加工賃を除いた縫製工賃で計算" + (kaWithHours.length < kaCount ? "（時間記録のある" + kaWithHours.length + "件）" : ""))
        ),
        kaSorted.length === 0 && React.createElement("div", { style: { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, padding: 24, textAlign: "center", color: "var(--soft)", fontSize: 14 } }, "該当する完了品番はありません"),
        kaSorted.length > 0 && React.createElement("div", { style: { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, overflow: "hidden" } },
          kaSorted.map((p) => React.createElement("div", { key: p.id, style: { display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", borderBottom: "1px solid var(--line-soft)", flexWrap: "wrap", cursor: "pointer" }, onClick: () => set({ screen: "kanryo_analysis_detail", kaDetailId: p.id, kaDetailFrom: "kanryo_analysis" }) },
            React.createElement("div", { style: { flex: 1, minWidth: 150 } },
              React.createElement("div", { style: { fontWeight: 700, fontSize: 15 } }, (p.kind === "sample" ? "✂ " : "") + p.partNo),
              React.createElement("div", { style: { color: "var(--soft)", fontSize: 13 } }, p.partName || ""),
              React.createElement("div", { style: { marginTop: 2 } },
                React.createElement("span", { style: tagStyle }, p.brandName || "客先未設定"),
                React.createElement("span", { style: tagStyle }, teamLabel(p))
              )
            ),
            React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", textAlign: "right", lineHeight: 1.5, minWidth: 120 } },
              "完了 " + (p.closedAt || "-"),
              React.createElement("br"),
              "¥" + Math.round(p.unitPrice || 0).toLocaleString() + " × " + (p.qty || 0) + "枚"
            ),
            React.createElement("div", { style: { textAlign: "right", minWidth: 110 } },
              React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, "売上 ¥" + Math.round(p.totalSales || 0).toLocaleString()),
              p.totalHours > 0
                ? React.createElement("div", null,
                    // 1時間当たりは縫製工賃ベース（プリーツ加工賃を除く）
                    React.createElement("div", { style: { fontSize: 16, fontWeight: 700, color: "var(--iquta)" } }, "¥" + Math.round(sewRateOf(p)).toLocaleString() + "/h"),
                    React.createElement("div", { style: { fontSize: 12, color: "var(--soft)" } }, fmtHours(p.totalHours))
                  )
                : React.createElement("div", { style: { fontSize: 12, color: "var(--soft)" } }, "時間記録なし")
            ),
            React.createElement("div", { style: { fontSize: 18, color: "var(--faint)", flex: "none" } }, "›")
          ))
        )
      ),
      React.createElement(SI)
    );
  }

  // ── 完了分析：共有用に出力 ────────────────────────────────────
  // 完了分析画面と同じ絞り込み・集計関数(kanryoFiltered/kanryoTotals/sewSalesOf/sewRateOf)を
  // そのまま再利用し、印刷向けのレイアウトに並べ替えるだけの画面（新しい集計は一切作らない）。
  // 「金額なし」は表示専用の指数変換（最も稼ぎの良い品番=100）で、集計のやり直しはしない。
  if (ui.screen === "kanryo_share") {
    const kaAll = allSummary.filter((p) => p.closedAt);
    const filterResult = kanryoFiltered(kaAll, ui);
    // 印刷(共有用出力)では売上0円（単価未入力）の品番を集計・一覧から外す（社長決定 2026-11-02）。
    // 画面の完了分析には影響させない。何件外したかは出力内に注記する
    const unpriced = filterResult.filtered.filter((p) => !((p.unitPrice || 0) > 0));
    const filtered = filterResult.filtered.filter((p) => (p.unitPrice || 0) > 0);
    const t = kanryoTotals(filtered);
    const sewSalesSum = filtered.reduce((a, p) => a + sewSalesOf(p), 0);
    // 並び順は完了分析画面のkaSort==="rate"と同じルール（時間記録のある品番を高い順→記録なしは完了日順で末尾）
    const withHours = filtered.filter((p) => p.totalHours > 0).sort((a, b) => sewRateOf(b) - sewRateOf(a));
    const noHours = filtered.filter((p) => !(p.totalHours > 0)).sort((a, b) => (b.closedAt || "").localeCompare(a.closedAt || "")); // 時間が不正値の品番も一覧から落とさない
    const sorted = withHours.concat(noHours);
    const topRate = withHours.length > 0 ? sewRateOf(withHours[0]) : 0; // 指数モードの分母（最も高い品番=100）
    const money = ui.kaShareMoney;
    // 総時間の表示: 小数1桁までだが、ちょうど整数なら整数で表示（完了分析画面のfmtHoursと同じ考え方）
    const fmtHours = (h) => { const r = Math.round(h * 10) / 10; return (Number.isInteger(r) ? "" + r : r.toFixed(1)) + "h"; };
    // 指数（金額なしモード）: この出力内で最も高い品番の1時間当たりを100とした相対値。表示専用の変換のみ
    const idxOf = (p) => topRate > 0 ? Math.round(sewRateOf(p) / topRate * 100) : null;
    // 1時間当たり列の表示（金額あり=円、金額なし=指数、時間記録なしは文言）を一覧・表で共通に使う
    const rateLabel = (p) => {
      if (!(p.totalHours > 0)) return "時間記録なし";
      if (money) return "¥" + Math.round(sewRateOf(p)).toLocaleString() + "/h";
      const idx = idxOf(p);
      return idx == null ? "—" : "" + idx;
    };
    // 客先ラベル: 絞り込み後の品番のbrandNameから解決（0件のときはbrand一覧から探す）
    const brandLabel = ui.kaBrand === "all" ? "全客先"
      : ui.kaBrand === "none" ? "客先未設定"
      : (filtered[0] && filtered[0].brandName) || ((data.brands || []).find((b) => b.id === ui.kaBrand) || {}).name || "客先未設定";
    const periodLabel = ui.kaMonth === "all" ? "全期間"
      : ui.kaMonth === "custom" ? (ui.kaFrom || "") + "〜" + (ui.kaTo || "")
      : ui.kaMonth.slice(0, 4) + "年" + (+ui.kaMonth.slice(5)) + "月";
    const statCardStyle = { flex: "1 1 140px", background: "#f7f9ff", border: "1px solid var(--line)", borderRadius: 10, padding: "10px 14px" };
    const statCardBlue = Object.assign({}, statCardStyle, { background: "var(--iquta-bg)" });
    const thBase = { padding: "8px 10px", fontSize: 10.5, fontWeight: 700, whiteSpace: "nowrap", borderBottom: "1px solid var(--line)", background: "var(--paper)", textAlign: "right" };
    const th = (label, align) => React.createElement("th", { key: label, style: Object.assign({}, thBase, { textAlign: align || "right" }) }, label);
    const tdBase = { padding: "9px 10px", fontSize: 12.5, whiteSpace: "nowrap", borderBottom: "1px solid var(--line-soft)", textAlign: "right", fontVariantNumeric: "tabular-nums" };
    const td = (val, align) => React.createElement("td", { style: Object.assign({}, tdBase, { textAlign: align || "right" }) }, val);
    const toggleBtnStyle = (active) => ({ height: 44, padding: "0 16px", fontSize: 14, cursor: "pointer", border: "none", background: active ? "var(--iquta)" : "#fff", color: active ? "#fff" : "var(--ink)", fontWeight: active ? 700 : 400 });
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "共有用に出力", back: () => set({ screen: "kanryo_analysis" }) }),
      React.createElement(Body, null,
        // コントロールバー: Shell/Header/このバー自体はprint-areaの外なので、印刷時は自動的に除外される
        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap", alignItems: "center" } },
          React.createElement("div", { style: { display: "flex", border: "1px solid var(--line)", borderRadius: 22, overflow: "hidden" } },
            React.createElement("button", { style: toggleBtnStyle(money), onClick: () => set({ kaShareMoney: true }) }, "金額あり"),
            React.createElement("button", { style: toggleBtnStyle(!money), onClick: () => set({ kaShareMoney: false }) }, "金額なし")
          ),
          React.createElement("button", { style: { height: 44, padding: "0 16px", borderRadius: 22, fontSize: 14, cursor: "pointer", border: "1px solid var(--line)", background: "#fff", color: "var(--ink)" }, onClick: () => window.print() }, "🖨 印刷 / PDF保存")
        ),
        React.createElement("div", { className: "print-area", style: { fontFamily: "'BIZ UDPGothic','BIZ UDGothic','Hiragino Kaku Gothic ProN','Noto Sans JP',sans-serif", background: "#fff", padding: 16, borderRadius: 12, border: "1px solid var(--line)" } },
          React.createElement("div", { style: { fontSize: 18, fontWeight: 700, marginBottom: 4 } }, "完了品番 実績レポート"),
          // 条件行: 承認済みモックの表記に統一（対象: チーム / 客先 / 期間(完了日基準) ・ 出力日 YYYY-MM-DD）
          React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginBottom: 16 } },
            "対象: " + ((ui.kaTeams || []).length === 0 ? "全体" : ui.kaTeams.join("・")) + " / " + brandLabel + " / " + periodLabel + "(完了日基準)" + " ・ 出力日 " + today()
          ),
          unpriced.length > 0 && React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginTop: -10, marginBottom: 14 } },
            "※単価未入力(売上0円)の品番 " + unpriced.length + "件は集計・一覧から除外"
          ),
          // サマリーカード
          React.createElement("div", { style: { display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 20 } },
            React.createElement("div", { style: statCardStyle },
              React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "完了品番数"),
              React.createElement("div", { style: { fontSize: 18, fontWeight: 700 } }, t.count + "件")
            ),
            React.createElement("div", { style: statCardStyle },
              React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "枚数合計"),
              React.createElement("div", { style: { fontSize: 18, fontWeight: 700 } }, t.totalQty + "枚")
            ),
            React.createElement("div", { style: statCardStyle },
              React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "総作業時間"),
              React.createElement("div", { style: { fontSize: 18, fontWeight: 700 } }, fmtHours(t.totalHours))
            ),
            money
              ? React.createElement(React.Fragment, null,
                  React.createElement("div", { style: statCardStyle },
                    React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "縫製売上"),
                    React.createElement("div", { style: { fontSize: 18, fontWeight: 700 } }, "¥" + Math.round(sewSalesSum).toLocaleString())
                  ),
                  React.createElement("div", { style: statCardBlue },
                    React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "1時間当たり"),
                    React.createElement("div", { style: { fontSize: 18, fontWeight: 700, color: "var(--iquta)" } }, t.avgRate != null ? "¥" + Math.round(t.avgRate).toLocaleString() : "—")
                  )
                )
              : React.createElement("div", { style: statCardBlue },
                  React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "平均指数"),
                  React.createElement("div", { style: { fontSize: 18, fontWeight: 700, color: "var(--iquta)" } }, (t.avgRate != null && topRate > 0) ? Math.round(t.avgRate / topRate * 100) : "—")
                )
          ),
          // 横棒グラフ: 品番別 1時間当たり（時間記録のある品番のみ・高い順）
          withHours.length > 0 && React.createElement("div", { style: { marginBottom: 20 } },
            React.createElement("div", { style: { fontSize: 13, fontWeight: 700, marginBottom: 10 } }, "品番別 1時間当たり(縫製工賃ベース・高い順)"),
            withHours.map((p) => {
              const pct = topRate > 0 ? Math.max(2, Math.round(sewRateOf(p) / topRate * 100)) : 2;
              return React.createElement("div", { key: p.id, style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8 } },
                React.createElement("div", { style: { width: 110, flex: "none", fontSize: 12, color: "var(--ink)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, p.partNo),
                React.createElement("div", { style: { flex: 1, background: "var(--iquta-bg)", borderRadius: "0 4px 4px 0", overflow: "hidden" } },
                  React.createElement("div", { style: { width: pct + "%", height: 18, borderRadius: "0 4px 4px 0", background: "var(--iquta)" } })
                ),
                React.createElement("div", { style: { width: 70, flex: "none", textAlign: "right", fontSize: 11, color: "var(--ink)" } }, rateLabel(p))
              );
            })
          ),
          // 一覧表
          sorted.length > 0 && React.createElement(React.Fragment, null,
            React.createElement("div", { style: { fontSize: 13, fontWeight: 700, marginBottom: 10 } }, "品番一覧"),
            React.createElement("div", { className: "ka-tablescroll", style: { overflowX: "auto", WebkitOverflowScrolling: "touch" } },
              React.createElement("table", { style: { borderCollapse: "collapse", width: "100%", minWidth: money ? 610 : 530 } },
                React.createElement("thead", null, React.createElement("tr", null,
                  th("品番", "left"), th("客先", "left"), th("チーム", "left"), th("枚数"), th("時間"),
                  money && th("売上"),
                  th("1時間当たり")
                )),
                React.createElement("tbody", null, sorted.map((p) => React.createElement("tr", { key: p.id },
                  td(p.partNo, "left"),
                  td(p.brandName || "客先未設定", "left"),
                  td(shareTeamLabel(p), "left"), // 担当チーム（A・B・C・サンプル・外注）
                  td((p.qty || 0) + "枚"),
                  td(p.totalHours > 0 ? fmtHours(p.totalHours) : "—"),
                  money && td("¥" + Math.round(sewSalesOf(p)).toLocaleString()),
                  td(rateLabel(p))
                )))
              )
            )
          ),
          sorted.length === 0 && React.createElement("div", { style: { textAlign: "center", color: "var(--soft)", fontSize: 14, padding: 24 } }, unpriced.length > 0 ? "単価の入った完了品番はありません" : "該当する完了品番はありません"),
          // 注記: 承認済みモックの文言に統一（金額なし時は指数の説明のみ）
          React.createElement("div", { style: { fontSize: 10.5, color: "var(--faint)", marginTop: 10, lineHeight: 1.7 } },
            // 総作業時間の意味（金額あり・なしの両方で出す）
            React.createElement("div", null, KA_HOURS_NOTE),
            money
              ? "※1時間当たりは縫製工賃ベース((単価−プリーツ加工賃)×枚数÷総作業時間)。時間記録のない品番(外注等)は合計の1時間当たりから除外。"
              : "指数はこの出力内で最も高い品番の1時間当たりを100とした相対値"
          )
        )
      ),
      React.createElement(SI)
    );
  }

  // ── 完了分析：品番タップで開く詳細グラフ画面 ──────────────────
  // allSummary が持つ totalSales/totalHours/workerMap/recs/brandName/vendorNameを
  // そのまま使う（DRY・再集計しない）。工程別グラフだけ koteiRecords から個別に集計する。
  // 1時間当たりは完了分析一覧と同じく縫製工賃ベース（単価−プリーツ加工賃）で計算する。
  if (ui.screen === "kanryo_analysis_detail") {
    const p = allSummary.find((x) => x.id === ui.kaDetailId);
    if (!p) {
      return React.createElement(Shell, null,
        React.createElement(Header, { title: "完了分析", back: () => set({ screen: ui.kaDetailFrom || "kanryo_analysis", kaDetailId: null, kaDetailFrom: null }) }),
        React.createElement(Body, null,
          React.createElement("div", { style: { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, padding: 24, textAlign: "center", color: "var(--soft)", fontSize: 14 } }, "品番が見つかりません")
        ),
        React.createElement(SI)
      );
    }
    // 完了分析画面と同じ見た目のタグ（客先／チーム or 外注）
    const teamLabel = (x) => x.assigneeType === "outsource" ? "外注: " + (x.vendorName || "未設定") : ((x.assignee && x.assignee !== "未割当") ? x.assignee : "チーム未設定");
    const tagStyle = { display: "inline-block", fontSize: 11, padding: "2px 8px", borderRadius: 10, background: "var(--iquta-bg)", color: "var(--iquta)", marginRight: 4, marginTop: 2 };
    // 総時間の表示: 小数1桁までだが、ちょうど整数なら整数で表示（完了分析画面のfmtHoursと同じ考え方）
    const fmtHours = (h) => { const r = Math.round(h * 10) / 10; return (Number.isInteger(r) ? "" + r : r.toFixed(1)) + "h"; };
    // 縫製売上(プリーツ加工賃を除く)ベースの1時間当たり（完了分析一覧と同じ計算＝共通関数）
    const sewUnit = Math.max(0, (p.unitPrice || 0) - (p.pleatsPrice || 0));
    const sewRateV = sewRateOf(p);
    // カード見出しの共通スタイル
    const cardStyle = { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, padding: "14px 16px", marginBottom: 14 };
    const cardTitle = { fontSize: 13, fontWeight: 700, marginBottom: 10 };
    // 横棒1行（工程別・担当者別で共通利用）: ラベル + 棒 + 値
    const hBarRow = (key, label, v, maxV) => {
      const pct = Math.max(2, Math.round((v / maxV) * 100));
      return React.createElement("div", { key: key, style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8 } },
        React.createElement("div", { style: { width: 110, flex: "none", fontSize: 12, color: "var(--ink)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, label),
        React.createElement("div", { style: { flex: 1, background: "var(--iquta-bg)", borderRadius: "0 4px 4px 0", overflow: "hidden" } },
          React.createElement("div", { style: { width: pct + "%", height: 18, borderRadius: "0 4px 4px 0", background: "var(--iquta)" } })
        ),
        React.createElement("div", { style: { width: 48, flex: "none", textAlign: "right", fontSize: 11, color: "var(--ink)" } }, fmtHours(v))
      );
    };
    // ── グラフ1: 工程別時間 ── koteiRecordsをpartIdで絞り、stepNameごとにΣ(stepSec×qty)を集計
    // stepSec は工程1回（1枚あたり）の実測秒数なので、qty枚分を掛けて合計秒数を出し、時間に換算する
    const koteiOfPart = (data.koteiRecords || []).filter((r) => r.partId === p.id);
    const stepMap = {};
    for (const r of koteiOfPart) {
      const sec = (r.stepSec || 0) * (r.qty || 0);
      stepMap[r.stepName] = (stepMap[r.stepName] || 0) + sec / 3600;
    }
    const stepBars = Object.keys(stepMap).map((name) => ({ name: name, hours: stepMap[name] })).sort((a, b) => b.hours - a.hours);
    const stepMaxV = Math.max.apply(null, stepBars.map((s) => s.hours).concat([1]));
    const stepTotal = stepBars.reduce((a, s) => a + s.hours, 0);
    // ── グラフ2: 日別作業時間 ── p.recsをdateごとにΣhours、日付昇順
    const dayMap = {};
    for (const r of p.recs) dayMap[r.date] = (dayMap[r.date] || 0) + r.hours;
    const dayBars = Object.keys(dayMap).sort().map((d) => ({ date: d, hours: dayMap[d] }));
    const dayMaxV = Math.max.apply(null, dayBars.map((d) => d.hours).concat([1]));
    const dayScroll = dayBars.length > 15;
    // 日付ラベル「M/D」（本数が多い時は間引いて表示）
    const dayLabel = (ds) => { const parts = (ds || "").split("-"); return parts.length === 3 ? (+parts[1]) + "/" + (+parts[2]) : ds; };
    // ── グラフ3: 担当者別時間 ── p.workerMapを時間降順
    const workerBars = Object.keys(p.workerMap).map((name) => ({ name: name, hours: p.workerMap[name] })).sort((a, b) => b.hours - a.hours);
    const workerMaxV = Math.max.apply(null, workerBars.map((w) => w.hours).concat([1]));
    return React.createElement(Shell, null,
      React.createElement(Header, { title: p.partNo, back: () => set({ screen: ui.kaDetailFrom || "kanryo_analysis", kaDetailId: null, kaDetailFrom: null }) }),
      React.createElement(Body, null,
        // 印刷ボタン: 画面のグラフをそのままの見た目で印刷/PDF保存する（.print-area の外なので印刷時は自動的に除外される）
        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end" } },
          React.createElement("button", { style: { height: 44, padding: "0 16px", borderRadius: 22, fontSize: 14, cursor: "pointer", border: "1px solid var(--line)", background: "#fff", color: "var(--ink)" }, onClick: () => window.print() }, "🖨 印刷 / PDF保存")
        ),
        // 以下のカード（成績・工程別・日別・担当者別）を print-area で囲み、画面表示のまま印刷対象にする
        React.createElement("div", { className: "print-area" },
        // 印刷時のみ見出し（画面では Header に品番が出ているので非表示）
        React.createElement("div", { className: "print-only", style: { fontSize: 18, fontWeight: 700, marginBottom: 2 } }, "完了分析　" + p.partNo),
        React.createElement("div", { className: "print-only", style: { fontSize: 11, color: "var(--soft)", marginBottom: 12 } }, "出力日 " + today()),
        // 成績カード
        React.createElement("div", { style: cardStyle },
          React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, p.partName || ""),
          React.createElement("div", { style: { marginTop: 2, marginBottom: 8 } },
            React.createElement("span", { style: tagStyle }, p.brandName || "客先未設定"),
            React.createElement("span", { style: tagStyle }, teamLabel(p))
          ),
          React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginBottom: 10 } }, "完了 " + (p.closedAt || "-") + "　納期 " + (p.deadline || "-")),
          React.createElement("div", { style: { display: "flex", gap: 20, flexWrap: "wrap" } },
            React.createElement("div", null,
              React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "売上"),
              React.createElement("div", { style: { fontSize: 16, fontWeight: 700 } }, "¥" + Math.round(p.totalSales || 0).toLocaleString()),
              React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "¥" + Math.round(p.unitPrice || 0).toLocaleString() + " × " + (p.qty || 0) + "枚"),
              // プリーツ品は内訳を明示（単価のうちプリーツ加工賃がいくらか）
              (p.pleatsPrice || 0) > 0 && React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "うちプリーツ加工賃 ¥" + Math.round(p.pleatsPrice).toLocaleString() + "/枚")
            ),
            p.totalHours > 0
              ? React.createElement(React.Fragment, null,
                  React.createElement("div", null,
                    React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "総作業時間"),
                    React.createElement("div", { style: { fontSize: 16, fontWeight: 700 } }, fmtHours(p.totalHours))
                  ),
                  React.createElement("div", null,
                    React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "1時間当たり"),
                    React.createElement("div", { style: { fontSize: 18, fontWeight: 700, color: "var(--iquta)" } }, "¥" + Math.round(sewRateV).toLocaleString() + "/h"),
                    (p.pleatsPrice || 0) > 0 && React.createElement("div", { style: { fontSize: 10, color: "var(--soft)" } }, "※縫製工賃 ¥" + Math.round(sewUnit).toLocaleString() + "/枚で計算")
                  )
                )
              : React.createElement("div", null,
                  React.createElement("div", { style: { fontSize: 11, color: "var(--soft)" } }, "総作業時間"),
                  React.createElement("div", { style: { fontSize: 14, color: "var(--soft)" } }, "時間記録なし")
                )
          )
        ),
        // グラフ1: 工程別の時間
        React.createElement("div", { style: cardStyle },
          React.createElement("div", { style: cardTitle }, "工程別の時間"),
          stepBars.length === 0
            ? React.createElement("div", { style: { fontSize: 13, color: "var(--soft)" } }, "工程記録がありません（工程表を使っていない品番です）")
            : React.createElement(React.Fragment, null,
                stepBars.map((s) => hBarRow(s.name, s.name, s.hours, stepMaxV)),
                React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginTop: 4, textAlign: "right" } }, "合計 " + fmtHours(stepTotal))
              )
        ),
        // グラフ2: 日別の作業時間
        React.createElement("div", { style: cardStyle },
          React.createElement("div", { style: cardTitle }, "日別の作業時間"),
          dayBars.length === 0
            ? React.createElement("div", { style: { fontSize: 13, color: "var(--soft)" } }, "作業記録がありません")
            // 日数が多いときは画面では横スクロール。印刷時は ka-dayscroll/ka-daybars/ka-daybar のCSSで紙幅に収める
            : React.createElement("div", { className: "ka-dayscroll", style: { overflowX: dayScroll ? "auto" : "visible", WebkitOverflowScrolling: "touch" } },
                React.createElement("div", { className: "ka-daybars", style: { display: "flex", alignItems: "flex-end", gap: dayScroll ? 4 : 6, height: 110, minWidth: dayScroll ? dayBars.length * 18 : 0 } },
                  dayBars.map((d, i) => {
                    // maxVを100%として棒の高さを最大80pxに正規化（0時間でも見えるよう最小2px）
                    const h = d.hours > 0 ? Math.max(2, Math.round(80 * d.hours / dayMaxV)) : 2;
                    const showLabel = !dayScroll || i % Math.ceil(dayBars.length / 15) === 0 || i === dayBars.length - 1;
                    return React.createElement("div", { key: d.date, className: "ka-daybar", style: { flex: dayScroll ? "none" : 1, width: dayScroll ? 14 : "auto", minWidth: 14, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" } },
                      React.createElement("div", { style: { fontSize: 9, color: "var(--ink)", marginBottom: 3, whiteSpace: "nowrap" } }, dayBars.length <= 15 ? fmtHours(d.hours) : ""),
                      React.createElement("div", { style: { width: "100%", maxWidth: 15, height: h, borderRadius: "4px 4px 0 0", background: "var(--iquta)" } }),
                      React.createElement("div", { style: { fontSize: 9, color: "var(--soft)", marginTop: 4, whiteSpace: "nowrap", visibility: showLabel ? "visible" : "hidden" } }, dayLabel(d.date))
                    );
                  })
                )
              )
        ),
        // グラフ3: 担当者別の時間（作業記録がなければグラフ2の「作業記録がありません」で足りるため非表示）
        workerBars.length > 0 && React.createElement("div", { style: cardStyle },
          React.createElement("div", { style: cardTitle }, "担当者別の時間"),
          workerBars.map((w) => hBarRow(w.name, w.name, w.hours, workerMaxV))
        )
        ) // print-area ここまで
      ),
      React.createElement(SI)
    );
  }

  // ── スケジュール編集（作業日を日ごとに点灯・消灯して決める）──
  // 編集中の値は ui.schedEdit に持ち、「保存する」を押すまで data は変えない
  if (ui.screen === "sched_edit" && ui.schedEdit) {
    const se = ui.schedEdit;
    const part = allSummary.find((p) => p.id === se.partId);
    // 品番が消えていたら（別の端末で削除など）ガントへ戻す
    if (!part) { set({ screen: "gantt", schedEdit: null }); return null; }
    const setSE = (patch) => setUi((p) => Object.assign({}, p, { schedEdit: Object.assign({}, p.schedEdit, patch) }));
    // 戻り先が品番詳細・品番編集のときは activePartId / editPartForm がそのまま残っている
    const goBack = () => set({ screen: se.back === "part_detail" || se.back === "edit_part" ? se.back : "gantt", schedEdit: null });
    const cal = effectiveCalendar(data);
    const todayStr = today();
    const autoTarget = part.deadline ? workdaysBack(part.deadline, SCHED_TARGET_BACK_DAYS, cal) : null;
    const target = se.target || autoTarget;
    const koteiPer = schedPerDayOf({ id: part.id }, data.koteiSheets).value; // 工程表の値
    // 手入力は切り捨てた整数が1以上のときだけ採用する（提案と保存で同じ値を使う）
    const perNum = Math.floor(Number(se.perDay)) >= 1 ? Math.floor(Number(se.perDay)) : null;
    const per = schedPerDayOf({ id: part.id, sched: { perDay: perNum } }, data.koteiSheets); // 実際に使う値
    const needDays = schedNeedDays(part.qty, per.value);
    const dayList = Object.keys(se.days).filter((d) => se.days[d]).sort();
    const plan = schedPlanQty(part.qty, dayList);
    const lastDay = dayList.length ? dayList[dayList.length - 1] : null;
    const overPerDay = !!per.value && dayList.some((d) => plan[d] > per.value);
    // 変更の有無は、画面を開いたときと同じ作り方の初期値と比べる
    const initDays = schedDaysOf(part, cal);
    const initTarget = (part.sched && part.sched.target) || "";
    const initPer = Number(part.sched && part.sched.perDay) > 0 ? Number(part.sched.perDay) : null;
    // 旧ポップアップにあった担当チームの選択を、未割当のときだけここに残す
    const needTeam = part.assigneeType === "team" && TEAMS.indexOf(part.assignee) < 0;
    const pickTeam = needTeam ? (se.team || "") : "";
    const changed = !!pickTeam || se.target !== initTarget || perNum !== initPer || dayList.join() !== initDays.join();
    const saveDisabled = !changed || saving;
    const canPropose = !!target && !!needDays;
    const propose = () => {
      // 作業日が既にあるときは、1回目は注意を出すだけ。もう一度押すと置き換える
      if (dayList.length && !se.confirmPropose) { setSE({ confirmPropose: true }); return; }
      const res = schedPropose(target, needDays, cal, todayStr);
      const days = {};
      res.days.forEach((d) => { days[d] = true; });
      setSE({ days: days, late: res.late, confirmPropose: false, month: (res.days[0] || todayStr).slice(0, 7) });
    };
    const toggleDay = (ds) => {
      const days = Object.assign({}, se.days);
      if (days[ds]) delete days[ds]; else days[ds] = true;
      setSE({ days: days, late: 0, confirmPropose: false });
    };
    // 表示月
    const eMonth = se.month || todayStr.slice(0, 7);
    const ey = Number(eMonth.slice(0, 4)), em = Number(eMonth.slice(5, 7));
    const eDim = new Date(ey, em, 0).getDate();
    const prevM = em === 1 ? (ey - 1) + "-12" : ey + "-" + String(em - 1).padStart(2, "0");
    const nextM = em === 12 ? (ey + 1) + "-01" : ey + "-" + String(em + 1).padStart(2, "0");
    const dows = ["日", "月", "火", "水", "木", "金", "土"];
    const cells = [];
    for (let i = 0; i < new Date(ey, em - 1, 1).getDay(); i++) cells.push(React.createElement("div", { key: "b" + i }));
    for (let d = 1; d <= eDim; d++) {
      const ds = eMonth + "-" + String(d).padStart(2, "0");
      const on = !!se.days[ds];
      const off = !isWorkday(ds, cal);
      // 休業日は押せない。ただし点灯済み（後から休業になった等）は消せるようにする
      const locked = off && !on;
      cells.push(React.createElement("button", {
        key: ds, "aria-label": ds, "aria-pressed": on, disabled: locked,
        onClick: () => toggleDay(ds),
        style: { minHeight: 56, minWidth: 0, padding: "2px 0", boxSizing: "border-box", borderRadius: 8, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-start", cursor: locked ? "default" : "pointer", background: on ? "var(--iquta)" : off ? "var(--paper)" : "#fff", color: on ? "#fff" : off ? "var(--faint)" : "var(--ink)", border: ds === todayStr ? "2px solid var(--ink)" : "1px solid var(--line)" }
      },
        React.createElement("span", { style: { fontSize: 9, lineHeight: "11px", height: 11 } }, ds === target ? "▼" : ""),
        React.createElement("span", { style: { fontSize: 14, fontWeight: 700 } }, d),
        on && plan[ds] !== undefined && React.createElement("span", { style: { fontSize: 10 } }, plan[ds] + "枚"),
        ds === part.deadline && React.createElement("span", { style: { fontSize: 9, fontWeight: 700, color: on ? "#fff" : "var(--aka)" } }, "納期")
      ));
    }
    const note = { fontSize: 11, color: "var(--soft)", marginTop: 4, lineHeight: 1.5 };
    const warn = { fontSize: 13, fontWeight: 700, color: "var(--aka)", marginTop: 6 };
    const head = { fontSize: 12, fontWeight: 700, color: "var(--iquta)", marginBottom: 6 };
    const subBtn = Object.assign({}, st.ghostBtn, { minHeight: 44, padding: "0 14px", fontSize: 13, color: "var(--ink)" });
    const arrowBtn = Object.assign({}, st.ghostBtn, { minWidth: 44, minHeight: 44, fontSize: 18, color: "var(--iquta)" });
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "スケジュール編集", back: goBack }),
      React.createElement(Body, null,
        // 基本情報（表示のみ）
        React.createElement("div", { style: st.card },
          React.createElement("div", { style: { fontSize: 17, fontWeight: 700, overflowWrap: "anywhere" } }, part.partNo, part.partName && React.createElement("span", { style: { fontSize: 13, color: "var(--soft)", fontWeight: 400, marginLeft: 6 } }, part.partName)),
          needTeam && React.createElement("select", { style: Object.assign({}, st.input, { minHeight: 44, marginTop: 8 }), "aria-label": "担当チーム", value: pickTeam, onChange: (e) => setSE({ team: e.target.value }) },
            React.createElement("option", { value: "" }, "チームを選ぶ"),
            TEAMS.map((t) => React.createElement("option", { key: t, value: t }, t))
          ),
          React.createElement("div", { style: { fontSize: 13, color: "var(--soft)", marginTop: 6, lineHeight: 1.7 } },
            (needTeam ? "" : (part.assignee && part.assignee !== "未割当" ? part.assignee : "チーム未定") + " ／ ") + "納期 " + (part.deadline ? fmtMD(part.deadline) : "未設定") + " ／ 受注 " + (part.qty || 0) + "枚 ／ 完成 " + part.completedQty + "枚")
        ),
        // 目標完了日
        React.createElement("div", { style: st.card },
          React.createElement("div", { style: head }, "目標完了日"),
          React.createElement("div", { style: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 } },
            React.createElement("div", { style: { marginRight: "auto" } },
              React.createElement("b", { style: { fontSize: 20 } }, target ? fmtMD(target) : "未設定"),
              target && React.createElement("span", { style: { fontSize: 11, color: "var(--soft)", marginLeft: 8 } }, se.target ? "手で指定" : "納期の稼働日" + SCHED_TARGET_BACK_DAYS + "日前")
            ),
            part.deadline && !se.editTarget && React.createElement("button", { style: subBtn, onClick: () => setSE({ editTarget: true, confirmPropose: false }) }, "変更"),
            se.target && React.createElement("button", { style: subBtn, onClick: () => setSE({ target: "", editTarget: false, late: 0, confirmPropose: false }) }, "自動に戻す")
          ),
          !part.deadline && React.createElement("div", { style: note }, "納期が未設定のため目標完了日を出せません。手で指定できます"),
          (se.editTarget || !part.deadline) && React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 44, marginTop: 8 }), type: "date", max: part.deadline || undefined, value: target || "", "aria-label": "目標完了日", onChange: (e) => setSE({ target: e.target.value, late: 0, confirmPropose: false }) }),
          part.deadline && target && target > part.deadline && React.createElement("div", { style: warn }, "目標完了日が納期より後になっています")
        ),
        // 1日目標枚数と必要日数
        React.createElement("div", { style: st.card },
          React.createElement("div", { style: head }, "1日目標枚数"),
          React.createElement("div", { style: { fontSize: 14, marginBottom: 6 } }, per.source === "kotei" ? "工程表の値 " + per.value + "枚" : per.source === "sched" ? "手入力 " + per.value + "枚" : "未設定"),
          React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 44 }), type: "number", inputMode: "numeric", min: "1", placeholder: koteiPer ? String(koteiPer) : "枚数", value: se.perDay, "aria-label": "1日目標枚数", onChange: (e) => setSE({ perDay: e.target.value, late: 0, confirmPropose: false }) }),
          koteiPer && React.createElement("div", { style: note }, per.source === "sched" ? "工程表の値（" + koteiPer + "枚）より手入力を優先しています" : "空欄のときは工程表の値を使います。入力すると上書きします"),
          React.createElement("div", { style: { fontSize: 14, marginTop: 12 } },
            needDays ? React.createElement("span", null, "必要日数 ", React.createElement("b", { style: { fontSize: 20 } }, needDays), " 日")
              : React.createElement("span", { style: { color: "var(--soft)" } }, part.qty >= 1 ? "1日目標を入れてください" : "受注数が未設定のため必要日数を出せません"))
        ),
        React.createElement("button", {
          style: Object.assign({}, st.primaryBtn, { marginTop: 0, minHeight: 52, borderRadius: 12 }, canPropose ? {} : { background: "#dfe6f5", color: "#414b5e", cursor: "default" }),
          disabled: !canPropose, onClick: propose
        }, "目標から逆算して提案"),
        se.confirmPropose && React.createElement("div", { style: warn }, "いまの作業日を置き換えます。もう一度押すと実行します"),
        !canPropose && React.createElement("div", { style: note }, "目標完了日と1日目標が決まると提案できます"),
        se.late > 0 && React.createElement("div", { style: warn }, "このままだと目標を " + se.late + "稼働日 超えます"),
        // 作業日のカレンダー
        React.createElement("div", { style: Object.assign({}, st.card, { marginTop: 18, padding: 10 }) },
          React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 } },
            React.createElement("button", { style: arrowBtn, "aria-label": "前の月", onClick: () => setSE({ month: prevM, confirmPropose: false }) }, "‹"),
            React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, ey + "年" + em + "月の作業日"),
            React.createElement("button", { style: arrowBtn, "aria-label": "次の月", onClick: () => setSE({ month: nextM, confirmPropose: false }) }, "›")
          ),
          !cal[String(ey)] && React.createElement("div", { style: Object.assign({}, warn, { marginTop: 0, marginBottom: 8, fontSize: 12 }) }, ey + "年の会社カレンダーが未登録のため、全日を稼働日として表示しています"),
          React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4 } },
            dows.map((w) => React.createElement("div", { key: w, style: { textAlign: "center", fontSize: 11, color: "var(--soft)" } }, w)),
            cells
          )
        ),
        // 集計
        React.createElement("div", { style: Object.assign({}, st.card, { fontSize: 14, lineHeight: 1.9 }) },
          React.createElement("div", { style: { fontWeight: 700, color: needDays && dayList.length < needDays ? "var(--aka)" : "var(--ink)" } }, "作業日 " + dayList.length + "日 / 必要 " + (needDays ? needDays + "日" : "—")),
          React.createElement("div", { style: { color: lastDay && target && lastDay > target ? "var(--aka)" : "var(--ink)" } }, "最終作業日 " + (lastDay ? fmtMD(lastDay) : "—") + "（目標 " + (target ? fmtMD(target) : "—") + "）"),
          overPerDay && React.createElement("div", { style: { color: "#c25000", fontWeight: 700 } }, "1日目標を超える日があります")
        ),
        React.createElement("div", { style: { textAlign: "right" } },
          React.createElement("button", { style: Object.assign({}, st.detailLink, { minHeight: 44, fontSize: 12 }), onClick: () => setSE({ days: {}, late: 0, confirmPropose: false }) }, "作業日をすべて消す")
        ),
        // 下の固定ボタンに最後の行が隠れないための余白
        React.createElement("div", { style: { height: 96 } })
      ),
      React.createElement("div", { style: { position: "fixed", left: 0, right: 0, bottom: 0, maxWidth: st.root.maxWidth, margin: "0 auto", boxSizing: "border-box", background: "#fff", borderTop: "1px solid var(--line)", padding: "12px 16px 20px", zIndex: 20 } },
        React.createElement("button", {
          style: Object.assign({}, st.primaryBtn, { marginTop: 0, minHeight: 56, borderRadius: 12, fontSize: 17 }, saveDisabled ? { background: "#dfe6f5", color: "#414b5e", cursor: "default" } : {}),
          disabled: saveDisabled,
          onClick: () => {
            saveSched(part.id, { target: se.target || null, perDay: perNum, days: dayList }, pickTeam ? { assignee: pickTeam, assigneeType: "team" } : null);
            goBack();
          }
        }, saving ? "保存しています…" : "保存する")
      ),
      React.createElement(SI, { bottom: 100 })
    );
  }

  // ── 生産スケジュール（ガントチャート）──────────────────────────
  // チーム×日付で、品番ごとの作業日・目標完了日・納期・予定に対する遅れを見る。
  // 入力はスケジュール編集画面（sched_edit）で行う。進捗は qtyRecords の集計（completedQty）から自動計算。
  if (ui.screen === "gantt") {
    const cal = effectiveCalendar(data);
    const gMonth = ui.ganttMonth || today().slice(0, 7);
    const gParsed = gMonth.split("-").map(Number);
    const gy = gParsed[0], gm = gParsed[1];
    const daysInMonth = new Date(gy, gm, 0).getDate();
    const prevM = gm === 1 ? (gy - 1) + "-12" : gy + "-" + String(gm - 1).padStart(2, "0");
    const nextM = gm === 12 ? (gy + 1) + "-01" : gy + "-" + String(gm + 1).padStart(2, "0");
    const todayStr = today();
    const mStart = gMonth + "-01";
    const mEnd = gMonth + "-" + String(daysInMonth).padStart(2, "0");
    const inMonth = (ds) => !!ds && ds >= mStart && ds <= mEnd;
    const colW = 34, teamW = 120, rowH = 62, loadH = 22;
    const todayIdx = inMonth(todayStr) ? Number(todayStr.slice(8)) - 1 : -1; // 表示月が今月でなければ -1
    const dows = ["日", "月", "火", "水", "木", "金", "土"];
    const calMissing = !cal[String(gy)];
    const lockTeam = ui.ganttLock ? ui.ganttTeam : null; // リーダーから入ったときは自チームだけ
    const lanes = ui.ganttTeam ? [ui.ganttTeam] : TEAMS;
    // 外注・締め済み・サンプルはガント対象外（縦軸は社内チームのみ・量産だけ）
    const ganttParts = allSummary.filter((p) => !p.closedAt && p.assigneeType !== "outsource" && p.kind !== "sample" && (!lockTeam || p.assignee === lockTeam));
    // 品番ごとの作業日・目標完了日は1回だけ計算する
    const info = {};
    ganttParts.forEach((p) => { info[p.id] = { days: schedDaysOf(p, cal), target: schedTargetOf(p, cal) }; });
    const daysOf = (p) => info[p.id].days;
    // 作業日なし、またはチーム未定（未割当）はどのレーンにも出ないことがあるので未配置トレイに出す（隠さない）
    const unplaced = ganttParts.filter((p) => !daysOf(p).length || TEAMS.indexOf(p.assignee) < 0);
    // レーンに出すのは、表示月に作業日・目標・納期のどれかがある品番。並びは目標の近い順→納期順→品番順
    const sortKey = (p) => info[p.id].target || p.deadline || "9999";
    const laneParts = lanes.map((team) => ({
      team,
      parts: ganttParts
        .filter((p) => p.assignee === team && (daysOf(p).some(inMonth) || inMonth(info[p.id].target) || inMonth(p.deadline)))
        .sort((a, b) => sortKey(a).localeCompare(sortKey(b)) || String(a.partNo).localeCompare(String(b.partNo))),
    }));
    // 目標完了日の自動計算が未登録年にかかる品番があれば、その年を知らせる
    const missYears = [];
    const shown = unplaced.concat(...laneParts.map((l) => l.parts));
    shown.forEach((p) => {
      if (p.sched && p.sched.target) return; // 手で指定した目標は暦を使わない
      [p.deadline, info[p.id].target].forEach((ds) => {
        const y = ds && ds.slice(0, 4);
        if (y && !cal[y] && missYears.indexOf(y) < 0) missYears.push(y);
      });
    });
    missYears.sort();
    const dayMeta = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = gMonth + "-" + String(d).padStart(2, "0");
      dayMeta.push({ d, ds, dow: new Date(gy, gm - 1, d).getDay(), off: !isWorkday(ds, cal), isToday: ds === todayStr });
    }
    const colBg = (m, base) => m.isToday ? "var(--iquta-bg)" : m.off ? GANTT_OFF : base;
    // 納期行: 集計対象は量産の全品番（未配置・チーム未定・外注・完了済みも含む。サンプルは除く）。
    // 「納期があるのに未配置」の検知が主目的なので隠さない。ただしリーダーから入ったときは自チームだけ
    const dlByDate = {};
    partSummary.forEach((p) => {
      if (lockTeam && !(p.assigneeType !== "outsource" && p.assignee === lockTeam)) return;
      if (inMonth(p.deadline)) (dlByDate[p.deadline] = dlByDate[p.deadline] || []).push(p);
    });
    // 納期行バッジのポップオーバー: その日の品番一覧（品番・チーム・進捗%・未配置/完了マーク）。
    // 品番タップでスケジュール編集へ。外注はガント配置対象外なので品番詳細へ飛ばす
    let dlModal = null;
    const dlSelList = ui.ganttDlDate ? (dlByDate[ui.ganttDlDate] || []) : [];
    if (ui.ganttDlDate && dlSelList.length) {
      dlModal = React.createElement("div", {
        style: { position: "fixed", inset: 0, background: "rgba(28,35,51,.4)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 },
        onClick: (e) => { if (e.target === e.currentTarget) set({ ganttDlDate: null }); },
      },
        React.createElement("div", { style: { background: "#fff", borderRadius: 14, width: "100%", maxWidth: 420, padding: 20, boxSizing: "border-box", maxHeight: "80vh", overflowY: "auto" } },
          React.createElement("div", { style: { fontSize: 16, fontWeight: 700, marginBottom: 10 } }, ui.ganttDlDate.slice(5).replace("-", "/") + " 納期の品番 " + dlSelList.length + "件"),
          dlSelList.map((p) => {
            const pct = p.qty ? Math.min(100, Math.round((p.completedQty || 0) / p.qty * 100)) : 0;
            const isOut = p.assigneeType === "outsource";
            const isDone = !!p.closedAt || pct >= 100;
            const teamTxt = isOut ? "外注: " + (p.vendorName || "未設定") : ((p.assignee && p.assignee !== "未割当") ? p.assignee : "チーム未定");
            const mark = (txt, bg, col) => React.createElement("span", { style: { display: "inline-block", fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 10, background: bg, color: col, flex: "none" } }, txt);
            return React.createElement("button", {
              key: p.id,
              onClick: isOut
                ? () => set({ ganttDlDate: null, activePartId: p.id, screen: "part_detail", prevScreen: "gantt" })
                : () => { set({ ganttDlDate: null }); openSchedEdit(p, "gantt"); },
              style: { display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 48, padding: "8px 10px", background: "#fff", border: "1px solid var(--line-soft)", borderRadius: 10, marginBottom: 8, cursor: "pointer", textAlign: "left" },
            },
              React.createElement("div", { style: { flex: 1, minWidth: 0 } },
                React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, p.partNo),
                React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginTop: 2 } }, teamTxt + " ／ 進捗 " + pct + "%")
              ),
              isDone && mark("完了", "#e8f5e8", "#2a7a2a"),
              !isOut && !p.closedAt && !schedDaysOf(p, cal).length && mark("未配置", "#fef3c7", "#b45309"),
              React.createElement("span", { style: { color: "#ccc", flex: "none" } }, "›")
            );
          }),
          React.createElement("button", { style: { width: "100%", height: 44, borderRadius: 10, fontSize: 14, cursor: "pointer", background: "#fff", border: "1px solid var(--line)", color: "var(--ink)", marginTop: 4 }, onClick: () => set({ ganttDlDate: null }) }, "閉じる")
        )
      );
    }
    // チーム切替（全チーム表示のときだけ）
    const teamBtn = (label, team) => React.createElement("button", {
      key: label, "aria-pressed": ui.ganttTeam === team,
      onClick: () => set({ ganttTeam: team, ganttDlDate: null }),
      style: { minHeight: 44, borderRadius: 22, padding: "0 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap", border: "1px solid var(--iquta)", background: ui.ganttTeam === team ? "var(--iquta)" : "#fff", color: ui.ganttTeam === team ? "#fff" : "var(--iquta-d)" },
    }, label);
    // 左に固定する列
    const leftCell = (extra) => Object.assign({ width: teamW, minWidth: teamW, position: "sticky", left: 0, zIndex: 2, background: "#fff", borderRight: "2px solid var(--line)", borderBottom: "1px solid var(--line)", boxSizing: "border-box", padding: "0 8px", overflow: "hidden" }, extra);
    // 品番1件の行
    const partRow = (p) => {
      const days = daysOf(p), target = info[p.id].target;
      const plan = schedPlanQty(p.qty, days);
      const pr = schedProgress(p, days, plan, p.completedQty, todayStr, cal);
      const done = pr.status === "done", behind = pr.status === "behind";
      const diffTxt = pr.diff > 0 ? "+" + pr.diff : pr.diff < 0 ? "−" + (-pr.diff) : "±0";
      return React.createElement("div", { key: p.id, role: "button", tabIndex: 0, "aria-label": p.partNo + " のスケジュール", onClick: () => openSchedEdit(p, "gantt"), style: { display: "flex", cursor: "pointer" } },
        React.createElement("div", { style: leftCell({ height: rowH, display: "flex", flexDirection: "column", justifyContent: "center" }) },
          React.createElement("div", { style: { fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, p.partNo),
          p.partName && React.createElement("div", { style: { fontSize: 10, color: "var(--soft)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, p.partName),
          React.createElement("div", { style: { fontSize: 10, lineHeight: 1.3, fontWeight: done || behind ? 700 : 400, color: pr.status === "none" ? "var(--faint)" : done ? GANTT_GREEN : behind ? "var(--aka)" : "var(--ink)" } },
            pr.status === "none" ? "未設定" : "完成 " + pr.done + " / 予定 " + pr.planned + "（" + diffTxt + "）")
        ),
        dayMeta.map((m) => {
          const on = plan[m.ds] !== undefined || days.indexOf(m.ds) >= 0;
          return React.createElement("div", { key: m.d, style: { position: "relative", width: colW, minWidth: colW, height: rowH, boxSizing: "border-box", borderLeft: "1px solid #f1f3f8", borderBottom: "1px solid var(--line)", background: colBg(m, "transparent") } },
            on && React.createElement("div", { "data-workday": m.ds, style: { position: "absolute", left: 2, right: 2, top: 14, bottom: 10, borderRadius: 6, boxSizing: "border-box", background: done ? "#e8f5e8" : "var(--iquta-bg)", border: "1.5px solid " + (done ? GANTT_GREEN : behind ? "var(--aka)" : "var(--iquta)"), display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700, color: done ? GANTT_GREEN : "var(--iquta-d)" } }, plan[m.ds]),
            m.ds === target && React.createElement("div", { title: "目標完了日", style: { position: "absolute", left: 0, right: 0, top: 1, textAlign: "center", fontSize: 10, lineHeight: "12px", color: "var(--ink)" } }, "▼"),
            m.ds === p.deadline && React.createElement("div", { title: "納期", style: { position: "absolute", right: 0, top: 3, bottom: 3, width: 3, background: GANTT_RED, borderRadius: 2 } })
          );
        })
      );
    };
    const legendBox = (bg, border) => React.createElement("span", { style: { display: "inline-block", width: 12, height: 12, borderRadius: 3, background: bg, border: "1.5px solid " + border, boxSizing: "border-box", verticalAlign: -2, marginRight: 4 } });
    const warnBox = { background: "#fdf6f6", border: "1px solid #f0dbdb", borderRadius: 10, padding: "10px 14px", marginBottom: 12, fontSize: 13, color: "var(--aka)", fontWeight: 600 };
    const arrowBtn = Object.assign({}, st.ghostBtn, { minWidth: 44, minHeight: 44, fontSize: 18, color: "var(--iquta)" });
    return React.createElement(Shell, null,
      React.createElement(Header, { title: ui.ganttTeam ? ui.ganttTeam + "　スケジュール" : "生産スケジュール", back: () => set({ screen: ui.ganttLock ? "team_leader" : "home", ganttDlDate: null }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 12 } },
          React.createElement("button", { style: arrowBtn, onClick: () => set({ ganttMonth: prevM, ganttDlDate: null }) }, "‹"),
          React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, gy + "年" + gm + "月"),
          React.createElement("button", { style: arrowBtn, onClick: () => set({ ganttMonth: nextM, ganttDlDate: null }) }, "›"),
          React.createElement("button", { style: Object.assign({}, st.ghostBtn, { minHeight: 44, padding: "0 14px", fontSize: 13, color: "var(--ink)" }), onClick: () => set({ ganttMonth: today().slice(0, 7), ganttDlDate: null }) }, "今月")
        ),
        !ui.ganttLock && React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 } },
          teamBtn("全チーム", null),
          TEAMS.map((t) => teamBtn(t, t))
        ),
        // 未登録年は全日稼働扱いで表示しつつ警告（勝手にルールで推測しない）
        calMissing && React.createElement("div", { style: warnBox }, gy + "年のカレンダー未登録です。全日を稼働日として表示しています（ホーム→会社カレンダーから登録）"),
        missYears.length > 0 && React.createElement("div", { style: warnBox }, missYears.join("・") + "年の会社カレンダーが未登録のため、休業日を考えずに数えています"),
        React.createElement("div", { style: { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, padding: "10px 12px", marginBottom: 12 } },
          unplaced.length === 0
            ? React.createElement("div", { style: { fontSize: 12, fontWeight: 700, color: "#b45309" } }, "未配置の品番はありません")
            : React.createElement("div", null,
                React.createElement("div", { style: { fontSize: 12, fontWeight: 700, color: "#b45309", marginBottom: 8 } }, "⚠ 未配置 " + unplaced.length + "件（タップして作業日を決める）"),
                React.createElement("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" } },
                  unplaced.map((p) => React.createElement("button", { key: p.id, onClick: () => openSchedEdit(p, "gantt"), style: { background: "#fef3c7", border: "1px solid #f2d9a0", borderRadius: 8, padding: "8px 12px", fontSize: 13, cursor: "pointer", minHeight: 44, textAlign: "left" } },
                    React.createElement("div", { style: { fontWeight: 700 } }, p.partNo),
                    React.createElement("div", { style: { fontSize: 11, color: "#6b7280" } }, daysOf(p).length && TEAMS.indexOf(p.assignee) < 0
                      ? "担当チーム未定（作業日 " + daysOf(p).length + "日）"
                      : (p.qty || 0) + "枚 / 納期 " + (p.deadline ? fmt(p.deadline) : "—") + " / " + (p.assignee && p.assignee !== "未割当" ? p.assignee : "チーム未定"))
                  ))
                )
              )
        ),
        // 横スクロールの初期位置は今日の列（前日から見える）。今月でなければ月初。
        // 表示月ごとに1回だけ合わせる（再描画のたびに戻らないように）
        React.createElement("div", { ref: (el) => { if (el && el.dataset.gm !== gMonth) { el.dataset.gm = gMonth; el.scrollLeft = Math.max(0, (todayIdx - 1) * colW); } }, style: { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, overflowX: "auto" } },
          React.createElement("div", { style: { width: teamW + daysInMonth * colW } },
            React.createElement("div", { style: { display: "flex" } },
              React.createElement("div", { style: leftCell({ zIndex: 3 }) }),
              dayMeta.map((m) => React.createElement("div", { key: m.d, style: { width: colW, minWidth: colW, boxSizing: "border-box", textAlign: "center", fontSize: 10, fontWeight: m.isToday ? 700 : 400, color: m.isToday ? "var(--iquta)" : m.off ? "#9aa1ad" : "#888", background: colBg(m, "#fff"), borderBottom: "1px solid var(--line)", borderLeft: "1px solid #f1f3f8", padding: "5px 0 3px" } },
                m.d,
                React.createElement("span", { style: { display: "block", fontSize: 8.5 } }, dows[m.dow])
              ))
            ),
            // 納期行: 日付ヘッダー直下の固定行。その日に納期がある品番の件数を赤バッジで表示（タップで一覧）
            React.createElement("div", { style: { display: "flex" } },
              React.createElement("div", { style: leftCell({ zIndex: 3, display: "flex", alignItems: "center", fontSize: 11, fontWeight: 700, color: GANTT_RED }) }, "納期"),
              dayMeta.map((m) => {
                const list = dlByDate[m.ds] || [];
                return React.createElement("button", {
                  key: m.d,
                  onClick: list.length ? () => set({ ganttDlDate: ui.ganttDlDate === m.ds ? null : m.ds }) : undefined,
                  style: { width: colW, minWidth: colW, height: 44, boxSizing: "border-box", border: "none", borderLeft: "1px solid #f1f3f8", borderBottom: "1px solid var(--line)", background: colBg(m, "#fff"), display: "flex", alignItems: "center", justifyContent: "center", cursor: list.length ? "pointer" : "default", padding: 0 },
                },
                  list.length > 0 && React.createElement("span", { style: { minWidth: 22, height: 22, borderRadius: 11, background: GANTT_RED, color: "#fff", fontSize: 11, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 4px" } }, list.length)
                );
              })
            ),
            // チームのレーン: 1行目は日別の作業品番数、その下に品番ごとに1行
            laneParts.map((lane) => {
              const load = teamLoadByDay(ganttParts, lane.team, gMonth, daysOf);
              return React.createElement("div", { key: lane.team },
                React.createElement("div", { style: { display: "flex", borderTop: "2px solid var(--line)" } },
                  React.createElement("div", { style: leftCell({ height: loadH, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 }) },
                    React.createElement("span", { style: { fontSize: 11, fontWeight: 700, color: TEAM_COLORS[lane.team] || "var(--ink)", whiteSpace: "nowrap" } }, lane.team),
                    React.createElement("span", { style: { fontSize: 10, color: "var(--faint)" } }, lane.parts.length + "件")
                  ),
                  dayMeta.map((m) => {
                    const n = load[m.ds] || 0;
                    const many = n >= SCHED_LOAD_WARN;
                    return React.createElement("div", { key: m.d, "data-load": n ? m.ds : undefined, style: { width: colW, minWidth: colW, height: loadH, boxSizing: "border-box", borderLeft: "1px solid #f1f3f8", borderBottom: "1px solid var(--line)", background: colBg(m, "#fff"), textAlign: "center", lineHeight: loadH + "px", fontSize: 11, fontWeight: many ? 700 : 400, color: many ? "#c25000" : "var(--faint)" } }, n || "");
                  })
                ),
                lane.parts.map(partRow)
              );
            })
          )
        ),
        React.createElement("div", { style: { display: "flex", gap: 14, marginTop: 10, fontSize: 11, color: "#6b7280", flexWrap: "wrap" } },
          React.createElement("span", null, legendBox("var(--iquta-bg)", "var(--iquta)"), "作業日（数字は予定枚数）"),
          React.createElement("span", null, legendBox("var(--iquta-bg)", "var(--aka)"), "予定より遅れ"),
          React.createElement("span", null, legendBox("#e8f5e8", GANTT_GREEN), "完了"),
          React.createElement("span", null, "▼ 目標完了日"),
          React.createElement("span", null, React.createElement("span", { style: { display: "inline-block", width: 3, height: 12, borderRadius: 2, background: GANTT_RED, verticalAlign: -2, marginRight: 4 } }), "納期"),
          React.createElement("span", null, legendBox(GANTT_OFF, "var(--line)"), "休業日"),
          React.createElement("span", null, "チーム名の行の数字＝その日の品番数")
        )
      ),
      dlModal,
      React.createElement(SI)
    );
  }

  // ── MQ分析（段階1）: 閲覧コード付き。既存画面（完了分析等）とは完全に独立した追加画面 ──────
  // 絞り込み・集計は完了分析の既存ロジック(kanryoFiltered/kanryoTotals/allSummary)をそのまま再利用し、
  // 新しい絞り込みロジックは作らない（実装メモ4節）。人件費・VQの計算だけmqOfParts/mqVqOfで追加する。
  if (ui.screen === "mq_analysis") {
    const mqSettings = data.mqSettings || {};
    const viewCode = mqSettings.viewCode || "";
    const teamWages = mqSettings.teamWages || {};
    let unlocked = false;
    try { unlocked = !!viewCode && localStorage.getItem(MQ_UNLOCK_KEY) === viewCode; } catch (e) { unlocked = false; }

    // ── ゲート1: 閲覧コードが未設定 ──
    // 注意: 設定画面(mq_settings)自体がこのゲートの先にあるため、誰も未来永劫コードを設定できなくなる。
    // そのため未設定時だけ、この場で最初の1回のコードを作れるようにする（メモ6-1節）
    if (!viewCode) {
      const setInitCode = () => {
        const code = (ui.mqInitCode || "").trim();
        if (!code) return;
        const nms = Object.assign({}, mqSettings, { viewCode: code, teamWages: mqSettings.teamWages || {}, monthlyF: mqSettings.monthlyF || {} });
        const nd = Object.assign({}, data, { mqSettings: nms });
        applyLocal({ mqSettings: nms }, () => gasSave(nd));
        try { localStorage.setItem(MQ_UNLOCK_KEY, code); } catch (e) {}
        set({ mqInitCode: "", mqUnlockTick: Date.now() });
      };
      return React.createElement(Shell, null,
        React.createElement(Header, { title: "MQ分析", back: () => set({ screen: "home" }) }),
        React.createElement(Body, null,
          React.createElement("div", { style: { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, padding: 24, textAlign: "center", color: "var(--soft)", fontSize: 14, marginBottom: 16 } }, "MQ設定で閲覧コードを設定してください"),
          React.createElement("div", { style: st.card },
            React.createElement(FormRow, { label: "閲覧コードを設定する（最初の1回のみ）" },
              React.createElement("input", { style: st.input, type: "password", value: ui.mqInitCode || "", onChange: (e) => set({ mqInitCode: e.target.value }) })
            ),
            React.createElement("button", { style: st.primaryBtn, onClick: setInitCode }, "設定して開く")
          )
        ),
        React.createElement(SI)
      );
    }

    // ── ゲート2: 閲覧コード入力（この端末で未照合） ──
    if (!unlocked) {
      const tryOpen = () => {
        if ((ui.mqCodeInput || "") === viewCode) {
          try { localStorage.setItem(MQ_UNLOCK_KEY, viewCode); } catch (e) {}
          set({ mqCodeInput: "", mqCodeError: false, mqUnlockTick: Date.now() });
        } else {
          set({ mqCodeError: true });
        }
      };
      return React.createElement(Shell, null,
        React.createElement(Header, { title: "MQ分析", back: () => set({ screen: "home" }) }),
        React.createElement(Body, null,
          React.createElement("div", { style: st.card },
            React.createElement(FormRow, { label: "閲覧コード" },
              React.createElement("input", { style: st.input, type: "password", value: ui.mqCodeInput || "", onChange: (e) => set({ mqCodeInput: e.target.value, mqCodeError: false }), onKeyDown: (e) => { if (e.key === "Enter") tryOpen(); } })
            ),
            ui.mqCodeError && React.createElement("div", { style: { color: "var(--aka)", fontSize: 12, marginBottom: 10, fontWeight: 600 } }, "閲覧コードが違います"),
            React.createElement("button", { style: st.primaryBtn, onClick: tryOpen }, "開く")
          )
        ),
        React.createElement(SI)
      );
    }

    // ── 通過後: 本体 ──
    const kaAll = allSummary.filter((p) => p.closedAt);
    const curTeam = TEAMS.indexOf(ui.mqTab) >= 0 ? ui.mqTab : "all"; // "list"（品番一覧）タブは常にkaTeam=all
    const mqFilterResult = kanryoFiltered(kaAll, { kaTeams: curTeam === "all" ? [] : [curTeam], kaBrand: "all", kaMonth: ui.mqMonth, kaFrom: ui.mqFrom, kaTo: ui.mqTo });
    const mqFiltered = mqFilterResult.filtered;
    const mqMonths = Array.from(new Set(mqFilterResult.teamFiltered.map((p) => (p.closedAt || "").slice(0, 7)).filter(Boolean))).sort().reverse();
    const periodLabel = ui.mqMonth === "all" ? "全期間"
      : ui.mqMonth === "custom" ? ((ui.mqFrom || "") + "〜" + (ui.mqTo || ""))
      : ui.mqMonth.slice(0, 4) + "年" + (+ui.mqMonth.slice(5)) + "月";
    const mqTeams = mqTeamList(kaAll, teamWages);
    const wageMissing = mqTeams.some((t) => !(teamWages[t] > 0)); // 保存値が無いチームは初期値/全社平均で計算中

    const mqTabs = ["all"].concat(TEAMS).concat(["list"]);
    const mqTabLabel = (t) => t === "all" ? "全体" : t === "list" ? "品番一覧" : t;
    const mqTabBtn = (t) => {
      const active = ui.mqTab === t;
      const color = (t === "all" || t === "list") ? "var(--iquta)" : TEAM_COLORS[t];
      return React.createElement("button", {
        key: t,
        style: { height: 44, padding: "0 16px", borderRadius: 22, fontSize: 14, cursor: "pointer", border: "1px solid " + (active ? color : "var(--line)"), background: active ? color : "#fff", color: active ? "#fff" : "var(--ink)", fontWeight: active ? 700 : 400, flex: "none" },
        onClick: () => set({ mqTab: t, mqPartId: null }),
      }, mqTabLabel(t));
    };

    // 品番一覧タブの中身（一覧 or タップ後の品番詳細）
    function mqListBody() {
      if (ui.mqPartId) {
        const part = kaAll.find((p) => p.id === ui.mqPartId);
        if (!part) return React.createElement("div", { style: { color: "var(--soft)", fontSize: 13, textAlign: "center", padding: 24 } }, "品番が見つかりません");
        const r = mqOfParts([part], mqSettings);
        return React.createElement("div", { style: st.card },
          React.createElement("button", { style: st.ghostBtn, onClick: () => set({ mqPartId: null }) }, "‹ 一覧に戻る"),
          React.createElement("div", { style: { fontSize: 14, fontWeight: 700, marginTop: 10 } }, "品番 " + part.partNo + (part.partName ? " " + part.partName : "")),
          React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginBottom: 12 } }, (part.qty || 0) + "枚 / 人件費=担当チーム平均時給×この品番の時間"),
          React.createElement(MqBox, { pq: r.pq, vq: r.vq, f: r.labor, hours: r.hours })
        );
      }
      // 時間あたりMQ順（高い順）。記録なしは末尾（完了分析の並び順ルールを踏襲）
      const withRates = mqFiltered.filter((p) => p.totalHours > 0).map((p) => {
        const r = mqOfParts([p], mqSettings);
        return Object.assign({}, p, { _mqRate: r.mq / p.totalHours, _laborRate: r.labor / p.totalHours, _g: r.g });
      }).sort((a, b) => b._mqRate - a._mqRate);
      const noHours = mqFiltered.filter((p) => !(p.totalHours > 0));
      const sorted = withRates.concat(noHours);
      if (sorted.length === 0) return React.createElement("div", { style: { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, padding: 24, textAlign: "center", color: "var(--soft)", fontSize: 14 } }, "該当する完了品番はありません");
      return React.createElement("div", { style: { background: "#fff", border: "1px solid var(--line)", borderRadius: 12, overflow: "hidden" } },
        sorted.map((p) => {
          const isRed = p.totalHours > 0 && p._g < 0; // 粗利(MQ)が人件費ラインを下回る品番（人件費割れ）
          const teamLabel = p.assigneeType === "outsource" ? "外注" : (p.assignee && p.assignee !== "未割当" ? p.assignee : "未割当");
          return React.createElement("div", {
            key: p.id, onClick: () => set({ mqPartId: p.id }),
            style: { display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", borderBottom: "1px solid var(--line-soft)", cursor: "pointer", minHeight: 44, background: isRed ? "#fdecea" : "#fff" },
          },
            React.createElement("div", { style: { flex: 1, minWidth: 150 } },
              React.createElement("div", { style: { fontWeight: 700, fontSize: 15, color: isRed ? "var(--aka)" : "var(--ink)" } }, p.partNo),
              React.createElement("div", { style: { fontSize: 12, color: isRed ? "var(--aka)" : "var(--soft)" } }, (p.partName || "") + "　" + teamLabel)
            ),
            p.totalHours > 0
              ? React.createElement("div", { style: { textAlign: "right", minWidth: 150 } },
                  React.createElement("div", { style: { fontSize: 14, fontWeight: 700, color: isRed ? "var(--aka)" : "var(--ink)" } }, "MQ/h ¥" + Math.round(p._mqRate).toLocaleString()),
                  React.createElement("div", { style: { fontSize: 12, color: isRed ? "var(--aka)" : "var(--soft)" } }, "人件費 ¥" + Math.round(p._laborRate).toLocaleString() + "/h")
                )
              : React.createElement("div", { style: { fontSize: 12, color: "var(--soft)" } }, "時間記録なし")
          );
        })
      );
    }

    let mqBody;
    if (ui.mqTab === "list") {
      mqBody = mqListBody();
    } else {
      const r = mqOfParts(mqFiltered, mqSettings);
      const title = (curTeam === "all" ? "全体" : curTeam) + "(" + periodLabel + ")";
      const sub = curTeam === "all" ? "人件費=各チーム平均時給×時間の合計" : "人件費=" + curTeam + "平均時給×時間";
      mqBody = React.createElement("div", { style: st.card },
        React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, title),
        React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginBottom: 12 } }, sub),
        React.createElement(MqBox, { pq: r.pq, vq: r.vq, f: r.labor, hours: r.hours })
      );
    }

    return React.createElement(Shell, null,
      React.createElement(Header, {
        title: "MQ分析", back: () => set({ screen: "home" }),
        actions: [
          { label: "MQ設定", onClick: () => set({ screen: "mq_settings", mqSettingsForm: null, quoteForm: null, quoteSaved: false }) },
          { label: "ロック", onClick: () => { try { localStorage.removeItem(MQ_UNLOCK_KEY); } catch (e) {} set({ mqUnlockTick: Date.now() }); } },
        ],
      }),
      React.createElement(Body, null,
        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" } }, mqTabs.map(mqTabBtn)),
        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap", alignItems: "center" } },
          React.createElement("select", { style: Object.assign({}, st.input, { height: 44, width: 180, maxWidth: "100%" }), value: ui.mqMonth, onChange: (e) => set({ mqMonth: e.target.value }) },
            React.createElement("option", { value: "all" }, "全期間"),
            mqMonths.map((m) => React.createElement("option", { key: m, value: m }, m.slice(0, 4) + "年" + (+m.slice(5)) + "月")),
            React.createElement("option", { value: "custom" }, "期間を指定…")
          )
        ),
        ui.mqMonth === "custom" && React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap", alignItems: "center" } },
          React.createElement("input", { type: "date", style: Object.assign({}, st.input, { height: 44, width: 150 }), value: ui.mqFrom, onChange: (e) => set({ mqFrom: e.target.value }) }),
          React.createElement("span", { style: { color: "var(--soft)" } }, "〜"),
          React.createElement("input", { type: "date", style: Object.assign({}, st.input, { height: 44, width: 150 }), value: ui.mqTo, onChange: (e) => set({ mqTo: e.target.value }) })
        ),
        wageMissing && React.createElement("div", { style: { background: "#fdf6f6", border: "1px solid #f0dbdb", borderRadius: 10, padding: "10px 14px", marginBottom: 14, fontSize: 13, color: "var(--aka)", fontWeight: 600 } }, "時給未設定のチームがあります（初期値または全社平均 ¥" + mqWageForTeam(null, mqSettings).toLocaleString() + "/h で計算中。MQ設定で確定してください）"),
        mqBody
      ),
      React.createElement(SI)
    );
  }

  // ── MQ設定: チーム別平均時給・閲覧コード。閲覧コード通過後のみ到達できる ──
  if (ui.screen === "mq_settings") {
    const mqSettings = data.mqSettings || {};
    const viewCode = mqSettings.viewCode || "";
    let unlocked = false;
    try { unlocked = !!viewCode && localStorage.getItem(MQ_UNLOCK_KEY) === viewCode; } catch (e) { unlocked = false; }
    if (!unlocked) {
      // 直接この画面へ遷移された場合（ブラウザ戻る等）はゲートへ差し戻す
      return React.createElement(Shell, null,
        React.createElement(Header, { title: "MQ設定", back: () => set({ screen: "mq_analysis" }) }),
        React.createElement(Body, null,
          React.createElement("div", { style: { color: "var(--soft)", fontSize: 14, textAlign: "center", padding: 24 } }, "先にMQ分析の閲覧コードで開いてください")
        ),
        React.createElement(SI)
      );
    }
    // 時給欄はTEAMS固定ではなく、品番の担当チーム・保存済みキーも含めて動的に列挙（将来のチーム追加に対応）
    const mqTeams = mqTeamList(allSummary, mqSettings.teamWages);
    // 未保存のチームは初期値（2026-09確定）をプリフィルして、そのまま保存できるようにする
    const prefill = {};
    mqTeams.forEach((t) => { const w = mqSettings.teamWages && mqSettings.teamWages[t]; prefill[t] = (w > 0) ? w : (MQ_DEFAULT_TEAM_WAGES[t] || ""); });
    const form = ui.mqSettingsForm || { teamWages: prefill, defaultWage: (mqSettings.defaultWage > 0) ? mqSettings.defaultWage : MQ_DEFAULT_WAGE, viewCode: viewCode };
    const setForm = (patch) => set({ mqSettingsForm: Object.assign({}, form, patch) });
    const saveMqSettings = () => {
      const wages = {};
      mqTeams.forEach((t) => { const w = parseFloat(form.teamWages[t]) || 0; if (w > 0) wages[t] = w; });
      const defaultWage = parseFloat(form.defaultWage) || MQ_DEFAULT_WAGE;
      // 空欄保存は不可（空にするとゲート1に戻り、誰でも新しいコードを設定できてしまうため）
      const newCode = (form.viewCode || "").trim();
      if (!newCode) { window.alert("閲覧コードを入力してください"); return; }
      const nms = Object.assign({}, mqSettings, { teamWages: wages, defaultWage: defaultWage, viewCode: newCode, monthlyF: mqSettings.monthlyF || {} });
      const nd = Object.assign({}, data, { mqSettings: nms });
      applyLocal({ mqSettings: nms }, () => gasSave(nd));
      // 閲覧コードを変更した場合、保存した本人がロックアウトされないようlocalStorageも合わせて更新
      try { localStorage.setItem(MQ_UNLOCK_KEY, newCode); } catch (e) {}
      set({ screen: "mq_analysis", mqSettingsForm: null, mqUnlockTick: Date.now(), quoteSaved: false });
    };
    // 量産見積もりの係数。入力するまでは保存されている値を表示する
    const cur = quoteSettingsOf(data);
    const qForm = ui.quoteForm || {
      yenPerMin: String(cur.yenPerMin), cutPct: String(cur.cutPct), finishPct: String(cur.finishPct), cutMinTotal: String(cur.cutMinTotal), cutLowPct: String(cur.cutLowPct),
      markupPct: String(cur.markupPct), lotStepPct: String(cur.lotStepPct),
    };
    const setQForm = (patch) => set({ quoteForm: Object.assign({}, qForm, { error: "" }, patch), quoteSaved: false });
    const qInputEl = (label, value, onChange, max) => React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 44 }), type: "number", inputMode: "decimal", min: "0", max: max, "aria-label": label, value: value, onChange: (e) => onChange(e.target.value) });
    const formStep = lotStepPctOf(qForm); // 入力中の段ごとの割増（空欄なら保存中の値で倍率を出す。範囲外なら倍率は出さない）
    const qNote = { fontSize: 11, color: "var(--soft)", marginTop: 4, lineHeight: 1.6 };
    const saveQuote = () => {
      const r = saveQuoteSettings(qForm);
      set({ quoteForm: r.error ? Object.assign({}, qForm, { error: r.error }) : null, quoteSaved: !r.error });
    };
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "MQ設定", back: () => set({ screen: "mq_analysis", mqSettingsForm: null, quoteForm: null, quoteSaved: false }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: st.card },
          React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginBottom: 14, lineHeight: 1.6 } }, "チーム別の平均時給とMQ分析ページの閲覧コードを設定します。個人別の時給はここに追加しないでください（全データが各端末に配信されるため、個人情報は入れない設計です）。"),
          mqTeams.map((t) => React.createElement(FormRow, { key: t, label: t + " 平均時給（円/時）" },
            React.createElement("input", { style: st.input, type: "number", min: "0", value: form.teamWages[t] != null ? form.teamWages[t] : "", onChange: (e) => setForm({ teamWages: Object.assign({}, form.teamWages, { [t]: e.target.value }) }) })
          )),
          React.createElement(FormRow, { label: "全社平均時給（円/時）※時給未設定のチーム・チーム不明の時間に使う" },
            React.createElement("input", { style: st.input, type: "number", min: "0", value: form.defaultWage != null ? form.defaultWage : "", onChange: (e) => setForm({ defaultWage: e.target.value }) })
          ),
          React.createElement(FormRow, { label: "閲覧コード" },
            React.createElement("input", { style: st.input, type: "text", value: form.viewCode, onChange: (e) => setForm({ viewCode: e.target.value }) })
          ),
          ui.quoteForm && React.createElement("div", { style: { color: "var(--aka)", fontSize: 13, fontWeight: 600, marginBottom: 8 } }, "見積もり係数は未保存です（下の『係数を保存する』で保存してください）"),
          React.createElement("button", { style: st.primaryBtn, onClick: saveMqSettings }, "保存する")
        ),
        React.createElement("div", { style: st.card },
          React.createElement("div", { style: { fontSize: 14, fontWeight: 700, marginBottom: 12 } }, "量産見積もりの係数"),
          React.createElement(FormRow, { label: "分単価（円/分）" }, qInputEl("分単価（円/分）", qForm.yenPerMin, (v) => setQForm({ yenPerMin: v }))),
          React.createElement(FormRow, { label: "裁断賃（縫製料金の%）" }, qInputEl("裁断賃（%）", qForm.cutPct, (v) => setQForm({ cutPct: v }))),
          React.createElement(FormRow, { label: "仕上げ（縫製料金の%）" }, qInputEl("仕上げ（%）", qForm.finishPct, (v) => setQForm({ finishPct: v }))),
          React.createElement(FormRow, { label: "裁断賃の割増判定額（円）" },
            qInputEl("裁断賃の割増判定額（円）", qForm.cutMinTotal, (v) => setQForm({ cutMinTotal: v })),
            React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginTop: 4, lineHeight: 1.6 } }, "ロットの裁断賃合計（通常の裁断率で計算）がこの額を下回ると、裁断率を下の値にします。0 なら判定しません")
          ),
          React.createElement(FormRow, { label: "判定額未満のときの裁断率（%）" }, qInputEl("判定額未満のときの裁断率（%）", qForm.cutLowPct, (v) => setQForm({ cutLowPct: v }))),
          React.createElement(FormRow, { label: "全体の割増（%）" },
            qInputEl("全体の割増（%）", qForm.markupPct, (v) => setQForm({ markupPct: v }), String(MARKUP_MAX)),
            React.createElement("div", { style: qNote }, "縫製・裁断・仕上げの合計に、枚数に関係なく必ず掛けます。20 なら 1.2倍です")
          ),
          React.createElement(FormRow, { label: "段ごとの割増（%）" },
            qInputEl("段ごとの割増（%）", qForm.lotStepPct, (v) => setQForm({ lotStepPct: v }), String(LOT_STEP_MAX)),
            React.createElement("div", { style: qNote }, lotStepLabel(0) + "を基準に、" + LOT_STEP_MINS.slice(1).map((m, i) => lotStepLabel(i + 1)).join("、") + "と段が下がるごとに重ねて掛けます。25 なら 1.25倍ずつです。" + LOT_SAMPLE_MAX + "枚以下はサンプル代をそのまま使います"),
            React.createElement("div", { style: qNote }, lotMulSample(lotStepPctInvalid(qForm) ? null : formStep === null ? cur.lotStepPct : formStep))
          ),
          qForm.error && React.createElement("div", { style: { color: "var(--aka)", fontSize: 13, fontWeight: 600, marginBottom: 10 } }, qForm.error),
          React.createElement("button", { style: Object.assign({}, st.primaryBtn, { minHeight: 48 }), onClick: saveQuote }, "係数を保存する"),
          ui.quoteSaved && React.createElement("div", { role: "status", style: { fontSize: 13, fontWeight: 600, marginTop: 8 } }, "係数を保存しました"),
          React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginTop: 10, lineHeight: 1.6 } }, "この係数はこれから計算する見積もりに使います。保存済みの見積もりは変わりません。品番ごとの段ごとの割増はサンプル編集で上書きできます（全体の割増は品番ごとには変えられません）")
        )
      ),
      React.createElement(SI)
    );
  }

  // ── 会社カレンダー設定: 月表示、日をタップで稼働⇔休業をトグル。保存は既存 save アクション ──
  // ── 途中アラーム（管理者向け）: 社長に相談の一覧・目標の時間あたり売上の表・アラームを出せない品番 ──
  // 閲覧コードでは隠さない（目標の数字は経営指針書で社員に配っているもの。個人の数字は出さない）
  if (ui.screen === "alarm_admin") {
    const mqSettings = data.mqSettings || {};
    const saved = mqSettings.rateTargets || {};
    const thisYear = today().slice(0, 4);
    const years = Object.keys(RATE_TARGETS_DEFAULT).concat(Object.keys(saved), [thisYear, String(Number(thisYear) + 1)])
      .filter((y, i, a) => /^\d{4}$/.test(y) && a.indexOf(y) === i).sort();
    // 表に出すチーム: TEAMS と、その年の表（既定値・保存値）にあるチーム
    const teamsOfYear = (y) => {
      const set = {};
      TEAMS.forEach((t) => { set[t] = true; });
      Object.keys((RATE_TARGETS_DEFAULT[y] || {})).forEach((t) => { set[t] = true; });
      Object.keys((saved[y] || {})).forEach((t) => { set[t] = true; });
      return Object.keys(set);
    };
    // 編集中の値。年を選び直すと、その年の今の値（保存値 > 既定値）を入れ直す
    const formFor = (y) => {
      const rows = {};
      teamsOfYear(y).forEach((t) => {
        const row = (saved[y] && Array.isArray(saved[y][t])) ? saved[y][t] : ((RATE_TARGETS_DEFAULT[y] || {})[t] || [null, null, null, null]);
        rows[t] = [0, 1, 2, 3].map((q) => (row[q] > 0 ? String(row[q]) : ""));
      });
      return { year: y, rows: rows, saved: false };
    };
    const form = ui.alarmAdminForm || formFor(years.indexOf(thisYear) >= 0 ? thisYear : years[0]);
    const setForm = (patch) => set({ alarmAdminForm: Object.assign({}, form, { saved: false }, patch) });
    const saveTargets = () => {
      const yearRows = {};
      Object.keys(form.rows).forEach((t) => {
        yearRows[t] = form.rows[t].map((v) => { const n = parseFloat(v); return (Number.isFinite(n) && n > 0) ? n : null; });
      });
      const next = Object.assign({}, saved, { [form.year]: yearRows });
      const nms = Object.assign({}, mqSettings, { rateTargets: next });
      const nd = Object.assign({}, data, { mqSettings: nms });
      applyLocal({ mqSettings: nms }, () => gasSave(nd));
      set({ alarmAdminForm: Object.assign({}, form, { saved: true }) });
    };
    const Q_LABELS = ["1〜3月", "4〜6月", "7〜9月", "10〜12月"];
    const REASON_LABELS = { "no-price": "単価または枚数が未入力", "no-target": "目標が未設定" };
    const partLabel = (p) => p.partNo + (p.partName ? "（" + p.partName + "）" : "");
    // 社長に相談の記録（新しい順。同じ日は段階の高い順）
    const helpNotes = (data.alarmNotes || []).filter((n) => n && n.needHelp).slice()
      .sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.level - a.level));
    // アラームを出せない社内の品番（進行中・社内チーム・サンプル以外）。理由は「単価または枚数が未入力」「目標が未設定」だけを出す
    const cannot = partSummary.filter((p) => !p.closedAt && p.assigneeType === "team" && p.assignee && p.assignee !== "未割当" && p.assignee !== "サンプルチーム")
      .filter((p) => alarmStates[p.id] && REASON_LABELS[alarmStates[p.id].reason]);
    const openPart = (partId) => set({ activePartId: partId, screen: "part_detail", prevScreen: "alarm_admin" });
    const cellSt = { padding: "6px 4px", fontSize: 13, textAlign: "left", verticalAlign: "middle" };
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "途中アラーム（管理者向け）", back: () => set({ screen: "home", alarmAdminForm: null }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", lineHeight: 1.7, marginBottom: 14 } }, "品番の実際の作業時間が、想定する総作業時間（縫製売上 ÷ チームの目標の時間あたり売上）の 25%・50%・75% に達すると、ホーム画面に「確認待ち」が出ます。想定時間が" + ALARM_SMALL_PART_HOURS + "時間未満の品番は 50% の1回だけです。目標は、その品番を縫い始めた日の四半期のものを使います。"),
        // ① 社長に相談
        React.createElement("div", { style: st.card },
          React.createElement("div", { style: { fontSize: 14, fontWeight: 700, marginBottom: 8 } }, "「社長に相談」に印がついた記録"),
          helpNotes.length === 0
            ? React.createElement("div", { style: { color: "#bbb", fontSize: 13, padding: "8px 0" } }, "いまはありません")
            : helpNotes.map((n) => {
                const part = data.parts.find((p) => p.id === n.partId);
                return React.createElement("button", { key: n.id, type: "button", style: { display: "block", width: "100%", minHeight: 44, background: "none", border: "none", borderBottom: "1px solid var(--line-soft)", padding: "8px 0", fontSize: 13, color: "var(--ink)", textAlign: "left", cursor: part ? "pointer" : "default", lineHeight: 1.6, fontFamily: "inherit" }, onClick: () => { if (part) openPart(part.id); } },
                  React.createElement("div", { style: { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline" } },
                    React.createElement("span", { style: { color: "var(--soft)", flex: "none" } }, fmtMD(n.date)),
                    React.createElement("span", { style: { fontWeight: 700 } }, part ? partLabel(part) : "削除済みの品番"),
                    part && part.assignee && React.createElement("span", { style: { color: "var(--soft)" } }, part.assignee),
                    React.createElement("span", { style: { fontWeight: 700 } }, n.level + "%")
                  ),
                  React.createElement("div", { style: { color: "var(--soft)", fontSize: 12 } }, alarmNoteText(n) + (n.memo ? "　「" + n.memo + "」" : "") + "　— " + (n.memberName || ""))
                );
              })
        ),
        // ② 目標の時間あたり売上の表
        React.createElement("div", { style: st.card },
          React.createElement("div", { style: { fontSize: 14, fontWeight: 700, marginBottom: 4 } }, "チームの目標の時間あたり売上（円）"),
          React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", lineHeight: 1.6, marginBottom: 10 } }, "四半期ごとの目標です。空欄は「目標なし」で、そのチーム・時期の品番にはアラームを出しません。保存すると既定値より優先されます。"),
          React.createElement(FormRow, { label: "年" },
            React.createElement("select", { style: Object.assign({}, st.input, { minHeight: 44 }), value: form.year, onChange: (e) => set({ alarmAdminForm: formFor(e.target.value) }) },
              years.map((y) => React.createElement("option", { key: y, value: y }, y + "年"))
            )
          ),
          React.createElement("div", { style: { overflowX: "auto" } },
            React.createElement("table", { style: { width: "100%", borderCollapse: "collapse", tableLayout: "fixed" } },
              React.createElement("colgroup", null, React.createElement("col", { style: { width: "28%" } }), [0, 1, 2, 3].map((q) => React.createElement("col", { key: q, style: { width: "18%" } }))),
              React.createElement("thead", null, React.createElement("tr", null,
                React.createElement("th", { style: Object.assign({}, cellSt, { color: "var(--soft)", fontWeight: 600, fontSize: 11 }) }, "チーム"),
                Q_LABELS.map((q) => React.createElement("th", { key: q, style: Object.assign({}, cellSt, { color: "var(--soft)", fontWeight: 600, fontSize: 11 }) }, q))
              )),
              React.createElement("tbody", null, Object.keys(form.rows).map((t) => React.createElement("tr", { key: t },
                React.createElement("td", { style: Object.assign({}, cellSt, { fontWeight: 700, fontSize: 12, wordBreak: "keep-all", overflowWrap: "anywhere" }) }, t),
                [0, 1, 2, 3].map((q) => React.createElement("td", { key: q, style: Object.assign({}, cellSt, { padding: "6px 2px" }) },
                  React.createElement("input", { style: Object.assign({}, st.input, { minHeight: 44, padding: "8px 4px", fontSize: 14, textAlign: "center" }), type: "number", inputMode: "numeric", min: "0", placeholder: "なし", "aria-label": t + " " + Q_LABELS[q], value: form.rows[t][q],
                    onChange: (e) => { const rows = Object.assign({}, form.rows); rows[t] = rows[t].slice(); rows[t][q] = e.target.value; setForm({ rows: rows }); } })
                ))
              )))
            )
          ),
          React.createElement("button", { style: Object.assign({}, st.primaryBtn, { minHeight: 48, marginTop: 12 }), onClick: saveTargets }, form.year + "年の目標を保存する"),
          form.saved && React.createElement("div", { role: "status", style: { fontSize: 13, fontWeight: 600, marginTop: 8 } }, "保存しました"),
          React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginTop: 10, lineHeight: 1.6 } }, "縫い始めた品番の想定時間は、その時点の目標で計算し直されます（アラームの段階も計算し直されます）。")
        ),
        // ③ アラームを出せない品番
        React.createElement("div", { style: st.card },
          React.createElement("div", { style: { fontSize: 14, fontWeight: 700, marginBottom: 4 } }, "アラームを出せない社内の品番"),
          React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", lineHeight: 1.6, marginBottom: 8 } }, "進行中の社内の品番のうち、単価・枚数が入っていないか、担当チームのその時期の目標が無いものです。"),
          cannot.length === 0
            ? React.createElement("div", { style: { color: "#bbb", fontSize: 13, padding: "8px 0" } }, "いまはありません")
            : cannot.map((p) => React.createElement("button", { key: p.id, type: "button", style: { display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 44, background: "none", border: "none", borderBottom: "1px solid var(--line-soft)", padding: "6px 0", fontSize: 13, color: "var(--ink)", textAlign: "left", cursor: "pointer", fontFamily: "inherit" }, onClick: () => openPart(p.id) },
                React.createElement("span", { style: { fontWeight: 700, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, partLabel(p)),
                React.createElement("span", { style: { color: "var(--soft)", flex: "none" } }, p.assignee),
                React.createElement("span", { style: { flex: "none", fontSize: 12, color: "var(--iquta)", border: "1px solid var(--line)", borderRadius: 4, padding: "1px 6px" } }, REASON_LABELS[alarmStates[p.id].reason]),
                React.createElement("span", { style: { flex: "0 0 auto", color: "#bbb", fontSize: 18 } }, "›")
              ))
        )
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "company_calendar") {
    const cal = effectiveCalendar(data);
    const cMonth = ui.ccalMonth || today().slice(0, 7);
    const cParsed = cMonth.split("-").map(Number);
    const cy = cParsed[0], cm = cParsed[1];
    const firstDay = new Date(cy, cm - 1, 1).getDay();
    const daysInMonth = new Date(cy, cm, 0).getDate();
    const prevM = cm === 1 ? (cy - 1) + "-12" : cy + "-" + String(cm - 1).padStart(2, "0");
    const nextM = cm === 12 ? (cy + 1) + "-01" : cy + "-" + String(cm + 1).padStart(2, "0");
    const yearKey = String(cy);
    const yearRegistered = !!cal[yearKey];
    const offList = cal[yearKey] || [];
    const todayStr = today();
    const toggleOff = (ds) => {
      // 内蔵初期値も含めた「実効カレンダー」を丸ごと保存する（初回タップで内蔵の全年分も一緒に保存される）
      const nc = {};
      Object.keys(cal).forEach((k) => { nc[k] = (cal[k] || []).slice(); });
      if (!nc[yearKey]) nc[yearKey] = [];
      const i = nc[yearKey].indexOf(ds);
      if (i >= 0) nc[yearKey].splice(i, 1); else { nc[yearKey].push(ds); nc[yearKey].sort(); }
      const nd = Object.assign({}, data, { companyCalendar: nc });
      applyLocal({ companyCalendar: nc }, () => gasSave(nd));
    };
    const cells = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "会社カレンダー", back: () => set({ screen: "home" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: { fontSize: 12, color: "#888", marginBottom: 12, lineHeight: 1.7 } }, "日をタップすると稼働⇔休業が切り替わります。変更はすぐ保存され、生産スケジュールの目標完了日（納期の稼働日7日前）と「目標から逆算して提案」の計算に使われます。すでに決めた作業日は自動では動きません（休業に変えた日に作業日が残っているときは、スケジュール編集で外してください）。曜日や祝日での自動判定はしません（一覧にある日だけが休業日）。"),
        React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 } },
          React.createElement("button", { style: Object.assign({}, st.ghostBtn, { minWidth: 44, minHeight: 44, fontSize: 18, color: "var(--iquta)" }), onClick: () => set({ ccalMonth: prevM }) }, "‹"),
          React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, cy + "年" + cm + "月"),
          React.createElement("button", { style: Object.assign({}, st.ghostBtn, { minWidth: 44, minHeight: 44, fontSize: 18, color: "var(--iquta)" }), onClick: () => set({ ccalMonth: nextM }) }, "›")
        ),
        !yearRegistered && React.createElement("div", { style: { background: "#fdf6f6", border: "1px solid #f0dbdb", borderRadius: 10, padding: "10px 14px", marginBottom: 12, fontSize: 13, color: "var(--aka)", fontWeight: 600 } }, cy + "年のカレンダーは未登録です（全日稼働扱い）。休業日をタップすると登録が始まります"),
        React.createElement("div", { style: { fontSize: 12, color: "#888", marginBottom: 8 } }, cy + "年の休業日: " + offList.length + "日"),
        React.createElement("div", { style: { background: "#fff", borderRadius: 12, padding: "10px", border: "1px solid var(--line)", marginBottom: 16 } },
          React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", marginBottom: 6 } },
            ["日", "月", "火", "水", "木", "金", "土"].map((d, i) =>
              React.createElement("div", { key: d, style: { textAlign: "center", fontSize: 11, fontWeight: 700, color: i === 0 ? "#c00" : i === 6 ? "var(--iquta)" : "#aaa", padding: "4px 0" } }, d)
            )
          ),
          React.createElement("div", { style: { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 } },
            cells.map((d, i) => {
              if (!d) return React.createElement("div", { key: "e" + i, style: { minHeight: 48 } });
              const ds = cMonth + "-" + String(d).padStart(2, "0");
              const isOff = offList.indexOf(ds) >= 0;
              const isToday = ds === todayStr;
              return React.createElement("button", {
                key: "d" + i,
                onClick: () => toggleOff(ds),
                style: {
                  minHeight: 48, borderRadius: 6, padding: "4px 2px", cursor: "pointer",
                  background: isOff ? GANTT_OFF : "#fff",
                  border: isToday ? "2px solid var(--iquta)" : "1px solid " + (isOff ? "#d9dce3" : "var(--line-soft)"),
                  display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2,
                },
              },
                React.createElement("div", { style: { fontSize: 13, fontWeight: 700, color: isOff ? "#9aa1ad" : "var(--ink)" } }, d),
                React.createElement("div", { style: { fontSize: 9, fontWeight: 700, color: isOff ? "#9aa1ad" : "var(--iquta)" } }, isOff ? "休業" : "稼働")
              );
            })
          )
        )
      ),
      React.createElement(SI)
    );
  }

  if (ui.screen === "kotei_phrases") {
    const cats = (data.koteiPhrases && Object.keys(data.koteiPhrases).length) ? data.koteiPhrases : KOTEI_PHRASE_CATS;
    const catKeys = Object.keys(cats);
    const cur = (ui.koteiPhCat && cats[ui.koteiPhCat]) ? ui.koteiPhCat : catKeys[0];
    const list = cats[cur] || [];
    const commit = function (newCats) { const nd = Object.assign({}, data, { koteiPhrases: newCats }); applyLocal({ koteiPhrases: newCats }, () => gasSave(nd)); };
    const addPhrase = function () { const w = (ui.koteiPhInput || "").trim(); if (!w) return; const nc = JSON.parse(JSON.stringify(cats)); if ((nc[cur] || []).indexOf(w) < 0) nc[cur] = (nc[cur] || []).concat([w]); commit(nc); set({ koteiPhInput: "" }); };
    const delPhrase = function (w) { const nc = JSON.parse(JSON.stringify(cats)); nc[cur] = (nc[cur] || []).filter(function (x) { return x !== w; }); commit(nc); };
    const reorder = function (from, to) { if (from == null || from === to) return; const nc = JSON.parse(JSON.stringify(cats)); const arr = nc[cur]; const item = arr.splice(from, 1)[0]; arr.splice(to, 0, item); commit(nc); };
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "作業候補の編集", back: () => set({ screen: "kotei_list" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: { fontSize: 12, color: "#888", marginBottom: 12 } }, "分類を選んで、作業の言葉を追加・削除できます。ここで変えた候補は、全員・全工程表に反映されます。"),
        React.createElement("div", { style: { display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" } },
          catKeys.map(function (c) { return React.createElement("button", { key: c, style: { border: "1px solid " + (cur === c ? "#0f3d4a" : "#d9d5c8"), background: cur === c ? "#0f3d4a" : "#fff", color: cur === c ? "#fff" : "#555", borderRadius: 14, padding: "6px 16px", fontSize: 13, fontWeight: 700 }, onClick: () => set({ koteiPhCat: c }) }, c); })
        ),
        React.createElement("div", { style: { display: "flex", gap: 8, marginBottom: 16 } },
          React.createElement("input", { style: Object.assign({}, st.input, { flex: 1, marginBottom: 0 }), placeholder: "「" + cur + "」に追加する言葉", value: ui.koteiPhInput, onChange: (e) => set({ koteiPhInput: e.target.value }), onKeyDown: function (e) { if (e.key === "Enter") addPhrase(); } }),
          React.createElement("button", { style: { border: "none", background: "#0f3d4a", color: "#fff", borderRadius: 8, padding: "0 18px", fontSize: 14, fontWeight: 700 }, onClick: addPhrase }, "追加")
        ),
        React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 8 } },
          list.map(function (w, i) { return React.createElement("div", {
            key: w, draggable: true,
            onDragStart: function (e) { e.dataTransfer.effectAllowed = "move"; set({ koteiDrag: i }); },
            onDragOver: function (e) { e.preventDefault(); },
            onDrop: function (e) { e.preventDefault(); reorder(ui.koteiDrag, i); set({ koteiDrag: null }); },
            onDragEnd: function () { set({ koteiDrag: null }); },
            style: { display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid " + (ui.koteiDrag === i ? "#0f3d4a" : "#d9d5c8"), borderRadius: 16, padding: "6px 6px 6px 8px", fontSize: 13, cursor: "grab", background: ui.koteiDrag === i ? "var(--iquta-bg)" : "#fff" }
          },
            React.createElement("span", { style: { color: "#bbb", fontSize: 13, cursor: "grab", userSelect: "none" } }, "⠿"),
            w,
            React.createElement("button", { style: { border: "none", background: "none", color: "#c0271d", fontSize: 16, cursor: "pointer", padding: "0 4px", lineHeight: 1 }, onClick: () => delPhrase(w) }, "✕")
          ); })
        ),
        list.length === 0 && React.createElement(Empty, null, "この分類の候補はまだありません")
      ),
      React.createElement(SI)
    );
  }

  // ── 標準工程表テンプレの管理画面：雛形そのものの編集・登録・削除だけを行う。
  //    品番の工程表はここからは作れない（品番詳細 → 📐工程分析表 → テンプレ選択、の一方向のみ）。
  if (ui.screen === "kotei_templates") {
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "標準工程表テンプレ", back: () => set({ screen: "kotei_list" }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: { fontSize: 12, color: "#888", marginBottom: 12 } }, "新しい品番の工程表を作るときの雛形です。品番詳細の「📐 工程分析表」から、ここにあるテンプレを選んでコピーして使います。ここを直しても、コピー済みの品番の工程表は変わりません。"),

        // ── 標準工程表テンプレ：品番に紐づかない骨格。新品番はここからコピーして作る（P1/P3）
        React.createElement("div", { style: { background: "#fff", border: "1px solid #d9d5c8", borderRadius: 10, padding: 12, marginBottom: 12 } },
          // 見出しをトグルに：普段は閉じていて、押すと9本のリストが開く（工程管理画面のノイズを減らす）
          React.createElement("button", { style: { width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", background: "none", border: "none", padding: 0, cursor: "pointer", marginBottom: ui.tplOpen ? 8 : 0 }, onClick: () => set({ tplOpen: !ui.tplOpen }) },
            React.createElement("span", { style: { fontSize: 13, fontWeight: 700, color: "#0f3d4a" } }, "📋 標準工程表テンプレ（" + koteiTemplates().length + "件）"),
            React.createElement("span", { style: { fontSize: 13, color: "#0f3d4a" } }, ui.tplOpen ? "▼ 閉じる" : "▶ 開く")
          ),
          ui.tplOpen && koteiTemplates().length === 0 && React.createElement("button", { style: { width: "100%", border: "1px dashed #0f3d4a", background: "#eef3f4", color: "#0f3d4a", borderRadius: 8, padding: 12, fontSize: 13, fontWeight: 700, marginBottom: 8 }, onClick: () => { if (window.confirm("標準テンプレ9本（スカート2種・パンツ・シャツ・ブラウス・ワンピース2種・ジャケット2種）を一括登録しますか？")) seedStandardTemplates(); } }, "📥 標準9テンプレを一括登録"),
          ui.tplOpen && koteiTemplates().map((t) => {
            const n = (t.blocks || []).filter((b) => b.type === "step").length;
            return React.createElement("div", { key: t.id, style: { display: "flex", gap: 6, alignItems: "center", marginBottom: 6 } },
              React.createElement("button", { style: { flex: 1, textAlign: "left", border: "1px solid #e0deda", background: "#faf9f7", borderRadius: 8, padding: "10px 12px", fontSize: 13, fontWeight: 700, color: "#333" }, onClick: () => set({ koteiTplId: t.id, koteiPartId: null, screen: "kotei_edit" }) }, (t.templateName || "無題") + "（" + n + "工程）"),
              React.createElement("button", { style: { border: "1px solid #e0deda", background: "#fff", borderRadius: 8, padding: "10px 10px", fontSize: 12 }, onClick: () => { const nm = window.prompt("テンプレ名", t.templateName || ""); if (nm) saveKotei(Object.assign({}, t, { templateName: nm, updatedAt: today() })); } }, "✏️")
            );
          }),
          ui.tplOpen && React.createElement("button", { style: { width: "100%", border: "1px solid #d9d5c8", background: "#fff", color: "#555", borderRadius: 8, padding: 10, fontSize: 12, fontWeight: 700, marginTop: 2 }, onClick: () => { const nm = window.prompt("新しいテンプレの名前", ""); if (!nm) return; const rec = { id: genId(), partId: null, templateName: nm, blocks: [], totalSec: 0, updatedAt: today() }; saveKotei(rec); set({ koteiTplId: rec.id, koteiPartId: null, screen: "kotei_edit" }); } }, "＋ 新しいテンプレを作る"),
          ui.tplOpen && koteiTemplates().length > 0 && React.createElement("button", { style: { width: "100%", border: "1px solid #e0b0b0", background: "#fff", color: "#c00", borderRadius: 8, padding: 9, fontSize: 11, fontWeight: 700, marginTop: 6 }, onClick: () => { if (window.confirm("テンプレ " + koteiTemplates().length + " 件をすべて削除します。\n品番の工程表・作業記録・売上には影響しません。\n削除後は「標準9テンプレを一括登録」で入れ直せます。よろしいですか？")) deleteAllTemplates(); } }, "🗑 テンプレをすべて削除（品番の工程表は消えません）")
        ),
      ),
      React.createElement(SI)
    );
  }

  // ── 工程表の新規作成方法を選ぶ（白紙 or 標準テンプレからコピー）
  if (ui.screen === "kotei_new_choice" && ui.koteiNewPartId) {
    const part = data.parts.find((p) => p.id === ui.koteiNewPartId);
    if (!part) { return null; }
    const tpls = koteiTemplates();
    // 過去の品番からコピー：工程表を持つ品番（自分以外）を新しい順に並べる。
    const copyable = (data.koteiSheets || [])
      .filter(function (s) { return s.partId && s.partId !== part.id; })
      .map(function (s) { const p = data.parts.find(function (x) { return x.id === s.partId; }); return p ? { sheet: s, part: p } : null; })
      .filter(Boolean)
      .sort(function (a, b) { return (b.sheet.updatedAt || "").localeCompare(a.sheet.updatedAt || ""); });
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "工程表を作る", back: () => set({ screen: "part_detail", koteiNewPartId: null }) }),
      React.createElement(Body, null,
        React.createElement("div", { style: Object.assign({}, st.card, { marginBottom: 12 }) },
          React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, part.partNo),
          part.partName && React.createElement("div", { style: { fontSize: 12, color: "#888", marginTop: 2 } }, part.partName)
        ),
        React.createElement("button", { style: { width: "100%", border: "1px solid #d9d5c8", background: "#fff", borderRadius: 10, padding: 14, fontSize: 14, fontWeight: 700, color: "#333", marginBottom: 8, textAlign: "left" }, onClick: () => set({ koteiPartId: part.id, koteiReturn: "part_detail", screen: "kotei_edit", koteiNewPartId: null }) }, "白紙から作る"),
        React.createElement("button", { style: { width: "100%", border: "1px solid #d9d5c8", background: "#fff", borderRadius: 10, padding: 14, fontSize: 14, fontWeight: 700, color: "#333", marginBottom: 14, textAlign: "left" }, onClick: () => set({ screen: "kotei_import" }) }, "メモから取り込む（書き起こしを貼り付け）"),
        tpls.length > 0 && React.createElement(SectionLabel, null, "標準テンプレからコピーして作る"),
        tpls.length > 0 && React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginBottom: 8 } }, "全工程がコピーされます。コピー後に工程の抜き差し・時間記入をしてください。テンプレ本体は変わりません。"),
        tpls.map((t) => {
          const n = (t.blocks || []).filter((b) => b.type === "step").length;
          return React.createElement("button", { key: t.id, style: { width: "100%", border: "1px solid var(--line)", background: "var(--iquta-bg)", borderRadius: 10, padding: 14, fontSize: 14, fontWeight: 700, color: "var(--iquta)", marginBottom: 8, textAlign: "left" }, onClick: () => createSheetFromTemplate(t, part.id) }, (t.templateName || "無題") + "（" + n + "工程）");
        }),
        copyable.length > 0 && React.createElement(SectionLabel, null, "過去の品番からコピーして作る"),
        copyable.length > 0 && React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginBottom: 8 } }, "選んだ品番の全工程・図・数量をまるごとコピーします。コピー後にこの品番で自由に修正できます。コピー元の工程表は変わりません。"),
        copyable.length > 0 && React.createElement("div", { style: { maxHeight: "46vh", overflowY: "auto", margin: "0 -2px", padding: "0 2px" } },
          copyable.map(function (o) {
            const n = (o.sheet.blocks || []).filter(function (b) { return b.type === "step"; }).length;
            return React.createElement("button", { key: o.sheet.id, style: { width: "100%", border: "1px solid var(--line)", background: "#fff", borderRadius: 10, padding: 14, marginBottom: 8, textAlign: "left", display: "block" }, onClick: () => copySheetFromPart(o.sheet, part.id) },
              React.createElement("div", { style: { fontSize: 14, fontWeight: 700, color: "var(--iquta)" } }, o.part.partNo + (o.part.partName ? "　" + o.part.partName : "")),
              React.createElement("div", { style: { fontSize: 11, color: "#888", marginTop: 3, fontWeight: 400 } }, n + "工程" + (o.sheet.updatedAt ? "　・　" + o.sheet.updatedAt + " 更新" : ""))
            );
          })
        )
      ),
      React.createElement(SI)
    );
  }

  // ── 手書きメモ取り込み（P2）：kotei_new_choiceの3択目から入る。確定でcreateSheetFromMemoへ ──
  if (ui.screen === "kotei_import" && ui.koteiNewPartId) {
    const part = data.parts.find((p) => p.id === ui.koteiNewPartId);
    if (!part) { return null; }
    return React.createElement(KoteiMemoImport, {
      part: part,
      onConfirm: (rows) => createSheetFromMemo(rows, part.id),
      back: () => set({ screen: "kotei_new_choice" }),
      SI: SI,
    });
  }

  if (ui.screen === "kotei_list") {
    const q = (ui.koteiSearch || "").trim();
    const withKotei = (data.koteiSheets || []).map(function (s) {
      const p = data.parts.find(function (x) { return x.id === s.partId; });
      return p ? { sheet: s, part: p } : null;
    }).filter(Boolean);
    const filtered = (q ? withKotei.filter(function (o) { return (o.part.partNo || "").indexOf(q) >= 0 || (o.part.partName || "").indexOf(q) >= 0; }) : withKotei)
      .sort(function (a, b) { return (b.sheet.updatedAt || "").localeCompare(a.sheet.updatedAt || ""); });
    return React.createElement(Shell, null,
      React.createElement(Header, { title: "📐 工程分析表", back: () => set({ screen: "home" }) }),
      React.createElement(Body, null,
        React.createElement("button", { style: { width: "100%", border: "1px solid var(--line)", background: "#fff", color: "var(--iquta)", borderRadius: 8, padding: 10, fontSize: 13, fontWeight: 700, marginBottom: 8 }, onClick: () => set({ screen: "kotei_phrases" }) }, "作業候補（アイロン・ミシン・その他）を編集"),
        React.createElement("button", { style: { width: "100%", border: "1px solid var(--line)", background: "#fff", color: "var(--iquta)", borderRadius: 8, padding: 10, fontSize: 13, fontWeight: 700, marginBottom: 8 }, onClick: () => set({ screen: "kotei_parts" }) }, "パーツ名を編集"),
        React.createElement("button", { style: { width: "100%", border: "1px solid var(--line)", background: "#fff", color: "var(--iquta)", borderRadius: 8, padding: 10, fontSize: 13, fontWeight: 700, marginBottom: 12 }, onClick: () => set({ screen: "kotei_templates" }) }, "標準工程表テンプレを編集"),
        React.createElement("input", { style: Object.assign({}, st.input, { marginBottom: 12 }), placeholder: "品番・品名で検索", value: ui.koteiSearch, onChange: (e) => set({ koteiSearch: e.target.value }) }),
        React.createElement("div", { style: { fontSize: 12, color: "#aaa", marginBottom: 12 } }, filtered.length + "件"),
        filtered.length === 0 && React.createElement(Empty, null, q ? "該当する工程表がありません" : "まだ工程表がありません（品番詳細の「工程分析表」から作成できます）"),
        filtered.map(function (o) {
          const steps = (o.sheet.blocks || []).filter(function (b) { return b.type === "step"; }).length;
          const figs = (o.sheet.blocks || []).filter(function (b) { return b.type === "sketch"; }).length;
          const brand = ((data.brands || []).find(function (b) { return b.id === o.part.brandId; }) || {}).name || "";
          return React.createElement("button", { key: o.sheet.id, style: Object.assign({}, st.summaryCard, { textAlign: "left" }), onClick: () => set({ koteiPartId: o.part.id, koteiReturn: "kotei_list", screen: "kotei_edit" }) },
            React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start" } },
              React.createElement("div", null,
                React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, o.part.partNo + (o.part.partName ? " " + o.part.partName : "")),
                brand && React.createElement("div", { style: { fontSize: 11, color: "#888", marginTop: 2 } }, "🏷 " + brand)
              ),
              React.createElement("div", { style: { textAlign: "right", fontSize: 12, color: "#888" } },
                React.createElement("div", { style: { fontWeight: 700, color: "var(--iquta)", fontSize: 15, fontVariantNumeric: "tabular-nums" } }, fmtKoteiTime(o.sheet.totalSec || 0)),
                React.createElement("div", { style: { marginTop: 2 } }, steps + "工程" + (figs ? " ・ 図" + figs : ""))
              )
            )
          );
        })
      ),
      React.createElement(SI)
    );
  }

  // ── 標準工程表テンプレの編集：品番に紐づかない工程表を既存KoteiEditorでそのまま開く。
  //    エディタは無改修。擬似的なpartを渡し、保存時にpartId:nullへ戻すラッパーで吸収する。
  if (ui.screen === "kotei_edit" && ui.koteiTplId) {
    const tpl = (data.koteiSheets || []).find((r) => r.id === ui.koteiTplId && !r.partId);
    if (!tpl) { return null; }
    const kctx = buildKoteiCtx();
    const pseudoPart = { id: "TEMPLATE", partNo: "📋 " + (tpl.templateName || "無題テンプレ"), partName: "標準工程表テンプレ", brandId: null };
    return React.createElement(KoteiEditor, {
      key: tpl.id, part: pseudoPart, sheet: tpl, brandName: "", extraParts: kctx.extraParts, extraPhrases: kctx.extraPhrases, phraseCats: kctx.phraseCats, partList: kctx.partList,
      onSave: (rec) => saveKotei(Object.assign({}, rec, { partId: null, templateName: tpl.templateName })),
      onDelete: deleteKotei,
      back: () => set({ screen: "kotei_templates", koteiTplId: null }),
      SI: SI,
    });
  }

  if (ui.screen === "kotei_edit" && ui.koteiPartId) {
    const part = data.parts.find((p) => p.id === ui.koteiPartId);
    if (!part) { return null; }
    const sheet = (data.koteiSheets || []).find((r) => r.partId === part.id) || null;
    const brandName = ((data.brands || []).find((b) => b.id === part.brandId) || {}).name || "";
    const kctx = buildKoteiCtx();
    const partList = kctx.partList, extraParts = kctx.extraParts, phraseCats = kctx.phraseCats, extraPhrases = kctx.extraPhrases;
    return React.createElement(KoteiEditor, {
      key: part.id, part: part, sheet: sheet, brandName: brandName, extraParts: extraParts, extraPhrases: extraPhrases, phraseCats: phraseCats, partList: partList,
      onSave: saveKotei, onDelete: deleteKotei,
      back: () => set({ screen: ui.koteiReturn || "part_detail", koteiPartId: null }),
      SI: SI,
    });
  }

  return null;
}

function Shell(p) { return React.createElement("div", { style: st.root }, p.children); }
// 共通ヘッダー（モック .app-header）：ロゴ左寄せ＋右にサブ情報、細い青罫で締める。全画面がこれを使う（DRY）。
// タイトル中の絵文字はここで一括除去（憲法: カラフルな絵文字アイコン廃止）。
function stripEmoji(s) { try { return ("" + (s || "")).replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}️]/gu, "").trim(); } catch (e) { return s; } }
// ロゴ＝ホームへ戻るボタン。画面が dirty（未保存判定・関数か真偽値）を渡している場合は
// 確認ダイアログを1回挟む（入力途中の誤タップでデータが消える事故を防ぐ）。変更がなければ即移動。
// 遷移自体は全画面共通のイベントで App が1箇所で受ける（各画面の呼び出しは無変更でDRY）。
function goHomeFromHeader(dirty) {
  const isDirty = typeof dirty === "function" ? dirty() : !!dirty;
  if (isDirty && !window.confirm("保存していません。ホームへ移動しますか？")) return;
  window.dispatchEvent(new CustomEvent("iquta-home"));
}
function Header(p) {
  // actions: その画面に保存/印刷などの機能があるときだけ渡す（[{label, onClick, primary}]）
  return React.createElement("div", { style: st.header },
    React.createElement("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "9px 20px", borderBottom: "1px solid var(--line)", maxWidth: 680, margin: "0 auto", boxSizing: "border-box", minHeight: 46 } },
      React.createElement("button", { style: { background: "none", border: "none", padding: "4px 4px 4px 0", cursor: "pointer", display: "block", flex: "none" }, title: "ホームへ戻る", onClick: function () { goHomeFromHeader(p.dirty); } },
        React.createElement("img", { src: "iquta-logo.png", alt: "iquta（ホームへ）", style: { height: 20, display: "block" } })
      ),
      React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, minWidth: 0 } },
        p.sub && React.createElement("span", { style: { fontSize: 12, color: "var(--soft)", letterSpacing: "0.04em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, stripEmoji(p.sub)),
        (p.actions || []).map(function (a, i) {
          const base = a.primary
            ? { background: "var(--iquta)", color: "#fff", border: "none", borderRadius: 8, padding: "7px 14px", fontSize: 12.5, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap", flex: "none" }
            : { background: "#fff", color: "var(--iquta)", border: "1px solid var(--line)", borderRadius: 8, padding: "6px 13px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", flex: "none" };
          return React.createElement("button", {
            key: i,
            style: a.disabled ? Object.assign({}, base, { opacity: 0.4, cursor: "default" }) : base,
            disabled: !!a.disabled,
            onClick: a.disabled ? undefined : a.onClick,
          }, a.label);
        })
      )
    ),
    React.createElement("div", { style: { padding: "14px 20px 14px", maxWidth: 680, margin: "0 auto", boxSizing: "border-box" } },
      p.back && React.createElement("button", { style: st.backBtn, onClick: p.back }, "‹ 戻る"),
      p.title && React.createElement("div", { style: st.headerTitle }, stripEmoji(p.title))
    )
  );
}
function Body(p) { return React.createElement("div", { style: st.body }, p.children); }
function Spacer(p) { return React.createElement("div", { style: { height: p.h || 8 } }); }
function Divider(p) { return React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, margin: "4px 0 14px" } }, React.createElement("div", { style: { flex: 1, height: 1, background: "var(--line)" } }), React.createElement("span", { style: { fontSize: 10, color: "var(--faint)", letterSpacing: ".14em", fontWeight: 600 } }, p.label), React.createElement("div", { style: { flex: 1, height: 1, background: "var(--line)" } })); }
// iquta憲法: 絵文字アイコン廃止。文字＋シェブロンの白面リスト（枠は細い青罫）
function BigBtn(p) {
  return React.createElement("button", { style: st.bigBtn, onClick: p.onClick },
    React.createElement("div", { style: { textAlign: "left", flex: 1, minWidth: 0 } },
      React.createElement("div", { style: { fontSize: 15, fontWeight: 600, color: "var(--ink)", letterSpacing: ".01em" } }, p.label),
      React.createElement("div", { style: { fontSize: 11, color: "var(--soft)", marginTop: 3, letterSpacing: ".02em" } }, p.sub)
    ),
    React.createElement("span", { style: { color: "var(--faint)", fontSize: 14, flex: "none" } }, "›")
  );
}
function RoleBtn(p) { return React.createElement("button", { style: st.roleBtn, onClick: p.onClick }, React.createElement("span", { style: { fontSize: 13, fontWeight: 700, color: "var(--iquta)" } }, p.label)); }
function QuickBtn(p) { return React.createElement("button", { style: st.quickBtn, onClick: p.onClick }, p.label); }
function TeamBadge(p) { const c = TEAM_COLORS[p.team] || "#888"; return React.createElement("span", { style: { background: c + "18", color: c, fontSize: p.small ? 11 : 13, padding: p.small ? "2px 8px" : "4px 12px", borderRadius: 20, fontWeight: 700, border: "1px solid " + c + "44", display: "inline-block" } }, p.team); }
function AssigneeBadge(p) {
  const part = p.part; const vendors = p.vendors;
  if (!part.assignee || part.assignee === "未割当") return React.createElement("span", { style: { background: "#f0f0f0", color: "#aaa", fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 700 } }, "未割当");
  if (part.assigneeType === "outsource") { const v = vendors.find((v) => v.id === part.assignee); return React.createElement("span", { style: { background: "#88888818", color: "#555", fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 700, border: "1px solid #88888844" } }, "外注: " + (v ? v.name : "?")); }
  const c = TEAM_COLORS[part.assignee] || "#888";
  return React.createElement("span", { style: { background: c + "18", color: c, fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 700, border: "1px solid " + c + "44" } }, part.assignee);
}
// iquta憲法: ステータスは青の濃淡で段階を表す（未着手=淡 → 完了=濃）
function StatusBadge(p) {
  const colors = { "未着手": "#9aa6c4", "裁断済み": "#6d8fe0", "仕掛り中": "#1e5ad7", "完了": "#1745ae" };
  const c = colors[p.status] || "#9aa6c4";
  return React.createElement("span", { style: { display: "inline-flex", alignItems: "center", gap: 5, background: c + "14", color: c, fontSize: 11, padding: "3px 10px", borderRadius: 20, fontWeight: 700, whiteSpace: "nowrap" } },
    React.createElement("span", { style: { width: 6, height: 6, borderRadius: 99, background: "currentColor", flex: "none" } }),
    p.status);
}
function SectionLabel(p) { return React.createElement("div", { style: st.sectionLabel }, p.children); }
function Empty(p) { return React.createElement("div", { style: st.empty }, p.children); }
function FormRow(p) { return React.createElement("div", { style: { marginBottom: 14 } }, React.createElement("div", { style: { fontSize: 11, color: "#888", marginBottom: 4 } }, p.label), p.children); }
function SBox(p) { return React.createElement("div", { style: Object.assign({}, st.sBox, { background: p.dark ? "#1a1a1a" : "#fff" }) }, React.createElement("div", { style: { fontSize: 10, color: p.dark ? "#777" : "#aaa", marginBottom: 5 } }, p.label), React.createElement("div", { style: { fontSize: 15, fontWeight: 700, color: p.dark ? "#fff" : "#1a1a1a" } }, p.value)); }
// 折りたたみグループの見出し行（完了ボックス・サンプル管理で共用）。見出し全体がタップ領域、高さ56px以上
function GroupHead(p) {
  return React.createElement("button", {
    style: { display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", minHeight: 56, width: "100%", background: "none", border: "none", cursor: "pointer", textAlign: "left" },
    onClick: p.onClick,
  },
    React.createElement("span", { style: { color: "var(--iquta)", fontSize: 13, width: 16, flex: "none", display: "inline-block", transform: p.open ? "rotate(90deg)" : "none", transition: "transform .15s" } }, "▶"),
    React.createElement("b", { style: { fontSize: 15 } }, p.label),
    React.createElement("div", { style: { marginLeft: "auto", fontSize: 12, color: "var(--soft)", textAlign: "right", lineHeight: 1.5 } }, p.children)
  );
}
function Badge(p) {
  if (p.part) {
    if (p.part.closedAt) return React.createElement("span", { style: { background: "#e8f5e8", color: "#2a7a2a", fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 700, whiteSpace: "nowrap" } }, "完了");
    const status = p.part.status || "未着手";
    if (status === "完了") return React.createElement("span", { style: { background: "#e8f5e8", color: "#2a7a2a", fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 700, whiteSpace: "nowrap" } }, "完了");
    if (status === "未着手") return React.createElement("span", { style: { background: "#f0eeea", color: "#999", fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 700, whiteSpace: "nowrap" } }, "裁断前");
    return React.createElement("span", { style: { background: "#fff3e0", color: "#c25000", fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 700, whiteSpace: "nowrap" } }, "進行中");
  }
  const done = p.type === "done";
  return React.createElement("span", { style: { background: done ? "#e8f5e8" : "#fff3e0", color: done ? "#2a7a2a" : "#c25000", fontSize: 11, padding: "2px 8px", borderRadius: 20, fontWeight: 700, whiteSpace: "nowrap" } }, done ? "完了" : "進行中");
}
function ProgressBar(p) { const pct = Math.min(Math.max(p.value || 0, 0), 1) * 100; const c = p.color || (pct >= 100 ? "#2a7a2a" : "var(--iquta)"); return React.createElement("div", { style: st.barBg }, React.createElement("div", { style: Object.assign({}, st.barFill, { width: pct + "%", background: c }) })); }
function DashCard(p) {
  const item = p.item; const colors = { red: "#c00", yellow: "#b07000", green: "#2a7a2a", done: "#666" }; const c = colors[p.level] || "#666";
  const isOut = item.assigneeType === "outsource";
  const aLabel = isOut ? ("外注: " + (item.vendorName || "?")) : (item.assignee || "未割当");
  return React.createElement("button", { style: Object.assign({}, st.dashCard, { borderLeft: "4px solid " + c }), onClick: p.onClick },
    React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start" } },
      React.createElement("div", null,
        React.createElement("div", { style: { fontSize: 14, fontWeight: 700 } }, item.partNo + (item.partName ? " (" + item.partName + ")" : "")),
        item.brandName && React.createElement("div", { style: { fontSize: 11, color: "#888", fontWeight: 600, marginTop: 2 } }, "🏷 " + item.brandName),
        React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginTop: 2 } }, aLabel + (item.status ? " ／ " + item.status : ""))
      ),
      React.createElement("div", { style: { textAlign: "right" } },
        p.level === "done"
          ? React.createElement("div", { style: { fontSize: 12, color: "#2a7a2a", fontWeight: 700 } }, "✅ 完了")
          : item.deadline && React.createElement("div", { style: { fontSize: 13, fontWeight: 700, color: c } }, "あと" + item.remainDays + "日"),
        item.deadline && React.createElement("div", { style: { fontSize: 11, color: "#aaa" } }, "納期: " + item.deadline.slice(5).replace("-", "/"))
      )
    ),
    item.qtyProgress !== null && React.createElement("div", { style: { marginTop: 8 } },
      React.createElement("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 11, color: "#aaa", marginBottom: 3 } }, React.createElement("span", null, "完成 " + item.completedQty + "枚 / " + item.qty + "枚"), React.createElement("span", { style: { color: c, fontWeight: 700 } }, "残り " + item.remainQty + "枚")),
      React.createElement(ProgressBar, { value: item.qtyProgress, color: c })
    )
  );
}
// リーダー画面の進行中の品番1件。残り枚数を見ながら、その行で完成枚数を入れる。
// props: p（集計つきの品番）, val（入力中の文字列）, hint（目安の枚数。0なら出さない）,
//        todayPlan（{ today, cum } の予定枚数。作業日が無ければ null）, onChange(v), onDetail, onClose(closeDate)
function QtyQuickRow(props) {
  const part = props.p;
  const val = props.val;
  // 「完了にする」の完了日（空=今日）。行ごとに持つ
  const [closeDate, setCloseDate] = useState("");
  const row = qtyQuickRows({ [part.id]: val }, [part])[0]; // 記録対象になる入力だけ
  const over = !!row && row.qty > part.remainQty;
  const pickBtn = { minHeight: 44, borderRadius: 8, padding: "0 12px", fontSize: 13, fontWeight: 700, cursor: "pointer" };
  return React.createElement("div", { style: Object.assign({}, st.leaderCard, { padding: 14, border: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 10 }) },
    // 1段目：品番・品名／納期・詳細
    React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 8 } },
      React.createElement("div", { style: Object.assign({}, st.partNoText, { fontSize: 17, minWidth: 0, overflowWrap: "anywhere" }) }, part.partNo, part.partName && React.createElement("span", { style: { fontSize: 13, color: "var(--soft)", fontWeight: 400, marginLeft: 6 } }, part.partName)),
      React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 10, marginLeft: "auto" } },
        part.deadline && React.createElement("span", { style: { fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", color: part.remainDays <= 3 ? "#c00" : part.remainDays <= 7 ? "#c25000" : "var(--soft)" } },
          "納期 " + fmtMD(part.deadline) + (part.remainDays >= 0 ? "（あと" + part.remainDays + "日）" : "（" + (-part.remainDays) + "日超過）")),
        React.createElement("button", { style: Object.assign({}, st.detailLink, { padding: "4px 0 4px 4px" }), onClick: props.onDetail }, "詳細 ›")
      )
    ),
    // 2段目：残り／枚数欄
    React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 8 } },
      React.createElement("div", null,
        React.createElement("div", { style: { fontSize: 12, color: "var(--soft)" } }, "残り"),
        React.createElement("b", { style: { fontSize: 22 } }, part.remainQty),
        React.createElement("span", { style: { fontSize: 13, color: "var(--soft)" } }, "枚 / 全" + (part.qty || 0) + "枚")
      ),
      React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 6 } },
        React.createElement("input", {
          style: { width: 96, minHeight: 52, boxSizing: "border-box", border: "2px solid " + (over ? "var(--aka)" : val !== "" ? "var(--iquta)" : "#c9d4ee"), borderRadius: 8, padding: "6px 8px", fontSize: 22, fontWeight: 700, textAlign: "center", color: "var(--ink)", background: "#fff", outline: "none" },
          type: "number", inputMode: "numeric", min: "1", placeholder: "枚数", value: val, "aria-label": part.partNo + " の完成枚数",
          onChange: (e) => props.onChange(e.target.value)
        }),
        React.createElement("span", { style: { fontSize: 13, color: "var(--soft)" } }, "枚")
      )
    ),
    // スケジュールの予定は参考表示だけ（枚数欄の初期値にはしない）
    props.todayPlan && React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginTop: -4 } }, "今日の予定 " + props.todayPlan.today + "枚・今日までの予定累計 " + props.todayPlan.cum + "枚"),
    // 超過は知らせるだけ（予備や追加で受注数より多く作ることがある）
    over && React.createElement("div", { style: { fontSize: 13, fontWeight: 700, color: "var(--aka)" } }, "残りは" + part.remainQty + "枚です。このままでも記録できます"),
    // 3段目：枚数欄に入れるだけのボタン（記録はしない）。目安は確定値ではないので点線
    (part.remainQty >= 1 || props.hint >= 1) && React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 8 } },
      part.remainQty >= 1 && React.createElement("button", { style: Object.assign({}, pickBtn, { background: "var(--iquta-bg)", color: "var(--iquta-d)", border: "1px solid var(--line)" }), onClick: () => props.onChange(String(part.remainQty)) }, "残り全部（" + part.remainQty + "）"),
      props.hint >= 1 && React.createElement("button", { style: Object.assign({}, pickBtn, { background: "#fff", color: "var(--ink)", border: "1px dashed var(--soft)" }), onClick: () => props.onChange(String(props.hint)) },
        "目安 " + props.hint + "枚", React.createElement("span", { style: { color: "var(--soft)", fontWeight: 400 } }, "（最終工程まで済み）"))
    ),
    // 残り0の行だけ完了にできる（残りがあるときは品番詳細から）
    part.remainQty === 0 && React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
      React.createElement("input", { style: Object.assign({}, st.input, { width: 150, flex: "0 0 auto", minHeight: 44, fontSize: 14, padding: "8px 10px" }), type: "date", max: today(), value: closeDate || today(), onChange: (e) => setCloseDate(e.target.value), "aria-label": "完了日" }),
      React.createElement("button", { style: Object.assign({}, st.closeBtn, { flex: 1, minHeight: 44 }), onClick: () => { if (props.onClose(closeDate)) setCloseDate(""); } }, "この品番を完了にする")
    )
  );
}
function PartCard(p) {
  const part = p.p;
  // 「完了にする」の完了日（空=今日）。カードごとに持つので他の品番へ持ち越さない。onClose には日付を渡す
  const [closeDate, setCloseDate] = useState("");
  return React.createElement("div", { style: Object.assign({}, st.leaderCard, { opacity: p.done ? 0.75 : 1 }) },
    React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 } },
      React.createElement("div", null,
        React.createElement("div", { style: Object.assign({}, st.partNoText, { color: p.done ? "#777" : "#1a1a1a" }) }, part.partNo, part.partName && React.createElement("span", { style: { fontSize: 12, color: "#aaa", fontWeight: 400, marginLeft: 6 } }, part.partName)),
        React.createElement("div", { style: st.partMeta }, p.done ? "完了日: " + fmt(part.closedAt) : "¥" + (part.unitPrice || 0).toLocaleString() + " × " + part.qty + "枚"),
        part.deadline && !p.done && React.createElement("div", { style: { fontSize: 11, color: part.remainDays <= 3 ? "#c00" : part.remainDays <= 7 ? "#c25000" : "#aaa", marginTop: 4 } }, "納期: " + fmt(part.deadline) + "（あと" + part.remainDays + "日）")
      ),
      React.createElement("button", { style: st.detailLink, onClick: p.onDetail }, "詳細 ›")
    ),
    !p.done && part.qtyProgress !== null && React.createElement("div", { style: { marginBottom: 8 } },
      React.createElement("div", { style: { display: "flex", justifyContent: "space-between", fontSize: 12, color: "#555", marginBottom: 3 } }, React.createElement("span", null, "完成 " + part.completedQty + "枚 / " + part.qty + "枚"), React.createElement("span", { style: { color: part.remainQty === 0 ? "#2a7a2a" : "#888", fontWeight: 700 } }, "残り " + part.remainQty + "枚")),
      React.createElement(ProgressBar, { value: part.qtyProgress, color: part.remainQty === 0 ? "#2a7a2a" : "var(--iquta)" })
    ),
    React.createElement("div", { style: Object.assign({}, st.statsRow, { background: p.done ? "#eeecea" : "#f5f4f0" }) },
      React.createElement("span", null, "累計 "), React.createElement("b", null, part.totalHours.toFixed(1) + "h"),
      React.createElement("span", { style: { color: "#ddd" } }, "｜"),
      React.createElement("span", { style: { color: p.done ? "#2a7a2a" : "#555", fontWeight: p.done ? 700 : 400 } }, part.totalHours > 0 ? "¥" + Math.round(part.hourlyRate).toLocaleString() + "/h" : "—", p.done ? " 確定" : "")
    ),
    // 完了日つきの完了ボタン。既定は今日なので従来どおりボタン1タップで完了できる
    !p.done && React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8 } },
      React.createElement("input", { style: Object.assign({}, st.input, { width: 150, flex: "0 0 auto", minHeight: 44, fontSize: 14, padding: "8px 10px" }), type: "date", max: today(), value: closeDate || today(), onChange: (e) => setCloseDate(e.target.value), "aria-label": "完了日" }),
      React.createElement("button", { style: Object.assign({}, st.closeBtn, { flex: 1, minHeight: 44 }), onClick: () => { if (p.onClose(closeDate)) setCloseDate(""); } }, "この品番を完了にする")
    ),
    p.done && React.createElement("button", { style: Object.assign({}, st.closeBtn, { background: "#e8e6e0", color: "#777" }), onClick: p.onReopen }, "再開する")
  );
}

// iqutaデザイン: 白地＋iquta青の2色。区切りは細い青罫(--line/--line-soft)。影は使わない。
// 色は必ず :root のCSS変数を var() で参照する（青の微調整は styleEl の1箇所で済む）。
const st = {
  // overflowXは"hidden"にしない: 祖先のoverflow-x:hiddenはposition:stickyを無効化するため、
  // "clip"（スクロールコンテナを作らない）＋html/body側のoverflow-x:hiddenで横はみ出しを防ぐ。
  root: { fontFamily: "'Inter','Hiragino Kaku Gothic ProN','Noto Sans JP',sans-serif", background: "#fff", minHeight: "100vh", maxWidth: 680, width: "100%", margin: "0 auto", paddingBottom: 48, overflowX: "clip", boxSizing: "border-box", color: "var(--ink)" },
  header: { background: "rgba(255,255,255,.94)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)", color: "var(--ink)", padding: 0, position: "sticky", top: 0, zIndex: 10, borderBottom: "1px solid var(--line)" },
  headerTitle: { fontSize: 22, fontWeight: 500, color: "var(--iquta)", letterSpacing: "0.01em" },
  backBtn: { background: "none", border: "none", color: "var(--iquta)", opacity: 0.7, fontSize: 12, fontWeight: 600, letterSpacing: "0.03em", padding: "0 0 8px", cursor: "pointer", display: "block" },
  body: { padding: "20px 16px", maxWidth: 680, width: "100%", margin: "0 auto", boxSizing: "border-box" },
  bigBtn: { display: "flex", alignItems: "center", gap: 16, width: "100%", background: "#fff", color: "var(--ink)", border: "1px solid var(--line)", borderRadius: 12, padding: "16px 18px", cursor: "pointer", marginBottom: 0 },
  roleBtn: { display: "flex", alignItems: "center", gap: 8, flex: 1, background: "#fff", border: "1px solid var(--line)", borderRadius: 10, padding: "12px 14px", cursor: "pointer", justifyContent: "center" },
  quickBtn: { flex: 1, background: "#fff", border: "1px solid var(--line)", borderRadius: 10, padding: "10px 8px", fontSize: 12, fontWeight: 600, cursor: "pointer", color: "var(--ink)" },
  editBtn: { background: "var(--iquta-soft)", border: "none", borderRadius: 8, padding: "7px 12px", fontSize: 12, cursor: "pointer", color: "var(--iquta)", fontWeight: 600, whiteSpace: "nowrap" },
  dashedBtn: { display: "block", width: "100%", background: "#fff", border: "2px dashed var(--line)", borderRadius: 12, padding: "14px", fontSize: 15, fontWeight: 600, color: "var(--iquta)", cursor: "pointer", marginBottom: 16 },
  card: { background: "#fff", borderRadius: 12, padding: "18px", marginBottom: 18, border: "1px solid var(--line-soft)" },
  sectionLabel: { fontSize: 10.5, color: "var(--iquta)", fontWeight: 600, letterSpacing: "0.16em", marginBottom: 8, marginTop: 18 },
  empty: { textAlign: "center", color: "#b9c3dc", fontSize: 13, padding: "18px 0" },
  input: { width: "100%", maxWidth: "100%", minWidth: 0, background: "#fff", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", fontSize: 16, boxSizing: "border-box", outline: "none", color: "var(--ink)", WebkitAppearance: "none", appearance: "none", display: "block" },
  primaryBtn: { width: "100%", background: "var(--iquta)", color: "#fff", border: "none", borderRadius: 10, padding: "14px", fontSize: 15, fontWeight: 700, cursor: "pointer", marginTop: 4 },
  inlineBtn: { background: "var(--iquta)", color: "#fff", border: "none", borderRadius: 8, padding: "10px 16px", fontSize: 14, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" },
  ghostBtn: { background: "none", border: "1px solid var(--line)", borderRadius: 8, padding: "6px 12px", fontSize: 12, cursor: "pointer", color: "var(--soft)" },
  assignBtn: { background: "#fff", border: "1px solid var(--line)", borderRadius: 20, padding: "5px 12px", fontSize: 12, cursor: "pointer", color: "var(--soft)" },
  assignBtnActive: { background: "var(--iquta)", color: "#fff", border: "1px solid var(--iquta)" },
  filterRow: { display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" },
  filterBtn: { background: "#fff", border: "1px solid var(--line)", borderRadius: 20, padding: "6px 14px", fontSize: 12, cursor: "pointer", color: "var(--soft)" },
  filterBtnActive: { background: "var(--iquta)", color: "#fff", border: "1px solid var(--iquta)" },
  previewBox: { borderRadius: 8, padding: "12px 14px", marginBottom: 12 },
  previewRow: { display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--soft)", marginBottom: 4 },
  leaderCard: { background: "#fff", borderRadius: 12, padding: "16px", marginBottom: 12, border: "1px solid var(--line-soft)" },
  partNoText: { fontSize: 16, fontWeight: 700 },
  partMeta: { fontSize: 11, color: "var(--soft)", marginTop: 2 },
  cellLabel: { fontSize: 10, color: "var(--soft)", marginBottom: 2 },
  detailLink: { background: "none", border: "none", color: "var(--iquta)", fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" },
  statsRow: { display: "flex", gap: 10, fontSize: 13, color: "var(--soft)", borderRadius: 8, padding: "8px 12px", marginBottom: 10 },
  closeBtn: { width: "100%", background: "var(--iquta)", color: "#fff", border: "none", borderRadius: 8, padding: "12px", fontSize: 13, fontWeight: 700, cursor: "pointer" },
  recRow: { background: "#fff", borderRadius: 10, padding: "12px 14px", marginBottom: 8, display: "flex", alignItems: "center", gap: 10, border: "1px solid var(--line-soft)" },
  memberRow: { background: "#fff", borderRadius: 10, padding: "12px 14px", marginBottom: 8, display: "flex", alignItems: "center", gap: 8, border: "1px solid var(--line-soft)" },
  deleteBtn: { background: "none", border: "none", color: "#b9c3dc", fontSize: 16, cursor: "pointer", padding: "4px 8px" },
  grid2: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 },
  sBox: { borderRadius: 12, padding: "14px", border: "1px solid var(--line-soft)" },
  summaryCard: { display: "block", width: "100%", background: "#fff", border: "1px solid var(--line-soft)", borderRadius: 12, padding: "16px", marginBottom: 10, cursor: "pointer" },
  monthlyCard: { background: "#fff", borderRadius: 12, padding: "18px", marginBottom: 14, border: "1px solid var(--line-soft)" },
  rateBox: { borderRadius: 14, padding: "18px 20px", marginBottom: 16 },
  barBg: { background: "var(--iquta-soft)", borderRadius: 4, height: 6, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 4, transition: "width 0.4s" },
  saveBadge: { background: "var(--iquta)", color: "#fff", fontSize: 12, padding: "8px 14px", borderRadius: 20, boxShadow: "0 2px 8px rgba(43,92,230,.25)", marginBottom: 8 },
  spinner: { width: 32, height: 32, border: "3px solid var(--iquta-soft)", borderTop: "3px solid var(--iquta)", borderRadius: "50%", animation: "spin 0.8s linear infinite" },
  alertBanner: { fontSize: 12, fontWeight: 700, padding: "8px 12px", borderRadius: 8, border: "1px solid", marginBottom: 8, marginTop: 8 },
  dashCard: { display: "block", width: "100%", background: "#fff", border: "1px solid var(--line-soft)", borderRadius: 12, padding: "16px", marginBottom: 10, cursor: "pointer", textAlign: "left" },
};

const styleEl = document.createElement("style");
// iqutaデザイン憲法: 色は白とiqutaブルーの2色（警告の赤--akaのみ例外）。
// モックの :root をそのまま移植。--iquta のみコーポレートサイト実測値（本文青 #1e5ad7）に合わせ済み。
// 青の微調整はこの1箇所で済むように、画面側は必ず var() 参照で使う。
styleEl.textContent =
  ":root{--white:#ffffff;--paper:#fbfcfe;--iquta:#1e5ad7;--iquta-d:#1745ae;--iquta-bg:#eef3fe;--iquta-soft:#eef3fe;--ink:#1b2333;--soft:#7f8aa3;--faint:#b3bccf;--line:#e6ecfa;--line-soft:#f0f4fd;--aka:#d0433f}" +
  "@keyframes spin { to { transform: rotate(360deg); } }" +
  // 印刷/PDF保存: 出力ビュー(.print-area)がある画面だけ、印刷時にそれ以外を隠す。
  // :has()で対象画面を限定し、他画面の通常のブラウザ印刷には影響させない
  // 注意: 「隠す」側のセレクタ body:has(.print-area) * は詳細度が(0,1,1)あり、
  // 「見せる」側を .print-area * だけにすると(0,1,0)で負けて全部非表示＝白紙印刷になる(2026-10-05に発生)。
  // そのため見せる側にも body:has(.print-area) を付けて詳細度を(0,2,1)にし、必ず勝たせる。
  // print-color-adjust: グラフの棒や合計カードは背景色で描いているため、ブラウザの「背景を印刷しない」設定でも色が出るように強制する。
  // .print-only は印刷時だけ出す見出し。.ka-dayscroll/.ka-daybars/.ka-daybar は日別グラフの横スクロールを印刷時に解除して紙幅に収める
  // 印刷時の右端切れ対策(2026-11-02): .print-area は画面用に padding16px+枠線1px を持つので、width:100% に足すと紙幅を超える。
  // 印刷時は box-sizing:border-box にし、余白・枠線・角丸も外して紙の幅ぴったりに収める。表の横スクロール枠(.ka-tablescroll)も印刷時は解除する
  "@media print{body:has(.print-area) *{visibility:hidden}body:has(.print-area) .print-area,body:has(.print-area) .print-area *{visibility:visible}.print-area{position:absolute;left:0;top:0;width:100%;box-sizing:border-box;padding:0!important;border:none!important;border-radius:0!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}.print-area *{-webkit-print-color-adjust:exact;print-color-adjust:exact}.print-area table{width:100%!important;min-width:0!important}.ka-tablescroll{overflow:visible!important}.print-only{display:block!important}.ka-dayscroll{overflow:visible!important}.ka-daybars{min-width:0!important}.ka-daybar{flex:1 1 0!important;width:auto!important;min-width:0!important}}" +
  ".print-only{display:none}" +
  "@page{size:A4 portrait;margin:12mm}";
document.head.appendChild(styleEl);


// ===================== 工程分析表（KoteiEditor） =====================
// ===================== 標準工程表テンプレ（初期シード9本） =====================
// 一般的な縫製工程の骨格。言葉と章立ては自社の手書き工程表に準拠（準備→芯→パーツ別→組立→まとめ）。
// 時間・寸法・作業内容は入れない：作業内容はグレーの例文（hint）で示し、品番へコピーした後にリーダーが記入する。
const STD_KOTEI_TEMPLATES = [
  { name: "スカート（ファスナー・ベルト）", steps: [
    ["準備", "ネーム類仮止め（原産国・ブランド・サイズ・センタク）"],
    ["芯", "芯貼り（ベルト）・伸止め貼り（ファスナー位置）"],
    ["後スカート", "ダーツぬい・アイロン"],
    ["後スカート", "後中心はぎ・ロック・割りアイロン"],
    ["後スカート", "コンシールファスナー付け"],
    ["後スカート", "ベンツ作り"],
    ["前スカート", "ダーツぬい・アイロン"],
    ["組立", "脇はぎ・ロック・割りアイロン"],
    ["ベルト", "ベルト作り（折りアイロン・端ぬい・返しアイロン）"],
    ["ベルト", "ベルト地ぬい・コバSt."],
    ["裾", "裾ロック・折りアイロン・裾St."],
    ["まとめ", "カギホック付け・糸ループ・まとめ出し"],
  ]},
  { name: "スカート（ゴムウエスト）", steps: [
    ["準備", "ネーム類仮止め・ゴムカット"],
    ["ベルト", "ホール位置 部分芯貼り→ホールあけ"],
    ["ベルト", "折りアイロン"],
    ["ベルト", "脇はぎ（ゴム通し口あける）・割りアイロン・ゴム口St."],
    ["ポケット", "袋ぬい・St.・アイロン"],
    ["スカート", "脇はぎ・ロック（ポケット口あける）"],
    ["スカート", "ポケット付け・割りアイロン・ポケット口St.・カンヌキ"],
    ["組立", "ベルト地ぬい"],
    ["組立", "ベルトコバSt.（ゴム通しながら）"],
    ["組立", "ゴム止めSt.（重ねる）・脇ゴム押さえSt."],
    ["裾", "裾三つ巻きSt.・アイロン"],
    ["まとめ", "ゴム口閉じ・まとめ出し"],
  ]},
  { name: "パンツ", steps: [
    ["準備", "ネーム類仮止め"],
    ["芯", "芯貼り（ベルト・前立て）・ポケット口伸止め貼り"],
    ["ポケット", "袋ぬい・周りロック・アイロン"],
    ["前パンツ", "脇ポケット付け（切込み→裏コバSt.→ぬいしろ仮止め）"],
    ["前パンツ", "タック・ダーツぬい"],
    ["後パンツ", "ダーツぬい・アイロン"],
    ["後パンツ", "後ろポケット作り（玉縁）"],
    ["前立て", "ファスナー付け（前立てSt.）"],
    ["組立", "脇・股下はぎ・ロック・後高アイロン"],
    ["組立", "股ぐり2重ぬい・ロック"],
    ["ベルト", "ベルト作り・ベルトループ作り"],
    ["ベルト", "ベルト地ぬい・コバSt.・ループ付け"],
    ["裾", "裾折りアイロン・裾St."],
    ["まとめ", "ホック・ボタン付け・カンヌキ・まとめ出し"],
  ]},
  { name: "シャツ（台衿・長袖）", steps: [
    ["準備", "ネーム類仮止め"],
    ["芯", "芯貼り（表衿・台衿・カフス・前立て）"],
    ["衿", "表衿 周囲ぬい・角カット・返しアイロン・コバSt."],
    ["衿", "台衿仮止め・台衿周囲ぬい・返しアイロン"],
    ["カフス", "折りアイロン・周囲ぬい・返しアイロン"],
    ["前身頃", "前立て作り"],
    ["後身頃", "ヨークはさみ込み・コバSt."],
    ["組立", "肩 折り伏せぬい・コバSt."],
    ["袖", "ケンボロ付け"],
    ["組立", "袖付け（折り伏せ）・コバSt."],
    ["組立", "袖下〜脇 折り伏せぬい・コバSt."],
    ["組立", "カフスはさみ込みコバSt."],
    ["組立", "衿付け 地ぬい・1周コバSt."],
    ["裾", "裾三つ巻きSt."],
    ["まとめ", "ホール印・ボタン印付け・ボタン付け・まとめ出し"],
  ]},
  { name: "ブラウス", steps: [
    ["準備", "ネーム類仮止め"],
    ["芯", "芯貼り（衿・カフス）"],
    ["衿", "周囲ぬい・角カット・返しアイロン"],
    ["カフス", "折りアイロン・端ぬい・返しアイロン"],
    ["袖", "袖口あき作り（スリット・イッテコイ）・タック取り"],
    ["前身頃", "前立て作り（三つ折りアイロン・St.）"],
    ["後身頃", "CBはぎ・タック中ぬい・アイロン"],
    ["組立", "肩 折り伏せ地ぬい・コバSt."],
    ["組立", "袖付け 折り伏せ・コバSt."],
    ["組立", "袖下〜脇 折り伏せ・コバSt."],
    ["組立", "カフスはさみ込みコバSt."],
    ["組立", "衿付け 地ぬい・1周コバSt."],
    ["裾", "裾三つ巻きSt.・アイロン"],
    ["まとめ", "ホール印・ボタン印付け・ボタン付け・まとめ出し"],
  ]},
  { name: "ワンピース（裏なし）", steps: [
    ["準備", "ネーム類仮止め"],
    ["芯", "伸止め貼り（衿ぐり・肩・ポケット口）・見返し芯貼り"],
    ["ポケット", "袋ぬい・ケバカット・アイロン"],
    ["身頃", "ダーツ・切替はぎ・アイロン"],
    ["身頃", "裾折りアイロン・ポケット付け"],
    ["組立", "肩入れ・ロック・アイロン"],
    ["見返し", "端始末（ロック）・衿ぐり地ぬい・切込み・裏コバSt."],
    ["袖", "袖下はぎ・袖口始末"],
    ["組立", "袖付け・身頃高ロック・コバSt."],
    ["組立", "脇入れ（ポケット注意）・ロック・アイロン"],
    ["組立", "コンシールファスナー付け（後中心）"],
    ["裾", "裾St.・アイロン"],
    ["まとめ", "ホール・ボタン付け・まとめ出し"],
  ]},
  { name: "ワンピース（裏付き）", steps: [
    ["準備", "ネーム類仮止め"],
    ["芯", "見返し芯貼り・伸止め貼り（衿ぐり・袖ぐり・ウエスト）"],
    ["身頃", "ダーツ・切替はぎ・割りアイロン"],
    ["スカート", "はぎ（ファスナー部分あける）・割りアイロン・裾始末"],
    ["組立", "ウエストはぎ・ロック・アイロン"],
    ["見返し", "はぎ・割りアイロン・端始末"],
    ["裏地", "裏身頃・裏スカートはぎ・ロック・キセアイロン"],
    ["裏地", "見返しと裏地はぎ・裾三つ巻き"],
    ["組立", "コンシールファスナー付け"],
    ["組立", "裏地ファスナー付け（ずらす）"],
    ["組立", "衿ぐり1周ぬい・切込み・裏コバSt."],
    ["組立", "袖ぐりぬい・裏コバSt.（袖付きは袖付けに置換）"],
    ["裾", "表裾St.・アイロン"],
    ["まとめ", "ホール・ボタン付け・糸ループ・まとめ出し"],
  ]},
  { name: "ジャケット（裏なし）", steps: [
    ["準備", "ネーム類仮止め"],
    ["芯", "芯貼り（見返し・衿・前立て・玉縁布・裾）・伸止め貼り（肩線・袖ぐり・衿ぐり）"],
    ["前身頃", "玉縁ポケット作り（口布付け・切込み・袋ぬい・カンヌキ）"],
    ["前身頃", "裾折り・ポケット位置印"],
    ["後身頃", "ヨーク・タックとめ・はさみ込み"],
    ["見返し", "端始末（バインダー・ロック）"],
    ["衿", "表裏ぬい・返しアイロン・コバSt."],
    ["袖", "外袖・内袖はぎ・袖口三つ折りSt."],
    ["組立", "肩・脇入れ・ロック・アイロン"],
    ["組立", "袖付け・身頃高ロック・アイロン"],
    ["組立", "前端ぬい・返しアイロン・コバSt."],
    ["組立", "衿付け 地ぬい・落としコバSt."],
    ["裾", "裾St.・返しアイロン"],
    ["まとめ", "ホール・釦付け・まとめ出し"],
  ]},
  { name: "ジャケット（裏付き・総裏）", steps: [
    ["準備", "ネーム類仮止め・見返しロック"],
    ["芯", "芯貼り（地衿・表衿・見返し・袖口・身頃裾）・伸止め貼り（返り線・前端・衿ぐり・袖ぐり・肩線）"],
    ["前身頃", "ポケット作り（玉縁・口布・袋ぬい・カンヌキ）"],
    ["前身頃", "裾芯貼り・返り線・裾折り"],
    ["後身頃", "CBはぎ・割りアイロン"],
    ["衿", "地衿・表衿作り・周りぬい・角カット・返しアイロン"],
    ["袖", "外袖・内袖はぎ（表・裏）・袖口ぬい・中とじ・袖口アイロン"],
    ["裏身頃", "CBぬい・キセアイロン・見返しとはぎ・ネーム付け"],
    ["裏身頃", "肩はぎ・脇はぎ・アイロン"],
    ["組立", "肩・脇入れ・割りアイロン"],
    ["組立", "前端ぬい・角カット・返しアイロン"],
    ["組立", "衿付け 地ぬい・ぬいしろ割り・整えアイロン"],
    ["組立", "袖付け・中とじ"],
    ["組立", "裾・袖裏はぎ・ひっくり返してアイロン・とじ"],
    ["まとめ", "ホール・釦付け（力釦）・ラペル千鳥・裾千鳥・まとめ出し"],
  ]},
];

// パーツ名の標準候補：手書き工程表7冊から実際に使われている呼び方を抽出し、
// 作業の流れ順（下ごしらえ→小物→衿袖→身頃→スカート/パンツ→裏地→組立・仕上げ）に並べた。
// ここに無い名前も、工程表で一度使えば候補に自動追加される（extraParts機構）。
const KOTEI_PARTS = [
  // 下ごしらえ
  "準備", "芯", "伸止め",
  // 小さいパーツ
  "ポケット", "ポケット袋", "フラップ", "ループ", "ヒモ", "ベルト", "肩ベルト",
  // 衿・袖まわり
  "衿", "衿吊り", "カフス", "袖", "表袖", "裏袖",
  // 身頃まわり
  "ヨーク", "前立て", "見返し", "前身頃", "後身頃", "上身頃", "下身頃", "身頃",
  // スカート・パンツ
  "スカート", "表スカート", "裏スカート", "パンツ", "フリル", "プリーツ布",
  // 裏地
  "裏地", "裏身頃",
  // 組立・仕上げ
  "組立", "裾", "まとめ", "その他",
];
const KOTEI_PHRASE_CATS = {
  "アイロン": ["割りアイロン","方倒しアイロン","キセアイロン","キセ","高アイロン","上高アイロン","中心高アイロン","後高アイロン","後高0.5cmキセアイロン","裾アイロン","返しアイロン","ケンボロアイロン"],
  "ミシン": ["脇はぎ","見返し脇はぎ","後中心はぎ","見返しとはぎ","身頃とスカートはぎ","CB見返しはぎ","2枚はぎ","3枚はぎ","外袖と内袖はぎ","つなぎ合わせ","ロック","イッテコイロック","見返しロック","下側ロック始末","中ぬい","本ぬい","周りぬい","袋ぬい","外表でぬい","仮どめ","タックとめ","ゴムとめ","釦とめ","三角どめ","ぬいどめ","三巻き","裾三巻き","スリット三巻り","コバST","裏コバST","ステッチ","シャーリング位置ぬい"],
  "その他": ["糸始末","たたきつけ","ギャザー入れ","ホールあけ","ホール印","ネーム付け","ブランドネームたたきつけ","センタクネーム仮どめ","矢羽に切り込み","ケバカット","パイピング","ケンボロ口折り","ケンボロ付け","伸止め貼り","芯貼り","口布折り"]
};
// K_INK/K_TIME/K_NOTE はcanvasのペン色にも使うためhex必須（iquta実測青・--akaと同値に調整済み）。
// K_PART/K_PARTBG/K_LINE は画面専用なので :root のCSS変数を参照（印刷CSSはリテラル色のため不変）。
const K_INK = "#1b2333", K_TIME = "#1e5ad7", K_NOTE = "#d0433f", K_PART = "var(--iquta)", K_PARTBG = "var(--iquta-bg)", K_LINE = "var(--line)";

function parseKoteiTime(s) {
  if (!s) return 0; s = ("" + s).trim();
  if (s.indexOf(":") >= 0) { const a = s.split(":"); return (parseInt(a[0] || 0, 10) * 60) + (parseInt(a[1] || 0, 10)); }
  return parseInt(s, 10) || 0;
}
function fmtKoteiTime(sec) { sec = Math.round(sec || 0); return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0"); }

// ── 手書きメモ取り込み（P1）：書き起こしテキスト → 工程行の配列 ──
// 形式は1行1工程「パーツ | 作業内容 | 時間」。区切りは 全角｜/半角|/タブ を許容。
// ・パーツ空欄は直前行を継承（先頭行が空欄なら空のまま）
// ・時間は 1:32 / 1'32 / 92(秒) を許容。1'32 や全角数字は parseKoteiTime が読める表記に
//   直すだけで、値そのものは変えない（清書・並べ替え・補完はしない。最終見直しはリーダー）
// ・空行は無視。4列目以降は note に入れる（黙って捨てない）
// ・区切りの無い行は1列目＝パーツ扱い（見出し行として継承元になる）
// 戻り値は { part, act, time, note } の配列。id採番(genId)は取り込み確定側で行う。
function parseKoteiMemo(text) {
  const rows = [];
  let prevPart = "";
  ("" + (text || "")).split(/\r?\n/).forEach(function (line) {
    if (!line.trim()) return;
    const f = line.split(/[｜|\t]/).map(function (s) { return s.trim(); });
    const part = f[0] || prevPart;
    prevPart = part;
    let time = f[2] || "";
    time = time.replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[：’'′]/g, ":");
    rows.push({ part: part, act: f[1] || "", time: time, note: f.length > 3 ? f.slice(3).join(" ").trim() : "" });
  });
  return rows;
}
function lastKoteiToken(t) { const m = ("" + (t || "")).split(/[\n、・\s]/); return m[m.length - 1]; }
function koteiCircNum(n) { return (n >= 1 && n <= 20) ? String.fromCharCode(0x2460 + n - 1) : ("(" + n + ")"); }
function koteiParenNum(n) { return "(" + n + ")"; }
// ===== 図の余白トリミング（工程分析表の印刷専用） =====
// 図はお絵かきキャンバス全体を保存しているため、写真や線の周りに白い余白が残る。
// 印刷時だけ、白以外が描かれている範囲に切り抜いて、紙面のすき間を減らす。
// ・保存データは書き換えない（印刷用の一時画像を作るだけ）
// ・失敗したとき、切り抜く余白がほとんど無いときは、元の画像をそのまま返す
const FIG_TRIM_WHITE = 232;  // この明るさ以上（RGBすべて）を「白＝余白」とみなす（JPEGのにじみ対策で255より低め）
const FIG_TRIM_PAD = 6;      // 切り抜いた周囲に残す余白(px)
const FIG_TRIM_MAX_W = 720;  // 判定に使う最大幅(px)。保存時の圧縮幅と同じ
function trimImageMargin(dataURL) {
  return new Promise(function (resolve) {
    try {
      const img = new Image();
      img.onload = function () {
        try {
          const scale = Math.min(1, FIG_TRIM_MAX_W / img.width);
          const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
          const c = document.createElement("canvas"); c.width = w; c.height = h;
          const cx = c.getContext("2d");
          cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, w, h);
          cx.drawImage(img, 0, 0, w, h);
          const px = cx.getImageData(0, 0, w, h).data;
          // 白以外のピクセルが存在する範囲（上下左右の端）を探す
          let top = h, left = w, right = -1, bottom = -1;
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4;
              if (px[i] < FIG_TRIM_WHITE || px[i + 1] < FIG_TRIM_WHITE || px[i + 2] < FIG_TRIM_WHITE) {
                if (x < left) left = x;
                if (x > right) right = x;
                if (y < top) top = y;
                if (y > bottom) bottom = y;
              }
            }
          }
          if (right < 0) { resolve(dataURL); return; } // 真っ白な図はそのまま
          left = Math.max(0, left - FIG_TRIM_PAD); top = Math.max(0, top - FIG_TRIM_PAD);
          right = Math.min(w - 1, right + FIG_TRIM_PAD); bottom = Math.min(h - 1, bottom + FIG_TRIM_PAD);
          const tw = right - left + 1, th = bottom - top + 1;
          if (tw * th > w * h * 0.95) { resolve(dataURL); return; } // 余白がほぼ無ければ再圧縮しない
          const out = document.createElement("canvas"); out.width = tw; out.height = th;
          out.getContext("2d").drawImage(c, left, top, tw, th, 0, 0, tw, th);
          resolve(out.toDataURL("image/jpeg", 0.9));
        } catch (e) { resolve(dataURL); }
      };
      img.onerror = function () { resolve(dataURL); };
      img.src = dataURL;
    } catch (e) { resolve(dataURL); }
  });
}

function compressDataURL(dataURL, cb) {
  try {
    const img = new Image();
    img.onload = function () {
      const maxW = 720;
      const scale = Math.min(1, maxW / img.width);
      const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const cx = c.getContext("2d");
      cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, w, h);
      cx.drawImage(img, 0, 0, w, h);
      cb(c.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = function () { cb(dataURL); };
    img.src = dataURL;
  } catch (e) { cb(dataURL); }
}
function uploadKoteiImage(dataUrl) {
  return fetch(GAS_URL, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ action: "saveKoteiImage", dataUrl: dataUrl }) })
    .then(function (r) { return r.json(); })
    .then(function (r) { if (r.status !== "saved") throw new Error("img upload failed"); return r.id; });
}
function fetchKoteiImage(id) {
  return fetch(GAS_URL + "?imgKotei=" + encodeURIComponent(id)).then(function (r) { return r.text(); });
}

// ── 手書きメモ取り込み画面（P2）：貼付 → プレビュー → 確定 ──
// AIの書き起こしテキスト（1行1工程「パーツ｜作業内容｜時間」）を貼り付けて下書きを作る。
// ここでは清書・補完はしない。確定後は既存の工程表エディタで最終見直しする前提。
function KoteiMemoImport(props) {
  const part = props.part, SI = props.SI;
  const [text, setText] = useState("");
  const rows = parseKoteiMemo(text);
  let tot = 0, noTime = 0, badTime = 0, unsure = 0;
  rows.forEach(function (r) {
    const s = parseKoteiTime(r.time);
    tot += s || 0; // 読めないコロン表記はNaNになるためガード
    if (!r.time) noTime++; else if (!s) badTime++;
    // 書き起こしルールでAIは読めない字を「？」と書くため、要見直し行として数える
    if ((r.part + r.act + r.time + r.note).indexOf("？") >= 0 || (r.part + r.act + r.time + r.note).indexOf("?") >= 0) unsure++;
  });
  return React.createElement(Shell, null,
    React.createElement(Header, { title: "メモから取り込む", back: props.back, dirty: function () { return text.trim() !== ""; } }),
    React.createElement(Body, null,
      React.createElement("div", { style: Object.assign({}, st.card, { marginBottom: 12 }) },
        React.createElement("div", { style: { fontSize: 15, fontWeight: 700 } }, part.partNo),
        part.partName && React.createElement("div", { style: { fontSize: 12, color: "#888", marginTop: 2 } }, part.partName)
      ),
      React.createElement(SectionLabel, null, "書き起こしテキストを貼り付け"),
      React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginBottom: 8, lineHeight: 1.7 } },
        "1行1工程「パーツ｜作業内容｜時間」。区切りは ｜ / | / タブ。パーツ空欄は直前を継承。",
        React.createElement("br"),
        "時間は 1:32 / 1'32 / 92（秒）どれでも可・空欄可。時間はそのまま取り込みます（確定後に見直し）。"
      ),
      React.createElement("textarea", {
        style: Object.assign({}, st.input, { minHeight: 180, fontSize: 16, lineHeight: 1.8, fontFamily: "inherit", marginBottom: 12 }),
        placeholder: "見頃｜脇はぎ｜1:20\n｜ロック｜0:40\n袖｜袖付け｜92",
        value: text, onChange: function (e) { setText(e.target.value); },
      }),
      rows.length > 0 && React.createElement(React.Fragment, null,
        React.createElement(SectionLabel, null, "プレビュー"),
        React.createElement("div", { style: { display: "flex", gap: 12, fontSize: 12, color: "#555", marginBottom: 8, flexWrap: "wrap" } },
          React.createElement("span", null, rows.length + "工程"),
          React.createElement("span", { style: { color: K_TIME, fontWeight: 700 } }, "合計 " + fmtKoteiTime(tot)),
          noTime > 0 && React.createElement("span", { style: { color: "#aaa" } }, "時間未記入 " + noTime + "件"),
          badTime > 0 && React.createElement("span", { style: { color: K_NOTE, fontWeight: 700 } }, "読めない時間 " + badTime + "件"),
          unsure > 0 && React.createElement("span", { style: { color: "#c25000", fontWeight: 700 } }, "「？」あり " + unsure + "件")
        ),
        React.createElement("div", { style: Object.assign({}, st.card, { padding: "6px 12px", marginBottom: 12 }) },
          rows.map(function (r, i) {
            const sec = parseKoteiTime(r.time);
            const bad = r.time && !sec;
            return React.createElement("div", { key: i, style: { display: "flex", alignItems: "baseline", gap: 8, padding: "7px 0", borderBottom: i < rows.length - 1 ? "1px solid #f0eee8" : "none", fontSize: 13 } },
              React.createElement("span", { style: { flex: "0 0 auto", minWidth: 52, fontSize: 11, fontWeight: 700, color: K_PART, background: K_PARTBG, borderRadius: 4, padding: "2px 6px", textAlign: "center" } }, r.part || "—"),
              React.createElement("span", { style: { flex: 1, color: r.act ? "#1a1a1a" : "#ccc" } }, r.act || "（作業内容なし）", r.note && React.createElement("span", { style: { fontSize: 11, color: K_NOTE, marginLeft: 6 } }, r.note)),
              React.createElement("span", { style: { flex: "0 0 auto", fontWeight: 700, color: bad ? K_NOTE : K_TIME } }, r.time || "—", !bad && sec > 0 && r.time.indexOf(":") < 0 && React.createElement("span", { style: { fontSize: 10, color: "#aaa", fontWeight: 400 } }, " =" + fmtKoteiTime(sec)))
            );
          })
        ),
        React.createElement("button", { style: st.primaryBtn, onClick: function () { props.onConfirm(rows); } }, "この内容で工程表の下書きを作る"),
        React.createElement("div", { style: { fontSize: 11, color: "#aaa", marginTop: 8, textAlign: "center" } }, "確定後、工程表エディタが開きます。時間・並び順はそこで見直せます。")
      ),
      rows.length === 0 && text.trim() !== "" && React.createElement(Empty, null, "読み取れる行がありません")
    ),
    React.createElement(SI)
  );
}

function KoteiEditor(props) {
  const part = props.part, sheet = props.sheet;
  // 指示数（色×サイズ）は品番マスターを情報源に連動。糸色だけは工程表側の情報として保持する。
  const plan = normPlan(part.plan);
  const linked = planHasData(part.plan);
  const [needle, setNeedle] = useState((sheet && sheet.needle) || "");
  const [unten, setUnten] = useState((sheet && sheet.unten) || "");
  const [thread, setThread] = useState((sheet && sheet.thread) || "");
  const [headNote, setHeadNote] = useState((sheet && sheet.headNote) || "");
  const [targetPerDay, setTargetPerDay] = useState((sheet && sheet.targetPerDay) || "");
  const [workMin, setWorkMin] = useState((sheet && sheet.workMin) || 420);
  const [sizes, setSizes] = useState(linked ? plan.sizes.slice() : ((sheet && sheet.sizes) || ["XS", "S", "M", "L"]));
  const [colors, setColors] = useState(function () {
    if (linked) {
      // 品番マスターの色・サイズ・枚数を採用。糸色は既存シートから色名一致→同位置の順で引き継ぐ。
      const prev = (sheet && Array.isArray(sheet.colors)) ? sheet.colors : [];
      return plan.colors.map(function (pc, i) {
        const match = prev.filter(function (x) { return x && x.name && x.name === pc.name; })[0] || prev[i] || {};
        return { name: pc.name, counts: pc.counts.slice(), thread: match.thread || "" };
      });
    }
    return (sheet && sheet.colors) || [{ name: "", counts: ["", "", "", ""] }];
  });
  const [blocks, setBlocks] = useState(function () {
    if (sheet && sheet.blocks && sheet.blocks.length) return sheet.blocks;
    return [{ id: genId(), type: "step", part: "準備", act: "", time: "", note: "" }];
  });
  const [suggCat, setSuggCat] = useState("アイロン");
  const [histPhrases, setHistPhrases] = useState(props.extraPhrases || []);
  const [activeSugg, setActiveSugg] = useState(null);
  const [modalId, setModalId] = useState(null);
  const [tool, setTool] = useState("ink");
  const [imgData, setImgData] = useState({});
  const [uploading, setUploading] = useState(false);
  const [recId, setRecId] = useState(null); // 音声入力中のblock
  // 図・写真モーダルの「写真調整モード」：写真を選んだら即焼き付けず、
  // ドラッグ移動・拡大縮小・回転してから「決定」で確定する（デザイン画と同じ操作感）
  const [photoAdj, setPhotoAdj] = useState(false);
  const pAdj = useRef({ img: null, snapImg: null, scale: 1, x: 0, y: 0, rot: 0, drag: false, last: null });
  const canvasRef = useRef(null);
  const draw = useRef({ drawing: false, last: null, color: K_INK, erase: false, penOnly: true, ctx: null });

  // ── 工程表トップのデザイン画 ──
  const [designImgId, setDesignImgId] = useState((sheet && sheet.designImgId) || "");
  const [designOpen, setDesignOpen] = useState(false);
  const designCanvasRef = useRef(null);
  const dView = useRef({ img: null, scale: 1, x: 0, y: 0, rot: 0, drag: false, last: null });
  function redrawDesign() {
    const cv = designCanvasRef.current; const v = dView.current; if (!cv) return;
    const ctx = cv.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cv.width, cv.height);
    if (v.img) {
      ctx.translate(cv.width / 2 + v.x, cv.height / 2 + v.y);
      ctx.rotate(v.rot * Math.PI / 180);
      const iw = v.img.width * v.scale, ih = v.img.height * v.scale;
      ctx.drawImage(v.img, -iw / 2, -ih / 2, iw, ih);
    }
  }
  function onDesignFile(e) {
    const f = e.target.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = function () {
      const im = new Image();
      im.onload = function () {
        const cv = designCanvasRef.current; const v = dView.current;
        v.img = im; v.rot = 0; v.x = 0; v.y = 0;
        v.scale = Math.min(cv.width / im.width, cv.height / im.height);
        redrawDesign();
      };
      im.src = rd.result;
    };
    rd.readAsDataURL(f);
  }
  function dDown(e) { const v = dView.current; v.drag = true; v.last = { x: e.clientX, y: e.clientY }; }
  function dMove(e) { const v = dView.current; if (!v.drag) return; const cv = designCanvasRef.current; const r = cv.getBoundingClientRect(); const sx = cv.width / r.width, sy = cv.height / r.height; v.x += (e.clientX - v.last.x) * sx; v.y += (e.clientY - v.last.y) * sy; v.last = { x: e.clientX, y: e.clientY }; redrawDesign(); }
  function dUp() { dView.current.drag = false; }
  function dZoom(fac) { dView.current.scale *= fac; redrawDesign(); }
  function dRotate() { const v = dView.current; v.rot = (v.rot + 90) % 360; redrawDesign(); }
  function saveDesign() {
    const cv = designCanvasRef.current;
    if (!cv || !dView.current.img) { setDesignOpen(false); return; }
    const raw = cv.toDataURL("image/jpeg", 0.85);
    compressDataURL(raw, function (out) {
      setUploading(true);
      uploadKoteiImage(out).then(function (fid) {
        setImgData(function (m) { const n = Object.assign({}, m); n[fid] = out; return n; });
        setDesignImgId(fid);
        setDesignOpen(false);
      }).catch(function () { window.alert("デザイン画の保存に失敗しました。通信を確認してください。"); }).finally(function () { setUploading(false); });
    });
  }
  function renderDesignModal() {
    return React.createElement("div", { style: { position: "fixed", inset: 0, zIndex: 100, background: "rgba(20,20,20,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 12 } },
      React.createElement("div", { style: { background: "#fff", borderRadius: 12, width: "100%", maxWidth: 420, padding: 14 } },
        React.createElement("div", { style: { fontSize: 14, fontWeight: 700, marginBottom: 6 } }, "デザイン画を貼る"),
        React.createElement("div", { style: { fontSize: 11, color: "#888", marginBottom: 10 } }, "写真や画像を選び、ドラッグで移動・ボタンで拡大縮小して枠に収めてください。枠の中だけが保存されます。"),
        React.createElement("div", { style: { display: "flex", justifyContent: "center", marginBottom: 10 } },
          React.createElement("canvas", { ref: designCanvasRef, width: 600, height: 800, style: { width: 210, height: 280, border: "1px solid " + K_LINE, borderRadius: 8, touchAction: "none", background: "#fff" }, onPointerDown: dDown, onPointerMove: dMove, onPointerUp: dUp, onPointerLeave: dUp })
        ),
        React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", marginBottom: 12 } },
          React.createElement("label", { style: mTool }, "📷 写真/画像を選ぶ", React.createElement("input", { type: "file", accept: "image/*", style: { display: "none" }, onChange: onDesignFile })),
          React.createElement("button", { style: mTool, onClick: function () { dZoom(1.15); } }, "＋拡大"),
          React.createElement("button", { style: mTool, onClick: function () { dZoom(0.87); } }, "－縮小"),
          React.createElement("button", { style: mTool, onClick: dRotate }, "⟳ 回転")
        ),
        React.createElement("div", { style: { display: "flex", gap: 8 } },
          React.createElement("button", { style: { flex: 1, border: "1px solid " + K_LINE, background: "#fff", color: "#555", borderRadius: 8, padding: "11px" }, onClick: function () { if (!uploading) setDesignOpen(false); } }, "閉じる"),
          designImgId && React.createElement("button", { style: { border: "1px solid #f0caca", background: "#fff0f0", color: "#c00", borderRadius: 8, padding: "11px 14px" }, onClick: function () { setDesignImgId(""); setDesignOpen(false); } }, "削除"),
          React.createElement("button", { style: { flex: 1, border: "1px solid " + K_PART, background: uploading ? "#888" : K_PART, color: "#fff", borderRadius: 8, padding: "11px", fontWeight: 700 }, onClick: function () { if (!uploading) saveDesign(); } }, uploading ? "保存中…" : "保存")
        )
      )
    );
  }

  // 最後にカーソルを置いた工程のID（図の差し込み位置に使う）。blurでは消さない：
  // 「入力→ボタンを押す」の間にフォーカスは外れるため、消すと常に末尾追加になってしまう。
  const lastFocusRef = useRef(null);
  // パーツ移動後に、そのくくりの見出しを画面内へ追従させるための予約（移動先のくくりindex）。
  const pendingPartScroll = useRef(null);
  function patchBlock(id, patch) { setBlocks(function (bs) { return bs.map(function (b) { return b.id === id ? Object.assign({}, b, patch) : b; }); }); }
  function addStep(afterId) {
    setBlocks(function (bs) {
      const st = { id: genId(), type: "step", part: "", act: "", time: "", note: "" };
      // afterId指定＝各行の「＋ 工程」から。その行の直後に挿入。未指定なら従来通り末尾。
      const at = bs.findIndex(function (b) { return b.id === afterId; });
      if (at < 0) return bs.concat([st]);
      const arr = bs.slice();
      arr.splice(at + 1, 0, st);
      return arr;
    });
  }
  function addSketch(afterId) {
    setBlocks(function (bs) {
      const sk = { id: genId(), type: "sketch", img: "", caption: "", size: "s" };
      // afterId指定＝各行の「＋ 図・写真」から。未指定なら最後にカーソルを置いた工程の直後、
      // カーソル履歴も無ければ従来通り末尾。
      const at = bs.findIndex(function (b) { return b.id === (afterId || lastFocusRef.current); });
      if (at < 0) return bs.concat([sk]);
      const arr = bs.slice();
      arr.splice(at + 1, 0, sk);
      return arr;
    });
  }
  // 各ブロック行の下端に置く控えめな挿入ボタン（件2・件3）。押した行の直後に入る。
  // 図・写真の行にも置く：末尾が図のとき、後ろに工程を足す導線が消えないように。
  function insertRow(id) {
    const insBtn = { border: "1px solid var(--line)", background: "#fff", color: "var(--iquta)", borderRadius: 10, padding: "7px 14px", fontSize: 12, fontWeight: 600, letterSpacing: ".02em" };
    return React.createElement("div", { className: "kstepPad", style: { display: "flex", gap: 8, marginTop: 12, paddingLeft: 36 } },
      React.createElement("button", { style: insBtn, onClick: function () { addStep(id); } }, "＋ 工程"),
      React.createElement("button", { style: insBtn, onClick: function () { addSketch(id); } }, "＋ 図・写真")
    );
  }
  function move(id, dir) { setBlocks(function (bs) { const i = bs.findIndex(function (b) { return b.id === id; }); const j = i + dir; if (j < 0 || j >= bs.length) return bs; const c = bs.slice(); const t = c[i]; c[i] = c[j]; c[j] = t; return c; }); }
  function del(id) { if (!window.confirm("このブロックを削除しますか？")) return; setBlocks(function (bs) { return bs.filter(function (b) { return b.id !== id; }); }); }
  // パーツ（くくり）単位のブロック範囲を求める。印刷のグループ化と同じ規則：
  // partを持つ工程が新しいくくりを始め、図・写真やpart未設定の工程は直前のくくりに属する。
  // 返り値は [{ part, start, end }]（endは排他的index、全ブロックを連続して覆う）。
  function koteiPartGroups(bs) {
    const gs = []; let g = null;
    bs.forEach(function (b, i) {
      if (b.type === "step" && b.part) {
        if (!g || g.part !== b.part) { g = { part: b.part, start: i, end: i + 1 }; gs.push(g); }
        else { g.end = i + 1; }
      } else {
        if (!g) { g = { part: "", start: i, end: i + 1 }; gs.push(g); }
        else { g.end = i + 1; }
      }
    });
    return gs;
  }
  // パーツ見出しの▲▼：隣接するくくり（見出し＋配下の全工程＋図参照）をまるごと入れ替える。
  // 連番(1)(2)…も図番号A,B…も配列順から都度導出されるため、並べ替えるだけで自動的に振り直される。
  function movePart(gi, dir) {
    const groups = koteiPartGroups(blocks);
    const gj = gi + dir;
    if (gi < 0 || gi >= groups.length || gj < 0 || gj >= groups.length) return;
    const lo = Math.min(gi, gj), hi = Math.max(gi, gj);
    setBlocks(function (bs) {
      const gs = koteiPartGroups(bs);
      if (hi >= gs.length) return bs;
      const a = gs[lo], b = gs[hi];
      // 連続する2つのくくり a,b（a.end === b.start）を入れ替える。
      return bs.slice(0, a.start).concat(bs.slice(b.start, b.end), bs.slice(a.start, a.end), bs.slice(b.end));
    });
    pendingPartScroll.current = gj;
  }
  function learn(p) { p = ("" + (p || "")).trim(); if (p.length < 2) return; setHistPhrases(function (ps) { return ps.indexOf(p) >= 0 ? ps : [p].concat(ps); }); }

  const numK = function (v) { const x = parseInt(v, 10); return isNaN(x) ? 0 : x; };
  function setSizeAt(i, v) { setSizes(function (ss) { const c = ss.slice(); c[i] = v; return c; }); }
  function addSize() { setSizes(function (ss) { return ss.concat([""]); }); setColors(function (cs) { return cs.map(function (c) { return Object.assign({}, c, { counts: (c.counts || []).concat([""]) }); }); }); }
  function removeSize(i) { setSizes(function (ss) { return ss.filter(function (_, k) { return k !== i; }); }); setColors(function (cs) { return cs.map(function (c) { return Object.assign({}, c, { counts: (c.counts || []).filter(function (_, k) { return k !== i; }) }); }); }); }
  function addColor() { setColors(function (cs) { return cs.concat([{ name: "", thread: "", counts: sizes.map(function () { return ""; }) }]); }); }
  function removeColor(ci) { setColors(function (cs) { return cs.filter(function (_, k) { return k !== ci; }); }); }
  function setColorName(ci, v) { setColors(function (cs) { return cs.map(function (c, k) { return k === ci ? Object.assign({}, c, { name: v }) : c; }); }); }
  function setColorThread(ci, v) { setColors(function (cs) { return cs.map(function (c, k) { return k === ci ? Object.assign({}, c, { thread: v }) : c; }); }); }
  function setCount(ci, si, v) { setColors(function (cs) { return cs.map(function (c, k) { if (k !== ci) return c; const counts = (c.counts || []).slice(); counts[si] = v; return Object.assign({}, c, { counts: counts }); }); }); }

  const colTotals = sizes.map(function (_, si) { return colors.reduce(function (a, c) { return a + numK((c.counts || [])[si]); }, 0); });
  const grandQty = colTotals.reduce(function (a, n) { return a + n; }, 0);

  function renderQtyTable() {
    const cell = { border: "1px solid " + K_LINE, padding: 0, textAlign: "center" };
    const inCell = { width: "100%", border: "none", textAlign: "center", padding: "7px 2px", fontSize: 16, background: "transparent", color: K_INK, boxSizing: "border-box" };
    const roText = { padding: "7px 6px", fontSize: 13, color: K_INK, fontWeight: 700, whiteSpace: "nowrap" };
    return React.createElement("div", { style: { marginTop: 12 } },
      React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 } },
        React.createElement("span", { style: { fontSize: 10, color: "var(--faint)", letterSpacing: ".1em", fontWeight: 600 } }, "色 × サイズ別 枚数"),
        linked
          ? React.createElement("span", { style: { fontSize: 10, color: K_PART, background: K_PARTBG, borderRadius: 8, padding: "3px 8px", fontWeight: 700 } }, "品番マスター連動")
          : React.createElement("div", { style: { display: "flex", gap: 6 } },
              React.createElement("button", { style: { border: "1px solid var(--line)", background: "#fff", borderRadius: 8, padding: "4px 10px", fontSize: 12, color: "var(--iquta)", fontWeight: 600 }, onClick: addColor }, "＋色"),
              React.createElement("button", { style: { border: "1px solid var(--line)", background: "#fff", borderRadius: 8, padding: "4px 10px", fontSize: 12, color: "var(--iquta)", fontWeight: 600 }, onClick: addSize }, "＋サイズ")
            )
      ),
      React.createElement("div", { style: { overflowX: "auto" } },
        React.createElement("table", { style: { borderCollapse: "collapse", fontSize: 13, minWidth: "100%" } },
          React.createElement("thead", null,
            React.createElement("tr", null,
              React.createElement("th", { style: Object.assign({}, cell, { background: K_PARTBG, color: K_PART, padding: "6px 8px", minWidth: 64 }) }, "色名"),
              React.createElement("th", { style: Object.assign({}, cell, { background: K_PARTBG, color: K_PART, padding: "6px 8px", minWidth: 64 }) }, "糸色"),
              sizes.map(function (s, i) {
                return React.createElement("th", { key: i, style: Object.assign({}, cell, { background: K_PARTBG, minWidth: 54 }) },
                  linked
                    ? React.createElement("div", { style: Object.assign({}, roText, { color: K_PART, textAlign: "center" }) }, s || "—")
                    : React.createElement("input", { style: Object.assign({}, inCell, { color: K_PART, fontWeight: 700 }), value: s, onChange: function (e) { setSizeAt(i, e.target.value); } }),
                  !linked && sizes.length > 1 && React.createElement("button", { style: { border: "none", background: "none", color: "#c99", fontSize: 10, cursor: "pointer", padding: 0 }, onClick: function () { removeSize(i); } }, "削除")
                );
              }),
              React.createElement("th", { style: Object.assign({}, cell, { background: "var(--paper)", color: "var(--iquta)", padding: "6px 8px" }) }, "計"),
              !linked && React.createElement("th", { style: Object.assign({}, cell, { background: K_PARTBG, width: 30 }) }, "")
            )
          ),
          React.createElement("tbody", null,
            colors.map(function (c, ci) {
              const rowTotal = (c.counts || []).reduce(function (a, v) { return a + numK(v); }, 0);
              return React.createElement("tr", { key: ci },
                React.createElement("td", { style: cell }, linked
                  ? React.createElement("div", { style: Object.assign({}, roText, { minWidth: 56 }) }, c.name || "—")
                  : React.createElement("input", { style: Object.assign({}, inCell, { fontWeight: 700, minWidth: 56 }), placeholder: "色名", value: c.name, onChange: function (e) { setColorName(ci, e.target.value); } })),
                React.createElement("td", { style: cell }, React.createElement("input", { style: Object.assign({}, inCell, { minWidth: 56 }), placeholder: "糸色", value: c.thread || "", onChange: function (e) { setColorThread(ci, e.target.value); } })),
                sizes.map(function (_, si) {
                  return React.createElement("td", { key: si, style: cell }, linked
                    ? React.createElement("div", { style: Object.assign({}, roText, { textAlign: "center", fontWeight: 400, fontVariantNumeric: "tabular-nums" }) }, numK((c.counts || [])[si]) || "")
                    : React.createElement("input", { style: inCell, type: "number", inputMode: "numeric", value: (c.counts || [])[si] || "", onChange: function (e) { setCount(ci, si, e.target.value); } }));
                }),
                React.createElement("td", { style: Object.assign({}, cell, { background: "var(--paper)", fontWeight: 700, padding: "0 8px", fontVariantNumeric: "tabular-nums" }) }, rowTotal || ""),
                !linked && React.createElement("td", { style: cell }, colors.length > 1 && React.createElement("button", { style: { border: "none", background: "none", color: K_NOTE, fontSize: 14, cursor: "pointer", padding: "0 4px" }, onClick: function () { removeColor(ci); } }, "✕"))
              );
            }),
            React.createElement("tr", null,
              React.createElement("td", { style: Object.assign({}, cell, { background: "var(--iquta-bg)", color: "var(--iquta)", fontWeight: 700, padding: "6px 8px" }) }, "合計"),
              React.createElement("td", { style: Object.assign({}, cell, { background: "var(--iquta-bg)" }) }, ""),
              colTotals.map(function (n, i) { return React.createElement("td", { key: i, style: Object.assign({}, cell, { background: "var(--iquta-bg)", color: "var(--iquta)", fontWeight: 700, fontVariantNumeric: "tabular-nums" }) }, n || ""); }),
              React.createElement("td", { style: Object.assign({}, cell, { background: "var(--iquta)", color: "#fff", fontWeight: 700, padding: "0 8px", fontVariantNumeric: "tabular-nums" }) }, grandQty || ""),
              !linked && React.createElement("td", { style: Object.assign({}, cell, { background: "var(--iquta-bg)" }) }, "")
            )
          )
        )
      ),
      linked && React.createElement("div", { style: { fontSize: 10, color: "var(--faint)", marginTop: 6, lineHeight: 1.6 } }, "※ 色・サイズ・枚数（指示数）は品番マスターと連動しています。変更は品番編集から。糸色は工程表ごとに入力できます。")
    );
  }

  const summary = useMemo(function () {
    let tot = 0; const map = {}; let curPart = null;
    blocks.forEach(function (b) {
      if (b.type === "step") {
        const s = parseKoteiTime(b.time); tot += s;
        if (b.part) curPart = b.part;
        const k = curPart || "(未設定)";
        if (!map[k]) map[k] = { n: 0, s: 0 };
        map[k].n++; map[k].s += s;
      }
    });
    return { tot: tot, map: map };
  }, [blocks]);

  // パーツ移動後、移動先の見出しが画面に見えるよう簡易にスクロール追従する（movePartのみが予約する）。
  useEffect(function () {
    const gi = pendingPartScroll.current;
    if (gi == null) return;
    pendingPartScroll.current = null;
    const el = document.getElementById("kpart-head-" + gi);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
  }, [blocks]);

  function buildRec() {
    return { id: (sheet && sheet.id) || genId(), partId: part.id, needle: needle, unten: unten, thread: thread, headNote: headNote, targetPerDay: targetPerDay, workMin: workMin, sizes: sizes, colors: colors, blocks: blocks, totalSec: summary.tot, designImgId: designImgId, updatedAt: today() };
  }
  // 最下部: 保存して閉じる（従来どおり一覧へ戻る）
  function handleSave() { props.onSave(buildRec()); props.back(); }
  // ヘッダー: 一時保存（保存して画面に留まり、入力を続けられる）。
  // 保存後は未保存判定の基準を現在値に更新（この後ロゴでホームへ移動しても余計な確認を出さない）。
  function handleSaveStay() { props.onSave(buildRec()); initialSnap.current = editSnap(); }

  // 未保存判定（既存stateのスナップショット比較）: 開いた時点の編集対象を丸ごと控えておき、
  // ヘッダーのロゴ（ホームへ）押下時に現在値と比較する。新しい状態管理は増やさない。
  function editSnap() { return JSON.stringify([blocks, needle, unten, thread, headNote, targetPerDay, workMin, sizes, colors, designImgId]); }
  const initialSnap = useRef(null);
  if (initialSnap.current === null) initialSnap.current = editSnap();
  function isDirty() { return editSnap() !== initialSnap.current; }

  function doPrint() {
    const need = blocks.filter(function (b) { return b.type === "sketch" && b.imgId && !imgData[b.imgId]; }).map(function (b) { return b.imgId; });
    if (designImgId && !imgData[designImgId]) need.push(designImgId);
    if (need.length === 0) { printWithTrimmedFigs(imgData); return; }
    setUploading(true);
    Promise.all(need.map(function (id) { return fetchKoteiImage(id).then(function (d) { return { id: id, d: d }; }).catch(function () { return { id: id, d: "" }; }); }))
      .then(function (arr) { const m = Object.assign({}, imgData); arr.forEach(function (o) { if (o.d) m[o.id] = o.d; }); setImgData(m); setUploading(false); printWithTrimmedFigs(m); })
      .catch(function () { setUploading(false); printWithTrimmedFigs(imgData); });
  }

  // 工程の図（sketch）の白い余白を切り抜いてから印刷する。
  // trimMap は「図ブロックのid → 余白を切り抜いた印刷用画像」。保存データ(imgData)は変更しない。
  // デザイン画は枠に合わせて表示しているので対象外。
  function printWithTrimmedFigs(imgMap) {
    const figs = blocks.filter(function (b) { return b.type === "sketch" && (b.imgId ? imgMap[b.imgId] : b.img); });
    Promise.all(figs.map(function (b) { return trimImageMargin(b.imgId ? imgMap[b.imgId] : b.img); }))
      .then(function (arr) { const trimMap = {}; figs.forEach(function (b, i) { trimMap[b.id] = arr[i]; }); openPrintWindow(imgMap, trimMap); })
      .catch(function () { openPrintWindow(imgMap, {}); });
  }

  function openPrintWindow(imgMap, trimMap) {
    trimMap = trimMap || {};
    const esc = function (s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); };
    const num = function (v) { const x = parseInt(v, 10); return isNaN(x) ? 0 : x; };
    let tbl = "";
    const hasQty = colors.some(function (c) { return c.name || (c.counts || []).some(function (v) { return v; }); });
    if (hasQty) {
      const colT = sizes.map(function (_, si) { return colors.reduce(function (a, c) { return a + num((c.counts || [])[si]); }, 0); });
      const grand = colT.reduce(function (a, n) { return a + n; }, 0);
      tbl = '<table class="qty"><tr><th>色名</th><th>糸色</th>' + sizes.map(function (s) { return "<th>" + esc(s) + "</th>"; }).join("") + '<th>計</th></tr>' +
        colors.map(function (c) { const rt = (c.counts || []).reduce(function (a, v) { return a + num(v); }, 0); return "<tr><td class='cn'>" + esc(c.name) + "</td><td class='cn'>" + esc(c.thread || "") + "</td>" + (c.counts || []).map(function (v) { return "<td>" + (num(v) || "") + "</td>"; }).join("") + "<td class='rt'>" + (rt || "") + "</td></tr>"; }).join("") +
        "<tr class='sum'><td>合計</td><td></td>" + colT.map(function (n) { return "<td>" + (n || "") + "</td>"; }).join("") + "<td>" + (grand || "") + "</td></tr></table>";
    }
    const wmap = { s: "34mm", m: "58mm", l: "100%" };
    const groups = []; let g = null;
    blocks.forEach(function (b) {
      if (b.type === "step" && b.part) {
        if (!g || g.part !== b.part) { g = { part: b.part, items: [], sec: 0, memo: b.gmemo || "" }; groups.push(g); }
        g.items.push(b); g.sec += parseKoteiTime(b.time);
      } else {
        if (!g) { g = { part: "", items: [], sec: 0, memo: "" }; groups.push(g); }
        g.items.push(b); if (b.type === "step") g.sec += parseKoteiTime(b.time);
      }
    });
    const circNum = function (n) { var s = ""; n = n - 1; do { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } while (n >= 0); return s; };
    let figSeq = 0; const figNoMap = {}; const stepNoMap = {}; const stepFigs = {}; const figAssigned = {}; let lastStepId = null;
    let stepSeq = 0; const stepSeqMap = {};
    blocks.forEach(function (b) {
      if (b.type === "step") { lastStepId = b.id; stepSeq++; stepSeqMap[b.id] = stepSeq; }
      else if (b.type === "sketch" && (b.imgId || b.img)) { figSeq++; figNoMap[b.id] = figSeq; if (lastStepId) { if (!stepNoMap[lastStepId]) stepNoMap[lastStepId] = []; stepNoMap[lastStepId].push(figSeq); if (!stepFigs[lastStepId]) stepFigs[lastStepId] = []; stepFigs[lastStepId].push(b); figAssigned[b.id] = true; } }
    });
    const figItemHtml = function (b, src) {
      const sz = (b.size === "m" || b.size === "l") ? b.size : "s";
      return '<div class="figitem sz-' + sz + '"><img src="' + (trimMap[b.id] || src) + '">' + ((figNoMap[b.id] || b.caption) ? '<div class="fmeta">' + (figNoMap[b.id] ? '<span class="fnofig">' + circNum(figNoMap[b.id]) + '</span>' : '') + (b.caption ? '<div class="cap">' + esc(b.caption) + '</div>' : '') + '</div>' : '') + '</div>';
    };
    let proc = "";
    groups.forEach(function (grp) {
      let txt = '<div class="phead"><span class="pname">' + esc(grp.part || "—") + '</span><span class="psum">' + fmtKoteiTime(grp.sec) + '</span>' + (grp.memo ? '<span class="pmemo">' + esc(grp.memo) + '</span>' : '') + '</div>';
      let orphan = "";
      grp.items.forEach(function (b) {
        if (b.type === "step") {
          const sn = stepNoMap[b.id] ? ' <span class="stepno">' + stepNoMap[b.id].map(circNum).join("") + '</span>' : '';
          let rowText = '<div class="prow"><span class="time">' + esc(b.time || "") + '</span><span class="act">' + '(' + stepSeqMap[b.id] + ') ' + esc(b.act || "") + sn + '</span></div>' + (b.note ? '<div class="note">⚠ ' + esc(b.note) + '</div>' : '');
          let figHtml = "";
          // 大の写真がある工程だけ、写真の列を広げる（小・中だけの工程は文字の幅を今のまま保つ）
          let hasLargeFig = false;
          (stepFigs[b.id] || []).forEach(function (fb) { const fsrc = fb.imgId ? imgMap[fb.imgId] : fb.img; if (fsrc) { figHtml += figItemHtml(fb, fsrc); if (fb.size === "l") hasLargeFig = true; } });
          txt += figHtml ? '<div class="stepwithfig"><div class="swtext">' + rowText + '</div><div class="swfig' + (hasLargeFig ? ' has-l' : '') + '">' + figHtml + '</div></div>' : rowText;
        } else if (!figAssigned[b.id]) {
          const src = b.imgId ? imgMap[b.imgId] : b.img;
          if (src) orphan += figItemHtml(b, src);
        }
      });
      if (orphan) txt += '<div class="orphanfig">' + orphan + '</div>';
      proc += '<div class="pgroup">' + txt + '</div>';
    });
    const bodyHtml = '<div class="proc">' + proc + '</div>';
    // 集計（画面の renderSummary と同じ内容）を工程表の最後に小さく載せる
    const srows = Object.keys(summary.map).map(function (p) { const o = summary.map[p]; return { p: p, n: o.n, s: o.s, pct: summary.tot ? Math.round(o.s / summary.tot * 100) : 0 }; });
    const sumHtml = '<div class="sumwrap"><div class="sumhead">集計　1着 総工数 <b>' + fmtKoteiTime(summary.tot) + '</b>　　1日実働 ' + (workMin || 0) + '分</div>' +
      '<div class="sumcols">' +
      '<table class="sum1">' + [3, 4, 5].map(function (ppl) { const per = summary.tot / 60 / ppl; const day = per ? workMin / per : 0; return '<tr><td class="pp">' + ppl + '人</td><td>1着 ' + per.toFixed(1) + '分</td><td>1日 ' + day.toFixed(1) + '着</td></tr>'; }).join('') + '</table>' +
      '<table class="sum2"><tr><th>パーツ</th><th>工程</th><th>合計</th><th>比</th></tr>' +
      srows.map(function (r) { return '<tr><td class="pn">' + esc(r.p) + '</td><td>' + r.n + '</td><td>' + fmtKoteiTime(r.s) + '</td><td>' + r.pct + '%</td></tr>'; }).join('') +
      '</table></div></div>';
    const designSrc = imgMap[designImgId];
    const designHtml = designSrc ? '<div class="design"><img src="' + designSrc + '"></div>' : '';
    const commentHtml = headNote ? '<div class="hnote"><div class="ht">注意事項・コメント</div>' + esc(headNote).replace(/\n/g, '<br>') + '</div>' : '';
    const html = '<!DOCTYPE html><html lang="ja"><head><meta charset="UTF-8"><title>工程分析表 ' + esc(part.partNo || "") + '</title><style>' +
      '*{box-sizing:border-box;margin:0;padding:0}' +
      "body{font-family:'Hiragino Sans','Noto Sans JP',sans-serif;font-size:9pt;color:#1a1a1a;padding:6mm 7mm;line-height:1.3;-webkit-print-color-adjust:exact;print-color-adjust:exact}" +
      '.head{display:flex;gap:6mm;flex-wrap:wrap;align-items:baseline;border-bottom:2px solid #1a1a1a;padding-bottom:2mm;margin-bottom:3mm}' +
      '.head .big{font-size:14pt;font-weight:700}.head .m{font-size:10pt;color:#555}.head .tt{font-size:14pt;font-weight:700;color:#1558d6}' +
      'table.qty{border-collapse:collapse;font-size:9.5pt;margin-bottom:3mm}' +
      'table.qty th,table.qty td{border:1px solid #aaa;padding:1mm 2.5mm;text-align:center}' +
      'table.qty th{background:#e4ecef}table.qty td.cn{text-align:left;font-weight:700}table.qty td.rt{font-weight:700;background:#f5f4f0}table.qty tr.sum td{background:#e8e6e0;font-weight:700}' +
      '.proc{column-count:2;column-gap:5mm}.pgroup{break-inside:avoid;margin-bottom:1.5mm}.stepwithfig{display:flex;gap:1.5mm;align-items:flex-start;break-inside:avoid;margin:0.2mm 0}.swtext{flex:1;min-width:0}.swfig{flex:none;width:28mm;display:flex;flex-direction:column;gap:1mm}.orphanfig{display:flex;flex-wrap:wrap;gap:2mm;margin-top:1mm}.orphanfig .figitem{width:28mm}.swfig.has-l{width:34mm}.orphanfig .figitem.sz-l{width:34mm}' +
      '.phead{font-weight:700;color:#0f3d4a;background:#e4ecef;padding:0.5mm 1.5mm;font-size:9pt;margin:0 0 0.5mm;display:flex;gap:2mm;align-items:center}.phead .fno{color:#1558d6;font-weight:700;flex:none}.phead .pname{flex:none}.phead .psum{color:#1f7a4d;font-size:8.5pt;font-weight:700;border:1px solid #1f7a4d;padding:0 1.5mm;background:#fff;flex:none}.phead .pmemo{color:#333;font-size:8pt;font-weight:400;flex:1;min-width:0;white-space:normal;overflow-wrap:anywhere;line-height:1.25}.stepno{color:#6a3d9a;border:0.3mm solid #6a3d9a;border-radius:1mm;font-weight:700;font-size:5.5pt;padding:0 0.6mm;background:#efe8f7}.fnofig{color:#6a3d9a;border:0.3mm solid #6a3d9a;border-radius:1mm;font-weight:700;font-size:5.5pt;padding:0 0.6mm;background:#efe8f7;align-self:flex-start}' +
      '.prow{display:flex;gap:2mm;font-size:8.5pt;padding:0.2mm 0;align-items:baseline}.prow .time{color:#1558d6;font-weight:700;width:11mm;flex:none;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.prow .act{flex:1}' +
      '.note{color:#c0271d;font-size:7.5pt;padding:0 0 0.4mm 13mm}' +
      '.figitem{display:flex;flex-direction:column;gap:0.4mm;width:100%;align-items:flex-start}.figitem img{display:block;width:auto;height:auto}.figitem.sz-s img{max-width:12mm;max-height:8mm}.figitem.sz-m img{max-width:18mm;max-height:12mm}.figitem.sz-l img{max-width:32mm;max-height:20mm}.fmeta{width:100%;display:flex;flex-direction:row;gap:1mm;align-items:flex-start}.figitem .cap{flex:1;min-width:0;font-size:7pt;color:#666;line-height:1.2;word-break:break-word}' +
      '.topbar{display:flex;gap:4mm;align-items:flex-start;margin-bottom:2mm}.topmain{flex:1;min-width:0}' +
      '.design{flex:none;width:30mm;border:1px solid #bbb;border-radius:1mm;overflow:hidden}.design img{display:block;width:100%;max-height:38mm;object-fit:cover}' +
      '.qtywrap{display:flex;gap:4mm;align-items:flex-start;margin-bottom:0}' +
      '.hnote{flex:1;border:1px solid #ccc;border-radius:1mm;padding:2mm 3mm;font-size:8.5pt;line-height:1.4;min-width:0;font-weight:700;color:#c0271d}.hnote .ht{font-size:8pt;color:#888;margin-bottom:1mm;font-weight:700}' +
      '.footer{margin-top:4mm;border-top:1px solid #ddd;padding-top:1.5mm;font-size:8pt;color:#888;display:flex;justify-content:space-between}' +
      '.sumwrap{margin-top:3mm;border-top:1px solid #ddd;padding-top:1.5mm;break-inside:avoid;page-break-inside:avoid}' +
      '.sumhead{font-size:8.5pt;font-weight:700;color:#0f3d4a;margin-bottom:1mm}.sumhead b{color:#1558d6}' +
      '.sumcols{display:flex;gap:4mm;align-items:flex-start;flex-wrap:wrap}' +
      'table.sum1,table.sum2{border-collapse:collapse;font-size:7.5pt;break-inside:avoid;page-break-inside:avoid}' +
      'table.sum1 td,table.sum2 th,table.sum2 td{border:1px solid #bbb;padding:0.5mm 2mm;text-align:center;white-space:nowrap;font-variant-numeric:tabular-nums}' +
      'table.sum1 td.pp{font-weight:700;background:#f5f4f0}' +
      'table.sum2 th{background:#e4ecef;color:#0f3d4a}table.sum2 td.pn{text-align:left}' +
      '@media print{body{padding:6mm 8mm}}' +
      '</style></head><body>' + '<div class="topbar"><div class="topmain">' +
      '<div class="head"><span class="big">' + esc(part.partNo || "") + '</span>' +
      (part.partName ? '<span class="m">' + esc(part.partName) + '</span>' : '') +
      (props.brandName ? '<span class="m">🏷 ' + esc(props.brandName) + '</span>' : '') +
      '<span class="tt">1着 ' + fmtKoteiTime(summary.tot) + '</span>' +
      (targetPerDay ? '<span class="m">1日目標 ' + esc(targetPerDay) + '着</span>' : '') +
      (unten ? '<span class="m">運針(3c間) ' + esc(unten) + '</span>' : '') +
      (thread ? '<span class="m">糸番手 ' + esc(thread) + '</span>' : '') +
      '</div>' + '<div class="qtywrap">' + tbl + commentHtml + '</div></div>' + designHtml + '</div>' + bodyHtml + sumHtml +
      '<script>window.onload=function(){setTimeout(function(){window.focus();window.print();},250)}<\/script></body></html>';
    let frame = document.getElementById("kotei-print-frame");
    if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
    frame = document.createElement("iframe");
    frame.id = "kotei-print-frame";
    frame.setAttribute("style", "position:fixed;left:-9999px;top:0;width:1px;height:1px;border:0;");
    document.body.appendChild(frame);
    const d = frame.contentWindow.document;
    d.open(); d.write(html); d.close();
  }

  useEffect(function () {
    const ids = blocks.filter(function (b) { return b.type === "sketch" && b.imgId && !imgData[b.imgId]; }).map(function (b) { return b.imgId; });
    if (ids.length === 0) return;
    ids.forEach(function (id) {
      fetchKoteiImage(id).then(function (d) { if (d) setImgData(function (m) { const n = Object.assign({}, m); n[id] = d; return n; }); }).catch(function () {});
    });
  }, [blocks]);

  useEffect(function () {
    if (modalId == null) return;
    const blk = blocks.find(function (b) { return b.id === modalId; });
    const cv = canvasRef.current; if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext("2d"); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, w, h);
    draw.current.ctx = ctx; draw.current.drawing = false;
    pAdj.current.img = null; pAdj.current.snapImg = null; setPhotoAdj(false); // 開き直しで調整モード解除
    const src0 = blk ? (blk.imgId ? imgData[blk.imgId] : blk.img) : "";
    if (src0) { const im = new Image(); im.onload = function () { ctx.drawImage(im, 0, 0, w, h); }; im.src = src0; }
  }, [modalId, imgData]);

  // デザイン画：保存済み画像の取り込み
  useEffect(function () {
    if (designImgId && !imgData[designImgId]) {
      fetchKoteiImage(designImgId).then(function (d) { if (d) setImgData(function (m) { const n = Object.assign({}, m); n[designImgId] = d; return n; }); }).catch(function () {});
    }
  }, [designImgId]);
  // デザイン画モーダルを開いたら、既存画像があれば初期表示
  useEffect(function () {
    if (!designOpen) return;
    const v = dView.current; v.drag = false;
    setTimeout(function () {
      const cv = designCanvasRef.current; if (!cv) return;
      const src = imgData[designImgId];
      if (src) {
        const im = new Image();
        im.onload = function () { v.img = im; v.rot = 0; v.x = 0; v.y = 0; v.scale = Math.min(cv.width / im.width, cv.height / im.height); redrawDesign(); };
        im.src = src;
      } else { v.img = null; redrawDesign(); }
    }, 30);
  }, [designOpen]);

  function allowDraw(e) { return !draw.current.penOnly || e.pointerType === "pen" || e.pointerType === "mouse"; }
  function pDown(e) {
    // 写真調整モード中はペン・指どちらでも写真のドラッグ移動
    const v = pAdj.current;
    if (v.img) { v.drag = true; v.last = { x: e.clientX, y: e.clientY }; return; }
    if (!allowDraw(e)) return; const d = draw.current; d.drawing = true; const r = e.currentTarget.getBoundingClientRect(); d.last = { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function pMove(e) {
    const v = pAdj.current;
    if (v.img) {
      if (!v.drag) return;
      v.x += e.clientX - v.last.x; v.y += e.clientY - v.last.y;
      v.last = { x: e.clientX, y: e.clientY };
      redrawPhotoAdj(); return;
    }
    const d = draw.current; if (!d.drawing || !allowDraw(e) || !d.ctx) return;
    const r = e.currentTarget.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top; const ctx = d.ctx;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    if (d.erase) { ctx.globalCompositeOperation = "destination-out"; ctx.lineWidth = 26; }
    else { ctx.globalCompositeOperation = "source-over"; ctx.strokeStyle = d.color; ctx.lineWidth = 1.6 + ((e.pressure || 0.5) * 4); }
    ctx.beginPath(); ctx.moveTo(d.last.x, d.last.y); ctx.lineTo(x, y); ctx.stroke(); d.last = { x: x, y: y };
  }
  function pUp() { draw.current.drawing = false; pAdj.current.drag = false; }
  function pickTool(t) { setTool(t); const d = draw.current; if (t === "erase") { d.erase = true; } else { d.erase = false; d.color = t === "time" ? K_TIME : t === "note" ? K_NOTE : K_INK; } }
  function clearCanvas() { const d = draw.current, cv = canvasRef.current; if (d.ctx && cv) d.ctx.clearRect(0, 0, cv.clientWidth, cv.clientHeight); }
  function togglePalm() { draw.current.penOnly = !draw.current.penOnly; setTool(function (t) { return t; }); setActiveSugg(function (s) { return s; }); forceRerender(); }
  const [, setTick] = useState(0); function forceRerender() { setTick(function (n) { return n + 1; }); }
  function doneModal() {
    const cv = canvasRef.current; const id = modalId;
    if (!cv) { setModalId(null); return; }
    const raw = cv.toDataURL("image/png");
    compressDataURL(raw, function (out) {
      setUploading(true);
      uploadKoteiImage(out).then(function (fid) {
        setImgData(function (m) { const n = Object.assign({}, m); n[fid] = out; return n; });
        patchBlock(id, { imgId: fid, img: "" });
        setModalId(null);
      }).catch(function () {
        window.alert("図の保存に失敗しました。通信を確認して、もう一度お試しください。");
        patchBlock(id, { img: out });
        setModalId(null);
      }).finally(function () { setUploading(false); });
    });
  }
  function onPhoto(e) {
    const f = e.target.files[0]; if (!f) return; const rd = new FileReader();
    rd.onload = function () {
      const im = new Image();
      im.onload = function () {
        const cv = canvasRef.current; if (!cv) return;
        const v = pAdj.current;
        v.img = im; v.rot = 0; v.x = 0; v.y = 0; v.drag = false;
        v.scale = Math.min(cv.clientWidth / im.width, cv.clientHeight / im.height);
        // 既に描いてある線は写真の上に重ねたまま保持する（決定まで消えない）
        v.snapImg = null;
        const snap = new Image();
        snap.onload = function () { v.snapImg = snap; redrawPhotoAdj(); };
        snap.src = cv.toDataURL("image/png");
        setPhotoAdj(true);
        redrawPhotoAdj();
      };
      im.src = rd.result;
    };
    rd.readAsDataURL(f);
    e.target.value = ""; // 同じ写真をもう一度選び直せるように
  }
  function redrawPhotoAdj() {
    const cv = canvasRef.current, ctx = draw.current.ctx, v = pAdj.current;
    if (!cv || !ctx || !v.img) return;
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2 + v.x, h / 2 + v.y);
    ctx.rotate(v.rot * Math.PI / 180);
    ctx.drawImage(v.img, -v.img.width * v.scale / 2, -v.img.height * v.scale / 2, v.img.width * v.scale, v.img.height * v.scale);
    ctx.restore();
    if (v.snapImg) ctx.drawImage(v.snapImg, 0, 0, w, h);
  }
  function photoZoom(fac) { pAdj.current.scale *= fac; redrawPhotoAdj(); }
  function photoRotate() { const v = pAdj.current; v.rot = (v.rot + 90) % 360; redrawPhotoAdj(); }
  // 決定：キャンバスは既に「写真＋その上に線」の合成状態なので、モードを抜けるだけでよい
  function photoDone() { const v = pAdj.current; v.img = null; v.snapImg = null; setPhotoAdj(false); }
  function photoCancel() {
    const cv = canvasRef.current, ctx = draw.current.ctx, v = pAdj.current;
    if (cv && ctx) {
      const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, w, h);
      if (v.snapImg) ctx.drawImage(v.snapImg, 0, 0, w, h);
    }
    v.img = null; v.snapImg = null; setPhotoAdj(false);
  }
  function startVoice(id) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { window.alert("この端末・ブラウザは音声入力に対応していません。\niPhone/iPadは最新のiOSのSafari、PCはChromeでお試しください。"); return; }
    const rec = new SR(); rec.lang = "ja-JP"; rec.interimResults = false; setRecId(id);
    rec.onresult = function (ev) { const t = ev.results[0][0].transcript; const cur = (blocks.find(function (b) { return b.id === id; }) || {}).act || ""; patchBlock(id, { act: cur ? cur + " " + t : t }); learn(t); };
    // エラーを握りつぶすと「押しても無反応」に見える。原因ごとに日本語で案内する。
    rec.onerror = function (ev) {
      setRecId(null);
      const code = (ev && ev.error) || "";
      if (code === "not-allowed" || code === "service-not-allowed") window.alert("マイクの使用が許可されていません。\n・ブラウザの設定でこのサイトのマイクを許可してください\n・iPhone/iPadは「設定 → 一般 → キーボード → 音声入力」もオンにしてください");
      else if (code === "no-speech") window.alert("音声が聞き取れませんでした。\n🎤を押してボタンが赤くなってから、はっきり話してください。");
      else if (code === "audio-capture") window.alert("マイクが見つかりません。端末のマイクを確認してください。");
      else if (code === "network") window.alert("音声認識の通信に失敗しました。電波の良い場所でもう一度お試しください。");
      else if (code !== "aborted") window.alert("音声入力でエラーが発生しました（" + (code || "不明") + "）。もう一度お試しください。");
    };
    rec.onend = function () { setRecId(null); };
    try { rec.start(); } catch (e) { setRecId(null); window.alert("音声入力を開始できませんでした。もう一度お試しください。"); }
  }

  const sz = { s: { w: "140px", h: "96px" }, m: { w: "230px", h: "150px" }, l: { w: "100%", h: "240px" } };

  const koteiStepNo = {}; (function () { let n = 0; blocks.forEach(function (b) { if (b.type === "step") { n++; koteiStepNo[b.id] = n; } }); })();

  function renderStep(b) {
    const cats = Object.keys(props.phraseCats || {}); if (histPhrases.length) cats.push("履歴");
    const baseList = suggCat === "履歴" ? histPhrases : ((props.phraseCats || {})[suggCat] || []);
    const tokA = lastKoteiToken(b.act);
    const tokenList = (tokA ? baseList.filter(function (p) { return p.indexOf(tokA) >= 0 && p !== tokA; }) : baseList).slice(0, 14);
    return React.createElement("div", { key: b.id, style: { position: "relative", borderBottom: "1px solid var(--line)", padding: "16px 0 14px" } },
      React.createElement("div", { className: "kstepGrid" },
        React.createElement("div", { className: "kstepNo" }, String(koteiStepNo[b.id]).padStart(2, "0")),
        React.createElement("div", { className: "kstepPart" },
          React.createElement("div", { className: "kfld" }, "PART"),
          React.createElement("select", { style: { width: "100%", height: 46, border: "1px solid var(--line)", borderRadius: 12, background: "var(--iquta-bg)", color: "var(--iquta)", fontWeight: 700, fontSize: 16, padding: "0 12px" }, value: b.part, onChange: function (e) { const v = e.target.value; if (v === "__new__") { const nv = window.prompt("新しいパーツ名を入力"); if (nv && nv.trim()) patchBlock(b.id, { part: nv.trim() }); } else { patchBlock(b.id, { part: v }); } } },
            React.createElement("option", { value: "" }, "—"),
            (function () { let list = (props.partList || KOTEI_PARTS).concat(props.extraParts || []); if (b.part && list.indexOf(b.part) < 0) list = list.concat([b.part]); return list; })().map(function (p) { return React.createElement("option", { key: p, value: p }, p); }),
            React.createElement("option", { value: "__new__" }, "＋ 新しいパーツ…")
          )
        ),
        React.createElement("div", { className: "kstepAct" },
          React.createElement("div", { className: "kfld" }, "作業内容"),
          React.createElement("div", { style: { display: "flex", gap: 8, alignItems: "flex-start" } },
            React.createElement("textarea", { className: "kact", style: { flex: 1, minHeight: 46, border: "1px solid var(--line)", borderRadius: 12, background: "var(--paper)", padding: "12px 14px", fontSize: 16, color: "var(--ink)", resize: "vertical", lineHeight: 1.5, fontFamily: "inherit", boxSizing: "border-box" }, placeholder: b.hint || "手打ち / 下の定型句 / 音声", value: b.act, onFocus: function () { lastFocusRef.current = b.id; setActiveSugg(b.id); }, onBlur: function () { learn(b.act); setTimeout(function () { setActiveSugg(function (s) { return s === b.id ? null : s; }); }, 200); }, onChange: function (e) { patchBlock(b.id, { act: e.target.value }); } }),
            React.createElement("button", { style: { width: 46, height: 46, border: "1px solid " + (recId === b.id ? "var(--aka)" : "var(--line)"), borderRadius: 12, background: recId === b.id ? "var(--aka)" : "#fff", color: recId === b.id ? "#fff" : "var(--iquta)", fontSize: 11, fontWeight: 600, flex: "none", letterSpacing: ".04em" }, onClick: function () { startVoice(b.id); } }, recId === b.id ? "録音中" : "音声")
          ),
          activeSugg === b.id && React.createElement("div", { style: { marginTop: 6 } },
            React.createElement("div", { style: { display: "flex", gap: 5, marginBottom: 6, flexWrap: "wrap" } },
              cats.map(function (c) {
                return React.createElement("button", { key: c, style: { border: "1px solid " + (suggCat === c ? K_PART : K_LINE), background: suggCat === c ? K_PART : "#fff", color: suggCat === c ? "#fff" : "#555", borderRadius: 12, padding: "4px 12px", fontSize: 12, fontWeight: 700 }, onMouseDown: function (e) { e.preventDefault(); setSuggCat(c); } }, c);
              })
            ),
            tokenList.length > 0 && React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 5 } },
              tokenList.map(function (p) {
                return React.createElement("button", { key: p, style: { border: "1px solid var(--line)", background: "var(--iquta-bg)", color: "var(--iquta)", borderRadius: 14, padding: "5px 10px", fontSize: 12 }, onMouseDown: function (e) { e.preventDefault(); const v = b.act || ""; let nv; if (v === "" || /[\s、・\n]$/.test(v)) { nv = v + p; } else { const tk = lastKoteiToken(v); nv = v.slice(0, v.length - tk.length) + p; } patchBlock(b.id, { act: nv }); } }, p);
              })
            )
          )
        ),
        React.createElement("div", { className: "kstepTime" },
          React.createElement("div", { className: "kfld" }, "TIME"),
          React.createElement("input", { className: "ktime", style: { width: "100%", height: 46, border: "1px solid var(--line)", borderRadius: 12, background: "var(--paper)", textAlign: "center", fontSize: 18, color: "var(--iquta)", fontWeight: 700, boxSizing: "border-box", fontVariantNumeric: "tabular-nums", letterSpacing: ".03em" }, inputMode: "numeric", placeholder: "—", value: b.time, onFocus: function () { lastFocusRef.current = b.id; }, onChange: function (e) { patchBlock(b.id, { time: e.target.value }); }, onBlur: function () { const s = parseKoteiTime(b.time); if (s) patchBlock(b.id, { time: fmtKoteiTime(s) }); } })
        )
      ),
      React.createElement("div", { className: "kstepPad", style: { marginTop: 10, paddingLeft: 36 } },
        React.createElement("input", { style: { width: "100%", height: 40, border: "1px solid #f0dbdb", borderRadius: 10, padding: "0 12px", fontSize: 16, color: "var(--aka)", background: "#fdf6f6", boxSizing: "border-box" }, placeholder: "注意点（赤）", value: b.note, onFocus: function () { lastFocusRef.current = b.id; }, onChange: function (e) { patchBlock(b.id, { note: e.target.value }); } })
      ),
      b.part && React.createElement("div", { className: "kstepPad", style: { marginTop: 8, paddingLeft: 36 } },
        React.createElement("input", { style: { width: "100%", height: 38, border: "1px solid var(--line)", borderRadius: 10, padding: "0 12px", fontSize: 16, color: "var(--soft)", background: "#fff", boxSizing: "border-box" }, placeholder: "パーツのメモ（印刷でパーツ名の横に出ます）", value: b.gmemo || "", onChange: function (e) { patchBlock(b.id, { gmemo: e.target.value }); } })
      ),
      insertRow(b.id),
      moveButtons(b.id)
    );
  }

  function renderSketch(b) {
    const s = sz[b.size || "s"];
    return React.createElement("div", { key: b.id, style: { position: "relative", borderBottom: "1px solid " + K_LINE, padding: "10px 0 12px" } },
      React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 6 } },
        React.createElement("span", { style: { fontSize: 10, color: "#999" } }, "図・写真"),
        React.createElement("div", { style: { display: "flex", gap: 4 } },
          ["s", "m", "l"].map(function (k) { return React.createElement("button", { key: k, style: Object.assign({ border: "1px solid " + K_LINE, background: b.size === k ? K_PART : "#fff", color: b.size === k ? "#fff" : "#555", borderRadius: 6, padding: "4px 9px", fontSize: 12 }), onClick: function () { patchBlock(b.id, { size: k }); } }, k === "s" ? "小" : k === "m" ? "中" : "大"); })
        )
      ),
      React.createElement("div", { style: { width: s.w, height: s.h, border: "1px solid " + K_LINE, borderRadius: 8, overflow: "hidden", background: "#fff", cursor: "pointer", position: "relative", display: "flex", alignItems: "center", justifyContent: "center", color: "#aaa", fontSize: 13 }, onClick: function () { setModalId(b.id); } },
        (function () { const src = b.imgId ? imgData[b.imgId] : b.img; if (src) return React.createElement("img", { src: src, style: { width: "100%", height: "100%", objectFit: "contain" } }); if (b.imgId) return "読み込み中…"; return "タップして描く / 写真"; })(),
        React.createElement("span", { style: { position: "absolute", right: 6, bottom: 5, background: "rgba(30,90,215,.88)", color: "#fff", fontSize: 10, padding: "2px 7px", borderRadius: 10 } }, "編集")
      ),
      React.createElement("input", { style: { width: "100%", border: "none", borderBottom: "1px solid " + K_LINE, background: "transparent", padding: "6px 2px", fontSize: 16, color: "#555", marginTop: 8, boxSizing: "border-box" }, placeholder: "図の説明（任意）", value: b.caption, onChange: function (e) { patchBlock(b.id, { caption: e.target.value }); } }),
      insertRow(b.id),
      moveButtons(b.id)
    );
  }

  function moveButtons(id) {
    return React.createElement("div", { style: { position: "absolute", top: 8, right: 0, display: "flex", gap: 4 } },
      React.createElement("button", { style: mvBtn, onClick: function () { move(id, -1); } }, "↑"),
      React.createElement("button", { style: mvBtn, onClick: function () { move(id, 1); } }, "↓"),
      React.createElement("button", { style: Object.assign({}, mvBtn, { color: K_NOTE }), onClick: function () { del(id); } }, "✕")
    );
  }
  const mvBtn = { width: 30, height: 30, border: "1px solid var(--line)", background: "#fff", borderRadius: 8, fontSize: 13, color: "var(--faint)" };

  // パーツ（くくり）見出しの▲▼ボタン。iPadで押しやすいよう44px以上のタップ領域。
  const kPartMvBtn = { width: 44, height: 44, border: "1px solid var(--iquta)", background: "#fff", color: "var(--iquta)", borderRadius: 10, fontSize: 16, fontWeight: 700, lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center", flex: "none", cursor: "pointer" };
  // 先頭/末尾は非表示にせずグレーアウト（ボタン位置が動くと誤タップを生むため）。
  const kPartMvBtnOff = Object.assign({}, kPartMvBtn, { border: "1px solid var(--line)", background: "var(--paper)", color: "var(--faint)", cursor: "default" });
  // パーツの見出し行。品名を左に、右端に▲▼を置き、くくりごと上下に入れ替える。
  function renderPartHead(grp, gi, total) {
    const first = gi === 0, last = gi === total - 1;
    return React.createElement("div", { id: "kpart-head-" + gi, className: "kPartHead", style: { display: "flex", alignItems: "center", gap: 8, margin: "20px 0 2px", padding: "8px 8px 8px 12px", background: "var(--iquta-bg)", border: "1px solid var(--line)", borderRadius: 10 } },
      React.createElement("span", { style: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, color: "var(--iquta)", letterSpacing: ".05em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, grp.part || "パーツ未設定"),
      React.createElement("button", { style: first ? kPartMvBtnOff : kPartMvBtn, disabled: first, "aria-label": "このパーツを上へ移動", title: "このパーツを上へ", onClick: first ? undefined : function () { movePart(gi, -1); } }, "▲"),
      React.createElement("button", { style: last ? kPartMvBtnOff : kPartMvBtn, disabled: last, "aria-label": "このパーツを下へ移動", title: "このパーツを下へ", onClick: last ? undefined : function () { movePart(gi, 1); } }, "▼")
    );
  }

  function renderSummary() {
    const tot = summary.tot, map = summary.map;
    const rows = Object.keys(map).map(function (p) { const o = map[p]; const pct = tot ? Math.round(o.s / tot * 100) : 0; return { p: p, n: o.n, s: o.s, pct: pct }; });
    return React.createElement("div", { style: { background: "#fff", borderRadius: 12, padding: 16, marginTop: 20, border: "1px solid var(--line)" } },
      React.createElement("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 } },
        React.createElement("span", { style: { fontSize: 12, fontWeight: 600, letterSpacing: ".2em", color: "var(--iquta)" } }, "集計"),
        React.createElement("span", { style: { fontSize: 13, color: "var(--soft)" } }, "1着 総工数 ", React.createElement("b", { style: { fontSize: 20, color: "var(--iquta)", fontVariantNumeric: "tabular-nums" } }, fmtKoteiTime(tot)))
      ),
      React.createElement("div", { style: { display: "flex", alignItems: "center", gap: 8, marginBottom: 8, fontSize: 13 } },
        React.createElement("span", null, "1日実働"),
        React.createElement("input", { style: { width: 70, border: "1px solid " + K_LINE, borderRadius: 6, padding: 6, textAlign: "center", color: K_TIME, fontWeight: 700, fontSize: 16 }, type: "number", value: workMin, onChange: function (e) { setWorkMin(parseInt(e.target.value, 10) || 0); } }),
        React.createElement("span", { style: { color: "#999" } }, "分")
      ),
      [3, 4, 5].map(function (ppl) { const per = tot / 60 / ppl; const day = per ? workMin / per : 0; return React.createElement("div", { key: ppl, style: { display: "flex", gap: 12, padding: "6px 0", borderBottom: "1px solid #eee", fontSize: 13 } }, React.createElement("b", null, ppl + "人"), React.createElement("span", null, "1着 ", React.createElement("b", { style: { color: K_TIME } }, per.toFixed(1) + "分")), React.createElement("span", null, "1日 ", React.createElement("b", { style: { color: K_TIME } }, day.toFixed(1) + "着"))); }),
      React.createElement("table", { style: { width: "100%", borderCollapse: "collapse", fontSize: 13, marginTop: 8 } },
        React.createElement("thead", null, React.createElement("tr", null,
          React.createElement("th", { style: thKotei }, "パーツ"), React.createElement("th", { style: thKotei }, "工程"), React.createElement("th", { style: thKotei }, "合計"), React.createElement("th", { style: thKotei }, "比")
        )),
        React.createElement("tbody", null, rows.map(function (r) {
          return React.createElement("tr", { key: r.p },
            React.createElement("td", { style: Object.assign({}, tdKotei, { textAlign: "left", fontWeight: 700, color: K_PART }) }, r.p),
            React.createElement("td", { style: tdKotei }, r.n),
            React.createElement("td", { style: tdKotei }, fmtKoteiTime(r.s)),
            React.createElement("td", { style: tdKotei }, r.pct + "%")
          );
        }))
      )
    );
  }
  const thKotei = { border: "1px solid var(--line)", padding: "6px 8px", background: "var(--iquta-bg)", color: "var(--iquta)", textAlign: "center" };
  const tdKotei = { border: "1px solid var(--line)", padding: "6px 8px", textAlign: "center" };

  function renderModal() {
    const penBtn = function (c, label) { return React.createElement("button", { style: { width: 30, height: 30, borderRadius: "50%", border: "2px solid #fff", boxShadow: "0 0 0 1px " + K_LINE + (((tool === "ink" && c === K_INK) || (tool === "time" && c === K_TIME) || (tool === "note" && c === K_NOTE)) ? ",0 0 0 3px " + K_PART : ""), background: c, padding: 0 }, onClick: function () { pickTool(c === K_TIME ? "time" : c === K_NOTE ? "note" : "ink"); }, title: label }); };
    return React.createElement("div", { style: { position: "fixed", inset: 0, zIndex: 100, background: "rgba(20,20,20,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 12 } },
      React.createElement("div", { style: { background: "#fff", borderRadius: 12, width: "100%", maxWidth: 760, padding: 12 } },
        photoAdj
          // 写真調整モード：位置決め専用のツールバーに切替（決定するまで描画・保存はできない）
          ? React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 8 } },
            React.createElement("span", { style: { fontSize: 12, color: "#555", fontWeight: 700 } }, "📷 ドラッグで移動"),
            React.createElement("button", { style: mTool, onClick: function () { photoZoom(1.15); } }, "＋拡大"),
            React.createElement("button", { style: mTool, onClick: function () { photoZoom(0.87); } }, "－縮小"),
            React.createElement("button", { style: mTool, onClick: photoRotate }, "⟳ 回転"),
            React.createElement("button", { style: { marginLeft: "auto", border: "1px solid " + K_LINE, background: "#fff", color: "#555", borderRadius: 8, padding: "9px 14px" }, onClick: photoCancel }, "やめる"),
            React.createElement("button", { style: { border: "1px solid " + K_PART, background: K_PART, color: "#fff", borderRadius: 8, padding: "9px 14px", fontWeight: 700 }, onClick: photoDone }, "✓ 写真を決定")
          )
          : React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 8 } },
            penBtn(K_INK, "黒"), penBtn(K_TIME, "青"), penBtn(K_NOTE, "赤"),
            React.createElement("button", { style: Object.assign({}, mTool, tool === "erase" ? mToolOn : {}), onClick: function () { pickTool("erase"); } }, "消しゴム"),
            React.createElement("label", { style: mTool }, "写真", React.createElement("input", { type: "file", accept: "image/*", capture: "environment", style: { display: "none" }, onChange: onPhoto })),
            React.createElement("button", { style: mTool, onClick: clearCanvas }, "全消去"),
            React.createElement("button", { style: Object.assign({}, mTool, draw.current.penOnly ? mToolOn : {}), onClick: togglePalm }, draw.current.penOnly ? "✏️ペンのみ" : "✋指もOK"),
            React.createElement("button", { style: { marginLeft: "auto", border: "1px solid " + K_LINE, background: "#fff", color: "#555", borderRadius: 8, padding: "9px 14px" }, onClick: function () { if (!uploading) setModalId(null); } }, "閉じる"),
            React.createElement("button", { style: { border: "1px solid " + K_PART, background: uploading ? "#888" : K_PART, color: "#fff", borderRadius: 8, padding: "9px 14px", fontWeight: 700 }, onClick: function () { if (!uploading) doneModal(); } }, uploading ? "保存中…" : "完了")
          ),
        React.createElement("div", { style: { border: "1px solid " + K_LINE, borderRadius: 8, overflow: "hidden", background: "#fff" } },
          React.createElement("canvas", { ref: canvasRef, style: { display: "block", width: "100%", height: "62vh", touchAction: "none" }, onPointerDown: pDown, onPointerMove: pMove, onPointerUp: pUp, onPointerLeave: pUp })
        )
      )
    );
  }
  const mTool = { border: "1px solid " + K_LINE, background: "#fff", borderRadius: 8, padding: "9px 12px", fontSize: 14, color: "#333", display: "inline-flex", alignItems: "center", gap: 5 };
  const mToolOn = { background: K_PART, color: "#fff", borderColor: K_PART };
  const kMetaK = { fontSize: 9, color: "var(--faint)", letterSpacing: ".18em", marginBottom: 4, fontWeight: 600 };

  return React.createElement(Shell, null,
    // 工程行のレスポンシブ切替（件1）。インラインstyleではメディアクエリが書けないためhere。
    // 430px以下: 作業内容を全幅1行目に、パーツ・時間を2行目で横2分割。移動ボタン(絶対配置)とは
    // margin-topで重なりを回避。431px以上は既定値＝従来の3列（108px|1fr|78px・右余白76px）のまま。
    // 工程行のレイアウト（iqutaモック準拠）。PC: 番号24|PART92|作業内容1fr|TIME62。
    // 430px以下: 番号＋作業内容が上段、下段にPART(1fr)＋TIME(82px)（時間欄が画面内に収まる改修を維持）。
    React.createElement("style", null,
      ".kstepGrid{display:grid;grid-template-columns:24px 92px 1fr 62px;grid-template-areas:'no part act time';gap:12px;padding-right:76px;align-items:start}" +
      ".kstepNo{grid-area:no;font-size:12px;color:var(--faint);font-weight:600;line-height:46px;text-align:center;font-variant-numeric:tabular-nums}" +
      ".kstepPart{grid-area:part}.kstepAct{grid-area:act}.kstepTime{grid-area:time}" +
      ".kfld{font-size:9px;color:var(--iquta);opacity:.55;letter-spacing:.16em;margin-bottom:6px;font-weight:600}" +
      ".kact:focus,.ktime:focus{outline:none;border-color:var(--iquta);background:#fff}" +
      ".kstepPad{padding-right:76px}" +
      "@media (max-width:430px){" +
      ".kstepGrid{grid-template-columns:24px 1fr 82px;grid-template-areas:'no act act' 'sp part time';row-gap:10px;padding-right:0;margin-top:34px}" +
      ".kstepPart .kfld,.kstepTime .kfld{display:none}" +
      ".kstepPad{padding-right:0}" +
      "}"
    ),
    // ヘッダー常設の保存/印刷は最下部のボタンと同じ関数（handleSave/doPrint）を呼ぶ（入口2つ・処理1つ）
    React.createElement(Header, { sub: "工程分析表", back: props.back, dirty: isDirty, actions: [
      { label: uploading ? "…" : "印刷", onClick: function () { if (!uploading) doPrint(); } },
      { label: "保存", onClick: handleSaveStay, primary: true },
    ] }),
    React.createElement(Body, null,
      // ── topbar（iqutaモック準拠）：品番=青24px、サブ情報、TOTAL/1日目標/工程数のメタ行 ──
      React.createElement("div", { style: { borderBottom: "1px solid var(--line)", padding: "4px 4px 18px", marginBottom: 4 } },
        React.createElement("div", { style: { display: "flex", gap: 14, alignItems: "flex-start" } },
          React.createElement("div", { style: { flex: 1, minWidth: 0 } },
            React.createElement("div", { style: { fontSize: 24, fontWeight: 400, color: "var(--iquta)", letterSpacing: ".01em" } }, part.partNo),
            (part.partName || props.brandName) && React.createElement("div", { style: { fontSize: 12, color: "var(--soft)", marginTop: 5, letterSpacing: ".03em" } }, [part.partName, props.brandName].filter(Boolean).join(" · ")),
            React.createElement("div", { style: { display: "flex", gap: 24, marginTop: 18, flexWrap: "wrap", alignItems: "flex-end" } },
              React.createElement("div", null, React.createElement("div", { style: kMetaK }, "TOTAL"), React.createElement("div", { style: { fontSize: 20, fontWeight: 700, color: "var(--iquta)", fontVariantNumeric: "tabular-nums", letterSpacing: ".01em" } }, fmtKoteiTime(summary.tot))),
              React.createElement("div", null, React.createElement("div", { style: kMetaK }, "1日目標"), React.createElement("input", { style: { width: 64, border: "1px solid var(--line)", borderRadius: 8, padding: "6px 8px", fontSize: 16, fontWeight: 700, textAlign: "center", color: "var(--ink)", background: "var(--paper)" }, placeholder: "15", value: targetPerDay, onChange: function (e) { setTargetPerDay(e.target.value); } })),
              React.createElement("div", null, React.createElement("div", { style: kMetaK }, "工程数"), React.createElement("div", { style: { fontSize: 18, fontWeight: 700, color: "var(--ink)", fontVariantNumeric: "tabular-nums" } }, blocks.filter(function (b) { return b.type === "step"; }).length)),
              React.createElement("div", null, React.createElement("div", { style: kMetaK }, "運針(3c間)"), React.createElement("input", { style: { width: 80, border: "1px solid var(--line)", borderRadius: 8, padding: "6px 8px", fontSize: 16, background: "var(--paper)", color: "var(--ink)" }, placeholder: "12針", value: unten, onChange: function (e) { setUnten(e.target.value); } })),
              React.createElement("div", null, React.createElement("div", { style: kMetaK }, "糸番手"), React.createElement("input", { style: { width: 80, border: "1px solid var(--line)", borderRadius: 8, padding: "6px 8px", fontSize: 16, background: "var(--paper)", color: "var(--ink)" }, placeholder: "#50", value: thread, onChange: function (e) { setThread(e.target.value); } }))
            )
          ),
          React.createElement("button", { style: { flex: "none", width: 84, height: 110, border: "1px dashed var(--line)", borderRadius: 10, background: designImgId && imgData[designImgId] ? "#fff" : "var(--paper)", padding: 0, cursor: "pointer", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", position: "relative" }, onClick: function () { setDesignOpen(true); } },
            (designImgId && imgData[designImgId])
              ? React.createElement("img", { src: imgData[designImgId], style: { width: "100%", height: "100%", objectFit: "cover" } })
              : React.createElement("div", { style: { fontSize: 11, color: "var(--faint)", textAlign: "center", lineHeight: 1.5 } }, "＋\nデザイン画"),
            React.createElement("span", { style: { position: "absolute", right: 4, bottom: 4, background: "rgba(30,90,215,.88)", color: "#fff", fontSize: 9, padding: "1px 6px", borderRadius: 8 } }, designImgId ? "変更" : "追加")
          )
        ),
        React.createElement("div", { style: { display: "flex", gap: 14, flexWrap: "wrap", alignItems: "flex-start", marginTop: 16 } },
          React.createElement("div", { style: { flex: "1 1 auto", minWidth: 0 } }, renderQtyTable()),
          React.createElement("div", { style: { flex: "1 1 200px", minWidth: 180 } },
            React.createElement("div", { style: kMetaK }, "全体の注意事項"),
            React.createElement("textarea", { style: { width: "100%", minHeight: 96, border: "1px solid #f0dbdb", borderRadius: 10, padding: 10, fontSize: 16, resize: "vertical", fontFamily: "inherit", boxSizing: "border-box", lineHeight: 1.5, fontWeight: 700, color: "var(--aka)", background: "#fdf6f6" }, placeholder: "全体への注意点・申し送りなど", value: headNote, onChange: function (e) { setHeadNote(e.target.value); } })
          )
        )
      ),
      React.createElement("div", { style: { display: "flex", alignItems: "baseline", justifyContent: "space-between", padding: "16px 6px 10px" } },
        React.createElement("div", { style: { fontSize: 12, letterSpacing: ".2em", color: "var(--iquta)", fontWeight: 600 } }, "工程を組む"),
        React.createElement("div", { style: { fontSize: 11, color: "var(--faint)", letterSpacing: ".04em" } }, blocks.filter(function (b) { return b.type === "step"; }).length + " 工程")
      ),
      React.createElement("div", { style: { padding: "0 2px" } },
        koteiPartGroups(blocks).map(function (grp, gi, arr) {
          return React.createElement("div", { key: "kg-" + blocks[grp.start].id },
            renderPartHead(grp, gi, arr.length),
            blocks.slice(grp.start, grp.end).map(function (b) { return b.type === "step" ? renderStep(b) : renderSketch(b); })
          );
        })
      ),
      // 追加ボタンは各行に付けたため末尾の行は撤去（重複排除）。
      // ただしブロック0個の白紙状態だけは行が無く追加できないので、その時のみ残す。
      blocks.length === 0 && React.createElement("div", { style: { display: "flex", gap: 10, marginTop: 12 } },
        React.createElement("button", { style: addBtn, onClick: function () { addStep(); } }, "＋ 工程を追加"),
        React.createElement("button", { style: addBtn, onClick: function () { addSketch(); } }, "＋ 図・写真")
      ),
      renderSummary(),
      React.createElement("button", { style: { width: "100%", background: "var(--iquta)", color: "#fff", border: "none", borderRadius: 12, padding: 14, fontSize: 15, fontWeight: 700, marginTop: 18 }, onClick: handleSave }, "保存して閉じる"),
      React.createElement("button", { style: { width: "100%", background: "#fff", color: "var(--iquta)", border: "1px solid var(--line)", borderRadius: 12, padding: 13, fontSize: 14, fontWeight: 700, marginTop: 8 }, onClick: function () { if (!uploading) doPrint(); } }, uploading ? "図を準備中…" : "A4印刷 / PDF保存"),
      (sheet && sheet.id) && React.createElement("button", { style: { width: "100%", background: "none", color: "var(--aka)", border: "none", borderRadius: 12, padding: 12, fontSize: 13, fontWeight: 700, marginTop: 8 }, onClick: function () { if (window.confirm("この工程表を削除しますか？")) { props.onDelete(sheet.id); props.back(); } } }, "削除する")
    ),
    modalId != null && renderModal(),
    designOpen && renderDesignModal(),
    React.createElement(props.SI)
  );
}
const addBtn = { flex: 1, border: "1px solid var(--line)", background: "#fff", color: "var(--iquta)", borderRadius: 12, padding: 14, fontSize: 14, fontWeight: 600 };
