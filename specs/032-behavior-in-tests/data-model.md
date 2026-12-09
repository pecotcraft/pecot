# Data Model: 振る舞いをテストだけで記述し、利用者と合意したシナリオを記述したテストから実装する

この Epic で扱うのは、テストのファイルと、リポに commit する記録のファイルだけで、データベースは使用しない。ここでは、それぞれの単位・配置・保持する値を記載する。

## テストの分け方

テストは、出典のある次の 2 つの分け方だけで分ける。この Epic で新しい分類は設けない。手動テスト（人の目視で合否を判定する確認）は設けない（FR-031）。

| 分け方 | 区分 | 出典 |
|---|---|---|
| 合否を決めるもの | 自動テスト（テストのコードの assert）・eval（`graders/` の言葉の基準による採点） | 自動テストは ISTQB の用語集。eval は Claude Code の `claude plugin eval` |
| 自動テストが動かす範囲（層） | unit・integration・e2e | `.claude/rules/test-conventions.md` の「テストの層」（『Software Engineering at Google』11 章、Fowler の「The Practical Test Pyramid」） |

### CUJ のテスト

CUJ のテストは、CUJ を 1 本記述した、e2e の層の自動テストを指す。分類の 1 つではなく、e2e の自動テストのうち CUJ を記述したものを呼ぶ名前とする。

- CUJ は `plugins/pecot-workflow/skills/w-help/references/cuj-run.md` の定義のとおり、利用者（人かエージェント）が製品の起点から始め、利用者が観測する結果で終わる操作フローとする。起点はスキルの起動・MCP のツールの呼び出し・hook の発火・利用者が打つコマンドのどれでもよい
- 配布物を、利用者と同じ起点に、利用者と同じ入力で動かし、利用者が観測する結果（作成された Issue・ボードの欄・ファイル・出力など）を値で判定する
- 書式は Gherkin にする。CUJ を記述しない自動テストは、題と step の書式にする（research の R1）

### eval と CUJ のテストの違い

違いは合否を決めるものにある。

| | CUJ のテスト | eval |
|---|---|---|
| 確かめること | 操作フローが観測結果に届いたか | Claude が作成した成果物（計画のコメント・Issue の本文・スライドなど）がどれだけよいか |
| 合否の決め方 | 観測結果の値を assert で判定する。1 回の実行で決まる | 言葉の基準で採点する。複数回の実行の通過率と、プラグインを読み込まない実行の通過率との差で決まる |
| 対象 | 起点が何であってもよい | Claude が成果物を作成するスキルだけ |

たとえば w-quick では、Issue と計画のコメントが作成されるかを CUJ のテストで、計画のコメントが Issue の要点を押さえているかを eval で確かめる。

### シナリオごとのテストの選び方

CUJ のテストは毎回の Issue に要るものではない。発見で合意したシナリオごとに、次の順で決める。

1. Then が Claude の成果物の質で、言葉の基準でしか採点できない → eval
2. Then が、途中を偽物に置き換えると観測できない → CUJ のテスト。変更したものが、実際のセッションや外のものとつないで初めて動くとき（SKILL.md・hook の設定・テンプレート・MCP のツールの説明など、Claude が読んで振る舞いを決めるもの、GitHub・ボードへの実際の書き込み、配布物の読み込み）に当たる
3. それ以外 → Then を観測できるいちばん低い層の自動テスト（unit・integration・e2e）

- 3 は、Fowler の「The Practical Test Pyramid」の「テストはピラミッドのできるだけ下に置く」に従う。上の層で確かめる振る舞いを、下の層で重ねて確かめない
- 発見そのものは、利用者が観測する振る舞いを変更する Issue でだけ行う（FR-009）。振る舞いを変更しない Issue では、シナリオもテストの追加も無く、今のテストがパスし続けることだけを確かめる

## 単位と配置

