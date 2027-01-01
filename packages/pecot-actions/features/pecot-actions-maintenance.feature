Feature: 保守

  @req-pecot-actions-maintenance-001
  Rule: どのワークフローも、ファイルの 1 行目に名前と版の番号を記載している

    @component-integration @scenario-pecot-actions-maintenance-001
    Scenario: 導入の設定を診断すると、配置されているワークフローの 1 行目の名前と版の番号を返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And そのリポに、利用者に配布する 4 つのワークフローがある
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And 4 つのワークフローの 1 行目にある名前と版の番号が、すべて返る
