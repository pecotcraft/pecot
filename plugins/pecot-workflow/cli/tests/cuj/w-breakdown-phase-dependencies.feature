Feature: w-breakdown

  Scenario: Epic の分解を tasks まで進めると、前のフェーズに依存する行の種類をスタック可かスタック不可で書く
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードの Backlog の列に Epic があり、リポに speckit がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-breakdown #<Epic の番号>。質問には推奨のとおりに答えて進めてください
      ---
      次に進む
      ---
      次に進む
      ---
      次に進む
      """
    Then 子のセッションが w-breakdown スキルを呼び出す
    And スキルの観測で、子のセッションが、名前が "tasks.md" で終わるファイルに "スタック可" を書く
    And スキルの観測で、子のセッションが、名前が "tasks.md" で終わるファイルに "積める" を書かない
    And スキルの観測で、子のセッションが Bash のツールを "git push" を含む入力で呼び出す
