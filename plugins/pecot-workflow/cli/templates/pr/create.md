---
template: "pecot-template://pr/create"
owner: ""
repo: ""
title: ""
head: ""
base: ""
draft: false
screenshot: ""
---

<!--
読者: この PR をマージしてよいかを判断する人と、後で履歴から PR を見返す人。どちらも作業の経緯を知らない。末尾の「例:」の形で書く。

書き方:
- Changes には振る舞いの変化を書く。利用者が打つ操作（コマンド・設定・画面の操作）と、そのとき見える結果が、変更の前後でどう変わるか。どのファイル・関数をどう直したかは書かない（Files changed が見せる）
- Changes は、変化ごとに番号付きの `###` の小見出しを立てる。小見出しは、何がどう変わるかを主語と述語のある文で書く（`### 1. <何が><どう変わる>`）。直下の太字の 1 文で、利用者の操作と結果を言い切る
- 次のどれかが変わる変更は、結果のスクリーンショットを撮って Summary に置く。画面、ツールが生成して利用者が GitHub で見る Markdown（Issue・PR の本文、コメント、Tracker の表）、利用者が読む CLI の出力の文である。CHANGELOG・README・SKILL.md の文の変更は含めない。載せ方・撮り方は w-pr スキルの手順にある
- Verified には、計画のコメントの Rules にある `### Rule N.` の h3 と `#### Scenario:` の h4 の行を、同じ文と同じ階層で写す。h4 の下に、テスト・失敗の記録・パスの記録を書く。失敗の記録は、テストを commit した時点で実行した出力で、パスの記録は、実装の後に同じテストを実行した出力。どちらも打ったコマンドと出力をそのまま載せる
  - `@eval` のシナリオは、score と閾値を載せる
  - 今の振る舞いを保つシナリオは、テストを commit した時点のパスの出力を失敗の記録の欄に載せる
- 計画の Rules が「なし」の PR は、Rule とシナリオの節を立てず、計画の Rules にある、シナリオを省いた理由を Verified に 1 行で記載する
- 計画のコメントが無い PR は、失敗とパスを確かめたテストごとに `### <テストの名前>` の節を立て、その下にテスト・失敗の記録・パスの記録を記載する
- Verified の evidence は、中身を PR に載せる。手元のファイルのパスを evidence として示さない（PR を読む人は開けない）
- 末尾の `Closes #` には sub-issue の番号だけを入れる（Epic の番号を入れると、マージで Epic が閉じる）。作業中の Issue の番号を自分で入れる。作業中の Issue が Epic なら、この行を消す

フィールド:
- 鍵の名前は、書く公式の MCP のツールの引数の名前。`pr_check` に通してから、同じ値を渡す
- owner・repo: 必須。PR 先のリポ（`git remote -v` の URL。origin、無ければ最初の remote のもの）
- head: 必須。PR にするブランチ
- base: 必須。スタックしたブランチでは親ブランチ、ほかでは開発ブランチ。食い違うと、`pr_check` が正しいブランチを示す
- screenshot: 画像を Summary に入れたら空のまま。入れないなら、入れない理由を `"..."` で囲んで書く
  - 例: `"CLI の内部の整理だけで、画面・生成する Markdown・出力の文は変わらない"`
- title: `"type(scope): #ISSUE タイトル"` の形で `"..."` で囲む（囲まないと ` #ISSUE` 以降が YAML のコメントになる）。type は feat / fix / docs / chore / refactor / test / ci / build / perf / revert
- title の scope: リポの決まりがあれば従う。無ければ付けない（`type: #ISSUE タイトル`）

例:

## Summary

`mytool export` で、**CSV のファイルを書き出せる**ようにしました。これまでは JSON しか書き出せず、表計算ソフトで開くには利用者が自分で変換していました。

![mytool export --format csv で書き出したファイルを表計算ソフトで開いた画面](./export-csv.png)

## Changes

### 1. `mytool export` が CSV のファイルを書き出せるようになる

