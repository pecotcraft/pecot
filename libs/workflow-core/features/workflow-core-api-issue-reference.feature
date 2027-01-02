Feature: Issue の特定

  @WORKFLOW_CORE-API-ISSUE_REFERENCE-001
  Rule: workflow-core は、PR の本文に、GitHub が Issue を閉じる書式で記載された同じリポジトリの Issue だけを、PR がマージで閉じる Issue として返す

    @component @WORKFLOW_CORE-API-ISSUE_REFERENCE-001-001
    Scenario: close・fix・resolve の語に Issue の番号が続くと、同じリポジトリの Issue だけを返す
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes #12
        fixed acme/demo#13
        Resolves other/repo#14
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then acme/demo の Issue #12 と Issue #13 だけが返る

    @component @WORKFLOW_CORE-API-ISSUE_REFERENCE-001-002
    Scenario: コードと HTML コメントの中にだけ Issue を閉じる語があると、Issue を 1 件も返さない
      Given PR の本文の、コードと HTML コメントの中にだけ、Issue を閉じる語がある
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then Issue が 1 件も返らない

    @component @WORKFLOW_CORE-API-ISSUE_REFERENCE-001-003
    Scenario: Closes と FIXED の後にコロンがあると、Issue #12 と Issue #13 を返す
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes: #12
        FIXED : acme/demo#13
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then acme/demo の Issue #12 と Issue #13 だけが返る

    @component @WORKFLOW_CORE-API-ISSUE_REFERENCE-001-004
    Scenario: Closes の後に Issue #12 の URL と `GH-13` があると、Issue #12 と Issue #13 を返す
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes https://github.com/acme/demo/issues/12
        Closes GH-13
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then acme/demo の Issue #12 と Issue #13 だけが返る

    @component @WORKFLOW_CORE-API-ISSUE_REFERENCE-001-005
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

    @component @WORKFLOW_CORE-API-ISSUE_REFERENCE-001-006
    Scenario: Closes と Issue の番号の間に改行があると、Issue を 1 件も返さない
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes
        #12
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then Issue が 1 件も返らない

  @WORKFLOW_CORE-API-ISSUE_REFERENCE-002
  Rule: workflow-core は、ブランチの名前を `/` で区切った末尾の番号と、remote のリポジトリから、ブランチに紐づく Issue を決定する

    @system-integration @WORKFLOW_CORE-API-ISSUE_REFERENCE-002-001
    Scenario: ブランチの名前の末尾に番号があると、remote のリポジトリのその番号の Issue を返す
      Given remote が、リポジトリ owner/repo を指している
      And 現在のブランチが feat/x/387 になっている
      When ツールが、作業中の Issue を取得する
      Then owner/repo の Issue #387 が返る

    @system-integration @WORKFLOW_CORE-API-ISSUE_REFERENCE-002-002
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

    @component @WORKFLOW_CORE-API-ISSUE_REFERENCE-002-003
    Scenario: マージされた PR のブランチの名前の末尾に番号があると、その番号の Issue を閉じる Issue に含める
      Given ブランチ feat/x/387 の PR が、開発ブランチにマージされている
      And PR に、閉じる Issue の記載も、紐づけた Issue も無い
      When action が、PR がマージで閉じる Issue を決定する
      Then 閉じる Issue が、Issue #387 の 1 件になる

    @component @WORKFLOW_CORE-API-ISSUE_REFERENCE-002-004
    Scenario: マージされた PR のブランチの名前が feat/387-x だと、ブランチの名前から Issue を決定しない
      Given ブランチ feat/387-x の PR が、開発ブランチにマージされている
      And PR に、閉じる Issue の記載も、紐づけた Issue も無い
      When action が、PR がマージで閉じる Issue を決定する
      Then 閉じる Issue が 1 件も無い
