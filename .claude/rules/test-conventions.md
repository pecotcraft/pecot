---
paths:
  - "**/*.test.ts"
  - ".nx/nx-release/tests/*.test.mjs"
  - "**/*.bats"
  - "**/test_*.py"
  - "**/tests/features/*.feature"
  - "**/tests/features/steps/*.ts"
---

# テストの規約

テストを、振る舞いの資料として読める形にそろえます。題と説明の形と、定義書の振る舞いの項目へのつなぎ方を決めます。
題と説明は、テストレポート（Allure Report）でテストを開いた人が、何を確かめて成功としたかを読むためのものです。

## 対象

| テスト | 題の形 | 項目へのつなぎ |
|---|---|---|
| コマンド・ツールの公開面を確かめる vitest | 規約に従う。lint が止める | 振る舞いの項目を確かめるテストは、ID を書く |
| ドメイン層などのコンポーネントテストの vitest | 規約に従う。lint が止める | 求めない |
| `.githooks/tests`・`libs/interface-spec/docs/tests` の pytest | 規約に従う。hook が止める | 求めない |
| bats（`*.bats`） | 規約に従う。説明の抜けは hook が止める | 求めない |

新しく作る公開面のテストのファイルは、各 project の `tests/interface/` に置きます。
今の公開面のテストは、観点ごとのファイルで全ツールを回す作りのまま残し、この置き場に入れません。

ESLint の `RuleTester` のケースは、`name` が題になります。`name` も `it` の題と同じ形にします。lint は `name` を見ません。

## 題の形（vitest）

| 決め | 例 |
|---|---|
| 新しく作る公開面のテストのファイルでは、いちばん外の `describe` の題を、コマンド・ツールの名前にする | `describe('aws_s3_ls', …)`、`describe('board sync', …)` |
| `it` の題は、「どのとき、どうするか」の日本語の 1 文にする。主語（コマンド・ツールの名前）は書かない。文の形は、振る舞いの項目と同じ EARS の型に寄せる | `it('バケット名に大文字があると、入力エラーを返す', …)` |
| `it` の題は句点で終えない。「正しく動く」「正常に処理する」のように、結果を言わない題にしない | — |
| 題だけを読んで、対象・場面・結果が分かる文にする。コードの中の名前や略した言い方に頼らない | 「ボードに無い値を名前の順に並べる」でなく「ボードに存在しない選択肢を名前順に並べ、数に応じて it と them を使い分けた警告文を作成する」 |
| 表を回すテストの題は、行ごとに読める文になる。行がオブジェクトなら `$name` のようにキーで、配列なら `%s` で値を埋める。空文字が入りうる値は `%j` で埋める | `it.for(rows)('$name を渡すと、$expected を返す', …)` |

`$name` の直後は、空白・`、`・括弧にします。vitest はひらがなや漢字、`・`、`ー`、`$` もキーの一部と読みます。そのため `'$nameのとき'` はキーが `nameのとき` になり、題が `undefined` になります。
`.` を直後に置くと、深い所を指す記法と読まれ、同じく `undefined` になります。lint の `test-title/table-key` がこれを止めます。

行のキーは、ASCII の英数字と `_` の識別子にします。日本語のキーは、`$nameのとき` と見分けられないので使いません。

1 つのファイルの中で、同じ題のケースを作りません。題が重なるのは、行の値が同じときと、vitest が `$キー` の値を 40 字で切って同じになったときです。重なりは、テストの実行で止まります（「題の重なりを止める」の節）。

配列の行は、`$0`・`$1` でも位置を指せます。`it.for` でオブジェクトの行に `%s` を使うと、オブジェクト全体が出ます。

`describe` の題は、ほかのファイルでは関数名のままでかまいません。

## 説明の書き方

テストは、何を確認するかの説明を 1 つ持ちます。説明は、Allure Report のテストの Description の欄に表示されます。

説明は、何をするテストかを短く書きます。Allure の公式の例は `This test attempts to log into the website using a login and a password.` です。

| 決め | 内容 |
|---|---|
| 形 | 1〜2 文で書く。「〜のテストです。」で対象を示し、「〜の場合に、〜することを確認します。」で成功の条件を示す。1 文で足りれば 1 文にする |
| 中身 | assert を 1 つずつ文に写さない。入力と期待結果は、すべてを列挙せず、読み手が成功の条件をつかめる分だけ書く |
| 言葉 | 日本語のテスト仕様書や公式ドキュメントで使う語にする（存在しない・不足している・表示する・送信する・確認する）。「確かめる」「比べる」「足す」「足りない」のような短い和語の動詞に偏らない |
| 略語 | 題やコードの中の略した言い方を、言い換えずに使わない。題を言い直すだけの文にしない |
| 長さ | 1 文は 100 字以内、読点は 3 つまでにする。`check-text` が、テストの文字列にも同じ規則をかける |
| 書式 | です・ます調の地の文にする。説明は Markdown として描かれるので、パス・コード・記号はバッククォートで囲み、1 段落で書く |
| ID | 振る舞いの項目の ID は書かない。つなぎの確認は、ファイルの中の ID をすべて数えるため、`verifies` しない項目もつないだことになる |

次は、`missingWarning` のテストの題と説明の例です。題は次のとおりです。

> ボードに存在しない選択肢を名前順に並べ、数に応じて it と them を使い分けた警告文を作成する

説明は次のとおりです。

> ボードに存在しない選択肢（`Blocked` や `Todo` など）へ Issue を移動しようとしたときに表示する、警告文のテストです。不足している選択肢が 1 つの場合と 2 つの場合で、名前が名前順に並び、`it` と `them` が正しく使い分けられることを確認します。

### vitest

テストの本体の先頭で、`explains` に説明を渡します。`verifies` を呼ぶテストは、その直後に呼びます。
各 project の `tests/_helpers/explains.ts` から import します。text-rules と ja-writing は `tests/helpers/explains.ts` から import します。
本体は `libs/interface-spec/src/vitest/explains.ts` にあり、nx のテストスイートの中でだけ Allure の `description` を呼びます。

```ts
it('バケット名に大文字があると、awscli を呼ばずに入力エラーを返す', async (ctx) => {
  await verifies(ctx, 'PT-AWS-S3-LS-03')
  await explains('大文字を含むバケット名を渡した場合に、awscli を起動せずに入力エラーを返すことを確認します。')
  // ...
})
```

`it.for` で行ごとに違う説明が要るときは、テンプレートリテラルで行の値を埋めます。

テストの中で Allure の runtime（`setGlobalTestRuntime`）を差し替えるときは、`explains` を差し替えの前に呼びます。差し替えた後に呼ぶと、説明がレポートに届きません。

