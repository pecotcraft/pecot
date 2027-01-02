Feature: session_show

  作業中のブランチと Issue、比較するブランチを返すツールです。w-pr が、PR を作成するときに使用します。

  @PW-MCP-SESSION_SHOW-001
  Rule: session_show は、名前の末尾に番号があるブランチの上で作業している間、その番号の Issue を返す

    @component-integration @PW-MCP-SESSION_SHOW-001-001
    Scenario: `feat/demo/12` で作業していると、`acme/demo` の Issue 12 を返す
      Given `acme/demo` の clone で、ブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、作業の状態を表示する
      Then 作業中の Issue として、`acme/demo` の Issue 12 が表示される

    @system-integration @PW-MCP-SESSION_SHOW-001-002
    Scenario: `feat/demo/12` の rebase がコンフリクトで停止していると、`acme/demo` の Issue 12 を返す
      Given `acme/demo` の clone で、ブランチ `feat/demo/12` の rebase がコンフリクトで停止している
      When エージェントが、作業の状態を表示する
      Then 作業中の Issue として、`acme/demo` の Issue 12 が表示される

    @component-integration @PW-MCP-SESSION_SHOW-001-003
    Scenario: `topic` で作業していると、Issue を返さない
      Given `acme/demo` の clone で、ブランチ `topic` がチェックアウトされている
      When エージェントが、作業の状態を表示する
      Then 作業中の Issue は表示されない

  @PW-MCP-SESSION_SHOW-002
  Rule: session_show は、前提の Issue のブランチの上で作業している間、そのブランチを比較するブランチとして返す

    @component-integration @PW-MCP-SESSION_SHOW-002-001
    Scenario: `feat/demo/11` から `feat/demo/12` の作業を開始していると、remote の `feat/demo/11` を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、前提の Issue 11 のブランチ `feat/demo/11` から開始されている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `feat/demo/11` が表示される

    @component-integration @PW-MCP-SESSION_SHOW-002-002
    Scenario: `acme/demo` がどのプロジェクトの設定にも登録されていなくても、`feat/demo/11` の上で作業していると、remote の `feat/demo/11` を返す
      Given `acme/demo` が、どのプロジェクトの設定にも登録されていない
      And ブランチ `feat/demo/12` の作業が、前提の Issue 11 のブランチ `feat/demo/11` から開始されている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `feat/demo/11` が表示される

  @PW-MCP-SESSION_SHOW-003
  Rule: session_show は、前提の Issue のブランチの上で作業している間、前提の Issue を返す

    @component-integration @PW-MCP-SESSION_SHOW-003-001
    Scenario: `feat/demo/11` から `feat/demo/12` の作業を開始していると、`acme/demo` の Issue 11 を返す
      Given `acme/demo` の clone で、ブランチ `feat/demo/12` の作業が、前提の Issue 11 のブランチ `feat/demo/11` から開始されている
      When エージェントが、作業の状態を表示する
      Then 前提の Issue として、`acme/demo` の Issue 11 が表示される

  @PW-MCP-SESSION_SHOW-004
  Rule: session_show は、開発ブランチか、開発ブランチの上のブランチで作業している間、開発ブランチを比較するブランチとして返す

    @component-integration @PW-MCP-SESSION_SHOW-004-001
    Scenario: `main` から `feat/demo/12` の作業を開始していると、remote の `main` を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `main` が表示される

    @component-integration @PW-MCP-SESSION_SHOW-004-002
    Scenario: `feat/demo/12` の作業の途中で `main` をチェックアウトすると、警告せずに remote の `main` を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And 同じ worktree で、`main` がチェックアウトされている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `main` が表示される
      And 警告は表示されない

    @component-integration @PW-MCP-SESSION_SHOW-004-003
    Scenario: `main` から開始した作業で remote に接続できないと、警告せずに remote の `main` を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`main` から開始されている
      And remote に接続できない
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `main` が表示される
      And 警告は表示されない

    @component-integration @PW-MCP-SESSION_SHOW-004-004
    Scenario: `feat/demo/11` から開始した `feat/demo/12` を `main` へスタックし直すと、remote の `main` を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And 前提の Issue のブランチ `feat/demo/11` から開始した `feat/demo/12` が、`main` へスタックし直されている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `main` が表示される
      And 前提の Issue は表示されない

  @PW-MCP-SESSION_SHOW-005
  Rule: session_show は、もし作業を開始したブランチを確認できないなら、確認できないという警告と一緒に、開発ブランチを返す

    @component-integration @PW-MCP-SESSION_SHOW-005-001
    Scenario: `feat/demo/12` の作業の記録が失われていると、警告と一緒に remote の `main` を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業を開始したブランチの記録が無い
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `main` が表示される
      And 作業を開始したブランチを確認できないことが、警告として表示される

    @component-integration @PW-MCP-SESSION_SHOW-005-002
    Scenario: `feat/demo/12` の作業の途中で `feat/demo/11` をチェックアウトすると、警告と一緒に remote の `main` を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And 同じ worktree で、`feat/demo/11` がチェックアウトされている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `main` が表示される
      And 作業を開始したブランチを確認できないことが、警告として表示される

    @component-integration @PW-MCP-SESSION_SHOW-005-003
    Scenario: `feat/demo/12` の作業の途中で `topic` をチェックアウトすると、警告と一緒に remote の `main` を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And 同じ worktree で、`topic` がチェックアウトされている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `main` が表示される
      And 作業を開始したブランチを確認できないことが、警告として表示される

    @component-integration @PW-MCP-SESSION_SHOW-005-004
    Scenario: `feat/demo/12` の作業の記録が読み取れない内容だと、警告と一緒に remote の `main` を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業を開始したブランチの記録が、読み取れない内容になっている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `main` が表示される
      And 作業を開始したブランチを確認できないことが、警告として表示される

  @PW-MCP-SESSION_SHOW-006
  Rule: session_show は、もし作業を開始したブランチが remote から削除されているなら、比較するブランチを返さずに、スタックし直すように案内する

    @system-integration @PW-MCP-SESSION_SHOW-006-001
    Scenario: 前提の Issue の PR のマージの後に `feat/demo/11` が削除されていると、スタックし直すように案内する
      Given ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And `feat/demo/11` の PR がマージされ、remote の `feat/demo/11` が削除されている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチは表示されない
      And remote に `feat/demo/11` が無いため、スタックし直すように案内される

    @system @PW-MCP-SESSION_SHOW-006-002
    Scenario: 前提の Issue が無い作業を開始した `integration/demo` が削除されていると、スタックし直すように案内する
      Given ブランチ `feat/demo/12` の作業が、前提の Issue のブランチではない `integration/demo` から開始されている
      And remote の `integration/demo` が削除されている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチは表示されない
      And remote に `integration/demo` が無いため、スタックし直すように案内される

  @PW-MCP-SESSION_SHOW-007
  Rule: session_show は、もし作業を開始したブランチを remote から取得していないなら、比較するブランチを返さずに、取得するように案内する

    @system @PW-MCP-SESSION_SHOW-007-001
    Scenario: remote にある `feat/demo/11` を手元に取得していないと、`feat/demo/11` を取得するように案内する
      Given ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And remote の `feat/demo/11` が、手元に取得されていない
      When エージェントが、作業の状態を表示する
      Then 比較するブランチは表示されない
      And remote の `feat/demo/11` を取得するように案内される

  @PW-MCP-SESSION_SHOW-008
  Rule: session_show は、開発ブランチ以外のブランチの上で作業している間、もし remote に接続できないなら、削除を確認できないという警告と前に取得した比較するブランチを返す

    @system-integration @PW-MCP-SESSION_SHOW-008-001
    Scenario: `feat/demo/11` を取得した後で remote に接続できないと、警告と一緒に remote の `feat/demo/11` を返す
      Given ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And remote の `feat/demo/11` が、手元に取得されている
      And remote に接続できない
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `feat/demo/11` が表示される
      And `feat/demo/11` が削除されていないかを確認できないことが、警告として表示される

  @PW-MCP-SESSION_SHOW-009
  Rule: session_show は、開発ブランチと比較する作業の間、もし開発ブランチの設定を特定できないなら、比較するブランチを返さずに理由を返す

    @component-integration @PW-MCP-SESSION_SHOW-009-001
    Scenario: `acme/demo` がどのプロジェクトの設定にも登録されていないと、登録されていないことを返す
      Given `acme/demo` が、どのプロジェクトの設定にも登録されていない
      And `acme/demo` の clone で、ブランチ `feat/demo/12` の作業が、`main` から開始されている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチは表示されない
      And `acme/demo` が、どのプロジェクトの設定にも登録されていないことが表示される

    @component-integration @PW-MCP-SESSION_SHOW-009-002
    Scenario: `acme/demo` が 2 つのプロジェクトの設定にあると、候補の設定の名前を返す
      Given `acme/demo` が、プロジェクトの設定 `github.com_acme_1` と `github.com_acme_2` に登録されている
      And どちらの設定も、アクティブになっていない
      And `acme/demo` の clone で、ブランチ `feat/demo/12` の作業が、`main` から開始されている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチは表示されない
      And 設定を 1 つ選ぶように、`github.com_acme_1` と `github.com_acme_2` が案内される

  @PW-MCP-SESSION_SHOW-010
  Rule: `session_show` は、開発ブランチでも前提の Issue のブランチでもない remote のブランチの上で作業している間、そのブランチを base とする

    @component-integration @PW-MCP-SESSION_SHOW-010-001
    Scenario: `integration/demo` へスタックし直した後に、作業の状態を表示すると、比較するブランチとして `integration/demo` を表示する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `integration/demo` が表示される
