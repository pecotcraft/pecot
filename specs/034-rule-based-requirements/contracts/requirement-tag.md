# Contract: 要件の識別子とテストレポートへのリンク

## タグ

識別子の形は、#1933 で開発ツールと開発スキルを、#1944 でプラグインと pecot-actions を変更した。変更前の形は `@req-<ファイル名>-<番号>` で、#1944 より前にリリースしたタグの `.feature` だけにある。

| 項目 | 決まり |
|---|---|
| 形 | `@<製品>-<適用する範囲>-<機能>-<番号>`（例: `@PW-MCP-ISSUE_CHECK-001`・`@CI-WORKFLOW-RELEASE-001`）。番号は 3 桁以上の数で、3 桁に満たないときは先頭を 0 で埋める |
| 製品 | プラグインと pecot-actions は `PW`・`PV`・`PT`・`PC`・`PA`。開発ツールと開発スキルは、`project.json` の `name` を大文字に変換し、`-` を `_` に置き換えたもの |
| `.feature` の名前 | 番号を除いた識別子を小文字にし、`_` を `-` に置き換えた名前（例: `pw-mcp-issue-check.feature`） |
| `.feature` の配置先 | 要件の対象の project の `features/`。`libs/` には配置しない |
| 付与する場所 | `Rule:` の行の直前。1 つの Rule に 1 つ。`Feature:` と `Scenario:` の行には付与しない |
| 一意 | リポのすべての `.feature` の中で一意 |
| 新しい番号 | 今までに付与した最大の番号に 1 を足した値。削除した番号は使用しない |
| シナリオの識別子 | `<要件の識別子>-<番号>`（例: `@PW-MCP-ISSUE_CHECK-001-001`） |

例:

```gherkin
@system
Feature: w-active

  @PW-SKILL-ACTIVE-012
  Rule: 計画の承認の後に Rules に無いシステムテストが要るときは、利用者と Rule を合意する

    @PW-SKILL-ACTIVE-012-001
    Scenario: 承認の後にシステムテストが要ると、Rule とシナリオを返信に記載し、合意のカードを出す
      Given ...
```

適用する範囲と機能の規約は、`.claude/rules/test-features.md` の「Feature の単位と名前」にある。

## チェック

| エラー | チェック | 出力 |
|---|---|---|
| 識別子の重複 | pre-commit の `check-features`、サイトの作成 | `<ファイル>:<行>: requirement id '<識別子>' is also used at <ファイル>:<行>` |
| 識別子の形式 | pre-commit の `check-features` | `<ファイル>:<行>: requirement id must be @<製品>-<適用する範囲>-<機能>-<number>` |
| ファイル名の形式 | pre-commit の `check-features` | `<ファイル>:1: .feature name must be <製品>-<scope>-<function>.feature` |
| `libs/` への配置 | pre-commit の `check-features` | `<ファイル>:1: libs/ must have no .feature; move it to <プラグイン>/features/` |
| 識別子の場所 | pre-commit の `check-features` | `<ファイル>:<行>: requirement id belongs on a Rule` |
| 1 つの Rule の識別子の数 | pre-commit の `check-features` | `<ファイル>:<行>: requirement id must be 1 per Rule` |

## テストレポートへのリンク

- URL は `<側の URL>test-report/index.html?tags=%40<要件の識別子>`。`allure-cucumberjs` が、タグを `@` の付いた値のまま Allure の `tag` のラベルにするため
- `specs/030-allure-test-report/contracts/test-report.md` の「定義書の項目からのリンク」の行を、この形に置き換える

## 要件ごとの結果

- テストレポートを作成するときに、`test-report/requirements.json` を記載する。形は [data-model.md](../data-model.md) の「要件ごとの結果」
- 要件のページは閲覧のときにこのファイルを読み、結果の数が 0 の要件に、結果が無いことを表示する
- ファイルを読めないときは、どの要件にもリンクだけを表示する
