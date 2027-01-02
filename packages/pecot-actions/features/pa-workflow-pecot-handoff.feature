Feature: pecot-handoff

  マージされた PR の変更の内容を、Epic と後続の Issue にコメントするワークフローです。PR がマージされたときに実行されます。

  @PA-WORKFLOW-PECOT_HANDOFF-001
  Rule: 利用者のリポジトリで、同じリポジトリのブランチの PR がマージされると、pecot-handoff.yml は w-handoff スキルを GitHub Actions で実行する。スキルには、マージされた PR を指定する

    @system-integration @github @sandbox-main-pecot-handoff @PA-WORKFLOW-PECOT_HANDOFF-001-001
    Scenario: 同じリポのブランチの PR をマージすると、ワークフローの実行が成功する
      Given 利用者のリポに、引き継ぎのワークフローがある
      And Claude Code の OAuth トークンが登録されている
      And そのリポに、プロジェクトの設定がある
      And 変数 `PECOT_HANDOFF_ALLOWED_BOTS` が登録されている
      And 親の Epic の無い Issue と、それを閉じる PR がある
      When 利用者が、その PR をマージする
      Then ワークフローの実行は成功する

    @component @PA-WORKFLOW-PECOT_HANDOFF-001-002
    Scenario: 人が作成した PR をマージすると、引き継ぎが実行される
      Given 利用者のリポに、引き継ぎのワークフローがある
      And 人の作成した PR がある
      When 利用者が、その PR をマージする
      Then 引き継ぎが実行される

    @system @PA-WORKFLOW-PECOT_HANDOFF-001-003
    Scenario: PR をマージすると、w-handoff スキルが、マージされた PR を指定して実行される
      Given 利用者のリポに、引き継ぎのワークフローがある
      When 利用者が、PR をマージする
      Then w-handoff スキルが、マージされた PR を指定して実行される

  @PA-WORKFLOW-PECOT_HANDOFF-002
  Rule: bot が作成した PR がマージされたときは、pecot-handoff.yml は w-handoff スキルを実行しない。ただし、変数 `PECOT_HANDOFF_ALLOWED_BOTS` に名前を記載した bot の PR では実行する

    @component @PA-WORKFLOW-PECOT_HANDOFF-002-001
    Scenario: bot が作成した PR をマージしても、引き継ぎは実行されない
      Given 利用者のリポに、引き継ぎのワークフローがある
      And bot の作成した PR がある
      When 利用者が、その PR をマージする
      Then 引き継ぎは実行されない

    @component @PA-WORKFLOW-PECOT_HANDOFF-002-002
    Scenario: `PECOT_HANDOFF_ALLOWED_BOTS` に名前のある bot が作成した PR をマージすると、引き継ぎが実行される
      Given 利用者のリポに、引き継ぎのワークフローがある
      And 変数 `PECOT_HANDOFF_ALLOWED_BOTS` に、`my-app[bot]` だけが登録されている
      And `my-app[bot]` の作成した PR がある
      When 利用者が、その PR をマージする
      Then 引き継ぎが実行される
