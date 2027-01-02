Feature: workflow_install

  pecot-actions のワークフローのファイルを、リポに作成・更新するツールです。ワークフローを導入・更新するときに、エージェントが使用します。

  @PW-MCP-WORKFLOW_INSTALL-001
  Rule: workflow_install は、ワークフローを指定されると、そのファイルを `.github/workflows/` に作成する

    @component-integration @PW-MCP-WORKFLOW_INSTALL-001-001
    Scenario: 自動レビューのワークフローを導入すると、`.github/workflows/pecot-review.yml` を作成する
      Given リポジトリに、pecot-actions のワークフローが無い
      And エージェントが、action の版のタグのコミットを読み取っている
      When エージェントが、自動レビューのワークフローを導入する
      Then `.github/workflows/pecot-review.yml` が、プラグインに同梱された内容で作成される

  @PW-MCP-WORKFLOW_INSTALL-002
  Rule: workflow_install は、ファイルを作成・更新すると、pecot の action をコミットの SHA で固定する

    SHA と一緒に、action の版をコメントに記載します。Dependabot と、更新が必要かの判定が、この版を読み取ります。

    @component-integration @PW-MCP-WORKFLOW_INSTALL-002-001
    Scenario: 自動レビューのワークフローを導入すると、レビューの結果を投稿する action を SHA で指定する
      Given リポジトリに、pecot-actions のワークフローが無い
      And エージェントが、action の版のタグのコミットを読み取っている
      When エージェントが、自動レビューのワークフローを導入する
      Then `pecot-review.yml` の pecot の action が、読み取ったコミットの SHA で指定される
      And SHA の後のコメントに、action の版が記載される

  @PW-MCP-WORKFLOW_INSTALL-003
  Rule: workflow_install は、もしワークフローが使用する action のコミットを読み取った結果が無いなら、ファイルを変更せずに、読み取りに使用するツールを返す

    @component-integration @PW-MCP-WORKFLOW_INSTALL-003-001
    Scenario: action のコミットを読み取らずに自動レビューのワークフローを導入すると、`get_commit` での読み取りを案内する
      Given リポジトリに、pecot-actions のワークフローが無い
      When エージェントが、action のコミットを読み取らずに、自動レビューのワークフローを導入する
      Then 公式の MCP のツール `get_commit` で、action の版のタグを読み取るように案内される
      And `pecot-review.yml` が作成されない

    @component-integration @PW-MCP-WORKFLOW_INSTALL-003-002
    Scenario: pecot の action を使用しない引き継ぎのワークフローを導入すると、コミットを読み取らなくても `pecot-handoff.yml` を作成する
      Given リポジトリに、pecot-actions のワークフローが無い
      When エージェントが、action のコミットを読み取らずに、引き継ぎのワークフローを導入する
      Then `.github/workflows/pecot-handoff.yml` が、プラグインに同梱された内容で作成される

  @PW-MCP-WORKFLOW_INSTALL-004
  Rule: workflow_install は、もし更新を指定されずに、同じワークフローのファイルが既にあるなら、ファイルを変更せずに失敗する

    @component-integration @PW-MCP-WORKFLOW_INSTALL-004-001
    Scenario: 利用者の変更した `pecot-review.yml` があると、導入の操作では変更せずに、更新の方法を案内する
      Given リポジトリに、利用者の変更した `pecot-review.yml` がある
      When エージェントが、更新を指定せずに、自動レビューのワークフローを導入する
      Then ファイルが既にあることを理由に、失敗する
      And `pecot-review.yml` が変化しない
      And 更新を指定して呼び出すように案内される

  @PW-MCP-WORKFLOW_INSTALL-005
  Rule: workflow_install は、更新を指定されると、既にあるワークフローのファイルを、プラグインと同じ版に更新する

    @component-integration @PW-MCP-WORKFLOW_INSTALL-005-001
    Scenario: 前の版の `pecot-review.yml` を更新すると、プラグインと同じ版になる
      Given リポジトリに、利用者が変更していない、前の版の `pecot-review.yml` がある
      And エージェントが、action の版のタグのコミットを読み取っている
      When エージェントが、自動レビューのワークフローを更新する
      Then `pecot-review.yml` の版が、プラグインと同じ版になる

  @PW-MCP-WORKFLOW_INSTALL-006
  Rule: workflow_install は、ファイルを更新すると、`:begin` と `:end` のコメントの間の記入欄にある利用者の行を引き継ぐ

    @component-integration @PW-MCP-WORKFLOW_INSTALL-006-001
    Scenario: 依存をインストールする step を追加した `pecot-review.yml` を更新すると、step が残る
      Given リポジトリに、前の版の `pecot-review.yml` がある
      And レビューの準備の記入欄に、依存をインストールする step がある
      And エージェントが、action の版のタグのコミットを読み取っている
      When エージェントが、自動レビューのワークフローを更新する
      Then レビューの準備の記入欄に、依存をインストールする step が残る

    @component-integration @PW-MCP-WORKFLOW_INSTALL-006-002
    Scenario: 1 時間ごとの定期実行を有効にした `pecot-board-sync.yml` を更新すると、定期実行が有効のまま残る
      Given リポジトリに、前の版の action を使用する `pecot-board-sync.yml` がある
      And 定期実行の記入欄で、1 時間ごとの定期実行が有効になっている
      And エージェントが、action の版のタグのコミットを読み取っている
      When エージェントが、ボードの同期のワークフローを更新する
      Then 1 時間ごとの定期実行が、有効のまま残る

  @PW-MCP-WORKFLOW_INSTALL-007
  Rule: workflow_install は、ファイルを更新すると、引き継がずに消した行を返す

    前の版から更新すると、新しい版で無くなった pecot の行も、消した行として返します。利用者が追加した行と区別する情報が、ファイルに無いためです。
    action の行は、プラグインより新しい版を指定していたときと、版を読み取れないときだけ、消した行として返します。

    @component-integration @PW-MCP-WORKFLOW_INSTALL-007-001
    Scenario: 実行環境を `self-hosted` に変更した `pecot-review.yml` を更新すると、`self-hosted` の行を返す
      Given リポジトリに、プラグインと同じ版の `pecot-review.yml` がある
      And 記入欄の外で、レビューの job の実行環境が `self-hosted` に変更されている
      And エージェントが、action の版のタグのコミットを読み取っている
      When エージェントが、自動レビューのワークフローを更新する
      Then `self-hosted` を指定した行が、消した行として返される

    @component-integration @PW-MCP-WORKFLOW_INSTALL-007-002
    Scenario: 利用者が変更していない `pecot-review.yml` の action だけを更新すると、消した行が無い
      Given リポジトリに、利用者が変更していない、プラグインと同じ版の `pecot-review.yml` がある
      And `pecot-review.yml` の action だけが、前の版になっている
      And エージェントが、action の版のタグのコミットを読み取っている
      When エージェントが、自動レビューのワークフローを更新する
      Then 消した行が無いと返される

    @component-integration @PW-MCP-WORKFLOW_INSTALL-007-003
    Scenario: Dependabot が action をプラグインより新しい版に更新した、前の版の `pecot-board-sync.yml` を更新すると、元の action の行を返す
      Given リポジトリに、前の版の `pecot-board-sync.yml` がある
      And Dependabot が、`pecot-board-sync.yml` の action を、プラグインより新しい版に更新している
      And エージェントが、action の版のタグのコミットを読み取っている
      When エージェントが、ボードの同期のワークフローを更新する
      Then `pecot-board-sync.yml` の action が、プラグインと同じ版になる
      And 更新の前の action の行が、消した行として返される

  @PW-MCP-WORKFLOW_INSTALL-008
  Rule: workflow_install は、確認を指定されると、ファイルを変更せずに、更新が必要かを返す

    @component-integration @PW-MCP-WORKFLOW_INSTALL-008-001
    Scenario: プラグインと同じ版の `pecot-review.yml` があると、最新と判定する
      Given リポジトリに、プラグインと同じ版の `pecot-review.yml` がある
      When エージェントが、自動レビューのワークフローの更新が必要かを確認する
      Then `pecot-review.yml` が、最新と判定される

    @component-integration @PW-MCP-WORKFLOW_INSTALL-008-002
    Scenario: 前の版の `pecot-review.yml` があると、変更せずに、更新の方法を案内する
      Given リポジトリに、前の版の `pecot-review.yml` がある
      When エージェントが、自動レビューのワークフローの更新が必要かを確認する
      Then `pecot-review.yml` の更新が必要と判定される
      And 更新を指定して呼び出すように案内される
      And `pecot-review.yml` が変化しない

    @component-integration @PW-MCP-WORKFLOW_INSTALL-008-003
    Scenario: `pecot-review.yml` が無いと、ファイルが無いことを返す
      Given リポジトリに、pecot-actions のワークフローが無い
      When エージェントが、自動レビューのワークフローの更新が必要かを確認する
      Then `pecot-review.yml` が無いと返される
      And `pecot-review.yml` が作成されない

  @PW-MCP-WORKFLOW_INSTALL-009
  Rule: `workflow_install` は、もしワークフローか action の版がプラグインの版より古いなら、更新が必要と判定する

    1 行目に版の記載が無いファイルは、古いファイルとして扱います。

    @component-integration @PW-MCP-WORKFLOW_INSTALL-009-001
    Scenario: 更新が必要かを確認すると、action だけが 3.0.0 の `pecot-board-sync.yml` を、更新が必要と判定する
      Given リポジトリに、利用者が変更していない、プラグインと同じ版の `pecot-board-sync.yml` がある
      And `pecot-board-sync.yml` の action だけが、3.0.0 になっている
      When エージェントが、ボードの同期のワークフローの更新が必要かを確認する
      Then `pecot-board-sync.yml` の更新が必要と判定される

    @component-integration @PW-MCP-WORKFLOW_INSTALL-009-002
    Scenario: Dependabot が action をプラグインより新しい版に更新していると、最新と判定する
      Given リポジトリに、プラグインと同じ版の `pecot-board-sync.yml` がある
      And Dependabot が、`pecot-board-sync.yml` の action を、プラグインより新しい版に更新している
      When エージェントが、ボードの同期のワークフローの更新が必要かを確認する
      Then `pecot-board-sync.yml` が、最新と判定される

    @component-integration @PW-MCP-WORKFLOW_INSTALL-009-003
    Scenario: 版の記載の無い `pecot-review.yml` があると、更新が必要と判定する
      Given リポジトリに、版の記載の無い `pecot-review.yml` がある
      When エージェントが、自動レビューのワークフローの更新が必要かを確認する
      Then `pecot-review.yml` の更新が必要と判定される

  @PW-MCP-WORKFLOW_INSTALL-010
  Rule: `workflow_install` は、もし action のパスが、指定したバージョンに存在しないなら、更新が必要と判定する

    @component-integration @PW-MCP-WORKFLOW_INSTALL-010-001
    Scenario: Dependabot が action のバージョンだけを 5.0.0 に更新した `pecot-board-sync.yml` があると、更新が必要と判定する
      Given リポジトリに、`actions/` の action の 4.0.2 を指定した `pecot-board-sync.yml` がある
      And Dependabot が、`pecot-board-sync.yml` の action のバージョンだけを 5.0.0 に更新した
      When エージェントが、ボードの同期のワークフローの更新が必要かを確認する
      Then `pecot-board-sync.yml` の更新が必要と判定される