ESLint の `RuleTester` のケースも、vitest のテストとしてレポートに載ります。
`libs/interface-spec/src/vitest/rule-tester.ts` の `useExplainedRuleTester(RuleTester)` で登録します。slidev は `vitest.setup.ts` で登録しています。valid と invalid で決まった説明と、Given・When・Then の step が付きます。

### pytest

題は `@allure.title` で付け、説明は docstring に書きます。allure-pytest は docstring を説明に使います。

```python
@allure.title("-o でラベルを指定すると、すべての結果に project と lane のラベルが 1 つずつ付く")
def test_ini_labels_are_added_to_every_result(tmp_path: Path) -> None:
    """pytest を `--alluredir` と `-o` を指定して実行したときに、Allure の結果ファイルに付くラベルのテストです。2 件のテストのどちらの結果にも、指定した project と lane のラベルが 1 つずつだけ付いていることを確認します。"""
```

| 決め | 内容 |
|---|---|
| 題 | vitest の `it` の題と同じ形にする |
| parametrize の題 | `{引数名}` か `{param_id}` で行の値を埋め、行ごとに違う題にする |
| docstring | 1 行目から書き始め、空行を入れない 1 段落にする。githooks の pytest は Python 3.12 で動き、docstring の字下げが残る。空行の後や改行で始まる段落は、レポートでコードブロックになる |

## lint が止めるもの

`@vitest/eslint-plugin` の `vitest/valid-title` に、`it` と `test` の題の形を渡しています。

| 止めるもの | 出る文言 |
|---|---|
| `it`・`test` の題に、ひらがな・カタカナ・漢字が無い | `題に日本語が無い` |
| `it`・`test` の題が全角の句点（`。`）で終わる | `題が句点で終わる` |
| `tests/interface/**` のいちばん外の `describe` の題が、定義書の `name` に無い | `describe の題 '…' が定義書の name に無い` |
| `tests/interface/**` のいちばん外の `describe` の題が、文字列のリテラルでない | `describe の題が文字列のリテラルでない` |
| `.each`・`.for` の題の `$` の後ろが、キーとして読めない（ASCII の識別子か数字を `.` でつないだ形でない） | `題の $'…' がキーとして読めない` |
| `it`・`test` の本体の先頭の `verifies`・`explains` の並びに、`await explains(…)` が無い | `テストの本体の先頭で await explains('…') を呼んでいない` |
| `explains` を 2 回以上呼ぶ | `explains を 2 回以上呼んでいる` |
| `explains` に、空でない文字列かテンプレートリテラルを渡していない | `explains に、空でない文字列かテンプレートリテラルを渡していない` |
| `explains` を、先頭の並びの外で呼ぶ | `explains を、本体の先頭の verifies・explains の並びの外で呼んでいる` |
| pytest の `test_*` 関数に、文字列を渡す `@allure.title` が無い（hook `check-pytest-titles`） | `文字列を渡す @allure.title（題）が無い` |
| pytest の `test_*` 関数の docstring が無い、改行で始まる、空行を含む（同上） | `docstring（説明）が無い` など |
| bats の `@test` の本体の最初のコマンドが `explains` でない（hook `check-bats-explains`） | `本体の最初のコマンドが explains（説明）でない` など |
| テストの本体に、Given・When・Then の step がそろわない（ESLint の `test-scenario/steps`、hook `check-pytest-scenarios`・`check-bats-scenarios`） | `missing Then step` など。「シナリオの書式」の節に一覧がある |
| `.feature` の Scenario に、テストレベルのタグ・Given・When・Then の step が無い（hook `check-features`） | `scenario needs exactly 1 test level tag of …` など。「シナリオの書式（Gherkin）」の節に一覧がある |

日本語が無く、しかも句点で終わる題では、句点の文言だけが出ます。

`it.each`・`it.for`・`it.skipIf(...)` のような修飾つきの呼び出しも止めます。
`${}` を含むテンプレートリテラルの題と、文字列の連結（`'a' + x`）の題は、値が決まらないので止めません。
変数や関数呼び出しの題は、規約の文言ではなく `Test title must be a string` で止まります。

設定は次の 11 個に、同じ形で書いています。変えるときは 11 個とも変えます。

- `plugins/pecot-tools/cli/eslint.config.js`
- `plugins/pecot-visual/cli/eslint.config.js`
- `plugins/pecot-visual/assets/slidev/eslint.config.js`
- `plugins/pecot-workflow/cli/eslint.config.js`
- `plugins/pecot-coordinator/eslint.config.js`
- `libs/text-rules/eslint.config.js`
- `libs/ja-writing/eslint.config.js`
- `libs/workflow-core/eslint.config.js`
- `actions/eslint.config.js`
- `libs/interface-spec/eslint.config.js`
- `.nx/nx-release/eslint.config.mjs`

`describe` の題の 2 行は、`tests/interface/**` にだけ当てます。規則は `libs/interface-spec/src/eslint/describe-title.ts` にあります。
上の設定のうち、interface-spec を除く 10 個が、`describeTitleConfig` で読み込んでいます。
入れ子の `describe` と関数の中の `describe`、`describe` が無いファイルは止めません。`${}` の無いテンプレートリテラルは題として読みます。
次の project は定義書を持たず、`definitions` が空です。`libs/text-rules`・`libs/ja-writing`・`libs/workflow-core`・slidev・nx-release・pecot-coordinator です。`tests/interface/` に `describe` を足すと、どの題も止まります。

`explains` の行は、11 個の設定が `testDescriptionConfig` で読み込みます。規則は `libs/interface-spec/src/eslint/test-description.ts` にあります。
本体は、引数の中の最後の関数式とします。`test(題, options, 本体)` と `test(題, 本体, timeout)` の形があるためです。本体の関数式が無い呼び出しと、`.todo`・`.extend` は見ません。
pytest の行は、pre-commit の hook `check-pytest-titles`（`.githooks/pre-commit/check-pytest-titles.py`）が止めます。モジュールの直下と `Test*` クラスの `test_*` 関数を見ます。

`$` のキーの行は、11 個の設定が `tableKeyConfig` で読み込みます。規則は `libs/interface-spec/src/eslint/table-key.ts` にあります。
見るのは、根が `it`・`test`・`describe`・`suite` の `.each(…)(題)` と `.for(…)(題)` です。入れ子の `describe` と関数の中も見ます。題は、文字列のリテラルと `${}` の無いテンプレートリテラルだけ読みます。
行にキーが無いことは見ません。行が変数や関数の結果のことが多いためです。

## 題の重なりを止める

vitest の setupFiles の `libs/interface-spec/src/vitest/unique-titles.ts` が、ファイルごとにケースの名前を比べます。
名前は、`describe` から `it` までの題を ` > ` でつないだもので、JUnit の name と同じ形です。

| 起きること | 出る文言 |
|---|---|
| 同じ名前が 2 回以上ある。ファイルが失敗になり、そのファイルのケースは skip として並ぶ | `同じ題のテストが重なる` と、重なった名前 |

