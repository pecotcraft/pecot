---
paths:
  - "**/*.test.ts"
  - "libs/nx-release/tests/*.test.mjs"
  - "**/test_*.py"
  - "**/*.bats"
---

# 振る舞いの項目へのつなぎと、テストレポートのラベル

## 振る舞いの項目へのつなぎ

コマンド・ツールの公開面を確かめる vitest のテストは、確かめた定義書の振る舞いの項目の ID を書きます。テストレポートでは、項目の ID の tag で、その項目を確かめたテストを絞り込めます。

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

テストの結果は、Allure の機能の階層のラベル（epic・feature・story）を持ちます。値はテストの場所と `verifies` の ID から決まるので、テストに `epic()`・`feature()`・`story()` を書きません。

## 重大度

テストの結果は、Allure の重大度のラベル（severity）を持ちます。段階は、テストが落ちたときに利用者の側に起きることで決めます。
値はテストの場所と `verifies` の ID から決まるので、ふだんはテストに書きません。次の表を 1 から読み、最初に当てはまった行の段階になります。

| 順 | 段階 | 当てるテスト |
|---|---|---|
| 1 | minor | リポの開発のためだけのテスト。project が `githooks`・`ci`・`docs-site`・`living-docs` |
| 2 | blocker | 落ちると配れないテスト。target が `test-release`、project が `nx-release` |
| 3 | critical | 定義書の振る舞いの項目を確かめるテスト。`verifies` で ID を持つ（vitest だけ） |
| 4 | normal | 配布物のそのほかのテスト |
| — | trivial | 場所からは付けない。テストに書いたときだけ |

- 表と違う段階が要るテストだけ、段階をテストに書く。書いた段階が常に優先される
  - vitest: 本体で `await severity(Severity.TRIVIAL)` を呼ぶ（`allure-js-commons`）
  - pytest: `@allure.severity(allure.severity_level.TRIVIAL)` を、関数・クラス・`pytestmark` のどれかに付ける
  - bats: `@test` の本体で `severity <段階>` を呼ぶ
- pytest では `allure.dynamic.severity()` を使わない。conftest が付ける段階と合わせて値が 2 つになり、グラフは最初の値、失敗の分類は最後の値を読むので食い違う
- 失敗の分類の決まりは、`specs/030-allure-test-report/contracts/test-report.md` の「レポートの失敗の分類」にある
