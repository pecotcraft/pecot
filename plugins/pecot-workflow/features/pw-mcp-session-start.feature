Feature: session_start

  作業の Issue とブランチの作成元を記録し、確認の結果を保存するディレクトリを作成するツールです。w-active などのスキルが、作業を開始するときと、失われた記録を作成し直すときに使用します。

  @PW-MCP-SESSION_START-001
  Rule: session_start は、作業の開始を指示されると、作業の Issue、作成元のブランチと commit、前提の Issue を記録する

    @component-integration @PW-MCP-SESSION_START-001-001
    Scenario: 前提の Issue 11 の `feat/demo/11` から Issue 12 の作業を開始すると、remote の `feat/demo/11` が比較するブランチになる
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And 前提の Issue 11 のブランチ `feat/demo/11` から作成した `feat/demo/12` が、チェックアウトされている
      When エージェントが、Issue 12 の作業を `feat/demo/11` から開始する
      Then 作業の状態に、比較するブランチとして、remote の `feat/demo/11` が表示される
      And 作業の状態に、前提の Issue として、`acme/demo` の Issue 11 が表示される

    @component-integration @PW-MCP-SESSION_START-001-002
    Scenario: 前提の Issue が無い Issue 12 の作業を `main` から開始すると、remote の `main` が比較するブランチになる
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `main` から作成した `feat/demo/12` が、チェックアウトされている
      When エージェントが、Issue 12 の作業を `main` から開始する
      Then 作業の状態に、比較するブランチとして、remote の `main` が表示される
      And 作業の状態に、前提の Issue は表示されない
      And 作業の状態に、警告は表示されない

    @system-integration @PW-MCP-SESSION_START-001-003
    Scenario: 作業の開始の後に `feat/demo/11` が squash でマージされて削除されると、`feat/demo/12` の commit だけが `main` にスタックし直される
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And 前提の Issue 11 のブランチ `feat/demo/11` から作成した `feat/demo/12` が、チェックアウトされている
      When エージェントが、Issue 12 の作業を `feat/demo/11` から開始する
      And エージェントが、`feat/demo/12` に commit を 1 件追加する
      And 利用者が、`feat/demo/11` の PR を `main` に squash でマージする
      And GitHub が、remote の `feat/demo/11` を削除する
      And エージェントが、`feat/demo/12` をスタックし直す
      Then `feat/demo/12` の commit が、`main` の先頭の上の 1 件だけになる

    @component-integration @PW-MCP-SESSION_START-001-004
    Scenario: Issue 12 の作業を開始した後に `feat/demo/30` をチェックアウトすると、Issue 12 の作業の記録を使用しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And 前提の Issue 11 のブランチ `feat/demo/11` から作成した `feat/demo/12` が、チェックアウトされている
      When エージェントが、Issue 12 の作業を `feat/demo/11` から開始する
      And エージェントが、`main` から作成された `feat/demo/30` をチェックアウトする
      Then 作業の状態に、比較するブランチとして、remote の `main` が表示される
      And 作業の状態に、Issue 12 の作業の記録であることが、警告として表示される

  @PW-MCP-SESSION_START-002
  Rule: session_start は、作業の記録がある間、作業の開始を指示されると、記録を置き換える

    @component-integration @PW-MCP-SESSION_START-002-001
    Scenario: 前提の Issue 11 がある Issue 12 の後に、前提の Issue が無い Issue 30 の作業を開始すると、remote の `main` が比較するブランチになる
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、前提の Issue 11 のブランチ `feat/demo/11` から開始されている
      And 同じ worktree で、`main` から作成した `feat/demo/30` がチェックアウトされている
      When エージェントが、Issue 30 の作業を `main` から開始する
      Then 作業の状態に、比較するブランチとして、remote の `main` が表示される
      And 作業の状態に、前提の Issue は表示されない

    @component-integration @PW-MCP-SESSION_START-002-002
    Scenario: `main` から開始したと誤って記録した Issue 12 の作業を、`feat/demo/11` から開始したと記録し直すと、remote の `feat/demo/11` が比較するブランチになる
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And 前提の Issue 11 のブランチ `feat/demo/11` から作成した `feat/demo/12` の作業が、`main` から開始したと記録されている
      When エージェントが、Issue 12 の作業を `feat/demo/11` から開始したと記録し直す
      Then 作業の状態に、比較するブランチとして、remote の `feat/demo/11` が表示される

  @PW-MCP-SESSION_START-003
  Rule: session_start は、作業の開始を指示されると、確認の結果を保存するディレクトリを Issue ごとに作成する

    @component-integration @PW-MCP-SESSION_START-003-001
    Scenario: Issue 11 の確認の結果がある clone で Issue 12 の作業を開始すると、Issue 12 の空のディレクトリを作成する
      Given `acme/demo` の clone に、Issue 11 の確認の結果が保存されている
      When エージェントが、Issue 12 の作業を `main` から開始する
      Then Issue 12 の確認の結果を保存する、空のディレクトリが作成される
      And 作成されたディレクトリの場所が表示される

    @component-integration @PW-MCP-SESSION_START-003-002
    Scenario: Issue 12 の確認の結果を保存した後に作業を開始し直すと、保存した結果を維持する
      Given `acme/demo` の clone に、Issue 12 の確認の結果が保存されている
      When エージェントが、Issue 12 の作業を `main` から開始する
      Then 保存されている Issue 12 の確認の結果が変化しない

  @PW-MCP-SESSION_START-004
  Rule: session_start は、もし記録か、確認の結果を保存するディレクトリを作成できないなら、失敗の理由を返す

    @component-integration @PW-MCP-SESSION_START-004-001
    Scenario: 作業の記録を保存できないと、保存できない場所を理由として、失敗を返す
      Given `acme/demo` の clone で、作業の記録を保存できない
      When エージェントが、Issue 12 の作業を `feat/demo/11` から開始する
      Then 作業の開始が失敗する
      And 失敗の理由に、保存できない場所が表示される

    @component-integration @PW-MCP-SESSION_START-004-002
    Scenario: Issue 11 の作業の記録がある clone で Issue 12 の記録を保存できないと、Issue 11 の作成元を使用しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/11` の作業が、前提の Issue 10 のブランチ `feat/demo/10` から開始されている
      And 同じ worktree で、`main` から作成した `feat/demo/12` がチェックアウトされている
      And 新しい作業の記録を保存できない
      When エージェントが、Issue 12 の作業を `main` から開始する
      Then 作業の開始が失敗する
      And 作業の状態に、比較するブランチとして、remote の `main` が表示される
      And 作業の状態に、作業を開始したブランチを確認できないことが、警告として表示される

    @component-integration @PW-MCP-SESSION_START-004-003
    Scenario: 確認の結果を保存するディレクトリを作成できないと、作成できないディレクトリを理由として、失敗を返す
      Given `acme/demo` の clone で、確認の結果を保存するディレクトリを作成できない
      When エージェントが、Issue 12 の作業を `main` から開始する
      Then 作業の開始が失敗する
      And 失敗の理由に、作成できないディレクトリの場所が表示される

  @PW-MCP-SESSION_START-005
  Rule: session_start は、もし作業ディレクトリが Issue のリポジトリの clone でないなら、記録せずに、Issue のリポジトリの clone を指定するように案内する

    @component-integration @PW-MCP-SESSION_START-005-001
    Scenario: `acme/other` の clone で `acme/demo` の Issue 12 の作業を開始すると、`acme/demo` の clone を指定するように案内する
      Given 作業ディレクトリが、`acme/other` の clone になっている
      And `acme/other` の clone に、進行中の作業の記録がある
      When エージェントが、`acme/demo` の Issue 12 の作業を `main` から開始する
      Then `acme/demo` の clone を指定するように案内される
      And `acme/other` の進行中の作業の記録が変化しない

  @PW-MCP-SESSION_START-006
  Rule: session_start は、もし作成元のブランチの名前に remote の名前が付いているなら、記録せずに、ブランチの名前だけを指定するように案内する

    @system @PW-MCP-SESSION_START-006-001
    Scenario: 作成元のブランチに `origin/main` を指定すると、`main` を案内する
      Given `acme/demo` の clone で、remote の `main` が取得されている
      When エージェントが、Issue 12 の作業を `origin/main` から開始する
      Then 作成元のブランチに `main` を指定するように案内される
      And 作業の記録は作成されない

    @system-integration @PW-MCP-SESSION_START-006-002
    Scenario: 取得していない `feat/demo/11` を `origin/feat/demo/11` と指定すると、`feat/demo/11` を案内する
      Given `acme/demo` の clone で、remote の `feat/demo/11` が手元に取得されていない
      When エージェントが、Issue 12 の作業を `origin/feat/demo/11` から開始する
      Then 作成元のブランチに `feat/demo/11` を指定するように案内される
      And 作業の記録は作成されない
