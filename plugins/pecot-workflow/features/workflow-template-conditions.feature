@component
Feature: pecot-actions のワークフローの job の実行の条件
  利用者は、公開リポに置いた pecot-board-sync.yml と pecot-handoff.yml を、PR の契機で安全に動かしたい

  Rule: 同じリポのブランチの PR がマージされると、board-sync と handoff の job が動く

    Scenario: 同じリポのブランチの PR をマージすると、finish と sync の job が動く
      Given pecot-board-sync.yml があり、board-sync の App の変数が設定されている
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then finish の job の if が真になり、finish の job が動く
      And sync の job の if が真になり、sync の job が動く

    Scenario: 人が作成した同じリポのブランチの PR をマージすると、handoff の job が動く
      Given pecot-handoff.yml がある
      When 人が作成した同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then handoff の job の if が真になり、handoff の job が動く

  Rule: fork の PR の契機では、board-sync の sync と finish の job が動かない

    Scenario: fork の PR をマージしても、sync と finish の job が動かない
      Given pecot-board-sync.yml があり、board-sync の App の変数が設定されている
      When fork の PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User"}, "head": {"ref": "feature/12", "repo": {"full_name": "contributor/repo"}}}}}
        """
      Then sync の job の if が偽になり、sync の job は動かない
      And finish の job の if が偽になり、finish の job は動かない

  Rule: bot の PR がマージされても、handoff の job は動かない

    Scenario: bot の PR をマージしても、handoff は動かない
      Given pecot-handoff.yml がある
      When bot が作成した PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "Bot"}, "head": {"ref": "dependabot/npm_and_yarn/x", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then handoff の job の if が偽になり、handoff の job は動かない
