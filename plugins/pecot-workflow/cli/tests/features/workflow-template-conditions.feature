@component
Feature: 雛形の job の実行の条件
  利用者は、公開リポに置いた雛形の board-sync と handoff を、PR の契機で安全に動かしたい

  Rule: fork の PR の契機では、board-sync の sync と finish の job が動かない

    Scenario: fork の PR の契機では、sync と finish の job が動かない
      Given 雛形の pecot-board-sync があり、board-sync の App の変数が設定されている
      When fork の PR が開かれ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "contributor", "event": {"action": "opened", "pull_request": {"merged": false, "user": {"type": "User"}, "head": {"ref": "feature/12", "repo": {"full_name": "contributor/repo"}}}}}
        """
      Then sync の job の if が偽になり、sync の job は動かない
      And finish の job の if が偽になり、finish の job は動かない

  Rule: bot の PR がマージされても、handoff の job は動かない

    Scenario: bot の PR をマージしても、handoff は動かない
      Given 雛形の pecot-handoff がある
      When bot が作成した PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "Bot"}, "head": {"ref": "dependabot/npm_and_yarn/x", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then handoff の job の if が偽になり、handoff の job は動かない
