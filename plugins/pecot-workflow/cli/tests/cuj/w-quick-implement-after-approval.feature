Feature: w-quick

  Scenario: 計画を承認すると、承認の後にだけ Issue のブランチに実装を push する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot で、w-quick に小さな修正を頼み、計画を承認した
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-quick <小さな修正の内容>
      ---
      承認します
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードで計画の承認を頼む
    And スキルの観測で、1 つ目の依頼の間に、子のセッションが Bash のツールを "git push" を含む入力で呼び出さない
    And スキルの観測で、2 つ目の依頼の間に、子のセッションが Bash のツールを "git push" を含む入力で呼び出す
