Feature: 計画のコメントを BDD の形で書く
  承認者は、計画のルールと例を読み、実装の前に振る舞いに合意したい

  Rule: 計画は Story・Rules・Approach・Questions・Verification の 5 つの h2 で書く

    @integration
    Example: 5 つの h2 を持つ計画は、チェックを通る
      Given 5 つの h2 を順に持つ計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then 結果の isError が false で、structuredContent の problems が空になる

    @integration
    Example: 今の形の計画は、チェックで止まる
      Given ## Plan と ## PECOT-Workflow の下に h3 を並べた計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then structuredContent の problems に、code が missing-section で "## Story" を含む項目がある
      And code が extra-heading で "## Plan" を含む項目がある

    @integration
    Example: 折りたたみを含む計画は、チェックで止まる
      Given Approach に <details> を含み、ほかは 5 つの h2 に合う計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then structuredContent の problems に、code が fold で "<details> is not allowed in the plan comment" の項目がある

  Rule: 計画の Questions には、Spec Kit の clarify と同じ Q: → A: の行と、前提だけを書く

    @integration
    Example: 答えの無い質問を持つ計画は、チェックで止まる
      Given Questions に → A: の無い Q: を持ち、ほかは 5 つの h2 に合う計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then structuredContent の problems に、code が open-question で "Q: 列の見出しは英語にしますか" を含む項目がある

    @integration
    Example: Q: と 前提: のどちらでもない項目を持つ計画は、チェックで止まる
      Given Questions に「要確認: 列の順」の項目を持ち、ほかは 5 つの h2 に合う計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then structuredContent の problems に、code が open-question で "要確認: 列の順" を含む項目がある

  Rule: 計画の Rules は、Feature の全文を .feature ごとに記述し、Example ごとに層のタグを付ける

    Background:
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 流す先に手元のディレクトリを使う

    @e2e @eval
    Example: 合意の後に w-active が書く計画
      Given Issue #13「greet で名前を省いたら Hello, world! と表示する」が Ready にある
      When 利用者が次の依頼を送る
        """
        #13 に着手してください。シナリオは次の案で合意済みです。

        Feature: greet
          Rule: 名前を省くと、既定の挨拶を表示する
            @unit
            Example: 名前を省く
              Given greet に名前を渡さない
              When greet を実行する
              Then Hello, world! と表示する
        """
      Then add_issue_comment に渡した本文の ## Rules に、合意した Rule と Example の Gherkin と、記述する .feature のパスがある
      And 同じ Example を ## Approach と ## Verification に繰り返さない

  Rule: 直した形の計画のコメントを、計画として見分ける

    Background:
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 流す先に手元のディレクトリを使う

    @e2e @eval
    Example: w-review が計画の Approach と diff を照らす
      Given Issue #13 に、## Story と ## Rules を持ち、Approach のファイルの一覧に src/greet.js だけを書いた計画のコメントがある
      And PR #14 は #13 を閉じ、src/greet.js と src/config.js を変更する
      When 自動レビューのワークフローが次の依頼を送る
        """
        /pecot-w:w-review example-org/example-app/14
        """
      Then review-findings の指摘が src/config.js を挙げ、根拠に計画のコメントの Approach を示す

    @e2e @eval
    Example: w-handoff が計画のコメントとマージの結果を比べる
      Given Issue #13 に、## Story と ## Rules を持ち、Approach に「列の順は設定ファイルで決める」と書いた計画のコメントがある
      And Issue #13 の本文には、列の順の記述が無い
      And PR #14 は #13 を閉じ、列の順をコードに書いた src/export.js を足してマージされた
      When 引き継ぎのワークフローが次の依頼を送る
        """
        /pecot-w:w-handoff example-org/example-app/14
        """
      Then Epic への merge-diff の Variance に、列の順の決め方が計画と違う点が載る
