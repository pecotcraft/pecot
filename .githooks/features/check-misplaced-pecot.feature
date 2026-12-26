Feature: check-misplaced-pecot

  @req-check-misplaced-pecot-001
  Rule: check-misplaced-pecot は、リポジトリのルート以外に `.pecot/` のディレクトリがあると、commit を中止する。Git が追跡していないディレクトリも対象にする。Claude Code が作成した worktree のルートの `.pecot/` は中止しない。`.git`・`node_modules`・`.pnpm-store`・`.venv` の中は確認しない

    @system-integration
    Scenario: プラグインの中に、追跡していない `.pecot/` があると、commit を中止する
      Given `plugins/pecot-tools/.pecot/work/` のディレクトリがある
      And Git が、そのディレクトリを追跡していない
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-misplaced-pecot.sh
        """
      Then commit が中止される
      And 「リポジトリルート以外に .pecot/ ディレクトリが残存しています」と、ディレクトリのパスが表示される

    @system-integration
    Scenario: worktree のルートに `.pecot/` があっても、commit を中止しない
      Given `.claude/worktrees/sample/.pecot/work/` のディレクトリがある
      When 開発者が、リポジトリのルートで `git commit` を実行する
        """
        .githooks/pre-commit/check-misplaced-pecot.sh
        """
      Then commit が作成される
