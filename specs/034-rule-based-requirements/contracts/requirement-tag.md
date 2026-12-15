# Contract: 要件の識別子とテストレポートへのリンク

## タグ

| 項目 | 決まり |
|---|---|
| 形 | `@req-<番号>`。番号は 3 桁以上の数で、3 桁に満たないときは先頭を 0 で埋める（例: `@req-007`） |
| 付与する場所 | `Rule:` の行の直前。1 つの Rule に 1 つ |
| 一意 | 収集の対象のすべての `.feature` の中で一意 |
| 新しい番号 | リポの最大の番号に 1 を足した値 |
| 付与しない所 | `Feature:` と `Scenario:` の行、`libs/` の `.feature` |

例:

```gherkin
@system
Feature: w-active

  @req-012
  Rule: 計画の承認の後に Rules に無いシステムテストが要るときは、利用者と Rule を合意する

    Scenario: 承認の後にシステムテストが要ると、Rule とシナリオを返信に記載し、合意のカードを出す
      Given ...
```

## チェック

| エラー | チェック | 出力 |
|---|---|---|
| 識別子の重複 | pre-commit の `check-features`、サイトの作成 | `<ファイル>:<行>: requirement id '<識別子>' is also used at <ファイル>:<行>` |
| 識別子の形式 | pre-commit の `check-features` | `<ファイル>:<行>: requirement id must be @req-<number>` |
| 識別子の場所 | pre-commit の `check-features` | `<ファイル>:<行>: requirement id belongs on a Rule` |
| `libs/` の識別子 | pre-commit の `check-features` | `<ファイル>:<行>: requirement id is not allowed under libs/` |

## テストレポートへのリンク

- URL は `<側の URL>test-report/index.html?tags=%40req-<番号>`。`allure-cucumberjs` が、タグを `@` の付いた値のまま Allure の `tag` のラベルにするため
- `specs/030-allure-test-report/contracts/test-report.md` の「定義書の項目からのリンク」の行を、この形に置き換える

## 要件ごとの結果

- テストレポートを作成するときに、`test-report/requirements.json` を記載する。形は [data-model.md](../data-model.md) の「要件ごとの結果」
- 要件のページは閲覧のときにこのファイルを読み、結果の数が 0 の要件に、結果が無いことを表示する
- ファイルを読めないときは、どの要件にもリンクだけを表示する