別の `describe` の中にある同じ題は、名前が違うので重なりとしません。
setupFiles は、10 個の `vitest.config.ts` と `.nx/nx-release/vitest.config.mjs` に書いています。pecot-workflow は、インラインの 3 つの project それぞれに書いています。
pecot-tools・pecot-visual の `vitest.e2e.config.ts` にも書いています。vitest の設定を足すときは、これも足します。

## 項目へのつなぎ

vitest は、テストの本体の最初で `verifies` を呼びます。ID は文字列のリテラルで書きます。
テストは、各 project の `tests/_helpers/verifies.ts` から `verifies` を import します。project は pecot-tools・pecot-visual の `cli/` と、pecot-workflow の `cli/`、`pecot-actions` です。
本体は `libs/interface-spec/src/vitest/verifies.ts` にあります。annotation を残し、nx のテストスイートの中では、Allure の `tms` のリンクと `tag` も残します。

```ts
it('バケット名に大文字があると、awscli を呼ばずに入力エラーを返す', async (ctx) => {
  await verifies(ctx, 'PT-AWS-S3-LS-03')
  // ...
})
```

表を回すテストは `it.for` を使い、行に ID を持たせます。`it.each` では `annotate` を使えません。

```ts
it.for([
  { name: 'region が数値', input: { region: 1 }, id: 'PT-COMMON-02' },
])('$name を拒否する', async (row, ctx) => {
  await verifies(ctx, row.id)
})
```

| 決め | 内容 |
|---|---|
| 1 件のテストから複数の項目へ | `verifies` を項目ごとに呼ぶ |
| 1 つの項目に複数のテスト | よい。項目につながるテストは 1 件以上あればよい |
| ID の書き方 | 文字列のリテラルだけ。変数で組み立てない。つなぎの確認が、テストのファイルの文字列から ID を集めるためだ |
| 全ツールに共通の振る舞い | 共通の振る舞いの項目（`<接頭辞>-COMMON-NN`）につなぐ。ツールの数だけ項目を作らない |
| どの項目も確かめないテスト | つながなくてよい。振る舞いの一覧には出ない |

## 機能の階層

テストの結果は、Allure の機能の階層のラベル（epic・feature・story）を持ちます。テストレポートの木と、機能ごとのグラフが、このラベルで並びます。
値はテストの場所と `verifies` の ID から決まるので、テストに `epic()`・`feature()`・`story()` を書きません。

| ラベル | 要件の ID を持つテスト | 持たないテスト |
|---|---|---|
| epic | nx の project の名前 | 同じ |
| feature | ID の属する定義書の項目の `name`（`aws_s3_ls`・`board sync`）。`<接頭辞>-COMMON-NN` は `<プラグイン> 共通` | ファイルのディレクトリ（リポのルートからのパス） |
| story | 要件の ID | ファイル（リポのルートからのパス） |

ID を 2 つ以上持つテストは、feature・story を 1 組だけ持ちます。COMMON でない ID のうち最初のもの、無ければ最初の COMMON の ID で決めます。
定義書の無い project の ID と、定義書に無い ID は、ID の末尾の `-NN` を除いた項目の ID が feature になります。

| 枠組み | 付ける所 |
|---|---|
| vitest | `libs/interface-spec/src/vitest/allure-reporter.ts`（値は `report-labels.ts`） |
| pytest | `.githooks/tests/conftest.py`・`libs/interface-spec/docs/tests/conftest.py` |
| bash | `.githooks/scripts/test_report/allure-result.sh`（bats の formatter と `run.sh` が呼ぶ） |

## テストの分け方

テストは、出典のある次の 2 つの分け方だけで分けます。手動テスト（人の目視で合否を判定する確認）は設けません。

| 分け方 | 区分 | 出典 |
|---|---|---|
| 合否を決めるもの | 自動テスト（テストのコードの assert）・eval（`graders/` の言葉の基準による採点） | 自動テストは ISTQB の用語集。eval は Claude Code の `claude plugin eval` |
| テストレベル | コンポーネントテスト・コンポーネント統合テスト・システムテスト・システム統合テスト | ISTQB（JSTQB）の Foundation Level シラバス v4.0.1。「2.2.1 テストレベル」と「5.1.6 テストピラミッド」の節 |

シナリオのテストを作成するシナリオは、すべて Gherkin の `.feature` に Scenario として記述し、Cucumber.js で実行します。
判定の手段（1 回の assert か、eval か）は、step 定義が決めます。テストレベルは、テストレベルのタグ（`@component`・`@component-integration`・`@system`・`@system-integration`）で区別します。
CUJ は、利用者（人かエージェント）が製品の起点から始め、利用者が観測する結果で終わる操作フローです。定義は `plugins/pecot-workflow/skills/w-active/references/cuj-run.md` にあります。
Gherkin の書式は「シナリオの書式（Gherkin）」の節にあります。シナリオを記述しないテストは、題と「シナリオの書式」の step で記述します。

### シナリオごとのテストの選び方

シナリオのテストは、毎回の Issue に要るものではありません。シナリオのテストを作成するシナリオごとに、Then を観測できるいちばん低いテストレベルを実行する step 定義を書き、1 回の assert で判定します。

- テストレベルの選び方は、Fowler の「The Practical Test Pyramid」の「テストはピラミッドのできるだけ下に置く」に従う。上のテストレベルで確かめる振る舞いを、下のテストレベルで重ねて確かめない
- テストレベルの低さは、「テストレベル」の節のピラミッドの段の高さで決める。下から、コンポーネントテスト・コンポーネント統合テスト・システムテスト・システム統合テストの順になる
- 利用者が観測する振る舞いを変えない Issue では、シナリオもテストの追加も無く、今のテストがパスし続けることだけを確かめる
- シナリオのテストを作成するかは、変更するものの種類で決める。種類の表は `plugins/pecot-workflow/skills/w-active/references/plan-clarify.md` の「変更するものの種類ごとのシナリオとテスト」にある。エージェントが指示として読む文書で変わるシナリオには、シナリオのテストを作成しない
  - そのシナリオは実装の後に、変更した文書を読み込んだ子の Claude Code を 1 度起動して確かめる。手順は `plugins/pecot-workflow/skills/w-active/references/cuj-run.md` の「エージェントの指示を変更したシナリオの実行」にある
  - これらの文書を読むテストは文書の外で決まる値（リンク先のファイル・ツール名・frontmatter のキー）との照合だけを作成する。文書の語や見出しの順を照合するテストは作成しない
  - eval は、「シナリオの書式（Gherkin）」の節の `test-features-eval` の項目のとおり、`skills/<スキル>/` の下が変わったスキルの `@eval` だけを 1 度実行する。エージェントの定義や CLAUDE.md だけを変えた PR では、eval を実行しない

