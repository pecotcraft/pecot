Feature: フックの共通ルール

  @PW-HOOK-COMMON-001
  Rule: どのフックも、対象のリポジトリを、入力の cwd、CLAUDE_PROJECT_DIR、カレントディレクトリの順序で決定する

    @system-integration @PW-HOOK-COMMON-001-001
    Scenario: 入力の cwd がリポジトリ `docs` のサブディレクトリだと、`docs` のルートを対象にする
      Given `app` と `docs` に、`.pecot` のディレクトリがある
      And フックの環境変数 `CLAUDE_PROJECT_DIR` が、`app` のルートになっている
      And フックの入力の cwd が、`docs` のサブディレクトリになっている
      When 利用者が、Claude Code のセッションを開始する
      Then `docs` のルートに、`.pecot/.gitignore` が作成される
      And `app` に、`.pecot/.gitignore` が作成されない

    @system-integration @PW-HOOK-COMMON-001-002
    Scenario: 入力の cwd が Git リポジトリでないと、`CLAUDE_PROJECT_DIR` のリポジトリを対象にする
      Given `app` に、`.pecot` のディレクトリがある
      And フックの環境変数 `CLAUDE_PROJECT_DIR` が、`app` のサブディレクトリになっている
      And フックの入力の cwd が、Git リポジトリの外のディレクトリになっている
      When 利用者が、Claude Code のセッションを開始する
      Then `app` のルートに、`.pecot/.gitignore` が作成される

    @system-integration @PW-HOOK-COMMON-001-003
    Scenario: 入力の cwd と `CLAUDE_PROJECT_DIR` が無いと、カレントディレクトリのリポジトリを対象にする
      Given `app` に、`.pecot` のディレクトリがある
      And フックの入力に、cwd が無い
      And フックの環境変数に、`CLAUDE_PROJECT_DIR` が無い
      And フックのカレントディレクトリが、`app` のサブディレクトリになっている
      When 利用者が、Claude Code のセッションを開始する
      Then `app` のルートに、`.pecot/.gitignore` が作成される

    @system-integration @PW-HOOK-COMMON-001-004
    Scenario: `CLAUDE_PROJECT_DIR` が無く、ほかのディレクトリも Git リポジトリでないと、ファイルを作成せずに、セッションを開始する
      Given フックの環境変数に、`CLAUDE_PROJECT_DIR` が無い
      And フックの入力の cwd が、Git リポジトリの外のディレクトリになっている
      And フックのカレントディレクトリが、Git リポジトリの外のディレクトリになっている
      And フックの入力の cwd とカレントディレクトリに、`.pecot` のディレクトリがある
      When 利用者が、Claude Code のセッションを開始する
      Then セッションが開始される
      And フックの入力の cwd とカレントディレクトリに、`.pecot/.gitignore` が作成されない

    @system-integration @PW-HOOK-COMMON-001-005
    Scenario: どのディレクトリも Git リポジトリでなく、直下にも Git リポジトリが無いと、`CLAUDE_PROJECT_DIR` のディレクトリに何も作成しない
      Given フックの入力の cwd が、Git リポジトリの外のディレクトリになっている
      And フックの環境変数 `CLAUDE_PROJECT_DIR` が、Git リポジトリの外のディレクトリになっている
      And フックのカレントディレクトリが、Git リポジトリの外のディレクトリになっている
      And フックの環境変数 `CLAUDE_PROJECT_DIR` のディレクトリに、`.pecot` のディレクトリがある
      When 利用者が、Claude Code のセッションを開始する
      Then フックの環境変数 `CLAUDE_PROJECT_DIR` のディレクトリに、`.pecot/.gitignore` が作成されない

    @system-integration @PW-HOOK-COMMON-001-006
    Scenario: 環境変数 `GIT_DIR` が別のリポジトリ `docs` を指していても、入力の cwd のリポジトリ `app` を対象にする
      Given フックの環境変数 `GIT_DIR` と `GIT_WORK_TREE` が、`docs` を指している
      And `app` と `docs` に、`.pecot` のディレクトリがある
      And フックの入力の cwd が、`app` のルートになっている
      When 利用者が、Claude Code のセッションを開始する
      Then `app` に、`.pecot/.gitignore` が作成される
      And `docs` に、`.pecot/.gitignore` が作成されない

    @system @PW-HOOK-COMMON-001-007
    Scenario: 入力の cwd のディレクトリが存在しないと、`CLAUDE_PROJECT_DIR` のリポジトリを対象にする
      Given `app` に、`.pecot` のディレクトリがある
      And フックの環境変数 `CLAUDE_PROJECT_DIR` が、`app` のルートになっている
      And フックの入力の cwd が、削除済みのディレクトリになっている
      When 利用者が、Claude Code のセッションを開始する
      Then `app` のルートに、`.pecot/.gitignore` が作成される

  @PW-HOOK-COMMON-002
  Rule: どのフックも、もし対象のリポジトリを決定できないなら、セッションを開始したディレクトリの直下のすべての Git リポジトリを対象にする

    @system-integration @PW-HOOK-COMMON-002-001
    Scenario: 直下に 2 つのリポジトリがあるディレクトリでセッションを開始すると、両方のリポジトリに `.pecot/.gitignore` を作成する
      Given Git リポジトリでないディレクトリ `/home/user` の直下に、リポジトリ `app` と `docs` がある
      And `app` と `docs` に、`.pecot` のディレクトリがある
      When 利用者が、`/home/user` で Claude Code のセッションを開始する
      Then `app` と `docs` に、`.pecot/.gitignore` が作成される

  @PW-HOOK-COMMON-003
  Rule: どのフックも、`hooks-config.json` に項目がある動作の有効と無効を、対象のリポジトリの設定で切り替える

    @system-integration @PW-HOOK-COMMON-003-001
    Scenario: `gh-pr-create-check` を無効にすると、`gh` での PR の作成を拒否しない
      Given リポジトリの `hooks-config.json` で、`gh-pr-create-check` が無効になっている
      When Claude が、`gh` で PR を作成する
      Then コマンドが拒否されない

    @system-integration @PW-HOOK-COMMON-003-002
    Scenario: 2 つのリポジトリの両方で `gh-pr-create-check` を無効にすると、親のディレクトリでの PR の作成を拒否しない
      Given Git リポジトリでないディレクトリ `/home/user` の直下に、リポジトリ `app` と `docs` がある
      And `app` の `hooks-config.json` で、`gh-pr-create-check` が無効になっている
      And `docs` の `hooks-config.json` で、`gh-pr-create-check` が無効になっている
      When Claude が、`gh` で PR を作成する
      Then コマンドが拒否されない

  @PW-HOOK-COMMON-004
  Rule: どのフックも、もし `hooks-config.json` から動作の設定を読み取れないなら、既定値で動作する

    @system-integration @PW-HOOK-COMMON-004-001
    Scenario: `hooks-config.json` が無いと、`gh` での PR の作成を拒否する
      Given リポジトリに、`hooks-config.json` が無い
      When Claude が、`gh` で PR を作成する
      Then コマンドが拒否される

    @system-integration @PW-HOOK-COMMON-004-002
    Scenario: `hooks-config.json` に `git-sync` の設定だけがあると、`gh` での PR の作成を拒否する
      Given リポジトリの `hooks-config.json` に、`git-sync` の設定だけがある
      When Claude が、`gh` で PR を作成する
      Then コマンドが拒否される

  @PW-HOOK-COMMON-005
  Rule: どのフックも、もし読み取った `hooks-config.json` の書式が誤っているなら、警告を標準エラーに出力する

    @system-integration @PW-HOOK-COMMON-005-001
    Scenario: `hooks-config.json` の末尾に余分なカンマがあると、読み取りの失敗の警告を出力し、既定値で動作する
      Given リポジトリの `hooks-config.json` で、`gh-pr-create-check` を無効にする設定の末尾に、余分なカンマがある
      When Claude が、`gh` で PR を作成する
      Then `hooks-config.json` を読み取れなかったことの警告が、標準エラーに出力される
      And コマンドが拒否される

  @PW-HOOK-COMMON-006
  Rule: どのフックも、もし git に設定された認証の情報で remote に接続できないなら、端末・askpass・Git Credential Manager での入力を要求せずに、失敗の理由を出力する

    @system-integration @PW-HOOK-COMMON-006-001
    Scenario: 環境変数 `GIT_ASKPASS` に、入力を要求するプログラムがあると、入力を要求せずに、セッションを開始する
      Given リポジトリの `hooks-config.json` で、`git-sync` が有効になっている
      And remote が、ユーザー名とパスワードを要求する
      And 環境変数 `GIT_ASKPASS` に、認証の情報の入力を要求するプログラムが設定されている
      And git に、認証の情報を取得するほかの方法が設定されていない
      When 利用者が、Claude Code のセッションを開始する
      Then 認証の情報の入力が、利用者に要求されない
      And remote に接続できなかった理由が出力される
      And セッションが開始される

    @component-integration @PW-HOOK-COMMON-006-002
    Scenario: Git Credential Manager に認証の情報が保存されていないと、認証の画面を表示せずに、セッションを開始する
      Given リポジトリの `hooks-config.json` で、`git-sync` が有効になっている
      And remote が、ユーザー名とパスワードを要求する
      And git に、認証の情報を取得する方法として Git Credential Manager が設定されている
      And Git Credential Manager に、remote の認証の情報が保存されていない
      When 利用者が、Claude Code のセッションを開始する
      Then Git Credential Manager の認証の画面が表示されない
      And remote に接続できなかった理由が出力される
      And セッションが開始される
