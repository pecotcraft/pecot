Feature: 機能

  @req-pecot-workflow-function-001
  Rule: `pr_check` と `pr_restack` は、base のブランチが、そのブランチの PR のマージの後に削除されると、そのブランチの PR のマージ先を base とする

    @component-integration @scenario-pecot-workflow-function-001
    Scenario: `feat/demo/10` が `main` へマージされて削除された後に、`main` を base として指定すると、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/11` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、`main` にマージされている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @component-integration @scenario-pecot-workflow-function-002
    Scenario: `feat/demo/10` が `main` へマージされて削除された後に、`feat/demo/10` を base として指定すると、`main` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/11` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、`main` にマージされている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、base が `feat/demo/10` の PR を作成する前に、内容の誤りを確認する
      Then base を `main` に変更するように案内される

    @system-integration @scenario-pecot-workflow-function-003
    Scenario: `feat/demo/10` が `main` へマージされて削除された後に、子のブランチをスタックし直すと、`main` へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/10`・`feat/demo/11`・`feat/demo/12` が、この順に 3 段でスタックされ、remote に push されている
      And 親の PR が、squash で `feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、squash で `main` にマージされている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system @scenario-pecot-workflow-function-004
    Scenario: `feat/demo/10` が開発ブランチ以外の `feat/demo/9` へマージされて削除された後に、子のブランチをスタックし直すと、`feat/demo/9` へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/9`・`feat/demo/10`・`feat/demo/11`・`feat/demo/12` が、この順に 4 段でスタックされ、remote に push されている
      And 親の PR が、squash で `feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、squash で `feat/demo/9` にマージされている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`feat/demo/9` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system-integration @scenario-pecot-workflow-function-005
    Scenario: `feat/demo/10` と `feat/demo/9` が順にマージされて削除された後に、子のブランチをスタックし直すと、`main` へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/9`・`feat/demo/10`・`feat/demo/11`・`feat/demo/12` が、この順に 4 段でスタックされ、remote に push されている
      And 親の PR が、squash で `feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、squash で `feat/demo/9` にマージされている
      And `feat/demo/9` の PR が、squash で `main` にマージされている
      And ブランチ `feat/demo/10` が、remote から削除されている
      And ブランチ `feat/demo/9` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @component-integration @scenario-pecot-workflow-function-016
    Scenario: `integration/demo` が `main` へマージされて削除された後に、`main` を base として指定すると、誤りを案内しない
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、`main` にマージされている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then 誤りが案内されない

    @component-integration @scenario-pecot-workflow-function-017
    Scenario: `integration/demo` が `main` へマージされて削除された後に、`integration/demo` を base として指定すると、`main` を案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、`main` にマージされている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、base が `integration/demo` の PR を作成する前に、内容の誤りを確認する
      Then base を `main` に変更するように案内される

    @system-integration @scenario-pecot-workflow-function-018
    Scenario: `integration/demo` へスタックし直した後に、`integration/demo` が `main` へマージされて削除されていると、`main` へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、squash で `main` にマージされている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system @scenario-pecot-workflow-function-019
    Scenario: `integration/demo` から開始した作業で、`integration/demo` が `main` へマージされて削除されていると、`main` へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`integration/demo` から開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、squash で `main` にマージされている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、ブランチをスタックし直す
      Then 子のブランチが、`main` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

  @req-pecot-workflow-function-002
  Rule: `pr_check` と `pr_restack` は、もし親の PR のブランチ以外の base がマージ前に削除されたなら、base を推測せずに、そのブランチが未マージで利用者への確認が必要なことを返す

    @component-integration @scenario-pecot-workflow-function-006
    Scenario: `feat/demo/10` が PR のマージ前に削除された状態で、`main` を base として指定すると、`feat/demo/10` の PR がマージされていないことを案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/11` の上にスタックして開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が、`feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、マージされずに閉じている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then `feat/demo/10` の PR がマージされずに、`feat/demo/10` が削除されたことが案内される
      And `feat/demo/10` の変更の扱いを、利用者に確認するように案内される

    @system-integration @scenario-pecot-workflow-function-007
    Scenario: `feat/demo/10` が PR のマージ前に削除された状態で、子のブランチをスタックし直すと、ブランチを変更せずに失敗を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And `feat/demo/10`・`feat/demo/11`・`feat/demo/12` が、この順に 3 段でスタックされ、remote に push されている
      And 親の PR が、squash で `feat/demo/10` にマージされている
      And `feat/demo/10` の PR が、マージされずに閉じている
      And ブランチ `feat/demo/10` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then `feat/demo/10` の PR がマージされずに、`feat/demo/10` が削除されたことを理由に、失敗する
      And `feat/demo/10` の変更の扱いを、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない

    @component-integration @scenario-pecot-workflow-function-020
    Scenario: `integration/demo` が PR のマージ前に削除された状態で、`main` を base として指定すると、`integration/demo` の PR がマージされていないことを案内する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、マージされずに閉じている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、base が `main` の PR を作成する前に、内容の誤りを確認する
      Then `integration/demo` の PR がマージされずに、`integration/demo` が削除されたことが案内される
      And `integration/demo` の変更の扱いを、利用者に確認するように案内される

    @system-integration @scenario-pecot-workflow-function-021
    Scenario: `integration/demo` が PR のマージ前に削除された状態で、子のブランチをスタックし直すと、ブランチを変更せずに失敗を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の PR が、マージされずに閉じている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then `integration/demo` の PR がマージされずに、`integration/demo` が削除されたことを理由に、失敗する
      And `integration/demo` の変更の扱いを、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない

    @system @scenario-pecot-workflow-function-022
    Scenario: `integration/demo` の過去の PR が `main` へマージされていても、最新の PR がマージされずに閉じていると、ブランチを変更せずに失敗を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And `integration/demo` の過去の PR が、`main` にマージされている
      And `integration/demo` の最新の PR が、マージされずに閉じている
      And ブランチ `integration/demo` が、remote から削除されている
      When エージェントが、子のブランチをスタックし直す
      Then `integration/demo` の PR がマージされずに、`integration/demo` が削除されたことを理由に、失敗する
      And `integration/demo` の変更の扱いを、利用者に確認するように案内される
      And 手元の子のブランチが、変化しない

  @req-pecot-workflow-function-003
  Rule: `pr_restack` と `session_show` は、開発ブランチでも前提の Issue のブランチでもない remote のブランチの上で作業している間、そのブランチを base とする

    @system-integration @scenario-pecot-workflow-function-008
    Scenario: `integration/demo` へスタックし直した後に、`integration/demo` に commit が追加されていると、`integration/demo` の新しい先頭へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And remote の `integration/demo` に commit が 1 件追加されている
      When エージェントが、ブランチをスタックし直す
      Then 子のブランチが、`integration/demo` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @system @scenario-pecot-workflow-function-009
    Scenario: `integration/demo` へスタックし直した後に、`integration/demo` に commit が追加されていないと、スタックし直した先として `integration/demo` を返す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、ブランチをスタックし直す
      Then `up-to-date` が返される
      And スタックし直した先として、`integration/demo` が返される

    @system @scenario-pecot-workflow-function-010
    Scenario: 前提の Issue が無い作業を `feat/demo/10` から開始した後に、`feat/demo/10` に commit が追加されていると、`feat/demo/10` の新しい先頭へスタックし直す
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` の作業が、`feat/demo/10` から開始されている
      And ブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/10` に commit が 1 件追加されている
      When エージェントが、ブランチをスタックし直す
      Then 子のブランチが、`feat/demo/10` の新しい先頭にスタックし直される
      And スタックし直したブランチが、remote に push される

    @component-integration @scenario-pecot-workflow-function-011
    Scenario: `integration/demo` へスタックし直した後に、作業の状態を表示すると、比較するブランチとして `integration/demo` を表示する
      Given `acme/demo` の clone で、開発ブランチが `main` に設定されている
      And ブランチ `feat/demo/12` が、親の PR のマージ先の `integration/demo` へスタックし直されている
      And ブランチ `feat/demo/12` が、remote に push されている
      When エージェントが、作業の状態を表示する
      Then 比較するブランチとして、remote の `integration/demo` が表示される

  @req-pecot-workflow-function-004
  Rule: `workflow_install` と `workflow_doctor` は、もしワークフローか action の版がプラグインの版より古いなら、更新が必要と判定する

    1 行目に版の記載が無いファイルは、古いファイルとして扱います。

    @component-integration @scenario-pecot-workflow-function-012
    Scenario: 更新が必要かを確認すると、action だけが 3.0.0 の `pecot-board-sync.yml` を、更新が必要と判定する
      Given リポジトリに、利用者が変更していない、プラグインと同じ版の `pecot-board-sync.yml` がある
      And `pecot-board-sync.yml` の action だけが、3.0.0 になっている
      When エージェントが、ボードの同期のワークフローの更新が必要かを確認する
      Then `pecot-board-sync.yml` の更新が必要と判定される

    @component-integration @scenario-pecot-workflow-function-013
    Scenario: 必要な設定を確認すると、action だけが 3.0.0 の `pecot-board-sync.yml` を、更新が必要と判定する
      Given リポジトリに、利用者が変更していない、プラグインと同じ版の `pecot-board-sync.yml` がある
      And `pecot-board-sync.yml` の action だけが、3.0.0 になっている
      When エージェントが、ボードの同期に必要な設定を確認する
      Then `pecot-board-sync.yml` の更新が必要と判定される

    @component-integration @scenario-pecot-workflow-function-014
    Scenario: Dependabot が action をプラグインより新しい版に更新していると、最新と判定する
      Given リポジトリに、プラグインと同じ版の `pecot-board-sync.yml` がある
      And Dependabot が、`pecot-board-sync.yml` の action を、プラグインより新しい版に更新している
      When エージェントが、ボードの同期のワークフローの更新が必要かを確認する
      Then `pecot-board-sync.yml` が、最新と判定される

    @component-integration @scenario-pecot-workflow-function-015
    Scenario: 版の記載の無い `pecot-review.yml` があると、更新が必要と判定する
      Given リポジトリに、版の記載の無い `pecot-review.yml` がある
      When エージェントが、自動レビューのワークフローの更新が必要かを確認する
      Then `pecot-review.yml` の更新が必要と判定される
