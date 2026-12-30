Feature: pecot-visual-pre-tool-use-hook

  @req-pecot-visual-pre-tool-use-hook-001
  Rule: PreToolUse フックは、Claude に pecot-visual のスキルの実行を要求されると、`.pecotv` の下のドラフトを git の管理の対象から外す

    @system-integration
    Scenario: Claude が worktree で v-evidence を実行すると、エビデンスのドラフトが worktree の `git status` に表示されない
      Given 利用者がリポジトリのルートで Claude Code を起動した
      And Claude が、同じリポジトリの worktree に移動した
      When Claude が `pecot-v:v-evidence` のスキルを実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Skill", "tool_input": {"skill": "pecot-v:v-evidence"}, "cwd": "<worktree>"}
        """
      Then v-evidence が作成したドラフトの `.pecotv/work/evidence/login.xlsx` が、worktree の `git status` に表示されない
