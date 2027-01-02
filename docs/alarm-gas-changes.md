# GAS変更手順: 途中アラームの確認の記録（alarmNotes）保存対応

対象: sewing-tracker 用 GAS スクリプト（スプレッドシート「作業報告」に付いている Apps Script「作業実績管理」コード.gs。GASエディタ上で管理。このリポジトリには含まれない）
作業者: 生田さん（GASエディタで手動適用 → 「デプロイを管理」から既存デプロイを編集して再デプロイ）
目的: 品番の途中アラーム（25%・50%・75%）で、リーダーが入力する「確認の記録」を新しい一覧 `alarmNotes` として保存できるようにする。

**下記の3箇所以外は一切変更しないこと。データ構造・既存アクション・フロント（sewing-tracker.jsx）には触らない。**

> 目標の時間あたり売上（`mqSettings.rateTargets`）は、`mqSettings` が丸ごと保存される既存の仕組みに乗るため、GAS の変更は要らない見込み。
> ただし、実際に保存して読み戻せることを「デプロイ前後の確認」で確かめること。

## 変更前に

- 下の手順にある「該当の行」が見つからない場合、または形が違う場合は、**作業を止めて知らせてください**（無理に似た場所へ足さない）。
- 変更の前に、GASエディタの「デプロイ」→「デプロイを管理」で、**いまのバージョン番号をメモしておく**（元に戻すときに使う）。

## 1. `upsertItem` と `deleteItem` の許可一覧に `alarmNotes: true` を足す（2か所・同じ1行）

`function upsertItem(` と `function deleteItem(` の中に、`const allowed = { ... }` という行がある。完成枚数の訂正のとき（`docs/qty-fix-gas-changes.md`）に `qtyRecords: true` を足したのと同じ行に、`alarmNotes: true` を足す。

```javascript
// 変更前
const allowed = { members: true, vendors: true, brands: true, saidanReports: true, koteiSheets: true, koteiRecords: true, qtyRecords: true };
// 変更後
const allowed = { members: true, vendors: true, brands: true, saidanReports: true, koteiSheets: true, koteiRecords: true, qtyRecords: true, alarmNotes: true };
```

- `upsertItem` の中と `deleteItem` の中、**両方**に同じ変更をする。
- 許可一覧の中身（`members: true, ...` の並び）が上と少し違っていても、**末尾に `, alarmNotes: true` を足すだけ**にする。ほかの項目は消さない。

## 2. `emptyData()` の戻り値に追加

`function emptyData()` の `return { ... }` の中に、`qtyRecords: []` の直後に1つ足す。

```javascript
// 変更前（抜粋）
  qtyRecords: [],
// 変更後（抜粋）
  qtyRecords: [],
  alarmNotes: [],
```

（直前の項目の末尾にカンマが必要な場合は付けること。`qtyRecords: []` が見つからない場合は、`koteiRecords: []` の直後でもよい）

## 3. `readData()` のデフォルト補完に1行追加

`function readData(` の中で、`if (!Array.isArray(data.qtyRecords)) data.qtyRecords = [];` のような行が並んでいるところに、1行足す。

```javascript
if (!Array.isArray(data.alarmNotes)) data.alarmNotes = [];
```

## `action === "save"` について（変更しない）

`doPost` の `action === "save"` の中に `alarmNotes` を受け取る行は**足さない**。
`alarmNotes` は完成枚数（`qtyRecords`）と同じく、`upsertItem` / `deleteItem` で1件ずつ保存する一覧で、アプリは `save` で `alarmNotes` を送り直すことを前提にしていない。

ただし、もし `action === "save"` の中が、受け取ったデータで**全体を丸ごと置き換える**形（`current = incoming` のような1行）になっていた場合は、`alarmNotes` が消える可能性があるので、**作業を止めて知らせてください**。

## データ構造

```
alarmNotes: [
  {
    id: "k3x9a2b",          // アプリが作る
    partId: "品番のid",
    level: 50,              // 25 | 50 | 75
    date: "2027-01-20",     // 入力した日
    flowOk: null,           // 25%のときだけ true/false（流れはできたか）
    stuckStep: "",          // 25%のときだけ（止まっている工程）
    progress: 6,            // 50%・75%のときだけ 0〜10（済んだ割合・割）
    onTime: null,           // 75%のときだけ true/false（納期に間に合いそうか）
    needHelp: false,        // 対策が必要（社長に相談する）
    memo: "",
    memberId: "入力した人のid",
    memberName: "入力した人の名前",
    hoursAt: 185,           // 入力時点の実際の作業時間
    expectedHours: 370.4    // 入力時点の想定する総作業時間
  }
]
```

同じ品番・同じ段階の記録は1件だけ（入れ直すと同じ `id` で上書きされる）。
個人情報（個人別の時給など）は入っていない。入力した人の名前は、作業記録（`records`）と同じ扱い。

## デプロイの手順（1手順ずつ）

1. GASエディタで上の1〜3を直し、**Ctrl+S（Macは⌘+S）で保存**する。
2. 右上の青い「**デプロイ**」ボタンを押す。
3. 出てきたメニューの「**デプロイを管理**」を押す。
4. いま使っているデプロイの右上にある「**鉛筆のマーク（編集）**」を押す。
5. 「バージョン」の欄を押して「**新バージョン**」を選ぶ。
6. 説明の欄（任意）に「alarmNotes 対応」と書く。
7. 右下の「**デプロイ**」を押す。
8. 「完了」を押して閉じる。URL は変わらない（アプリ側の設定はそのまま）。

## デプロイ前後の確認

- デプロイ前にアプリ側を先に出しても壊れない（`alarmNotes` が無ければ空として扱う）。ただし、進み具合の入力は GAS 反映後でないと保存されず、入力欄に「保存できませんでした」と出る。
- 反映後、アプリのホーム画面で「確認待ち」の品番の「進み具合を入力」を押し、入力して「保存する」→ 入力欄が閉じ、その行が消えれば完了。
- 続けてページを再読み込みし、品番の詳細の「途中の確認」に、いま入れた内容が残っていること。
- ホーム画面の「管理設定」→「途中アラーム（管理者向け）」で、目標の表の数字を1つ変えて「保存する」→ 再読み込みして値が残っていれば、`mqSettings.rateTargets` の保存も問題なし（GAS の変更は不要だったことの確認）。
- 反映前と同じく、作業記録・完成枚数・品番の登録がこれまでどおり動くこと。

## 元に戻す方法

Apps Script の「デプロイ」→「デプロイを管理」→ 鉛筆 → バージョンを「変更前にメモしたバージョン」に戻して「デプロイ」。
アプリ側は `alarmNotes` が無くても動くので、戻しても進み具合の入力が保存できなくなるだけで、ほかの機能は影響を受けない。
