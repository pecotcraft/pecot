@component
Feature: 処理タイミング
  利用者は、公開リポに置いた pecot-board-sync.yml と pecot-handoff.yml を、PR の契機で安全に動かしたい

  Rule: 同じリポのブランチの PR がマージされると、board-sync と handoff の job が動く

    Scenario: 人が作成した同じリポのブランチの PR をマージすると、handoff の job が動く
      Given pecot-handoff.yml がある
      When 人が作成した同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then handoff の job の if が真になり、handoff の job が動く

  Rule: bot の PR がマージされても、handoff の job は動かない

    Scenario: bot の PR をマージしても、handoff は動かない
      Given pecot-handoff.yml がある
      When bot が作成した PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "Bot"}, "head": {"ref": "dependabot/npm_and_yarn/x", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then handoff の job の if が偽になり、handoff の job は動かない
