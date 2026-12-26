Feature: 情報システム稼働環境

  @req-pecot-actions-runtime-environment-001
  Rule: どの job も、GitHub が提供する `ubuntu-latest` の runner で実行する

    @component
    Scenario: PR をマージすると、pecot-board-sync.yml の job は ubuntu-latest の runner で実行される
      Given pecot-board-sync.yml があり、board-sync の App の変数が設定されている
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "event": {"action": "closed", "repository": {"name": "repo"}, "pull_request": {"merged": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then finish の job の runner が ubuntu-latest になる
      And sync の job の runner が ubuntu-latest になる

    @component
    Scenario: link-branch を起動すると、pecot-github-ops.yml の 4 つの job は、どれも ubuntu-latest の runner で実行される
      Given pecot-github-ops.yml がある
      When エージェントが link-branch を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "event": {"repository": {"name": "repo"}, "inputs": {"operation": "link-branch", "request_id": "r1", "params": "{}"}}}
        """
      Then github-token の job の runner が ubuntu-latest になる
      And app の job の runner が ubuntu-latest になる
      And attach の job の runner が ubuntu-latest になる
      And render の job の runner が ubuntu-latest になる

    @component
    Scenario: PR を開くと、pecot-review.yml の job は ubuntu-latest の runner で実行される
      Given pecot-review.yml がある
      When 同じリポのブランチの PR が開かれ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "server_url": "https://github.com", "event": {"action": "opened", "repository": {"name": "repo"}, "pull_request": {"draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then review の job の runner が ubuntu-latest になる

    @component
    Scenario: PR をマージすると、pecot-handoff.yml の job は ubuntu-latest の runner で実行される
      Given pecot-handoff.yml がある
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "server_url": "https://github.com", "event": {"action": "closed", "repository": {"name": "repo"}, "pull_request": {"merged": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then handoff の job の runner が ubuntu-latest になる
