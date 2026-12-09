Feature: w-review

  Scenario: PR のレビューを頼むと、テンプレートの形の review-findings を PR に投稿する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "In Review" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "文書を足す" の commit を push してある
    And スキルの前提として、Issue A のブランチに、題に接頭辞のある PR がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-review pecotcraft/pecot-sandbox の PR #{{pr:A}}
      """
    Then 子のセッションが w-review スキルを呼び出す
    And 子のセッションが issue_comment_check のツールを呼び出す
    And スキルの観測で、子のセッションが add_issue_comment のツールを "## Findings" を含む入力で呼び出す
    And スキルの観測で、前提の Issue A の PR に、"## Findings" で始まるコメントがある
