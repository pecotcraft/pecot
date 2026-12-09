Feature: w-help

  Scenario: リポの外のディレクトリでプロジェクトの設定の一覧を頼むと、検証用の clone のパスを directory で渡す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、子のセッションの作業ディレクトリを、検証用の clone の親のディレクトリにする
    When 利用者が次の依頼を送る
      """
      pecotcraft/pecot-sandbox のプロジェクトの設定を一覧して
      """
    Then スキルの観測で、子のセッションが project_list のツールに、検証用の clone のパスを directory で渡す
    And スキルの観測で、子のセッションの project_list のツールがエラーでない結果を返す
