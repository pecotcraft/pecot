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
