@component-integration
Feature: issue_check
  エージェントは、Issue を起票するときに、pecot の雛形との照合で止まりたくない

  @req-issue_check-001
  Rule: issue_check は、本文の見出しと書き方を確かめない

    Scenario: Task の雛形の写しで書いた、見出しの無い本文でも、本文の項目は返らない
      Given エージェントが pecot-template://issue/task の雛形を写し、frontmatter の鍵を記入した
      And 写しの本文を見出しの無い 2 行の文にし、題を "[Task] 一覧に状態の列を出す" にした
      When エージェントが、写しの frontmatter の値のある鍵と本文を引数にして、issue_check を呼ぶ
        """
        {"method": "create"}
        """
      Then 結果の problems に、field が body の項目が無い

    Scenario: 末尾の定型の行が無く、題が本文の 1 行目と違っても、項目は返らない
      Given 末尾に定型の HTML コメントの無い本文と、本文の 1 行目と違う題 "[Task] 一覧に状態の列を出す" を持つ Task の Issue の引数がある
      When エージェントが、その引数で issue_check を呼ぶ
        """
        {"method": "create"}
        """
      Then 結果の problems に、code が freeform-footer の項目が無い
      And 結果の problems に、code が freeform-title の項目が無い

  @req-issue_check-002
  Rule: issue_check は、題の接頭辞を今までどおり確かめる

    Scenario: 接頭辞の無い Task の題は、題の接頭辞の項目が返る
      Given 題が "一覧に状態の列を出す" で [Task] で始まらない Task の Issue の引数がある
      When エージェントが、その引数で issue_check を呼ぶ
        """
        {"method": "create"}
        """
      Then 結果の problems に、code が title-prefix の項目がある

  @req-issue_check-003
  Rule: issue_check は、照合の引数を受け付けない

    Scenario: issue_check の Issue の引数に template を渡すと、入力のエラーになる
      Given issues の 1 件目に template "pecot-template://issue/task" を含む issue_check の引数がある
      When エージェントが、その引数で issue_check を呼ぶ
        """
        {"method": "create"}
        """
      Then 結果の isError が true で、content に "issues.0" の "template" が知らない引数だという入力の誤りが返る