| 名前 | 単位 | 配置 | 担当者 |
|---|---|---|---|
| シナリオ | 1 つの振る舞いの具体例（前提・操作・結果） | 合意の前は返信の案、合意の後はテストだけ | 実装者が案を作成し、利用者が合意する |
| CUJ を記述しない自動テスト | `it`・`def test_`・`@test` の 1 件 | 各 project の今のテストのファイル | 実装者 |
| CUJ のテスト | 1 ファイルに 1 件の Scenario | `<プラグインの tests>/cuj/<名前>.feature` と、プラグインに固有のステップ定義 `<プラグインの tests>/cuj/steps/*.ts` | 実装者 |
| eval のケース | 1 ディレクトリに 1 件 | `<プラグインの tests>/evals/<ケース>/prompt.md`・`graders/*.md` | 実装者 |
| CUJ のテストと eval の実行の記録 | シナリオ 1 件につき 1 ファイル。実行のたびに上書きする | `<プラグインの tests>/cuj/runs/<名前>.json`・`<プラグインの tests>/evals/runs/<ケース>.json` | `libs/scenario-runs` の `record` |

`<プラグインの tests>` は、pecot-workflow・pecot-visual・pecot-tools では `plugins/<名前>/cli/tests`、pecot-coordinator では `plugins/pecot-coordinator/tests` とする。

## CUJ を記述しない自動テストの書式

| 部分 | 書き方 | 出典 |
|---|---|---|
| 題 | 今の規約のまま、「どのとき、どうするか」の 1 文 | `.claude/rules/test-conventions.md` |
| 説明 | 今の規約のまま、1〜2 文 | 同上 |
| Given | 名前が `Given:` と空白 1 つで始まる step。1 つ以上 | [contracts/scenario-format.md](contracts/scenario-format.md) |
| When | 名前が `When:` と空白 1 つで始まる step。1 つ以上 | 同上 |
| Then | 名前が `Then:` と空白 1 つで始まる step。1 つ以上 | 同上 |

- 3 つの部分は Given・When・Then の順に並べる。同じ種類の step を続けて複数配置できる
- 操作の無い純粋な関数のテストでも、関数の呼び出しを When の step に配置する

## CUJ のテストの書式

Gherkin の `.feature` に、Feature と Scenario を 1 つずつ記述する。

| 部分 | 内容 |
|---|---|
| Feature の題 | CUJ の対象のスキル・ツール・コマンドの名前 |
| Scenario の題 | 利用者が観測する結果を含む 1 文 |
| Given | 誰が（人かエージェントか、どの環境か）と、流す先（手元か検証用のリポ）。外へ書き込むなら、検証用のリポとボードを用意する |
| When | 起点（スキルの起動・MCP のツールの呼び出し・hook の発火・利用者が打つコマンド）。起点への入力（子のセッションに入力する依頼の文か、利用者が打つコマンドの行）は、この step の doc string にだけ記述する |
| Then | 観測結果。コマンドや子のセッションの出力と、ファイル・検証用のリポ・ボードの状態で確かめる |

- 文は日本語で記述し、キーワードは `Given`・`When`・`Then`・`And`・`But` を使う
- 複数のプラグインが使うステップ定義（プラグインの写し・子のセッションの起動・コマンドの実行・検証用のリポの用意）は `libs/scenario-runs/src/cucumber/steps/` に置き、プラグインに固有のステップ定義は各プラグインの `cuj/steps/` に置く

## eval のケース

`claude plugin eval init` の形に従う。前提・操作・結果は次のように対応させる。

| 部分 | 配置 |
|---|---|
| Given | `prompt.md` の frontmatter と scaffold |
| When | `prompt.md` の本文 |
| Then | `graders/*.md` |

## 実行の記録

CUJ のテストと eval の実行の記録は次の JSON にする。

```json
{
  "schema": 1,
  "kind": "cuj",
  "scenario": "plugins/pecot-workflow/cli/tests/cuj/w-quick-creates-issue.feature",
  "result": "passed",
  "commit": "1618d5c0000000000000000000000000000000000",
  "executed_at": "2026-12-07T10:00:00+09:00",
  "read_files": {
    "known": true,
    "files": [
      { "path": "plugins/pecot-workflow/skills/w-quick/SKILL.md", "blob": "9a1b..." }
    ]
  },
  "eval": null
}
```

