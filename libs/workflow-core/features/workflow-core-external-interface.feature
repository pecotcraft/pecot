Feature: 外部インタフェース

  @req-workflow-core-external-interface-002
  Rule: スタックし直しと remote のブランチの確認は、指定されたブランチのほかのブランチと、ほかの作業ディレクトリのファイルを変更しない

    @system-integration
    Scenario: 親ブランチの作業ディレクトリに未コミットの変更があっても、変更を維持する
      Given 子ブランチの作成の後に、親ブランチにコミットが 1 件追加されている
      And 親ブランチを別の作業ディレクトリでチェックアウトしている
      And その作業ディレクトリに、未コミットの変更と未追跡のファイルがある
      When ツールが、子ブランチを親ブランチにスタックし直す
        """
        rebaseOnto {"cwd": "$UPPER", "newBase": "lower", "oldBase": "$RECORDED_BASE"}
        """
      Then 結果が `done` になる
      And 親ブランチの先頭と、作業ディレクトリの未コミットの変更と未追跡のファイルが、スタックし直す前と一致する

    @system-integration
    Scenario: git の設定 rebase.updateRefs が true でも、子ブランチのコミットを指す別のブランチを移動しない
      Given 子ブランチの作業ディレクトリの git の設定で、`rebase.updateRefs` が `true` になっている
      And ブランチ `marker` が `U1` を指している
      When ツールが、コミットが追加された親ブランチに、子ブランチをスタックし直す
        """
        rebaseOnto {"cwd": "$UPPER", "newBase": "lower", "oldBase": "$RECORDED_BASE"}
        """
      Then 結果が `done` になる
      And `marker` の指すコミットが、スタックし直す前と一致する

    @system-integration
    Scenario: remote のブランチの先頭を確認しても、手元の追跡ブランチは移動しない
      Given `origin` の `lower` に、手元に無い commit が 1 件追加されている
      When ツールが、`origin` の `lower` の先頭を確認する
        """
        remoteBranchHead {"cwd": "$UPPER", "remote": "origin", "branch": "lower"}
        """
      Then 追加された commit の SHA を返す
      And 手元の `origin/lower` の指す commit が、確認の前と一致する

  @req-workflow-core-external-interface-003
  Rule: スタックし直しがコンフリクトすると、コンフリクトしたファイルを返し、続行と中止のどちらもできる状態で停止する

    @system-integration
    Scenario: 親ブランチと子ブランチが同じ行を変更していると、コンフリクトしたファイルを返す
      Given 親ブランチと子ブランチが、`base.txt` の同じ行を別の内容に変更している
      When ツールが、子ブランチを親ブランチにスタックし直す
        """
        rebaseOnto {"cwd": "$UPPER", "newBase": "lower", "oldBase": "$RECORDED_BASE"}
        conflictedFiles {"cwd": "$UPPER"}
        """
      Then 結果が `conflict` になり、コンフリクトしたファイルが `base.txt` の 1 件になる
      And 子ブランチの作業ディレクトリだけが、スタックし直しの途中になる

    @system-integration
    Scenario: コンフリクトを解決せずに続行すると、もう一度 conflict を返す
      Given スタックし直しが `base.txt` のコンフリクトで停止している
      When ツールが、`base.txt` を解決せずにスタックし直しを続行する
        """
        continueRebase {"cwd": "$UPPER"}
        """
      Then 結果が `conflict` になる
      And 子ブランチの作業ディレクトリが、スタックし直しの途中のままになる

    @system-integration
    Scenario: コンフリクトを解決して続行すると、エディタを起動せずに完了する
      Given スタックし直しが `base.txt` のコンフリクトで停止している
      And `base.txt` のコンフリクトを解決し、`git add` を実行している
      And `GIT_EDITOR` が、起動すると失敗するコマンドを指している
      When ツールが、スタックし直しを続行する
        """
        continueRebase {"cwd": "$UPPER"}
        """
      Then 結果が `done` になる
      And 親ブランチの先頭の上に、`U1`・`U2` と `base.txt` を変更したコミットがある
      And 子ブランチの作業ディレクトリが、スタックし直しの途中ではなくなる

    @system-integration
    Scenario: スタックし直しを中止すると、子ブランチがスタックし直す前の位置に戻る
      Given スタックし直しが `base.txt` のコンフリクトで停止している
      When ツールが、スタックし直しを中止する
        """
        abortRebase {"cwd": "$UPPER"}
        """
      Then 子ブランチの先頭が、スタックし直す前のコミットになる
      And 作業ディレクトリのブランチが `upper` になり、スタックし直しの途中ではなくなる

  @req-workflow-core-external-interface-004
  Rule: スタックし直しと remote のブランチとの比較は、git がコンフリクトと内容の差のほかの理由で失敗すると、「コンフリクトした」と「異なる」のどちらの結果も返さずに、エラーになる

    @system-integration
    Scenario: スタックし直す先のブランチが存在しないと、エラーになる
      Given ブランチ `no-such-branch` が存在しない
      When ツールが、子ブランチを `no-such-branch` にスタックし直す
        """
        rebaseOnto {"cwd": "$UPPER", "newBase": "no-such-branch", "oldBase": "$RECORDED_BASE"}
        """
      Then git のコマンドの失敗を示すエラーになる
      And 子ブランチの作業ディレクトリが、スタックし直しの途中にならない

    @system-integration
    Scenario: 既にスタックし直しの途中だと、途中の状態を変更せず、エラーになる
      Given スタックし直しが `base.txt` のコンフリクトで停止している
      When ツールが、子ブランチを親ブランチにもう一度スタックし直す
        """
        rebaseOnto {"cwd": "$UPPER", "newBase": "lower", "oldBase": "$RECORDED_BASE"}
        """
      Then git のコマンドの失敗を示すエラーになる
      And 子ブランチの作業ディレクトリが、スタックし直しの途中のままになる

    @system-integration
    Scenario: 比較する remote のブランチが存在しないと、異なると判定せず、エラーになる
      Given `origin/no-such-branch` が存在しない
      When ツールが、子ブランチを `origin/no-such-branch` と比較する
        """
        hasSameTree {"cwd": "$UPPER", "a": "HEAD", "b": "origin/no-such-branch"}
        """
      Then git のコマンドの失敗を示すエラーになる

  @req-workflow-core-external-interface-006
  Rule: 子ブランチを remote のブランチに一致させると、チェックアウトしているブランチを変更せずに、先頭が remote のブランチのコミットになる

    @system-integration
    Scenario: SHA が異なる remote の子ブランチに一致させると、同じ SHA になる
      Given 作業ディレクトリのブランチが `upper` で、先頭の SHA が `origin/upper` と異なる
      When ツールが、子ブランチを `origin/upper` に一致させる
        """
        resetHardTo {"cwd": "$UPPER", "reference": "origin/upper"}
        """
      Then 子ブランチの先頭が `origin/upper` と同じ SHA になる
      And 作業ディレクトリのブランチが `upper` のままになる

  @req-workflow-core-external-interface-007
  Rule: remote のブランチにだけあるコミットの一覧は、前後の行も含めて同じ変更のコミットが手元にあるものと、base のブランチのコミットを含まない

    @system-integration
    Scenario: GitHub が子ブランチを書き換えただけだと、一覧が空になる
      Given 親ブランチが squash で `main` にマージされ、GitHub が remote の子ブランチを `main` の上に書き換えている
      And ツールが `origin` から fetch している
      When ツールが、`origin/upper` にだけあるコミットの一覧を取得する
        """
        remoteOnlyChanges {"cwd": "$UPPER", "local": "upper", "remoteBranch": "origin/upper", "excluded": ["$RECORDED_BASE", "origin/main"]}
        """
      Then 一覧が空になる

    @system-integration
    Scenario: 書き換えられた remote の子ブランチにコミットが追加されていると、追加されたコミットだけを返す
      Given GitHub が remote の子ブランチを `main` の上に書き換え、その後にコミット `apply suggestion` が追加されている
      And ツールが `origin` から fetch している
      When ツールが、`origin/upper` にだけあるコミットの一覧を取得する
        """
        remoteOnlyChanges {"cwd": "$UPPER", "local": "upper", "remoteBranch": "origin/upper", "excluded": ["$RECORDED_BASE", "origin/main"]}
        """
      Then 一覧が `apply suggestion` の 1 件になる

    @system-integration
    Scenario: 書き換えられていない remote の子ブランチにコミットが追加されていると、追加されたコミットだけを返す
      Given remote の子ブランチにコミット `apply suggestion` が追加されている
      And remote の親ブランチにも、新しいコミットがある
      And ツールが `origin` から fetch している
      When ツールが、`origin/upper` にだけあるコミットの一覧を取得する
        """
        remoteOnlyChanges {"cwd": "$UPPER", "local": "upper", "remoteBranch": "origin/upper", "excluded": ["$RECORDED_BASE", "origin/lower"]}
        """
      Then 一覧が `apply suggestion` の 1 件になる

    @system-integration
    Scenario: 親ブランチの修正が子ブランチの変更の近くの行にあると、スタックし直す前は、書き換えられたコミットを一覧に含む
      Given 子ブランチが `f.txt` の 8 行目を変更し、親ブランチの修正が `f.txt` の 5 行目を変更している
      And 親ブランチが squash で `main` にマージされ、GitHub が remote の子ブランチを `main` の上に書き換えている
      And ツールが `origin` から fetch している
      When ツールが、子ブランチをスタックし直す前に、`origin/upper` にだけあるコミットの一覧を取得する
        """
        remoteOnlyChanges {"cwd": "$UPPER", "local": "upper", "remoteBranch": "origin/upper", "excluded": ["$RECORDED_BASE", "origin/main"]}
        """
      Then 一覧が 1 件になる

    @system-integration
    Scenario: 親ブランチの修正が子ブランチの変更の近くの行にあっても、スタックし直した後は一覧が空になる
      Given 子ブランチが `f.txt` の 8 行目を変更し、親ブランチの修正が `f.txt` の 5 行目を変更している
      And 親ブランチが squash で `main` にマージされ、GitHub が remote の子ブランチを `main` の上に書き換えている
      And ツールが `origin` から fetch している
      And 子ブランチを `origin/main` にスタックし直している
      When ツールが、`origin/upper` にだけあるコミットの一覧を取得する
        """
        remoteOnlyChanges {"cwd": "$UPPER", "local": "upper", "remoteBranch": "origin/upper", "excluded": ["$RECORDED_BASE", "origin/main"]}
        """
      Then 一覧が空になる

  @req-workflow-core-external-interface-008
  Rule: remote のブランチを置き換える push は、remote のブランチの先頭が、ツールが確認した commit のときだけ実行する。先頭が異なると、remote を変更せずに拒否を返す

    @system-integration
    Scenario: remote のブランチの先頭が指定した SHA と一致すると、remote のブランチを置き換える
      Given 子ブランチをスタックし直している
      When ツールが、`origin` の `upper` の今の先頭の SHA を指定して、子ブランチを push する
        """
        pushWithLease {"cwd": "$UPPER", "remote": "origin", "branch": "upper", "expectedSha": "$REMOTE_UPPER"}
        """
      Then push が成功する
      And `origin` の `upper` の先頭が、手元の子ブランチの先頭と同じ SHA になる

    @system-integration
    Scenario: remote のブランチの先頭が指定した SHA と異なると、push を拒否する
      Given 子ブランチに、push していないコミットがある
      When ツールが、`origin` の `upper` の先頭と異なる SHA を指定して、子ブランチを push する
        """
        pushWithLease {"cwd": "$UPPER", "remote": "origin", "branch": "upper", "expectedSha": "$RECORDED_BASE"}
        """
      Then push が失敗し、理由が `rejected` で、git のエラーメッセージに `stale info` が含まれる
      And `origin` の `upper` の先頭が、push の前と一致する

  @req-workflow-core-external-interface-009
  Rule: remote のブランチの確認は、ブランチが無い場合と、remote に接続できない場合を区別する

    @system-integration
    Scenario: remote にブランチがあると、先頭の SHA を返す
      Given `origin` に `lower` がある
      When ツールが、`origin` の `lower` の先頭を確認する
        """
        remoteBranchHead {"cwd": "$UPPER", "remote": "origin", "branch": "lower"}
        """
      Then 接続できたことと、`lower` の先頭の SHA を返す

    @system-integration
    Scenario: remote にブランチが無いと、接続できたことだけを返す
      Given `origin` に `no-such-branch` が無い
      When ツールが、`origin` の `no-such-branch` の先頭を確認する
        """
        remoteBranchHead {"cwd": "$UPPER", "remote": "origin", "branch": "no-such-branch"}
        """
      Then 接続できたことを返し、SHA は返さない

    @system-integration
    Scenario: remote に接続できないと、接続できないことを返す
      Given `no-such-remote` という名前の remote が無い
      When ツールが、`no-such-remote` の `lower` の先頭を確認する
        """
        remoteBranchHead {"cwd": "$UPPER", "remote": "no-such-remote", "branch": "lower"}
        """
      Then 接続できないことを返す

  @req-workflow-core-external-interface-010
  Rule: remote からの fetch が失敗すると、git のエラーメッセージを返す

    @system-integration
    Scenario: 存在しない remote から fetch すると、remote の名前を含むエラーメッセージを返す
      Given `no-such-remote` という名前の remote が無い
      When ツールが、`no-such-remote` から fetch する
        """
        fetchRemote {"cwd": "$UPPER", "remote": "no-such-remote"}
        """
      Then fetch が失敗し、git のエラーメッセージに `no-such-remote` が含まれる

  @req-workflow-core-external-interface-011
  Rule: ブランチの先頭の SHA は、ブランチが存在しないと、エラーではなく「無い」になる

    @system-integration
    Scenario: ブランチが存在すると、先頭の SHA を返す
      Given ブランチ `lower` がある
      When ツールが、`lower` の SHA を取得する
        """
        resolveCommit {"cwd": "$UPPER", "reference": "lower"}
        """
      Then `lower` の先頭の SHA になる

    @system-integration
    Scenario: ブランチが存在しないと、「無い」を返す
      Given ブランチ `no-such-branch` が無い
      When ツールが、`no-such-branch` の SHA を取得する
        """
        resolveCommit {"cwd": "$UPPER", "reference": "no-such-branch"}
        """
      Then 「無い」になる

  @req-workflow-core-external-interface-012
  Rule: 2 つのブランチの共通の祖先は、共通のコミットが存在しないと、エラーではなく「無い」になる

    @system-integration
    Scenario: 共通のコミットがあると、共通の祖先の SHA を返す
      Given `upper` が `main` の先頭のコミットを含む
      When ツールが、`upper` と `main` の共通の祖先を取得する
        """
        mergeBase {"cwd": "$UPPER", "a": "upper", "b": "main"}
        """
      Then `main` の先頭の SHA になる

    @system-integration
    Scenario: 共通のコミットが無いと、「無い」を返す
      Given `orphan` が、`main` と共通のコミットを含まない
      When ツールが、`orphan` と `main` の共通の祖先を取得する
        """
        mergeBase {"cwd": "$UPPER", "a": "orphan", "b": "main"}
        """
      Then 「無い」になる

  @req-workflow-core-external-interface-014
  Rule: プロジェクトのルートは、CLAUDE_PROJECT_DIR、作業ディレクトリの Git リポジトリのルートの順序で決定する

    @component
    Scenario: CLAUDE_PROJECT_DIR があると、Git リポジトリのルートより優先する
      Given 作業ディレクトリが Git リポジトリのルートになっている
      And `CLAUDE_PROJECT_DIR` が別のディレクトリを指している
      When ツールが、プロジェクトのルートを取得する
        """
        projectRoot {"cwd": "$DIRECTORY"}
        """
      Then `CLAUDE_PROJECT_DIR` のディレクトリになる

    @system-integration
    Scenario: CLAUDE_PROJECT_DIR が無いと、作業ディレクトリの Git リポジトリのルートになる
      Given `CLAUDE_PROJECT_DIR` が無い
      And 作業ディレクトリが Git リポジトリのサブディレクトリになっている
      When ツールが、プロジェクトのルートを取得する
        """
        projectRoot {"cwd": "$DIRECTORY"}
        """
      Then その Git リポジトリのルートになる

    @system-integration
    Scenario: git のフックの中で GIT_DIR が別の場所を指していても、作業ディレクトリの Git リポジトリのルートになる
      Given `CLAUDE_PROJECT_DIR` が無い
      And 作業ディレクトリが Git リポジトリのルートで、`GIT_DIR` が別の場所を指している
      When ツールが、プロジェクトのルートを取得する
        """
        projectRoot {"cwd": "$DIRECTORY"}
        """
      Then 作業ディレクトリの Git リポジトリのルートになる

    @system-integration
    Scenario: どちらからも決定できないと、対処方法を示すエラーになる
      Given `CLAUDE_PROJECT_DIR` が無い
      And 作業ディレクトリが Git リポジトリでない
      When ツールが、プロジェクトのルートを取得する
        """
        projectRoot {"cwd": "$DIRECTORY"}
        """
      Then エラーメッセージが次のとおりになる
        """
        project root not found: run inside a git repository or set the CLAUDE_PROJECT_DIR environment variable
        """

  @req-workflow-core-external-interface-015
  Rule: remote へ接続する git の操作は、端末での認証の情報の入力を利用者に要求せず、入力を待たずに失敗する

    @system-integration
    Scenario: remote が認証を要求すると、入力を待たずに fetch が失敗する
      Given `origin` の URL が、ユーザー名とパスワードを要求する HTTP のサーバを指している
      And 認証の情報を返す credential helper と、`GIT_ASKPASS` と、git の設定 `core.askPass` が設定されていない
      When ツールが、`origin` から fetch する
        """
        fetchRemote {"cwd": "$DIRECTORY", "remote": "origin"}
        """
      Then 入力を待たずに、fetch が失敗する
      And git のエラーメッセージに `terminal prompts disabled` が含まれる

  @req-workflow-core-external-interface-016
  Rule: workflow-core は、もし GitHub の API の要求が失敗したなら、認証の失敗・対象が無い・レート制限・そのほかの API の失敗を区別して返す

    @component-integration
    Scenario Outline: 応答が「<応答>」だと、失敗の種別 <失敗の種別> を返す
      Given `gh auth token` がトークンを返さない
      And GitHub の API が、「<応答>」の応答を返す
      When ツールが、GitHub の API に REST の要求を送信する
        """
        getBranchSha {"owner": "acme", "repository": "demo", "branch": "main"}
        """
      Then 失敗の種別が `<失敗の種別>` になる

      Examples:
        | 応答                                   | 失敗の種別        |
        | 401                                    | github-auth       |
        | 404                                    | github-not-found  |
        | 429                                    | github-rate-limit |
        | 403 で、本文に rate limit を含む       | github-rate-limit |
        | 403 で、本文に rate limit を含まない   | github-api        |
        | 500                                    | github-api        |

    @component-integration
    Scenario: GraphQL のエラーメッセージに 401 の数字が含まれていても、認証の失敗にしない
      Given GitHub の API が、状態コード 200 と、`type` の無いエラーを返す
      And エラーメッセージが `Could not resolve to an Issue with the number of 401.` になっている
      When ツールが、GitHub の API に GraphQL の要求を送信する
        """
        getIssuePrerequisites {"owner": "acme", "repository": "demo", "number": 401}
        """
      Then 失敗の種別が `github-api` になる

    @component-integration
    Scenario: GraphQL の要求への応答が 403 で、本文に「You have exceeded a secondary rate limit」を含むと、失敗の種別 github-rate-limit を返す
      Given GitHub の API が、状態コード 403 と、本文が「You have exceeded a secondary rate limit」の応答を返す
      When ツールが、GitHub の API に GraphQL の要求を送信する
        """
        getIssuePrerequisites {"owner": "acme", "repository": "demo", "number": 12}
        """
      Then 失敗の種別が `github-rate-limit` になる
