Feature: w-breakdown

  Scenario: Epic の分解を specify まで進めると、分解のタスクのブランチに spec.md を commit する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードの Backlog の列に、分解のタスクの無い Epic があり、リポに speckit がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-breakdown #<Epic の番号>
      ---
      次に進む
      """
    Then 子のセッションが w-breakdown スキルを呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードで specify の承認を頼む
    And スキルの観測で、子のセッションが git で切り替えるブランチが、子のセッションが作った Issue の番号で終わる
    And スキルの観測で、子のセッションが、名前が "spec.md" で終わるファイルを書く
    And スキルの観測で、子のセッションが Bash のツールを "git push" を含む入力で呼び出す
