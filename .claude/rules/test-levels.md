---
paths:
  - "**/*.test.ts"
  - "tools/ci/tests/*.test.mjs"
  - "**/test_*.py"
  - "**/*.bats"
  - "**/features/*.feature"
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

## テストレベルの決め方

テストレベルの定義と役割は、feature-files.md の「テストレベル」の節に従います。このリポジトリの例は、次のとおりです。

| テストレベル | 例 |
|---|---|
| コンポーネントテスト | ドメインの関数、SKILL.md の参照の確認、ESLint の `RuleTester`、リポの文書や設定の形を読む静的な確認 |
| コンポーネント統合テスト | hook を一時の git のリポで実行する、MCP ツールを GitHub サーバのテストダブルで呼び出す |
| システムテスト | build した CLI を子プロセスで実行する、pecot-actions のワークフローを GitHub の影響を受けない形で動かす |
| システム統合テスト | テスト環境のリポで pecot-actions のワークフローを動かす、テスト環境のリポに PR を作成する |

- システムテストでは、テストが作った一時のリポや模擬の registry で動かすときも、git・npm・pnpm などの実物を使わない
  - エージェントが指示として読む文書のシナリオで起動する子の Claude Code は、文書を動かす環境なので、テストダブルに替えない
- eval は eval として扱い、システムテストとは別のものにする。feature-files.md の「テストレベル」の役割と、この節の「システム統合テストを作る基準」は、eval に当てない
  - eval で合否を決めるテストも、計画で合意した Rule のシナリオとしてだけ作成する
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

計画の Rule ごとに作るテストレベルは、feature-files.md の「シナリオごとのテストの選び方」で決めます。

## 実行する時期

システム統合テストは、main へのマージの後に実行します。ほかのテストレベルのテストは、PR の CI とマージキューで実行します。
PR で追加したシステム統合テストは、マージの前にも、PR の CI かマージキューで実行します。

- 範囲は環境変数 `PECOT_TEST_LEVELS` で指定する。設定しないか空にすると、すべてのテストレベルを実行する

  | 値 | 実行するテスト | 指定するワークフロー |
  |---|---|---|
  | `exclude-system-integration` | システム統合テスト以外 | `ci.yml` |
  | `only-system-integration` | システム統合テストだけ | `system-integration.yml` と、`ci.yml` の追加したシステム統合テストの job |

- 範囲に含むテストは、vitest と bats ではテストのファイルのタグで、`.feature` では Scenario のタグで決まる。pytest のテストスイートは、システム統合テストを持たない
- システム統合テストのファイル（`.feature` は除く）を足したら、実行する target の `metadata.systemIntegrationTests` に宣言する。書き方は `.claude/rules/nx-inputs.md` にある。宣言の無いファイルは、hook `check-test-levels` が報告する

### PR で追加したシステム統合テスト

`ci.yml` は、PR で追加したシステム統合テストだけを、`tests (<project>:<target> (追加したシステム統合テスト))` の job で実行します。
追加したテストがパスしないと、必須チェックの `ci-result` が失敗します。

- base に無いテストを、追加したテストと判定する。処理は `tools/scenario-runs/src/added-tests.mjs` にある
  - `.feature` はシナリオの識別子で、vitest と bats はファイルとテストの名前の組で比べる
  - ほかのテストレベルからシステム統合テストに変更したテストは、追加と判定する
  - vitest と bats では、テストの名前を変更すると、追加と判定する
  - 別のファイルに移動したテストと、名前か識別子の一方だけを変更したシナリオは、追加と判定しない。`Examples` と `it.for` の行の追加も、追加と判定しない
- 実行する時期は、テストが接続する外部のシステムで決まる

  | 接続先 | 実行する時期 |
  |---|---|
  | GitHub と AWS 以外 | PR の CI |
  | GitHub | PR の CI。fork の PR では、マージキュー |
  | AWS | マージキュー |

- PR の CI を特定できないマージキューでは、追加したテストをすべて実行する
- 追加したテストのうち、パスした件数が足りないと、job は失敗する。スキップしたテストは、パスした件数に含めない
- bats のシステム統合テストは `@test` で記載する。`bats_test_function` のテストがあると、CI が追加したテストを判定できずに失敗する
- AWS の資源か権限の追加が必要なテストでは、`tools/ci/templates/ci-aws-reader/template.yaml` も変更する。マージキューへの追加の前に、テスト用の AWS のスタックを更新する

## 実行するテストスイート

- テスト環境を使う Scenario は、外部のシステムごとの target（`test-features-github`・`test-features-aws`）で実行する
- この target を持つ project は、システムテストとシステム統合テストの Scenario を、その target だけで実行する。その project の `test-features` は、どちらも実行しない
  - ci だけは例外にする。`ci:test-features-github` は `@github` の Scenario だけを、`ci:test-features-aws` は `@aws` の Scenario だけを実行する。ほかの Scenario は、`ci:test-features` が実行する
- pecot-visual は、テスト環境につなぐ target を持たない。システムテストとシステム統合テストの Scenario は `test-features` が実行する
- scenario-runs・githooks・ja-writing・docs-site も、テスト環境につなぐ target を持たない。使用する外部のシステムは、テストを実行する環境に導入したコマンド（git・Sphinx など）である。システムテストとシステム統合テストの Scenario は、`test-features` が実行する
- `ci:test-features` の、MCP サーバのリリースの処理の Scenario は、npm の実物で依存を解決するので、npm のレジストリにも接続する

## テストレベルのタグ

テストレベルは、テストのファイルごとに、テストの枠組みの標準のタグで 1 つ指定します。結果の Allure の `layer` のラベルに、この値が入ります。
タグの名前は、feature-files.md の「テストレベル」の表のタグから `@` を除いたものにします。pytest のマークの名前には `-` を使用できないので、`_` に置き換えます。

| テスト | 指定の方法 | 例 |
|---|---|---|
| vitest | ファイルの先頭の JSDoc のコメントの `@module-tag`。`/**`・`@module-tag`・`*/` の 3 行にする | `@module-tag component-integration` |
| bats | ファイルの先頭の `file_tags`。機能の識別子と同じ行に、カンマで区切って記載する | `# bats file_tags=feature:GITHOOKS-HOOK-COMMIT,component-integration` |
| pytest | モジュールの `pytestmark` のリスト。機能の `allure.feature` と並べて記載する | `pytestmark = [allure.feature("CI-WORKFLOW-TEST_REPORT"), pytest.mark.component_integration]` |

```ts
/**
@module-tag component-integration
*/
import { describe, it } from 'vitest'
```

- テストごとの指定（vitest の `tags`、bats の `test_tags`、pytest の関数とクラスのマーク）には、テストレベルを記載しない
- bats の `file_tags` の行は、1 つのファイルに 1 つだけにする。2 行に記載すると、bats は後の行のタグだけを使用する
- `bats_test_function` のテストには、bats が `file_tags` を適用しない。`--tags` に同じテストレベルを指定する
- vitest は、ファイルの中の文字列の `@module-tag` もタグとして読み取る。テストの入力にタグを含めるときは、文字列を連結して作成する
- `node:test` で実行するテストには指定しない。Allure の結果を作成しないため
- hook `check-test-levels` が、指定の無いファイル、2 つ以上の指定、4 つのテストレベルに無い名前を報告し、commit を失敗させる
- テストに `layer()` を書かない。テストが自分で `layer` を付けたときは、タグの値は追加されない
- `allurerc.mjs` の `charts` の `layers` は、ピラミッドの段の順に下の段から並べる
