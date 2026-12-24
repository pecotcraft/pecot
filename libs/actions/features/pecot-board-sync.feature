Feature: pecot-board-sync

  @req-pecot-board-sync-001
  Rule: pecot-board-sync.yml は、PR か Issue の状態が変わったときと、利用者が手動で起動したときに、board-sync の action を実行する。マージされた PR のブランチの名前の末尾が `/` と番号のときは、board-sync の action の前に session-finish の action を実行する

    @system-integration @github
    Scenario: 前提の Issue を閉じる PR をマージすると、board-sync が前提を待つ Issue を Ready に移す
      Given テスト環境のリポの main に、このブランチの pecot-board-sync.yml をコミットする
      And テスト環境のリポに変数 PECOT_WORKFLOW_APP_CLIENT_ID がある
      And テスト環境のボードに前提の Issue と、それを待つ Blocked の Issue がある
      And 前提の Issue を閉じる PR がある
      When 利用者が次のコマンドを実行する
        """
        gh pr merge "$CUJ_PR" -R "$CUJ_REPO"
        """
      Then pecot-board-sync.yml の実行が、pull_request の契機で動き、結論が success になる
      And pecot-board-sync.yml の実行で、finish の job が success になる
      And 待っていた Issue の pecot-status が Ready になる

    @system-integration @github
    Scenario: 前提の Issue を PR 無しで閉じると、board-sync が issues の契機で動き、待つ Issue を Blocked のままにし、札を Needs Attention にする
      Given テスト環境のリポの main に、このブランチの pecot-board-sync.yml をコミットする
      And テスト環境のボードに前提の Issue と、それを待つ Blocked の Issue がある
      When 利用者が次のコマンドを実行する
        """
        gh api -X PATCH "repos/$CUJ_REPO/issues/$CUJ_PREREQUISITE" -f state=closed -f state_reason=completed
        """
      Then pecot-board-sync.yml の実行が、issues の契機で動き、結論が success になる
      And 待っていた Issue の pecot-status が Blocked のまま、Status が Needs Attention になる

    @system
    Scenario: 末尾が `/` と番号のブランチの PR をマージすると、PR の Issue が閉じ、その Issue を待っていた Issue が Ready になる
      Given 利用者のリポに、`pecot-board-sync.yml` がある
      And ボードに、開いている Issue と、その Issue を待つ Blocked の Issue がある
      And 本文に Issue を閉じるキーワードの無い PR があり、ブランチの名前が `/` と、開いている Issue の番号で終わる
      When 利用者が、その PR をマージする
        """
        {"event_name": "pull_request", "actor": "maintainer", "event": {"action": "closed", "repository": {"default_branch": "main", "name": "demo"}, "pull_request": {"number": 21, "draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "sha": "cccccccccccccccccccccccccccccccccccccccc", "repo": {"full_name": "acme/demo"}}, "merged": true, "base": {"ref": "main"}}}}
        """
      Then PR の Issue が閉じる
      And ボードで、待っていた Issue の pecot-status が Ready になる

    @system
    Scenario: `develop` ブランチの PR を既定のブランチでないブランチにマージすると、session-finish の action は実行されず、board-sync の action だけが実行される
      Given 利用者のリポに、`pecot-board-sync.yml` がある
      And `develop` ブランチから既定のブランチでないブランチへの PR があり、本文に Issue を閉じるキーワードがある
      When 利用者が、その PR をマージする
        """
        {"event_name": "pull_request", "actor": "maintainer", "event": {"action": "closed", "repository": {"default_branch": "main", "name": "demo"}, "pull_request": {"number": 21, "draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "develop", "sha": "cccccccccccccccccccccccccccccccccccccccc", "repo": {"full_name": "acme/demo"}}, "merged": true, "base": {"ref": "release"}}}}
        """
      Then 本文のキーワードで指した Issue は、開いたままになる
      And board-sync の action が実行され、成功する

    @system
    Scenario: 待たれている Issue を PR 無しで閉じると、待っていた Issue は Blocked のままで、Status が Needs Attention になる
      Given 利用者のリポに、`pecot-board-sync.yml` がある
      And ボードに、開いている Issue と、その Issue を待つ Blocked の Issue がある
      When 利用者が、開いている Issue を PR 無しで閉じる
        """
        {"event_name": "issues", "actor": "maintainer", "event": {"action": "closed", "repository": {"default_branch": "main", "name": "demo"}, "issue": {"number": 12}}}
        """
      Then ボードで、待っていた Issue の pecot-status は Blocked のまま、Status が Needs Attention になる

  @req-pecot-board-sync-002
  Rule: 変数 `PECOT_WORKFLOW_APP_CLIENT_ID` が無く、`PECOT_BOARD_SYNC_USE_PAT` も `true` でないと、finish と sync の job を実行しない。この場合も、pecot-board-sync.yml の実行は失敗にならない

    @system
    Scenario: 2 つの変数が無いリポで pecot-board-sync.yml を手動で起動すると、job を実行せず、失敗にならない
      Given 利用者のリポに `pecot-board-sync.yml` があり、変数 `PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_BOARD_SYNC_USE_PAT` が無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then finish と sync の job は skipped になり、pecot-board-sync.yml の実行は失敗にならない
      And ボードは更新されない

  @req-pecot-board-sync-003
  Rule: pull_request のイベントでも、fork のリポジトリから作成された PR では、pecot-board-sync.yml は finish と sync の job を実行しない

    @component
    Scenario: 同じリポのブランチの PR をマージすると、finish と sync の job が動く
      Given pecot-board-sync.yml があり、board-sync の App の変数が設定されている
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then finish の job の if が真になり、finish の job が動く
      And sync の job の if が真になり、sync の job が動く

    @component
    Scenario: fork の PR をマージしても、sync と finish の job が動かない
      Given pecot-board-sync.yml があり、board-sync の App の変数が設定されている
      When fork の PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User"}, "head": {"ref": "feature/12", "repo": {"full_name": "contributor/repo"}}}}}
        """
      Then sync の job の if が偽になり、sync の job は動かない
      And finish の job の if が偽になり、finish の job は動かない

  @req-pecot-board-sync-004
  Rule: Dependabot の操作で起動されたときは、pecot-board-sync.yml は sync の job を実行しない

    @component
    Scenario: Dependabot が PR を作成しても、sync の job が動かない
      Given pecot-board-sync.yml があり、board-sync の App の変数が設定されている
      When Dependabot が PR を作成し、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "dependabot[bot]", "event": {"action": "opened", "pull_request": {"merged": false, "user": {"type": "Bot"}, "head": {"ref": "dependabot/npm_and_yarn/x", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then sync の job の if が偽になり、sync の job は動かない

  @req-pecot-board-sync-005
  Rule: 変数 `PECOT_BOARD_SYNC_USE_PAT` が true の場合、変数 `PECOT_WORKFLOW_APP_CLIENT_ID` があっても、ボードの同期は PAT でボードを更新する

    @component
    Scenario: App の鍵と PAT の設定の両方がある場合に PR をマージすると、App のトークンを発行せずに PAT でボードを同期する
      Given pecot-board-sync.yml があり、変数 PECOT_WORKFLOW_APP_CLIENT_ID と、true の PECOT_BOARD_SYNC_USE_PAT がある
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then sync の job の if が真になり、sync の job が動く
      And sync の job の App のトークンを発行する step がスキップされる
      And sync の job は、App のトークンが無い場合に secret PECOT_BOARD_SYNC_TOKEN でボードを同期する
