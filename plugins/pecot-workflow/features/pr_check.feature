Feature: pr_check
  エージェントは、PR を作るときに、pecot の雛形との照合で止まりたくない

  @req-pr_check-001
  Rule: pr_check は、本文の見出しと画像を確かめない

    @component-integration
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

    @component-integration
    Scenario: 閉じる Issue の無い本文は、閉じる Issue の項目が返る
      Given Closes # の行の無い PR の本文と、head のブランチの Issue が Task である読み取りの結果がある
      When エージェントが、その本文で pr_check を呼ぶ
        """
        {"method": "create"}
        """
      Then 結果の problems に、code が missing-closes の項目がある

  @req-pr_check-003
  Rule: pr_check は、照合の引数を受け付けない

    @component-integration
    Scenario: pr_check に screenshot を渡すと、入力のエラーになる
      Given 末尾に "Closes #12" のある PR の本文がある
      When エージェントが、次の引数と本文で pr_check を呼ぶ
        """
        {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "main", "screenshot": "画面の変更なし"}
        """
      Then 結果の isError が true で、content に "screenshot" が知らない引数だという入力の誤りが返る

  @req-pr_check-004
  Rule: pr_check は、head の owner と一致する remote のブランチで、push の状態を判定する

    @system-integration
    Scenario: head の owner が fork の owner だと、fork の remote のブランチで判定する
      Given `acme/demo` を含むプロジェクトの設定があり、host が `github.com` になっている
      And Git リポジトリに、次の remote がある
        | 名前   | URL                                 |
        | origin | git@github.com:acme/demo.git        |
        | fork   | https://github.com/octocat/demo.git |
      And ローカルのブランチ `feat/demo/12` があり、どの remote にも push されていない
      When MCP のクライアントが、`head` が `octocat:feat/demo/12` の次の入力で `pr_check` を呼び出す
        """
        {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "octocat:feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}
        """
      Then problems が、field が `head`、code が `unpushed-commits` の 1 件になる
      And その message が次の文になる
        """
        Push Status: fork/feat/demo/12 does not exist (not pushed) (fix: git push fork feat/demo/12)
        """

    @system-integration
    Scenario: head の owner と一致する remote が 2 つあると、git remote の出力の最初の remote のブランチで判定する
      Given `acme/demo` を含むプロジェクトの設定があり、host が `github.com` になっている
      And Git リポジトリに、次の remote がある
        | 名前   | URL                                  |
        | origin | git@github.com:acme/demo.git         |
        | fork   | https://github.com/octocat/demo.git  |
        | alpha  | https://github.com/octocat/other.git |
      And ローカルのブランチ `feat/demo/12` があり、どの remote にも push されていない
      When MCP のクライアントが、`head` が `octocat:feat/demo/12` の次の入力で `pr_check` を呼び出す
        """
        {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "octocat:feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}
        """
      Then problems の message が次の文になる
        """
        Push Status: alpha/feat/demo/12 does not exist (not pushed) (fix: git push alpha feat/demo/12)
        """

    @system-integration
    Scenario: head の owner と一致する remote が無いと、remote を追加するコマンドを案内する
      Given `acme/demo` を含むプロジェクトの設定があり、host が `github.com` になっている
      And Git リポジトリに、次の remote がある
        | 名前   | URL                          |
        | origin | git@github.com:acme/demo.git |
        | local  | /srv/git/x.git               |
      And ローカルのブランチ `feat/demo/12` がある
      When MCP のクライアントが、`head` が `octocat:feat/demo/12` の次の入力で `pr_check` を呼び出す
        """
        {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "octocat:feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}
        """
      Then problems が、field が `head`、code が `unpushed-commits` の 1 件になる
      And その message が次の文になる
        """
        Push Status: no git remote points to a repository of octocat on github.com (fix: git remote add fork https://github.com/octocat/demo.git)
        """
