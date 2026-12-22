# 完成枚数の訂正：GAS の変更記録（2026-12-22）

対象：スプレッドシート「作業報告」に付いている Apps Script「作業実績管理」（コード.gs）
デプロイ：既存のデプロイを **バージョン 31** に更新（URL・デプロイ ID は変更なし）。変更前はバージョン 30。

## 変更理由

完成枚数（`qtyRecords`）の訂正・削除を、既存の `upsertItem` / `deleteItem` で行うため。
変更前は許可一覧に `qtyRecords` が無く、`{"status":"error","message":"invalid list: qtyRecords"}` が返っていた。

## 変更内容（2か所・同じ1行）

`upsertItem` と `deleteItem` の中の許可一覧に `qtyRecords: true` を足した。

```javascript
// 変更前
const allowed = { members: true, vendors: true, brands: true, saidanReports: true, koteiSheets: true, koteiRecords: true };
// 変更後
const allowed = { members: true, vendors: true, brands: true, saidanReports: true, koteiSheets: true, koteiRecords: true, qtyRecords: true };
```

## 影響範囲

- 完成枚数の上書きと削除ができるようになる。それ以外の動きは変わらない。
- 既存の追記（`addQtyRecord`）は変更なし。保存の形（`data.qtyRecords` の配列）も変更なし。

## 元に戻す方法

Apps Script の「デプロイ」→「デプロイを管理」→ 鉛筆 → バージョンを「バージョン 30」に戻して「デプロイ」。
