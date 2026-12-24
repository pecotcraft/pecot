Feature: 外部インタフェース

  @req-pecot-workflow-external-interface-001
  Rule: ツールは、directory で指定された Git リポジトリを対象に実行する

    @system-integration
    Scenario: directory に絶対パスと相対パスを指定すると、それぞれのリポジトリの設定を返す
      Given セッションのディレクトリの直下に、Git リポジトリ `alpha` と `beta` がある
      And `alpha` にプロジェクトの設定 `github.com_acme_1` が、`beta` にプロジェクトの設定 `github.com_acme_2` があり、どちらもアクティブになっている
      When MCP のクライアントが `project_list` を、`directory` に `alpha` の絶対パスを指定した入力と、`{"directory": "beta"}` で 1 回ずつ呼び出す
        """
        {"name": "project_list", "arguments": {"directory": "<alpha の絶対パス>"}}
        {"name": "project_list", "arguments": {"directory": "beta"}}
        """
      Then 1 回目の結果の projects が 1 件で、name が `github.com_acme_1` になる
      And 2 回目の結果の projects が 1 件で、name が `github.com_acme_2` になる

    @system-integration
    Scenario: directory にリポジトリのサブディレクトリを指定すると、リポジトリのルートの設定を返す
      Given Git リポジトリのルートに、プロジェクトの設定 `github.com_acme_1` がある
      And そのリポジトリの下に、ディレクトリ `src` がある
      When MCP のクライアントが `project_list` を、`directory` に `src` の絶対パスを指定して呼び出す
        """
        {"name": "project_list", "arguments": {"directory": "<src の絶対パス>"}}
        """
      Then 結果の projects が 1 件で、name が `github.com_acme_1` になる

    @system-integration
    Scenario: directory を指定した呼び出しの後に、directory を省略して呼び出すと、セッションのディレクトリのリポジトリを対象にする
      Given セッションのディレクトリの Git リポジトリに、プロジェクトの設定 `github.com_acme_1` がある
      And 別の Git リポジトリに、プロジェクトの設定 `github.com_acme_2` がある
      When MCP のクライアントが `project_list` を、`directory` に別のリポジトリを指定して呼び出し、その後に `{}` で呼び出す
        """
        {"name": "project_list", "arguments": {"directory": "<別のリポジトリ>"}}
        {"name": "project_list", "arguments": {}}
        """
      Then 2 回目の結果の projects が 1 件で、name が `github.com_acme_1` になる

    @system-integration
    Scenario: サーバが起動時に対象のリポジトリを決定できなくても、directory に絶対パスを指定すると実行する
      Given サーバが `CLAUDE_PROJECT_DIR` の無い状態で、プラグインのディレクトリで起動している
      And remote が `acme/project-repo` の Git リポジトリがある
      When MCP のクライアントが `session_show` を、`directory` にそのリポジトリの絶対パスを指定して呼び出す
        """
        {"name": "session_show", "arguments": {"directory": "<そのリポジトリの絶対パス>"}}
        """
      Then isError が無く、結果の repository が `acme/project-repo` になる

    @system-integration
    Scenario: directory が存在しないパスかファイルだと、ツールを実行せず invalid-input になる
      Given 存在しないパスと、ファイルのパスがある
      When MCP のクライアントが `project_list` を、`directory` にそれぞれのパスを指定して 1 回ずつ呼び出す
        """
        {"name": "project_list", "arguments": {"directory": "<存在しないパス>"}}
        {"name": "project_list", "arguments": {"directory": "<ファイルのパス>"}}
        """
      Then どちらの結果も isError が true で、kind が invalid-input になる
      And どちらの detail も `invalid input: directory: ` で始まる

    @system-integration
    Scenario: directory が Git リポジトリでないと、ツールを実行せず git-unresolved になる
      Given Git リポジトリの外に、ディレクトリがある
      When MCP のクライアントが `project_list` を、`directory` にそのディレクトリを指定して呼び出す
        """
        {"name": "project_list", "arguments": {"directory": "<指定したパス>"}}
        """
      Then isError が true で、kind が git-unresolved になる
      And detail が `directory <指定したパス> is not in a Git repository` になる

  @req-pecot-workflow-external-interface-002
  Rule: サーバは、プラグインのディレクトリで起動すると、CLAUDE_PROJECT_DIR のリポジトリを対象にする

    @system-integration
    Scenario: プラグインのディレクトリで起動しても、CLAUDE_PROJECT_DIR のリポジトリを対象にする
      Given プラグインのディレクトリが、remote が `acme/plugin-root` の Git リポジトリになっている
      And `CLAUDE_PROJECT_DIR` が、remote が `acme/project-repo` の Git リポジトリを指している
      When MCP のクライアントがプラグインのディレクトリでサーバを起動し、`session_show` を `{"directory": "."}` で呼び出す
        """
        {"name": "session_show", "arguments": {"directory": "."}}
        """
      Then isError が無く、結果の repository が `acme/project-repo` になる

  @req-pecot-workflow-external-interface-003
  Rule: サーバは、対象のリポジトリを決定できないと、instructions とツールの結果で、directory を指定する案内を返す

    @system-integration
    Scenario: セッションのディレクトリが Git リポジトリでないと、ツールは、直下のリポジトリの候補を返す
      Given セッションのディレクトリが Git リポジトリの外にある
      And セッションのディレクトリの直下に、remote が `acme/alpha` の `alpha` と、remote が `acme/beta` の `beta` がある
      When MCP のクライアントが `project_list` を `{}` で呼び出す
        """
        {"name": "project_list", "arguments": {}}
        """
      Then isError が true で、kind が session-directory-unresolved になる
      And detail が次の 3 行になる
        """
        cannot determine the target repository: the session directory <セッションのディレクトリ> is not in a Git repository
          Git repositories directly under <セッションのディレクトリ>: <alpha のパス> (acme/alpha), <beta のパス> (acme/beta)
          call project_list with directory: <path of the target Git repository>
        """

    @system-integration
    Scenario: セッションのディレクトリが Git リポジトリでないと、サーバは、instructions に直下のリポジトリを記載する
      Given セッションのディレクトリが Git リポジトリの外にある
      And セッションのディレクトリの直下に、remote が `acme/alpha` の `alpha` がある
      When MCP のクライアントがサーバに接続する
        """
        {"method": "server/discover"}
        """
      Then instructions が次の文を含む
        """
        The session directory <セッションのディレクトリ> is not in a Git repository. Git repositories directly under <セッションのディレクトリ>: <alpha のパス> (acme/alpha).
        """

    @system-integration
    Scenario: プラグインのディレクトリで起動し、CLAUDE_PROJECT_DIR が無いと、プラグインのリポジトリを対象にせず失敗を返す
      Given プラグインのディレクトリが、remote が `acme/plugin-root` の Git リポジトリになっている
      And `CLAUDE_PROJECT_DIR` が設定されていない
      When MCP のクライアントがプラグインのディレクトリでサーバを起動し、`session_show` を `{"directory": "."}` で呼び出す
        """
        {"name": "session_show", "arguments": {"directory": "."}}
        """
      Then isError が true で、kind が session-directory-unresolved になる
      And detail が次の 2 つの文を含む
        """
        cannot determine the target repository: the server was started in the plugin directory
        start the server in the target repository, or pass directory to the tool
        """

    @system-integration
    Scenario: CLAUDE_PROJECT_DIR のディレクトリが存在しないと、絶対パスの directory を指定する案内を返す
      Given `CLAUDE_PROJECT_DIR` が存在しないディレクトリを指している
      When MCP のクライアントがプラグインのディレクトリでサーバを起動し、`session_show` を `{"directory": "."}` で呼び出す
        """
        {"name": "session_show", "arguments": {"directory": "."}}
        """
      Then isError が true で、kind が session-directory-unresolved になる
      And detail が次の 2 行になる
        """
        cannot determine the target repository: CLAUDE_PROJECT_DIR is not a usable directory: <CLAUDE_PROJECT_DIR の値>
          call session_show with directory: <absolute path of the target Git repository>
        """

  @req-pecot-workflow-external-interface-004
  Rule: ツールは、repo を指定すると repo のリポジトリを、省略すると git の remote のリポジトリを対象にする

    @system-integration
    Scenario: origin があると、origin のリポジトリを対象にする
      Given Git リポジトリの remote に、`upstream`（`git@github.com:acme/up.git`）と `origin`（`git@github.com:acme/demo.git`）がある
      When MCP のクライアントが `session_show` を `{"directory": "."}` で呼び出す
        """
        {"name": "session_show", "arguments": {"directory": "."}}
        """
      Then 結果の repository が `acme/demo` になる

    @system-integration
    Scenario: origin が無いと、git remote の出力の最初の remote のリポジトリを対象にする
      Given Git リポジトリの remote に、`upstream`・`mirror`・`fork` の順に追加した 3 つがあり、`origin` が無い
      And `fork` の URL が `https://github.com/acme/fork.git` になっている
      When MCP のクライアントが `session_show` を `{"directory": "."}` で呼び出す
        """
        {"name": "session_show", "arguments": {"directory": "."}}
        """
      Then 結果の repository が `acme/fork` になる

    @system-integration
    Scenario: スキーム付きの URL と scp 形式の URL のどちらからも、owner/repo を読み取る
      Given Git リポジトリの `origin` の URL が次のどれかになっている
        """
        http://github.com/pecotcraft/pecot.git
        https://github.com/pecotcraft/pecot.git
        ssh://git@github.com:22/pecotcraft/pecot.git
        git://github.com/pecotcraft/pecot.git
        ftp://github.com/pecotcraft/pecot.git
        ftps://github.com/pecotcraft/pecot.git
        git@github.com:pecotcraft/pecot.git
        gh-alias:pecotcraft/pecot.git
        git@github.com:/pecotcraft/pecot.git
        https://github.com/pecotcraft/pecot/
        """
      When MCP のクライアントが `session_show` を `{"directory": "."}` で呼び出す
        """
        {"name": "session_show", "arguments": {"directory": "."}}
        """
      Then どの URL でも、結果の repository が `pecotcraft/pecot` になる

    @system-integration
    Scenario: pr_ref に番号だけを指定し、repo を省略すると、origin のリポジトリの PR として読み取る
      Given Git リポジトリの `origin` の URL が `git@github.com:acme/demo.git` になっている
      And マージ済みの PR `acme/demo#21` を、公式の MCP で読み取った結果がある
      When MCP のクライアントが `session_finish` を、`pr_ref` が `21` で、`reads` にその結果を指定した入力で呼び出す
        """
        {"name": "session_finish", "arguments": {"pr_ref": "21", "reads": "<読み取りの結果>"}}
        """
      Then isError が無く、結果の currentBranch が開発ブランチ `main` になる

    @system-integration
    Scenario: pr_ref に番号だけを指定し、repo を指定すると、repo のリポジトリの PR として読み取る
      Given Git リポジトリの `origin` の URL が `/srv/git/demo.git` になっている
      And マージ済みの PR `acme/demo#21` を、公式の MCP で読み取った結果がある
      When MCP のクライアントが `session_finish` を、`pr_ref` が `21`、`repo` が `acme/demo` で、`reads` にその結果を指定した入力で呼び出す
        """
        {"name": "session_finish", "arguments": {"pr_ref": "21", "repo": "acme/demo", "reads": "<読み取りの結果>"}}
        """
      Then isError が無く、warnings が `["cannot read the repository from the remote URL; skipped local cleanup"]` になる

    @system-integration
    Scenario: pr_ref に番号だけを指定し、repo を省略して、remote の URL から owner/repo を読み取れないと、理由を返す
      Given Git リポジトリの `origin` の URL が `/srv/git/demo.git` になっている
      And マージ済みの PR `acme/demo#21` を、公式の MCP で読み取った結果がある
      When MCP のクライアントが `session_finish` を、`pr_ref` が `21` で、`reads` にその結果を指定した入力で呼び出す
        """
        {"name": "session_finish", "arguments": {"pr_ref": "21", "reads": "<読み取りの結果>"}}
        """
      Then isError が true で、kind が invalid-input になる
      And detail が次の 2 行になる
        """
        the short form 'N' needs a base_repo: pass repo: <owner/repo> or use the full form 'owner/repo/N'
          could not read the repository from the URL of the Git remote origin
        """

  @req-pecot-workflow-external-interface-005
  Rule: ツールは、入力チェックに違反する呼び出しは、実行せず拒否する

    @component-integration
    Scenario: key が aggregation_repo でないと、設定ファイルを変更せず invalid-input になる
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "project_get", "arguments": {"key": "foo"}}
        {"name": "project_set", "arguments": {"key": "foo", "value": "acme/roadmap"}}
        {"name": "project_unset", "arguments": {"key": "foo"}}
        """
      Then どの結果も isError が true で、kind が invalid-input になる
      And どの detail も `invalid input: key: Invalid input: expected "aggregation_repo"` になる
      And リポジトリのファイルは変更されない

    @component-integration
    Scenario: 必須の入力 value が無いと、invalid-input になる
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが `project_set` を `{"key": "aggregation_repo"}` で呼び出す
        """
        {"name": "project_set", "arguments": {"key": "aggregation_repo"}}
        """
      Then isError が true で、kind が invalid-input になる
      And detail が `invalid input: value: Invalid input: expected string, received undefined` になる

    @component-integration
    Scenario: repo が owner/repo の形式でないと、ツールを実行せず invalid-input になる
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが `project_list` を `{"repo": "invalid"}` で呼び出す
        """
        {"name": "project_list", "arguments": {"repo": "invalid"}}
        """
      Then isError が true で、kind が invalid-input になる
      And detail が `invalid input: repo: invalid owner/repo form: 'invalid' (expected: 'owner/repo')` になる

    @component-integration
    Scenario: method が add と update のどちらでもないと、invalid-input になる
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが `issue_comment_check` を、`method` に `delete` を指定して呼び出す
        """
        {"name": "issue_comment_check", "arguments": {"method": "delete", "owner": "acme", "repo": "demo", "issue_number": 7, "body": "本文"}}
        """
      Then isError が true で、kind が invalid-input になる
      And detail が `invalid input: method: ` で始まる 1 行になる

    @component-integration
    Scenario: aggregation_repo の値が owner/repo の形式でないと、設定ファイルを変更せず invalid-input になる
      Given アクティブなプロジェクトの設定ファイルがある
      When MCP のクライアントが `project_set` を `{"key": "aggregation_repo", "value": "roadmap"}` で呼び出す
        """
        {"name": "project_set", "arguments": {"key": "aggregation_repo", "value": "roadmap"}}
        """
      Then isError が true で、kind が invalid-input になる
      And detail が `give aggregation_repo as owner/repo: 'roadmap'` になる
      And 設定ファイルは変更されない

    @component-integration
    Scenario: repos の owner が一致しないと、GitHub App を作成せず invalid-input になる
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが `app_create` を `{"repos": ["acme/a", "other/b"], "owner_type": "organization"}` で呼び出す
        """
        {"name": "app_create", "arguments": {"repos": ["acme/a", "other/b"], "owner_type": "organization"}}
        """
      Then isError が true で、kind が invalid-input になる
      And detail が次の文になる
        """
        nothing was created: repos must be one or more repositories in the form owner/repo, all with the same owner (got acme/a, other/b); call app_create again with repositories of the same owner
        """

  @req-pecot-workflow-external-interface-006
  Rule: ツールは、失敗すると、失敗の種別とエラーメッセージを kind と detail で返す

    @component-integration
    Scenario: アクティブなプロジェクトが存在しないと、kind と、次に実行するツールの案内を返す
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When MCP のクライアントが次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "project_get", "arguments": {"key": "aggregation_repo"}}
        {"name": "project_unset", "arguments": {"key": "aggregation_repo"}}
        """
      Then どちらの結果も isError が true で、kind が no-active-project になる
      And どちらの detail も次の 2 行になり、`error: ` で始まらない
        """
        no active project
          call project_activate with project: <PROJECT>
        """
      And kind と detail が structuredContent の最上位にある
      And content の最初の text が detail と同じ 2 行になる

    @component-integration
    Scenario: アクティブなプロジェクトの設定ファイルの形式が不正だと、kind が config-invalid になり、理由を返す
      Given アクティブなプロジェクトの設定ファイルの内容が `{"host":"github.com"}` になっている
      When MCP のクライアントが `project_get` を `{"key": "aggregation_repo"}` で呼び出す
        """
        {"name": "project_get", "arguments": {"key": "aggregation_repo"}}
        """
      Then isError が true で、kind が config-invalid になる
      And detail が `invalid config file: <設定ファイルの絶対パス>: owner: Field required; project: Field required` になる

    @system-integration
    Scenario: pr_restack がコンフリクトで停止すると、失敗の結果に、停止までの結果の項目を含める
      Given スタックしたブランチ `feat/demo/12` の `upper.txt` の変更が、親ブランチ `feat/demo/11` の新しいコミットとコンフリクトする
      When MCP のクライアントが `feat/demo/12` で `pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": "<読み取りの結果>"}}
        """
      Then isError が true で、kind が git-conflict になる
      And structuredContent の最上位の branch が `feat/demo/12`、base が `feat/demo/11` になる
      And structuredContent の最上位の outcome が `conflict`、conflicts が `["upper.txt"]` になる
      And detail が次の 3 行になる
        """
        conflict in upper.txt
          resolve the conflicts and git add the files, then call pr_restack with continue: true
          or go back to the position before the restack: pr_restack with abort: true
        """

  @req-pecot-workflow-external-interface-007
  Rule: ツールは、成功すると、content の最初の text に、結果の要約の 1 行を返す

    @component-integration
    Scenario Outline: 成功の応答の最初の text が、ツールごとの要約の 1 行になる（<ツール>、aggregation_repo は<設定済みの aggregation_repo>）
      Given アクティブなプロジェクトの設定ファイルがあり、`aggregation_repo` の値は「<設定済みの aggregation_repo>」になっている
      When MCP のクライアントが次の表の入力でツールを呼び出す
        """
        {"name": "<ツール>", "arguments": <入力>}
        """
      Then isError が無く、最初の text が `<最初の text>` になる
      And structuredContent が <含む値> を含む

      Examples:
        | 設定済みの aggregation_repo | ツール        | 入力                                                 | 最初の text                                  | 含む値                                            |
        | `acme/roadmap`              | project_get   | {"key": "aggregation_repo"}                          | acme/roadmap                                 | {"key": "aggregation_repo", "value": "acme/roadmap"} |
        | 無い                        | project_get   | {"key": "aggregation_repo"}                          | none                                         | {"key": "aggregation_repo"}                       |
        | 無い                        | project_set   | {"key": "aggregation_repo", "value": "acme/roadmap"} | set: aggregation_repo to acme/roadmap        | {"value": "acme/roadmap", "change": "create"}     |
        | `acme/roadmap`              | project_unset | {"key": "aggregation_repo"}                          | removed: aggregation_repo (was acme/roadmap) | {"previous": "acme/roadmap", "change": "delete"}  |
        | 無い                        | project_unset | {"key": "aggregation_repo"}                          | unchanged: aggregation_repo (not set)        | {"change": "unchanged"}                           |

    @system
    Scenario: project_list と session_show は、出力の見出しを最初の text にする
      Given リポジトリに、プロジェクトの設定ファイルが 2 つあり、1 つがアクティブになっている
      When MCP のクライアントが `project_list` を `{}` で、`session_show` を `{"directory": "."}` で呼び出す
        """
        {"name": "project_list", "arguments": {}}
        {"name": "session_show", "arguments": {"directory": "."}}
        """
      Then `project_list` の最初の text が `=== Projects ===` になり、projects が 2 件の設定を返す
      And `session_show` の最初の text が `# Session status` になる

    @component-integration
    Scenario: プロジェクトの設定ファイルが存在しなくても、project_list は成功する
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When MCP のクライアントが `project_list` を `{}` で呼び出す
        """
        {"name": "project_list", "arguments": {}}
        """
      Then isError が無く、最初の text が `=== Projects ===` で、projects が `[]` になる

  @req-pecot-workflow-external-interface-008
  Rule: ツールは、content に structuredContent と同じ内容の text を含める

    @component-integration
    Scenario: 成功の応答の最後の text が、structuredContent と一致する
      Given アクティブなプロジェクトの設定ファイルがある
      When MCP のクライアントが `project_list` を `{}` で呼び出す
        """
        {"name": "project_list", "arguments": {}}
        """
      Then content の最後の text を JSON として読んだ値が、structuredContent と一致する

    @component-integration
    Scenario: 失敗の応答の最後の text も、structuredContent と一致する
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When MCP のクライアントが `project_get` を `{"key": "aggregation_repo"}` で呼び出す
        """
        {"name": "project_get", "arguments": {"key": "aggregation_repo"}}
        """
      Then isError が true になる
      And content の最後の text を JSON として読んだ値が、structuredContent と一致する

  @req-pecot-workflow-external-interface-009
  Rule: ツールは、警告メッセージを warnings で返す

    @component-integration
    Scenario: 設定済みの値を上書きすると、成功の結果に warnings を返す
      Given アクティブなプロジェクトの `aggregation_repo` が `acme/roadmap` になっている
      When MCP のクライアントが `project_set` を `{"key": "aggregation_repo", "value": "acme/new", "yes": true}` で呼び出す
        """
        {"name": "project_set", "arguments": {"key": "aggregation_repo", "value": "acme/new", "yes": true}}
        """
      Then isError が無く、最初の text が `set: aggregation_repo to acme/new` になる
      And warnings が `["overwriting aggregation_repo: acme/roadmap -> acme/new"]` になり、文が `warning: ` で始まらない

    @system-integration
    Scenario: 警告メッセージの 2 行目からは、空白 2 つで字下げする
      Given remote が `acme/demo` の Git リポジトリに、`acme/demo` を含むプロジェクトの設定があり、開発ブランチが `main` になっている
      And そのリポジトリに、開発ブランチの追跡参照 `origin/main` が無い
      When MCP のクライアントが `session_show` を `{"directory": "."}` で呼び出す
        """
        {"name": "session_show", "arguments": {"directory": "."}}
        """
      Then isError が無く、結果に baseBranch が無い
      And 結果の warnings が次の 2 行の文 1 件になる
        """
        baseBranch is not decided: branch origin/main does not exist
          check the remote branches with: git branch -r
        """

  @req-pecot-workflow-external-interface-010
  Rule: ツールは、作成・変更したファイルを絶対パスで返す

    @component-integration
    Scenario: project_set が設定ファイルを変更すると、configPath にその絶対パスを返す
      Given アクティブなプロジェクトの設定ファイル `.pecot/config/projects/ghes.example.com_acme_board_acme.json` がある
      When MCP のクライアントが `project_set` を `{"key": "aggregation_repo", "value": "acme/roadmap"}` で呼び出す
        """
        {"name": "project_set", "arguments": {"key": "aggregation_repo", "value": "acme/roadmap"}}
        """
      Then 結果の configPath がその設定ファイルの絶対パスになる

    @component-integration
    Scenario: project_activate が設定ファイルを作成すると、configPath にその絶対パスを返す
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When MCP のクライアントが `project_activate` を、ボードの読み取りの結果を指定して呼び出す
        """
        {"name": "project_activate", "arguments": {"project": "1", "host": "ghes.example.com", "owner": "acme", "owner_type": "user", "reads": "<ボードの読み取りの結果>"}}
        """
      Then 結果の change が `create` で、configPath が作成した設定ファイルの絶対パスになる

  @req-pecot-workflow-external-interface-011
  Rule: ツールは、reads の公式の MCP の結果を、structuredContent と text のどちらの形式でも読み取る

    @component-integration
    Scenario: issue_read の get_comments の結果を text の形式で指定しても、structuredContent の形式と同じ結果を返す
      Given `get_comments` の結果の 2 件目のコメントの URL が、別の Issue（`acme/demo/8`）を指している
      When MCP のクライアントが `issue_comment_check` を、`method` が `update`、`comment_id` が 2 の入力で 2 回呼び出す。`reads.comments` には、1 回目は `{"method": "get_comments", "comments": [...]}` を、2 回目はコメントの配列を指定する
        """
        {"name": "issue_comment_check", "arguments": {"method": "update", "owner": "acme", "repo": "demo", "issue_number": 7, "comment_id": 2, "body": "<本文>", "reads": {"comments": {"method": "get_comments", "comments": "<コメント>"}}}}
        {"name": "issue_comment_check", "arguments": {"method": "update", "owner": "acme", "repo": "demo", "issue_number": 7, "comment_id": 2, "body": "<本文>", "reads": {"comments": "<コメント>"}}}
        """
      Then 2 回の structuredContent が一致する
      And どちらの problems も、field が `comment_id`、code が `other-issue` の 1 件になる

    @component-integration
    Scenario: projects_list の結果を text の形式で指定しても、同じ設定ファイルを作成する
      Given `list_project_fields` の結果が structuredContent の形式と、content の text の形式の 2 つある
      When MCP のクライアントが `project_activate` を、それぞれの形式の結果を `reads` に指定して呼び出す
        """
        {"name": "project_activate", "arguments": {"project": "1", "host": "ghes.example.com", "owner": "acme", "owner_type": "user", "reads": "<structuredContent の形式の結果>"}}
        {"name": "project_activate", "arguments": {"project": "1", "host": "ghes.example.com", "owner": "acme", "owner_type": "user", "reads": "<text の形式の結果>"}}
        """
      Then 2 回の呼び出しが作成した設定ファイルの内容が一致する
  @req-pecot-workflow-external-interface-012
  Rule: フックは、対象のリポジトリを、入力の cwd、CLAUDE_PROJECT_DIR、カレントディレクトリの順序で決定する

    @system-integration
    Scenario: 入力の cwd がリポジトリのサブディレクトリだと、リポジトリのルートを対象にする
      Given `CLAUDE_PROJECT_DIR` がセッションのリポジトリを指している
      Given 別のリポジトリの下に、ディレクトリ `a/b` がある
      Given どちらのリポジトリのルートにも `.pecot` のディレクトリがあり、`.pecot/.gitignore` が無い
      When Claude Code が入力の cwd を `a/b` にして SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<別のリポジトリ>/a/b"}
        """
      Then 別のリポジトリのルートに `.pecot/.gitignore` が作成される
      Then セッションのリポジトリには `.pecot/.gitignore` が作成されない

    @system-integration
    Scenario: 入力の cwd が Git リポジトリでないと、CLAUDE_PROJECT_DIR のリポジトリを対象にする
      Given `CLAUDE_PROJECT_DIR` がセッションのリポジトリのサブディレクトリを指している
      Given セッションのリポジトリのルートに `.pecot` のディレクトリがあり、`.pecot/.gitignore` が無い
      When Claude Code が入力の cwd を Git リポジトリの外のディレクトリにして SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<Git リポジトリの外のディレクトリ>"}
        """
      Then セッションのリポジトリのルートに `.pecot/.gitignore` が作成される

    @system-integration
    Scenario: 入力の cwd と CLAUDE_PROJECT_DIR が無いと、カレントディレクトリのリポジトリを対象にする
      Given フックの環境に `CLAUDE_PROJECT_DIR` が設定されていない
      Given リポジトリのルートに `.pecot` のディレクトリがあり、`.pecot/.gitignore` が無い
      When Claude Code がリポジトリのサブディレクトリをカレントディレクトリにして、cwd の無い入力で SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup"}
        """
      Then リポジトリのルートに `.pecot/.gitignore` が作成される

    @system-integration
    Scenario: どのディレクトリも Git リポジトリでなく、CLAUDE_PROJECT_DIR が無いと、ファイルを作成せずに終了する
      Given 入力の cwd とカレントディレクトリが Git リポジトリの外にあり、どちらにも `.pecot` のディレクトリがある
      Given フックの環境に `CLAUDE_PROJECT_DIR` が設定されていない
      When Claude Code が SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<入力の cwd>"}
        """
      Then フックが終了コード 0 で終了する
      Then どちらのディレクトリにも `.pecot/.gitignore` が作成されない

    @system-integration
    Scenario: どのディレクトリも Git リポジトリでないと、CLAUDE_PROJECT_DIR のディレクトリを対象にする
      Given 入力の cwd とカレントディレクトリが Git リポジトリの外にある
      Given `CLAUDE_PROJECT_DIR` が Git リポジトリでなく、`.pecot` のディレクトリのあるディレクトリを指している
      When Claude Code が SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<入力の cwd>"}
        """
      Then `CLAUDE_PROJECT_DIR` のディレクトリに `.pecot/.gitignore` が作成される

    @system-integration
    Scenario: GIT_DIR がほかのリポジトリを指していても、入力の cwd のリポジトリを対象にする
      Given 環境変数 `GIT_DIR` と `GIT_WORK_TREE` が別のリポジトリを指している
      Given 入力の cwd のリポジトリと別のリポジトリのルートに `.pecot` のディレクトリがあり、`.pecot/.gitignore` が無い
      When Claude Code が入力の cwd をリポジトリのルートにして SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<入力の cwd のリポジトリ>"}
        """
      Then 入力の cwd のリポジトリに `.pecot/.gitignore` が作成される
      Then 別のリポジトリには `.pecot/.gitignore` が作成されない

  @req-pecot-workflow-external-interface-013
  Rule: SessionStart のフックは、git-sync を有効にしたリポジトリで git pull を実行する

    @system-integration
    Scenario: 未コミットの変更が存在しないと、git pull を実行し、同期したブランチ名を Claude Code に返す
      Given リポジトリの hooks の設定で、`git-sync` が true に設定されている
      Given リポジトリのブランチ `main` に未コミットの変更が無く、remote の `main` に新しいコミットがある
      When Claude Code がセッションの開始で SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<リポジトリ>"}
        """
      Then ローカルの `main` の先頭が remote の `main` の先頭のコミットになる
      Then フックの出力の additionalContext が `synced the branch with the remote (branch: main)` を含む

    @system-integration
    Scenario: 未コミットの変更が存在すると、git pull を実行しない
      Given リポジトリの hooks の設定で、`git-sync` が true に設定されている
      Given remote の `main` に新しいコミットがあり、git が追跡しているファイルに未コミットの変更がある
      When Claude Code がセッションの開始で SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<リポジトリ>"}
        """
      Then ローカルの `main` の先頭のコミットが変化しない
      Then フックの出力が `synced the branch with the remote` を含まない

    @system-integration
    Scenario: remote に接続できないと、失敗の理由を標準エラーに出力し、終了コード 0 で終了する
      Given リポジトリの hooks の設定で、`git-sync` が true に設定されている
      Given `origin` の URL が存在しないリポジトリを指している
      When Claude Code がセッションの開始で SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<リポジトリ>"}
        """
      Then フックが git の失敗の理由を標準エラーに出力し、終了コード 0 で終了する
      Then フックの出力が `synced the branch with the remote` を含まない

    @system-integration
    Scenario: git-sync を設定していないと、git pull を実行しない
      Given リポジトリに、hooks の設定ファイルが無い
      Given remote の `main` に新しいコミットがある
      When Claude Code がセッションの開始で SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<リポジトリ>"}
        """
      Then ローカルの `main` の先頭のコミットが変化しない

    @system-integration
    Scenario: コンパクションの後の SessionStart では、git pull を実行しない
      Given リポジトリの hooks の設定で、`git-sync` が true に設定されている
      Given remote の `main` に新しいコミットがある
      When Claude Code が入力の source を `compact` にして SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "compact", "cwd": "<リポジトリ>"}
        """
      Then ローカルの `main` の先頭のコミットが変化しない

  @req-pecot-workflow-external-interface-014
  Rule: 名前の末尾が _check のツールは、GitHub に接続せず、reads に指定された読み取りの結果だけで確認する

    @component-integration
    Scenario: GitHub に接続できない環境でも、branch_check は確認の結果を返す
      Given GitHub に接続できない
      And プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` が開いていて、前提の Issue が無い
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が空になる

  @req-pecot-workflow-external-interface-015
  Rule: 設定ファイルを変更するツールは、project_activate だけにする

    @component-integration
    Scenario: ツールの一覧に、project_link・project_set・project_unset が含まれない
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが `tools/list` を次の入力で呼び出す
        """
        {"method": "tools/list", "params": {}}
        """
      Then ツールの一覧に `project_link`・`project_set`・`project_unset` が含まれない

  @req-pecot-workflow-external-interface-016
  Rule: ツールは、開発ブランチが設定ファイルに設定されていないと、develop_branch を追加するように案内する

    @component-integration
    Scenario: branch_check で base を省略すると、設定ファイルのパスを案内する
      Given 設定ファイルに `acme/demo` が登録されていて、`develop_branch` が無い
      And `acme/demo` の `#7` が開いていて、前提の Issue が無い
      When エージェントが `branch_check` を、`branch` が `feat/7` で、`base` を省略した次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "reads": {"issues": ["<#7 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `base`、`code` が `required` の 1 件になる
      And その `message` が次の文になる
        """
        develop_branch is not set for acme/demo: add "develop_branch" to the entry of acme/demo in repositories of <設定ファイルの絶対パス>, or give base
        """

    @component-integration
    Scenario: 前提の Issue の PR がオープンでも、branch_check は設定ファイルのパスを案内する
      Given 設定ファイルに `acme/demo` が登録されていて、`develop_branch` が無い
      And `acme/demo` の `#7` の前提の `#5` に、ブランチ `feat/5` から `main` への開いた PR `#11` がある
      When エージェントが `branch_check` を、`branch` が `feat/7` で、`base` を省略した次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "reads": {"issues": ["<#7 の読み取りの結果>", "<#5 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"], "pull_requests": ["<PR #11 の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `base`、`code` が `required` の 1 件になる
      And その `message` が次の文になる
        """
        whether the branch can stack on its prerequisites is not decided: develop_branch is not set for acme/demo: add "develop_branch" to the entry of acme/demo in repositories of <設定ファイルの絶対パス>
        """

    @component-integration
    Scenario: pr_check は、エラーの detail で設定ファイルのパスを案内する
      Given 設定ファイルに `acme/demo` が登録されていて、`develop_branch` が無い
      When エージェントが `pr_check` を、`method` が `create`、`head` が `feat/7`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat: #7 一覧に状態を表示する", "head": "feat/7", "base": "main"}}
        """
      Then isError が true で、kind が repo-setting-missing になる
      And detail が次の文になる
        """
        develop_branch is not set for acme/demo: add "develop_branch" to the entry of acme/demo in repositories of <設定ファイルの絶対パス>
        """
