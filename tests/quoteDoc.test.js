// 見積書の発行（番号・期限・品番の選び方・単価の写し・紙面の HTML）の単体テスト。
// tests/massQuote.test.js と同じく、sewing-tracker.jsx から関数ソースを抽出して Node で実行する。
// 実行: node tests/quoteDoc.test.js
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
const ds = src.indexOf("const QUOTE_DEFAULTS");
if (ds < 0) throw new Error("QUOTE_DEFAULTS が見つかりません");
const defaults = src.slice(ds, src.indexOf("\n};", ds) + 3);
const consts = (src.match(/^const (LOT|MARKUP)_[A-Z_]+ = .*;.*$/gm) || []).join("\n") + "\n" +
  (src.match(/^const QUOTE_DOC_TIERS = .*$/m) || [""])[0];
const names = ["ymdLocal", "addMonthsStr", "lotStepOf", "lotMulOf", "lotStepLabel", "lotTableRows", "isLotStepPct", "lotStepPctOf", "isMarkupPct", "roundUp10", "quoteInputOf", "calcMassQuote", "lotPriceTable", "quoteSettingsOf", "quoteSettingsFor", "massPartNoOf", "isLegacyLotQuote", "escHtml", "quoteDocTierRows", "quoteDocSettingsOk", "quoteDocCandidates", "quoteDocRowOf", "nextQuoteDocNo", "compareQuoteDocNo", "quoteDocSameContent", "quoteDocDateText", "quoteDocHtml"];
const api = new Function(defaults + "\n" + consts + "\n" + names.map(extractFn).join("\n") +
  "\nreturn { QUOTE_DOC_TIERS, " + names.join(", ") + " };")();

// 1) n か月後（同じ日が無い月は月末）
[["2027-01-05", "2027-02-05"], ["2027-01-31", "2027-02-28"], ["2028-01-31", "2028-02-29"], ["2027-12-15", "2028-01-15"], ["2027-03-31", "2027-04-30"], ["", ""]]
  .forEach(([from, to]) => assert.strictEqual(api.addMonthsStr(from, 1), to, from));

// 2) 番号の採番
const nos = (...list) => list.map((no) => ({ no }));
assert.strictEqual(api.nextQuoteDocNo([], "2027-01-05"), "2027-001");
assert.strictEqual(api.nextQuoteDocNo(undefined, "2027-01-05"), "2027-001");
assert.strictEqual(api.nextQuoteDocNo(nos("2027-001", "2027-002"), "2027-01-05"), "2027-003");
assert.strictEqual(api.nextQuoteDocNo([{ no: "2027-001", voided: true }], "2027-01-05"), "2027-002");
assert.strictEqual(api.nextQuoteDocNo(nos("2027-009"), "2027-01-05"), "2027-010");
assert.strictEqual(api.nextQuoteDocNo(nos("2027-999"), "2027-01-05"), "2027-1000");
assert.strictEqual(api.nextQuoteDocNo(nos("2027-005"), "2026-12-01"), "2026-001");
assert.strictEqual(api.nextQuoteDocNo(nos("2027-002", "", "abc", "2027-x", undefined).concat([null]), "2027-01-05"), "2027-003");
assert.deepStrictEqual(nos("2026-009", "2027-999", "2027-1000", "2027-002").sort(api.compareQuoteDocNo).map((q) => q.no),
  ["2027-1000", "2027-999", "2027-002", "2026-009"]);

// 3) 段の名前と単価表の行の対応
assert.deepStrictEqual(api.quoteDocTierRows().map((t) => [t.key, t.label]),
  [["sample", "10枚以下"], ["s3", "11〜30枚"], ["s2", "31〜60枚"], ["s1", "61〜99枚"], ["s0", "100枚以上"]]);

// 4) 載せる品番の候補
const okQuote = { sewMin: 30, settings: api.quoteSettingsOf({}) };
const parts = [
  { id: "a", kind: "sample", brandId: "b1", createdAt: "2027-01-01", massQuote: okQuote },
  { id: "b", kind: "sample", brandId: "b1", createdAt: "2027-01-03" },
  { id: "c", kind: "sample", brandId: "b1", createdAt: "2027-01-02", massQuote: { sewMin: 30, settings: { yenPerMin: 65 } } },
  { id: "d", brandId: "b1", createdAt: "2027-01-04", massQuote: okQuote },
  { id: "e", kind: "sample", brandId: "b2", createdAt: "2027-01-05", massQuote: okQuote },
  { id: "f", kind: "sample", brandId: "", createdAt: "2027-01-06", massQuote: okQuote },
];
const cands = api.quoteDocCandidates(parts, "b1");
assert.deepStrictEqual(cands.map((c) => [c.part.id, c.ok, c.reason]), [
  ["b", false, "見積もりがありません"],
  ["c", false, "以前の方式の見積もりです。枚数を入れ直して計算し直してください"],
  ["a", true, ""],
]);
assert.deepStrictEqual(api.quoteDocCandidates(parts, null).map((c) => c.part.id), ["f"]);

