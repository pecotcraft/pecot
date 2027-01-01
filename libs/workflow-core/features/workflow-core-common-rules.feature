Feature: 共通ルール

  @req-workflow-core-common-rules-001
  Rule: プロジェクトのルートは、CLAUDE_PROJECT_DIR、作業ディレクトリの Git リポジトリのルートの順序で決定する

    @component @scenario-workflow-core-common-rules-001
    Scenario: CLAUDE_PROJECT_DIR があると、Git リポジトリのルートより優先する
      Given 作業ディレクトリが、Git リポジトリのルートになっている
      And CLAUDE_PROJECT_DIR が、別のディレクトリを指している
      When ツールが、プロジェクトのルートを取得する
      Then CLAUDE_PROJECT_DIR のディレクトリが返る

    @system-integration @scenario-workflow-core-common-rules-002
    Scenario: CLAUDE_PROJECT_DIR が無いと、作業ディレクトリの Git リポジトリのルートを返す
      Given CLAUDE_PROJECT_DIR が無い
      And 作業ディレクトリが、Git リポジトリのサブディレクトリになっている
      When ツールが、プロジェクトのルートを取得する
      Then 作業ディレクトリの Git リポジトリのルートが返る

    @system-integration @scenario-workflow-core-common-rules-003
    Scenario: git のフックの中で git が別のリポジトリを指していても、作業ディレクトリの Git リポジトリのルートを返す
      Given CLAUDE_PROJECT_DIR が無い
      And 作業ディレクトリが、Git リポジトリのルートになっている
      And git のフックの環境が、別の Git リポジトリを指している
      When ツールが、プロジェクトのルートを取得する
      Then 作業ディレクトリの Git リポジトリのルートが返る

    @system-integration @scenario-workflow-core-common-rules-004
    Scenario: どちらからも決定できないと、対処方法を示すエラーになる
      Given CLAUDE_PROJECT_DIR が無い
      And 作業ディレクトリが、Git リポジトリではない
      When ツールが、プロジェクトのルートを取得する
      Then Git リポジトリの中で実行するか、CLAUDE_PROJECT_DIR を設定するよう案内される

  @req-workflow-core-common-rules-002
  Rule: remote へ接続する git の操作は、端末での認証の情報の入力を利用者に要求せず、入力を待たずに失敗する

    @system-integration @scenario-workflow-core-common-rules-005
    Scenario: remote が認証を要求すると、入力を待たずに fetch が失敗する
      Given remote が、ユーザー名とパスワードを要求する
      And git に、認証の情報を取得する方法が設定されていない
      When ツールが、remote から fetch する
      Then 入力を待たずに、fetch が失敗する
      And git のエラーメッセージに、端末での入力を無効にしている説明が含まれる

  @req-workflow-core-common-rules-003
  Rule: workflow-core は、もし GitHub の API の要求が失敗したなら、認証の失敗・対象が無い・レート制限・そのほかの API の失敗を区別して返す

    @component-integration @scenario-workflow-core-common-rules-006
    Scenario Outline: GitHub が「<GitHub の応答>」と応答すると、「<失敗の種別>」を返す
      Given GitHub が、「<GitHub の応答>」と応答する
      When ツールが、GitHub からブランチを読み取る
      Then 失敗の種別が「<失敗の種別>」になる

      Examples:
        | GitHub の応答                                | 失敗の種別           |
        | トークンが正しくない                         | 認証の失敗           |
        | 対象が見つからない                           | 対象が無い           |
        | 要求が多すぎる                               | レート制限           |
        | API の利用の上限を超えたので、許可しない     | レート制限           |
        | トークンの権限が足りないので、許可しない     | そのほかの API の失敗 |
        | GitHub のサーバでエラーが発生した            | そのほかの API の失敗 |

    @component-integration @scenario-workflow-core-common-rules-007
    Scenario: GitHub のエラーメッセージに 401 の数字が含まれていても、認証の失敗にしない
      Given GitHub が、エラーの種類を示さずに、401 の数字を含むエラーメッセージを返す
      When ツールが、GitHub から Issue を読み取る
      Then 失敗の種別が「そのほかの API の失敗」になる

    @component-integration @scenario-workflow-core-common-rules-008
    Scenario: 短い時間に Issue を読み取りすぎて GitHub に拒否されると、「レート制限」を返す
      Given GitHub が、「短い時間の要求が多すぎるので、許可しない」と応答する
      When ツールが、GitHub から Issue を読み取る
      Then 失敗の種別が「レート制限」になる

  @req-workflow-core-common-rules-004
  Rule: workflow-core は、PR の本文に、GitHub が Issue を閉じる書式で記載された同じリポジトリの Issue だけを、PR がマージで閉じる Issue として返す

    @component @scenario-workflow-core-common-rules-009
    Scenario: close・fix・resolve の語に Issue の番号が続くと、同じリポジトリの Issue だけを返す
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes #12
        fixed acme/demo#13
        Resolves other/repo#14
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then acme/demo の Issue #12 と Issue #13 だけが返る

    @component @scenario-workflow-core-common-rules-010
    Scenario: コードと HTML コメントの中にだけ Issue を閉じる語があると、Issue を 1 件も返さない
      Given PR の本文の、コードと HTML コメントの中にだけ、Issue を閉じる語がある
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then Issue が 1 件も返らない

    @component @scenario-workflow-core-common-rules-017
    Scenario: Closes と FIXED の後にコロンがあると、Issue #12 と Issue #13 を返す
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes: #12
        FIXED : acme/demo#13
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then acme/demo の Issue #12 と Issue #13 だけが返る

    @component @scenario-workflow-core-common-rules-018
    Scenario: Closes の後に Issue #12 の URL と `GH-13` があると、Issue #12 と Issue #13 を返す
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes https://github.com/acme/demo/issues/12
        Closes GH-13
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then acme/demo の Issue #12 と Issue #13 だけが返る

    @component @scenario-workflow-core-common-rules-019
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

    @component @scenario-workflow-core-common-rules-020
    Scenario: Closes と Issue の番号の間に改行があると、Issue を 1 件も返さない
      Given リポジトリ acme/demo の PR の本文が、次の内容になっている
        """
        Closes
        #12
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
      Then Issue が 1 件も返らない

  @req-workflow-core-common-rules-005
  Rule: Issue に紐づくブランチの名前は、`/` で区切った末尾を Issue の番号にする。ツールは作業中の Issue を、action はマージで閉じる Issue を、remote のリポジトリとこの番号で決定する

    @system-integration @scenario-workflow-core-common-rules-011
    Scenario: ブランチの名前の末尾に番号があると、remote のリポジトリのその番号の Issue を返す
      Given remote が、リポジトリ owner/repo を指している
      And 現在のブランチが feat/x/387 になっている
      When ツールが、作業中の Issue を取得する
      Then owner/repo の Issue #387 が返る

    @system-integration @scenario-workflow-core-common-rules-012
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

    @component @scenario-workflow-core-common-rules-013
    Scenario: マージされた PR のブランチの名前の末尾に番号があると、その番号の Issue を閉じる Issue に含める
      Given ブランチ feat/x/387 の PR が、開発ブランチにマージされている
      And PR に、閉じる Issue の記載も、紐づけた Issue も無い
      When action が、PR がマージで閉じる Issue を決定する
      Then 閉じる Issue が、Issue #387 の 1 件になる

    @component @scenario-workflow-core-common-rules-014
    Scenario: マージされた PR のブランチの名前が feat/387-x だと、ブランチの名前から Issue を決定しない
      Given ブランチ feat/387-x の PR が、開発ブランチにマージされている
      And PR に、閉じる Issue の記載も、紐づけた Issue も無い
      When action が、PR がマージで閉じる Issue を決定する
      Then 閉じる Issue が 1 件も無い

  @req-workflow-core-common-rules-006
  Rule: 使用するプロジェクトの設定ファイルが定義に合わないと、読み取れた項目だけで処理を続行せずに失敗し、ファイルのパスと定義に合わない項目をエラーメッセージで返す

    @component @scenario-workflow-core-common-rules-015
    Scenario: 設定ファイルのボードの番号が数値でないと、ファイルのパスと項目の名前をエラーメッセージで返す
      Given プロジェクトの設定ファイルで、ボードの番号が「abc」になっている
      When ツールが、プロジェクトの設定ファイルを読み取る
      Then 設定ファイルの誤りとして失敗する
      And エラーメッセージに、設定ファイルのパスと、ボードの番号の項目の名前が含まれる

    @component @scenario-workflow-core-common-rules-016
    Scenario: 設定ファイルの内容が途中で終わっていると、ファイルのパスをエラーメッセージで返す
      Given プロジェクトの設定ファイルの内容が、途中で終わっている
      When ツールが、プロジェクトの設定ファイルを読み取る
      Then 設定ファイルの誤りとして失敗する
      And エラーメッセージに、設定ファイルのパスが含まれる
