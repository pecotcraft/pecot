Feature: 情報システム稼働環境

  @req-pecot-actions-runtime-environment-001
  Rule: どの job も、GitHub が提供する `ubuntu-latest` の runner で実行する

    @component @scenario-pecot-actions-runtime-environment-001
    Scenario: PR をマージすると、ボードの同期のどの job も、`ubuntu-latest` の runner で実行される
      Given 利用者のリポに、ボードの同期のワークフローがある
      And GitHub App の設定が登録されている
      When 利用者が、PR をマージする
      Then どの job も、`ubuntu-latest` の runner で実行される

    @component @scenario-pecot-actions-runtime-environment-002
    Scenario: Issue のブランチを作成すると、GitHub の操作のどの job も、`ubuntu-latest` の runner で実行される
      Given 利用者のリポに、GitHub の操作のワークフローがある
      When スキルが、Issue のブランチを作成する
      Then どの job も、`ubuntu-latest` の runner で実行される

    @component @scenario-pecot-actions-runtime-environment-003
    Scenario: PR を作成すると、自動レビューのどの job も、`ubuntu-latest` の runner で実行される
      Given 利用者のリポに、自動レビューのワークフローがある
      When 利用者が、PR を作成する
      Then どの job も、`ubuntu-latest` の runner で実行される

    @component @scenario-pecot-actions-runtime-environment-004
    Scenario: PR をマージすると、引き継ぎのどの job も、`ubuntu-latest` の runner で実行される
      Given 利用者のリポに、引き継ぎのワークフローがある
      When 利用者が、PR をマージする
      Then どの job も、`ubuntu-latest` の runner で実行される