// 5) 単価の写しが、編集画面の単価表と一致する
const data = {};
function check(qf, samplePrice) {
  const settings = api.quoteSettingsFor(api.quoteSettingsOf(data), api.lotStepPctOf(qf));
  const input = api.quoteInputOf(qf, samplePrice);
  const table = api.lotPriceTable(input, settings);
  // 保存形（samplePrice は10枚以下のときだけ入るので、ここでは入れない）
  const mq = Object.assign({}, input, { samplePrice: 0, settings });
  const part = { id: "p1", partNo: "S-1", partName: "スカート", unitPrice: Number(samplePrice), massQuote: mq };
  const row = api.quoteDocRowOf(part);
  assert.deepStrictEqual(api.QUOTE_DOC_TIERS.map((k) => row.prices[k]), table.map((r) => r.unitPrice));
  return { part, row };
}
const form = { sewMin: "30", secondaryYen: "500", secondaryNote: " ボタン付け含む ", lotQty: "50", patternCutYen: "300" };
const base = check(form, "12000");
assert.strictEqual(base.row.prices.sample, 12000);
assert.strictEqual(base.row.note, "ボタン付け含む");
assert.strictEqual(check(form, "0").row.prices.sample, null);
const over = check(Object.assign({}, form, { lotStepPct: "40" }), "12000");
assert.notStrictEqual(over.row.prices.s3, base.row.prices.s3);
// 全体設定を変えても、保存済みの見積もりから作る行は変わらない
data.mqSettings = { quote: { yenPerMin: 100, markupPct: 50 } };
assert.deepStrictEqual(api.quoteDocRowOf(base.part), base.row);
assert.strictEqual(base.row.partNo, "S-1");
assert.strictEqual(api.quoteDocRowOf(Object.assign({}, base.part, { massPartNo: "M-9" })).partNo, "M-9");

// 6) 紙面の HTML
const doc = {
  no: "", toName: "<A&B>", honorific: "御中", tantousha: "", date: "2027-01-05", validUntil: "2027-02-05",
  tiers: ["sample", "s2", "s0"], notes: "1 < 2 &amp;\n二行目", issuer: { name: "社名" },
  rows: [{ partNo: "S-1", partName: "<b>", note: "", prices: { sample: null, s2: 4390, s0: 2810 } }],
};
const html = api.quoteDocHtml(doc);
assert.ok(html.startsWith("<!DOCTYPE html>"));
assert.ok(html.includes("&lt;A&amp;B&gt;　御中"));
assert.ok(html.includes("<div>1 &lt; 2 &amp;amp;</div><div>二行目</div>"));
assert.ok(html.includes("<td>&lt;b&gt;</td>"));
assert.ok(!html.includes("担当"));
assert.ok(html.includes("発行時に付きます"));
assert.ok(html.includes("2027年1月5日"));
assert.ok(html.includes("4,390円") && html.includes("別途お見積り"));
assert.ok(!html.includes("取消") && !html.includes("<script>"));
const thead = html.slice(html.indexOf("<thead>"), html.indexOf("</thead>"));
assert.strictEqual((thead.match(/<th /g) || []).length, 2 + 3);
const done = api.quoteDocHtml(Object.assign({}, doc, { no: "2027-001", voided: true, tantousha: "生田" }), { print: true });
assert.ok(done.includes("No. 2027-001") && done.includes("取消") && done.includes("担当　生田") && done.includes("window.print()"));

// 7) 保存の応答が失われたときの内容の照合
assert.ok(api.quoteDocSameContent(doc, JSON.parse(JSON.stringify(doc))));
assert.ok(!api.quoteDocSameContent(doc, Object.assign({}, doc, { toName: "別" })));


// 8) 係数が欠けた見積もり（途中の版で保存されたもの）は載せられない。0円で印刷されるのを防ぐ
const okSettings = { yenPerMin: 65, cutPct: 10, finishPct: 5, cutMinTotal: 35000, cutLowPct: 15, markupPct: 20, lotStepPct: 25 };
assert.strictEqual(api.quoteDocSettingsOk(okSettings), true);
assert.strictEqual(api.quoteDocSettingsOk(Object.assign({}, okSettings, { markupPct: undefined })), false);
assert.strictEqual(api.quoteDocSettingsOk(null), false);
const lacking = { id: "L", kind: "sample", brandId: "b1", createdAt: "2027-01-01", massQuote: { sewMin: 30, settings: { lotStepPct: 25 } } };
assert.strictEqual(api.quoteDocCandidates([lacking], "b1")[0].ok, false);
assert.ok(api.quoteDocCandidates([lacking], "b1")[0].reason.includes("係数"));

// 9) 一覧の並び：不正な番号（確認用の捨てレコードなど）が混ざっても崩れない。2027-1000 は 2027-999 より前
const sorted = [{ no: "2027-002" }, { no: "__test__" }, { no: "2027-1000" }, { no: "2026-005" }, { no: "2027-999" }].sort(api.compareQuoteDocNo).map((q) => q.no);
assert.deepStrictEqual(sorted, ["2027-1000", "2027-999", "2027-002", "2026-005", "__test__"]);

console.log("quoteDoc.test.js: OK");
