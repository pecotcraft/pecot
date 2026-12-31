@component-integration
Feature: branch_check

  Issue のブランチを作成する前に、ブランチの名前と作成元を確認するツールです。w-active などのスキルが、作業を開始するときに使用します。

  @req-branch_check-001
  Rule: branch_check は、すべての確認に成功すると、空の problems を返す

    Scenario: 前提の Issue が無いと、開発ブランチの `main` からブランチを作成できると判定する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 問題が無いと判定される
      And スタックする前提の Issue が無いと判定される

    Scenario: 前提の Issue の PR がマージ済みだと、開発ブランチの `main` からブランチを作成できると判定する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue が、PR のマージで閉じている
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 問題が無いと判定される
      And スタックする前提の Issue が無いと判定される

  @req-branch_check-002
  Rule: branch_check は、前提の Issue の PR がレビュー中だと、その PR のブランチを base に指定するように案内し、stacked_on に前提の Issue を返す

    Scenario: 前提の Issue の PR のブランチ `feat/5` を base に指定すると、stacked_on に前提の Issue を返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      When エージェントが、Issue のブランチを `feat/5` から作成できるかを確認する
      Then 問題が無いと判定される
      And `stacked_on` に、前提の Issue が返される

    Scenario: 開発ブランチの `main` を base に指定すると、前提の Issue の PR のブランチ `feat/5` を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 前提の Issue の PR のブランチ `feat/5` を、base に指定するように案内される
      And `stacked_on` に、前提の Issue が返される

  @req-branch_check-003
  Rule: branch_check は、レビュー中の前提の Issue が無いと、base に開発ブランチ以外のブランチも受け付ける

    Scenario: 前提の Issue が無いと、開発ブランチでない `release` からもブランチを作成できると判定する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、Issue のブランチを `release` から作成できるかを確認する
      Then 問題が無いと判定される

  @req-branch_check-004
  Rule: branch_check は、base を省略すると、指定するブランチを candidates に返す

    Scenario: 前提の Issue が無いと、開発ブランチの `main` を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、base を決めずに、Issue のブランチを作成できるかを確認する
      Then base に指定するブランチとして、`main` が案内される

    Scenario: 前提の Issue の PR がレビュー中だと、その PR のブランチ `feat/5` を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      When エージェントが、base を決めずに、Issue のブランチを作成できるかを確認する
      Then base に指定するブランチとして、`feat/5` が案内される
      And 前提の Issue の上にスタックすると判定される

  @req-branch_check-005
  Rule: branch_check は、Issue が閉じているか、前提の Issue が完了していないと、作業を開始できない理由を返す

    Scenario: Issue が閉じていると、Issue を再び開くように案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、閉じた Issue がある
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 作業を開始する前に、Issue を再び開くように案内される

    Scenario: 前提の Issue に PR が無いと、前提の Issue の作業が開始されていないことを理由として返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue が開いていて、PR が無い
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 前提の Issue の作業が開始されていないため、作業を開始できないと判定される

    Scenario: 前提の Issue が PR のマージ無しで閉じていると、前提の Issue が完了していないことを理由として返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue が、PR のマージ無しで閉じている
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 前提の Issue が PR のマージ無しで閉じたため、作業を開始できないと判定される

    Scenario: Waits for merge に前提の Issue を記載すると、その PR がレビュー中でも、マージを待つことを理由として返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      And Issue の本文の「Waits for merge」の節に、前提の Issue が記載されている
      When エージェントが、Issue のブランチを `feat/5` から作成できるかを確認する
      Then 前提の Issue の PR のマージを待つため、作業を開始できないと判定される

  @req-branch_check-006
  Rule: branch_check は、ブランチの名前が「<接頭辞>/<Issue の番号>」の形式でないと、名前の形式を返す

    Scenario: Issue の番号の無い `feat/list-status` を指定すると、`feat/7` の形式を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue `#7` がある
      When エージェントが、`#7` のブランチを `feat/list-status` の名前で作成できるかを確認する
      Then ブランチの名前を `feat/7` の形式にするように案内される

    Scenario: ほかの Issue の番号の `feat/17` を指定すると、`feat/7` の形式を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue `#7` がある
      When エージェントが、`#7` のブランチを `feat/17` の名前で作成できるかを確認する
      Then ブランチの名前を `feat/7` の形式にするように案内される

    Scenario: 接頭辞の無い `/7` を指定すると、`feat/7` の形式を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue `#7` がある
      When エージェントが、`#7` のブランチを `/7` の名前で作成できるかを確認する
      Then ブランチの名前を `feat/7` の形式にするように案内される

  @req-branch_check-007
  Rule: branch_check は、作業ディレクトリの git の remote が Issue のリポジトリと異なると、Issue のリポジトリのクローンを directory に指定するように案内する

    Scenario: `acme/other` のクローンで `acme/demo` の Issue を確認すると、`acme/demo` のクローンを指定するように案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And 作業ディレクトリが、`acme/other` のクローンになっている
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then `directory` に、`acme/demo` のクローンを指定するように案内される

  @req-branch_check-008
  Rule: branch_check は、Issue のリポジトリがプロジェクトの設定に登録されていないと、設定ファイルの名前の一覧を返す

    Scenario: 登録されていない `acme/other` の Issue を指定すると、`acme/demo` を登録した設定ファイルの名前を返す
      Given プロジェクトの設定 `ghes.example.com_acme_board_acme` に、`acme/demo` だけが登録されている
      And 作業ディレクトリが、`acme/other` のクローンになっている
      And `acme/other` に、前提の無い開いた Issue がある
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then `acme/other` が、どのプロジェクトの設定にも登録されていないと案内される
      And 設定ファイルの一覧に、`ghes.example.com_acme_board_acme` が表示される

  @req-branch_check-009
  Rule: branch_check は、確認に必要な読み取りの結果が reads に無いと、読み取りに使用するツールを返す

    Scenario: reads を省略すると、前提の Issue の読み取りに使用するツールを返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、`reads` を省略して、Issue のブランチを `main` から作成できるかを確認する
      Then Issue の前提を、公式の MCP のツール `issue_dependency_read` で読み取るように案内される

    Scenario: 前提の Issue の PR の結果を省略すると、その PR の読み取りに使用するツールを返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      When エージェントが、前提の Issue の PR を読み取らずに、Issue のブランチを `main` から作成できるかを確認する
      Then 前提の Issue の PR を、公式の MCP のツール `pull_request_read` で読み取るように案内される

  @req-branch_check-010
  Rule: branch_check は、複数の問題があると、すべての問題を 1 回の結果で返す

    Scenario: ブランチの名前の形式が異なり、base も省略すると、両方の問題を返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、base を決めずに、Issue のブランチを `feat/list-status` の名前で作成できるかを確認する
      Then ブランチの名前の形式の問題と、base の指定が無い問題の 2 件が返される
