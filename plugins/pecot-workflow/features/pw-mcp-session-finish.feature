Feature: session_finish

  マージされた PR の手元のブランチと作業の記録を削除し、次の作業を開始するブランチに切り替えるツールです。w-pr が、PR のマージを確認した後に使用します。

  @PW-MCP-SESSION_FINISH-001
  Rule: session_finish は、マージされた PR のブランチがチェックアウトされている間、実行されると、次の作業を開始するブランチをチェックアウトする

    @system-integration @PW-MCP-SESSION_FINISH-001-001
    Scenario: メインの worktree で片付けると、開発ブランチの `main` をチェックアウトする
      Given プロジェクトの設定の開発ブランチが、`main` になっている
      And メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then `main` がチェックアウトされる

    @system-integration @PW-MCP-SESSION_FINISH-001-002
    Scenario: Claude Code が作成した `bold-oak` の worktree で片付けると、`worktree-bold-oak` をチェックアウトする
      Given `.claude/worktrees/bold-oak` の worktree が、ブランチ `worktree-bold-oak` で作成されている
      And その worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then `worktree-bold-oak` がチェックアウトされる

    @system-integration @PW-MCP-SESSION_FINISH-001-007
    Scenario: `team+task` の worktree で片付けると、フォルダの名前の `+` を `/` に置き換えたブランチ `worktree-team/task` をチェックアウトする
      Given `.claude/worktrees/team+task` の worktree が、ブランチ `worktree-team/task` で作成されている
      And その worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then `worktree-team/task` がチェックアウトされる

    @system-integration @PW-MCP-SESSION_FINISH-001-010
    Scenario: 開発ブランチが `main` の設定と `develop` の設定がある `acme/demo` で、`develop` の設定を指定すると、`develop` をチェックアウトする
      Given `acme/demo` が、開発ブランチが `main` の設定と、開発ブランチが `develop` の設定に登録されている
      And メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、開発ブランチが `develop` の設定を指定して、マージの後の片付けを実行する
      Then `develop` がチェックアウトされる

  @PW-MCP-SESSION_FINISH-002
  Rule: session_finish は、次の作業を開始するブランチをチェックアウトすると、remote の開発ブランチの最新の変更を取り込む

    @system-integration @PW-MCP-SESSION_FINISH-002-001
    Scenario: メインの worktree で片付けると、マージされた PR の変更が手元の `main` に反映される
      Given プロジェクトの設定の開発ブランチが、`main` になっている
      And メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      And 手元の `main` に、PR の変更が含まれていない
      When エージェントが、マージの後の片付けを実行する
      Then 手元の `main` が、remote の `main` と同じ commit になる

    @system-integration @PW-MCP-SESSION_FINISH-002-002
    Scenario: `bold-oak` の worktree で片付けると、マージされた PR の変更が `worktree-bold-oak` に反映される
      Given プロジェクトの設定の開発ブランチが、`main` になっている
      And `.claude/worktrees/bold-oak` の worktree が、ブランチ `worktree-bold-oak` で作成されている
      And その worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then `worktree-bold-oak` が、remote の `main` と同じ commit になる

    @system-integration @PW-MCP-SESSION_FINISH-002-003
    Scenario: 利用者が `main` をチェックアウトした後に片付けても、マージされた PR の変更が手元の `main` に反映される
      Given プロジェクトの設定の開発ブランチが、`main` になっている
      And メインの worktree で、`main` がチェックアウトされている
      And 手元の `main` に、PR の変更が含まれていない
      When エージェントが、マージの後の片付けを実行する
      Then 手元の `main` が、remote の `main` と同じ commit になる

  @PW-MCP-SESSION_FINISH-003
  Rule: session_finish は、実行されると、マージされた PR の手元のブランチを削除する

    @system-integration @PW-MCP-SESSION_FINISH-003-001
    Scenario: PR が squash でマージされていると、手元の `feat/demo/12` を削除する
      Given ブランチ `feat/demo/12` の PR が、squash で `main` にマージされている
      And メインの worktree で、`feat/demo/12` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then 手元のブランチ `feat/demo/12` が削除される
      And 削除したブランチとして、`feat/demo/12` が表示される

    @system-integration @PW-MCP-SESSION_FINISH-003-002
    Scenario: remote に接続できなくても、手元の `feat/demo/12` を削除する
      Given メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      And 手元の `feat/demo/12` が、マージされた PR と同じ commit になっている
      And remote に接続できない
      When エージェントが、マージの後の片付けを実行する
      Then 手元のブランチ `feat/demo/12` が削除される
      And 開発ブランチの最新の変更を取り込めなかったことが、警告として表示される

    @system-integration @PW-MCP-SESSION_FINISH-003-003
    Scenario: 別の環境で追加された commit が PR に含まれていると、手元の `feat/demo/12` を削除する
      Given 手元の `feat/demo/12` を push した後に、別の環境から `feat/demo/12` に commit が追加されている
      And 追加された commit が、手元に取得されていない
      And `feat/demo/12` の PR がマージされている
      When エージェントが、マージの後の片付けを実行する
      Then 手元のブランチ `feat/demo/12` が削除される

    @component-integration @PW-MCP-SESSION_FINISH-003-004
    Scenario: 片付けを 2 回実行すると、2 回目は警告を表示せずに終了する
      Given マージ済みの PR のブランチ `feat/demo/12` が、手元から削除されている
      And メインの worktree で、開発ブランチの `main` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then 片付けが成功する
      And 警告は表示されない

    @system @PW-MCP-SESSION_FINISH-003-005
    Scenario: remote のリポジトリを読み取れないと、手元の `feat/demo/12` を削除し、git が出力したエラーの内容を表示する
      Given プロジェクトの設定の開発ブランチが、`main` になっている
      And メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      And remote に接続できない
      When エージェントが、マージの後の片付けを実行する
      Then `main` がチェックアウトされる
      And 手元のブランチ `feat/demo/12` が削除される
      And 開発ブランチの最新の変更を取り込めなかったことが、警告として表示される
      And git が出力したエラーの「Could not read from remote repository」が、警告に表示される

  @PW-MCP-SESSION_FINISH-004
  Rule: session_finish は、マージされた PR の手元のブランチが無くなると、その PR の Issue の作業の記録を削除する

    @component-integration @PW-MCP-SESSION_FINISH-004-001
    Scenario: `feat/demo/12` の片付けの後に作業の状態を表示すると、前提の Issue を表示しない
      Given ブランチ `feat/demo/12` の作業が、前提の Issue のブランチ `feat/demo/11` から開始されている
      And `feat/demo/12` の PR がマージされている
      When エージェントが、マージの後の片付けを実行する
      And エージェントが、作業の状態を表示する
      Then 作業中の Issue は表示されない
      And 前提の Issue は表示されない

    @component-integration @PW-MCP-SESSION_FINISH-004-002
    Scenario: 利用者が `feat/demo/12` を先に削除していても、Issue 12 の作業の記録を削除する
      Given メインの worktree で、Issue 12 の作業が `feat/demo/12` で開始されている
      And `feat/demo/12` の PR がマージされている
      And 利用者が `main` をチェックアウトし、手元の `feat/demo/12` を削除した
      When エージェントが、マージの後の片付けを実行する
      And エージェントが、作業の状態を表示する
      Then 作業中の Issue は表示されない

  @PW-MCP-SESSION_FINISH-005
  Rule: session_finish は、もしマージされた PR に無い変更が手元にあるなら、変更を失わずに、その内容を警告で示す

    @system-integration @PW-MCP-SESSION_FINISH-005-001
    Scenario: マージの後の「誤字を修正する」の commit を push していないと、ブランチを削除せずに、「誤字を修正する」を示す
      Given ブランチ `feat/demo/12` の PR がマージされている
      And マージの後に、手元の `feat/demo/12` に「誤字を修正する」が commit されている
      And 「誤字を修正する」が、remote に push されていない
      When エージェントが、マージの後の片付けを実行する
      Then 手元のブランチ `feat/demo/12` が削除されない
      And チェックアウトしているブランチが、`feat/demo/12` から変化しない
      And 「誤字を修正する」が PR に含まれていないことが、警告として表示される

    @system-integration @PW-MCP-SESSION_FINISH-005-002
    Scenario: `README.md` に commit していない変更があると、ブランチを切り替えずに、`README.md` を示す
      Given メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      And `README.md` に、commit していない変更がある
      When エージェントが、マージの後の片付けを実行する
      Then チェックアウトしているブランチが、`feat/demo/12` から変化しない
      And commit していない `README.md` の変更が、警告として表示される

    @system-integration @PW-MCP-SESSION_FINISH-005-003
    Scenario: git が無視する手元の `.env` と同じ名前のファイルが `main` に追加されていると、`.env` を上書きせずに、`.env` を示す
      Given メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      And 手元に、git が無視する `.env` がある
      And 手元の `main` に、`.env` が含まれていない
      And remote の `main` に、内容の異なる `.env` が追加されている
      When エージェントが、マージの後の片付けを実行する
      Then `main` がチェックアウトされる
      And 手元の `.env` の内容が変化しない
      And 手元のブランチ `feat/demo/12` が削除される
      And `.env` が上書きされるため、`main` の最新の変更を取り込めないことが、警告として表示される

  @PW-MCP-SESSION_FINISH-006
  Rule: session_finish は、もし PR がマージされていないなら、何も変更せずに、失敗の理由を返す

    @component-integration @PW-MCP-SESSION_FINISH-006-001
    Scenario: レビュー中の PR を片付けると、マージされていないことを理由に失敗する
      Given メインの worktree で、レビュー中の PR のブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then PR がマージされていないことを理由に、失敗する
      And チェックアウトしているブランチが、`feat/demo/12` から変化しない

    @component-integration @PW-MCP-SESSION_FINISH-006-002
    Scenario: マージせずに閉じた PR を片付けると、手元のブランチを削除せずに失敗する
      Given メインの worktree で、マージせずに閉じた PR のブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then PR がマージされていないことを理由に、失敗する
      And 手元のブランチ `feat/demo/12` が削除されない

  @PW-MCP-SESSION_FINISH-007
  Rule: session_finish は、ほかの作業の間、実行されると、その作業のチェックアウト・変更・記録を維持する

    @component-integration @PW-MCP-SESSION_FINISH-007-001
    Scenario: 同じ worktree で次の Issue 30 の作業を開始していると、`feat/demo/30` をチェックアウトしたまま、`feat/demo/12` を削除する
      Given ブランチ `feat/demo/12` の PR がマージされている
      And 同じ worktree で、Issue 30 の作業が `feat/demo/30` で開始されている
      When エージェントが、`feat/demo/12` の PR のマージの後の片付けを実行する
      Then チェックアウトしているブランチが、`feat/demo/30` から変化しない
      And 作業の状態に、作業中の Issue として、Issue 30 が表示される
      And 手元のブランチ `feat/demo/12` が削除される

    @component-integration @PW-MCP-SESSION_FINISH-007-002
    Scenario: Issue 30 の作業に commit していない変更があると、変更を維持する
      Given ブランチ `feat/demo/12` の PR がマージされている
      And 同じ worktree で、Issue 30 の作業が `feat/demo/30` で開始されている
      And `README.md` に、Issue 30 の commit していない変更がある
      When エージェントが、`feat/demo/12` の PR のマージの後の片付けを実行する
      Then チェックアウトしているブランチが、`feat/demo/30` から変化しない
      And `README.md` の変更が維持される

    @component-integration @PW-MCP-SESSION_FINISH-007-003
    Scenario: ブランチを使用せずに「試作を追加する」を commit していると、「試作を追加する」の commit をチェックアウトしたままにする
      Given ブランチ `feat/demo/12` の PR がマージされている
      And メインの worktree で、どのブランチもチェックアウトせずに「試作を追加する」が commit されている
      When エージェントが、`feat/demo/12` の PR のマージの後の片付けを実行する
      Then チェックアウトしている commit が、「試作を追加する」から変化しない

  @PW-MCP-SESSION_FINISH-008
  Rule: session_finish は、もしマージされた PR のブランチが開発ブランチかリリースブランチなら、そのブランチを削除しない

    @system-integration @PW-MCP-SESSION_FINISH-008-001
    Scenario: リリースブランチの `main` から `develop` への PR を片付けると、手元の `main` を削除しない
      Given 開発ブランチが `develop`、リリースブランチが `main` に設定されている
      And `main` から `develop` への PR がマージされている
      And メインの worktree で、`main` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then `develop` がチェックアウトされる
      And 手元のブランチ `main` が削除されない

    @component-integration @PW-MCP-SESSION_FINISH-008-002
    Scenario: `bold-oak` の worktree で `develop` から `main` への PR を片付けると、手元の `develop` を削除しない
      Given 開発ブランチが `develop`、リリースブランチが `main` に設定されている
      And `develop` から `main` への PR がマージされている
      And `.claude/worktrees/bold-oak` の worktree で、`worktree-bold-oak` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then 手元のブランチ `develop` が削除されない

  @PW-MCP-SESSION_FINISH-009
  Rule: session_finish は、もし片付けを完了できないなら、完了できない理由を警告で返す

    @system-integration @PW-MCP-SESSION_FINISH-009-001
    Scenario: 別の worktree が `main` を使用していると、`main` を使用している worktree の場所を表示する
      Given 開発ブランチの `main` が、別の worktree でチェックアウトされている
      And メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then チェックアウトしているブランチが、`feat/demo/12` から変化しない
      And 手元のブランチ `feat/demo/12` が削除されない
      And `main` を使用している worktree の場所が、警告に表示される

    @system-integration @PW-MCP-SESSION_FINISH-009-002
    Scenario: 別の worktree が `feat/demo/12` を使用していると、`feat/demo/12` を使用している worktree の場所を表示する
      Given `.claude/worktrees/bold-oak` の worktree で、`worktree-bold-oak` がチェックアウトされている
      And マージ済みの PR のブランチ `feat/demo/12` が、別の worktree でチェックアウトされている
      When エージェントが、`bold-oak` の worktree で、マージの後の片付けを実行する
      Then 手元のブランチ `feat/demo/12` が削除されない
      And `feat/demo/12` を使用している worktree の場所が、警告に表示される

    @system-integration @PW-MCP-SESSION_FINISH-009-003
    Scenario: 手元の `main` に、remote に無い commit があると、最新の変更を取り込めない理由を表示する
      Given 手元の開発ブランチの `main` に、remote に無い commit がある
      And メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then `main` がチェックアウトされる
      And 手元の `main` の commit が変化しない
      And 手元のブランチ `feat/demo/12` が削除される
      And 手元の `main` と remote の `main` が分岐していることが、警告に表示される

    @system-integration @PW-MCP-SESSION_FINISH-009-004
    Scenario: `.claude/worktrees` の外の worktree で片付けると、ブランチを変更せずに、次の作業を開始するブランチを判定できないことを表示する
      Given `.claude/worktrees` の外の worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then チェックアウトしているブランチが、`feat/demo/12` から変化しない
      And 次の作業を開始するブランチを判定できないことが、警告として表示される

    @system-integration @PW-MCP-SESSION_FINISH-009-005
    Scenario: ブランチ `worktree-bold-oak` が無い `bold-oak` の worktree で片付けると、ブランチを変更せずに、次の作業を開始するブランチを判定できないことを表示する
      Given `.claude/worktrees/bold-oak` の worktree が、ブランチ `renamed` で作成されている
      And その worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then チェックアウトしているブランチが、`feat/demo/12` から変化しない
      And 次の作業を開始するブランチを判定できないことが、警告として表示される

    @system-integration @PW-MCP-SESSION_FINISH-009-006
    Scenario: PR の commit を取得できず、PR に無い変更の有無を確認できないと、ブランチを削除しない
      Given 手元の `feat/demo/12` を push した後に、別の環境から `feat/demo/12` に commit が追加されている
      And 追加された commit が、手元に取得されていない
      And `feat/demo/12` の PR がマージされている
      And remote に接続できない
      When エージェントが、マージの後の片付けを実行する
      Then 手元のブランチ `feat/demo/12` が削除されない
      And PR に含まれない変更の有無を確認できないことが、警告として表示される

    @system-integration @PW-MCP-SESSION_FINISH-009-007
    Scenario: `feat/demo/13` の PR の commit を取得できないと、スタックし直しが必要かを判定できないことを表示する
      Given `feat/demo/12` の PR がマージされている
      And GitHub に、`feat/demo/13` から `main` へのレビュー中の PR がある
      And `feat/demo/13` の commit が、手元に取得されていない
      And remote に接続できない
      When エージェントが、`feat/demo/12` の PR のマージの後の片付けを実行する
      Then `feat/demo/13` のスタックし直しが必要かを判定できないことが、警告として表示される

    @system @PW-MCP-SESSION_FINISH-009-008
    Scenario: `feat/demo/12` の削除が失敗すると、git が出力した、`feat/demo/12` を使用している worktree の場所を表示する
      Given `.claude/worktrees/bold-oak` の worktree で、`worktree-bold-oak` がチェックアウトされている
      And マージ済みの PR のブランチ `feat/demo/12` が、別の worktree でチェックアウトされている
      When エージェントが、`bold-oak` の worktree で、マージの後の片付けを実行する
      Then 手元のブランチ `feat/demo/12` が削除されない
      And `feat/demo/12` を使用している worktree の場所が、警告に表示される

    @system @PW-MCP-SESSION_FINISH-009-009
    Scenario: `main` のチェックアウトが失敗すると、git が出力した、`main` を使用している worktree の場所を表示する
      Given 開発ブランチの `main` が、別の worktree でチェックアウトされている
      And メインの worktree で、マージ済みの PR のブランチ `feat/demo/12` がチェックアウトされている
      When エージェントが、マージの後の片付けを実行する
      Then 手元のブランチ `feat/demo/12` が削除されない
      And `main` を使用している worktree の場所が、警告に表示される

  @PW-MCP-SESSION_FINISH-010
  Rule: session_finish は、もしマージされた PR の手元のブランチを片付けられないなら、その PR の Issue の作業の記録を維持する

    @component-integration @PW-MCP-SESSION_FINISH-010-001
    Scenario: 別の worktree が `main` を使用していて片付けられないと、作業中の Issue として Issue 12 を表示する
      Given 開発ブランチの `main` が、別の worktree でチェックアウトされている
      And メインの worktree で、Issue 12 の作業が `feat/demo/12` で開始されている
      And `feat/demo/12` の PR がマージされている
      When エージェントが、マージの後の片付けを実行する
      Then 作業の状態に、作業中の Issue として、Issue 12 が表示される

    @component-integration @PW-MCP-SESSION_FINISH-010-002
    Scenario: 片付けに失敗した原因を解消し、もう一度実行すると、片付けが完了する
      Given 別の worktree が `main` を使用していたため、`feat/demo/12` の片付けが完了していない
      And 別の worktree が、`main` の使用を終了している
      When エージェントが、マージの後の片付けを実行する
      Then `main` がチェックアウトされる
      And 手元のブランチ `feat/demo/12` が削除される
      And 作業の状態に、作業中の Issue は表示されない

    @component-integration @PW-MCP-SESSION_FINISH-010-003
    Scenario: 別の worktree が `feat/demo/12` を使用していて削除できないと、Issue 12 の作業の記録を維持する
      Given `.claude/worktrees/bold-oak` の worktree で、`worktree-bold-oak` がチェックアウトされている
      And `bold-oak` の worktree に、Issue 12 の作業の記録がある
      And マージ済みの PR のブランチ `feat/demo/12` が、別の worktree でチェックアウトされている
      When エージェントが、`bold-oak` の worktree で、マージの後の片付けを実行する
      Then 作業の状態に、Issue 12 の作業の記録であることが、警告として表示される

  @PW-MCP-SESSION_FINISH-011
  Rule: session_finish は、もし作業ディレクトリが PR のリポジトリの clone でないなら、何も変更せずに、PR のリポジトリの clone を指定するように案内する

    @component-integration @PW-MCP-SESSION_FINISH-011-001
    Scenario: `acme/demo` の clone で `acme/other` の PR を片付けると、`acme/other` の clone を指定するように案内する
      Given 作業ディレクトリが、`acme/demo` の clone になっている
      And `acme/demo` の Issue 12 の作業が、`feat/demo/12` で開始されている
      And `acme/other` の、同じ番号の Issue 12 の PR がマージされている
      When エージェントが、`acme/other` の PR のマージの後の片付けを実行する
      Then `acme/other` の clone を指定するように案内される
      And 作業の状態に、作業中の Issue として、`acme/demo` の Issue 12 が表示される

  @PW-MCP-SESSION_FINISH-012
  Rule: session_finish は、もしマージされた PR の上にスタックした PR があるなら、スタックした PR のブランチをスタックし直すように案内する

    @system-integration @PW-MCP-SESSION_FINISH-012-001
    Scenario: マージの後に GitHub が `feat/demo/13` の PR のマージ先を `main` に変更していても、`feat/demo/13` をスタックし直すように案内する
      Given `feat/demo/12` の上にスタックした `feat/demo/13` の PR が、レビュー中になっている
      And `feat/demo/12` の PR が squash でマージされ、remote の `feat/demo/12` が削除されている
      And GitHub が、`feat/demo/13` の PR のマージ先を `main` に変更している
      When エージェントが、`feat/demo/12` の PR のマージの後の片付けを実行する
      Then `feat/demo/13` をスタックし直すように案内される

    @system-integration @PW-MCP-SESSION_FINISH-012-002
    Scenario: remote の `feat/demo/12` が残っていると、`feat/demo/12` をマージ先にした `feat/demo/14` の PR をスタックし直すように案内する
      Given `feat/demo/12` の PR がマージされ、remote の `feat/demo/12` が残っている
      And `feat/demo/12` をマージ先にした `feat/demo/14` の PR が、レビュー中になっている
      When エージェントが、`feat/demo/12` の PR のマージの後の片付けを実行する
      Then `feat/demo/14` をスタックし直すように案内される

    @system-integration @PW-MCP-SESSION_FINISH-012-003
    Scenario: Issue 12 の完了を待つ Issue 13 の PR が `main` から作成されていると、スタックし直しを案内しない
      Given Issue 13 が、Issue 12 の完了を待っている
      And `main` から作成した `feat/demo/13` の PR が、レビュー中になっている
      And `feat/demo/12` の PR が、squash で `main` にマージされている
      When エージェントが、`feat/demo/12` の PR のマージの後の片付けを実行する
      Then スタックし直しは案内されない
