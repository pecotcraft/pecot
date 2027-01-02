---
paths:
  - "**/*.test.ts"
  - "tools/ci/tests/*.test.mjs"
  - "**/test_*.py"
  - "**/*.bats"
---

# テストの題と説明

テストの題と説明は、テストレポート（Allure Report）でテストを開いた人が、何を確認して成功としたかを読むためのものです。
vitest・pytest・bats のすべてのテストが従います。

## 題

- 「どのとき、どうするか」の日本語の 1 文にする。主語（コマンド・ツールの名前）は書かない。文の形は、振る舞いの項目と同じ EARS の型に寄せる
  - 例: `it('バケット名に大文字があると、入力エラーを返す', …)`
- 句点で終えない
- 「正しく動く」「正常に処理する」のような、結果を言わない題にしない
- 題だけで対象・場面・結果が分かる文にする。コードの中の名前や略した言い方に頼らない
  - 悪い例: 「ボードに無い値を名前の順に並べる」
  - 良い例: 「ボードに存在しない選択肢を名前順に並べ、数に応じて it と them を使い分けた警告文を作成する」
- 1 つのファイルの中で、同じ題のケースを作らない。別の `describe` の中にある同じ題はよい
- ESLint の `RuleTester` のケースは `name` が題になるので、`name` も同じ形にする
- テストのファイルには、題と説明のほかに、対象の機能の識別子を指定する。方法は `test-report-labels.md` の「機能の指定」にある

### describe の題

- 新しく作る公開面のテストは、各 project の `tests/interface/` に置く。いちばん外の `describe` の題は、コマンド・ツールの名前（定義書の `name`）にする
  - 例: `describe('aws_s3_ls', …)`、`describe('board sync', …)`
- 今の公開面のテストは、`tests/interface/` に移さない
- 定義書を持たない project の `tests/interface/` に `describe` を足すと、どの題も lint で止まる
  - text-rules・ja-writing・workflow-core・slidev・ci・pecot-coordinator が当たる
- ほかのファイルの `describe` の題は、関数名のままでよい

### 表を回すテストの題

- 題は、どの行でも読める文にする。オブジェクトの行は `$name` のようなキーで、配列の行は `%s` か `$0` で値を埋める
  - 例: `it.for(rows)('$name を渡すと、$expected を返す', …)`
- 空文字が入りうる値は `%j` で埋める
- 行のキーは、ASCII の英数字と `_` の識別子にする
- `$キー` の直後は、空白・`、`・括弧にする。vitest はひらがな・漢字・`・`・`ー`・`$` もキーの一部と読み、`.` は深い所を指す記法と読むので、題が `undefined` になる
- vitest は `$キー` の値を 40 字で切る。先頭の 40 字が同じ値の行は、題が重なる
- `it.for` でオブジェクトの行に `%s` を使うと、オブジェクト全体が題に出る
- pytest の parametrize は、`{引数名}` か `{param_id}` を題に入れ、行ごとの題を変える

## 説明

テストは、何を確認するかの説明を 1 つ持ちます。説明は、Allure Report のテストの Description の欄に表示されます。

- 1〜2 文で書く。1 文で足りれば 1 文にする
- 1 文目の「〜のテストです」で対象を示し、2 文目の「〜の場合に、〜することを確認します」で成功の条件を示す
- assert を 1 つずつ文に写さない。入力と期待結果は、読み手が成功の条件をつかめる分だけ書く
- 日本語のテスト仕様書や公式ドキュメントで使う語にする（存在しない・不足している・表示する・確認する）。「確かめる」「足りない」のような短い和語の動詞に偏らない
- 題を言い直すだけの文にしない。題やコードの中の略した言い方を、言い換えずに使わない
- 1 文は 100 字以内、読点は 3 つまでにする。`check-text` が、テストの文字列にも同じ規則をかける
- です・ます調の 1 段落にする。説明は Markdown として描かれるので、パス・コード・記号はバッククォートで囲む
- 振る舞いの項目の ID は書かない。つなぎの確認はファイルの中の ID をすべて数えるので、`verifies` しない項目もつないだことになる

次は、`missingWarning` のテストの題と説明の例です。

> 題: ボードに存在しない選択肢を名前順に並べ、数に応じて it と them を使い分けた警告文を作成する
>
> 説明: ボードに存在しない選択肢（`Blocked` や `Todo` など）へ Issue を移動しようとしたときに表示する、警告文のテストです。不足している選択肢が 1 つの場合と 2 つの場合で、名前が名前順に並び、`it` と `them` が正しく使い分けられることを確認します。

## 枠組みごとの書き方

### vitest

- テストの本体の先頭で、`await explains('…')` を 1 回だけ呼ぶ。`verifies` を呼ぶテストは、`verifies` の直後に呼ぶ
- `explains` は、各 project の `tests/_helpers/explains.ts` から import する。text-rules と ja-writing は `tests/helpers/explains.ts` から import する
- `it.for` で行ごとに違う説明が要るときは、テンプレートリテラルで行の値を埋める
- Allure の runtime（`setGlobalTestRuntime`）を差し替えるテストは、差し替えの前に `explains` を呼ぶ。差し替えた後に呼ぶと、説明がレポートに届かない
- ESLint の `RuleTester` は、`rule-tester.ts` の `useExplainedRuleTester(RuleTester)` で登録する
  - valid と invalid に、決まった説明と step が付く
- 新しい project は、eslint の設定で `describeTitleConfig`・`testDescriptionConfig`・`tableKeyConfig` を読み込む
- vitest の設定を足すときは、`setupFiles` に `unique-titles.ts` を書く
  - ファイルは `tools/living-docs/src/vitest/unique-titles.ts`

```ts
it('バケット名に大文字があると、awscli を呼ばずに入力エラーを返す', async (ctx) => {
  await verifies(ctx, 'PT-AWS-S3-LS-03')
  await explains('大文字を含むバケット名を渡した場合に、awscli を起動せずに入力エラーを返すことを確認します。')
  // ...
})
```

### pytest

- 題は `@allure.title("…")` で付け、説明は docstring に書く
- docstring は 1 行目から書き始め、空行を入れない 1 段落にする。githooks の pytest は Python 3.12 で動き、docstring の字下げが残る。空行の後や改行で始まる段落は、レポートでコードブロックになる

```python
@allure.title("-o でラベルを指定すると、すべての結果に project と lane のラベルが 1 つずつ付く")
def test_ini_labels_are_added_to_every_result(tmp_path: Path) -> None:
    """pytest を `--alluredir` と `-o` を指定して実行したときに、Allure の結果ファイルに付くラベルのテストです。2 件のテストのどちらの結果にも、指定した project と lane のラベルが 1 つずつだけ付いていることを確認します。"""
```

### bats

- `@test` の本体の先頭で `explains "…"` を 1 回呼び、1 行の文字列のリテラルを渡す
- `bats_test_function` で作るテストは、呼ぶ関数の本体の先頭で呼ぶ
- 同じ題の `@test` が 2 つあると、bats はファイルを読み込まずに止まる
