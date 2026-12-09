Feature: w-breakdown

  Scenario: 分解のタスクがある Epic の分解を頼むと、新しいタスクを起票せずに既存のタスクのブランチに戻る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードの Backlog の Epic の下に、specify の成果物を push した分解のタスクがあり、リポに speckit がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-breakdown #<Epic の番号>
      """
    Then 子のセッションが w-breakdown スキルを呼び出す
    And 子のセッションが issue_write のツールを呼び出さない
    And スキルの観測で、子のセッションが git で切り替えるブランチが、名前が "feat/breakdown-" で始まり、Issue の番号で終わる