| 欄 | 中身 |
|---|---|
| `schema` | 記録の形の版。今は 1 |
| `kind` | `cuj` か `eval` |
| `scenario` | CUJ のテストの `.feature` か、eval のケースのディレクトリの、リポのルートからのパス |
| `result` | `passed` か `failed`。eval では、通過率が閾値以上なら `passed` |
| `commit` | 実行したコミットの SHA。記録する `read_files.files` のどれかが作業ツリーで `HEAD` と違うときは、記録を中止する |
| `executed_at` | 実行を開始した日時（ISO 8601） |
| `read_files.known` | 読み込まれたファイルを求められたか。`false` のとき `files` は空で、毎回再実行の対象にする（FR-029） |
| `read_files.files` | 読み込まれたファイルのパスと、実行したコミットでの blob の SHA。パスの順に並べる |
| `eval` | eval のときだけ値を持つ。下の表 |

`eval` の欄は次の値を持つ。値は `claude plugin eval --json` の出力から写す。

| 欄 | 中身 |
|---|---|
| `runs` | 実行の回数 |
| `pass_rate` | 通過率（0〜1） |
| `threshold` | 通過の閾値 |
| `without_plugin_pass_rate` | プラグインを読み込まない実行の通過率（FR-024） |
| `previous_pass_rate` | 上書きの前の記録の `pass_rate`。前の記録が無ければ `null`（FR-025） |

### 読み込まれたファイルの求め方

| 取得元 | 記録するファイル |
|---|---|
| シナリオ | CUJ のテストの `.feature`・`libs/scenario-runs/src/cucumber/` の下・ステップ定義が呼ぶ `libs/scenario-runs/src/infra/` の `copy-plugin.ts` と `run-claude.ts`・そのプラグインの tests の `cuj/steps/` の下。シナリオとステップ定義と子の起動の仕方を書き換えたときに、再実行の対象に選ぶ |
| 起動のとき | プラグインの manifest（`.claude-plugin/plugin.json`）・すべての `SKILL.md`・`hooks/` と `agents/` の下のファイル・`.mcp.json`。これらは tool の呼び出しが無くても子のセッションに読み込まれる |
| `Read` の tool の呼び出し | 呼び出しの `file_path` のうち、作業ツリーのプラグインの写しの中にあるもの。写しのパスをリポのパスに戻して記録する |
| `Skill` の tool の呼び出し | 呼び出したスキルのディレクトリの下のすべてのファイル |
| MCP のツールの呼び出し | そのサーバを持つ nx project の build の入力（`production` と依存先の `^production`）に含まれるファイルと、`cli/templates/` の下のファイル。`nx show target inputs <project>:build-cli --json` の `files` で求め、`sharedGlobals` のファイルも含める。同梱するライブラリ（`libs/workflow-core`・`libs/text-rules`）は `^production` から入る。`cli/templates/` は `production` が除く `*.md` なので、別に加える |
| 利用者が打つコマンド | 先頭の語を `package.json` の `bin` で宣言した nx project のファイル。求め方は MCP のツールと同じ |

次の場合は、`read_files.known` を `false` にする。

- `stream-json` に `system` の `init` か `result` が無い
- 写しの中のファイルを `Bash`・`Grep`・`Glob` で読み込んだ
- pecot のサーバかコマンドを build する target を決められない

リリース版のテストレポートを作成するとき、CUJ のテストと eval の記録を Allure の結果のファイル（`*-result.json`）に変換する。

## 状態の移り変わり

| 対象 | トリガー | 変更後の状態 |
|---|---|---|
| シナリオ | 利用者が合意のカードで合意する | テストとして commit する。返信の案はその後に更新しない |
| テスト | 最初の commit（実装の前） | 失敗する。失敗の記録を PR の Verified に記載する |
| テスト | 実装の commit | パスする。パスの記録を PR の Verified に記載する |
| CUJ のテストと eval の記録 | 読み込まれたファイルのどれかの blob の SHA が今のコミットと違う | 再実行の対象になる（FR-028） |
| eval の記録 | リリースの前 | ファイルの比較に関わらず再実行の対象になる（FR-030） |
