Feature: 情報セキュリティ

  @req-pecot-actions-information-security-001
  Rule: fork のリポジトリのブランチから作成された PR では、どのワークフローも、その PR のコードを checkout しない。Claude Code の実行・App のトークンの発行・PR と Issue、ボードへの書き込みも実行しない

    @component
    Scenario: fork の PR をマージしても、pecot-board-sync.yml は finish と sync の job を実行しない
      Given pecot-board-sync.yml があり、board-sync の App の変数が設定されている
      When fork の PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "contributor/repo"}}}}}
        """
      Then finish の job の if が偽になり、finish の job は動かない
      And sync の job の if が偽になり、sync の job は動かない

    @component
    Scenario: fork の PR をマージしても、pecot-handoff.yml は handoff の job を実行しない
      Given pecot-handoff.yml がある
      When fork の PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "contributor/repo"}}}}}
        """
      Then handoff の job の if が偽になり、handoff の job は動かない

    @component
    Scenario: fork の PR が開かれても、pecot-review.yml は review の job を実行しない
      Given pecot-review.yml がある
      When 外部の人が fork のリポのブランチから PR を開き、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "contributor", "event": {"action": "opened", "pull_request": {"draft": false, "user": {"type": "User", "login": "contributor"}, "head": {"ref": "feature/12", "repo": {"full_name": "contributor/repo"}}}}}
        """
      Then review の job の if が偽になり、review の job は動かない

    @system
    Scenario: fork の PR に `@pecotbot review` とコメントすると、review の job は起動するが、checkout と Review の step を実行しない
      Given 利用者のリポに、`pecot-review.yml` と、fork のリポのブランチから開かれた PR がある
      When 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントする
        """
        {"event_name": "issue_comment", "actor": "maintainer", "event": {"action": "created", "repository": {"default_branch": "main", "name": "demo"}, "issue": {"number": 21, "pull_request": {}}, "comment": {"id": 501, "body": "@pecotbot review", "created_at": "2026-01-01T01:00:00Z", "author_association": "MEMBER", "user": {"type": "User", "login": "maintainer"}}}}
        """
      Then review の job の Checkout と Review の step は skipped になる
      And PR に、コメントとリアクションは追加されない

  @req-pecot-actions-information-security-002
  Rule: どの job も、`GITHUB_TOKEN` と、ワークフローが発行する App のトークンに、その job の処理に必要な権限だけを付与する

    @component
    Scenario: PR をマージすると、finish の job は Issue の書き込み、sync の job はボードの書き込みの権限だけを受け取る
      Given pecot-board-sync.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"], "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"]}
        """
      When 同じリポのブランチ feature/12 の PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "event": {"action": "closed", "repository": {"name": "repo"}, "pull_request": {"merged": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then finish の job の GITHUB_TOKEN の権限が、次の権限だけになる
        """
        contents: read
        issues: write
        pull-requests: read
        """
      And sync の job が発行する App のトークンの権限が、次の権限だけになる
        """
        organization-projects: write
        issues: read
        pull-requests: read
        contents: read
        """
      And sync の job が発行する App のトークンの対象が、owner のすべてのリポジトリになる

    @component
    Scenario: project-fields を起動すると、App のトークンは、ボードの書き込みの権限とこのリポジトリだけを対象にする
      Given pecot-github-ops.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"], "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"]}
        """
      When エージェントが project-fields を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "event": {"repository": {"name": "repo"}, "inputs": {"operation": "project-fields", "request_id": "r1", "params": "{}"}}}
        """
      Then app の job が発行する App のトークンの権限が、次の権限だけになる
        """
        organization-projects: write
        """
      And app の job が発行する App のトークンの対象が、owner の repo のリポジトリだけになる

    @component
    Scenario: link-branch を起動すると、GITHUB_TOKEN で実行し、App のトークンを発行しない
      Given pecot-github-ops.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"], "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"]}
        """
      When エージェントが link-branch を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "event": {"repository": {"name": "repo"}, "inputs": {"operation": "link-branch", "request_id": "r1", "params": "{}"}}}
        """
      Then github-token の job の if が真になり、github-token の job が動く
      And app の job の if が偽になり、app の job は動かない
      And github-token の job の GITHUB_TOKEN の権限が、次の権限だけになる
        """
        contents: write
        issues: write
        pull-requests: write
        """

    @component
    Scenario: PR を開くと、review の job は、コードと Issue の読み取り・PR の書き込み・OIDC のトークンの権限だけを受け取る
      Given pecot-review.yml がある
      When 同じリポのブランチの PR が開かれ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "server_url": "https://github.com", "event": {"action": "opened", "repository": {"name": "repo"}, "pull_request": {"draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then review の job の GITHUB_TOKEN の権限が、次の権限だけになる
        """
        contents: read
        pull-requests: write
        issues: read
        id-token: write
        """

  @req-pecot-actions-information-security-003
  Rule: pecot の action は、secret とトークンの値を、ログと結果に出力しない

    @component-integration
    Scenario: workflow-doctor を起動しても、secret の値と、発行したトークンの値は出力されない
      Given pecot-github-ops.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"], "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"]}
        """
      When エージェントが workflow-doctor を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "actor": "maintainer", "event": {"inputs": {"operation": "workflow-doctor", "request_id": "r1", "params": "{}"}}}
        """
      Then app の job の github-ops の action が、PECOT_RESULT の ok が true の行を出力する
      And github-ops の action の出力に、secret の値が含まれない
      And github-ops の action の出力に、発行したトークンの値が含まれない
      And GitHub が、トークンの失効の要求を 1 回受ける

    @system
    Scenario: token を受け取った action は、その値を、ログで隠す値として GitHub に登録する
      Given 利用者のリポに、`pecot-board-sync.yml` がある
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then board-sync の action が、`token` の値を、ログで隠す値として GitHub に登録する

  @req-pecot-actions-information-security-004
  Rule: どのワークフローも、pecot 以外の action を commit SHA で、コンテナイメージをダイジェストで固定して実行する

    @component
    Scenario: pecot-github-ops.yml は、pecot 以外の action を 40 桁の commit SHA で指定して実行する
      Given pecot-github-ops.yml がある
      When エージェントが project-fields を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "event": {"repository": {"name": "repo"}, "inputs": {"operation": "project-fields", "request_id": "r1", "params": "{}"}}}
        """
      Then `pecotcraft/pecot` 以外の action の `uses:` が、どれも 40 桁の commit SHA を指定している

    @component
    Scenario: pecot-board-sync.yml は、pecot 以外の action を 40 桁の commit SHA で指定して実行する
      Given pecot-board-sync.yml がある
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "event": {"action": "closed", "repository": {"name": "repo"}, "pull_request": {"merged": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then `pecotcraft/pecot` 以外の action の `uses:` が、どれも 40 桁の commit SHA を指定している

    @component
    Scenario: pecot-review.yml は、pecot 以外の action を commit SHA で、公式の GitHub の MCP サーバのイメージをダイジェストで指定して実行する
      Given pecot-review.yml がある
      When 同じリポのブランチの PR が開かれ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "server_url": "https://github.com", "event": {"action": "opened", "repository": {"name": "repo"}, "pull_request": {"draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then `pecotcraft/pecot` 以外の action の `uses:` が、どれも 40 桁の commit SHA を指定している
      And `ghcr.io/github/github-mcp-server` のイメージが、`@sha256:` のダイジェストで指定されている

    @component
    Scenario: pecot-handoff.yml は、action を commit SHA で、公式の GitHub の MCP サーバのイメージをダイジェストで指定して実行する
      Given pecot-handoff.yml がある
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "server_url": "https://github.com", "event": {"action": "closed", "repository": {"name": "repo"}, "pull_request": {"merged": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then `pecotcraft/pecot` 以外の action の `uses:` が、どれも 40 桁の commit SHA を指定している
      And `ghcr.io/github/github-mcp-server` のイメージが、`@sha256:` のダイジェストで指定されている

  @req-pecot-actions-information-security-005
  Rule: Claude Code を実行するワークフローは、許可したツールだけで Claude Code を実行し、ファイルの編集・push・マージ・Issue と PR のクローズができるツールを許可しない

    @component
    Scenario: PR を開くと、pecot-review.yml は、ファイルを編集するツールを禁止し、許可したツールだけで Claude Code を実行する
      Given pecot-review.yml がある
      When 同じリポのブランチの PR が開かれ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "server_url": "https://github.com", "event": {"action": "opened", "repository": {"name": "repo"}, "pull_request": {"draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then Claude Code に、`Edit`・`Write`・`NotebookEdit` のツールが禁止されている
      And 公式の GitHub の MCP サーバのツールが、`issue_read`・`add_issue_comment`・`update_issue_comment`・`pull_request_read` だけになる
      And Claude Code に許可されるコマンドが、`gh pr diff`・`gh pr view` だけになる

    @component
    Scenario: PR をマージすると、pecot-handoff.yml は、ファイルを編集するツールを禁止し、許可したツールだけで Claude Code を実行する
      Given pecot-handoff.yml がある
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "server_url": "https://github.com", "event": {"action": "closed", "repository": {"name": "repo"}, "pull_request": {"merged": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then Claude Code に、`Edit`・`Write`・`NotebookEdit` のツールが禁止されている
      And 公式の GitHub の MCP サーバのツールが、`issue_read`・`add_issue_comment`・`update_issue_comment`・`pull_request_read` だけになる
      And Claude Code に許可されるコマンドが、`gh pr diff`・`gh pr view` だけになる
      And handoff の job の GITHUB_TOKEN の権限が、次の権限だけになる
        """
        contents: read
        issues: write
        pull-requests: read
        id-token: write
        """
