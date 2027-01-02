@component-integration
Feature: branch_check

  Issue の作業を開始できるかと、ブランチの名前と作成元を確認するツールです。w-active などのスキルが、Issue のブランチを作成する前に使用します。

  @PW-MCP-BRANCH_CHECK-005
  Rule: branch_check は、もし Issue が閉じているなら、Issue を再び開くように案内する

    @PW-MCP-BRANCH_CHECK-005-001
    Scenario: Issue が閉じていると、Issue を再び開くように案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、閉じた Issue がある
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 作業を開始する前に、Issue を再び開くように案内される

  @PW-MCP-BRANCH_CHECK-011
  Rule: branch_check は、もし前提の Issue の完了を待つ必要があるなら、作業を開始できない理由を返す

    @PW-MCP-BRANCH_CHECK-011-001
    Scenario: 前提の Issue に PR が無いと、前提の Issue の作業が開始されていないことを理由として返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue が開いていて、PR が無い
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 前提の Issue の作業が開始されていないため、作業を開始できないと判定される

    @PW-MCP-BRANCH_CHECK-011-002
    Scenario: 前提の Issue が PR のマージ無しで閉じていると、前提の Issue が完了していないことを理由として返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue が、PR のマージ無しで閉じている
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 前提の Issue が PR のマージ無しで閉じたため、作業を開始できないと判定される

    @PW-MCP-BRANCH_CHECK-011-003
    Scenario: Waits for merge に前提の Issue を記載すると、その PR がレビュー中でも、マージ待ちを理由として返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      And Issue の本文の「Waits for merge」の節に、前提の Issue が記載されている
      When エージェントが、Issue のブランチを `feat/5` から作成できるかを確認する
      Then 前提の Issue の PR のマージを待つため、作業を開始できないと判定される

    @PW-MCP-BRANCH_CHECK-011-004
    Scenario: 前提の Issue が Pending の列にあると、その PR がレビュー中でも、保留されていることを理由として返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      And 前提の Issue が、ボードの Pending の列にある
      When エージェントが、Issue のブランチを `feat/5` から作成できるかを確認する
      Then 前提の Issue が保留されているため、作業を開始できないと判定される

    @PW-MCP-BRANCH_CHECK-011-005
    Scenario: 前提の Issue の PR が `feat/4` へマージされ、`feat/4` が `main` へマージされていないと、理由として、前提の変更が `main` に含まれていないことを返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue が閉じていて、その PR が `feat/4` へマージされている
      And `feat/4` が、`main` へマージされていない
      When エージェントが、作成元を決めずに、Issue のブランチを作成できるかを確認する
      Then 前提の変更が `main` に含まれていないため、作業を開始できないと判定される
      And 前提の変更があるブランチとして、`feat/4` が表示される
      And 作成元に指定するブランチが案内されない

    @PW-MCP-BRANCH_CHECK-011-006
    Scenario: 前提の Issue が開いていて、その PR が `feat/4` へマージされていると、理由として、前提の変更が `main` に含まれていないことを返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue が開いていて、その PR が `feat/4` へマージされている
      And `feat/4` が、`main` へマージされていない
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 前提の変更が `main` に含まれていないため、作業を開始できないと判定される
      And 前提の Issue を閉じる案内が表示されない

  @PW-MCP-BRANCH_CHECK-002
  Rule: branch_check は、スタックできる前提の Issue の PR がレビュー中の間、前提の変更を含むその PR のブランチから作業を開始するように案内する

    @PW-MCP-BRANCH_CHECK-002-001
    Scenario: 開発ブランチの `main` を作成元にすると、前提の Issue の PR のブランチ `feat/5` を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 前提の Issue の PR のブランチ `feat/5` を、作成元に指定するように案内される

    @PW-MCP-BRANCH_CHECK-002-002
    Scenario: 前提の 2 件の PR がスタックになっていると、両方の変更を含む上の PR のブランチ `feat/6` を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue が、`#5` と `#6` の 2 件ある
      And `#5` に、ブランチ `feat/5` から `main` への開いた PR がある
      And `#6` に、ブランチ `feat/6` から `feat/5` への開いた PR がある
      When エージェントが、Issue のブランチを `feat/5` から作成できるかを確認する
      Then `#6` の PR のブランチ `feat/6` を、作成元に指定するように案内される

  @PW-MCP-BRANCH_CHECK-012
  Rule: branch_check は、スタックできる前提の Issue の PR がレビュー中の間、スタック先の前提の Issue を返す

    @PW-MCP-BRANCH_CHECK-012-001
    Scenario: 前提の Issue の PR のブランチ `feat/5` を作成元にすると、スタック先として前提の Issue を返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      When エージェントが、Issue のブランチを `feat/5` から作成できるかを確認する
      Then 問題が無いと判定される
      And スタック先として、前提の Issue が返される

  @PW-MCP-BRANCH_CHECK-001
  Rule: branch_check は、前提の Issue が無いか、すべて完了している間、開発ブランチから作業を開始できると判定する

    @PW-MCP-BRANCH_CHECK-001-001
    Scenario: 前提の Issue が無いと、開発ブランチの `main` からブランチを作成できると判定する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 問題が無いと判定される

    @PW-MCP-BRANCH_CHECK-001-002
    Scenario: 前提の Issue の PR がマージ済みだと、開発ブランチの `main` からブランチを作成できると判定する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue が、PR のマージで閉じている
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 問題が無いと判定される
      And スタック先の前提の Issue が無いと判定される

  @PW-MCP-BRANCH_CHECK-003
  Rule: branch_check は、前提の Issue が無いか、すべて完了している間、開発ブランチ以外のブランチからも作業を開始できると判定する

    @PW-MCP-BRANCH_CHECK-003-001
    Scenario: 前提の Issue が無いと、リリースのブランチ `release` からもブランチを作成できると判定する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、Issue のブランチを `release` から作成できるかを確認する
      Then 問題が無いと判定される

  @PW-MCP-BRANCH_CHECK-004
  Rule: branch_check は、もし作成元のブランチが指定されていないなら、作業を開始するブランチを案内する

    @PW-MCP-BRANCH_CHECK-004-001
    Scenario: 前提の Issue が無いと、開発ブランチの `main` を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、作成元を決めずに、Issue のブランチを作成できるかを確認する
      Then 作成元に指定するブランチとして、`main` が案内される

    @PW-MCP-BRANCH_CHECK-004-002
    Scenario: 前提の Issue の PR がレビュー中だと、その PR のブランチ `feat/5` を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      When エージェントが、作成元を決めずに、Issue のブランチを作成できるかを確認する
      Then 作成元に指定するブランチとして、`feat/5` が案内される

  @PW-MCP-BRANCH_CHECK-006
  Rule: branch_check は、もしブランチの名前が「<接頭辞>/<Issue の番号>」の形式でないなら、Issue を特定できる名前を例示する

    @PW-MCP-BRANCH_CHECK-006-001
    Scenario: Issue の番号を含まない `feat/list-status` を指定すると、`feat/7` の形式を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue `#7` がある
      When エージェントが、`#7` のブランチを `feat/list-status` の名前で作成できるかを確認する
      Then ブランチの名前を `feat/7` の形式にするように案内される

    @PW-MCP-BRANCH_CHECK-006-002
    Scenario: ほかの Issue の番号の `feat/17` を指定すると、`feat/7` の形式を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue `#7` がある
      When エージェントが、`#7` のブランチを `feat/17` の名前で作成できるかを確認する
      Then ブランチの名前を `feat/7` の形式にするように案内される

    @PW-MCP-BRANCH_CHECK-006-003
    Scenario: 番号をハイフンでつないだ `feat/list-status-7` を指定すると、`feat/7` の形式を案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue `#7` がある
      When エージェントが、`#7` のブランチを `feat/list-status-7` の名前で作成できるかを確認する
      Then ブランチの名前を `feat/7` の形式にするように案内される

  @PW-MCP-BRANCH_CHECK-007
  Rule: branch_check は、もし作業ディレクトリが Issue のリポジトリのクローンでないなら、Issue のリポジトリのクローンを指定するように案内する

    @PW-MCP-BRANCH_CHECK-007-001
    Scenario: `acme/other` のクローンで `acme/demo` の Issue を確認すると、`acme/demo` のクローンを指定するように案内する
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And 作業ディレクトリが、`acme/other` のクローンになっている
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then `acme/demo` のクローンを指定するように案内される

  @PW-MCP-BRANCH_CHECK-008
  Rule: branch_check は、もし Issue のリポジトリがプロジェクトの設定に登録されていないなら、リポジトリを登録する設定ファイルの候補を返す

    @PW-MCP-BRANCH_CHECK-008-001
    Scenario: 登録されていない `acme/other` の Issue を指定すると、`acme/demo` を登録した設定ファイルの名前を返す
      Given プロジェクトの設定 `ghes.example.com_acme_board_acme` に、`acme/demo` だけが登録されている
      And 作業ディレクトリが、`acme/other` のクローンになっている
      And `acme/other` に、前提の無い開いた Issue がある
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then `acme/other` が、どのプロジェクトの設定にも登録されていないと案内される
      And 設定ファイルの一覧に、`ghes.example.com_acme_board_acme` が表示される

  @PW-MCP-BRANCH_CHECK-009
  Rule: branch_check は、もし確認に必要な読み取りの結果が不足しているなら、推測で判定せずに、読み取りに使用するツールを返す

    @PW-MCP-BRANCH_CHECK-009-001
    Scenario: Issue とその前提のどちらも読み取っていないと、両方の読み取りに使用するツールを返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、Issue とその前提のどちらも読み取らずに、Issue のブランチを `main` から作成できるかを確認する
      Then Issue の前提を、公式の MCP のツール `issue_dependency_read` で読み取るように案内される
      And Issue を、公式の MCP のツール `issue_read` で読み取るように案内される

    @PW-MCP-BRANCH_CHECK-009-002
    Scenario: 前提の Issue の PR を読み取っていないと、PR の読み取りに使用するツールを返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      When エージェントが、前提の Issue の PR を読み取らずに、Issue のブランチを `main` から作成できるかを確認する
      Then 前提の Issue の PR を、公式の MCP のツール `pull_request_read` で読み取るように案内される

    @PW-MCP-BRANCH_CHECK-009-003
    Scenario: レビュー中の前提の Issue のカードを読み取っていないと、カードの読み取りに使用するツールを返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      When エージェントが、前提の Issue のカードを読み取らずに、Issue のブランチを `feat/5` から作成できるかを確認する
      Then 前提の Issue のカードを、公式の MCP のツール `projects_list` で読み取るように案内される

    @PW-MCP-BRANCH_CHECK-009-004
    Scenario: 前提の Issue が閉じていて、マージ済みの PR を読み取っていないと、PR の読み取りに使用するツールを返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue が、PR のマージで閉じている
      When エージェントが、前提の Issue の PR を読み取らずに、Issue のブランチを `main` から作成できるかを確認する
      Then 前提の Issue の PR を、公式の MCP のツール `pull_request_read` で読み取るように案内される

    @PW-MCP-BRANCH_CHECK-009-005
    Scenario: 前提の PR のマージ先の `feat/4` について、`main` へのマージを読み取っていないと、`feat/4` の PR の読み取りに使用するツールを返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue が閉じていて、その PR が `feat/4` へマージされている
      When エージェントが、`feat/4` の PR を読み取らずに、Issue のブランチを `main` から作成できるかを確認する
      Then `feat/4` の PR を、公式の MCP のツール `list_pull_requests` で読み取るように案内される

  @PW-MCP-BRANCH_CHECK-010
  Rule: branch_check は、もし問題が 2 件以上あるなら、すべての問題を 1 回の結果で返す

    @PW-MCP-BRANCH_CHECK-010-001
    Scenario: ブランチの名前の形式が異なり、作成元も決めていないと、両方の問題を返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue `#7` がある
      When エージェントが、作成元を決めずに、`#7` のブランチを `feat/list-status` の名前で作成できるかを確認する
      Then ブランチの名前を `feat/7` の形式にするように案内される
      And 作成元に指定するブランチとして、`main` が案内される

    @PW-MCP-BRANCH_CHECK-010-002
    Scenario: Issue が閉じていて、作成元も決めていないと、両方の問題を返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、閉じた Issue がある
      When エージェントが、作成元を決めずに、Issue のブランチを作成できるかを確認する
      Then 作業を開始する前に、Issue を再び開くように案内される
      And 作成元に指定するブランチとして、`main` が案内される
