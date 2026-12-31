Feature: pecot-handoff

  マージされた PR の変更の内容を、Epic と後続の Issue にコメントするワークフローです。PR がマージされたときに実行されます。

  @req-pecot-handoff-001
  Rule: 利用者のリポジトリで、同じリポジトリのブランチの PR がマージされると、pecot-handoff.yml は w-handoff スキルを GitHub Actions で実行する。スキルには、マージされた PR を指定する

    @system-integration @github @sandbox-main-pecot-handoff
    Scenario: 同じリポのブランチの PR をマージすると、handoff の run が pull_request の契機で動き、成功する
      Given テスト環境のリポの main に、このブランチの pecot-handoff.yml をコミットする
      And テスト環境のリポにモデルの資格情報があり、main に pecot のプロジェクトの設定がある
      And テスト環境のリポに変数 PECOT_HANDOFF_ALLOWED_BOTS がある
      And 親の Epic の無い Issue と、それを閉じる PR がある
      When 利用者が次のコマンドを実行する
        """
        gh pr merge "$CUJ_PR" -R "$CUJ_REPO"
        """
      Then pecot-handoff.yml の実行が、pull_request の契機で動き、結論が success になる

    @component
    Scenario: 人が作成した同じリポのブランチの PR をマージすると、handoff の job が動く
      Given pecot-handoff.yml がある
      When 人が作成した同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then handoff の job の if が真になり、handoff の job が動く

    @system
    Scenario: PR をマージすると、w-handoff スキルが、マージされた PR を指定して実行される
      Given 利用者のリポに、`pecot-handoff.yml` と、同じリポのブランチの PR がある
      When 利用者が、その PR をマージする
        """
        {"event_name": "pull_request", "actor": "maintainer", "event": {"action": "closed", "repository": {"default_branch": "main", "name": "demo"}, "pull_request": {"number": 21, "draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "sha": "cccccccccccccccccccccccccccccccccccccccc", "repo": {"full_name": "acme/demo"}}, "merged": true, "base": {"ref": "main"}}}}
        """
      Then w-handoff スキルが、マージされた PR のリポの名前と番号を指定して実行される

  @req-pecot-handoff-002
  Rule: bot が作成した PR がマージされたときは、pecot-handoff.yml は w-handoff スキルを実行しない。ただし、変数 `PECOT_HANDOFF_ALLOWED_BOTS` に名前を記載した bot の PR では実行する

    @component
    Scenario: bot の PR をマージしても、handoff は動かない
      Given pecot-handoff.yml がある
      When bot が作成した PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "Bot"}, "head": {"ref": "dependabot/npm_and_yarn/x", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then handoff の job の if が偽になり、handoff の job は動かない

    @component
    Scenario: 変数に名前を記載した bot の PR をマージすると、handoff の job が実行される
      Given pecot-handoff.yml があり、変数 PECOT_HANDOFF_ALLOWED_BOTS に次の JSON が登録されている
        """
        ["my-app[bot]"]
        """
      When my-app[bot] が作成した同じリポジトリのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "Bot", "login": "my-app[bot]"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then handoff の job の if が真になり、handoff の job が動く
