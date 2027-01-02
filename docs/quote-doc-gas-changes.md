# 見積書の発行：GAS の変更記録（2027-01-02）

対象：スプレッドシート「作業報告」に付いている Apps Script「作業実績管理」（コード.gs）
デプロイ：既存のデプロイを新しいバージョンに更新する（URL・デプロイ ID は変更しない）。

- 変更前：バージョン 31（想定。「デプロイを管理」画面で確認して記入）＿＿＿＿
- 変更後：（記入）＿＿＿＿

## 変更理由

発行した見積書（`quoteDocs`）を、既存の `upsertItem` / `deleteItem` で保存・削除するため。
許可一覧に無い一覧名は `{"status":"error","message":"invalid list: quoteDocs"}` が返る。

## 変更内容（2か所・同じ1行）

`upsertItem` と `deleteItem` の中の許可一覧の `qtyRecords: true` の後ろに `quoteDocs: true` を足す。

```javascript
// 変更前
const allowed = { members: true, vendors: true, brands: true, saidanReports: true, koteiSheets: true, koteiRecords: true, qtyRecords: true };
// 変更後
const allowed = { members: true, vendors: true, brands: true, saidanReports: true, koteiSheets: true, koteiRecords: true, qtyRecords: true, quoteDocs: true };
```

## 影響範囲

- `quoteDocs` の保存・上書き・削除ができるようになる。ほかの一覧の動きは変わらない。
- 既存の保存データは変更しない。

## 元に戻す方法

Apps Script の「デプロイ」→「デプロイを管理」→ 鉛筆 → バージョンを変更前の番号に戻して「デプロイ」。
戻すと見積書の発行と取り消しは保存エラーになる（フロントも戻す場合は main を変更前のコミットに戻す）。

## デプロイ順序

GAS が先、フロントが後。変更前に、スプレッドシートのコピー（バックアップ）を作っておく。

## デプロイ後の確認手順

捨てレコードで確かめる。アプリを開いたブラウザの開発者ツールのコンソールに貼って実行する（スクリプトはコミットしない）。
`GAS_URL` はアプリの `sewing-tracker.jsx` の先頭付近にある値。

```javascript
const GAS_URL = "（sewing-tracker.jsx の GAS_URL を貼る）";
const post = (body) => fetch(GAS_URL, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body) }).then((r) => r.json());
const find = async () => ((await (await fetch(GAS_URL)).json()).quoteDocs || []).filter((q) => q.id === "quotedoctest1");

// 1. 保存する
console.log(await post({ action: "upsertItem", list: "quoteDocs", item: { id: "quotedoctest1", no: "__test__" } }));
// 2. 読み込みで1件だけあることを確認
console.log(await find());
// 3. 同じ id で no を変えて上書き → 1件のままで値が変わっていることを確認
console.log(await post({ action: "upsertItem", list: "quoteDocs", item: { id: "quotedoctest1", no: "__test2__" } }));
console.log(await find());
// 4. 消して、無いことを確認（[] になる）
console.log(await post({ action: "deleteItem", list: "quoteDocs", itemId: "quotedoctest1" }));
console.log(await find());
```
