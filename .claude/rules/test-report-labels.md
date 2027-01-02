---
paths:
  - "**/*.test.ts"
  - "tools/ci/tests/*.test.mjs"
  - "**/test_*.py"
  - "**/*.bats"
---

# 振る舞いの項目へのつなぎと、テストレポートのラベル

## 振る舞いの項目へのつなぎ

コマンド・ツールの公開面を確かめる vitest のテストは、確かめた定義書の振る舞いの項目の ID を書きます。ID は、定義書とテストのつなぎの確認だけに使用し、テストレポートには表示しません。

- テストの本体の最初で `await verifies(ctx, '<ID>')` を呼ぶ。`verifies` は、各 project の `tests/_helpers/verifies.ts` から import する
- ID は文字列のリテラルで書き、変数で組み立てない。つなぎの確認が、テストのファイルの文字列から ID を集めるため
- 1 件のテストで複数の項目を確かめるときは、項目ごとに `verifies` を呼ぶ。1 つの項目に複数のテストがあってよい
- 表を回すテストは `it.for` を使い、行に ID を持たせる。`it.each` では `annotate` を使えない
- 全ツールに共通の振る舞いは、共通の項目（`<接頭辞>-COMMON-NN`）につなぐ。ツールの数だけ項目を作らない
- どの項目も確かめないテストは、つながなくてよい。ドメイン層などのコンポーネントテストの vitest・pytest・bats もつながない
- つなぎの確認は ID の有無だけを見る。テストが項目の中身を確かめていることは、レビューで見る

```ts
it.for([
  { name: 's3:// で始まらない s3_uri', input: { s3_uri: 'example-bucket/logs/' }, id: 'PT-AWS-S3-LS-03' },
])('$name を拒否する', async (row, ctx) => {
  await verifies(ctx, row.id)
})
```

## 機能の階層

テストレポートは、すべてのテストの結果を、次の階層の 1 つの一覧で表示します。

| 段 | ラベル | 値 |
|---|---|---|
| 1 | `epic` | 製品。nx の project の名前にする。`dev-skills` だけは「開発スキル」と表示する |
| 2 | `section` | 識別子の 2 番目の語（適用する範囲）が `ALL` の結果は「共通」、ほかの結果は「機能別」 |
| 3 | `scope` | 「機能別」の下だけの段。種類。識別子の 2 番目の語の日本語の名前（`MCP` は「コネクタ」、`SKILL` は「スキル」など） |
| 4 | `feature` | 機能の識別子（例: `PW-MCP-ISSUE_CHECK`） |
| 5 | `group` | `.feature` のシナリオの結果は「カスタマーテスト」、ほかのテストの結果は「プログラマーテスト」 |
| 6 | `story` | 「カスタマーテスト」の下だけの段。要件の識別子 |
| 7 | `scenario` | 「カスタマーテスト」の下だけの段。シナリオの識別子 |
| 8 | `level` | 「プログラマーテスト」の下だけの段。テストレベルの名前 |

- 5 段目の名前は、エクストリーム・プログラミング（XP）の用語の Customer Tests と Programmer Tests に合わせる
- 1 段目から 4 段目の値は、機能の識別子から決める。シナリオの結果では、シナリオの識別子のタグから機能の識別子を読む
- 製品・適用する範囲・機能のどれかが決まらない結果があるとき、`generate.py` はテストの名前を警告に出力する
- 値は、`tools/ci/src/test_report/hierarchy.py` がレポートの作成時に決める。テストのコードに指定するのは、次の節の機能の識別子だけにする

## 機能の指定

vitest・pytest・bats のテストのファイルには、テストの対象の機能の識別子を 1 つ指定します。

- 識別子は、対象の機能の要件の識別子から、末尾の番号を除いた値にする。要件の識別子とファイル名の対応は、`test-features.md` にある
  - 例: `pw-mcp-issue-check.feature` の機能は `PW-MCP-ISSUE_CHECK`
- 複数の機能が使用する処理のテストには、同じ動作を要件に定める機能か共通ルールの識別子を指定する。無ければ、処理の結果が最も直接に表れる機能の識別子を指定する
- 指定のために、要件やシナリオを追加しない
- 識別子は文字列のリテラルで記載する。変数や式で組み立てない
- `node:test` で実行するテストには指定しない。Allure の結果を作成しないため
- テストレベルも、同じファイルにタグで指定する。方法は `test-levels.md` の「テストレベルのタグ」にある
- pre-commit の `check-test-feature` が、指定の無いファイル、2 つ以上の指定、`.feature` に無い識別子を報告し、commit を失敗させる

### vitest

import の後で、`testFeature` を 1 回呼び出します。`testFeature` は、各 project の `explains.ts` と同じディレクトリの `test-feature.ts` から import します。

```ts
import { testFeature } from '../_helpers/test-feature.js'

testFeature('PW-MCP-ISSUE_CHECK')
```

### pytest

import の後で、`pytestmark` のリストに、`allure.feature` とテストレベルのマークを指定します。

```python
pytestmark = [allure.feature("CI-WORKFLOW-TEST_REPORT"), pytest.mark.component_integration]
```

### bats

ファイルの先頭に、bats の `file_tags` で指定します。テストレベルのタグも、同じ行に記載します。

```bash
# bats file_tags=feature:GITHOOKS-HOOK-COMMIT,component-integration
```

## 重大度

テストの結果は、Allure の重大度のラベル（severity）を持ちます。段階は、テストが落ちたときに利用者の側に起きることで決めます。
値は `hierarchy.py` が project と分類から決めるので、ふだんはテストのコードに指定しません。次の表を 1 から読み、最初に当てはまった行の段階になります。

| 順 | 段階 | 当てるテスト |
|---|---|---|
| 1 | minor | リポの開発のためだけのテスト。project が `ci`・`docs-site`・`githooks`・`ja-writing`・`living-docs`・`scenario-runs` |
| 2 | blocker | 落ちると配れないテスト。分類が `release` |
| 3 | normal | 配布物のそのほかのテスト |
| — | critical・trivial | テストのコードに指定したテストだけ |

- 表と違う段階が要るテストだけ、段階をテストに書く。書いた段階が常に優先される
  - vitest: 本体で `await severity(Severity.TRIVIAL)` を呼ぶ（`allure-js-commons`）
  - pytest: `@allure.severity(allure.severity_level.TRIVIAL)` を、関数・クラス・`pytestmark` のどれかに付ける
  - bats: `@test` の本体で `severity <段階>` を呼ぶ
- 1 件のテストに指定する段階は 1 つだけにする。値が 2 つあると、グラフは最初の値、失敗の分類は最後の値を読むので食い違う
- 失敗の分類の決まりは、`specs/030-allure-test-report/contracts/test-report.md` の「レポートの失敗の分類」にある
