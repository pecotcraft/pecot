Feature: check-misplaced-pecot

  @req-check-misplaced-pecot-001
  Rule: check-misplaced-pecot は、リポジトリのルート以外に `.pecot/` のディレクトリがあると、commit を中止する。Git が追跡していないディレクトリも対象にする。Claude Code が作成した worktree のルートの `.pecot/` は中止しない。`.git`・`node_modules`・`.pnpm-store`・`.venv` の中は確認しない

    @system-integration @scenario-check-misplaced-pecot-001
    Scenario: pecot-tools のディレクトリに、Git が追跡していない `.pecot/` があると、commit を中止する
      Given pecot-tools のディレクトリに、`.pecot/` がある
      And Git が、その `.pecot/` を追跡していない
      When 開発者が commit する
      Then commit が中止される
      And 「リポジトリルート以外に .pecot/ ディレクトリが残存しています」が表示される
      And その `.pecot/` のパスが表示される

    @system-integration @scenario-check-misplaced-pecot-002
    Scenario: Claude Code が作成した worktree のルートに `.pecot/` があると、commit を中止しない
      Given Claude Code が作成した worktree のルートに、`.pecot/` がある
      When 開発者が、リポジトリのルートで commit する
      Then commit が作成される
