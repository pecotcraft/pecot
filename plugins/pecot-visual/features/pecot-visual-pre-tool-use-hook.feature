Feature: pecot-visual-pre-tool-use-hook

  @req-pecot-visual-pre-tool-use-hook-001
  Rule: PreToolUse フックは、Claude に pecot-visual のスキルの実行を要求されると、`.pecotv` の下のドラフトを git の管理の対象から外す

    @system-integration @scenario-pecot-visual-pre-tool-use-hook-001
    Scenario: Claude が worktree で v-evidence を実行すると、エビデンスのドラフトが worktree の `git status` に表示されない
        Given 利用者が、リポジトリのルートで Claude Code を起動した
        And Claude が、同じリポジトリの worktree に移動した
        When Claude が、v-evidence のスキルを実行する
        Then v-evidence が作成したエビデンスのドラフトが、worktree の `git status` に表示されない
