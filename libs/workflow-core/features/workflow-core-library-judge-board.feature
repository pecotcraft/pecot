Feature: Judge board Issues

  `judgeBoard()`

  ボードの Issue に着手できるかを判定する関数です。board sync の action が、Issue の列を更新するときに使用します。

  @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-001
  Rule: 着手の判定は、前提の Issue が無いか、すべての前提の Issue が閉じていて変更が開発ブランチにある間、着手できると判定する

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-001-001
    Scenario: 前提の Issue が無いと、着手できると判定する
      Given 開いたタスクの Issue がある
      And その Issue に、前提の Issue が無い
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できる」になる

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-001-002
    Scenario: 前提の Issue がマージされた PR で閉じていると、着手できると判定する
      Given 前提の Issue が、マージされた PR で閉じている
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できる」になる

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-001-003
    Scenario: 前提の PR が `feat/4` へマージされ、`feat/4` が開発ブランチへマージされていないと、着手できないと判定する
      Given 前提の Issue が閉じていて、その PR が `feat/4` へマージされている
      And `feat/4` が、開発ブランチへマージされていない
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できない」になる

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-001-004
    Scenario: `feat/4` が開発ブランチへマージされた後に、前提の PR が `feat/4` へマージされると、着手できないと判定する
      Given `feat/4` が、開発ブランチへマージされた
      And その後に、前提の Issue の PR が `feat/4` へマージされた
      And 前提の Issue が閉じている
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できない」になる

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-001-005
    Scenario: Epic と Tracker に着手できるかを確認すると、どちらの判定も返さない
      Given Epic の Issue と、Tracker の Issue がある
      When action が、Epic と Tracker に着手できるかを判定する
      Then どちらの Issue の判定も返らない

  @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-002
  Rule: 着手の判定は、完了していない前提の Issue がすべてレビュー中で、その PR が 1 本のスタックにつながっていると、スタックの先頭のブランチと一緒に stackable を返す

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-002-001
    Scenario: 前提の Issue の PR がレビュー中だと、その PR のブランチにスタックして着手できると判定する
      Given 前提の Issue に、開発ブランチへのレビュー中の PR がある
      When action が、Issue に着手できるかを判定する
      Then 判定が「スタックして着手できる」になる
      And スタックする先が、前提の Issue の PR のブランチになる

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-002-002
    Scenario: 前提の 2 件の PR がスタックになっていると、上の PR のブランチにスタックして着手できると判定する
      Given 前提の Issue が、Issue #1 と Issue #2 の 2 件ある
      And Issue #1 に、開発ブランチへのレビュー中の PR がある
      And Issue #2 に、Issue #1 の PR のブランチへのレビュー中の PR がある
      When action が、Issue に着手できるかを判定する
      Then 判定が「スタックして着手できる」になる
      And スタックする先が、Issue #2 の PR のブランチになる

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-002-003
    Scenario: 前提の 2 件の PR が別々に開発ブランチへ向いていると、着手できないと判定する
      Given 前提の Issue が、Issue #1 と Issue #2 の 2 件ある
      And Issue #1 に、開発ブランチへのレビュー中の PR がある
      And Issue #2 に、開発ブランチへのレビュー中の PR がある
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できない」になる
      And 理由が「前提の PR が 1 本のスタックにつながっていない」になる

  @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-003
  Rule: 着手の判定は、着手できない Issue に、blocked と、原因の前提の Issue と理由を返す

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-003-001
    Scenario Outline: 前提の Issue が「<前提の Issue の状態>」の状態だと、「<理由>」という理由を返す
      Given 前提の Issue が、「<前提の Issue の状態>」の状態になっている
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できない」になる
      And 理由が「<理由>」になる
      And 原因として、前提の Issue が返る

      Examples:
        | 前提の Issue の状態                                    | 理由                                 |
        | マージされた PR が無く、閉じている                     | PR がマージされずに閉じている        |
        | 別のリポジトリにあり、開いている                       | 別のリポジトリの Issue が開いている  |
        | 開いていて、ブランチと PR のどちらも無い               | 作業が開始されていない               |
        | 開いていて、ブランチがあり、PR が無い                  | 作業は開始されているが、PR が無い    |
        | 開いていて、開いた PR が 2 件ある                      | PR が 2 件以上ある                   |
        | 開いていて、fork のブランチからの開いた PR が 1 件ある | PR のブランチが fork にある          |
        | 開いていて、PR がマージされている                      | PR のマージの後も、Issue が開いている |
        | レビュー中で、ボードの列が Pending になっている        | 作業が保留されている                 |

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-003-002
    Scenario: マージを待つ前提として本文に記載した Issue がレビュー中だと、着手できないと判定する
      Given 前提の Issue が、レビュー中になっている
      And Issue の本文に、「スキーマの変更を main で確認してから着手する」という理由で、前提のマージを待つことが記載されている
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できない」になる
      And 理由が「前提のマージを待っている」になる
      And 原因の前提の Issue に、「スキーマの変更を main で確認してから着手する」という説明が付く

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-003-003
    Scenario: 2 件の Issue が互いを前提にしていると、循環している Issue を返す
      Given 2 件の Issue が、互いを前提にしている
      When action が、2 件の Issue に着手できるかを判定する
      Then 判定が「着手できない」になる
      And 理由が「前提が循環している」になる
      And 循環している Issue として、2 件の Issue が返る

  @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-004
  Rule: 着手の判定は、前提の Issue を読み取れないと、着手できると判定せずに、読み取れないことを理由と一緒に返す

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-004-001
    Scenario: GitHub が 3 件の前提のうち 2 件だけを返すと、読み取れない理由を返す
      Given Issue に、前提の Issue が 3 件ある
      And GitHub が、3 件の前提のうち 2 件だけを返す
      When action が、Issue に着手できるかを判定する
      Then 着手できるかの判定が返らない
      And 前提を 3 件のうち 2 件だけ読み取れたことが、理由として返る

    @component-integration @WORKFLOW_CORE-LIBRARY-JUDGE_BOARD-004-002
    Scenario: マージを待つ前提の記載に理由が無く、記載を読み取れないと、すべての前提のマージを待つと判定する
      Given 前提の Issue が、レビュー中になっている
      And Issue の本文の、マージを待つ前提の記載に、理由が無い
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できない」になる
      And 理由が「前提のマージを待っている」になる
