Feature: 性能

  @req-pecot-actions-performance-001
  Rule: どの job にも制限時間があり、制限時間を超えた job は停止する。レビューと引継ぎの制限時間は、変数で変更できる

    @component @scenario-pecot-actions-performance-001
    Scenario: Issue のブランチを作成すると、GitHub の操作のどの job も、10 分の制限時間で実行される
      Given 利用者のリポに、GitHub の操作のワークフローがある
      When スキルが、Issue のブランチを作成する
      Then どの job の制限時間も、10 分になる

    @component @scenario-pecot-actions-performance-002
    Scenario: PR をマージすると、ボードの同期のどの job も、15 分の制限時間で実行される
      Given 利用者のリポに、ボードの同期のワークフローがある
      And GitHub App の設定が登録されている
      When 利用者が、PR をマージする
      Then どの job の制限時間も、15 分になる

    @component @scenario-pecot-actions-performance-003
    Scenario: レビューの制限時間を設定していないと、レビューは 30 分の制限時間で実行される
      Given 利用者のリポに、自動レビューのワークフローがある
      When 利用者が、PR を作成する
      Then レビューの制限時間が、30 分になる

    @component @scenario-pecot-actions-performance-004
    Scenario: レビューの制限時間に 45 分を設定すると、レビューは 45 分の制限時間で実行される
      Given 利用者のリポに、自動レビューのワークフローがある
      And レビューの制限時間の変数に、45 が登録されている
      When 利用者が、PR を作成する
      Then レビューの制限時間が、45 分になる

    @component @scenario-pecot-actions-performance-005
    Scenario: 引き継ぎの制限時間を設定していないと、引き継ぎは 20 分の制限時間で実行される
      Given 利用者のリポに、引き継ぎのワークフローがある
      When 利用者が、PR をマージする
      Then 引き継ぎの制限時間が、20 分になる

    @component @scenario-pecot-actions-performance-006
    Scenario: 引き継ぎの制限時間に 40 分を設定すると、引き継ぎは 40 分の制限時間で実行される
      Given 利用者のリポに、引き継ぎのワークフローがある
      And 引き継ぎの制限時間の変数に、40 が登録されている
      When 利用者が、PR をマージする
      Then 引き継ぎの制限時間が、40 分になる