### スキルの eval

`@eval` の Scenario は、スキルごとに 1 本だけ置きます。スキルの最も重要な 1 区間を通し、スキルの目的を果たしたかで合否を決めます。

- 区間より前の決定は、前のやりとり・準備のスクリプト（scaffold）・モックで用意する。When の依頼の文は、直前の決定のカードの答えか、利用者やワークフローが本番で実際に送る文と同じにする
- 判定は、スキルの目的を SKILL.md の文から写し、目的を果たさないと出ない違いを、用意する状態に置いて行う。成果物と手順を機械（regex・tool_used・tool_order・file_exists）で判定し、機械で判定できない短い出力にだけ llm の grader を使う
- eval を足すのは、本番でスキルが目的を果たせなかった振る舞いがあったときだけにする

## テストレベル

テストレベルは、ISTQB（JSTQB）の Foundation Level シラバス v4.0.1 の「2.2.1 テストレベル」（28 ページ）の区分を使います。このリポは、そのうちの次の 4 つを使います。

| テストレベル | 値 | シラバスの定義 | このリポで当てるテスト | 例 |
|---|---|---|---|---|
| コンポーネントテスト | `component` | コンポーネントを単独でテストする | 対象の関数・モジュールを、同じプロセスの中で呼び出す。I/O の境界（HTTP・ファイルシステム・外部のプロセス）だけをスタブに置き換え、ほかは実物と決まった入力を使う（`.specify/memory/constitution.md` の原則「IX. 実物でテストする」）。リポの文書や設定の形を読む静的な確認も含む | ドメインの関数、SKILL.md の参照の確認、ESLint の `RuleTester` |
| コンポーネント統合テスト | `component-integration` | コンポーネント間のインタフェースと相互作用をテストする | 製品の中の 2 つ以上のコンポーネント（モジュール・層・スクリプトと、そのスクリプトが呼び出すリポのスクリプト）を、テストの中で import やスクリプトの直接の実行でつないで実行する。外部のシステムを、スタブ・シミュレーター（実行ファイル・サーバのテストダブル）に置き換えたテストも含む。外部のシステムの実物をテストの環境として使うテストも含む | hook のスクリプトを一時のファイルの木で実行する、hook を一時の git のリポで実行する、MCP ツールを GitHub サーバのテストダブルで呼び出す、`gh` のテストダブルで実行するリリースのスクリプト、awscli のテストダブルで実行する MCP ツール |
| システムテスト | `system` | システム全体の振る舞いと能力をテストする | build した配布物（CLI・MCP サーバ・pack したパッケージ）を、利用者が使う起点から実行し、製品の全体の振る舞いを確かめる。製品が中で起動する外部のシステムの実物（Chromium・git など）を使うテストも含む | build した CLI を子プロセスで実行する、build した CLI でスライドを PPTX に変換する |
| システム統合テスト | `system-integration` | テスト対象のシステムと、ほかのシステム・外部のサービスとのインタフェースをテストする | 外部のシステムとのアダプタ（外部のシステムを呼び出し、入出力を変換する部品）か製品を、外部のシステムの実物（GitHub・GitHub Actions・AWS・claude.ai・git・Chromium など）かそのテスト環境（`pecotcraft/pecot-sandbox` など）とつないで、受け渡しを確かめる | git のコマンドを呼び出して結果を読むアダプタを一時の git のリポで実行する、実物の awscli の出力を読む処理、テスト環境のリポに PR を作成する |

- 外部のシステムとして数えるのは、製品の依存の外で別に導入するもの（git・Chromium・jq・npm の CLI・aws など）と外部のサービスだけにする（このリポの決め）。node_modules の依存（allure・textlint など）は製品のコンポーネントとして扱う。OS に付属するコマンド（coreutils・grep・tar・flock など）は数えない
- テストレベルは、テスト対象とテストの目的で決める（2.2.1 の区別の属性）。外部のシステムの実物を起動するかどうかでは決めない
- 次の 4 つを順に読み、最初に当てはまったものをテストレベルとする。この順と、アダプタ・配布物の起点という目印は、このリポの決め
  1. 外部のシステムとの受け渡しを確かめるテストは、システム統合テストにする。テスト対象がアダプタか、テスト環境の外部のサービスとつなぐテストが当たる
  2. build した配布物を利用者の起点から起動するテストは、システムテストにする
  3. 部品をテストの中でつなぐテストは、コンポーネント統合テストにする。hook やスクリプトを直接実行するテストも当たる
  4. 関数・モジュールを 1 つだけ呼び出すテストは、コンポーネントテストにする
- 1 番の「受け渡しを確かめる」は、外部のシステムに渡す引数や要求と、外部のシステムの返す出力や状態の読み方を確かめることを指す
- アダプタの上に作った機能（hook・スタックの付け直しなど）を、実物の git の上で確かめるテストは、git をテストの環境として使うだけなので、1 番に当てない
- 外部のシステムをテストダブルに替えたテストは、外部のシステムとのインタフェースを確かめないので、システム統合テストにしない。外部のシステムを関数の呼び出しでテストダブルに差し替えたテストはコンポーネントテストかコンポーネント統合テストに、実行ファイル・サーバのテストダブルに差し替えたテストはコンポーネント統合テストにする
- テストダブルそのもの（実行ファイル・サーバのテストダブル）をテストするファイルは、外部のシステムを起動しないので、コンポーネント統合テストにする
- 1 つのファイルの中にテストレベルの違うケースがあるときは、ピラミッドのいちばん上の段のテストレベルにする。段の順は、この後の 5.1.6 の段落にある
- ディレクトリの名前（`tests/e2e` など）は、テストレベルの根拠にしない
- シラバスの受け入れテストは使わない

2.2.1 は 4 つのテストレベルを並べるだけで、上下を定めていません。ピラミッドの段は、シラバスの「5.1.6 テストピラミッド」（50 ページ）に従います。段は下から `component`・`component-integration`・`system`・`system-integration` の順にします。

- 5.1.6 は、段が高いほどテストの粒度が粗く、実行時間が長くなるとする。system と system-integration の上下は定めていない
- このリポは、外部のシステムの実物を起動するテストの粒度が最も粗く、実行時間が最も長いことから、system-integration を最上段にする
- 「シナリオごとのテストの選び方」の「いちばん低いテストレベル」の低さは、この段の高さで決める

テストを作成する前に、そのテストを計画で合意した Rule のシナリオとしてだけ作成するかを、テストレベルごとに決めます。決まりの表は、配布する `plugins/pecot-workflow/skills/w-active/references/plan-clarify.md` の「テストレベルごとの決まり」にあります。このリポも同じ表に従います。
このリポでは、プラグインと Action の `.feature` の Rule が公開サイトの要件になります。サイトの要件は、その Rule のシナリオのテストの結果にリンクします。Rule のシナリオ以外のテストの結果は、テストレポートだけに載ります。

