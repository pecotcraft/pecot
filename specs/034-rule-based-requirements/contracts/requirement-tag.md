# Contract: 要件の識別子とテストレポートへのリンク

## タグ

開発ツールと開発スキルの要件の形は、#1933 で変更した。プラグイン・pecot-actions・ライブラリの要件の形は、#1944 で変更する。

### プラグイン・pecot-actions・ライブラリ

| 項目 | 決まり |
|---|---|
| 形 | `@req-<ファイル名>-<番号>`。ファイル名は Rule のある `.feature` の名前から `.feature` を除いたもので、英小文字・数字・`_`・`-` だけにする。番号は 3 桁以上の数で、3 桁に満たないときは先頭を 0 で埋める（例: `@req-w-active-007`）。#1394 で、リポ全体の連番から `.feature` ごとの連番に変更した |
| 付与する場所 | `Rule:` の行の直前。1 つの Rule に 1 つ |
| 一意 | `libs/` を含む、リポのすべての `.feature` の中で一意 |
| 新しい番号 | その `.feature` の最大の番号に 1 を足した値 |
| 付与しない所 | `Feature:` と `Scenario:` の行 |

例:

```gherkin
@system
Feature: w-active

  @req-w-active-012
  Rule: 計画の承認の後に Rules に無いシステムテストが要るときは、利用者と Rule を合意する

    Scenario: 承認の後にシステムテストが要ると、Rule とシナリオを返信に記載し、合意のカードを出す
      Given ...
```

### 開発ツールと開発スキル

| 項目 | 決まり |
|---|---|
| 形 | `@<project の名前>-<適用する範囲>-<機能>-<番号>`。project の名前は `project.json` の `name` を大文字に変換し、`-` を `_` に置き換えたもの。番号は 3 桁以上の数で、3 桁に満たないときは先頭を 0 で埋める（例: `@CI-WORKFLOW-RELEASE-001`） |
| `.feature` の名前 | 番号を除いた識別子を小文字にし、`_` を `-` に置き換えた名前（例: `ci-workflow-release.feature`） |
| `.feature` の配置先 | 要件の対象の project の `features/` |
| 付与する場所 | `Rule:` の行の直前。1 つの Rule に 1 つ |
| 一意 | リポのすべての `.feature` の中で一意 |
| 新しい番号 | 今までに付与した最大の番号に 1 を足した値。削除した番号は使用しない |
| シナリオの識別子 | `<要件の識別子>-<番号>`（例: `@CI-WORKFLOW-RELEASE-001-001`） |

適用する範囲と機能の規約は、`.claude/rules/test-features.md` の「開発ツールと開発スキルの Feature」にある。

## チェック

識別子の形の行は、開発ツールと開発スキルでは `requirement id must be @<project の名前>-<適用する範囲>-<機能>-<number>` になる。

| エラー | チェック | 出力 |
|---|---|---|
| 識別子の重複 | pre-commit の `check-features`、サイトの作成 | `<ファイル>:<行>: requirement id '<識別子>' is also used at <ファイル>:<行>` |
| 識別子の形式 | pre-commit の `check-features` | `<ファイル>:<行>: requirement id must be @req-<ファイル名>-<number>` |
| ファイル名の文字 | pre-commit の `check-features` | `<ファイル>:<行>: requirement id needs a .feature name of a-z, 0-9, _ and -` |
| 識別子の場所 | pre-commit の `check-features` | `<ファイル>:<行>: requirement id belongs on a Rule` |
| 1 つの Rule の識別子の数 | pre-commit の `check-features` | `<ファイル>:<行>: requirement id must be 1 per Rule` |

## テストレポートへのリンク

- URL は `<側の URL>test-report/index.html?tags=%40<要件の識別子>`。`allure-cucumberjs` が、タグを `@` の付いた値のまま Allure の `tag` のラベルにするため
- `specs/030-allure-test-report/contracts/test-report.md` の「定義書の項目からのリンク」の行を、この形に置き換える

## 要件ごとの結果

- テストレポートを作成するときに、`test-report/requirements.json` を記載する。形は [data-model.md](../data-model.md) の「要件ごとの結果」
- 要件のページは閲覧のときにこのファイルを読み、結果の数が 0 の要件に、結果が無いことを表示する
- ファイルを読めないときは、どの要件にもリンクだけを表示する
