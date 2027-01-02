Feature: Get closing Issues

  `extractClosingIssueNumbers()`

  PR の本文から、PR がマージで閉じる Issue の番号を取り出す関数です。ツール `pr_check` が、PR の本文を確認するときに使用します。

  @WORKFLOW_CORE-LIBRARY-EXTRACT_CLOSING_ISSUE_NUMBERS-001
  Rule: workflow-core は、PR の本文に、GitHub が Issue を閉じる書式で記載された同じリポジトリの Issue だけを、PR がマージで閉じる Issue として返す

    @component @WORKFLOW_CORE-LIBRARY-EXTRACT_CLOSING_ISSUE_NUMBERS-001-001
    Scenario: close・fix・resolve の語に Issue の番号が続くと、同じリポジトリの Issue だけを返す
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes #12
        fixed acme/demo#13
        Resolves other/repo#14
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then acme/demo の Issue #12 と Issue #13 だけが返る

    @component @WORKFLOW_CORE-LIBRARY-EXTRACT_CLOSING_ISSUE_NUMBERS-001-002
    Scenario: コードと HTML コメントの中にだけ Issue を閉じる語があると、Issue を 1 件も返さない
      Given PR の本文の、コードと HTML コメントの中にだけ、Issue を閉じる語がある
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then Issue が 1 件も返らない

    @component @WORKFLOW_CORE-LIBRARY-EXTRACT_CLOSING_ISSUE_NUMBERS-001-003
    Scenario: Closes と FIXED の後にコロンがあると、Issue #12 と Issue #13 を返す
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes: #12
        FIXED : acme/demo#13
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then acme/demo の Issue #12 と Issue #13 だけが返る

    @component @WORKFLOW_CORE-LIBRARY-EXTRACT_CLOSING_ISSUE_NUMBERS-001-004
    Scenario: Closes の後に Issue #12 の URL と `GH-13` があると、Issue #12 と Issue #13 を返す
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes https://github.com/acme/demo/issues/12
        Closes GH-13
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then acme/demo の Issue #12 と Issue #13 だけが返る

    @component @WORKFLOW_CORE-LIBRARY-EXTRACT_CLOSING_ISSUE_NUMBERS-001-005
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

    @component @WORKFLOW_CORE-LIBRARY-EXTRACT_CLOSING_ISSUE_NUMBERS-001-006
    Scenario: Closes と Issue の番号の間に改行があると、Issue を 1 件も返さない
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes
        #12
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then Issue が 1 件も返らない