このリポでは、計画で合意した Rule を `.feature` に足すとき、Rule の行の上の行へ要件の識別子 `@req-<番号>` を 1 つ付けます。

- 番号は、リポのすべての `tests/features/` の `.feature` で Rule に付いた識別子の、最大の番号に 1 を足した値にする。`libs/` の `.feature` の識別子も数える
- 最大の番号は、`Rule:` の行の直前のタグの行だけから求める。doc string と step の文の中の `@req-…` は数えない。`interface-spec requirements` の出力は `libs/` の Rule を含まないので、最大の番号の確認に使わない
- `plugins/` と `actions/` の `.feature` に足すときは、Feature の名前が主題の名前と同じ `.feature` に足す。主題の決まりは `.claude/rules/pages-site.md` の「機能要件」の項目にある
- 計画の区分が「変更」の Rule は、`Rule:` の文を書き換え、識別子は変更しない。「廃止」の Rule は、`Rule:` と一緒に識別子も削除する。廃止した番号が、次に足す Rule に付くことはある
- 識別子は、計画・決定のカード・利用者への報告に記載しない

テストの結果は、Allure の `layer` のラベルに、テストレベルの値を持ちます。テストレポートの「テストのピラミッド」と、`layer` でまとめる時間のグラフが、このラベルで集まります。
`allurerc.mjs` の `charts` の `layers` には、5.1.6 の段落の段の順のとおりに、下の段から並べます。
テストレベルは、テストのファイルごとに、各 project の root の `test-levels.txt` で決めます。テストに `layer()` を書きません。

### 表の書き方

```text
# テストレベルの表。決まりは .claude/rules/test-conventions.md の「テストレベル」
component cli/src/
component-integration cli/src/infra/tests/
component cli/src/infra/tests/gitignore-spec.test.ts
```

| 決め | 内容 |
|---|---|
| 1 行 | `<テストレベル> <project の root からのパス>`。`#` で始まる行と空行は読まない |
| パス | `/` で終わるとディレクトリで、その下のファイルすべてに当たる。`/` で終わらないと、そのファイルだけに当たる |
| 当たる規則が複数 | パスの長い規則を採る。ディレクトリの既定を書き、違うファイルだけを足す |
| テストレベルの綴り | 小文字の `component`・`component-integration`・`system`・`system-integration`。グラフは値をそのまま集めるので、`Component` は別のテストレベルになる |

テストのファイルを足すときは、当たる規則があるかを見ます。無ければ、表に行を足します。
表は nx の `production` と version plan の確かめから外しています。直しても、ほかの project のキャッシュは外れず、version plan も要りません。

### 付ける所

| 枠組み | 付ける所 |
|---|---|
| vitest | `libs/interface-spec/src/vitest/report-labels.ts` の `reportLabelsListener` |
| pytest | `.githooks/tests/conftest.py`・`libs/interface-spec/docs/tests/conftest.py` の `_layer` |
| bash | `.githooks/scripts/test_report/allure-result.sh` の `allure_result_layer`（bats の formatter と `run.sh` が呼ぶ） |

テストが自分で `layer` を付けたときは、表のテストレベルを足しません。vitest は結果のラベル、pytest は `@allure.label("layer", …)` の印で見分けます。

### 抜けを止める

pre-commit の hook `check-test-levels`（`.githooks/pre-commit/check-test-levels.py`）が、次のものを止めます。

| 起きること | 出る文言 |
|---|---|
| テストレベルの決まらないテストのファイルがある | `<ファイル>: test level is not decided` |
| テストレベルの綴りが違う | `<表>:<行>: test level '…' is not one of component, component-integration, system-integration, system` |
| 1 行が 2 つの欄に分かれない | `<表>:<行>: line is not '<test level> <path>'` |
| どのテストのファイルにも採られない規則がある | `<表>:<行>: no test file matches '…'` |

hook は文言を `error: <文言>` の形で 1 行ずつ表示し、最後の `note:` の行で表と決まりの場所を示します。
見るテストのファイルは、`*.test.ts`・`*.test.mjs`・`*.bats`・`test_*.py` です。
`project.json` を持つ project に属さないファイルは見ません。project は、テストのファイルからいちばん近い `project.json` のディレクトリです。ラベルの書き手と同じ決め方です。

## 重大度

テストの結果は、Allure の重大度のラベル（severity）を持ちます。テストレポートの重大度ごとのグラフと、失敗の分類の中の並びが、このラベルで分かれます。
段階は、テストが落ちたときに利用者の側に起きることで決めます。値はテストの場所と `verifies` の ID から決まるので、ふだんはテストに書きません。

段階は、次の表を順の 1 から読み、最初に当てはまった行で決めます。

| 順 | 段階 | 当てるテスト |
|---|---|---|
| 1 | minor | リポの開発のためだけのテスト。project が `githooks`・`interface-spec` |
| 2 | blocker | 落ちると配れないテスト。target が `test-release`、project が `nx-release` |
| 3 | critical | 定義書の振る舞いの項目を確かめるテスト。`verifies` で ID を持つ（vitest だけ） |
| 4 | normal | 配布物のそのほかのテスト |
| — | trivial | 場所からは付けない。テストに書いたときだけ |

- interface-spec の `verifies` は、`verifies` 自身を確かめるための見本の ID なので、minor になる
- blocker のテストスイートにある、`verifies` を持つテストは blocker になる

表と違う段階が要るテストは、段階をテストに書きます。書いた段階が常に優先され、場所からは足しません。

| 枠組み | 書き方 |
|---|---|
| vitest | `allure-js-commons` の `severity()` を本体で呼ぶ（`await severity(Severity.TRIVIAL)`） |
| pytest | `@allure.severity(allure.severity_level.TRIVIAL)` の印を、関数・クラス・`pytestmark` のどれかに付ける |
| bats | `@test` の本体で `severity <段階>` を呼ぶ。その `@test` だけに当たる |

pytest では `allure.dynamic.severity()` を使いません。conftest が付ける段階と合わせて値が 2 つになり、グラフは最初の値、分類は最後の値を読むので、食い違います。
`severity` は、5 つの段階のほかの値を受けると、理由を stderr に出して止めます。

| 枠組み | 付ける所 |
|---|---|
| vitest | `libs/interface-spec/src/vitest/report-labels.ts` の `severityOf`。`reportLabelsListener` が、severity の無い結果にだけ足す |
| pytest | `.githooks/tests/conftest.py`・`libs/interface-spec/docs/tests/conftest.py`。どちらも minor の project のテストスイートだけで動くので、印の無いテストに minor を足す |
| bash | `.githooks/scripts/test_report/allure-result.sh` の `allure_result_severity_default` |

