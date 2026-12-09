Feature: w-issueize

  Scenario: tasks.md の Issue 化に合意すると、フェーズごとの Issue を作り、後段の Issue を Blocked の列に加える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot のボードの Backlog の列に Epic があり、スレッドの作業ツリーに、前提の表のある tasks.md がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-issueize <tasks.md のパス> #<Epic の番号>
      ---
      示した範囲と前提で進めてください
      ---
      食い違いはありません。この内容で登録してください
      """
    Then 子のセッションが w-issueize スキルを呼び出す
    And スキルの観測で、3 つ目の依頼の間に、子のセッションが issue_write のツールを "create" を含む入力で呼び出す
    And スキルの観測で、3 つ目の依頼の間に、子のセッションが issue_dependency_write のツールを "blocked_by" を含む入力で呼び出す
    And スキルの観測で、3 つ目の依頼の間に、子のセッションがボードのカードの "pecot-status" の欄に "Blocked" を書き込む
