Feature: 外部インタフェース

  @req-pecot-workflow-external-interface-001
  Rule: ツールは、1 回の呼び出しで、directory の Git リポジトリ 1 つだけを対象にする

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
    Scenario: サーバが起動時に対象のリポジトリを決定できなくても、directory に絶対パスを指定すると実行する
      Given サーバが `CLAUDE_PROJECT_DIR` の無い状態で、プラグインのディレクトリで起動している
      And remote が `acme/project-repo` の Git リポジトリがある
      When MCP のクライアントが `session_show` を、`directory` にそのリポジトリの絶対パスを指定して呼び出す
        """
        {"name": "session_show", "arguments": {"directory": "<そのリポジトリの絶対パス>"}}
        """
      Then isError が無く、結果の repository が `acme/project-repo` になる

    @system-integration
    Scenario: 1 件目の結果を待たずに 2 件目を呼び出しても、それぞれの directory のリポジトリの結果を返す
      Given セッションのディレクトリの直下に、Git リポジトリ `alpha` と `beta` がある
      And `alpha` にプロジェクトの設定 `github.com_acme_1` が、`beta` にプロジェクトの設定 `github.com_acme_2` があり、どちらもアクティブになっている
      When MCP のクライアントが `project_list` を、`directory` に `alpha` と `beta` を指定した入力で、1 件目の結果を待たずに 2 件目を呼び出す
        """
        {"name": "project_list", "arguments": {"directory": "alpha"}}
        {"name": "project_list", "arguments": {"directory": "beta"}}
        """
      Then 1 回目の結果の projects が 1 件で、name が `github.com_acme_1` になる
      And 2 回目の結果の projects が 1 件で、name が `github.com_acme_2` になる

  @req-pecot-workflow-external-interface-002
  Rule: ツールは、directory が省略されると、セッションのディレクトリの Git リポジトリを対象にする

    @system-integration
    Scenario: プラグインのディレクトリで起動しても、CLAUDE_PROJECT_DIR のリポジトリを対象にする
      Given プラグインのディレクトリが、remote が `acme/plugin-root` の Git リポジトリになっている
      And `CLAUDE_PROJECT_DIR` が、remote が `acme/project-repo` の Git リポジトリを指している
      When MCP のクライアントがプラグインのディレクトリでサーバを起動し、`session_show` を `{"directory": "."}` で呼び出す
        """
        {"name": "session_show", "arguments": {"directory": "."}}
        """
      Then isError が無く、結果の repository が `acme/project-repo` になる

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

    @system
    Scenario: CLAUDE_PROJECT_DIR がリポジトリのサブディレクトリだと、リポジトリのルートの設定を返す
      Given `CLAUDE_PROJECT_DIR` が、Git リポジトリのサブディレクトリを指している
      And そのリポジトリのルートに、プロジェクトの設定 `github.com_acme_1` がある
      When MCP のクライアントがプラグインのディレクトリでサーバを起動し、`project_list` を `{}` で呼び出す
        """
        {"name": "project_list", "arguments": {}}
        """
      Then 結果の projects が 1 件で、name が `github.com_acme_1` になる

  @req-pecot-workflow-external-interface-003
  Rule: ツールは、もし対象の Git リポジトリを決定できないなら、ほかのリポジトリを対象にせず何も実行せずに、決定できない理由を返す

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

    @system
    Scenario: セッションのディレクトリが Git リポジトリでも、directory に指定したディレクトリが Git リポジトリでないと、git-unresolved の失敗を返す
      Given セッションのディレクトリが、プロジェクトの設定のある Git リポジトリになっている
      And Git リポジトリの外に、ディレクトリがある
      When MCP のクライアントが `project_list` を、`directory` にそのディレクトリを指定して呼び出す
        """
        {"name": "project_list", "arguments": {"directory": "<指定したパス>"}}
        """
      Then isError が true で、kind が git-unresolved になる
      And detail が `directory <指定したパス> is not in a Git repository` になる

  @req-pecot-workflow-external-interface-025
  Rule: ツールは、もしセッションのディレクトリから対象の Git リポジトリを決定できないなら、directory を指定する方法を返す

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

    @system-integration
    Scenario: 直下に remote の無いリポジトリがあると、そのリポジトリのパスを候補に含める
      Given セッションのディレクトリが Git リポジトリの外にある
      And セッションのディレクトリの直下に、remote の無い Git リポジトリ `alpha` がある
      When MCP のクライアントが `project_list` を `{}` で呼び出す
        """
        {"name": "project_list", "arguments": {}}
        """
      Then isError が true で、kind が session-directory-unresolved になる
      And detail の候補の行が `Git repositories directly under <セッションのディレクトリ>: <alpha のパス>` になる

    @system
    Scenario: 直下のリポジトリに remote が無いと、候補をパスだけで返す
      Given セッションのディレクトリが Git リポジトリの外にある
      And セッションのディレクトリの直下に、remote の無い Git リポジトリ `alpha` がある
      When MCP のクライアントが `project_list` を `{}` で呼び出す
        """
        {"name": "project_list", "arguments": {}}
        """
      Then isError が true で、kind が session-directory-unresolved になる
      And detail の候補の行が `Git repositories directly under <セッションのディレクトリ>: <alpha のパス>` になる
      And detail に、`call project_list with directory: <path of the target Git repository>` の案内がある

  @req-pecot-workflow-external-interface-017
  Rule: サーバは、セッションのディレクトリが Git リポジトリでないと、instructions に、directory の候補のリポジトリを記載する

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

  @req-pecot-workflow-external-interface-004
  Rule: ツールは、GitHub のリポジトリを、repo が指定されるとそのリポジトリに、省略されると対象の Git リポジトリの remote のリポジトリに決定する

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
  Rule: ツールは、入力が定義に合わない呼び出しでは、手元のリポジトリと GitHub を変更せずに、定義に合わない入力の名前と理由を返す

    @component-integration
    Scenario: key が aggregation_repo でないと、invalid-input になる
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが `project_get` を `{"key": "foo"}` で呼び出す
        """
        {"name": "project_get", "arguments": {"key": "foo"}}
        """
      Then isError が true で、kind が invalid-input になる
      And detail が `invalid input: key: Invalid input: expected "aggregation_repo"` になる

    @component-integration
    Scenario: 必須の入力 branch が無いと、invalid-input になる
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが `branch_check` を、`branch` を省略して呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7}}
        """
      Then isError が true で、kind が invalid-input になる
      And detail が `invalid input: branch: Invalid input: expected string, received undefined` になる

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
    Scenario: method が create・update・merge のどれでもないと、invalid-input になる
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが `pr_check` を、`method` に `delete` を指定して呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "delete", "owner": "acme", "repo": "demo", "pullNumber": 21}}
        """
      Then isError が true で、kind が invalid-input になる
      And detail が `invalid input: method: ` で始まる 1 行になる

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

    @system-integration
    Scenario: check を指定して pr_restack を呼び出すと、ブランチを変更せずに invalid-input を返す
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And remote の `feat/demo/11` に commit が 1 件追加されている
      When エージェントが、`check` に `true` を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"check": true, "reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then `isError` が `true` で、`kind` が `invalid-input` になる
      And `feat/demo/12` の先頭が、呼び出しの前から変化しない

    @component-integration
    Scenario: 定義に無い名前の入力を指定すると、無視せずに invalid-input を返す
      Given アクティブなプロジェクトの設定ファイルがある
      When MCP のクライアントが `project_list` を `{"dir": "."}` で呼び出す
        """
        {"name": "project_list", "arguments": {"dir": "."}}
        """
      Then isError が true で、kind が invalid-input になる
      And detail が `invalid input: unknown key 'dir'` になる

  @req-pecot-workflow-external-interface-018
  Rule: ツールは、reads の値が公式の MCP の結果の形式でないと、推測で判定せず何も変更せずに、形式に合わない項目を返す

    @component-integration
    Scenario: reads.issues の値が issue_read の結果の形式でないと、確認の結果を返さずに github-mcp-shape を返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      When エージェントが `branch_check` を、`reads.issues` に `[{"foo": 1}]` を指定した次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": [{"foo": 1}], "blocked_by": []}}}
        """
      Then isError が true で、kind が github-mcp-shape になる
      And detail の 1 行目が次の文になる
        """
        the result of issue_read in reads.issues[0] is not in the shape of the official GitHub MCP server
        """
      And 結果に `problems` が無い

    @component-integration
    Scenario: project_activate は、reads.fields の値が形式に合わないと、設定ファイルを作成しない
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When MCP のクライアントが `project_activate` を、`reads.fields` に `{"foo": 1}` を指定して呼び出す
        """
        {"name": "project_activate", "arguments": {"project": "1", "host": "ghes.example.com", "owner": "acme", "owner_type": "user", "reads": {"project": "<projects_get の読み取りの結果>", "fields": {"foo": 1}}}}
        """
      Then isError が true で、kind が github-mcp-shape になる
      And リポジトリに、プロジェクトの設定ファイルが作成されない

  @req-pecot-workflow-external-interface-006
  Rule: ツールは、もし失敗したなら、isError と失敗の種別の kind と、detail に失敗の理由を返す

    @component-integration
    Scenario: アクティブなプロジェクトの設定ファイルの形式が不正だと、kind が config-invalid になり、理由を返す
      Given アクティブなプロジェクトの設定ファイルの内容が `{"host":"github.com"}` になっている
      When MCP のクライアントが `project_get` を `{"key": "aggregation_repo"}` で呼び出す
        """
        {"name": "project_get", "arguments": {"key": "aggregation_repo"}}
        """
      Then isError が true で、kind が config-invalid になる
      And detail が `invalid config file: <設定ファイルの絶対パス>: owner: Field required; project: Field required` になる

    @system-integration @github
    Scenario: UTF-8 でない Markdown を指定すると、`pr_attachment_render` は、ワークフローのエラーの理由を detail に返す
      Given リポジトリに、文字コードが Shift_JIS の `report.md` がある
      When MCP のクライアントが、`pr_attachment_render` を、`files` に `report.md`、`destination` に `out` を指定して呼び出す
        """
        {"name": "pr_attachment_render", "arguments": {"files": ["report.md"], "destination": "out"}}
        """
      Then isError が true になる
      And kind が `github-api` になる
      And detail に、`report.md is not UTF-8` とワークフローの実行の URL が含まれる

  @req-pecot-workflow-external-interface-021
  Rule: ツールは、もし次の操作の決まる失敗が発生したなら、detail に、次の操作をツールの名前と入力の名前で記載する

    @component-integration
    Scenario: アクティブなプロジェクトが存在しないと、kind と、次に実行するツールの案内を返す
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When MCP のクライアントが次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "project_get", "arguments": {"key": "aggregation_repo"}}
        {"name": "project_get", "arguments": {}}
        """
      Then どちらの結果も isError が true で、kind が no-active-project になる
      And どちらの detail も次の 2 行になり、`error: ` で始まらない
        """
        no active project
          call project_activate with project: <PROJECT>
        """
      And kind と detail が structuredContent の最上位にある
      And content の最初の text が detail と同じ 2 行になる

    @system-integration @github
    Scenario: 既定のブランチに `pecot-github-ops.yml` が無いと、`pr_attachment_render` は、`workflow_install` の呼び出しを案内する
      Given GitHub のリポジトリの既定のブランチに、`pecot-github-ops.yml` が無い
      And そのリポジトリの clone に、Markdown のファイル `report.md` がある
      When MCP のクライアントが、`pr_attachment_render` を、`files` に `report.md`、`destination` に `out` を指定して呼び出す
        """
        {"name": "pr_attachment_render", "arguments": {"files": ["report.md"], "destination": "out"}}
        """
      Then isError が true になる
      And kind が `repo-setting-missing` になる
      And detail に、`workflow_install with name: "github-ops"` が含まれる

    @system-integration @github
    Scenario: `pecot-github-ops.yml` が `markdown-render` に対応していないと、`pr_attachment_render` は、`workflow_install` の呼び出しを案内する
      Given GitHub のリポジトリの `pecot-github-ops.yml` が、`operation` の選択肢に `markdown-render` の無い古い内容になっている
      And そのリポジトリの clone に、Markdown のファイル `report.md` がある
      When MCP のクライアントが、`pr_attachment_render` を、`files` に `report.md`、`destination` に `out` を指定して呼び出す
        """
        {"name": "pr_attachment_render", "arguments": {"files": ["report.md"], "destination": "out"}}
        """
      Then isError が true になる
      And kind が `repo-setting-missing` になる
      And detail に、`workflow_install with name: "github-ops"` が含まれる

  @req-pecot-workflow-external-interface-022
  Rule: ツールは、変更の途中で失敗すると、失敗の結果に、失敗までに変更した内容の項目を含める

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
  Rule: ツールは、成功すると、content の最初の text に結果の要約の 1 行を、structuredContent に結果の項目を返す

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
  Rule: ツールは、content の最後の text に、structuredContent と同じ内容を含める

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
  Rule: ツールは、処理を続行したが利用者へ通知する事項を、失敗として扱わず、warnings で返す

    @component-integration
    Scenario: host が設定ファイルの host と異なると、成功の結果に warnings を返す
      Given アクティブなプロジェクトの設定ファイル `ghes.example.com_acme_1` の host が `ghes.example.com` になっている
      When MCP のクライアントが `project_activate` を、`host` に `github.com` を指定して呼び出す
        """
        {"name": "project_activate", "arguments": {"project": "ghes.example.com_acme_1", "host": "github.com", "reads": "<ボードの読み取りの結果>"}}
        """
      Then isError が無く、最初の text が `updated: config file <設定ファイルの絶対パス>` になる
      And 結果の warnings が次の 2 行の文 1 件になる
        """
        host: "github.com" differs from the config file host (ghes.example.com)
          using the config file host
        """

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
  Rule: ツールは、作成・変更したファイルを、エージェントの作業ディレクトリに依存しない絶対パスで返す

    @component-integration
    Scenario: project_activate が設定ファイルを作成すると、configPath にその絶対パスを返す
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When MCP のクライアントが `project_activate` を、ボードの読み取りの結果を指定して呼び出す
        """
        {"name": "project_activate", "arguments": {"project": "1", "host": "ghes.example.com", "owner": "acme", "owner_type": "user", "reads": "<ボードの読み取りの結果>"}}
        """
      Then 結果の change が `create` で、configPath が作成した設定ファイルの絶対パスになる

  @req-pecot-workflow-external-interface-011
  Rule: ツールは、reads の値を、公式の MCP の結果の structuredContent の形式でも text の形式でも、同じ結果として読み取る

    @component-integration
    Scenario: issue_read の get の結果を text の形式で指定しても、structuredContent の形式と同じ結果を返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` の前提の `#5` に、ブランチ `feat/5` から `main` への開いた PR `#11` がある
      When エージェントが `branch_check` を、`reads.issues` に structuredContent の形式の結果と、text の形式の結果を 1 回ずつ指定して呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>", "<#5 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"], "pull_requests": ["<PR #11 の読み取りの結果>"]}}}
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの text の形式の結果>", "<#5 の読み取りの text の形式の結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"], "pull_requests": ["<PR #11 の読み取りの結果>"]}}}
        """
      Then 2 回の structuredContent が一致する
      And 結果の `isError` が `false` で、`problems` が、`field` が `base`、`code` が `base-mismatch`、`candidates` が `["feat/5"]` の 1 件になる
      And その `message` が次の文になる
        """
        the branch stacks on #5: base must be feat/5, not main
        """
      And 結果の `stacked_on` が `acme/demo/5` になる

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
  Rule: どのフックも、対象のリポジトリを、入力の cwd、CLAUDE_PROJECT_DIR、カレントディレクトリの順序で決定する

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
    Scenario: どのディレクトリと直下にも Git リポジトリが無いと、CLAUDE_PROJECT_DIR のディレクトリに何も作成しない
      Given 入力の cwd・`CLAUDE_PROJECT_DIR`・カレントディレクトリが、Git リポジトリの外にある
      Given `CLAUDE_PROJECT_DIR` のディレクトリの直下に、Git リポジトリが無く、`.pecot` のディレクトリがある
      When Claude Code がセッションを開始する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<入力の cwd>"}
        """
      Then `CLAUDE_PROJECT_DIR` のディレクトリに `.pecot/.gitignore` が作成されない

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

    @system
    Scenario: 入力の cwd のディレクトリが存在しないと、CLAUDE_PROJECT_DIR のリポジトリを対象にする
      Given `CLAUDE_PROJECT_DIR` がセッションのリポジトリを指している
      Given セッションのリポジトリのルートに `.pecot` のディレクトリがあり、`.pecot/.gitignore` が無い
      When Claude Code が入力の cwd を削除済みのディレクトリにして SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<削除済みのディレクトリ>"}
        """
      Then セッションのリポジトリのルートに `.pecot/.gitignore` が作成される

  @req-pecot-workflow-external-interface-023
  Rule: どのフックも、もし対象のリポジトリを決定できないなら、セッションを開始したディレクトリの直下のすべての Git リポジトリを対象にする

    @system-integration
    Scenario: 直下に 2 つのリポジトリがあるディレクトリで開始すると、両方のリポジトリに `.pecot/.gitignore` を作成する
      Given ディレクトリ `/home/user` は Git リポジトリでなく、直下にリポジトリ `app` と `docs` がある
      Given `app` と `docs` に `.pecot` のディレクトリがあり、`.pecot/.gitignore` が無い
      When Claude Code が `/home/user` でセッションを開始する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "/home/user"}
        """
      Then `app` と `docs` に、`.pecot/.gitignore` が作成される

  @req-pecot-workflow-external-interface-014
  Rule: ツールは、GitHub の情報を、GitHub の API に接続せず、reads で指定された公式の MCP の読み取りの結果から読み取る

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

    @component-integration
    Scenario: GitHub に接続できない環境でも、project_activate は reads の結果から設定ファイルを作成する
      Given GitHub に接続できない
      And リポジトリに、プロジェクトの設定ファイルが無い
      When MCP のクライアントが `project_activate` を、ボードの読み取りの結果を指定して呼び出す
        """
        {"name": "project_activate", "arguments": {"project": "1", "host": "ghes.example.com", "owner": "acme", "owner_type": "user", "reads": "<ボードの読み取りの結果>"}}
        """
      Then isError が無く、結果の change が `create` になる

  @req-pecot-workflow-external-interface-028
  Rule: `w-active`・`w-breakdown`・`w-pr`・`w-backlog` は、もし `pecot-github-ops.yml` の実行が開始されないなら、合計 3 回まで起動する

  @req-pecot-workflow-external-interface-029
  Rule: `w-active`・`w-breakdown`・`w-pr`・`w-backlog` は、もし 3 回の実行がどれも開始されないなら、GitHub が実行を開始していないことを利用者に伝える

  @req-pecot-workflow-external-interface-019
  Rule: ツールは、手元のリポジトリと GitHub のどちらも変更しないときだけ、readOnlyHint を true で返す

    @component-integration
    Scenario: ツールの一覧で、読み取りの動詞のツールだけが、readOnlyHint を true で返す
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが `tools/list` を次の入力で呼び出す
        """
        {"method": "tools/list", "params": {}}
        """
      Then 名前の動詞が `list`・`show`・`get`・`check`・`judge`・`doctor`・`wait` のツールの readOnlyHint が、どれも true になる
      And ほかのツールの readOnlyHint が、どれも false になる

    @system-integration
    Scenario: 読み取りの動詞のツールを呼び出しても、リポジトリのファイルとブランチが変化しない
      Given remote が `acme/demo` の Git リポジトリに、`acme/demo` を含むプロジェクトの設定があり、開発ブランチが `main` になっている
      When MCP のクライアントが `project_list`・`project_get`・`session_show` を 1 回ずつ呼び出す
        """
        {"name": "project_list", "arguments": {}}
        {"name": "project_get", "arguments": {"key": "aggregation_repo"}}
        {"name": "session_show", "arguments": {"directory": "."}}
        """
      Then リポジトリのファイルの一覧と内容が、`.pecot` の下も含めて、呼び出しの前から変化しない
      And ブランチの一覧と先頭の commit が、呼び出しの前から変化しない

  @req-pecot-workflow-external-interface-020
  Rule: ツールは、GitHub にも git の remote にも接続しないときだけ、openWorldHint を false で返す

    @component-integration
    Scenario: GitHub か git の remote に接続するツールは、openWorldHint を false で返さない
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが `tools/list` を次の入力で呼び出す
        """
        {"method": "tools/list", "params": {}}
        """
      Then `pr_check`・`pr_restack`・`pr_wait`・`session_show`・`session_finish` の openWorldHint が、無いか true になる
      And `app_create`・`pr_attachment_create`・`pr_attachment_render` の openWorldHint が、無いか true になる

    @component-integration
    Scenario: 手元のファイルと reads だけを読み取るツールは、openWorldHint を false で返す
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが `tools/list` を次の入力で呼び出す
        """
        {"method": "tools/list", "params": {}}
        """
      Then `branch_check`・`issue_check`・`issue_judge`・`project_check` の openWorldHint が false になる
      And `project_get`・`project_list`・`project_activate` の openWorldHint が false になる
      And `session_start`・`workflow_doctor`・`workflow_install` の openWorldHint が false になる

  @req-pecot-workflow-external-interface-015
  Rule: ツールは、プロジェクトの設定ファイルを、project_activate の呼び出しでだけ作成・変更する

    @component-integration
    Scenario: ツールの一覧に、project_link・project_set・project_unset が含まれない
      Given MCP のクライアントが pecot-workflow のサーバに接続している
      When クライアントが `tools/list` を次の入力で呼び出す
        """
        {"method": "tools/list", "params": {}}
        """
      Then ツールの一覧に `project_link`・`project_set`・`project_unset` が含まれない

    @system-integration
    Scenario: session_start を呼び出しても、プロジェクトの設定ファイルが変化しない
      Given remote が `acme/demo` の Git リポジトリに、アクティブなプロジェクトの設定ファイルがあり、ブランチ `feat/demo/7` にいる
      When MCP のクライアントが `session_start` を次の入力で呼び出す
        """
        {"name": "session_start", "arguments": {"issue_ref": "acme/demo/7", "base": "main", "sha": "<main の先頭の commit>", "title": "一覧に状態を表示する"}}
        """
      Then isError が無い
      And プロジェクトの設定ファイルの内容が、呼び出しの前から変化しない

  @req-pecot-workflow-external-interface-016
  Rule: ツールは、開発ブランチが設定ファイルに設定されていなくて判定できないと、推測で判定せず、設定ファイルの絶対パスと追加する項目 develop_branch を案内する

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

  @req-pecot-workflow-external-interface-024
  Rule: ツールは、GHE.com のリポジトリへの要求を、`https://api.<サブドメイン>.ghe.com` に送信する

    @system
    Scenario: GHE.com の PR の URL を pr_wait に指定すると、`https://api.octocorp.ghe.com` から PR の状態を読み取る
      Given 環境変数 `GITHUB_API_URL` の無い端末で、pecot-workflow の MCP サーバが起動している
      And GHE.com に、CI の完了した PR `https://octocorp.ghe.com/acme/demo/pull/21` がある
      When エージェントが、pr_wait に PR の URL を指定して呼び出す
        """
        {"mode": "ci", "pr_ref": "https://octocorp.ghe.com/acme/demo/pull/21", "limit_seconds": 10}
        """
      Then pr_wait の要求が、すべて `https://api.octocorp.ghe.com` に届く
      And pr_wait が、CI の結果を返す

  @req-pecot-workflow-external-interface-026
  Rule: `pr_attachment_create` と `pr_attachment_render` は、もし `pecot-github-ops.yml` の実行が開始されないなら、合計 3 回まで起動する

    @system
    Scenario: 1 回目の実行に 1 分間 job が作成されないと、2 回目の実行の結果を返す
      Given PR `acme/app#7` の本文に、画像の参照 `./shot.png` がある
      Given 1 回目に起動された `pr-attach` の実行が、job の無い `queued` のまま変化しない状態になっている
      Given 2 回目に起動された `pr-attach` の実行が、開始されて成功する状態になっている
      When エージェントが `pr_attachment_create` を次の入力で呼び出す
        """
        {"pr_ref": "acme/app/7", "files": ["shot.png"]}
        """
      Then 1 回目の起動の 1 分後に、`pr-attach` がもう一度起動される
      Then 結果の `attached` が `["shot.png"]` になる
      Then 結果の `run_url` が、2 回目の実行の URL になる

  @req-pecot-workflow-external-interface-027
  Rule: `pr_attachment_create` と `pr_attachment_render` は、もし 3 回の実行がどれも開始されないなら、GitHub が実行を開始しなかったことを失敗の理由として返す

    @system
    Scenario: 3 回の実行のどれにも job が作成されないと、3 件の実行の URL を含む失敗を返す
      Given 対象のリポジトリに、Markdown のファイル `body.md` がある
      Given 起動された `markdown-render` の実行が、すべて job の無い `queued` のまま変化しない状態になっている
      When エージェントが `pr_attachment_render` を次の入力で呼び出す
        """
        {"files": ["body.md"], "destination": "pages"}
        """
      Then `markdown-render` が 3 回起動される
      Then isError が true になる
      Then kind が `github-api` になる
      Then detail に `GitHub did not start any of the 3 runs` が記載される
      Then detail に、3 件の実行の URL が記載される
