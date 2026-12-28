Feature: pre-tool-use-hook

  @req-pre-tool-use-hook-001
  Rule: PreToolUse フックは、gh の検査が有効なら、gh での PR・Issue の作成か PR のスタックの変更を要求されると、拒否する

    @component-integration
    Scenario: 別名の `gh pr new` を実行すると、拒否する
      Given pecot-workflow のプラグインが有効になっている
      When Claude が `gh pr new --fill` を実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "gh pr new --fill"}, "cwd": "<リポジトリ>"}
        """
      Then コマンドが実行されずに拒否される

    @component-integration
    Scenario: リポジトリの指定を含む `gh -R owner/repo issue create` を実行すると、拒否する
      Given pecot-workflow のプラグインが有効になっている
      When Claude が `gh -R owner/repo issue create --title x` を実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "gh -R owner/repo issue create --title x"}, "cwd": "<リポジトリ>"}
        """
      Then コマンドが実行されずに拒否される

    @component-integration
    Scenario: `gh pr create --help` を実行すると、拒否しない
      Given pecot-workflow のプラグインが有効になっている
      When Claude が `gh pr create --help` を実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "gh pr create --help"}, "cwd": "<リポジトリ>"}
        """
      Then コマンドが拒否されない

    @component-integration
    Scenario: 引用符の中に `|gh stack|` がある grep を実行すると、拒否しない
      Given pecot-workflow のプラグインが有効になっている
      When Claude が `grep -rnE "gh pr|gh stack|gh issue" docs` を実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "grep -rnE \"gh pr|gh stack|gh issue\" docs"}, "cwd": "<リポジトリ>"}
        """
      Then コマンドが拒否されない

  @req-pre-tool-use-hook-002
  Rule: PreToolUse フックは、コマンドの実行を拒否すると、代わりに使用するスキルを Claude に案内する

    @component-integration
    Scenario: gh pr create を止めたときの案内が、手順の場所として w-pr スキルを示す
      Given pecot-w のフックが有効になっている
      When エージェントが次のコマンドを実行しようとする
        """
        gh pr create
        """
      Then 止めた案内が、手順の場所として `/pecot-w:w-pr` を示す

    @component-integration
    Scenario: gh issue create を止めたときの案内が、手順の場所として起票のスキルを示す
      Given pecot-w のフックが有効になっている
      When エージェントが次のコマンドを実行しようとする
        """
        gh issue create
        """
      Then 止めた案内が、手順の場所として `/pecot-w:w-ready` だけを示す

    @component-integration
    Scenario: gh stack を止めたときの案内が、スタックした PR を作る手順の場所として w-pr スキルを示す
      Given pecot-w のフックが有効になっている
      When エージェントが次のコマンドを実行しようとする
        """
        gh stack submit
        """
      Then 止めた案内が、スタックした PR を作る手順の場所として `/pecot-w:w-pr` を示す

  @req-pre-tool-use-hook-003
  Rule: PreToolUse フックは、`reviewer-clone-allow` が有効なら、計画のレビュー用の git clone を利用者の確認無しで許可する

    @system-integration
    Scenario: 2 つのリポジトリをつないだスレッドで、clone の保存先が片方のリポジトリの `.pecot/work/123/reviewer/` だと、許可する
      Given ディレクトリ `/home/user` は Git リポジトリでなく、直下にリポジトリ `app` と `docs` がある
      Given Claude Code が `/home/user` で開始されている
      When Claude が `/home/user/app/.pecot/work/123/reviewer/gherkin` を保存先にして `git clone` を実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "git clone --depth 1 https://github.com/cucumber/gherkin.git /home/user/app/.pecot/work/123/reviewer/gherkin"}, "cwd": "/home/user"}
        """
      Then 利用者への確認が表示されずに、コマンドが実行される

  @req-pre-tool-use-hook-004
  Rule: PreToolUse フックは、`tmp-path-warner` が有効なら、`/tmp/` への成果物の保存を要求されると、`.pecot/work/` への保存を案内する

    @component-integration
    Scenario: Claude Code の一時フォルダのパスを含むコマンドを実行すると、保存先を案内しない
      Given セッションの一時フォルダのパスが `/tmp/claude-0/app/s1/scratchpad` になっている
      When Claude が `cp a.txt /tmp/claude-0/app/s1/scratchpad/a.txt` を実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Bash", "tool_input": {"command": "cp a.txt /tmp/claude-0/app/s1/scratchpad/a.txt"}, "cwd": "<リポジトリ>", "scratchpad_dir": "<セッションの一時フォルダ>"}
        """
      Then `.pecot/work/` の案内が Claude に表示されない

  @req-pre-tool-use-hook-005
  Rule: PreToolUse フックは、Claude に pecot-workflow のスキルの実行を要求されると、対象のリポジトリに `.pecot` を作成する

    @system-integration
    Scenario: 2 つのリポジトリをつないだスレッドで Claude が w-ready を実行すると、両方のリポジトリに作成する
      Given ディレクトリ `/home/user` は Git リポジトリでなく、直下にリポジトリ `app` と `docs` がある
      Given どちらのリポジトリにも `.pecot` のディレクトリが無い
      When Claude が `/home/user` で `pecot-w:w-ready` のスキルを実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Skill", "tool_input": {"skill": "pecot-w:w-ready"}, "cwd": "/home/user"}
        """
      Then `app` と `docs` に、`.pecot/.gitignore` が作成される