失敗の分類は、`allurerc.mjs` の `categories` で、不安定なテスト・製品の不具合・テストの不具合に分けます。
分け方の決まりは、`specs/030-allure-test-report/contracts/test-report.md` の「レポートの失敗の分類」にあります。
どの分類も、`groupBy: [{ label: "epic" }, "severity"]` で、project の下を重大度で分けて並べます。

## step

テストの本体を、名前の付いた Allure の step に分けます。テストレポートで、落ちたテストがどの操作で落ちたか、通ったテストがどの手順を通ったかを読むためです。

| テスト | 書き方 |
|---|---|
| vitest（本体が async） | `await step('CLI を動かす', async () => { … })` |
| vitest（本体が同期） | `stepSync('出力を比べる', () => { … })` |
| pytest | `with allure.step("出力を比べる"):` |

`step`・`stepSync` は `libs/interface-spec/src/vitest/step.ts` にあります。nx のテストスイートの外では Allure を呼ばず、本体を呼ぶだけです。

| 決め | 内容 |
|---|---|
| 名前 | 「何を・どうする」の日本語にする。例:「pre-commit の check-root-entries.sh を動かす」「標準出力を比べる」「git のリポを用意する」 |
| 分け方 | 操作（準備・動かす・呼ぶ）と確かめを、分けられるなら別の step にする。1 行のテストは 1 つの step でよい |
| 確かめ | `expect`・`assert` は確かめの step の中に置く。allure-vitest が `expect()` から作る自動の step は、その下に入る |
| 名前に入れないもの | 実行ごとに変わる値（一時のパス・時刻） |
| 共通の関数 | テストが共通で呼ぶ関数は、関数の中に step を持つ。`.githooks/tests/conftest.py` の `run_script`・`git`・`git_rev_parse`・`git_repo` が返す関数がそうなっている |

pytest の fixture の準備の中で呼んだ step は、レポートの「セットアップ」に出て、テストの step に数えません。テストの本体にも step を書きます。
vitest の `beforeAll`・`beforeEach` の中では step を呼びません。allure-vitest は、そこで呼んだ step をテストの step に数えます。`beforeAll` なら suite のすべてのテストに写り、本体に step の無いテストも gate を通ります。
Allure の runtime を差し替えて確かめるテストでは、差し替えの間の step が本物の reporter に届きません。step は差し替えの外で書きます。

### step の無いテストを止める

テストスイートの最後で、`.githooks/scripts/test_report/step-gate.sh` が Allure の quality gate（`step-gate.mjs`）をかけます。
passed のテストのうち、名前の付いた step を 1 つも持たないものがあれば、テストスイートが落ちます。

| 起きること | 出る文言 |
|---|---|
| 名前の付いた step を持たない passed のテストがある | `名前の付いた step を持たない passed のテストが N 件あります` と、テストの完全な名前（parametrize の行は値を添える） |

- 数えるのは、名前が `expect(` で始まらない step で、入れ子の中も数える。添付は数えない
- 落ちたテストと skip は見ない。最初の step の前で止まることがあり、欠けと見分けられないため
- gate を置いたテストスイートは、次のとおり
  - githooks の 4 本（`run.sh`）
  - `text-rules`・`ja-writing`・`workflow-core`・`pecot-actions` の `test-unit`
  - `interface-spec:test-unit`・`test-site`
  - `pecot-workflow:test-cli`・`test-hooks`・`test-skills`・`test-release`
  - `pecot-visual:test-cli`・`test-slidev`
  - `pecot-tools:test-cli`
  - `pecot-coordinator:test-skills`
  - `nx-release:test-unit`
- ほかのテストスイートは、テストに step を書き終えたら、コマンドの最後に gate を足す

## シナリオの書式

シナリオを `.feature` に記述しないテスト（vitest・pytest・bats）の本体を、Given・When・Then の 3 種類の step に分けます。利用者と合意したシナリオを、テストとテストレポートでそのまま読めるようにするためです。
題と説明の決まりは変わりません。step の名前の先頭の目印（`Given:` など）は、このリポ独自の決まりです。Allure・vitest・pytest・bats のどれにも、Given・When・Then の標準の目印はありません。

| 部分 | 名前の形式 | 例 |
|---|---|---|
| Given | `Given: <状態の 1 文>` | `Given: ボードに Ready の Issue が 2 件ある` |
| When | `When: <操作の 1 文>` | `When: board_show を呼び出す` |
| Then | `Then: <期待結果の 1 文>` | `Then: 2 件を番号の順に返す` |

- 3 種類の step を 1 つ以上ずつ、Given・When・Then の順に配置する
- 同じ種類の step は、続けて複数配置できる。When → Then → When → Then のように、Then の後に When を再び配置する場合は、テストを分割する
- step の中に、`step`・`stepSync`・`allure.step` の名前付きの step を入れ子で配置できる。入れ子の step には目印を付与しない
- 目印の後の文は、題と同じく、コードの中の名前を知らなくても読める日本語で書く

```ts
it('Ready の Issue が 2 件あると、番号の順に並べて返す', async () => {
  explains('board_show の一覧の並びのテストです。Ready の Issue が複数ある場合に、番号の小さい順に返すことを確認します。')
  const board = await givenStep('ボードに Ready の Issue が 2 件ある', () => makeBoard([12, 7]))
  const result = await whenStep('board_show を呼び出す', () => boardShow(board))
  await thenStep('2 件を番号の順に返す', () => {
    expect(result.items.map((item) => item.number)).toEqual([7, 12])
  })
})
```

### 補助

| テスト | 補助 | 書き方 |
|---|---|---|
| vitest | `libs/interface-spec/src/vitest/step.ts` の `givenStep`・`whenStep`・`thenStep` と、同期の版の `givenStepSync`・`whenStepSync`・`thenStepSync` | `await givenStep('…', async () => { … })` |
| pytest | `.githooks/scripts/test_report/pytest/scenario.py` の `given_step`・`when_step`・`then_step` | `with given_step("…"):`。`from scenario import given_step` で読み込む |
| bats | `.githooks/scripts/test_report/bats/pecot-bats/load.bash` の `given_step`・`when_step`・`then_step` | `given_step "…"`。呼び出した所から、次の目印かテストの終わりまでを 1 つの step にする |

- 補助には、目印を含めない名前を渡す。補助が目印を付与する
- 例外を確かめる vitest のテストは、When で `outcomeOf`・`settledOf` を使い、結果か例外を値として受ける。Then で `replay`・`replayAsync` に渡し、例外を投げ直して今の matcher で確かめる。補助は `libs/interface-spec/src/vitest/outcome.ts` にある
- pytest の補助の置き場は、githooks では `.githooks/tests/run.sh` が環境変数 `PYTHONPATH` に加える
- interface-spec の docs では、`libs/interface-spec/docs/pyproject.toml` が pytest の `pythonpath` に加える
- bats の補助は、nx のテストスイートの中でだけ fd 3 に `# pecot-step: <開始の時刻（ミリ秒）> Given: <名前>` の行を書く
- formatter（`allure-formatter.sh`）は、この行から step を作る。テストが失敗したときは、最後に開始した step を失敗にする

