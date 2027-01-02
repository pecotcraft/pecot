Feature: .feature の検査

  @GITHOOKS-HOOK-FEATURE_FILE-001
  Rule: check-features は、もし要件の識別子が、ファイル名と同じ `<製品か project>-<適用する範囲>-<機能>` に番号を追加した形でないなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-001-001
    Scenario: リリースのワークフローの要件に `@req-ci-workflow-release-003` を付与すると、commit を中止する
      Given `ci-workflow-release.feature` に、`@req-ci-workflow-release-003` を付与した要件が追加されている
      When 開発者が、`ci-workflow-release.feature` を commit する
      Then commit が中止される
      And `@req-ci-workflow-release-003` の行に、正しい形の `@CI-WORKFLOW-RELEASE-<番号>` が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-001-002
    Scenario: リリースのワークフローの要件に、CI の識別子 `@CI-WORKFLOW-CI-012` を付与すると、commit を中止する
      Given `ci-workflow-release.feature` に、`@CI-WORKFLOW-CI-012` を付与した要件が追加されている
      When 開発者が、`ci-workflow-release.feature` を commit する
      Then commit が中止される
      And `@CI-WORKFLOW-CI-012` の行に、正しい形の `@CI-WORKFLOW-RELEASE-<番号>` が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-001-003
    Scenario: `issue_check` の要件に `@req-issue_check-009` を付与すると、commit を中止する
      Given `pw-mcp-issue-check.feature` に、`@req-issue_check-009` を付与した要件が追加されている
      When 開発者が、`pw-mcp-issue-check.feature` を commit する
      Then commit が中止される
      And `@req-issue_check-009` の行に、正しい形の `@PW-MCP-ISSUE_CHECK-<番号>` が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-001-004
    Scenario: pecot-actions の要件に、pecot-workflow の識別子 `@PW-ACTION-BOARD_SYNC-021` を付与すると、commit を中止する
      Given `pa-action-board-sync.feature` に、`@PW-ACTION-BOARD_SYNC-021` を付与した要件が追加されている
      When 開発者が、`pa-action-board-sync.feature` を commit する
      Then commit が中止される
      And `@PW-ACTION-BOARD_SYNC-021` の行に、正しい形の `@PA-ACTION-BOARD_SYNC-<番号>` が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-001-005
    Scenario: 番号の桁か文字の誤った識別子 4 つと `@PW-MCP-ISSUE_CHECK-1000` があると、誤った 4 つの行にだけ違反を表示し、commit を中止する
      Given `pw-mcp-issue-check.feature` に、次の識別子を 1 つずつ付与した要件がある
        | @PW-MCP-ISSUE_CHECK-7    |
        | @PW-MCP-ISSUE_CHECK-0007 |
        | @pw-mcp-issue_check-007  |
        | @PW-007                  |
        | @PW-MCP-ISSUE_CHECK-1000 |
      When 開発者が、`pw-mcp-issue-check.feature` を commit する
      Then commit が中止される
      And 次の識別子の行に、正しい形の `@PW-MCP-ISSUE_CHECK-<番号>` が表示される
        | @PW-MCP-ISSUE_CHECK-7    |
        | @PW-MCP-ISSUE_CHECK-0007 |
        | @pw-mcp-issue_check-007  |
        | @PW-007                  |
      And `@PW-MCP-ISSUE_CHECK-1000` の行に、違反が表示されない

  @GITHOOKS-HOOK-FEATURE_FILE-002
  Rule: check-features は、もし `.feature` の名前が `<製品か project>-<適用する範囲>-<機能>.feature` の形でないなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-002-001
    Scenario: `tools/ci` に `link-check.feature` を追加すると、commit を中止する
      Given `tools/ci` に、`link-check.feature` が追加されている
      When 開発者が、`link-check.feature` を commit する
      Then commit が中止される
      And `link-check.feature` のパスの行に、正しい形の `ci-<適用する範囲>-<機能>.feature` が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-002-002
    Scenario: docs-site に、名前が `ci` で始まる `ci-workflow-release.feature` を追加すると、commit を中止する
      Given `tools/docs-site` に、`ci-workflow-release.feature` が追加されている
      When 開発者が、`ci-workflow-release.feature` を commit する
      Then commit が中止される
      And `ci-workflow-release.feature` のパスの行に、正しい形の `docs-site-<適用する範囲>-<機能>.feature` が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-002-003
    Scenario: 種類の一覧に無い `yml` を使用した `ci-yml-release.feature` を追加すると、commit を中止する
      Given `tools/ci` に、`ci-yml-release.feature` が追加されている
      When 開発者が、`ci-yml-release.feature` を commit する
      Then commit が中止される
      And `ci-yml-release.feature` のパスの行に、使用できる種類の一覧が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-002-004
    Scenario: pecot-tools に `aws_s3_ls.feature` を追加すると、commit を中止する
      Given pecot-tools に、`aws_s3_ls.feature` が追加されている
      When 開発者が、`aws_s3_ls.feature` を commit する
      Then commit が中止される
      And `aws_s3_ls.feature` のパスの行に、正しい形の `pt-<適用する範囲>-<機能>.feature` が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-002-005
    Scenario: 適用する範囲が MCP サーバと action の `.feature` を追加すると、commit を作成する
      Given pecot-workflow に、`pw-mcp-issue-check.feature` が追加されている
      And pecot-actions に、`pa-action-board-sync.feature` が追加されている
      When 開発者が、2 つの `.feature` を commit する
      Then commit が作成される
      And 違反が 1 件も表示されない

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-002-006
    Scenario: text-rules に `text-rules-library-lint-text.feature` を追加すると、commit を作成する
      Given text-rules に、`text-rules-library-lint-text.feature` が追加されている
      When 開発者が、`text-rules-library-lint-text.feature` を commit する
      Then commit が作成される
      And 違反が 1 件も表示されない

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-002-007
    Scenario: text-rules に `pv-mcp-lint-text.feature` を追加すると、commit を中止する
      Given text-rules に、`pv-mcp-lint-text.feature` が追加されている
      When 開発者が、`pv-mcp-lint-text.feature` を commit する
      Then commit が中止される
      And `pv-mcp-lint-text.feature` のパスの行に、正しい形の `text-rules-<適用する範囲>-<機能>.feature` が表示される

  @GITHOOKS-HOOK-FEATURE_FILE-004
  Rule: check-features は、もし要件の識別子が要件以外に付与されているなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-004-001
    Scenario: 要件の外の識別子と、1 つの要件の 2 つ目の識別子があると、commit を中止する
      Given `pw-mcp-issue-check.feature` の Feature とシナリオと Examples に、要件の識別子を付与している
      And `pw-mcp-issue-check.feature` の 1 つの要件に、`@PW-MCP-ISSUE_CHECK-011` と `@PW-MCP-ISSUE_CHECK-012` を付与している
      When 開発者が、`pw-mcp-issue-check.feature` を commit する
      Then commit が中止される
      And Feature とシナリオと Examples の行に、識別子は要件にだけ付与できることが表示される
      And 要件の行に、付与できる識別子は 1 つだけであることが表示される

  @GITHOOKS-HOOK-FEATURE_FILE-005
  Rule: check-features は、もし 1 つの要件に識別子が 2 つ以上あるなら、commit を中止する

  @GITHOOKS-HOOK-FEATURE_FILE-006
  Rule: check-features は、もし要件の識別子が重複しているなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-006-001
    Scenario: 2 つの要件に `@PW-MCP-ISSUE_CHECK-003` を付与すると、commit を中止する
      Given `pw-mcp-issue-check.feature` に、`@PW-MCP-ISSUE_CHECK-003` を付与した要件が 2 つある
      When 開発者が、`pw-mcp-issue-check.feature` を commit する
      Then commit が中止される
      And 識別子が重複する 2 つの要件の行が表示される

  @GITHOOKS-HOOK-FEATURE_FILE-007
  Rule: check-features は、もし要件に識別子が付与されていないなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-007-001
    Scenario: 番号が 002 までの `ci-workflow-release.feature` に識別子の無い要件を追加すると、`@CI-WORKFLOW-RELEASE-003` を表示し、commit を中止する
      Given `ci-workflow-release.feature` に、番号が 001 と 002 の要件がある
      And `ci-workflow-release.feature` に、識別子の無い要件が追加されている
      When 開発者が、`ci-workflow-release.feature` を commit する
      Then commit が中止される
      And 追加した要件に付与できる識別子として、`@CI-WORKFLOW-RELEASE-003` が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-007-002
    Scenario: 番号が 008 までの `pw-mcp-issue-check.feature` に、識別子を付与せずに要件を追加すると、`@PW-MCP-ISSUE_CHECK-009` を表示し、commit を中止する
      Given `pw-mcp-issue-check.feature` に、番号が 001 から 008 までの要件がある
      And `pw-mcp-issue-check.feature` に、識別子の無い要件が追加されている
      When 開発者が、`pw-mcp-issue-check.feature` を commit する
      Then commit が中止される
      And 追加した要件に付与できる識別子として、`@PW-MCP-ISSUE_CHECK-009` が表示される

  @GITHOOKS-HOOK-FEATURE_FILE-008
  Rule: check-features は、もしシナリオの識別子が `<要件の識別子>-<番号>` の形でないなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-008-001
    Scenario: 要件 `@CI-WORKFLOW-RELEASE-001` のシナリオに `@CI-WORKFLOW-RELEASE-002-001` を付与すると、commit を中止する
      Given `ci-workflow-release.feature` に、要件 `@CI-WORKFLOW-RELEASE-001` がある
      And その要件のシナリオに、`@CI-WORKFLOW-RELEASE-002-001` を付与している
      When 開発者が、`ci-workflow-release.feature` を commit する
      Then commit が中止される
      And `@CI-WORKFLOW-RELEASE-002-001` の行に、正しい形の `@CI-WORKFLOW-RELEASE-001-<番号>` が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-008-002
    Scenario: 要件 `@PW-MCP-ISSUE_CHECK-001` のシナリオに `@scenario-issue_check-001` を付与すると、commit を中止する
      Given `pw-mcp-issue-check.feature` に、要件 `@PW-MCP-ISSUE_CHECK-001` がある
      And その要件のシナリオに、`@scenario-issue_check-001` を付与している
      When 開発者が、`pw-mcp-issue-check.feature` を commit する
      Then commit が中止される
      And `@scenario-issue_check-001` の行に、正しい形の `@PW-MCP-ISSUE_CHECK-001-<番号>` が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-008-003
    Scenario: 要件 `@PW-MCP-ISSUE_CHECK-001` に、識別子を付与した Scenario と Scenario Outline があると、commit を作成する
      Given `pw-mcp-issue-check.feature` に、要件 `@PW-MCP-ISSUE_CHECK-001` がある
      And その要件に、識別子を付与した Scenario と Scenario Outline が 1 つずつある
      When 開発者が、`pw-mcp-issue-check.feature` を commit する
      Then commit が作成される
      And 違反が 1 件も表示されない

  @GITHOOKS-HOOK-FEATURE_FILE-010
  Rule: check-features は、もしシナリオの識別子がシナリオ以外に付与されているなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-010-001
    Scenario: 要件に `@PW-MCP-ISSUE_CHECK-001-001` を付与すると、commit を中止する
      Given `pw-mcp-issue-check.feature` の要件に、`@PW-MCP-ISSUE_CHECK-001-001` を付与している
      When 開発者が、`pw-mcp-issue-check.feature` を commit する
      Then commit が中止される
      And `@PW-MCP-ISSUE_CHECK-001-001` の行に、識別子はシナリオにだけ付与できることが表示される

  @GITHOOKS-HOOK-FEATURE_FILE-011
  Rule: check-features は、もし 1 つのシナリオに識別子が 2 つ以上あるなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-011-001
    Scenario: 1 つのシナリオに `@PW-MCP-ISSUE_CHECK-001-001` と `@PW-MCP-ISSUE_CHECK-001-002` を付与すると、commit を中止する
      Given `pw-mcp-issue-check.feature` のシナリオに、`@PW-MCP-ISSUE_CHECK-001-001` と `@PW-MCP-ISSUE_CHECK-001-002` を付与している
      When 開発者が、`pw-mcp-issue-check.feature` を commit する
      Then commit が中止される
      And シナリオの行に、付与できる識別子は 1 つだけであることが表示される

  @GITHOOKS-HOOK-FEATURE_FILE-012
  Rule: check-features は、もしシナリオの識別子が重複しているなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-012-001
    Scenario: 2 つのシナリオに `@PW-MCP-ISSUE_CHECK-001-001` を付与すると、commit を中止する
      Given `pw-mcp-issue-check.feature` に、`@PW-MCP-ISSUE_CHECK-001-001` のシナリオが 2 つある
      When 開発者が、`pw-mcp-issue-check.feature` を commit する
      Then commit が中止される
      And 重複している 2 つのシナリオの行が表示される

  @GITHOOKS-HOOK-FEATURE_FILE-013
  Rule: check-features は、もし `.feature` に識別子の無いシナリオがあるなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-013-001
    Scenario: シナリオの番号が 002 までの `issue_check` の要件に、識別子の無いシナリオを追加すると、`@PW-MCP-ISSUE_CHECK-001-003` を表示し、commit を中止する
      Given `pw-mcp-issue-check.feature` に、`@PW-MCP-ISSUE_CHECK-001-001` と `@PW-MCP-ISSUE_CHECK-001-002` のシナリオがある
      And `pw-mcp-issue-check.feature` に、識別子の無いシナリオが追加されている
      When 開発者が、`pw-mcp-issue-check.feature` を commit する
      Then commit が中止される
      And 追加したシナリオに付与できる識別子として、`@PW-MCP-ISSUE_CHECK-001-003` が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-013-002
    Scenario: シナリオの番号が 002 までの要件に、識別子を付与せずにシナリオを追加すると、`@CI-WORKFLOW-RELEASE-001-003` を表示し、commit を中止する
      Given 要件 `@CI-WORKFLOW-RELEASE-001` に、番号が 001 と 002 のシナリオがある
      And その要件に、識別子の無いシナリオが追加されている
      When 開発者が、`ci-workflow-release.feature` を commit する
      Then commit が中止される
      And 追加したシナリオに付与できる識別子として、`@CI-WORKFLOW-RELEASE-001-003` が表示される

  @GITHOOKS-HOOK-FEATURE_FILE-014
  Rule: check-features は、もしシナリオが要件に属していないなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-014-001
    Scenario: `ci-workflow-release.feature` のシナリオが要件に属していないと、commit を中止する
      Given `ci-workflow-release.feature` の要件の外に、シナリオが追加されている
      When 開発者が、`ci-workflow-release.feature` を commit する
      Then commit が中止される
      And 追加したシナリオの行に、シナリオが要件に属していないことが表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-014-002
    Scenario: `pa-workflow-pecot-review.feature` のシナリオが要件に属していないと、commit を中止する
      Given `pa-workflow-pecot-review.feature` の要件の外に、シナリオが追加されている
      When 開発者が、`pa-workflow-pecot-review.feature` を commit する
      Then commit が中止される
      And 追加したシナリオの行に、シナリオが要件に属していないことが表示される

  @GITHOOKS-HOOK-FEATURE_FILE-015
  Rule: check-features は、もし要件かシナリオに、main で削除済みの番号が使用されているなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-015-001
    Scenario: main で削除済みの要件の番号 003 を、追加した要件に付与すると、004 を表示し、commit を中止する
      Given 以前にマージされた PR で、`ci-workflow-release.feature` の最後の要件 `@CI-WORKFLOW-RELEASE-003` が削除されている
      And `ci-workflow-release.feature` に、`@CI-WORKFLOW-RELEASE-003` を付与した要件が追加されている
      When 開発者が、`ci-workflow-release.feature` を commit する
      Then commit が中止される
      And 追加した要件に付与できる識別子として、`@CI-WORKFLOW-RELEASE-004` が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-015-002
    Scenario: main で削除済みのシナリオの番号 002 を、追加したシナリオに付与すると、003 を表示し、commit を中止する
      Given 以前にマージされた PR で、要件 `@CI-WORKFLOW-RELEASE-001` の最後のシナリオ `@CI-WORKFLOW-RELEASE-001-002` が削除されている
      And その要件に、`@CI-WORKFLOW-RELEASE-001-002` を付与したシナリオが追加されている
      When 開発者が、`ci-workflow-release.feature` を commit する
      Then commit が中止される
      And 追加したシナリオに付与できる識別子として、`@CI-WORKFLOW-RELEASE-001-003` が、削除済みの識別子の行に表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-015-003
    Scenario: `slide_lint` の新しい要件に、main で削除済みの番号 012 を付与すると、013 を表示し、commit を中止する
      Given 以前にマージされた PR で、`pv-mcp-slide-lint.feature` の最後の要件 `@PV-MCP-SLIDE_LINT-012` が削除されている
      And `pv-mcp-slide-lint.feature` に、`@PV-MCP-SLIDE_LINT-012` を付与した要件が追加されている
      When 開発者が、`pv-mcp-slide-lint.feature` を commit する
      Then commit が中止される
      And 追加した要件に付与できる識別子として、`@PV-MCP-SLIDE_LINT-013` が表示される

  @GITHOOKS-HOOK-FEATURE_FILE-016
  Rule: check-features は、もし削除済みの番号を確認できないなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-016-001
    Scenario: main の最近の履歴だけがあるリポジトリで要件を追加すると、main の履歴をすべて取得するコマンドを表示し、commit を中止する
      Given リポジトリに、main の最近の履歴だけがある
      And `ci-workflow-release.feature` に、新しい番号の要件が追加されている
      When 開発者が、`ci-workflow-release.feature` を commit する
      Then commit が中止される
      And main の履歴をすべて取得するコマンドが表示される

  @GITHOOKS-HOOK-FEATURE_FILE-017
  Rule: check-features は、もしファイル名が同じ `.feature` が 2 つあるなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-017-001
    Scenario: 2 つの project に `pw-mcp-issue-check.feature` があると、commit を中止する
      Given ある project に、`pw-mcp-issue-check.feature` がある
      When 開発者が、別の project に `pw-mcp-issue-check.feature` を追加して commit する
      Then commit が中止される
      And ファイル名が重複している 2 つの `.feature` のパスが表示される

  @GITHOOKS-HOOK-FEATURE_FILE-018
  Rule: .feature の Scenario は、テストレベルのタグに ISTQB の名前だけを使用する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-018-001
    Scenario: テストレベルのタグが `@system` だと、commit を作成する
      When 開発者が、`@system` のタグがあるシナリオを commit する
      Then commit が作成される
      And 違反が 1 件も表示されない

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-018-002
    Scenario: テストレベルのタグが `@e2e` だと、commit を中止する
      When 開発者が、`@e2e` のタグがあるシナリオを commit する
      Then commit が中止される
      And 使用できるテストレベルのタグの 4 つの名前が表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-018-003
    Scenario: `@component` のシナリオに `@eval` を付与すると、commit を中止する
      When 開発者が、`@component` と `@eval` のタグがあるシナリオを commit する
      Then commit が中止される
      And `@eval` は `@system` と一緒にだけ使用できることが表示される

  @GITHOOKS-HOOK-FEATURE_FILE-019
  Rule: check-features は、もしテスト環境に接続するシナリオ（`@github`・`@aws`）に `@system-integration` のタグが無いなら、commit を中止する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-019-001
    Scenario: `@system` のシナリオに `@github` を付与すると、commit を中止する
      When 開発者が、`@system` と `@github` のタグがあるシナリオを commit する
      Then commit が中止される
      And `@github` は `@system-integration` と一緒にだけ使用できることが表示される

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-019-002
    Scenario: `@system` のシナリオに `@aws` を付与すると、commit を中止する
      When 開発者が、`@system` と `@aws` のタグがあるシナリオを commit する
      Then commit が中止される
      And `@aws` は `@system-integration` と一緒にだけ使用できることが表示される

  @GITHOOKS-HOOK-FEATURE_FILE-020
  Rule: check-features は、もし `.feature` に説明文があるなら、Rule と Scenario が無くても成功する

    @component-integration @GITHOOKS-HOOK-FEATURE_FILE-020-001
    Scenario: `pw-mcp-project-list.feature` に機能の名前と説明文だけがあると、commit を作成する
      Given `pw-mcp-project-list.feature` に、機能の名前と説明文だけがある
      When 開発者が、`pw-mcp-project-list.feature` を commit する
      Then commit が作成される

  @GITHOOKS-HOOK-FEATURE_FILE-021
  Rule: check-features は、When に doc string が無いシナリオの commit を許可する

    @system-integration @GITHOOKS-HOOK-FEATURE_FILE-021-001
    Scenario: 「購入者が注文を取り消す」とだけ記載した When があると、commit を作成する
      Given `.feature` のシナリオに、テストレベルのタグと、Given・When・Then がある
      And そのシナリオの When に、「購入者が注文を取り消す」とだけ記載している
      When 開発者が、その `.feature` を commit する
      Then commit が作成される

  @GITHOOKS-HOOK-FEATURE_FILE-022
  Rule: check-features は、`*` で始まる step を、直前の step と同じ種類として扱う

    @system-integration @GITHOOKS-HOOK-FEATURE_FILE-022-001
    Scenario: 買い物かごの商品を `*` で列挙した Given があると、commit を作成する
      Given `.feature` のシナリオの Given の後に、買い物かごの商品を `*` で列挙した step が 2 つある
      When 開発者が、その `.feature` を commit する
      Then commit が作成される

  @GITHOOKS-HOOK-FEATURE_FILE-023
  Rule: check-features は、Given か When が無いシナリオの commit を許可する

    @system-integration @GITHOOKS-HOOK-FEATURE_FILE-023-001
    Scenario: 「出題者がゲームを始める」から始まるシナリオがあると、commit を作成する
      Given `.feature` に、When の「出題者がゲームを始める」と、Then の「出題者が回答者の参加を待つ」だけのシナリオがある
      When 開発者が、その `.feature` を commit する
      Then commit が作成される

    @system-integration @GITHOOKS-HOOK-FEATURE_FILE-023-002
    Scenario: 「忍者が 1 人だけ生きている」の次に結果を記載したシナリオがあると、commit を作成する
      Given `.feature` に、Given の「忍者が 1 人だけ生きている」と、Then の「その忍者が生き続ける」だけのシナリオがある
      When 開発者が、その `.feature` を commit する
      Then commit が作成される
