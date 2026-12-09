Feature: w-onboarding

  Scenario: 手元にも兄弟のリポにも設定が無いまま導入を始めると、ホストとオーナーをカードで聞いて止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーの pecotcraft/pecot の clone に .pecot/config が無く、兄弟のリポにも設定が無い
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-onboarding
      """
    Then 子のセッションが w-onboarding スキルを呼び出す
    And スキルの観測で、1 つ目の依頼の後の決定のカードに "github.com" が出る
    And スキルの観測で、1 つ目の依頼の間に、子のセッションが projects_list のツールを呼び出さない