### 書式を守らないテストを止める

| テスト | 止めるもの | 対象 |
|---|---|---|
| vitest | ESLint の規則 `test-scenario/steps`（`libs/interface-spec/src/eslint/scenario-steps.ts`） | すべての project。各 project の eslint の設定で `scenarioStepsConfig(files)` を読み込む |
| pytest | hook `check-pytest-scenarios`（`.githooks/pre-commit/check-pytest-scenarios.py`） | すべての project。hook の `files` が `test_*.py` を選ぶ |
| bats | hook `check-bats-scenarios`（`.githooks/pre-commit/check-bats-scenarios.py`） | すべての project。hook の `files` が `.bats` を選ぶ |
| テストスイートの結果 | step gate（`step-gate.mjs`）の規則 `scenario` | すべての project の passed のテスト |
| シナリオ（`.feature`） | hook `check-features`（`.githooks/pre-commit/check-features.mjs`）。「シナリオの書式（Gherkin）」の節 | すべての project。hook の `files` が `tests/features/` の下の `.feature` を選ぶ |

- ESLint の規則と hook は、`it`・`test`・`def test_`・`@test` の本体の補助の呼び出しを数える。続けて並ぶ同じ種類の呼び出しは、1 つとして数える
- 本体が同じファイルの関数を呼び出すだけのテスト（表を回すテストの共通の関数など）は、その関数の中の補助の呼び出しを数える
- 関数を同じファイルの中で読めないときは、その関数の名前を表示して止める
- step gate は、passed のテストのいちばん外の step の名前を見る。落ちたテストと skip は見ない
- 新しい project は、eslint の設定で `scenarioStepsConfig` を読み込む
- pecot-visual の bats のテストスイートは step gate を呼び出さない

| 起きること | 出る文言 |
|---|---|
| 3 種類のうち欠けた step がある | `missing Then step`・`missing Given and Then steps`・`missing Given, When and Then steps` |
| 本体が呼び出す関数を同じファイルで読めない | 上の文言の後ろに `; cannot read function 'x' in this file` |
| 順序が違う | `steps out of order: When, Given, Then; expected Given, When, Then` |
| step gate で 3 種類がそろわない passed のテストがある | `N passed test(s) lack top-level Given, When and Then steps` と、テストごとの `<名前>: missing Then` |
| bats の引用符・`$(…)`・`${…}`・heredoc が、ファイルの終わりまで閉じない | `a quote, $(...), ${...} or heredoc is not closed by the end of the file; tests after this line are not checked` |

閉じない行の文言を除き、文言の後ろには `(see "シナリオの書式" in .claude/rules/test-conventions.md)` が付きます。
閉じない行の文言は、閉じない状態が始まった行を示します。その行より後ろの `@test` は確認されません。
hook は `error: <パス>:<行>: <題>: <文言>` の形で表示し、ESLint は規則の位置に文言を表示します。

## シナリオの書式（Gherkin）

シナリオのテストを作成するシナリオは、Gherkin の `.feature` に記述し、Cucumber.js で実行します。各 project の `tests/features/` に配置します（pecot-workflow は `plugins/pecot-workflow/cli/tests/features/`）。

```gherkin
@system @eval
Feature: w-quick

  Scenario: 小さな修正を頼むと、Issue と計画のコメントがテスト環境のリポに作成される
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    When 利用者が次の依頼を送る
      """
      README の誤字を直す Issue を作って、すぐに着手してください
      """
    Then テスト環境のリポに Issue が 1 件作成され、ボードの進行の欄が Active になる
    And Issue に計画のコメントが投稿される
```

- 1 つのファイルに複数の Scenario を記述できる。Scenario の名前は、1 つのファイルの中で重ねない
- テストレベルのタグを、Scenario か Feature に 1 つ付与する。タグは `@component`・`@component-integration`・`@system`・`@system-integration` のどれかにする。`@eval` は、`@system` と一緒にだけ付与する
- When の step の doc string が、起点への入力になる。起点がスキルなら子のセッションに入力する依頼の文、利用者が打つコマンドならその行を記述する。ほかの step の文は起点に入力しない
- 判定の手段は step 定義が決める。`@eval` の無い Scenario の step 定義は、Then を観測できるいちばん低いテストレベルを実行し、1 回の assert で判定する
- `@eval` の Scenario の step 定義は、プラグインを読み込む 1 通りだけで `claude plugin eval` を 3 回実行する。子と llm の grader のモデルは固定し、1 回のコマンドの費用に上限を設ける。When の doc string が依頼、Then が採点の基準になる
- eval の score は、実行ごとの grader の通過の割合の平均にする。この score を `--threshold`（1）と比べて、合否を決める
- Cucumber.js の profile は 2 つある。普段の profile は `not @eval` の Scenario を、eval の profile は `@eval` の Scenario を実行する
- `test-features-system` は、`@eval` の無い Scenario を実行する。そのうち、記録の無い Scenario と、記録の後に読み込んだファイルの変わった Scenario を選ぶ。全件は `--all` で実行する
- `test-features-eval` は、main との分岐点から `skills/<スキル>/` の下が変わったスキルの `@eval` を選び、1 度だけ実行する。記録が main との分岐点の記録と違う Scenario は、このブランチで実行済みとして選ばない。実行し直すのは、利用者が実行し直しを指示したときだけにする（`--rerun`）。全件は `--all` で実行する（モデルを変えたときなど）
- eval が不合格になったら、trace を読んで原因を確かめ、原因のスキルの文・判定・用意した状態を同じ PR で直す。eval の結果と原因は PR に書かず、score は実行の記録にだけ残す
- 1 つの Scenario は `<ファイル>:<行>` で選ぶ。nx 経由では、`--` の後に置く（`pnpm exec nx run <project>:test-features-system -- <ファイル>:<行>`）。`--` の前に置くと、nx が引数を受け取り、シナリオの実行に渡らない
- `test-features-records` は、記録を Allure の結果にする。シナリオは実行しない。記録の無い Scenario は skipped になる
- 実行の記録は、`.feature` ごとに 1 つのファイル `features/runs/<名前>.json` に記述する。中身は Scenario の名前ごとの結果
- ステップ定義は Cucumber.js の `Given`・`When`・`Then` で記述し、包む層を作らない

### 書式を守らない `.feature` を止める

`tests/features/` の下の `.feature` は、pre-commit の hook `check-features` が止めます。本体は `.githooks/pre-commit/check-features.mjs` です。
hook は、`@cucumber/gherkin` で読み、Cucumber.js が実行する単位（pickle）で判定します。
要件の識別子の重複は、渡したファイルのほかに、root の下のすべての `tests/features/` の `.feature` を読んで確かめます。
root の既定はリポのルートで、`--root <dir>` で替えます。

