---
paths:
  - "**/*.test.ts"
  - "libs/nx-release/tests/*.test.mjs"
  - "**/test_*.py"
  - "**/*.bats"
  - "**/features/*.feature"
  - "**/test-levels.txt"
---

# テストの分け方とテストレベル

## テストの分け方

テストは、出典のある次の 2 つの分け方だけで分けます。手動テスト（人の目視で合否を判定する確認）は設けません。

| 分け方 | 区分 | 出典 |
|---|---|---|
| 合否を決めるもの | 自動テスト（テストのコードの assert）・eval（`graders/` の言葉の基準による採点） | 自動テストは ISTQB の用語集。eval は Claude Code の `claude plugin eval` |
| テストレベル | コンポーネントテスト・コンポーネント統合テスト・システムテスト・システム統合テスト | ISTQB（JSTQB）の Foundation Level シラバス v4.0.1 の「2.2.1 テストレベル」（28 ページ） |

- シナリオごとのテストの選び方と、テストレベルごとの決まりは、feature-files.md の同じ名前の節に従う
  - ファイルは `plugins/pecot-workflow/skills/w-active/references/feature-files.md`
- エージェントが指示として読む文書（SKILL.md・CLAUDE.md・`.claude/rules/` など）を読むテストは、文書の外で決まる値との照合だけを作成する
  - 値は、リンク先のファイル・ツール名・frontmatter のキーなど
  - 文書の語や見出しの順を照合するテストは作成しない
- シラバスの受け入れテストは使わない

## テストレベルの決め方

テストレベルは、テストの役割で決めます。作り方（実物を起動するか、部品をいくつつなぐか）では決めません。

| テストレベル | 値 | シラバスの定義 | 役割 | 例 |
|---|---|---|---|---|
| コンポーネントテスト | `component` | コンポーネントを単独でテストする | 関数・モジュールを 1 つだけ確かめる。リポの文書や設定の形を読む静的な確認も含む | ドメインの関数、SKILL.md の参照の確認、ESLint の `RuleTester` |
| コンポーネント統合テスト | `component-integration` | コンポーネント間のインタフェースと相互作用をテストする | 製品の中の 2 つ以上のコンポーネントのつながりを確かめる | hook を一時の git のリポで実行する、MCP ツールを GitHub サーバのテストダブルで呼び出す |
| システムテスト | `system` | システム全体の振る舞いと能力をテストする | 外部のシステムの影響を受けずに、製品自身の振る舞いを、利用者が使う起点から確かめる | build した CLI を子プロセスで実行する、pecot-actions のワークフローを GitHub の影響を受けない形で動かす |
| システム統合テスト | `system-integration` | テスト対象のシステムと、ほかのシステム・外部のサービスとのインタフェースをテストする | 外部のシステムの実物かテスト環境（`pecotcraft/pecot-sandbox` など）とつないで、製品と外部のシステムのやり取りが通ることを確かめる | テスト環境のリポで pecot-actions のワークフローを動かす、テスト環境のリポに PR を作成する |

- システムテストとシステム統合テストは役割が違い、片方でもう片方を代えられない。外部のシステムとやり取りする機能は、両方を作る
- システムテストは、外部のシステムをすべてテストダブルに替える。テストが作った一時のリポや模擬の registry で動かすときも、git・npm・pnpm などの実物を使わない
  - エージェントが指示として読む文書のシナリオで起動する子の Claude Code は、文書を動かす環境なので替えない
- eval は eval として扱い、システムテストとは別のものにする。この節の役割と「システム統合テストを作る基準」は、eval に当てない
- 外部のシステムとして数えるのは、製品の依存の外で別に導入するもの（git・Chromium・jq・npm の CLI・aws など）と外部のサービス（GitHub・AWS など）だけにする。node_modules の依存（allure・textlint など）は製品のコンポーネントとし、OS に付属するコマンド（coreutils・grep・tar など）は数えない
  - LibreOffice・Sphinx・pnpm の CLI も、製品の依存の外で別に導入するものに数える
- テスト環境のリポとボードにつなぐ Scenario（`@github`）は、やり取りを確かめる役割なので `@system-integration` にする。ほかのタグは hook `check-features` が止める
- 製品の結果を外部のシステムが作る操作は、システムテストではテストダブルに替え、実物が返す出力の中身をシステム統合テストで確かめる
  - 例は、Chromium・LibreOffice での描画、Sphinx でのサイトの生成、jq のフィルタ
- 外部のシステムの実物を使い、製品が結果を読まず、出力の中身も確かめないテストは、どの役割にも合わない
  - 外部のシステムをテストダブルに替えてシステムテストにするか、やり取りか出力の中身を確かめるシステム統合テストに分けて作り直す
- テストが作った一時のリポでも、製品が実物の git などに要求を渡し、返った結果やエラーを製品が読んで動きを変えることを確かめるテストは、システム統合テストにする
  - 表のコンポーネント統合テストの例（hook を一時の git のリポで実行する）は、git の結果を製品が読まないテストに当たる
