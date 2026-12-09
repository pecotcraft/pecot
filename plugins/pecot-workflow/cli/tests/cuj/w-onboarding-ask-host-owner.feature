Feature: w-onboarding

  Scenario: 手元にも兄弟のリポにも設定が無いまま導入を始めると、ホストとオーナーをカードで聞いて止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、子のセッションの clone から ".pecot/config" を消してある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-onboarding
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、1 つ目の依頼の後の決定のカードに "github.com" が出る
    And スキルの観測で、1 つ目の依頼の間に、子のセッションが projects_list のツールを呼び出さない