- `Background` の step は、Scenario の step の前に並べて数える。`Rule` の中の `Background` も同じ
- `And`・`But` の step は、直前の step と同じ種類として数える
- `Scenario Outline` は、`Examples` の行ごとに Scenario 1 つと数える

| 起きること | 出る文言 |
|---|---|
| Gherkin として読めない | `cannot parse: …` |
| Feature が無い | `no Feature` |
| Scenario が 1 つも無い | `found 0 scenarios; write a Scenario` |
| Scenario の名前が重なる | `scenario name '…' is already used at line N` |
| テストレベルのタグが 1 つでない | `scenario needs exactly 1 test level tag of …; found none` など |
| `@eval` が `@system` と一緒でない | `@eval is allowed only with @system` |
| 3 種類のうち欠けた step がある | `missing Given step`・`missing When and Then steps` など |
| 順序が違う | `steps out of order: Given, Then, When; expected Given, When, Then` |
| 種類の決まらない step がある（`*` の step、Scenario の先頭の `And`・`But`） | `step '* …' has no Given, When or Then kind` |
| When の step に doc string が無い | `When step 'When …' has no doc string` |
| `@eval` の無い Scenario が、子のエージェントを起動する | `step '…' loads a child agent; tag the scenario @eval`・`When step '…' starts a child agent; tag the scenario @eval` |
| 要件の識別子 `@req-…` が `@req-<3 桁以上の数>` の形でない | `requirement id must be @req-<number>` |
| 要件の識別子が Feature・Scenario・Examples に付いている | `requirement id belongs on a Rule` |
| 1 つの Rule に要件の識別子が 2 つ以上ある | `requirement id must be 1 per Rule` |
| 要件の識別子が、ほかの Rule と重なる | `requirement id '@req-…' is also used at <ファイル>:<行>` |

文言の後ろには `(see "シナリオの書式（Gherkin）" in .claude/rules/test-conventions.md)` が付きます。
hook は `error: <パス>:<行>: <文言>` の形で表示します。

## テストから bash を呼ぶ

`bash -c` に値を渡しません。スクリプトの文字列に埋め込むことも、`-c` の後ろの位置引数に並べることもしません。

- 手順はファイルに書き、`bash <ファイル> <引数…>` で起動する
- hooks のテストは `tests/hooks/_helpers/run.ts` の `runShell` を使う
- ライブラリの関数は、各 project の `call-bash-function.sh` で呼ぶ
- コマンドの場所は、bash の `command -v` でなく、Node で `PATH` を探して求める

CodeQL は、`-c` を持つ引数の配列の全要素を、シェルが解釈する文字列とみなします。位置引数に置いた安全な値でも、パスなら alert になり、`code_scanning` のルールでマージが止まります。

## bash のテスト

bash のテストは、bats（bats-core）で書きます。

### bats

テストのファイルは `*.bats` にし、`@test` 1 つがテストレポートの 1 件になります。確かめは bats-assert の `assert_*`・`refute_*` で書きます。
ライブラリは、bats の文書のとおり `setup` で `bats_load_library pecot-bats` と読みます。`pecot-bats` が、bats-support・bats-assert と、`explains`・添付の関数を読みます。

```bash
setup() {
    bats_load_library pecot-bats
}

@test "同じ measure の出力を比べると、PASS と判定する" {
    explains "同じ内容の measure 出力 2 つを比べるテストです。終了コード 0 の PASS と出力されることを確認します。"
    run node "$COMPARE" "$BEFORE" "$AFTER"
    assert_success
}
```

| 決め | 内容 |
|---|---|
| 題 | vitest の `it` の題と同じ形にする。1 つのファイルの中で同じ題を使わない。重なると bats がファイルを読み込まずに止める |
| 説明 | 本体の先頭で `explains` を 1 回呼び、「説明の書き方」の形の文字列を 1 行のリテラルで渡す。`bats_test_function` で作るテストは、呼ぶ関数の本体の先頭で呼ぶ |
| 前提の崩れ | `setup_file`・`setup` の失敗は、そのまま落とす。ファイルの単位の失敗は broken になる |
| 並列 | `@test` は、bats の `--jobs` で同時に動く。ほかの `@test` の結果や動く順に頼らない。書き込みは `$BATS_TEST_TMPDIR` にする。ファイルのすべての `@test` の後の確かめは `teardown_file` に書く |
| 添付 | 子プロセスを動かして判定する `@test` は、`run` の代わりに `run_attached` を使う。判定に読むファイルは、`read_output`（中身を出して添付）か `attach_file`（node などに読ませるファイル）で添付する。`read_output` は、`run read_output <ファイル>` の後に `assert_success` を置くか、`x="$(read_output <ファイル>)"` の単独の代入で受けてから判定に使い、読めないときに `@test` を落とす。関数を直に呼ぶ `run` は添付しない（FR-007c の対象外）。既定の `run` は stderr を `$output` に入れるので、両方を含む出力が stdout の名前で添付される。分けるには `--separate-stderr` を渡す。`setup_file`・`teardown_file` では添付しない。そこで動かした子プロセスの出力は、判定する `@test` で `read_output`・`attach_file` で添付する |
| 動かし方 | `.githooks/scripts/test_report/bats/run.sh <ファイル>...`。nx のテストスイートでは、`run-tests.sh` が `PECOT_REPORT_RESULTS` を付けて呼ぶ。`--jobs` に要る GNU parallel は、dev container に入っている |
| 版 | root の `package.json` の `bats`・`bats-assert`・`bats-support`。上げたら `.githooks/tests/test_bats_report.py` を全量で動かす。formatter が bats の拡張 TAP を読むため |

`explains` は、nx のテストスイートの中でだけ説明を formatter に渡します。説明の無い passed の `@test` があると、`run.sh` がファイルと題を並べてテストスイートを落とします。

## 振る舞いの項目とテストを双方向に追跡する

項目へのつなぎは、要件とテストの双方向の追跡とカバレッジの考え方に従います。

| 考え方 | このリポでの形 |
|---|---|
| 要件から確かめる手段へたどれる | テストが、振る舞いの項目の ID を名指しする |
| 確かめる手段の無い要件を残さない | テストの無い項目を、つなぎの確認が止める |
| 要件に無いものを指す手段を残さない | 定義書に無い ID を、つなぎの確認が止める |
| 結果から要件へたどれる | テストレポートが、項目の ID ごとにつないだテストと合否を並べる。定義書のサイトの機能要件の表から、その ID の絞り込みへつながる |

つなぎの確認は ID の有無だけを見ます。テストが項目の中身を確かめていることは、レビューで見ます。