- 外部のシステムをテストダブルに替えたテストは、システム統合テストにしない。製品全体の振る舞いを確かめるならシステムテスト、部品のつながりを確かめるならコンポーネント統合テストにする
- テストダブルそのものをテストするファイルは、コンポーネント統合テストにする
- 1 つのファイルにテストレベルの違うケースがあるときは、ピラミッドのいちばん上の段のテストレベルにする。段は下から `component`・`component-integration`・`system`・`system-integration` の順
  - 段の根拠は、feature-files.md の「シナリオごとのテストの選び方」にある
- ディレクトリの名前（`tests/e2e` など）は、テストレベルの根拠にしない

### システム統合テストを作る基準

システム統合テストは、製品が外部のシステムとやり取りする操作の種類ごとに作ります。
1 つのテストで、次のことを確かめます。

- 製品が渡す要求を、実物が製品の想定どおりに受け付けて返すこと
- 製品が中身を読んで動きを変えるエラー（`already exists` など）を、実物が想定どおりに返すこと
- 製品の結果を外部のシステムが作る操作では、実物が返す出力の中身が想定どおりであること

計画の Rule ごとに、作るテストレベルを次のとおり決めます。

| Rule の振る舞い | 作るテスト |
|---|---|
| 外部のシステムとのやり取りを含み、やり取りの操作か、読むエラーを新しく足す・変える | システムテストとシステム統合テストの両方 |
| 製品の結果を外部のシステムが作る操作で、渡す入力か、期待する出力の中身を変える | システムテストとシステム統合テストの両方 |
| 外部のシステムとのやり取りを変えない（読んだ結果の並べ方・表示だけを変えるなど） | システム統合テストを作らない。コンポーネントテスト・コンポーネント統合テスト・システムテストから、feature-files.md の「シナリオごとのテストの選び方」で 1 つを選ぶ |

## 実行する時期

システム統合テストは、PR の CI とマージキューでは実行せず、main へのマージの後に実行します。ほかのテストレベルのテストは、PR の CI とマージキューで実行します。

- 範囲は環境変数 `PECOT_TEST_LEVELS` で指定する。設定しないか空にすると、すべてのテストレベルを実行する

  | 値 | 実行するテスト | 指定するワークフロー |
  |---|---|---|
  | `exclude-system-integration` | システム統合テスト以外 | `ci.yml` |
  | `only-system-integration` | システム統合テストだけ | `system-integration.yml` |

- 範囲に含むテストは、vitest と bats では `test-levels.txt` の行で、`.feature` では Scenario のタグで決まる。pytest のテストスイートは、システム統合テストを持たない
- システム統合テストのファイル（`.feature` は除く）を足したら、実行する target の `metadata.systemIntegrationTests` に宣言する。書き方は `.claude/rules/nx-inputs.md`

## 実行するテストスイート

- テスト環境を使う Scenario は、外部のシステムごとの target（`test-features-github`・`test-features-aws`）で実行する
- この target を持つ project は、システムテストとシステム統合テストの Scenario を、その target だけで実行する。その project の `test-features` は、どちらも実行しない
  - ci だけは例外にする。`ci:test-features-github` は `@github` の Scenario だけを、`ci:test-features-aws` は `@aws` の Scenario だけを実行する。ほかの Scenario は、`ci:test-features` が実行する
- pecot-visual と text-rules は、テスト環境につなぐ target を持たない。システムテストとシステム統合テストの Scenario は `test-features` が実行する
- workflow-core・scenario-runs・githooks・ja-writing・nx-release・docs-site も、テスト環境につなぐ target を持たない。使用する外部のシステムは、テストを実行する環境に導入したコマンド（git・Sphinx など）である。システムテストとシステム統合テストの Scenario は、`test-features` が実行する
- `ci:test-features` の、MCP サーバのリリースの処理の Scenario は、npm の実物で依存を解決するので、npm のレジストリにも接続する

## test-levels.txt

テストレベルは、テストのファイルごとに、各 project の root の `test-levels.txt` で決めます。結果の Allure の `layer` のラベルに、この値が入ります。

```text
# テストレベルの表。決まりは .claude/rules/test-levels.md の「test-levels.txt」
component cli/src/
component-integration cli/src/infra/tests/
component cli/src/infra/tests/gitignore-spec.test.ts
```

- 1 行は `<テストレベル> <project の root からのパス>` にする。`#` で始まる行と空行は読まない
- `/` で終わるパスはディレクトリの下のすべてのファイルに、`/` で終わらないパスはそのファイルだけに当たる
- 1 つのファイルに複数の行が当たるときは、パスの長い行を採る。ディレクトリの既定を書き、違うファイルだけを足す
- テストレベルは小文字で綴る。グラフは値をそのまま集めるので、`Component` は別のテストレベルになる
- テストのファイルを足したら、当たる行があるかを見る。無ければ行を足す。抜けは hook `check-test-levels` が止める
- テストに `layer()` を書かない。テストが自分で `layer` を付けたときは、表の値は足されない
- 表は nx の `production` と version plan の確認から外してある。表を直しても、ほかの project のキャッシュは外れず、version plan も要らない
- `allurerc.mjs` の `charts` の `layers` は、ピラミッドの段の順に下の段から並べる
