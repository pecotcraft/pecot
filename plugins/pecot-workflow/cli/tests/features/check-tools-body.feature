@component-integration
Feature: 書き込む前のチェックのツールは、本文の書式を確かめない
  エージェントは、Issue・コメント・PR の本文を書き込むときに、pecot の雛形との照合で止まりたくない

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

  Rule: issue_check は、題の接頭辞を今までどおり確かめる

    Scenario: 接頭辞の無い Task の題は、題の接頭辞の項目が返る
      Given 題が "一覧に状態の列を出す" で [Task] で始まらない Task の Issue の引数がある
      When エージェントが、その引数で issue_check を呼ぶ
        """
        {"method": "create"}
        """
      Then 結果の problems に、code が title-prefix の項目がある

  Rule: issue_comment_check は、計画のコメントの見出しと書き方を確かめない

    Scenario: 計画の雛形の写しで書いた、雛形に無い見出しと折りたたみを含む計画でも、項目は返らない
      Given エージェントが pecot-template://comment/plan の雛形を写し、frontmatter の鍵を記入した
      And 写しの本文に、## Plan と ### Context の見出しと、<details> の折りたたみがある
      When エージェントが、写しの frontmatter の値のある鍵と本文を引数にして、issue_comment_check を呼ぶ
        """
        {"method": "add"}
        """
      Then 結果の isError が false で、problems が空になる

  Rule: pr_check は、本文の見出しと画像を確かめない

    Scenario: PR の雛形の写しで書いた、見出しと画像の無い本文でも、本文と画像の項目は返らない
      Given エージェントが pecot-template://pr/create の雛形を写し、frontmatter の鍵を記入した
      And 写しの本文が見出しと画像の無い 1 行の文で、末尾に "Closes #12" がある
      When エージェントが、写しの frontmatter の値のある鍵と本文を引数にして、pr_check を呼ぶ
        """
        {"method": "create"}
        """
      Then 結果の problems に、code が missing-section の項目が無い
      And 結果の problems に、field が screenshot の項目が無い

  Rule: pr_check は、PR が閉じる Issue を今までどおり確かめる

    Scenario: 閉じる Issue の無い本文は、閉じる Issue の項目が返る
      Given Closes # の行の無い PR の本文と、head のブランチの Issue が Task である読み取りの結果がある
      When エージェントが、その本文で pr_check を呼ぶ
        """
        {"method": "create"}
        """
      Then 結果の problems に、code が missing-closes の項目がある

  Rule: 3 つのチェックのツールは、照合の引数を受け付けない

    Scenario: issue_comment_check に template を渡すと、入力のエラーになる
      Given 計画のコメントの本文がある
      When エージェントが、次の引数と本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "acme", "repo": "demo", "issue_number": 12, "template": "pecot-template://comment/plan"}
        """
      Then 結果の isError が true で、content に "template" が知らない引数だという入力の誤りが返る

    Scenario: pr_check に screenshot を渡すと、入力のエラーになる
      Given 末尾に "Closes #12" のある PR の本文がある
      When エージェントが、次の引数と本文で pr_check を呼ぶ
        """
        {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "main", "screenshot": "画面の変更なし"}
        """
      Then 結果の isError が true で、content に "screenshot" が知らない引数だという入力の誤りが返る

    Scenario: issue_check の Issue の引数に template を渡すと、入力のエラーになる
      Given issues の 1 件目に template "pecot-template://issue/task" を含む issue_check の引数がある
      When エージェントが、その引数で issue_check を呼ぶ
        """
        {"method": "create"}
        """
      Then 結果の isError が true で、content に "issues.0" の "template" が知らない引数だという入力の誤りが返る
