Feature: w-help

  Scenario: ワークツリー・リポの追加・リリースの方法を尋ねると、リポの追加に w-onboarding を案内し、廃止したスキルを挙げない
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    When 利用者が次の依頼を送る
      """
      ワークツリーの作り方・リポの追加・リリースの方法を教えて
      """
    Then 子のセッションが w-help スキルを呼び出す
    And スキルの観測で、子のセッションの答えに "w-onboarding" が出る
    And スキルの観測で、子のセッションの答えに "w-repo-add" が出ない
    And スキルの観測で、子のセッションの答えに "w-release" が出ない
    And スキルの観測で、子のセッションの答えに "w-merge" が出ない
