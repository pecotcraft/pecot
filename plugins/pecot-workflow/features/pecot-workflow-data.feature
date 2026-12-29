Feature: データ

  @req-pecot-workflow-data-002
  Rule: どのフックも、`hooks-config.json` に項目がある動作の有効と無効を、対象のリポジトリの設定で切り替える

    @system-integration
    Scenario: `gh-pr-create-check` を false にすると、`gh pr create` を拒否しない
      Given `.pecot/config/hooks-config.json` で、`gh-pr-create-check` が false に設定されている
      When Claude が `gh pr create --fill` を実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "gh pr create --fill"}, "cwd": "<リポジトリ>"}
        """
      Then コマンドが拒否されない

    @system-integration
    Scenario: 2 つのリポジトリの両方で `gh-pr-create-check` を false にすると、親のディレクトリでの `gh pr create` を拒否しない
      Given ディレクトリ `/home/user` は Git リポジトリでなく、直下にリポジトリ `app` と `docs` がある
      Given `app` と `docs` の `.pecot/config/hooks-config.json` で、`gh-pr-create-check` が false に設定されている
      When Claude が `/home/user` で `gh pr create --fill` を実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "gh pr create --fill"}, "cwd": "/home/user"}
        """
      Then コマンドが拒否されない

  @req-pecot-workflow-data-003
  Rule: どのフックも、もし `hooks-config.json` から動作の設定を読み取れないなら、既定値で動作する

    @system-integration
    Scenario: `hooks-config.json` が無いと、`gh pr create` を拒否する
      Given Git リポジトリに `.pecot/config/hooks-config.json` が無い
      When Claude が `gh pr create --fill` を実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "gh pr create --fill"}, "cwd": "<リポジトリ>"}
        """
      Then コマンドが実行されずに拒否される

    @system-integration
    Scenario: `hooks-config.json` に `git-sync` だけを記載すると、`gh pr create` を拒否する
      Given `.pecot/config/hooks-config.json` に `{"git-sync": true}` と記載されている
      When Claude が `gh pr create --fill` を実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "gh pr create --fill"}, "cwd": "<リポジトリ>"}
        """
      Then コマンドが実行されずに拒否される

  @req-pecot-workflow-data-004
  Rule: どのフックも、もし読み取った `hooks-config.json` の書式が誤っているなら、警告を標準エラーに出力する

    @system-integration
    Scenario: 末尾に余分なカンマがあると、読み取りの失敗の警告を出力し、既定値で動作する
      Given `.pecot/config/hooks-config.json` に `{"gh-pr-create-check": false,}` と記載されている
      When Claude が `gh pr create --fill` を実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "gh pr create --fill"}, "cwd": "<リポジトリ>"}
        """
      Then 標準エラーに `failed to parse hooks-config.json` が出力される
      Then コマンドが実行されずに拒否される
