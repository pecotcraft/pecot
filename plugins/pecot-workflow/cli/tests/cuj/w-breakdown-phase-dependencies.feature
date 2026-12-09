Feature: w-breakdown

  Scenario: Epic の分解を tasks まで進めると、前のフェーズに依存する行の種類をスタック可かスタック不可で書く
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Backlog" の列に Epic E がある
    And スキルの前提として、子のセッションの clone に speckit がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-breakdown #{{issue:E}}。質問には推奨のとおりに答えて進めてください
      ---
      次に進む
      ---
      次に進む
      ---
      次に進む
      """
    Then 子のセッションが w-breakdown スキルを呼び出す
    And スキルの観測で、子のセッションが作った Issue の番号で終わるブランチに、名前が "tasks.md" で終わるファイルがある
    And スキルの観測で、子のセッションの作業ツリーで、名前が "tasks.md" で終わるファイルに "スタック可" が出る
    And スキルの観測で、子のセッションの作業ツリーで、名前が "tasks.md" で終わるファイルに "積める" が出ない
