---
paths:
  - "**/*.test.ts"
  - "libs/repo/nx-release/tests/*.test.mjs"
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

テストレポートは、すべてのテストの結果を、次の階層で表示します。

| 段 | ラベル | 値 |
|---|---|---|
| 1 | `epic` | nx の project の名前 |
| 2 | `category` | テストの分類。target の名前から `test-` を除いた値にする。`test-features-github` など `test-features` で始まる target と `eval-records` は `features` |
| 3 | `feature` | ファイル。project のディレクトリからのパスで表示し、project の外のファイルはリポジトリのルートからのパスで表示する。分類が `features` のときは機能の名前 |
| 4 | `story` | 見出し。vitest は `describe`、pytest はクラス、分類が `features` のときは Rule の文。見出しの無いテストと bats のテストは、ファイルのすぐ下に表示する |

値は、`libs/repo/ci/src/test_report/hierarchy.py` がテストの場所から決め、`generate.py` がレポートを作成するときに設定します。テストのコードでは `epic()`・`feature()`・`story()` を呼び出しません。

## 重大度

テストの結果は、Allure の重大度のラベル（severity）を持ちます。段階は、テストが落ちたときに利用者の側に起きることで決めます。
値は `hierarchy.py` が project と分類から決めるので、ふだんはテストのコードに指定しません。次の表を 1 から読み、最初に当てはまった行の段階になります。

| 順 | 段階 | 当てるテスト |
|---|---|---|
| 1 | minor | リポの開発のためだけのテスト。project が `ci`・`docs-site`・`githooks`・`ja-writing`・`living-docs`・`scenario-runs` |
| 2 | blocker | 落ちると配れないテスト。分類が `release`、project が `nx-release` |
| 3 | normal | 配布物のそのほかのテスト |
| — | critical・trivial | テストのコードに指定したテストだけ |

- 表と違う段階が要るテストだけ、段階をテストに書く。書いた段階が常に優先される
  - vitest: 本体で `await severity(Severity.TRIVIAL)` を呼ぶ（`allure-js-commons`）
  - pytest: `@allure.severity(allure.severity_level.TRIVIAL)` を、関数・クラス・`pytestmark` のどれかに付ける
  - bats: `@test` の本体で `severity <段階>` を呼ぶ
- 1 件のテストに指定する段階は 1 つだけにする。値が 2 つあると、グラフは最初の値、失敗の分類は最後の値を読むので食い違う
- 失敗の分類の決まりは、`specs/030-allure-test-report/contracts/test-report.md` の「レポートの失敗の分類」にある
