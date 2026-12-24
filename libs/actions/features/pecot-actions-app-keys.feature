Feature: pecot-actions
  利用者は GitHub App を 1 つ作成するだけで、github-ops とボードの同期を実行したい

  @req-pecot-actions-app-keys-001
  Rule: github-ops とボードの同期は、変数 `PECOT_WORKFLOW_APP_CLIENT_ID` と secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけで実行できる

    @component
    Scenario: 変数が `PECOT_WORKFLOW_APP_CLIENT_ID` だけの場合に PR をマージすると、finish と sync の job が実行される
      Given pecot-board-sync.yml があり、変数 PECOT_WORKFLOW_APP_CLIENT_ID だけが登録されている
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then finish の job の if が真になり、finish の job が動く
      And sync の job の if が真になり、sync の job が動く
      And sync の job の App のトークンを発行する step が実行される
      And sync の job の app-token の step が、PECOT_WORKFLOW_APP_CLIENT_ID と PECOT_WORKFLOW_APP_PRIVATE_KEY を読む

    @component-integration
    Scenario: `PECOT_WORKFLOW_APP_*` だけが登録されているリポで workflow-doctor を起動すると、secret と variable の名前の一覧を返す
      Given pecot-github-ops.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"], "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"]}
        """
      When エージェントが workflow-doctor を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "actor": "maintainer", "event": {"inputs": {"operation": "workflow-doctor", "request_id": "r1", "params": "{}"}}}
        """
      Then app の job の App のトークンを発行する step がスキップされる
      And app の job の github-ops の action が、PECOT_RESULT の ok が true の行を出力する
      And PECOT_RESULT の result.secrets.complete の値が true になる
      And PECOT_RESULT の result.variables.complete の値が true になる
      And GitHub が、トークンの失効の要求を 1 回受ける
      And github-ops の action の出力に、発行したトークンの値が含まれない

  @req-pecot-actions-app-keys-002
  Rule: 変数と secret が前の名前だけの場合、github-ops の `project-fields`・`project-view`・`project-link` とボードの同期は実行できない
    前の名前は、`PECOT_AGENT_APP_*` と `PECOT_BOARD_SYNC_APP_*` です。

    @component
    Scenario: 変数が `PECOT_BOARD_SYNC_APP_CLIENT_ID` だけの場合に PR をマージしても、finish と sync の job はスキップされる
      Given pecot-board-sync.yml があり、変数 PECOT_BOARD_SYNC_APP_CLIENT_ID だけが登録されている
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then finish の job の if が偽になり、finish の job は動かない
      And sync の job の if が偽になり、sync の job は動かない

    @component
    Scenario: 変数が `PECOT_AGENT_APP_CLIENT_ID` だけの場合に github-ops の project-fields を起動しても、App のトークンは発行されない
      Given pecot-github-ops.yml があり、変数 PECOT_AGENT_APP_CLIENT_ID だけが登録されている
      When エージェントが project-fields を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "actor": "maintainer", "event": {"inputs": {"operation": "project-fields", "request_id": "r1", "params": "{}"}}}
        """
      Then app の job の App のトークンを発行する step がスキップされる

    @component-integration
    Scenario: `PECOT_AGENT_APP_*` だけが登録されているリポで workflow-doctor を起動すると、登録されている名前を返す
      Given pecot-github-ops.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": ["PECOT_AGENT_APP_CLIENT_ID"], "secrets": ["PECOT_AGENT_APP_PRIVATE_KEY"]}
        """
      When エージェントが workflow-doctor を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "actor": "maintainer", "event": {"inputs": {"operation": "workflow-doctor", "request_id": "r1", "params": "{}"}}}
        """
      Then app の job の github-ops の action が、PECOT_RESULT の ok が true の行を出力する
      And PECOT_RESULT の result.registered.variables.PECOT_AGENT_APP_CLIENT_ID の値が true になる
      And PECOT_RESULT の result.registered.secrets.PECOT_AGENT_APP_PRIVATE_KEY の値が true になる
      And PECOT_RESULT の result.registered.variables.PECOT_WORKFLOW_APP_CLIENT_ID の値が false になる
      And PECOT_RESULT の result.registered.secrets.PECOT_WORKFLOW_APP_PRIVATE_KEY の値が false になる

  @req-pecot-actions-app-keys-003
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
