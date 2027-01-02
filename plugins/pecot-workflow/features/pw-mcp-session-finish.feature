Feature: session_finish

  マージされた PR のローカルのブランチと、作業の記録を削除するツールです。w-pr が、PR のマージを確認した後に使用します。

  @PW-MCP-SESSION_FINISH-001
  Rule: session_finish は、worktree の種類ごとのブランチをチェックアウトする

    @system-integration @PW-MCP-SESSION_FINISH-001-001
    Scenario: メインの worktree で片付けると、開発ブランチの `main` をチェックアウトする
      Given メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` をチェックアウトしている
      And プロジェクトの設定の開発ブランチが、`main` になっている
      When エージェントが、マージの後の片付けを実行する
      Then `main` がチェックアウトされる

    @system-integration @PW-MCP-SESSION_FINISH-001-002
    Scenario: Claude Code が作成した `bold-oak` の worktree で片付けると、`worktree-bold-oak` をチェックアウトする
      Given `.claude/worktrees/bold-oak` の worktree が、ブランチ `worktree-bold-oak` で作成されている
      And その worktree で、マージ済みの PR のブランチ `feat/demo/12` をチェックアウトしている
      When エージェントが、マージの後の片付けを実行する
      Then `worktree-bold-oak` がチェックアウトされる
      And 手元のブランチ `feat/demo/12` が削除される

    @system @PW-MCP-SESSION_FINISH-001-003
    Scenario: 開発ブランチの pull が失敗すると、`main` をチェックアウトした状態で、警告を返す
      Given メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` をチェックアウトしている
      And プロジェクトの設定の開発ブランチが、`main` になっている
      And remote に接続できない
      When エージェントが、マージの後の片付けを実行する
      Then `main` がチェックアウトされる
      And 開発ブランチの pull が失敗したと警告される
      And 手元のブランチ `feat/demo/12` が削除される

    @system @PW-MCP-SESSION_FINISH-001-004
    Scenario: 別の worktree が `feat/demo/12` を使用していると、`worktree-bold-oak` をチェックアウトした状態で、警告を返す
      Given `.claude/worktrees/bold-oak` の worktree が、ブランチ `worktree-bold-oak` で作成されている
      And 別の worktree で、マージ済みの PR のブランチ `feat/demo/12` をチェックアウトしている
      When エージェントが、マージの後の片付けを実行する
      Then `worktree-bold-oak` がチェックアウトされる
      And 手元のブランチ `feat/demo/12` が削除されない
      And 手元のブランチ `feat/demo/12` の削除が失敗したと警告される

    @system-integration @PW-MCP-SESSION_FINISH-001-005
    Scenario: remote に接続できないと、開発ブランチの pull の失敗を警告し、マージ済みのブランチを削除する
      Given メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` をチェックアウトしている
      And プロジェクトの設定の開発ブランチが、`main` になっている
      And remote に接続できない
      When エージェントが、マージの後の片付けを実行する
      Then `main` がチェックアウトされる
      And 開発ブランチの pull が失敗したと警告される
      And 手元のブランチ `feat/demo/12` が削除される

    @system-integration @PW-MCP-SESSION_FINISH-001-006
    Scenario: 別の worktree がマージ済みのブランチを使用していると、ブランチを削除せずに、警告を返す
      Given `.claude/worktrees/bold-oak` の worktree が、ブランチ `worktree-bold-oak` で作成されている
      And 別の worktree で、マージ済みの PR のブランチ `feat/demo/12` をチェックアウトしている
      When エージェントが、マージの後の片付けを実行する
      Then 手元のブランチ `feat/demo/12` が削除されない
      And 手元のブランチ `feat/demo/12` の削除が失敗したと警告される

    @system-integration @PW-MCP-SESSION_FINISH-001-007
    Scenario: `team+task` の worktree で片付けると、フォルダの名前の `+` を `/` に置き換えたブランチ `worktree-team/task` をチェックアウトする
      Given `.claude/worktrees/team+task` の worktree が、ブランチ `worktree-team/task` で作成されている
      And その worktree で、マージ済みの PR のブランチ `feat/demo/12` をチェックアウトしている
      When エージェントが、マージの後の片付けを実行する
      Then `worktree-team/task` がチェックアウトされる

    @system-integration @PW-MCP-SESSION_FINISH-001-008
    Scenario: `.claude/worktrees` の外の worktree で片付けると、ブランチを変更せずに、警告を返す
      Given `.claude/worktrees` の外の worktree で、マージ済みの PR のブランチ `feat/demo/12` をチェックアウトしている
      When エージェントが、マージの後の片付けを実行する
      Then チェックアウトしているブランチが、`feat/demo/12` から変化しない
      And 手元のブランチ `feat/demo/12` が削除されない
      And 戻る先のブランチを判定できないため、片付けを省略したと警告される

    @system-integration @PW-MCP-SESSION_FINISH-001-009
    Scenario: ブランチ `worktree-bold-oak` が無い `bold-oak` の worktree で片付けると、ブランチを変更せずに、警告を返す
      Given `.claude/worktrees/bold-oak` の worktree が、ブランチ `renamed` で作成されている
      And ブランチ `worktree-bold-oak` が無い
      And その worktree で、マージ済みの PR のブランチ `feat/demo/12` をチェックアウトしている
      When エージェントが、マージの後の片付けを実行する
      Then チェックアウトしているブランチが、`feat/demo/12` から変化しない
      And 戻る先のブランチを判定できないため、片付けを省略したと警告される
