Feature: session-start-hook

  @req-session-start-hook-001
  Rule: SessionStart フックは、`git-sync` が有効なら、セッションが開始されると、対象のリポジトリで `git pull` を実行する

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
    Scenario: ステージした変更だけが存在するときも、git pull を実行しない
      Given リポジトリの hooks の設定で、`git-sync` が true に設定されている
      Given remote の `main` に新しいコミットがあり、git が追跡しているファイルに、ステージした変更だけがある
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

    @system-integration
    Scenario: 2 つのリポジトリをつないだスレッドで、片方の `git-sync` を true にすると、そのリポジトリだけを最新にする
      Given ディレクトリ `/home/user` は Git リポジトリでなく、直下にリポジトリ `app` と `docs` がある
      Given `app` の `.pecot/config/hooks-config.json` で、`git-sync` が true に設定されている
      Given `docs` に `.pecot/config/hooks-config.json` が無い
      Given `app` と `docs` の remote の `main` に、新しいコミットがある
      When Claude Code が `/home/user` でセッションを開始する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "/home/user"}
        """
      Then `app` の `main` の先頭が、remote の `main` の先頭のコミットになる
      Then `docs` の `main` の先頭のコミットが変化しない

    @system
    Scenario: 作業中のブランチ feat/demo/12 で起動すると、git pull を 1 回実行し、そのブランチ名を Claude Code に返す
      Given リポジトリの hooks の設定で、`git-sync` が true に設定されている
      Given ブランチ `feat/demo/12` をチェックアウトしていて、未コミットの変更が無い
      When Claude Code がセッションの開始で SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<リポジトリ>"}
        """
      Then `git pull` が 1 回実行される
      Then フックの出力の additionalContext が `synced the branch with the remote (branch: feat/demo/12)` を含む

    @system
    Scenario: ステージした変更だけがあると、git pull を実行しない
      Given リポジトリの hooks の設定で、`git-sync` が true に設定されている
      Given ステージした変更があり、ステージしていない変更は無い
      When Claude Code がセッションの開始で SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<リポジトリ>"}
        """
      Then `git pull` が実行されない
      Then フックの出力が `synced the branch with the remote` を含まない

  @req-session-start-hook-002
  Rule: SessionStart フックは、`session-start-common` が有効なら、`.pecot` の下のファイルのうち、プロジェクトとフックの設定だけを git の管理の対象にする

    @system-integration
    Scenario: `.pecot/config/hooks-config.json` を作成すると、git が無視しない
      Given Git リポジトリに `.pecot` のディレクトリがあり、`.pecot/.gitignore` が無い
      Given Claude Code がそのリポジトリでセッションを開始した
      When 利用者が `.pecot/config/hooks-config.json` を作成し、`git status` を実行する
        """
        git status --porcelain --untracked-files=all
        """
      Then `.pecot/config/hooks-config.json` が、追跡していないファイルとして表示される
      Then `.pecot/config/hooks-config.json.sample` が表示されない

    @system-integration
    Scenario: .pecot の下のファイルのうち、プロジェクトの設定の JSON は git が無視せず、ほかのファイルは無視する
      Given Git リポジトリに `.pecot` のディレクトリがあり、`.pecot/.gitignore` が無い
      When Claude Code がセッションの開始で SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<リポジトリ>"}
        """
      Then `.pecot/.gitignore` が作成される
      Then `.pecot/config/projects/x.json` は、git が無視しない
      Then `.pecot` の下の次のパスは、git が無視する
        """
        tmp/debug/plan-post-flow.log
        tmp/.session-start-common.lock
        state/x.json
        README.md
        CHANGELOG.md
        config/hooks-config.json.sample
        config/hosts.json
        config/.env
        config/projects/.active
        .gitignore
        work（別のディレクトリへのシンボリックリンク）
        """

    @system-integration
    Scenario: .pecot のディレクトリが存在しないと、.pecot を作成しない
      Given Git リポジトリに、`.pecot` のディレクトリが無い
      When Claude Code がセッションの開始で SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<リポジトリ>"}
        """
      Then リポジトリに `.pecot` のディレクトリが作成されない

    @system-integration
    Scenario: コンパクションの後の SessionStart でも、.pecot/.gitignore を作成する
      Given Git リポジトリに `.pecot` のディレクトリがあり、`.pecot/.gitignore` が無い
      When Claude Code が入力の source を `compact` にして SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "compact", "cwd": "<リポジトリ>"}
        """
      Then `.pecot/.gitignore` が作成される

    @system-integration
    Scenario: git が追跡していない .pecot/.gitignore は、上書きする
      Given Git リポジトリに、内容が `state/` と `/.gitignore` の 2 行の、git が追跡していない `.pecot/.gitignore` がある
      When Claude Code がセッションの開始で SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<リポジトリ>"}
        """
      Then `.pecot/.gitignore` に `state/` と `/.gitignore` の行が無く、`!/config/` の行がある

    @system-integration
    Scenario: git が追跡している .pecot/.gitignore は、変更しない
      Given Git リポジトリに、内容が `stale` の 1 行で、git が追跡している `.pecot/.gitignore` がある
      When Claude Code がセッションの開始で SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<リポジトリ>"}
        """
      Then `.pecot/.gitignore` の内容が `stale` の 1 行のままになる
      Then `git status` が変更を表示しない

    @system
    Scenario: コンパクションの後の SessionStart でも、git が追跡している .pecot/.gitignore は、変更しない
      Given Git リポジトリに、内容が `stale` の 1 行で、git が追跡している `.pecot/.gitignore` がある
      When Claude Code が入力の source を `compact` にして SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "compact", "cwd": "<リポジトリ>"}
        """
      Then `.pecot/.gitignore` の内容が `stale` の 1 行のままになる
