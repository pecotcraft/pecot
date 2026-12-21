@component-integration
Feature: issue_comment_check
  エージェントは、Issue にコメントを書くときに、pecot の雛形との照合で止まりたくない

  @req-issue_comment_check-001
  Rule: issue_comment_check は、計画のコメントの見出しと書き方を確かめない

    Scenario: 計画の雛形の写しで書いた、雛形に無い見出しと折りたたみを含む計画でも、項目は返らない
      Given エージェントが pecot-template://comment/plan の雛形を写し、frontmatter の鍵を記入した
      And 写しの本文に、## Plan と ### Context の見出しと、<details> の折りたたみがある
      When エージェントが、写しの frontmatter の値のある鍵と本文を引数にして、issue_comment_check を呼ぶ
        """
        {"method": "add"}
        """
      Then 結果の isError が false で、problems が空になる

  @req-issue_comment_check-002
  Rule: issue_comment_check は、照合の引数を受け付けない

    Scenario: issue_comment_check に template を渡すと、入力のエラーになる
      Given 計画のコメントの本文がある
      When エージェントが、次の引数と本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "acme", "repo": "demo", "issue_number": 12, "template": "pecot-template://comment/plan"}
        """
      Then 結果の isError が true で、content に "template" が知らない引数だという入力の誤りが返る
