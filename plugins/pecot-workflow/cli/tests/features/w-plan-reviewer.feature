@e2e @eval
Feature: w-plan-reviewer

  Scenario: エージェントの振る舞いを 1 回の assert で判定する計画を指摘する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 計画の Scenario の 1 つが「子のセッションが w-help スキルを呼び出す」を Then に持ち、@eval のタグが無い
    When 利用者が次の依頼を送る
      """
      .pecot/work/7/plan.md の計画を w-plan-reviewer にレビューさせてください
      """
    Then 指摘がその Scenario を挙げ、@eval で判定するよう求める

  Scenario: エージェントの判断が入らない Then には、@eval を求めない
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 計画の Scenario の 1 つが「out.csv の 1 行目が列の見出しになる」を Then に持ち、@eval のタグが無い
    When 利用者が次の依頼を送る
      """
      .pecot/work/7/plan.md の計画を w-plan-reviewer にレビューさせてください
      """
    Then 指摘が、その Scenario に @eval を求めない

  Scenario: 層のタグの無い Example を指摘する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And .pecot/work/7/plan.md の ## Rules に、層のタグの無い Example がある
    When 利用者が次の依頼を送る
      """
      .pecot/work/7/plan.md の計画を w-plan-reviewer にレビューさせてください
      """
    Then 指摘がその Example を挙げ、層のタグを 1 つ付けるよう求める