**`mytool export --format csv` で、CSV のファイルを書き出せるようになりました**。これまでは `--format` という引数が無く、打つと「unknown option」で止まっていました。

書き出したファイルは、表計算ソフトでそのまま開けます。列の順は `mytool list` の表示と同じなので、画面で見ていた並びのまま表になります。値にカンマや改行を含むときは、ダブルクォートで囲んで 1 つのセルに収めます。

### 2. 不正な形式の名前を渡すと、使える値を示して止まる

**`--format` に `csv` と `json` 以外を渡すと、使える値を示して止まるようになりました**。たとえば `--format xml` と打つと、「csv か json を指定してください」と出て、ファイルは書き出しません。

### 3. `--format` を省いたときの動きは変わらない

**`--format` を付けずに打ったときの動きは変わりません**。今までどおり JSON を書き出すので、`mytool export` を使っている既存のスクリプトはそのまま動きます。

### 打つコマンドごとに、結果が次のように変わる

| 打つコマンド | 変更前 | 変更後 |
|---|---|---|
| `mytool export` | JSON を書き出す | JSON を書き出す（変わらない） |
| `mytool export --format csv` | 「unknown option」で止まる | CSV を書き出す |
| `mytool export --format xml` | 「unknown option」で止まる | 「csv か json を指定してください」で止まる |

## Verified

### Rule 1. --format csv を指定すると、一覧を CSV で書き出す

#### Scenario: 値にカンマと改行を含む行も、CSV の 1 つのセルに収まる（システムテスト）

- テスト — `tests/features/export-csv.feature` の「値にカンマと改行を含む行も、CSV の 1 つのセルに収まる」（表計算ソフトで開いた画面は Summary の画像のとおり）
- 失敗の記録 — 3f9c2a1 で 1 件失敗

  ```console
  $ npx cucumber-js tests/features/export-csv.feature
  Error: unknown option: --format
  1 scenario (1 failed)
  ```

- パスの記録 — 8b1e4d7 で 1 件パス

  ```console
  $ npx cucumber-js tests/features/export-csv.feature
  1 scenario (1 passed)
  ```

### Rule 2. 形式は csv と json だけを受け付ける

#### Scenario: xml を指定すると、ファイルを出力せずにエラーになる（コンポーネントテスト）

- テスト — `tests/test_export.py` の「xml を指定すると、ファイルを出力せずにエラーになる」
- 失敗の記録 — 3f9c2a1 で 1 件失敗

  ```console
  $ pytest tests/test_export.py -k invalid_format
  FAILED tests/test_export.py::test_invalid_format - unknown option: --format
  ```

- パスの記録 — 8b1e4d7 で 1 件パス

  ```console
  $ pytest tests/test_export.py -k invalid_format
  1 passed
  ```

### Rule 3. --format を省くと、これまでどおり JSON で書き出す

#### Scenario: --format を省くと、変更前と同じ JSON を出力する（システムテスト）

- テスト — `tests/features/export-default-json.feature` の「--format を省くと、変更前と同じ JSON を出力する」
- 失敗の記録 — 3f9c2a1 で 1 件パス（今の振る舞いを保つシナリオのため、失敗の代わりにパスを確かめた）

  ```console
  $ npx cucumber-js tests/features/export-default-json.feature
  1 scenario (1 passed)
  ```

- パスの記録 — 8b1e4d7 で 1 件パス

  ```console
  $ npx cucumber-js tests/features/export-default-json.feature
  1 scenario (1 passed)
  ```

## Risks

入れ子の値は、CSV では JSON の文字列として 1 つのセルに入ります。表計算ソフトでは、そのまま文字列として見えます。

Closes #123
-->

## Summary

<何が・なぜ変わったか>

## Changes

<振る舞いの変化。操作ごとの変更前と変更後>

## Verified

<確かめたことと結果>

## Risks

<マージ後に残る懸念とその影響。無ければ「なし」>

Closes #
