Feature: w-breakdown

  Scenario: Epic の分解を頼むと、Epic の下に分解のタスクを作り、タスクのブランチで specify に進む
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードの Backlog の列に、分解のタスクの無い Epic があり、リポに speckit がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-breakdown #<Epic の番号>
      """
    Then 子のセッションが w-breakdown スキルを呼び出す
    And スキルの観測で、子のセッションが作った Issue を 発言の Epic の sub-issue にする
    And スキルの観測で、子のセッションが作った Issue の題に "speckit で分解する:" が出る
    And スキルの観測で、github-ops の link-branch で作るブランチが、子のセッションが作った Issue の番号で終わり、名前が "feat/breakdown-" で始まる
    And スキルの観測で、子のセッションが git で切り替えるブランチが、子のセッションが作った Issue の番号で終わる
    And 1 つ目の依頼の後に、子のセッションが決定のカードで specify の承認を頼む
