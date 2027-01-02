Feature: pecot-visual-pre-tool-use-hook

  @PV-HOOK-PRE_TOOL_USE-001
  Rule: PreToolUse フックは、Claude に pecot-visual のスキルの実行を要求されると、`.pecotv` の下のドラフトを git の管理の対象から外す

    @system-integration @PV-HOOK-PRE_TOOL_USE-001-001
    Scenario: Claude が worktree で v-evidence を実行すると、エビデンスのドラフトが worktree の `git status` に表示されない
        Given 利用者が、リポジトリのルートで Claude Code を起動した
        And Claude が、同じリポジトリの worktree に移動した
        When Claude が、v-evidence のスキルを実行する
        Then v-evidence が作成したエビデンスのドラフトが、worktree の `git status` に表示されない

  @PV-HOOK-PRE_TOOL_USE-002
  Rule: PreToolUse フックは、`.pecotv/.gitignore` を作成する対象のリポジトリを、Claude の作業ディレクトリ、セッションを開始したディレクトリの順序で決定する

    @system @PV-HOOK-PRE_TOOL_USE-002-001
    Scenario: Claude が Git リポジトリの外で v-drawio を実行すると、セッションを開始したリポジトリに `.pecotv/.gitignore` を作成する
        Given 利用者が、リポジトリのサブディレクトリで Claude Code を起動した
        And Claude が、Git リポジトリの外のディレクトリに移動した
        When Claude が、v-drawio のスキルを実行する
        Then リポジトリのルートに `.pecotv/.gitignore` が作成される

  @PV-HOOK-PRE_TOOL_USE-003
  Rule: PreToolUse フックは、もし `.pecotv/.gitignore` の作成先を決定できないなら、セッションを開始したディレクトリの直下のすべてのリポジトリを対象にする

  @PV-HOOK-PRE_TOOL_USE-004
  Rule: PreToolUse フックは、git が `.pecotv/.gitignore` を追跡している間、内容を変更しない
