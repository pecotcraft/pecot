Feature: pr_check

  PR を作成・更新する前に、本文とブランチの誤り、commit と push の漏れを確認するツールです。w-pr が、PR を作成・更新するときに使用します。

  @PW-MCP-PR_CHECK-002
  Rule: pr_check は、もし PR で完了する Issue を閉じる記載が本文に無いなら、本文に追加する記載を返す

    @component-integration @PW-MCP-PR_CHECK-002-001
    Scenario: 本文に Issue を閉じる記載が無いと、`Closes #12` を追加するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And Task の Issue `#12` のブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、本文に `Closes` の無い PR を作成する前に、内容の誤りを確認する
      Then 本文に `Closes #12` を追加するように案内される

    @component-integration @PW-MCP-PR_CHECK-002-002
    Scenario: 本文の記載が別の Issue の `Closes #99` だけだと、`Closes #12` を追加するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And Task の Issue `#12` のブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、本文に `Closes #99` だけを記載した PR を作成する前に、内容の誤りを確認する
      Then 本文に `Closes #12` を追加するように案内される

    @component-integration @PW-MCP-PR_CHECK-002-003
    Scenario: 本文の記載が `Closes: #12` だけだと、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And Task の Issue `#12` のブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、本文に `Closes: #12` だけを記載した PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @component-integration @PW-MCP-PR_CHECK-002-004
    Scenario: 本文の記載が `Closes #12です` だけだと、`Closes #12` を追加するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And Task の Issue `#12` のブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、本文に `Closes #12です` だけを記載した PR を作成する前に、内容の誤りを確認する
      Then 本文に `Closes #12` を追加するように案内される

    @component-integration @PW-MCP-PR_CHECK-002-005
    Scenario: 本文を省略すると、`Closes #12` を追加するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And Task の Issue `#12` のブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、本文の無い PR を作成する前に、内容の誤りを確認する
      Then 本文に `Closes #12` を追加するように案内される

    @component-integration @PW-MCP-PR_CHECK-002-006
    Scenario: `#12` が Epic だと、本文に Issue を閉じる記載が無くても、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And Epic の Issue `#12` のブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、本文に `Closes` の無い PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @component-integration @PW-MCP-PR_CHECK-002-007
    Scenario: 開発ブランチの `develop` からリリースのブランチの `main` への PR だと、本文に Issue を閉じる記載が無くても、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `develop` に、リリースのブランチが `main` に設定されている
      And ブランチ `develop` が、remote に push されている
      When エージェントが、本文に `Closes` の無い、`develop` から `main` への PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

  @PW-MCP-PR_CHECK-006
  Rule: pr_check は、もし Issue の作業の PR のブランチが Issue に紐づいていないなら、Issue に紐づくブランチを使用するように案内する

    @component-integration @PW-MCP-PR_CHECK-006-001
    Scenario: Issue の番号の無い `claude/project-thread-abc123` から PR を作成すると、Issue に紐づくブランチを使用するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `claude/project-thread-abc123` の作業が、`main` から開始されている
      And ブランチ `claude/project-thread-abc123` が、remote に push されている
      When エージェントが、`claude/project-thread-abc123` から PR を作成する前に、内容の誤りを確認する
      Then Issue に紐づくブランチから PR を作成するように案内される

    @component-integration @PW-MCP-PR_CHECK-006-002
    Scenario: Issue の無い作業のブランチ `docs/typo` から PR を作成すると、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And Issue の無い作業のブランチ `docs/typo` が、remote に push されている
      When エージェントが、`docs/typo` から PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

  @PW-MCP-PR_CHECK-004
  Rule: pr_check は、もし PR に含まれない変更が作業ツリーかブランチにあるなら、変更を PR に含める操作を案内する

    @system-integration @PW-MCP-PR_CHECK-004-001
    Scenario: push していない commit があると、push するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And ブランチ `feat/demo/12` に、push していない commit がある
      When エージェントが、PR を作成する前に、内容の誤りを確認する
      Then commit を push するように案内される

    @system-integration @PW-MCP-PR_CHECK-004-002
    Scenario: commit していないファイルがあると、commit するように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 作業ツリーに、commit していないファイルがある
      When エージェントが、PR を作成する前に、内容の誤りを確認する
      Then 変更を commit するように案内される

    @system @PW-MCP-PR_CHECK-004-003
    Scenario: push していない commit と、commit していないファイルの両方があると、2 件の問題を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And ブランチ `feat/demo/12` に、push していない commit がある
      And 作業ツリーに、commit していないファイルがある
      When エージェントが、PR を作成する前に、内容の誤りを確認する
      Then push していない commit と、commit していない変更の 2 件が案内される

    @system-integration @PW-MCP-PR_CHECK-004-004
    Scenario: stash に変更が残っていても、commit と push が済んでいると、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And 作業の開始の前の変更が、stash に残っている
      And ブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @system @PW-MCP-PR_CHECK-004-005
    Scenario: ブランチが fork に push されていると、origin に無くても、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And clone に、`octocat/demo` を指す remote `fork` がある
      And ブランチ `feat/demo/12` が、`fork` だけに push されている
      When エージェントが、`octocat` の fork のブランチから PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @system-integration @PW-MCP-PR_CHECK-004-006
    Scenario: fork のブランチが push されていないと、remote の `fork` に push するように案内する
      Given GitHub.com にある `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And clone に、`https://github.com/octocat/demo.git` を指す remote `fork` がある
      And ブランチ `feat/demo/12` が、どの remote にも push されていない
      When エージェントが、`octocat` の fork のブランチから PR を作成する前に、内容の誤りを確認する
      Then `git push fork feat/demo/12` で push するように案内される

    @system-integration @PW-MCP-PR_CHECK-004-007
    Scenario: `octocat` のリポジトリを指す remote が無いと、remote を追加するコマンドを案内する
      Given GitHub.com にある `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And clone に、`octocat` のリポジトリを指す remote が無い
      And ブランチ `feat/demo/12` が、どの remote にも push されていない
      When エージェントが、`octocat` の fork のブランチから PR を作成する前に、内容の誤りを確認する
      Then `git remote add fork https://github.com/octocat/demo.git` で remote を追加するように案内される

    @system-integration @PW-MCP-PR_CHECK-004-008
    Scenario: `feat/demo/11` の上にスタックしたブランチが remote と異なっていると、ブランチをスタックし直すように案内する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 手元と remote の `feat/demo/12` に、互いに無い commit がある
      And 親の PR が開いている
      And remote の `feat/demo/11` に、commit が 1 件追加されている
      When エージェントが、base が `feat/demo/11` の PR を作成する前に、内容の誤りを確認する
      Then ブランチをスタックし直すように案内される

    @system-integration @PW-MCP-PR_CHECK-004-009
    Scenario: スタックし直す先の `feat/demo/11` が削除されていると、remote の commit を取り込むように案内する
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 手元と remote の `feat/demo/12` に、互いに無い commit がある
      And 親の PR が、マージされずに閉じている
      And 親のブランチ `feat/demo/11` が、remote から削除されている
      When エージェントが、base が `feat/demo/11` の PR を作成する前に、内容の誤りを確認する
      Then remote の commit を `git pull --rebase` で取り込むように案内される

    @system-integration @PW-MCP-PR_CHECK-004-010
    Scenario: `integration/demo` へのスタックし直しの push が拒否された後に、PR の内容の誤りを確認すると、ブランチをスタックし直すように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`integration/demo` から開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And remote の `integration/demo` に commit が 1 件追加されている
      And 前回のスタックし直しの push が、remote に拒否されている
      When エージェントが、base が `integration/demo` の PR を作成する前に、内容の誤りを確認する
      Then ブランチをスタックし直すように案内される

    @system-integration @PW-MCP-PR_CHECK-004-011
    Scenario: `integration/demo` の削除の後に、`main` へのスタックし直しの push が拒否されていると、ブランチをスタックし直すように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`integration/demo` から開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、squash で `main` にマージされている
      And ブランチ `integration/demo` が、remote から削除されている
      And 前回のスタックし直しの push が、remote に拒否されている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then ブランチをスタックし直すように案内される

    @system-integration @PW-MCP-PR_CHECK-004-012
    Scenario: `main` へのスタックし直しの push が拒否された後に、`integration/demo` の PR を読み取らずに PR の内容を確認すると、PR の読み取りとスタックし直しを案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`integration/demo` から開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、squash で `main` にマージされている
      And ブランチ `integration/demo` が、remote から削除されている
      And 前回のスタックし直しの push が、remote に拒否されている
      When エージェントが、`integration/demo` の PR を読み取らずに、PR を作成する前に、内容の誤りを確認する
      Then `integration/demo` の PR を、`list_pull_requests` で読み取るように案内される
      And ブランチをスタックし直すように案内される

  @PW-MCP-PR_CHECK-005
  Rule: pr_check は、もし base が、作業を開始したブランチと親の PR の状態で決まるマージ先と異なるなら、正しいマージ先を返す

    @component-integration @PW-MCP-PR_CHECK-005-001
    Scenario: `main` から開始した作業で base に `release` を指定すると、`main` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、base が `release` の PR を作成する前に、内容の誤りを確認する
      Then base を `main` に変更するように案内される

    @component-integration @PW-MCP-PR_CHECK-005-002
    Scenario: 開発ブランチ以外の `integration/demo` から開始した作業で base に `main` を指定すると、`integration/demo` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`integration/demo` から開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then base を `integration/demo` に変更するように案内される

    @component-integration @PW-MCP-PR_CHECK-005-003
    Scenario: 親の PR のマージの前に、`main` を base として指定すると、親の PR のブランチ `feat/demo/10` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/10` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が開いている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then base を `feat/demo/10` に変更するように案内される

    @component-integration @PW-MCP-PR_CHECK-005-004
    Scenario: 親の PR のマージの後に、親の PR のブランチを base として指定すると、マージ先の `main` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/10` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`main` にマージされている
      When エージェントが、base が `feat/demo/10` の PR を作成する前に、内容の誤りを確認する
      Then base を `main` に変更するように案内される

    @component-integration @PW-MCP-PR_CHECK-005-005
    Scenario: 親の PR が `feat/demo/10` へマージされた後に、`main` を base として指定すると、マージ先の `feat/demo/10` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/11` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`feat/demo/10` にマージされている
      And ブランチ `feat/demo/10` が、remote にある
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then base を `feat/demo/10` に変更するように案内される

    @component-integration @PW-MCP-PR_CHECK-005-006
    Scenario: 親の PR が `feat/demo/10` へマージされた後に、`feat/demo/10` を base として指定すると、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/11` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`feat/demo/10` にマージされている
      And ブランチ `feat/demo/10` が、remote にある
      When エージェントが、base が `feat/demo/10` の PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @component-integration @PW-MCP-PR_CHECK-005-007
    Scenario: 親の PR のマージ先の `integration/demo` へスタックし直した後に、`integration/demo` を base として指定すると、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、base が `integration/demo` の PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

  @PW-MCP-PR_CHECK-007
  Rule: pr_check は、もし親の PR が無いかマージされずに閉じているなら、マージ先を推測せずに、親の PR を開くように案内する

    @component-integration @PW-MCP-PR_CHECK-007-001
    Scenario: 親の PR がマージされずに閉じていると、`feat/demo/10` の PR を開くように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/10` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、マージされずに閉じている
      When エージェントが、base が `feat/demo/10` の PR を作成する前に、内容の誤りを確認する
      Then `feat/demo/10` の PR をもう一度開くか、新しく作成するように案内される

    @component-integration @PW-MCP-PR_CHECK-007-002
    Scenario: 親のブランチの PR が 1 件も無いと、`feat/demo/10` の PR を開くように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/10` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親のブランチの PR が、1 件も無い
      When エージェントが、base が `feat/demo/10` の PR を作成する前に、内容の誤りを確認する
      Then `feat/demo/10` の PR をもう一度開くか、新しく作成するように案内される

  @PW-MCP-PR_CHECK-008
  Rule: pr_check は、もし作業ディレクトリが PR のリポジトリの clone でも fork の clone でもないなら、PR のリポジトリの clone を指定するように案内する

    @component-integration @PW-MCP-PR_CHECK-008-001
    Scenario: `acme/other` の clone で `acme/demo` の PR を確認すると、`acme/demo` の clone を指定するように案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And 作業ディレクトリが、`acme/other` の clone になっている
      And ブランチ `feat/demo/12` が、`acme/other` の remote に push されている
      When エージェントが、`acme/demo` の PR を作成する前に、内容の誤りを確認する
      Then `acme/demo` の clone を指定するように案内される

    @component-integration @PW-MCP-PR_CHECK-008-002
    Scenario: `octocat/demo` の clone で、`octocat` の fork のブランチからの PR を確認すると、誤りを案内しない
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And 作業ディレクトリが、fork の `octocat/demo` の clone になっている
      And ブランチ `feat/demo/12` が、`octocat/demo` の remote に push されている
      When エージェントが、`octocat` の fork のブランチから `acme/demo` への PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

  @PW-MCP-PR_CHECK-009
  Rule: pr_check は、もし確認に必要な PR か Issue の読み取りの結果が無いなら、推測で判定せずに、必要な読み取りを案内する

    @component-integration @PW-MCP-PR_CHECK-009-001
    Scenario: 親の PR を読み取っていないと、`feat/demo/10` の PR の読み取りを案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/10` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And エージェントが、親の PR を読み取っていない
      When エージェントが、PR を作成する前に、内容の誤りを確認する
      Then `feat/demo/10` の PR を読み取るように案内される

    @component-integration @PW-MCP-PR_CHECK-009-002
    Scenario: 本文に Issue を閉じる記載が無く、`#12` も読み取っていないと、`#12` の読み取りを案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And Task の Issue `#12` のブランチ `feat/demo/12` が、remote に push されている
      And エージェントが、`#12` を読み取っていない
      When エージェントが、本文に `Closes` の無い PR を作成する前に、内容の誤りを確認する
      Then Issue `#12` を読み取るように案内される

  @PW-MCP-PR_CHECK-010
  Rule: pr_check は、もし base を確認する PR のブランチがチェックアウトされていないなら、PR のブランチをチェックアウトするように案内する

    @component-integration @PW-MCP-PR_CHECK-010-001
    Scenario: PR のブランチと別の `main` をチェックアウトしていると、`feat/demo/12` をチェックアウトするように案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/10` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 作業ディレクトリで、`main` がチェックアウトされている
      When エージェントが、`feat/demo/12` から base が `main` の PR を作成する前に、内容の誤りを確認する
      Then `feat/demo/12` をチェックアウトした作業ディレクトリで確認するように案内される

    @component-integration @PW-MCP-PR_CHECK-010-002
    Scenario: `main` をチェックアウトして PR の本文だけを更新すると、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And ブランチ `feat/demo/12` の PR が開いている
      And 作業ディレクトリで、`main` がチェックアウトされている
      When エージェントが、本文に `Closes #12` を記載して PR を更新する前に、内容の誤りを確認する
      Then 誤りが案内されない

  @PW-MCP-PR_CHECK-011
  Rule: `pr_check` は、もし base のブランチが削除され、そのブランチの PR の読み取りの結果が reads に無いなら、読み取りに使用するツールと入力を返す

    @component-integration @PW-MCP-PR_CHECK-011-001
    Scenario: `feat/demo/10` の PR を読み取らずに PR の内容を確認すると、`feat/demo/10` の PR の読み取りを案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/11` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`feat/demo/10` にマージされている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、`feat/demo/10` の PR を読み取らずに、PR を作成する前に、内容の誤りを確認する
      Then `feat/demo/10` の PR を、`list_pull_requests` で読み取るように案内される

    @component-integration @PW-MCP-PR_CHECK-011-002
    Scenario: `integration/demo` の PR を読み取らずに PR の内容を確認すると、`integration/demo` の PR の読み取りを案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、`integration/demo` の PR を読み取らずに、PR を作成する前に、内容の誤りを確認する
      Then `integration/demo` の PR を、`list_pull_requests` で読み取るように案内される

  @PW-MCP-PR_CHECK-012
  Rule: `pr_check` は、base のブランチが、そのブランチの PR のマージの後に削除されると、そのブランチの PR のマージ先を base とする

    @component-integration @PW-MCP-PR_CHECK-012-001
    Scenario: `feat/demo/10` が `main` へマージされて削除された後に、`main` を base として指定すると、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/11` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、`main` にマージされている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @component-integration @PW-MCP-PR_CHECK-012-002
    Scenario: `feat/demo/10` が `main` へマージされて削除された後に、`feat/demo/10` を base として指定すると、`main` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/11` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、`main` にマージされている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、base が `feat/demo/10` の PR を作成する前に、内容の誤りを確認する
      Then base を `main` に変更するように案内される

    @component-integration @PW-MCP-PR_CHECK-012-003
    Scenario: `integration/demo` が `main` へマージされて削除された後に、`main` を base として指定すると、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、`main` にマージされている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @component-integration @PW-MCP-PR_CHECK-012-004
    Scenario: `integration/demo` が `main` へマージされて削除された後に、`integration/demo` を base として指定すると、`main` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、`main` にマージされている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、base が `integration/demo` の PR を作成する前に、内容の誤りを確認する
      Then base を `main` に変更するように案内される

  @PW-MCP-PR_CHECK-013
  Rule: `pr_check` は、もし親の PR のブランチ以外の base がマージ前に削除されたなら、base を推測せずに、そのブランチが未マージで利用者への確認が必要なことを返す

    @component-integration @PW-MCP-PR_CHECK-013-001
    Scenario: `feat/demo/10` が PR のマージ前に削除された状態で、`main` を base として指定すると、`feat/demo/10` の PR がマージされていないことを案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/11` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、マージされずに閉じている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then `feat/demo/10` の PR がマージされずに、`feat/demo/10` が削除されたことが案内される
      And `feat/demo/10` の変更の扱いを、利用者に確認するように案内される

    @component-integration @PW-MCP-PR_CHECK-013-002
    Scenario: `integration/demo` が PR のマージ前に削除された状態で、`main` を base として指定すると、`integration/demo` の PR がマージされていないことを案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、マージされずに閉じている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then `integration/demo` の PR がマージされずに、`integration/demo` が削除されたことが案内される
      And `integration/demo` の変更の扱いを、利用者に確認するように案内される

  @PW-MCP-PR_CHECK-014
  Rule: `pr_check` は、もし Issue のブランチの作業を開始したブランチを確認できないなら、base を推測せずに、作業を開始したブランチの記録を案内する

    @component-integration @PW-MCP-PR_CHECK-014-001
    Scenario: `feat/demo/12` の作業の途中で `feat/demo/11` をチェックアウトして PR の内容を確認すると、`feat/demo/11` の作業を開始したブランチの記録を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/11` が、`feat/demo/10` から作成され、remote に push されている
      And ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And 同じ worktree で、`feat/demo/11` がチェックアウトされている
      When エージェントが、`feat/demo/11` から base が `feat/demo/10` の PR を作成する前に、内容の誤りを確認する
      Then `feat/demo/11` の作業を開始したブランチを記録するように案内される
      And base の変更が案内されない

    @component-integration @PW-MCP-PR_CHECK-014-002
    Scenario: `feat/demo/12` の作業の途中で、`main` から作成した `feat/demo/30` の PR の内容を確認すると、`feat/demo/30` の作業を開始したブランチの記録を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/30` が、`main` から作成され、remote に push されている
      And ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And 同じ worktree で、`feat/demo/30` がチェックアウトされている
      When エージェントが、`feat/demo/30` から base が `main` の PR を作成する前に、内容の誤りを確認する
      Then `feat/demo/30` の作業を開始したブランチを記録するように案内される

    @component-integration @PW-MCP-PR_CHECK-014-003
    Scenario: `feat/demo/12` の作業の開始が記録されていないと、base に指定した `feat/demo/11` を誤りと判定せずに、作業を開始したブランチの記録を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、作業の開始を記録せずに、`feat/demo/11` から作成されている
      And ブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、base が `feat/demo/11` の PR を作成する前に、内容の誤りを確認する
      Then `feat/demo/12` の作業を開始したブランチを記録するように案内される
      And base の変更が案内されない
