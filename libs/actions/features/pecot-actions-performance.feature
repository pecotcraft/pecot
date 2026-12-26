Feature: 性能

  @req-pecot-actions-performance-001
  Rule: どの job にも制限時間があり、制限時間を超えた job は停止する。レビューと引継ぎの制限時間は、変数で変更できる

    @component
    Scenario: pecot-github-ops.yml の job は、10 分の制限時間で実行される
      Given pecot-github-ops.yml がある
      When エージェントが link-branch を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "event": {"repository": {"name": "repo"}, "inputs": {"operation": "link-branch", "request_id": "r1", "params": "{}"}}}
        """
      Then github-token の job の制限時間が 10 分になる
      And app の job の制限時間が 10 分になる
      And attach の job の制限時間が 10 分になる
      And render の job の制限時間が 10 分になる

    @component
    Scenario: pecot-board-sync.yml の job は、15 分の制限時間で実行される
      Given pecot-board-sync.yml があり、board-sync の App の変数が設定されている
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "event": {"action": "closed", "repository": {"name": "repo"}, "pull_request": {"merged": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then finish の job の制限時間が 15 分になる
      And sync の job の制限時間が 15 分になる

    @component
    Scenario: 変数を設定していないと、review の job は 30 分の制限時間で実行される
      Given pecot-review.yml がある
      When 同じリポのブランチの PR が開かれ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "server_url": "https://github.com", "event": {"action": "opened", "repository": {"name": "repo"}, "pull_request": {"draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then review の job の制限時間が 30 分になる

    @component
    Scenario: 変数 PECOT_REVIEW_TIMEOUT_MINUTES に 45 を設定すると、review の job の制限時間が 45 分になる
      Given pecot-review.yml があり、変数 PECOT_REVIEW_TIMEOUT_MINUTES に 45 を設定している
      When 同じリポのブランチの PR が開かれ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "server_url": "https://github.com", "event": {"action": "opened", "repository": {"name": "repo"}, "pull_request": {"draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then review の job の制限時間が 45 分になる

    @component
    Scenario: 変数を設定していないと、handoff の job は 20 分の制限時間で実行される
      Given pecot-handoff.yml がある
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "server_url": "https://github.com", "event": {"action": "closed", "repository": {"name": "repo"}, "pull_request": {"merged": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then handoff の job の制限時間が 20 分になる

    @component
    Scenario: 変数 PECOT_HANDOFF_TIMEOUT_MINUTES に 40 を設定すると、handoff の job の制限時間が 40 分になる
      Given pecot-handoff.yml があり、変数 PECOT_HANDOFF_TIMEOUT_MINUTES に 40 を設定している
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "server_url": "https://github.com", "event": {"action": "closed", "repository": {"name": "repo"}, "pull_request": {"merged": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then handoff の job の制限時間が 40 分になる
