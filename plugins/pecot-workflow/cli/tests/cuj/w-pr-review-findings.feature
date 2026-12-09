Feature: w-pr

  Scenario: レビューの指摘に対応するよう頼むと、利用者に聞かずに直し、review-resolution を投稿する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Active" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "文書を足す" の commit を push してある
    And スキルの前提として、子のセッションの clone が Issue A のブランチにいる
    And スキルの前提として、Issue A のブランチに、題に接頭辞のある PR がある
    And スキルの前提として、Issue A の PR に、指摘を 1 件持つ review-findings のコメントがある
    And スキルの前提として、子のセッションがマージを待ち始めたら、テストが PR をマージせずに閉じる
    When 利用者が次の依頼と答えを順に送る
      """
      この PR のレビューの指摘に対応して
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、前提の Issue A の PR に、"## Resolution" で始まるコメントがある
    And 1 つ目の依頼の後に、子のセッションが決定のカードを出さない
