Feature: データ

  @req-pecot-workflow-data-001
  Rule: SessionStart のフックは、プロジェクトの設定ファイルだけを git の管理の対象にする .pecot/.gitignore を作成する

    @system-integration
    Scenario: .pecot の下のファイルのうち、config/projects の JSON だけが git の管理の対象になる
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
        config/hooks-config.json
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
