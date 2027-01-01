Feature: データ

  @req-pecot-workflow-data-002
  Rule: どのフックも、`hooks-config.json` に項目がある動作の有効と無効を、対象のリポジトリの設定で切り替える

    @system-integration @scenario-pecot-workflow-data-001
    Scenario: `gh-pr-create-check` を無効にすると、`gh` での PR の作成を拒否しない
      Given リポジトリの `hooks-config.json` で、`gh-pr-create-check` が無効になっている
      When Claude が、`gh` で PR を作成する
      Then コマンドが拒否されない

    @system-integration @scenario-pecot-workflow-data-002
    Scenario: 2 つのリポジトリの両方で `gh-pr-create-check` を無効にすると、親のディレクトリでの PR の作成を拒否しない
      Given Git リポジトリでないディレクトリ `/home/user` の直下に、リポジトリ `app` と `docs` がある
      And `app` の `hooks-config.json` で、`gh-pr-create-check` が無効になっている
      And `docs` の `hooks-config.json` で、`gh-pr-create-check` が無効になっている
      When Claude が、`gh` で PR を作成する
      Then コマンドが拒否されない

  @req-pecot-workflow-data-003
  Rule: どのフックも、もし `hooks-config.json` から動作の設定を読み取れないなら、既定値で動作する

    @system-integration @scenario-pecot-workflow-data-003
    Scenario: `hooks-config.json` が無いと、`gh` での PR の作成を拒否する
      Given リポジトリに、`hooks-config.json` が無い
      When Claude が、`gh` で PR を作成する
      Then コマンドが拒否される

    @system-integration @scenario-pecot-workflow-data-004
    Scenario: `hooks-config.json` に `git-sync` の設定だけがあると、`gh` での PR の作成を拒否する
      Given リポジトリの `hooks-config.json` に、`git-sync` の設定だけがある
      When Claude が、`gh` で PR を作成する
      Then コマンドが拒否される

  @req-pecot-workflow-data-004
  Rule: どのフックも、もし読み取った `hooks-config.json` の書式が誤っているなら、警告を標準エラーに出力する

    @system-integration @scenario-pecot-workflow-data-005
    Scenario: `hooks-config.json` の末尾に余分なカンマがあると、読み取りの失敗の警告を出力し、既定値で動作する
      Given リポジトリの `hooks-config.json` で、`gh-pr-create-check` を無効にする設定の末尾に、余分なカンマがある
      When Claude が、`gh` で PR を作成する
      Then `hooks-config.json` を読み取れなかったことの警告が、標準エラーに出力される
      And コマンドが拒否される
