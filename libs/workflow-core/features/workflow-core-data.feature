Feature: データ

  @req-workflow-core-data-001
  Rule: タスクの Issue は、前提の Issue が無いか、すべての前提の Issue がマージされた PR で閉じていると、着手できる

    @component-integration @scenario-workflow-core-data-001
    Scenario: 前提の Issue が無いと、着手できると判定する
      Given 開いたタスクの Issue がある
      And その Issue に、前提の Issue が無い
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できる」になる

    @component-integration @scenario-workflow-core-data-002
    Scenario: 前提の Issue がマージされた PR で閉じていると、着手できると判定する
      Given 前提の Issue が、マージされた PR で閉じている
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できる」になる

    @component-integration @scenario-workflow-core-data-003
    Scenario: Epic と Tracker に着手できるかを確認すると、どちらの判定も返さない
      Given Epic の Issue と、Tracker の Issue がある
      When action が、Epic と Tracker に着手できるかを判定する
      Then どちらの Issue の判定も返らない

  @req-workflow-core-data-002
  Rule: 着手の判定は、完了していない前提の Issue がすべてレビュー中で、その PR が 1 本のスタックにつながっていると、スタックの先頭のブランチと一緒に stackable を返す

    @component-integration @scenario-workflow-core-data-004
    Scenario: 前提の Issue の PR がレビュー中だと、その PR のブランチにスタックして着手できると判定する
      Given 前提の Issue に、開発ブランチへのレビュー中の PR がある
      When action が、Issue に着手できるかを判定する
      Then 判定が「スタックして着手できる」になる
      And スタックする先が、前提の Issue の PR のブランチになる

    @component-integration @scenario-workflow-core-data-005
    Scenario: 前提の 2 件の PR がスタックになっていると、上の PR のブランチにスタックして着手できると判定する
      Given 前提の Issue が、Issue #1 と Issue #2 の 2 件ある
      And Issue #1 に、開発ブランチへのレビュー中の PR がある
      And Issue #2 に、Issue #1 の PR のブランチへのレビュー中の PR がある
      When action が、Issue に着手できるかを判定する
      Then 判定が「スタックして着手できる」になる
      And スタックする先が、Issue #2 の PR のブランチになる

    @component-integration @scenario-workflow-core-data-006
    Scenario: 前提の 2 件の PR が別々に開発ブランチへ向いていると、着手できないと判定する
      Given 前提の Issue が、Issue #1 と Issue #2 の 2 件ある
      And Issue #1 に、開発ブランチへのレビュー中の PR がある
      And Issue #2 に、開発ブランチへのレビュー中の PR がある
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できない」になる
      And 理由が「前提の PR が 1 本のスタックにつながっていない」になる

  @req-workflow-core-data-003
  Rule: 着手の判定は、着手できない Issue に、blocked と、原因の前提の Issue と理由を返す

    @component-integration @scenario-workflow-core-data-007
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

    @component-integration @scenario-workflow-core-data-008
    Scenario: マージを待つ前提として本文に記載した Issue がレビュー中だと、着手できないと判定する
      Given 前提の Issue が、レビュー中になっている
      And Issue の本文に、「スキーマの変更を main で確認してから着手する」という理由で、前提のマージを待つことが記載されている
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できない」になる
      And 理由が「前提のマージを待っている」になる
      And 原因の前提の Issue に、「スキーマの変更を main で確認してから着手する」という説明が付く

    @component-integration @scenario-workflow-core-data-009
    Scenario: 2 件の Issue が互いを前提にしていると、循環している Issue を返す
      Given 2 件の Issue が、互いを前提にしている
      When action が、2 件の Issue に着手できるかを判定する
      Then 判定が「着手できない」になる
      And 理由が「前提が循環している」になる
      And 循環している Issue として、2 件の Issue が返る

  @req-workflow-core-data-004
  Rule: 着手の判定は、前提の Issue を読み取れないと、着手できると判定せずに、読み取れないことを理由と一緒に返す

    @component-integration @scenario-workflow-core-data-010
    Scenario: GitHub が 3 件の前提のうち 2 件だけを返すと、読み取れない理由を返す
      Given Issue に、前提の Issue が 3 件ある
      And GitHub が、3 件の前提のうち 2 件だけを返す
      When action が、Issue に着手できるかを判定する
      Then 着手できるかの判定が返らない
      And 前提を 3 件のうち 2 件だけ読み取れたことが、理由として返る

    @component-integration @scenario-workflow-core-data-011
    Scenario: マージを待つ前提の記載に理由が無く、記載を読み取れないと、すべての前提のマージを待つと判定する
      Given 前提の Issue が、レビュー中になっている
      And Issue の本文の、マージを待つ前提の記載に、理由が無い
      When action が、Issue に着手できるかを判定する
      Then 判定が「着手できない」になる
      And 理由が「前提のマージを待っている」になる

  @req-workflow-core-data-005
  Rule: workflow-core は、PR の本文に、GitHub が Issue を閉じる書式で記載された同じリポジトリの Issue だけを、PR がマージで閉じる Issue として返す

    @component @scenario-workflow-core-data-012
    Scenario: close・fix・resolve の語に Issue の番号が続くと、同じリポジトリの Issue だけを返す
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes #12
        fixed acme/demo#13
        Resolves other/repo#14
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then acme/demo の Issue #12 と Issue #13 だけが返る

    @component @scenario-workflow-core-data-013
    Scenario: コードと HTML コメントの中にだけ Issue を閉じる語があると、Issue を 1 件も返さない
      Given PR の本文の、コードと HTML コメントの中にだけ、Issue を閉じる語がある
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then Issue が 1 件も返らない

    @component @scenario-workflow-core-data-020
    Scenario: Closes と FIXED の後にコロンがあると、Issue #12 と Issue #13 を返す
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes: #12
        FIXED : acme/demo#13
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then acme/demo の Issue #12 と Issue #13 だけが返る

    @component @scenario-workflow-core-data-021
    Scenario: Closes の後に Issue #12 の URL と `GH-13` があると、Issue #12 と Issue #13 を返す
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes https://github.com/acme/demo/issues/12
        Closes GH-13
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then acme/demo の Issue #12 と Issue #13 だけが返る

    @component @scenario-workflow-core-data-022
    Scenario Outline: 本文の記載が「<記載>」だと、Issue を 1 件も返さない
      Given リポジトリ acme/demo の PR の本文が、「<記載>」になっている
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then Issue が 1 件も返らない

      Examples:
        | 記載                 | 理由                                       |
        | encloses #12         | closes が、別の単語の一部になっている      |
        | Closes #12です       | 番号の直後に文字が続いている               |
        | Closes #１２         | 番号が全角の数字になっている               |
        | Fixes `pr_check` #12 | Fixes と番号の間に、インラインコードがある |

    @component @scenario-workflow-core-data-023
    Scenario: Closes と Issue の番号の間に改行があると、Issue を 1 件も返さない
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes
        #12
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then Issue が 1 件も返らない

  @req-workflow-core-data-006
  Rule: Issue に紐づくブランチの名前は、`/` で区切った末尾を Issue の番号にする。ツールは作業中の Issue を、action はマージで閉じる Issue を、remote のリポジトリとこの番号で決定する

    @system-integration @scenario-workflow-core-data-014
    Scenario: ブランチの名前の末尾に番号があると、remote のリポジトリのその番号の Issue を返す
      Given remote が、リポジトリ owner/repo を指している
      And 現在のブランチが feat/x/387 になっている
      When ツールが、作業中の Issue を取得する
      Then owner/repo の Issue #387 が返る

    @system-integration @scenario-workflow-core-data-015
    Scenario Outline: 作業ディレクトリが「<作業ディレクトリの状態>」の状態だと、作業中の Issue は「無い」になる
      Given 作業ディレクトリが、「<作業ディレクトリの状態>」の状態になっている
      When ツールが、作業中の Issue を取得する
      Then 作業中の Issue が「無い」になる

      Examples:
        | 作業ディレクトリの状態                             |
        | remote の URL から、リポジトリの名前を読み取れない |
        | remote が無い                                      |
        | 現在のブランチの名前の末尾に、番号が無い           |
        | ブランチをチェックアウトしていない                 |
        | Git リポジトリではない                             |

    @component @scenario-workflow-core-data-016
    Scenario: マージされた PR のブランチの名前の末尾に番号があると、その番号の Issue を閉じる Issue に含める
      Given ブランチ feat/x/387 の PR が、開発ブランチにマージされている
      And PR に、閉じる Issue の記載も、紐づけた Issue も無い
      When action が、PR がマージで閉じる Issue を決定する
      Then 閉じる Issue が、Issue #387 の 1 件になる

    @component @scenario-workflow-core-data-017
    Scenario: マージされた PR のブランチの名前が feat/387-x だと、ブランチの名前から Issue を決定しない
      Given ブランチ feat/387-x の PR が、開発ブランチにマージされている
      And PR に、閉じる Issue の記載も、紐づけた Issue も無い
      When action が、PR がマージで閉じる Issue を決定する
      Then 閉じる Issue が 1 件も無い

  @req-workflow-core-data-007
  Rule: 使用するプロジェクトの設定ファイルが定義に合わないと、読み取れた項目だけで処理を続行せずに失敗し、ファイルのパスと定義に合わない項目をエラーメッセージで返す

    @component @scenario-workflow-core-data-018
    Scenario: 設定ファイルのボードの番号が数値でないと、ファイルのパスと項目の名前をエラーメッセージで返す
      Given プロジェクトの設定ファイルで、ボードの番号が「abc」になっている
      When ツールが、プロジェクトの設定ファイルを読み取る
      Then 設定ファイルの誤りとして失敗する
      And エラーメッセージに、設定ファイルのパスと、ボードの番号の項目の名前が含まれる

    @component @scenario-workflow-core-data-019
    Scenario: 設定ファイルの内容が途中で終わっていると、ファイルのパスをエラーメッセージで返す
      Given プロジェクトの設定ファイルの内容が、途中で終わっている
      When ツールが、プロジェクトの設定ファイルを読み取る
      Then 設定ファイルの誤りとして失敗する
      And エラーメッセージに、設定ファイルのパスが含まれる
