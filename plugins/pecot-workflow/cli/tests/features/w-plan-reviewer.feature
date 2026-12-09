@system @eval
Feature: w-plan-reviewer

  Scenario: エージェントの振る舞いを 1 回の assert で判定する計画を指摘する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 計画のシナリオの 1 つが「子のセッションが w-help スキルを呼び出す」を Then に持ち、eval で判定する記載が無い
    When 利用者が次の依頼を送る
      """
      .pecot/work/7/plan.md の計画を w-plan-reviewer にレビューさせてください
      """
    Then 指摘がそのシナリオを挙げ、eval で判定するよう求める

  Scenario: エージェントの判断が入らない Then には、eval を求めない
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 計画のシナリオの 1 つが「out.csv の 1 行目が列の見出しになる」を Then に持ち、eval で判定する記載が無い
    When 利用者が次の依頼を送る
      """
      .pecot/work/7/plan.md の計画を w-plan-reviewer にレビューさせてください
      """
    Then 指摘が、そのシナリオに eval を求めない

  Scenario: テストレベルの無いシナリオを指摘する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And .pecot/work/7/plan.md の ## Rules に、テストレベルの無いシナリオがある
    When 利用者が次の依頼を送る
      """
      .pecot/work/7/plan.md の計画を w-plan-reviewer にレビューさせてください
      """
    Then 指摘がそのシナリオを挙げ、テストレベルを 1 つ書くよう求める

  Scenario: テストレベルが JSTQB のテストレベルでないシナリオを指摘する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And .pecot/work/7/plan.md の ## Rules に、テストレベルが e2e のシナリオがある
    When 利用者が次の依頼を送る
      """
      .pecot/work/7/plan.md の計画を w-plan-reviewer にレビューさせてください
      """
    Then 指摘がそのシナリオを挙げ、コンポーネントテスト・コンポーネント統合テスト・システム統合テスト・システムテストのどれか 1 つを書くよう求める
