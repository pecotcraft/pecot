@component-integration
Feature: issue_check

  Issue を作成する前に、内容の誤りを確認するツールです。w-ready などのスキルが、Issue を起票するときに使用します。

  @req-issue_check-002
  Rule: 起票する Issue が、pecot-w の命名規則に沿っているかを確認する

    @scenario-issue_check-001
    Scenario: ほかの sub-issue が使用している番号 `#3-01` を指定すると、未使用の番号 `#3-02` のタイトルを案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      And Epic `#3` に、`[Task] #3-01: 一覧を作成する` の sub-issue がある
      When エージェントが、Epic の sub-issue `[Task] #3-01: 状態を表示する` に誤りが無いかを、起票の前に確認する
      Then タイトルを `[Task] #3-02: 状態を表示する` に修正するように案内される

    @scenario-issue_check-002
    Scenario: Task のタイトルに接頭辞が無いと、`[Task]` を追加したタイトルを案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      When エージェントが、Task `状態を表示する` に誤りが無いかを、起票の前に確認する
      Then タイトルを `[Task] 状態を表示する` に修正するように案内される

  @req-issue_check-003
  Rule: まだ着手できない Issue を、Ready にしていないかを確認する

    @scenario-issue_check-003
    Scenario: 前提の Issue に PR が無いときに Ready を指定すると、Blocked を案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      And 前提の Issue が開いていて、PR が無い
      When エージェントが、前提の Issue がある Task を Ready の列に配置できるかを、起票の前に確認する
      Then 列を Blocked に変更するように案内される

  @req-issue_check-004
  Rule: sub-issue に、親 Epic の pecot-lane を付け忘れていないかを確認する

    @scenario-issue_check-004
    Scenario: 親 Epic の pecot-lane が `web` だと、`web` を指定するように案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      And ボードで、親 Epic の `pecot-lane` が `web` になっている
      When エージェントが、`pecot-lane` を省略した sub-issue に誤りが無いかを、起票の前に確認する
      Then `pecot-lane` に `web` を指定するように案内される

  @req-issue_check-005
  Rule: マージが必要な前提の Issue とその理由を、本文に書き忘れていないかを確認する

    @scenario-issue_check-005
    Scenario: 本文に「## Waits for merge」が無いと、前提の Issue の番号と理由を案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      And 前提の Issue が開いていて、PR が無い
      When エージェントが、「スキーマの変更が必要」という理由で前提の Issue のマージを待つ Task に誤りが無いかを、起票の前に確認する
      Then 本文に、前提の Issue の番号と「スキーマの変更が必要」を記載するように案内される
