@component
Feature: eval の子の gh の mock

  Rule: mock の gh は、gh api の REST の実行に、Scenario の fixture を REST の形で返す

    Scenario: PR の REST のパスに対する、REST の pulls の項目の応答
      Given Scenario の mock の github に、PR #21 の REST の形の fixture がある
      When 開発者が次のコマンドで gh api を実行する
        """
        gh api --hostname github.com repos/example-org/example-app/pulls/21
        """
      Then 応答は REST の pulls の項目 `state`・`merged`・`mergeable`・`head.sha` を含む

    Scenario: check-runs のパスに対する、ページの配列の応答
      Given Scenario の mock の github に、PR #21 の head の commit で成功した check の fixture がある
      When 開発者が次のコマンドで gh api を実行する
        """
        gh api --hostname github.com --paginate --slurp "repos/example-org/example-app/commits/<head の SHA>/check-runs?filter=latest&per_page=100"
        """
      Then 応答は JSON の配列になり、配列の各要素は 1 ページの応答になる

    Scenario: 同じパスへの複数回の呼び出しに対する、fixture の順番の応答
      Given Scenario の mock の github に、PR #21 の fixture が 2 つある
      And 1 つ目の fixture の PR は open で、2 つ目の fixture の PR は merged になっている
      When 開発者が次のコマンドで gh api を 3 回実行する
        """
        gh api --hostname github.com repos/example-org/example-app/pulls/21
        """
      Then 1 回目の応答は open で、2 回目と 3 回目の応答は merged になる

    Scenario: mock に fixture が存在しないパスに対する、エラーの応答
      Given Scenario の mock の github に、PR #21 の fixture だけがある
      When 開発者が次のコマンドで gh api を実行する
        """
        gh api --hostname github.com repos/example-org/example-app/pulls/22
        """
      Then gh は GitHub に問い合わせず、終了コード 1 で終了する
      And stderr に、`gh:` で始まる行を出力する

  Rule: claude plugin eval の子の gh は、Scenario の mock の gh になる

    Scenario: eval の子の PATH の先頭が mock の gh のディレクトリになる
      Given @eval の Scenario に、mock の github のディレクトリがある
      When scenario-runs が次のケースで claude plugin eval を起動する
        """
        w-pr
        """
      Then 子の環境の `PATH` の先頭が mock の gh のディレクトリになる
      And 子の環境の `EVAL_GH_MOCKS` が Scenario の mock の github のディレクトリを指す
