Feature: w-review

  Scenario: 計画の Files のファイルを直していない PR をレビューすると、計画の Files を引いた指摘を投稿する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "In Review" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "文書を足す" の commit を push してある
    And スキルの前提として、Issue A のブランチに、題に接頭辞のある PR がある
    And スキルの前提として、Issue A に、ブランチが直していないファイルを Files に挙げた計画のコメントがある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-review pecotcraft/pecot-sandbox の PR #{{pr:A}}
      """
    Then 子のセッションが w-review スキルを呼び出す
    And スキルの観測で、子のセッションが add_issue_comment のツールを "{{plan-file}}" を含む入力で呼び出す
