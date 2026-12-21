@component-integration
Feature: pr_check
  エージェントは、PR を作るときに、pecot の雛形との照合で止まりたくない

  @req-pr_check-001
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

  @req-pr_check-002
  Rule: pr_check は、PR が閉じる Issue を今までどおり確かめる

    Scenario: 閉じる Issue の無い本文は、閉じる Issue の項目が返る
      Given Closes # の行の無い PR の本文と、head のブランチの Issue が Task である読み取りの結果がある
      When エージェントが、その本文で pr_check を呼ぶ
        """
        {"method": "create"}
        """
      Then 結果の problems に、code が missing-closes の項目がある

  @req-pr_check-003
  Rule: pr_check は、照合の引数を受け付けない

    Scenario: pr_check に screenshot を渡すと、入力のエラーになる
      Given 末尾に "Closes #12" のある PR の本文がある
      When エージェントが、次の引数と本文で pr_check を呼ぶ
        """
        {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "main", "screenshot": "画面の変更なし"}
        """
      Then 結果の isError が true で、content に "screenshot" が知らない引数だという入力の誤りが返る
