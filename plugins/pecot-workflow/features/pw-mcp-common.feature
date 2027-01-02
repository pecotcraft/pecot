Feature: MCP の共通ルール

  @PW-MCP-COMMON-007
  Rule: ツールは、1 回の呼び出しで、directory の Git リポジトリ 1 つだけを対象にする

    @system-integration @PW-MCP-COMMON-007-001
    Scenario: directory に絶対パスと相対パスを指定すると、それぞれのリポジトリの設定を返す
      Given セッションのディレクトリの直下に、Git リポジトリ `alpha` と `beta` がある
      And `alpha` に、プロジェクトの設定 `github.com_acme_1` がある
      And `beta` に、プロジェクトの設定 `github.com_acme_2` がある
      When エージェントが、`alpha` の絶対パスと `beta` の相対パスを `directory` に指定して、プロジェクトの設定の一覧を 1 回ずつ取得する
      Then `alpha` の一覧に、`github.com_acme_1` だけが表示される
      And `beta` の一覧に、`github.com_acme_2` だけが表示される

    @system-integration @PW-MCP-COMMON-007-002
    Scenario: directory にリポジトリのサブディレクトリ `src` を指定すると、リポジトリのルートの設定を返す
      Given Git リポジトリのルートに、プロジェクトの設定 `github.com_acme_1` がある
      And そのリポジトリの下に、ディレクトリ `src` がある
      When エージェントが、`src` を `directory` に指定して、プロジェクトの設定の一覧を取得する
      Then 一覧に、`github.com_acme_1` だけが表示される

    @system-integration @PW-MCP-COMMON-007-003
    Scenario: サーバが起動時に対象のリポジトリを決定できなくても、directory に `acme/project-repo` の絶対パスを指定すると、`acme/project-repo` を対象にする
      Given サーバが、対象のリポジトリを決定できないディレクトリで起動している
      And remote が `acme/project-repo` の Git リポジトリがある
      When エージェントが、そのリポジトリの絶対パスを `directory` に指定して、作業の状態を表示する
      Then `acme/project-repo` の作業の状態が表示される

    @system-integration @PW-MCP-COMMON-007-004
    Scenario: 1 件目の結果を待たずに 2 件目を呼び出しても、それぞれの directory のリポジトリの設定を返す
      Given セッションのディレクトリの直下に、Git リポジトリ `alpha` と `beta` がある
      And `alpha` に、プロジェクトの設定 `github.com_acme_1` がある
      And `beta` に、プロジェクトの設定 `github.com_acme_2` がある
      When エージェントが、`alpha` の結果を待たずに、`beta` のプロジェクトの設定の一覧も取得する
      Then `alpha` の一覧に、`github.com_acme_1` だけが表示される
      And `beta` の一覧に、`github.com_acme_2` だけが表示される

  @PW-MCP-COMMON-008
  Rule: ツールは、directory が省略されると、セッションのディレクトリの Git リポジトリを対象にする

    @system-integration @PW-MCP-COMMON-008-001
    Scenario: サーバがプラグインのディレクトリで起動しても、セッションのディレクトリの `acme/project-repo` を対象にする
      Given サーバが、remote が `acme/plugin-root` の Git リポジトリのプラグインのディレクトリで起動している
      And セッションのディレクトリが、remote が `acme/project-repo` の Git リポジトリになっている
      When エージェントが、作業の状態を表示する
      Then `acme/project-repo` の作業の状態が表示される

    @system-integration @PW-MCP-COMMON-008-002
    Scenario: 別のリポジトリを directory で指定した後に、directory を省略すると、セッションのディレクトリのリポジトリの設定を返す
      Given セッションのディレクトリの Git リポジトリに、プロジェクトの設定 `github.com_acme_1` がある
      And 別の Git リポジトリに、プロジェクトの設定 `github.com_acme_2` がある
      And エージェントが、別の Git リポジトリを `directory` に指定して、プロジェクトの設定の一覧を取得している
      When エージェントが、`directory` を省略して、プロジェクトの設定の一覧を取得する
      Then 一覧に、`github.com_acme_1` だけが表示される

    @system @PW-MCP-COMMON-008-003
    Scenario: セッションのディレクトリがリポジトリのサブディレクトリだと、リポジトリのルートの設定を返す
      Given セッションのディレクトリが、Git リポジトリのサブディレクトリになっている
      And そのリポジトリのルートに、プロジェクトの設定 `github.com_acme_1` がある
      When エージェントが、`directory` を省略して、プロジェクトの設定の一覧を取得する
      Then 一覧に、`github.com_acme_1` だけが表示される

  @PW-MCP-COMMON-009
  Rule: ツールは、もし対象の Git リポジトリを決定できないなら、ほかのリポジトリを対象にせず何も実行せずに、決定できない理由を返す

    @system-integration @PW-MCP-COMMON-009-001
    Scenario: サーバがセッションのディレクトリを判定できないと、プラグインのリポジトリ `acme/plugin-root` を対象にせず、失敗を返す
      Given サーバが、remote が `acme/plugin-root` の Git リポジトリのプラグインのディレクトリで起動している
      And セッションのディレクトリが、サーバに通知されていない
      When エージェントが、作業の状態を表示する
      Then 対象のリポジトリを決定できないことを理由に、失敗する
      And サーバがプラグインのディレクトリで起動したことが、理由として返される
      And 対象のリポジトリでサーバを起動するか、`directory` を指定するように案内される

    @system-integration @PW-MCP-COMMON-009-002
    Scenario: directory に存在しないディレクトリかファイルを指定すると、ツールを実行せずに失敗を返す
      Given セッションのディレクトリに、ファイル `file.txt` だけがある
      When エージェントが、存在しない `missing` とファイルの `file.txt` を `directory` に指定して、プロジェクトの設定の一覧を 1 回ずつ取得する
      Then どちらの呼び出しも、入力の誤りを理由に、失敗する
      And どちらの呼び出しでも、誤りのある入力の名前として、`directory` が返される

    @system-integration @PW-MCP-COMMON-009-003
    Scenario: directory に Git リポジトリの外の `plain` を指定すると、ツールを実行せずに失敗を返す
      Given Git リポジトリの外に、ディレクトリ `plain` がある
      When エージェントが、`plain` を `directory` に指定して、プロジェクトの設定の一覧を取得する
      Then Git リポジトリを判定できないことを理由に、失敗する
      And `plain` が Git リポジトリの中に無いことが、理由として返される

    @system @PW-MCP-COMMON-009-004
    Scenario: セッションのディレクトリが Git リポジトリでも、directory に Git リポジトリの外の `plain` を指定すると、失敗を返す
      Given セッションのディレクトリが、プロジェクトの設定のある Git リポジトリになっている
      And Git リポジトリの外に、ディレクトリ `plain` がある
      When エージェントが、`plain` を `directory` に指定して、プロジェクトの設定の一覧を取得する
      Then Git リポジトリを判定できないことを理由に、失敗する
      And `plain` が Git リポジトリの中に無いことが、理由として返される

  @PW-MCP-COMMON-010
  Rule: ツールは、もしセッションのディレクトリから対象の Git リポジトリを決定できないなら、directory を指定する方法を返す

    @system-integration @PW-MCP-COMMON-010-001
    Scenario: 直下に Git リポジトリの `alpha` と `beta` があると、2 つを対象の候補として返す
      Given セッションのディレクトリが、Git リポジトリの外にある
      And セッションのディレクトリの直下に、remote が `acme/alpha` の Git リポジトリ `alpha` がある
      And セッションのディレクトリの直下に、remote が `acme/beta` の Git リポジトリ `beta` がある
      When エージェントが、`directory` を省略して、プロジェクトの設定の一覧を取得する
      Then 対象のリポジトリを決定できないことを理由に、失敗する
      And セッションのディレクトリが Git リポジトリの外にあることが、理由として返される
      And 対象の候補として、`alpha`（`acme/alpha`）と `beta`（`acme/beta`）が返される
      And 対象のリポジトリのパスを `directory` に指定するように案内される

    @system-integration @PW-MCP-COMMON-010-002
    Scenario: セッションのディレクトリが存在しないと、directory に絶対パスを指定するように案内する
      Given セッションのディレクトリが存在しない
      When エージェントが、作業の状態を表示する
      Then 対象のリポジトリを決定できないことを理由に、失敗する
      And セッションのディレクトリを使用できないことが、理由として返される
      And 対象のリポジトリの絶対パスを `directory` に指定するように案内される

    @system-integration @PW-MCP-COMMON-010-003
    Scenario: 直下に remote の無いリポジトリ `alpha` があると、`alpha` のパスを候補に含める
      Given セッションのディレクトリが、Git リポジトリの外にある
      And セッションのディレクトリの直下に、remote の無い Git リポジトリ `alpha` がある
      When エージェントが、`directory` を省略して、プロジェクトの設定の一覧を取得する
      Then 対象のリポジトリを決定できないことを理由に、失敗する
      And 対象の候補として、`alpha` のパスだけが返される

    @system @PW-MCP-COMMON-010-004
    Scenario: 直下のリポジトリ `alpha` に remote が無いと、候補をパスだけで返し、directory に指定するように案内する
      Given セッションのディレクトリが、Git リポジトリの外にある
      And セッションのディレクトリの直下に、remote の無い Git リポジトリ `alpha` がある
      When エージェントが、`directory` を省略して、プロジェクトの設定の一覧を取得する
      Then 対象のリポジトリを決定できないことを理由に、失敗する
      And 対象の候補として、`alpha` のパスだけが返される
      And 対象のリポジトリのパスを `directory` に指定するように案内される

  @PW-MCP-COMMON-011
  Rule: サーバは、セッションのディレクトリが Git リポジトリでないと、instructions に、directory の候補のリポジトリを記載する

    @system-integration @PW-MCP-COMMON-011-001
    Scenario: セッションのディレクトリの直下に Git リポジトリの `alpha` があると、instructions に `alpha` を記載する
      Given セッションのディレクトリが、Git リポジトリの外にある
      And セッションのディレクトリの直下に、remote が `acme/alpha` の Git リポジトリ `alpha` がある
      When Claude Code が、サーバに接続する
      Then instructions に、対象の候補として、`alpha`（`acme/alpha`）が記載される

  @PW-MCP-COMMON-012
  Rule: ツールは、GitHub のリポジトリを、repo が指定されるとそのリポジトリに、省略されると対象の Git リポジトリの remote のリポジトリに決定する

    @system-integration @PW-MCP-COMMON-012-001
    Scenario: remote に upstream と origin があると、origin の `acme/demo` を対象にする
      Given Git リポジトリに、次の remote がこの順に追加されている
        | 名前     | URL                          |
        | upstream | git@github.com:acme/up.git   |
        | origin   | git@github.com:acme/demo.git |
      When エージェントが、作業の状態を表示する
      Then `acme/demo` の作業の状態が表示される

    @system-integration @PW-MCP-COMMON-012-002
    Scenario: origin が無いと、git remote の出力の最初の remote の `acme/fork` を対象にする
      Given Git リポジトリに、次の remote がこの順に追加されている
        | 名前     | URL                              |
        | upstream | git@github.com:acme/up.git       |
        | mirror   | git@github.com:acme/mirror.git   |
        | fork     | https://github.com/acme/fork.git |
      When エージェントが、作業の状態を表示する
      Then `acme/fork` の作業の状態が表示される

    @system-integration @PW-MCP-COMMON-012-003
    Scenario: スキーム付きの URL と scp 形式の URL のどちらからも、`pecotcraft/pecot` を読み取る
      Given Git リポジトリの `origin` の URL が、次のどれかになっている
        | URL                                          |
        | http://github.com/pecotcraft/pecot.git       |
        | https://github.com/pecotcraft/pecot.git      |
        | ssh://git@github.com:22/pecotcraft/pecot.git |
        | git://github.com/pecotcraft/pecot.git        |
        | ftp://github.com/pecotcraft/pecot.git        |
        | ftps://github.com/pecotcraft/pecot.git       |
        | git@github.com:pecotcraft/pecot.git          |
        | gh-alias:pecotcraft/pecot.git                |
        | git@github.com:/pecotcraft/pecot.git         |
        | https://github.com/pecotcraft/pecot/         |
      When エージェントが、作業の状態を表示する
      Then どの URL でも、`pecotcraft/pecot` の作業の状態が表示される

    @system-integration @PW-MCP-COMMON-012-004
    Scenario: PR の番号だけを指定し、repo を省略すると、origin の `acme/demo` の PR として読み取る
      Given Git リポジトリの `origin` の URL が、`git@github.com:acme/demo.git` になっている
      And `acme/demo` に、マージ済みの PR `#21` がある
      When エージェントが、`repo` を省略して、PR `21` のマージの後の片付けを実行する
      Then 作業ツリーが、開発ブランチの `main` に切り替わる

    @system-integration @PW-MCP-COMMON-012-005
    Scenario: PR の番号だけを指定し、repo に `acme/demo` を指定すると、`acme/demo` の PR として読み取る
      Given Git リポジトリの `origin` の URL が、`/srv/git/demo.git` になっている
      And `acme/demo` に、マージ済みの PR `#21` がある
      When エージェントが、`repo` に `acme/demo` を指定して、PR `21` のマージの後の片付けを実行する
      Then remote の URL からリポジトリを読み取れないため、手元の片付けを省略したと警告される

    @system-integration @PW-MCP-COMMON-012-006
    Scenario: PR の番号だけを指定し、repo を省略して、remote の URL から owner/repo を読み取れないと、理由を返す
      Given Git リポジトリの `origin` の URL が、`/srv/git/demo.git` になっている
      And `acme/demo` に、マージ済みの PR `#21` がある
      When エージェントが、`repo` を省略して、PR `21` のマージの後の片付けを実行する
      Then 入力の誤りを理由に、失敗する
      And `repo` を指定するか、PR を `owner/repo/N` の形式で指定するように案内される
      And `origin` の URL からリポジトリを読み取れないことが、理由として返される

  @PW-MCP-COMMON-013
  Rule: ツールは、入力が定義に合わない呼び出しでは、手元のリポジトリと GitHub を変更せずに、定義に合わない入力の名前と理由を返す

    @component-integration @PW-MCP-COMMON-013-001
    Scenario: ワークフローの名前に、定義に無い `foo` を指定すると、指定できる名前を返す
      Given アクティブなプロジェクトがある
      When エージェントが、定義に無い名前 `foo` を指定して、ワークフローを配置する
      Then 入力の誤りを理由に、失敗する
      And 指定できるワークフローの名前として、`github-ops` が返される

    @component-integration @PW-MCP-COMMON-013-002
    Scenario: 必須の入力 `branch` を省略すると、`branch` が無いことを返す
      Given アクティブなプロジェクトがある
      When エージェントが、ブランチの名前を指定せずに、Issue のブランチを作成できるかを確認する
      Then 入力の誤りを理由に、失敗する
      And 不足している入力の名前として、`branch` が返される

    @component-integration @PW-MCP-COMMON-013-003
    Scenario: リポジトリに、owner の無い `invalid` を指定すると、`owner/repo` の形式を案内する
      Given アクティブなプロジェクトがある
      When エージェントが、リポジトリに `invalid` を指定して、プロジェクトの設定の一覧を取得する
      Then 入力の誤りを理由に、失敗する
      And `repo` を `owner/repo` の形式で指定するように案内される

    @component-integration @PW-MCP-COMMON-013-004
    Scenario: PR の操作に、定義に無い `delete` を指定すると、`method` の誤りを返す
      Given アクティブなプロジェクトがある
      When エージェントが、PR に対する操作に `delete` を指定して、内容の誤りを確認する
      Then 入力の誤りを理由に、失敗する
      And 誤りのある入力の名前として、`method` が返される

    @component-integration @PW-MCP-COMMON-013-005
    Scenario: owner の異なる `acme/a` と `other/b` を指定すると、GitHub App を作成せずに、同じ owner のリポジトリを案内する
      Given アクティブなプロジェクトがある
      When エージェントが、`acme/a` と `other/b` に使用する GitHub App を作成する
      Then 入力の誤りを理由に、失敗する
      And GitHub App を作成しなかったことが返される
      And 同じ owner のリポジトリを指定するように案内される

    @system-integration @PW-MCP-COMMON-013-006
    Scenario: スタックし直すときに、定義に無い `check` を指定すると、ブランチを変更せずに失敗を返す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And remote の `feat/demo/11` に commit が 1 件追加されている
      When エージェントが、定義に無い入力 `check` を指定して、子のブランチをスタックし直す
      Then 入力の誤りを理由に、失敗する
      And 手元の子のブランチが、変化しない

    @component-integration @PW-MCP-COMMON-013-007
    Scenario: 定義に無い入力 `dir` を指定すると、無視せずに、入力の名前 `dir` を返す
      Given アクティブなプロジェクトがある
      When エージェントが、定義に無い入力 `dir` を指定して、プロジェクトの設定の一覧を取得する
      Then 入力の誤りを理由に、失敗する
      And 定義に無い入力の名前 `dir` が返される

  @PW-MCP-COMMON-014
  Rule: ツールは、reads の値が公式の MCP の結果の形式でないと、推測で判定せず何も変更せずに、形式に合わない項目を返す

    @component-integration @PW-MCP-COMMON-014-001
    Scenario: Issue の読み取りの結果が公式の MCP の形式でないと、確認の結果を返さずに、`reads.issues[0]` を返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      When エージェントが、公式の MCP の結果の形式でない Issue を `reads` に指定して、Issue のブランチを作成できるかを確認する
      Then 公式の MCP の結果の形式でないことを理由に、失敗する
      And 形式に合わない項目として、`reads.issues[0]` が返される
      And 確認の結果が返されない

    @component-integration @PW-MCP-COMMON-014-002
    Scenario: ボードの項目の読み取りの結果が公式の MCP の形式でないと、プロジェクトの設定ファイルを作成しない
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、公式の MCP の結果の形式でないボードの項目を `reads` に指定して、プロジェクトをアクティブにする
      Then 公式の MCP の結果の形式でないことを理由に、失敗する
      And プロジェクトの設定ファイルが作成されない

  @PW-MCP-COMMON-015
  Rule: ツールは、もし失敗したなら、isError と失敗の種別の kind と、detail に失敗の理由を返す

    @component-integration @PW-MCP-COMMON-015-001
    Scenario: アクティブなプロジェクトの設定ファイルに `owner` と `project` が無いと、2 つの項目の不足を理由として返す
      Given アクティブなプロジェクトの設定ファイルに、必須の項目の `owner` と `project` が無い
      When エージェントが、プロジェクトの設定を取得する
      Then 設定ファイルの形式の誤りを理由に、失敗する
      And 設定ファイルに不足している項目として、`owner` と `project` が返される

    @system-integration @github @PW-MCP-COMMON-015-002
    Scenario: UTF-8 でない `report.md` を変換すると、ワークフローのエラーの理由を返す
      Given リポジトリに、文字コードが Shift_JIS の `report.md` がある
      When エージェントが、`report.md` を HTML のページに変換する
      Then ワークフローのエラーを理由に、失敗する
      And `report.md` が UTF-8 でないことが、理由として返される
      And ワークフローの実行の URL が返される

  @PW-MCP-COMMON-016
  Rule: ツールは、もし次の操作の決まる失敗が発生したなら、detail に、次の操作をツールの名前と入力の名前で記載する

    @component-integration @PW-MCP-COMMON-016-001
    Scenario: プロジェクトの設定ファイルが無いと、`project_activate` の呼び出しを案内する
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、プロジェクトの設定を取得する
      Then アクティブなプロジェクトが無いことを理由に、失敗する
      And `project_activate` に `project` を指定して呼び出すように案内される

    @system-integration @github @PW-MCP-COMMON-016-002
    Scenario: 既定のブランチに `pecot-github-ops.yml` が無いと、`workflow_install` の呼び出しを案内する
      Given GitHub のリポジトリの既定のブランチに、`pecot-github-ops.yml` が無い
      And そのリポジトリの clone に、`report.md` がある
      When エージェントが、`report.md` を HTML のページに変換する
      Then リポジトリの設定の不足を理由に、失敗する
      And `workflow_install` に `github-ops` を指定して呼び出すように案内される

    @system-integration @github @PW-MCP-COMMON-016-003
    Scenario: `pecot-github-ops.yml` が Markdown の変換に対応していない古い内容だと、`workflow_install` の呼び出しを案内する
      Given GitHub のリポジトリの `pecot-github-ops.yml` が、Markdown の変換に対応していない古い内容になっている
      And そのリポジトリの clone に、`report.md` がある
      When エージェントが、`report.md` を HTML のページに変換する
      Then リポジトリの設定の不足を理由に、失敗する
      And `workflow_install` に `github-ops` を指定して呼び出すように案内される

  @PW-MCP-COMMON-017
  Rule: ツールは、もし変更の途中で失敗したなら、失敗の結果に、失敗までに変更した内容の項目を含める

    @system-integration @PW-MCP-COMMON-017-001
    Scenario: スタックし直しが `upper.txt` のコンフリクトで停止すると、停止までの結果を返す
      Given `feat/demo/11` の上にスタックしたブランチ `feat/demo/12` が、remote に push されている
      And 親の PR が開いている
      And remote の `feat/demo/11` に、`upper.txt` の別の変更が追加されている
      When エージェントが、子のブランチをスタックし直す
      Then スタックし直しが、コンフリクトで停止する
      And 停止までの結果として、ブランチの `feat/demo/12` と、スタックする先の `feat/demo/11` が返される
      And コンフリクトしたファイルとして、`upper.txt` が返される
      And コンフリクトを解消して続行するか、スタックし直しを中止するように案内される

    @component-integration @PW-MCP-COMMON-017-002
    Scenario: `after.png` の添付の後に `before.png` のアップロードが失敗すると、添付した画像として `after.png` を返す
      Given PR の本文に、手元の画像 `before.png` と `after.png` の参照がある
      And GitHub が、`before.png` のアップロードを拒否する
      When エージェントが、PR に 2 つの画像を添付する
      Then 画像の添付が失敗する
      And 添付した画像として、`after.png` だけが返される

    @component-integration @PW-MCP-COMMON-017-003
    Scenario: 画像を送信した後に GitHub がワークフローの起動を拒否すると、リポジトリに残った一時的なブランチの名前を返す
      Given PR の本文に、手元の画像 `screen.png` の参照がある
      And GitHub が、ワークフローの起動を権限の不足で拒否する
      When エージェントが、PR に `screen.png` を添付する
      Then 画像の添付が失敗する
      And リポジトリに残った一時的なブランチの名前が返される

  @PW-MCP-COMMON-018
  Rule: ツールは、成功すると、content の最初の text に結果の要約の 1 行を、structuredContent に結果の項目を返す

    @component-integration @PW-MCP-COMMON-018-001
    Scenario: プロジェクトの設定を取得すると、最初の text にボードの 1 行を返す
      Given プロジェクトの設定 `ghes.example.com_acme_board_acme` に、`acme/demo` だけが登録されている
      When エージェントが、プロジェクトの設定を取得する
      Then 最初の text に、`project: ghes.example.com_acme_board_acme (ghes.example.com, acme #1)` が表示される
      And 結果の項目として、ボードの番号の `1` が返される

    @system @PW-MCP-COMMON-018-002
    Scenario: プロジェクトの設定の一覧と作業の状態を取得すると、最初の text に見出しを返す
      Given リポジトリに、プロジェクトの設定ファイルが 2 つある
      When エージェントが、プロジェクトの設定の一覧と、作業の状態を 1 回ずつ取得する
      Then 一覧の最初の text に、見出し `=== Projects ===` が表示される
      And 結果の項目として、2 件のプロジェクトの設定が返される
      And 作業の状態の最初の text に、見出し `# Session status` が表示される

    @component-integration @PW-MCP-COMMON-018-003
    Scenario: プロジェクトの設定ファイルが存在しなくても、一覧の取得は成功する
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、プロジェクトの設定の一覧を取得する
      Then 一覧の最初の text に、見出し `=== Projects ===` が表示される
      And 結果の項目として、0 件のプロジェクトの設定が返される

  @PW-MCP-COMMON-019
  Rule: ツールは、content の最後の text に、structuredContent と同じ内容を含める

    @component-integration @PW-MCP-COMMON-019-001
    Scenario: 呼び出しが成功すると、最後の text に structuredContent と同じ内容を返す
      Given アクティブなプロジェクトがある
      When エージェントが、プロジェクトの設定の一覧を取得する
      Then 最後の text に、structuredContent と同じ内容が返される

    @component-integration @PW-MCP-COMMON-019-002
    Scenario: 呼び出しが失敗しても、最後の text に structuredContent と同じ内容を返す
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、プロジェクトの設定を取得する
      Then アクティブなプロジェクトが無いことを理由に、失敗する
      And 最後の text に、structuredContent と同じ内容が返される

  @PW-MCP-COMMON-020
  Rule: ツールは、処理を続行したが利用者へ通知する事項を、失敗として扱わず、warnings で返す

    @component-integration @PW-MCP-COMMON-020-001
    Scenario: 指定した host の `github.com` が設定ファイルの host と異なると、設定ファイルを更新し、host の違いを警告する
      Given アクティブなプロジェクトの設定ファイルの host が、`ghes.example.com` になっている
      When エージェントが、host に `github.com` を指定して、プロジェクトをアクティブにする
      Then 設定ファイルが更新される
      And 設定ファイルの host の `ghes.example.com` を使用すると警告される

    @system-integration @PW-MCP-COMMON-020-002
    Scenario: 開発ブランチの追跡参照が無いと、警告の 2 行目を空白 2 つで字下げして返す
      Given セッションのディレクトリが、開発ブランチを `main` に設定した `acme/demo` の clone になっている
      And clone に、開発ブランチの追跡参照 `origin/main` が無い
      When エージェントが、作業の状態を表示する
      Then 作業の状態に、base のブランチが表示されない
      And 警告の 1 行目に、`origin/main` の不足が表示される
      And 警告の 2 行目に、空白 2 つの字下げの後に、remote のブランチを確認する方法が表示される

  @PW-MCP-COMMON-021
  Rule: ツールは、作成・変更したファイルを、エージェントの作業ディレクトリに依存しない絶対パスで返す

    @component-integration @PW-MCP-COMMON-021-001
    Scenario: プロジェクトをアクティブにすると、作成した設定ファイルの絶対パスを返す
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、プロジェクトをアクティブにする
      Then 設定ファイルが作成される
      And 作成された設定ファイルの絶対パスが返される

  @PW-MCP-COMMON-022
  Rule: ツールは、reads の値を、公式の MCP の結果の structuredContent の形式でも text の形式でも、同じ結果として読み取る

    @component-integration @PW-MCP-COMMON-022-001
    Scenario: Issue の読み取りの結果を text の形式で指定しても、structuredContent の形式と同じ結果を返す
      Given `acme/demo` の開発ブランチが `main` に設定されている
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      When エージェントが、Issue の読み取りの結果を structuredContent の形式と text の形式で指定して、Issue のブランチを `main` から作成できるかを 1 回ずつ確認する
      Then 2 回の結果が一致する
      And 前提の Issue の PR のブランチ `feat/5` を、base に指定するように案内される
      And `stacked_on` に、前提の Issue が返される

    @component-integration @PW-MCP-COMMON-022-002
    Scenario: ボードの項目の読み取りの結果を text の形式で指定しても、同じ内容の設定ファイルを作成する
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、ボードの項目の読み取りの結果を structuredContent の形式と text の形式で指定して、プロジェクトを 1 回ずつアクティブにする
      Then 2 回とも、同じ内容の設定ファイルが作成される

  @PW-MCP-COMMON-023
  Rule: ツールは、reads に公式の MCP の読み取りの結果を指定されると、GitHub の API に接続せず、GitHub の情報を reads から読み取る

    @component-integration @PW-MCP-COMMON-023-001
    Scenario: GitHub に接続できない環境でも、Issue のブランチを作成できるかを確認する
      Given GitHub に接続できない
      And `acme/demo` の開発ブランチが `main` に設定されている
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、Issue のブランチを `main` から作成できるかを確認する
      Then 問題が無いと判定される

    @component-integration @PW-MCP-COMMON-023-002
    Scenario: GitHub に接続できない環境でも、プロジェクトの設定ファイルを作成する
      Given GitHub に接続できない
      And リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、プロジェクトをアクティブにする
      Then 設定ファイルが作成される

  @PW-MCP-COMMON-024
  Rule: ツールは、手元のリポジトリと GitHub のどちらも変更しないときだけ、readOnlyHint を true で返す

    @component-integration @PW-MCP-COMMON-024-001
    Scenario: 名前の動詞が読み取りのツールだけが、readOnlyHint を true で返す
      Given アクティブなプロジェクトがある
      When Claude Code が、ツールの一覧を取得する
      Then 名前の動詞が `list`・`show`・`get`・`check`・`judge`・`doctor`・`wait` のツールの readOnlyHint が、どれも true になる
      And ほかのツールの readOnlyHint が、どれも false になる

    @system-integration @PW-MCP-COMMON-024-002
    Scenario: 読み取りのツールを呼び出しても、リポジトリのファイルとブランチが変化しない
      Given セッションのディレクトリが、開発ブランチを `main` に設定した `acme/demo` の clone になっている
      When エージェントが、プロジェクトの設定の一覧・プロジェクトの設定・作業の状態を 1 回ずつ取得する
      Then リポジトリのファイルが、`.pecot` の下も含めて、変化しない
      And リポジトリのブランチが、変化しない

  @PW-MCP-COMMON-025
  Rule: ツールは、GitHub にも git の remote にも接続しないときだけ、openWorldHint を false で返す

    @component-integration @PW-MCP-COMMON-025-001
    Scenario: GitHub か git の remote に接続するツールは、openWorldHint を false で返さない
      Given アクティブなプロジェクトがある
      When Claude Code が、ツールの一覧を取得する
      Then `pr_check`・`pr_restack`・`pr_wait`・`session_show`・`session_finish` の openWorldHint が、false にならない
      And `app_create`・`pr_attachment_create`・`pr_attachment_render` の openWorldHint が、false にならない

    @component-integration @PW-MCP-COMMON-025-002
    Scenario: 手元のファイルと reads だけを読み取るツールは、openWorldHint を false で返す
      Given アクティブなプロジェクトがある
      When Claude Code が、ツールの一覧を取得する
      Then `branch_check`・`issue_check`・`issue_judge`・`project_check` の openWorldHint が false になる
      And `project_get`・`project_list`・`project_activate` の openWorldHint が false になる
      And `session_start`・`workflow_doctor`・`workflow_install` の openWorldHint が false になる

  @PW-MCP-COMMON-026
  Rule: ツールは、プロジェクトの設定ファイルを、project_activate の呼び出しでだけ作成・変更する

    @component-integration @PW-MCP-COMMON-026-001
    Scenario: ツールの一覧に、project_link・project_set・project_unset が含まれない
      Given アクティブなプロジェクトがある
      When Claude Code が、ツールの一覧を取得する
      Then ツールの一覧に `project_link`・`project_set`・`project_unset` が含まれない

    @system-integration @PW-MCP-COMMON-026-002
    Scenario: Issue の作業を開始しても、プロジェクトの設定ファイルが変化しない
      Given セッションのディレクトリが、開発ブランチを `main` に設定した `acme/demo` の clone になっている
      And ブランチ `feat/demo/7` がチェックアウトされている
      When エージェントが、Issue の作業を開始する
      Then Issue の作業が開始される
      And プロジェクトの設定ファイルが、変化しない

  @PW-MCP-COMMON-027
  Rule: ツールは、開発ブランチが設定ファイルに設定されていなくて判定できないと、推測で判定せず、設定ファイルの絶対パスと追加する項目 develop_branch を案内する

    @component-integration @PW-MCP-COMMON-027-001
    Scenario: base を決めずに Issue のブランチを確認すると、設定ファイルのパスと `develop_branch` を案内する
      Given `acme/demo` の設定に、開発ブランチが無い
      And `acme/demo` に、前提の無い開いた Issue がある
      When エージェントが、base を決めずに、Issue のブランチを作成できるかを確認する
      Then 設定ファイルの `acme/demo` の項目に、`develop_branch` を追加するように案内される
      And base を指定する方法も案内される

    @component-integration @PW-MCP-COMMON-027-002
    Scenario: 前提の Issue の PR が開いていても、設定ファイルのパスと `develop_branch` を案内する
      Given `acme/demo` の設定に、開発ブランチが無い
      And Issue の前提の Issue に、ブランチ `feat/5` から `main` への開いた PR がある
      When エージェントが、base を決めずに、Issue のブランチを作成できるかを確認する
      Then 設定ファイルの `acme/demo` の項目に、`develop_branch` を追加するように案内される
      And 前提の Issue の上にスタックできるかを判定できないことが返される

    @component-integration @PW-MCP-COMMON-027-003
    Scenario: PR を作成する前に内容の誤りを確認すると、設定ファイルのパスと `develop_branch` を案内する
      Given `acme/demo` の設定に、開発ブランチが無い
      When エージェントが、Issue のブランチ `feat/7` から PR を作成する前に、内容の誤りを確認する
      Then リポジトリの設定の不足を理由に、失敗する
      And 設定ファイルの `acme/demo` の項目に、`develop_branch` を追加するように案内される

  @PW-MCP-COMMON-028
  Rule: ツールは、GHE.com のリポジトリへの要求を、`https://api.<サブドメイン>.ghe.com` に送信する

    @system @PW-MCP-COMMON-028-001
    Scenario: GHE.com の PR の CI の完了を待つと、`https://api.octocorp.ghe.com` から PR の状態を読み取る
      Given GHE.com のリポジトリ `octocorp.ghe.com/acme/demo` に、CI が成功した PR がある
      When エージェントが、PR の CI の完了を待つ
      Then すべての要求が、`https://api.octocorp.ghe.com` に届く
      And CI の成功が返される

  @PW-MCP-COMMON-029
  Rule: ツールは、CI かワークフローの実行の完了を待つ間、GitHub の情報が変わらないと、GitHub の API のレート制限の残りを減らさない

    @system @PW-MCP-COMMON-029-001
    Scenario: CI が実行中のまま変わらない PR で CI の完了を待つと、2 回目の読み取りの後も、レート制限の残りは 1 回目の読み取りの後と同じになる
      Given GitHub に、CI が実行中の PR がある
      When エージェントが、PR の CI の完了を待つ
      Then 2 回目の読み取りの後のレート制限の残りが、1 回目の読み取りの後と同じになる
      And CI の完了の後に、CI の成功が返される

    @system @PW-MCP-COMMON-029-002
    Scenario: 画像を添付するワークフローが実行中のまま変わらないと、2 回目の読み取りの後も、レート制限の残りは 1 回目の読み取りの後と同じになる
      Given PR の本文に、手元の画像 `before.png` の参照がある
      And 画像を添付するワークフローが、読み取りの 2 回目まで実行中のまま変わらない
      When エージェントが、PR に `before.png` を添付する
      Then 2 回目の読み取りの後のレート制限の残りが、1 回目の読み取りの後と同じになる
      And 本文の `before.png` の参照が、アップロードされた画像の URL に変わる

    @system-integration @github @PW-MCP-COMMON-029-003
    Scenario: GitHub Actions の CI が実行中の PR で CI の完了を待つと、前の読み取りから変わらない情報の読み取りで、レート制限の残りを減らさない
      Given GitHub に、GitHub Actions の CI が 20 秒以上実行中になる PR がある
      When エージェントが、PR の CI の完了を待つ
      Then 前の読み取りから変わらない情報の読み取りで、レート制限の残りが減らない

  @PW-MCP-COMMON-030
  Rule: ツールは、もし GitHub の一時的なエラーか接続の失敗で要求が失敗したなら、同じ要求を最大 3 回再送する

    @system @PW-MCP-COMMON-030-001
    Scenario: GitHub がワークフローの実行の状態の取得に 502 のエラーを 1 回返すと、取得の要求を再送し、画像を添付する
      Given PR の本文に、手元の画像 `before.png` の参照がある
      And GitHub が、実行の状態の 1 回目の取得にだけ、502 のエラーを返す
      When エージェントが、PR に `before.png` を添付する
      Then 本文の `before.png` の参照が、アップロードされた画像の URL に変わる

    @system @PW-MCP-COMMON-030-002
    Scenario: GitHub が App の鍵の登録に 502 のエラーを 1 回返すと、登録の要求を再送し、`acme/a` に鍵を登録する
      Given 利用者が、GitHub の作成画面で、`acme/a` のワークフロー用の App を作成した
      And GitHub が、`acme/a` への App の秘密鍵の登録の 1 回目の要求だけを、502 のエラーで拒否する
      When `app_create` が、App の鍵を登録する
      Then `acme/a` に、App の鍵が登録される

  @PW-MCP-COMMON-031
  Rule: ツールは、もし GitHub が変更を完了した後に一時的なエラーを返したなら、同じ変更を重複させない

    @system @PW-MCP-COMMON-031-001
    Scenario: GitHub が画像を添付するワークフローを開始した後に 502 のエラーを返すと、ワークフローを 1 回だけ実行し、画像を添付する
      Given PR の本文に、手元の画像 `before.png` の参照がある
      And GitHub が、画像を添付するワークフローを開始した後に、502 のエラーを返す
      When エージェントが、PR に `before.png` を添付する
      Then 画像を添付するワークフローが、1 回だけ実行される
      And 本文の `before.png` の参照が、アップロードされた画像の URL に変わる

  @PW-MCP-COMMON-032
  Rule: ツールは、もしレート制限が原因で処理を停止したなら、処理を再開できる時刻を返す

    @system @PW-MCP-COMMON-032-001
    Scenario: GitHub がワークフローの実行の状態の取得に、解除の時刻が 2026-12-31T01:00:00Z のレート制限エラーを返すと、画像の添付を再開できる時刻として、その時刻を返す
      Given PR の本文に、手元の画像 `before.png` の参照がある
      And GitHub が、実行の状態の取得を、解除の時刻が 2026-12-31T01:00:00Z のレート制限エラーで拒否する
      When エージェントが、PR に `before.png` を添付する
      Then 処理を再開できる時刻として、2026-12-31T01:00:00Z が返される

  @PW-MCP-COMMON-033
  Rule: ツールは、リポジトリの名前の大文字と小文字を区別しない

    @component-integration @PW-MCP-COMMON-033-001
    Scenario: 設定ファイルに `acme/demo` を登録していると、`Acme/Demo` の Issue のブランチを作成できると判定する
      Given 設定ファイルに、開発ブランチが `main` の `acme/demo` が登録されている
      And `Acme/Demo` に、前提の無い開いた Issue がある
      When エージェントが、`Acme/Demo` のクローンで、`main` から Issue のブランチを作成できるかを確認する
      Then 問題が 1 件も返されない

    @component-integration @PW-MCP-COMMON-033-002
    Scenario: Epic を作成するリポジトリとして `Acme/Demo` をボード `#1` に登録していると、`acme/demo` の指定で `#1` の設定を返す
      Given ボード `#1` に、Epic を作成するリポジトリとして `Acme/Demo` が登録されている
      When エージェントが、`acme/demo` を指定して、プロジェクトの設定を取得する
      Then ボード `#1` の設定が返される

    @component-integration @PW-MCP-COMMON-033-003
    Scenario: Epic を作成するリポジトリとして `Acme/Roadmap` を登録していると、`acme/roadmap` への Epic の作成を警告しない
      Given ボード `#1` に、Epic を作成するリポジトリとして `Acme/Roadmap` が登録されている
      When エージェントが、`acme/roadmap` に作成する Epic の誤りの有無を、起票の前に確認する
      Then 誤りが無いと判定される
      And 警告が 1 件も返されない
