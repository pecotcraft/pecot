@system-integration
Feature: dependabot-plans

  @req-dependabot-plans-001
  Rule: `dependabot-plans` は、利用者に配布する依存を更新する Dependabot の PR に、CHANGELOG に記載する version plan を、リリースグループごとに作成する

    Scenario: pecot-tools の `dependencies` を更新する PR に、pecot-tools の version plan を作成する
      Given Dependabot の PR 5 が、pecot-tools の `dependencies` の `commander` を、14.0.3 から 15.0.0 に更新している
      When `dependabot-commit.yml` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 5 --base origin/main
        """
      Then `.nx/version-plans/5-dependabot-deps.md` が作成される
      And version plan の frontmatter が `pecot-tools: patch` になる
      And version plan の本文が「`commander` を 14.0.3 から 15.0.0 に更新。」になる

    Scenario: 2 つのリリースグループが利用者に配布する依存を更新する PR に、リリースグループごとの version plan を作成する
      Given Dependabot の PR 7 が、pecot-tools と pecot-workflow の `dependencies` の `commander` を更新している
      When `dependabot-commit.yml` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 7 --base origin/main
        """
      Then `7-dependabot-deps-pecot-tools.md` と `7-dependabot-deps-pecot-workflow.md` が作成される

    Scenario: PR の 2 つの commit が同じリリースグループの依存を更新していると、1 つの version plan に記載する
      Given Dependabot の PR 10 の 2 つの commit が、pecot-tools の `dependencies` の `commander` と `yaml` を、1 つずつ更新している
      When `dependabot-commit.yml` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 10 --base origin/main
        """
      Then `10-dependabot-deps.md` だけが作成される
      And version plan の本文の 1 行目が「依存パッケージを 2 件更新。」になる
      And version plan の本文の 2 行目が「`commander` を 1.0.0 から 1.1.0 に更新。」になる
      And version plan の本文の 3 行目が「`yaml` を 1.0.0 から 1.1.0 に更新。」になる

    Scenario: `package.json` に記載していない依存の更新でも、利用者に配布する依存が参照していれば version plan を作成する
      Given pecot-tools の `dependencies` のパッケージが、パッケージ `c` に依存している
      And Dependabot の PR 61 が、`pnpm-lock.yaml` の `c` のバージョンだけを更新している
      When `dependabot-commit.yml` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 61 --base origin/main
        """
      Then `61-dependabot-deps.md` だけが作成される
      And version plan の frontmatter が `pecot-tools: patch` になる

    Scenario: 開発だけに使用する依存を更新する PR には、version plan を作成しない
      Given Dependabot の PR 8 が、pecot-tools の `devDependencies` の `vitest` だけを更新している
      When `dependabot-commit.yml` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 8 --base origin/main
        """
      Then version plan が作成されない
      And 「作らなかった dependabot の PR（開発用）: 1 件」と表示される

    Scenario: リポジトリのルートの依存だけを更新する PR には、version plan を作成しない
      Given Dependabot の PR 11 が、リポジトリのルートの `package.json` の依存だけを更新している
      When `dependabot-commit.yml` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 11 --base origin/main
        """
      Then version plan が作成されない
      And 「作らなかった dependabot の PR（どの package にも当たらない）: 1 件」と表示される

    Scenario: pecot-visual の `devDependencies` でも、npm パッケージが利用者の環境にインストールする依存なら、version plan を作成する
      Given pecot-visual の MCP サーバの npm パッケージが、`eslint` を利用者の環境にインストールする
      And Dependabot の PR 9 が、pecot-visual の `devDependencies` の `eslint` だけを更新している
      When `dependabot-commit.yml` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 9 --base origin/main
        """
      Then `9-dependabot-deps.md` だけが作成される
      And version plan の frontmatter が `pecot-visual: patch` になる

  @req-dependabot-plans-002
  Rule: 配布する action の `dist` かワークフローが Dependabot の更新で変更されると、`dependabot-plans` は、開発用の依存の更新でも version plan を作成する

    Scenario: `libs/actions` の `devDependencies` の更新で action の `dist` が変更されると、pecot-actions の version plan を作成する
      Given Dependabot の PR 12 が、pecot-actions の `devDependencies` の `rollup` だけを更新している
      And `dependabot-commit.yml` の build の後の `actions/github-ops/dist` が、main と異なっている
      When `dependabot-commit.yml` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 12 --base origin/main
        """
      Then `12-dependabot-deps.md` だけが作成される
      And version plan の frontmatter が `pecot-actions: patch` になる

    Scenario: `libs/actions` の `devDependencies` の更新で action の `dist` が変更されないと、version plan を作成しない
      Given Dependabot の PR 13 が、pecot-actions の `devDependencies` の `rollup` だけを更新している
      And `dependabot-commit.yml` の build の後の `actions/github-ops/dist` が、main と同じになっている
      When `dependabot-commit.yml` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 13 --base origin/main
        """
      Then version plan が作成されない

    Scenario: 利用者に配布するワークフローの action のバージョンが変更されると、pecot-actions と pecot-workflow の version plan を作成する
      Given Dependabot の PR 957 が、`.github/workflows/` の action のバージョンを更新している
      And `dependabot-commit.yml` が、利用者に配布する 2 つのディレクトリのワークフローに、同じバージョンを書き込んでいる
      When `dependabot-commit.yml` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 957 --base origin/main
        """
      Then `957-dependabot-deps-pecot-actions.md` と `957-dependabot-deps-pecot-workflow.md` が作成される

  @req-dependabot-plans-003
  Rule: `dependabot-plans` が作成する version plan は、開発者が作成する version plan と同じ形式の確認をパスする

    Scenario: 依存を 5 件更新する PR の version plan は、2 件の更新と残りの件数を記載する
      Given Dependabot の PR 20 が、pecot-visual の `dependencies` の `a`・`b`・`c`・`d`・`e` を、1.0.0 から 1.1.0 に更新している
      When `dependabot-commit.yml` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 20 --base origin/main
        """
      Then version plan の本文が 3 行になる
      And version plan の本文の 1 行目が「依存パッケージを 5 件更新。」になる
      And version plan の本文の 2 行目が「`a` を 1.0.0 から 1.1.0 に更新。」になる
      And version plan の本文の 3 行目が「`b` を 1.0.0 から 1.1.0 に更新、ほか 3 件。」になる

  @req-dependabot-plans-004
  Rule: `dependabot-plans` は、開発者が修正した version plan を上書きしない

    Scenario: 同じ名前の version plan があると、本文を変更せず、作成しなかった件数を表示する
      Given Dependabot の PR 5 が、pecot-tools の `dependencies` の `commander` を、14.0.3 から 15.0.0 に更新している
      And PR に、開発者が本文を修正した `.nx/version-plans/5-dependabot-deps.md` がある
      When `dependabot-commit.yml` が、次のコマンドをもう一度実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 5 --base origin/main
        """
      Then `5-dependabot-deps.md` の本文が、開発者が修正した内容のままになる
      And 「作らなかった plan ファイル（既にある）: 1 件」と表示される

  @req-dependabot-plans-005
  Rule: 更新の一覧か `pnpm-lock.yaml` を読み取れないと、`dependabot-plans` は version plan を 1 つも作成せず、原因を表示して終了コード 1 で終了する

    Scenario: `pnpm-lock.yaml` が存在しないと、`package.json` に記載していない依存の更新で失敗する
      Given リポジトリに `pnpm-lock.yaml` が存在しない
      And Dependabot の PR 61 が、`package.json` に記載していない依存 `c` を更新している
      When `dependabot-commit.yml` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 61 --base origin/main
        """
      Then Dependabot の commit の SHA の先頭 7 桁に続けて、「: pnpm-lock.yaml がありません」と表示される
      And 終了コード 1 で終了する
      And version plan が作成されない

  @req-dependabot-plans-006
  Rule: `dependabot-plans --check` は、更新が必要とする `<番号>-dependabot-deps*.md` が PR に無いと、不足のリリースグループを表示して終了コード 1 で終了する

    Scenario: 利用者に配布する依存を更新する PR に version plan が無いと、リリースグループを表示して失敗する
      Given PR の commit が、Dependabot と `github-actions[bot]` の commit だけになっている
      And Dependabot の PR 5 が、pecot-tools の `dependencies` の `commander` を、14.0.3 から 15.0.0 に更新している
      And PR に version plan が無い
      When 必須のチェック `version-plan` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --check --base $BASE --head $HEAD
        """
      Then Dependabot の commit の SHA の先頭 7 桁に続けて、「: pecot-tools の version plan がありません」と表示される
      And 終了コード 1 で終了する
      And version plan が作成されない

    Scenario: `dependabot-plans` が作成した version plan が PR にあると、成功する
      Given PR の commit が、Dependabot と `github-actions[bot]` の commit だけになっている
      And Dependabot の PR 5 が、pecot-tools の `dependencies` の `commander` を、14.0.3 から 15.0.0 に更新している
      And PR に、frontmatter が `pecot-tools: patch` の `5-dependabot-deps.md` が追加されている
      When 必須のチェック `version-plan` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --check --base $BASE --head $HEAD
        """
      Then 終了コード 0 で終了する

    Scenario: 開発者がファイル名を変更した version plan だけが PR にあると、失敗する
      Given Dependabot の PR 5 が、pecot-tools の `dependencies` の `commander` を、14.0.3 から 15.0.0 に更新している
      And PR に、frontmatter が `pecot-tools: patch` の `5-commander.md` が追加されている
      When 必須のチェック `version-plan` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --check --base $BASE --head $HEAD
        """
      Then 「pecot-tools の version plan がありません」を含む行が表示される
      And 終了コード 1 で終了する

    Scenario: 開発だけに使用する依存を更新する PR は、version plan が無くても成功する
      Given Dependabot の PR 8 が、pecot-tools の `devDependencies` の `vitest` だけを更新している
      And PR に version plan が無い
      When 必須のチェック `version-plan` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --check --base $BASE --head $HEAD
        """
      Then 終了コード 0 で終了する

    Scenario: action の `dist` が変更された PR に pecot-actions の version plan が無いと、失敗する
      Given Dependabot の PR 12 が、pecot-actions の `devDependencies` の `rollup` だけを更新している
      And PR の commit が、`actions/github-ops/dist` を変更している
      And PR に version plan が無い
      When 必須のチェック `version-plan` が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --check --base $BASE --head $HEAD
        """
      Then 「pecot-actions の version plan がありません（actions/*/dist が変わっています）」を含む行が表示される
      And 終了コード 1 で終了する

  @req-dependabot-plans-007
  Rule: `dependabot-plans --dry-run` は、version plan を PR に追加しないで、作成する version plan のパスと内容を表示する

    Scenario: `--dry-run` を指定すると、version plan のファイルを追加せず、パスと内容を表示する
      Given Dependabot の PR 5 が、pecot-tools の `dependencies` の `commander` を、14.0.3 から 15.0.0 に更新している
      When 開発者が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 5 --base origin/main --dry-run
        """
      Then version plan が作成されない
      And 「.pecot/tmp/dependabot-plans/5-dependabot-deps.md」を含む行が表示される
      And 「`commander` を 14.0.3 から 15.0.0 に更新。」と表示される

  @req-dependabot-plans-008
  Rule: `dependabot-plans` は、引数が誤っていると、version plan を作成せずに、使い方を表示して終了コード 2 で終了する

    Scenario: `--base` を指定しないと、使い方を表示して終了コード 2 で終了する
      Given Dependabot の PR 5 が、pecot-tools の `dependencies` の `commander` を、14.0.3 から 15.0.0 に更新している
      When 開発者が、次のコマンドを実行する
        """
        node libs/nx-release/src/dependabot-plans.js --pr 5
        """
      Then 「引数が誤っています」と表示される
      And 「使い方: dependabot-plans.js --pr <N> --base <ref>」を含む行が表示される
      And 終了コード 2 で終了する
      And version plan が作成されない
