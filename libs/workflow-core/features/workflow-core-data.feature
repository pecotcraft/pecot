Feature: データ

  @req-workflow-core-data-001
  Rule: タスクの Issue は、前提の Issue が無いか、すべての前提の Issue がマージされた PR で閉じていると、着手できる

    @component-integration
    Scenario: 前提の Issue が無いと、startable を返す
      Given リポジトリ `acme/demo` に、開いたタスクの Issue #10 がある
      And Issue #10 に前提の Issue が無い
      When action が、Issue #10 に着手できるかを判定する
        """
        judgeBoard {"issues": [10]}
        """
      Then 判定が `startable` になる

    @component-integration
    Scenario: 前提の Issue がマージされた PR で閉じていると、startable を返す
      Given Issue #10 の前提が Issue #1 になっている
      And Issue #1 が閉じていて、Issue #1 の PR がマージされている
      When action が、Issue #10 に着手できるかを判定する
        """
        judgeBoard {"issues": [10]}
        """
      Then 判定が `startable` になる

    @component-integration
    Scenario: Epic と Tracker は、判定を返さない
      Given Issue Type が Epic の Issue #20 と、題が `[Tracker]` で始まる Issue #21 がある
      When action が、Issue #20 と Issue #21 に着手できるかを判定する
        """
        judgeBoard {"issues": [20, 21]}
        """
      Then どちらの Issue にも、判定を返さない

  @req-workflow-core-data-002
  Rule: 着手の判定は、完了していない前提の Issue がすべてレビュー中で、その PR が 1 本のスタックにつながっていると、スタックの先頭のブランチと一緒に stackable を返す

    @component-integration
    Scenario: 前提の Issue の PR がレビュー中だと、その PR のブランチを返す
      Given リポジトリ `acme/demo` の開発ブランチが `main` になっている
      And Issue #10 の前提が Issue #1 になっている
      And Issue #1 が開いていて、ブランチ `feat/a/1` から `main` への開いた PR が 1 件ある
      When action が、Issue #10 に着手できるかを判定する
        """
        judgeBoard {"issues": [10]}
        """
      Then 判定が `stackable` になり、スタックする先が `feat/a/1` と Issue #1 になる

    @component-integration
    Scenario: 2 件の前提の PR がスタックになっていると、上の PR のブランチを返す
      Given リポジトリ `acme/demo` の開発ブランチが `main` になっている
      And Issue #10 の前提が Issue #1 と Issue #2 になっている
      And Issue #1 に、`feat/a/1` から `main` への開いた PR がある
      And Issue #2 に、`feat/b/2` から `feat/a/1` への開いた PR がある
      When action が、Issue #10 に着手できるかを判定する
        """
        judgeBoard {"issues": [10]}
        """
      Then 判定が `stackable` になり、スタックする先が `feat/b/2` と Issue #2 になる

    @component-integration
    Scenario: 2 件の前提の PR が別々に main へ向いていると、blocked を返す
      Given リポジトリ `acme/demo` の開発ブランチが `main` になっている
      And Issue #10 の前提が Issue #1 と Issue #2 になっている
      And Issue #1 に、`feat/a/1` から `main` への開いた PR がある
      And Issue #2 に、`feat/b/2` から `main` への開いた PR がある
      When action が、Issue #10 に着手できるかを判定する
        """
        judgeBoard {"issues": [10]}
        """
      Then 判定が `blocked` になり、理由が `diverged` になる

  @req-workflow-core-data-003
  Rule: 着手の判定は、着手できない Issue に、blocked と、原因の前提の Issue と理由を返す

    @component-integration
    Scenario Outline: 前提の Issue が「<Issue #1 の状態>」の状態だと、理由 <理由> を返す
      Given Issue #10 の前提の Issue #1 が、「<Issue #1 の状態>」の状態になっている
      When action が、Issue #10 に着手できるかを判定する
        """
        judgeBoard {"issues": [10]}
        """
      Then 判定が `blocked` になり、理由が `<理由>` になる
      And 原因の Issue が `<原因の Issue>` の Issue #1 になり、前提の状態が「<前提の状態>」になる

      Examples:
        | Issue #1 の状態                                        | 理由             | 原因の Issue | 前提の状態         |
        | マージされた PR が無く、閉じている                     | closed-unmerged  | acme/demo    | なし               |
        | 別のリポジトリ acme/other にあり、開いている           | other-repository | acme/other   | なし               |
        | 開いていて、ブランチと PR のどちらも無い                       | not-in-review    | acme/demo    | not-started        |
        | 開いていて、ブランチがあり、PR が無い                  | not-in-review    | acme/demo    | started-without-pr |
        | 開いていて、開いた PR が 2 件ある                      | not-in-review    | acme/demo    | multiple-prs       |
        | 開いていて、fork のブランチからの開いた PR が 1 件ある | not-in-review    | acme/demo    | fork-pr            |
        | 開いていて、PR がマージされている                      | not-in-review    | acme/demo    | merged-open        |
        | レビュー中で、ボードの列が Pending になっている        | not-in-review    | acme/demo    | pending            |

    @component-integration
    Scenario: 本文の Waits for merge の節に記載した前提は、レビュー中でも、マージを待つ
      Given Issue #10 の前提が、レビュー中の Issue #1 になっている
      And Issue #10 の本文に、次の節がある
        """
        ## Waits for merge

        - #1: スキーマの変更を main で確認してから着手する
        """
      When action が、Issue #10 に着手できるかを判定する
        """
        judgeBoard {"issues": [10]}
        """
      Then 判定が `blocked` になり、理由が `waits-merge` になる
      And 原因の Issue #1 に、節に記載した理由の文が付く

    @component-integration
    Scenario: 前提の Issue が循環していると、循環する Issue の並びを返す
      Given Issue #10 の前提が Issue #11 で、Issue #11 の前提が Issue #10 になっている
      When action が、Issue #10 に着手できるかを判定する
        """
        judgeBoard {"issues": [10, 11]}
        """
      Then 判定が `blocked` になり、理由が `cycle` になる
      And 循環する Issue の並びに、Issue #10 と Issue #11 が含まれる

  @req-workflow-core-data-004
  Rule: 着手の判定は、前提の Issue を読み取れないと、着手できると判定せずに、読み取れないことを理由と一緒に返す

    @component-integration
    Scenario: GitHub が前提の一覧の一部だけを返すと、読み取れない理由を返す
      Given Issue #10 の前提が 3 件あり、GitHub の応答に前提が 2 件だけ含まれている
      When action が、Issue #10 に着手できるかを判定する
        """
        judgeBoard {"issues": [10]}
        """
      Then 判定を返さずに、読み取れない理由 `blockedBy returned 2 of 3 issues` を返す

    @component-integration
    Scenario: Waits for merge の節の形式が誤っていると、すべての前提のマージを待つ
      Given Issue #10 の前提が、レビュー中の Issue #1 になっている
      And Issue #10 の本文の `## Waits for merge` の節に、`- #1` の行だけがある
      When action が、Issue #10 に着手できるかを判定する
        """
        judgeBoard {"issues": [10]}
        """
      Then 判定が `stackable` にならず、`blocked` と理由 `waits-merge` になる

  @req-workflow-core-data-005
  Rule: PR の本文の、close・fix・resolve の語に続く同じリポジトリの Issue の番号を、PR がマージで閉じる Issue として読み取る

    @component
    Scenario: close・fix・resolve の語に続く、同じリポジトリの Issue の番号を返す
      Given リポジトリ `acme/demo` の PR の本文が、次の内容になっている
        """
        Closes #12
        fixed acme/demo#13
        Resolves other/repo#14
        """
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
        """
        extractClosingIssueNumbers {"repository": "acme/demo"}
        """
      Then Issue の番号が 12 と 13 になる

    @component
    Scenario: コードと HTML コメントの中の語は、読み取らない
      Given PR の本文の、コードブロック・インラインコード・HTML コメントの中にだけ、`Closes #15` がある
      When ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る
        """
        extractClosingIssueNumbers {"repository": "acme/demo"}
        """
      Then Issue の番号を 1 件も返さない

  @req-workflow-core-data-006
  Rule: Issue に紐づくブランチの名前は、`/` で区切った末尾を Issue の番号にする。ツールは作業中の Issue を、action はマージで閉じる Issue を、remote のリポジトリとこの番号で決定する

    @system-integration
    Scenario: ブランチの名前の末尾に番号があると、remote のリポジトリのその番号の Issue になる
      Given `origin` の URL が `https://github.com/owner/repo.git` になっている
      And 現在のブランチが `feat/x/387` になっている
      When ツールが、作業中の Issue を取得する
        """
        activeIssueOf {"directory": "$DIRECTORY"}
        """
      Then 作業中の Issue が `owner/repo` の 387 番になる

    @system-integration
    Scenario: リポジトリか Issue の番号を読み取れないと、作業中の Issue は「無い」になる
      Given 作業ディレクトリが次のどれかになっている
        """
        origin の URL が invalid で、現在のブランチが feat/x/387 の Git リポジトリ
        remote が無く、現在のブランチが feat/x/387 の Git リポジトリ
        origin があり、現在のブランチが main の Git リポジトリ
        origin があり、ブランチをチェックアウトしていない（detached HEAD）Git リポジトリ
        Git リポジトリでないディレクトリ
        """
      When ツールが、作業中の Issue を取得する
        """
        activeIssueOf {"directory": "$DIRECTORY"}
        """
      Then どの作業ディレクトリでも、作業中の Issue が「無い」になる

    @component
    Scenario: マージされた PR のブランチの名前の末尾に番号があると、その番号の Issue を閉じる Issue に含める
      Given リポジトリ `acme/demo` で、ブランチ `feat/x/387` から `main` への PR がマージされている
      And PR の本文に Issue を閉じる語が無く、GitHub が PR に紐づけた Issue も無い
      When action が、PR がマージで閉じる Issue を決定する
        """
        collectClosingIssueNumbers {"repository": "acme/demo"}
        """
      Then 閉じる Issue に 387 番が含まれる

    @component
    Scenario: 末尾が番号でないブランチの PR では、ブランチの名前から Issue を決定しない
      Given リポジトリ `acme/demo` で、ブランチ `feat/387-x` から `main` への PR がマージされている
      And PR の本文に Issue を閉じる語が無く、GitHub が PR に紐づけた Issue も無い
      When action が、PR がマージで閉じる Issue を決定する
        """
        collectClosingIssueNumbers {"repository": "acme/demo"}
        """
      Then 閉じる Issue が 1 件も無い

  @req-workflow-core-data-007
  Rule: 使用するプロジェクトの設定ファイルが定義に合わないと、読み取れた項目だけで処理を続行せずに失敗し、ファイルのパスと定義に合わない項目をエラーメッセージで返す

    @component
    Scenario: 項目の型が定義に合わないと、ファイルのパスと項目の名前をエラーメッセージで返す
      Given `.pecot/config/projects/demo.json` の `project.number` が、文字列 `abc` になっている
      When ツールが、プロジェクトの設定ファイルを読み取る
        """
        loadConfig {"file": "$CONFIG_FILE"}
        """
      Then 失敗の種別が `config-invalid` になる
      And エラーメッセージに、設定ファイルのパスと `project.number` が含まれる

    @component
    Scenario: JSON の構文が誤っていると、ファイルのパスをエラーメッセージで返す
      Given `.pecot/config/projects/demo.json` の内容が `{` だけになっている
      When ツールが、プロジェクトの設定ファイルを読み取る
        """
        loadConfig {"file": "$CONFIG_FILE"}
        """
      Then 失敗の種別が `config-invalid` になる
      And エラーメッセージに、設定ファイルのパスが含まれる
