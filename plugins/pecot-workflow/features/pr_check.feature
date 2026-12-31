Feature: pr_check

  PR を作成・更新する前に、本文と base の誤りを確認するツールです。w-pr が、PR を作成・更新するときに使用します。

  @req-pr_check-002
  Rule: PR をマージしたら Issue が閉じるように、本文に Closes を書き忘れていないかを確認する

    @component-integration @scenario-pr_check-001
    Scenario: 本文に `Closes` が無いと、`Closes #12` を追加するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And Task の Issue `#12` のブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、本文に `Closes` の無い PR を作成する前に、内容の誤りを確認する
      Then 本文に `Closes #12` を追加するように案内される

  @req-pr_check-004
  Rule: pr_check は、もし commit か push の済んでいない変更があるなら、必要な操作を案内する

    @system-integration @scenario-pr_check-002
    Scenario: push していない commit があると、push するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` に、push していない commit がある
      When エージェントが、PR を作成する前に、内容の誤りを確認する
      Then commit を push するように案内される

    @system-integration @scenario-pr_check-003
    Scenario: commit していないファイルがあると、commit するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 作業ツリーに、commit していないファイルがある
      When エージェントが、PR を作成する前に、内容の誤りを確認する
      Then 変更を commit するように案内される

    @system @scenario-pr_check-004
    Scenario: push していない commit と、commit していないファイルの両方があると、2 件の問題を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` に、push していない commit がある
      And 作業ツリーに、commit していないファイルがある
      When エージェントが、PR を作成する前に、内容の誤りを確認する
      Then push していない commit と、commit していない変更の 2 件が案内される

    @system @scenario-pr_check-005
    Scenario: ブランチが fork に push されていると、origin に無くても、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And clone に、`octocat/demo` を指す remote `fork` がある
      And ブランチ `feat/demo/12` が、`fork` だけに push されている
      When エージェントが、`octocat` の fork のブランチから PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @system-integration @scenario-pr_check-006
    Scenario: stash に変更が残っていても、commit と push が済んでいると、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And 作業の開始の前の変更が、stash に残っている
      And ブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @system-integration @scenario-pr_check-007
    Scenario: fork のブランチが push されていないと、remote の `fork` に push するように案内する
      Given GitHub.com にある `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And clone に、次の remote がある
        | 名前   | URL                                 |
        | origin | git@github.com:acme/demo.git        |
        | fork   | https://github.com/octocat/demo.git |
      And ブランチ `feat/demo/12` が、どの remote にも push されていない
      When エージェントが、`octocat` の fork のブランチから PR を作成する前に、内容の誤りを確認する
      Then `git push fork feat/demo/12` で push するように案内される

    @system-integration @scenario-pr_check-008
    Scenario: `octocat` のリポジトリを指す remote が `fork` と `alpha` の 2 つあると、git remote の出力の最初の `alpha` に push するように案内する
      Given GitHub.com にある `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And clone に、次の remote がある
        | 名前   | URL                                  |
        | origin | git@github.com:acme/demo.git         |
        | fork   | https://github.com/octocat/demo.git  |
        | alpha  | https://github.com/octocat/other.git |
      And ブランチ `feat/demo/12` が、どの remote にも push されていない
      When エージェントが、`octocat` の fork のブランチから PR を作成する前に、内容の誤りを確認する
      Then `git push alpha feat/demo/12` で push するように案内される

    @system-integration @scenario-pr_check-009
    Scenario: `octocat` のリポジトリを指す remote が無いと、remote を追加するコマンドを案内する
      Given GitHub.com にある `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And clone に、次の remote がある
        | 名前   | URL                          |
        | origin | git@github.com:acme/demo.git |
        | local  | /srv/git/x.git               |
      And ブランチ `feat/demo/12` が、どの remote にも push されていない
      When エージェントが、`octocat` の fork のブランチから PR を作成する前に、内容の誤りを確認する
      Then `git remote add fork https://github.com/octocat/demo.git` で remote を追加するように案内される

    @system-integration @scenario-pr_check-010
    Scenario: スタックしたブランチが remote と異なっていると、ブランチをスタックし直すように案内する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 手元と remote の `feat/demo/12` に、互いに無い commit がある
      And 親の PR が、マージされずに閉じている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、base が `feat/demo/11` の PR を作成する前に、内容の誤りを確認する
      Then ブランチをスタックし直すように案内される

    @system-integration @scenario-pr_check-011
    Scenario: `integration/demo` へのスタックし直しの push が拒否された後に、PR の内容の誤りを確認すると、ブランチをスタックし直すように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`integration/demo` から開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And remote の `integration/demo` に commit が 1 件追加されている
      And 前回のスタックし直しの push が、remote に拒否されている
      When エージェントが、base が `integration/demo` の PR を作成する前に、内容の誤りを確認する
      Then ブランチをスタックし直すように案内される

  @req-pr_check-005
  Rule: 別の PR の上にスタックした PR で、マージ先のブランチを間違えていないかを確認する

    @component-integration @scenario-pr_check-012
    Scenario: 親の PR のマージの前に、`main` を base として指定すると、親の PR のブランチ `feat/demo/10` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/10` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が開いている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then base を `feat/demo/10` に変更するように案内される

    @component-integration @scenario-pr_check-013
    Scenario: 親の PR のマージの後に、親の PR のブランチを base として指定すると、マージ先の `main` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/10` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`main` にマージされている
      When エージェントが、base が `feat/demo/10` の PR を作成する前に、内容の誤りを確認する
      Then base を `main` に変更するように案内される

    @component-integration @scenario-pr_check-014
    Scenario: 親の PR が `feat/demo/10` へマージされた後に、`feat/demo/10` を base として指定すると、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/11` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`feat/demo/10` にマージされている
      And ブランチ `feat/demo/10` が、remote にある
      When エージェントが、base が `feat/demo/10` の PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @component-integration @scenario-pr_check-015
    Scenario: 親の PR が `feat/demo/10` へマージされた後に、`main` を base として指定すると、マージ先の `feat/demo/10` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/11` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`feat/demo/10` にマージされている
      And ブランチ `feat/demo/10` が、remote にある
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then base を `feat/demo/10` に変更するように案内される

    @component-integration @scenario-pr_check-016
    Scenario: 親の PR のマージ先の `integration/demo` へスタックし直した後に、`integration/demo` を base として指定すると、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、base が `integration/demo` の PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @component-integration @scenario-pr_check-017
    Scenario: 開発ブランチ以外の `integration/demo` から開始した作業で base に `main` を指定すると、`integration/demo` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`integration/demo` から開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then base を `integration/demo` に変更するように案内される

  @req-pr_check-006
  Rule: Issue に紐づくブランチから PR を作成しているかを確認する

    @component-integration @scenario-pr_check-018
    Scenario: Issue の番号の無い `claude/project-thread-abc123` から PR を作成すると、Issue に紐づくブランチを使用するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `claude/project-thread-abc123` の作業が、`main` から開始されている
      And ブランチ `claude/project-thread-abc123` が、remote に push されている
      When エージェントが、`claude/project-thread-abc123` から PR を作成する前に、内容の誤りを確認する
      Then Issue に紐づくブランチから PR を作成するように案内される
