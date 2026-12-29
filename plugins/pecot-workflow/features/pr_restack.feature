Feature: pr_restack

  スタックしたブランチを、base の最新の位置に rebase して push するツールです。w-pr が、親の PR の更新かマージの後に使用します。

  @req-pr_restack-001
  Rule: pr_restack は、別の PR の上にスタックしたブランチを、PR の差分が子の変更だけになるように、親のブランチの新しい先頭へスタックし直して push する

    @system-integration
    Scenario: 親のブランチに commit が追加されていると、子の commit を親の新しい先頭に移動して push する
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And `feat/demo/11` の PR `#20` が開いていて、remote の `feat/demo/11` に commit が 1 件追加されている
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `restacked`、`base` が `feat/demo/11`、`pushed` が `true` になる
      And remote の `feat/demo/12` で、`feat/demo/11` の新しい先頭の上に、子の commit だけがある

    @system-integration
    Scenario: 子のブランチが remote に無いと、スタックし直すだけで push しない
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックしてあり、push していない
      And `feat/demo/11` の PR `#20` が開いていて、remote の `feat/demo/11` に commit が 1 件追加されている
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `restacked`、`pushed` が `false` になる
      And remote に `feat/demo/12` が作成されない

    @system
    Scenario: feat/demo/11 が強制 push で書き換えられていると、feat/demo/12 の commit だけを feat/demo/11 の新しい先頭に移動して push する
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And `feat/demo/11` の PR `#20` が開いていて、remote の `feat/demo/11` が強制 push で別の commit に書き換えられている
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `restacked`、`base` が `feat/demo/11`、`pushed` が `true` になる
      And ブランチをスタックしたときの `feat/demo/11` の先頭より後の commit だけが、`feat/demo/11` の新しい先頭に移動する

  @req-pr_restack-002
  Rule: pr_restack は、親の PR がマージされると、マージ済みの親の commit を PR の差分に残さず、子のブランチをマージ先のブランチへスタックし直す

    @system-integration
    Scenario: 親の PR が squash で開発ブランチにマージされていると、親の commit を除いて、開発ブランチへスタックし直す
      Given `acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And `feat/demo/11` の PR `#20` が squash で `main` にマージされ、remote の `feat/demo/11` が削除されている
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `restacked`、`base` が `main`、`pushed` が `true` になる
      And remote の `feat/demo/12` で、`main` の先頭の上に、子の commit だけがある

    @system-integration
    Scenario: GitHub が remote の子のブランチを書き換えていると、push せずに、手元を remote のブランチに一致させる
      Given `acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And `feat/demo/11` の PR `#20` がマージされ、GitHub が remote の `feat/demo/12` を `main` の上に書き換えている
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `synced`、`base` が `main` になる
      And 手元の `feat/demo/12` の先頭が、remote の `feat/demo/12` の先頭と一致する
      And remote の `feat/demo/12` の先頭が、呼び出しの前から変化しない

    @system-integration
    Scenario: 親の PR が開発ブランチ以外のブランチへマージされていると、そのブランチへスタックし直す
      Given `acme/demo` の開発ブランチが `main` になっている
      And `feat/demo/10`・`feat/demo/11`・`feat/demo/12` を、この順に 3 段でスタックして push してある
      And `feat/demo/11` の PR `#20` が squash で `feat/demo/10` にマージされ、remote の `feat/demo/11` が削除されている
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `restacked`、`base` が `feat/demo/10` になる
      And remote の `feat/demo/12` で、`feat/demo/10` の先頭の上に、子の commit だけがある

    @system
    Scenario: feat/demo/11 の PR が integration/demo にマージされ、GitHub が feat/demo/12 を書き換えていると、push せず remote に一致させる
      Given `acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And `feat/demo/11` の PR `#20` が `integration/demo` にマージされ、GitHub が `feat/demo/12` をその上に書き換えている
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `synced`、`base` が `integration/demo` になる
      And 手元の `feat/demo/12` の先頭が、remote の `feat/demo/12` の先頭と一致する
      And `feat/demo/12` が push されない

  @req-pr_restack-003
  Rule: pr_restack は、スタックし直しが要らないブランチを変更せずに、up-to-date を返す

    @system-integration
    Scenario: 親のブランチに commit が追加されていないと、ブランチを変更せずに up-to-date を返す
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And `feat/demo/11` の PR `#20` が開いていて、remote の `feat/demo/11` が、スタックしたときから変化していない
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `up-to-date` になる
      And 手元と remote の `feat/demo/12` の先頭が、呼び出しの前から変化しない

    @system-integration
    Scenario: スタックし直した後に同じ入力で呼び出すと、up-to-date を返す
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And remote の `feat/demo/11` に commit が追加された後、`pr_restack` でスタックし直して push してある
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `up-to-date` になる

    @system-integration
    Scenario: 開発ブランチから作成したブランチでは、ブランチを変更せずに up-to-date を返す
      Given `acme/demo` の開発ブランチが `main` で、ブランチ `feat/demo/12` を `main` から作成して push してある
      And remote の `main` に commit が 1 件追加されている
      When エージェントが、`feat/demo/12` で、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {}}
        """
      Then 結果の `outcome` が `up-to-date`、`base` が `main` になる
      And 手元と remote の `feat/demo/12` の先頭が、呼び出しの前から変化しない

    @system-integration
    Scenario: session_start の記録が無いブランチでは、ブランチを変更せずに up-to-date を返す
      Given `acme/demo` で、`session_start` を呼び出さずに、git のコマンドでブランチ `feat/demo/12` を `feat/demo/11` の上に作成してある
      And remote の `feat/demo/11` に commit が 1 件追加されている
      When エージェントが、`feat/demo/12` で、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {}}
        """
      Then 結果の `outcome` が `up-to-date` になる
      And `feat/demo/12` の先頭が、呼び出しの前から変化しない

  @req-pr_restack-004
  Rule: pr_restack は、追跡しているファイルに commit していない変更があると、変更を失わないように、スタックし直しを開始しない

    @system-integration
    Scenario: 追跡しているファイルに commit していない変更があると、変更を維持して失敗を返す
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And `feat/demo/11` の PR `#20` が開いていて、remote の `feat/demo/11` に commit が 1 件追加されている
      And 作業ツリーの `upper.txt` に、commit していない変更がある
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `kind` が `preflight-failed`、`detail` が `working tree has uncommitted changes` になる
      And `upper.txt` の変更と、`feat/demo/12` の先頭が、呼び出しの前から変化しない

  @req-pr_restack-005
  Rule: pr_restack は、remote の子のブランチが手元に無い commit を持つと、強制 push で消さずに、スタックし直す前の位置へ戻して停止する

    @system-integration
    Scenario: remote の子のブランチに、手元に無い commit があると、push せずに、手元をスタックし直す前の位置に戻す
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And `feat/demo/11` の PR `#20` が開いていて、remote の `feat/demo/11` に commit が 1 件追加されている
      And remote の `feat/demo/12` に、手元に無い commit が 1 件追加されている
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `kind` が `git-unresolved` になる
      And `detail` の 1 行目が `origin/feat/demo/12 has commits that are not in feat/demo/12` になる
      And remote の `feat/demo/12` の先頭が、呼び出しの前から変化しない
      And 手元の `feat/demo/12` の先頭が、呼び出しの前の位置に戻っている

  @req-pr_restack-006
  Rule: pr_restack は、コンフリクトすると停止し、解消の後の続行と、スタックし直す前の位置への復元のどちらも受け付ける

    @system-integration
    Scenario: コンフリクトを解消して continue を指定すると、スタックし直しを完了して push する
      Given `feat/demo/12` の `pr_restack` が、`upper.txt` のコンフリクトで停止している
      And 利用者が `upper.txt` のコンフリクトを解消して、`git add upper.txt` を実行している
      When エージェントが、`continue` に `true` を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"continue": true}}
        """
      Then 結果の `outcome` が `restacked`、`pushed` が `true` になる
      And remote の `feat/demo/12` で、`feat/demo/11` の新しい先頭の上に、子の commit だけがある

    @system-integration
    Scenario: コンフリクトを解消せずに continue を指定すると、もう一度コンフリクトしたファイルを返す
      Given `feat/demo/12` の `pr_restack` が、`upper.txt` のコンフリクトで停止している
      When エージェントが、`continue` に `true` を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"continue": true}}
        """
      Then 結果の `kind` が `git-conflict`、`conflicts` が `["upper.txt"]` になる

    @system-integration
    Scenario: abort を指定すると、スタックし直す前の位置に戻す
      Given `feat/demo/12` の `pr_restack` が、`upper.txt` のコンフリクトで停止している
      When エージェントが、`abort` に `true` を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"abort": true}}
        """
      Then 結果の `outcome` が `aborted` になる
      And 手元の `feat/demo/12` の先頭が、スタックし直す前の位置に戻っている
      And rebase の途中の状態が残っていない

    @system-integration
    Scenario: 停止している間に、continue と abort のどちらも指定せずに呼び出すと、どちらかの指定を案内する
      Given `feat/demo/12` の `pr_restack` が、`upper.txt` のコンフリクトで停止している
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `kind` が `invalid-input`、`detail` の 1 行目が `a rebase is in progress` になる
      And `detail` が、`continue` に `true` を指定する呼び出しと、`abort` に `true` を指定する呼び出しを案内する
      And rebase の途中の状態が、呼び出しの前から変化しない

    @system-integration
    Scenario: 利用者が git のコマンドで rebase を完了した後に continue を指定すると、push だけを実行する
      Given `feat/demo/12` の `pr_restack` が、`upper.txt` のコンフリクトで停止している
      And 利用者がコンフリクトを解消して、git のコマンドで rebase を完了している
      When エージェントが、`continue` に `true` を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"continue": true}}
        """
      Then 結果の `outcome` が `restacked`、`pushed` が `true` になる

    @system-integration
    Scenario: 停止しているスタックし直しが無いのに continue を指定すると、失敗を返す
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      When エージェントが、`continue` に `true` を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"continue": true}}
        """
      Then 結果の `kind` が `invalid-input`、`detail` の 1 行目が `no restack in progress` になる
      And `feat/demo/12` の先頭が、呼び出しの前から変化しない

  @req-pr_restack-007
  Rule: pr_restack は、利用者が自分で開始した rebase の途中では、その rebase を変更せずに、git のコマンドでの終了を案内する

    @system-integration
    Scenario: 利用者が開始した rebase がコンフリクトで停止していると、git のコマンドで終了するように案内する
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And `feat/demo/11` の PR `#20` が開いている
      And 利用者が git のコマンドで開始した rebase が、コンフリクトで停止している
      When エージェントが、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `kind` が `invalid-input` になる
      And `detail` の 1 行目が `a rebase that pr_restack did not start is in progress` になる
      And `detail` が、git のコマンドで rebase を続行するか中止するように案内する
      And rebase の途中の状態が、呼び出しの前から変化しない

    @system-integration
    Scenario: 利用者が開始した rebase の途中で continue を指定しても、同じ案内を返す
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And 利用者が git のコマンドで開始した rebase が、コンフリクトで停止している
      When エージェントが、`continue` に `true` を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"continue": true}}
        """
      Then 結果の `kind` が `invalid-input` になる
      And `detail` の 1 行目が `a rebase that pr_restack did not start is in progress` になる
      And rebase の途中の状態が、呼び出しの前から変化しない

    @system-integration
    Scenario: pr_restack の停止を git のコマンドで中止した後に、利用者が開始した rebase は、continue を指定しても変更しない
      Given `feat/demo/12` の `pr_restack` がコンフリクトで停止した後に、利用者が git のコマンドで rebase を中止している
      And 利用者が git のコマンドで開始した別の rebase が、コンフリクトで停止している
      When エージェントが、`continue` に `true` を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"continue": true}}
        """
      Then 結果の `kind` が `invalid-input` になる
      And rebase の途中の状態と、remote の `feat/demo/12` の先頭が、呼び出しの前から変化しない

  @req-pr_restack-008
  Rule: pr_restack は、push の失敗の後に呼び直すと、commit を重複させずに、push から再開する

    @system-integration
    Scenario: push が拒否されると、手元をスタックし直した状態で維持して、失敗を返す
      Given `feat/demo/11` の PR `#20` が `main` にマージされ、`feat/demo/12` のスタックし直しが要る状態になっている
      And remote が push を拒否する
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `kind` が `git-unresolved` になり、`detail` が `push was rejected:` で始まる
      And 手元の `feat/demo/12` で、`main` の先頭の上に、子の commit だけがある
      And remote の `feat/demo/12` の先頭が、呼び出しの前から変化しない

    @system-integration
    Scenario: push が拒否された後に呼び直すと、push して完了する
      Given `feat/demo/11` の PR `#20` が `main` にマージされた後の `pr_restack` で、push が拒否されている
      And remote が push を受け付ける
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `restacked`、`pushed` が `true` になる
      And remote の `feat/demo/12` で、`main` の先頭の上に、子の commit だけがある

    @system-integration
    Scenario: push が拒否された後に親の PR が squash でマージされても、古い親の commit を移動しない
      Given remote の `feat/demo/11` に commit が追加された後の `pr_restack` で、push が拒否されている
      And その後に、`feat/demo/11` の PR `#20` が squash で `main` にマージされている
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `restacked`、`base` が `main` になる
      And remote の `feat/demo/12` で、`main` の先頭の上に、子の commit だけがある

    @system-integration
    Scenario: push が 10 分で終了しないと、git を終了させて、手動の push を案内する
      Given `feat/demo/12` のスタックし直しが要る状態で、pre-push のフックが終了しない
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 10 分が経過すると、結果の `kind` が `git-unresolved` になる
      And `detail` の 1 行目が `push timed out after 600 seconds` になり、手動で push するコマンドを案内する

    @system-integration
    Scenario: push が時間切れになった後、利用者が手動で push していると、呼び直しで synced を返す
      Given 前回の `pr_restack` の push が時間切れになり、手元の `feat/demo/12` だけがスタックし直されている
      And 利用者が、案内されたコマンドで `feat/demo/12` を push している
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `synced` になる

  @req-pr_restack-009
  Rule: pr_restack は、親の PR がマージされずに親のブランチが削除されていると、スタックし直す先が無いので停止する

    @system-integration
    Scenario: 親の PR がマージされずに閉じられ、親のブランチが削除されていると、失敗を返す
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And `feat/demo/11` の PR `#20` がマージされずに閉じられ、remote の `feat/demo/11` が削除されている
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `kind` が `pr-state` になる
      And `detail` が `base branch feat/demo/11 is gone and PR #20 was not merged` になる
      And `feat/demo/12` の先頭が、呼び出しの前から変化しない

    @system-integration
    Scenario: 親のブランチの PR が 1 件も無く、親のブランチが削除されていると、失敗を返す
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And `feat/demo/11` の PR が 1 件も無く、remote の `feat/demo/11` が削除されている
      When エージェントが、`feat/demo/12` で、0 件の PR の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<0 件の PR の読み取りの結果>"}}}
        """
      Then 結果の `kind` が `pr-state` になる
      And `detail` が `base branch feat/demo/11 is gone and it has no merged PR` になる

  @req-pr_restack-010
  Rule: pr_restack は、開発ブランチへスタックし直した PR がマージで Issue を閉じるように、PR の本文の保存し直しを案内する

    @system-integration
    Scenario: 子の PR の本文に Closes があると、本文を保存し直す PR を relink に返す
      Given `feat/demo/11` の PR `#20` が `main` にマージされ、`feat/demo/12` のスタックし直しが要る状態になっている
      And `feat/demo/12` の PR `#21` が開いていて、マージ先が `main` で、本文に `Closes #12` がある
      When エージェントが、`#20` と `#21` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>", "pull_request": "<#21 の読み取りの結果>"}}}
        """
      Then 結果の `relink` の `pullRequest` が `21` になる
      And `relink` の `reason` が、`update_pull_request` で本文を変更せずに保存し直すように案内する

    @system-integration
    Scenario: GitHub が子のブランチを書き換えていて synced になるときも、relink を返す
      Given `feat/demo/11` の PR `#20` がマージされ、GitHub が remote の `feat/demo/12` を `main` の上に書き換えている
      And `feat/demo/12` の PR `#21` が開いていて、マージ先が `main` で、本文に `Closes #12` がある
      When エージェントが、`#20` と `#21` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>", "pull_request": "<#21 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `synced` で、`relink` の `pullRequest` が `21` になる

    @system-integration
    Scenario: 子の PR のマージ先が親のブランチのままだと、マージ先を開発ブランチに変更するように案内する
      Given `feat/demo/11` の PR `#20` が `main` にマージされ、`feat/demo/12` のスタックし直しが要る状態になっている
      And `feat/demo/12` の PR `#21` が開いていて、マージ先が `feat/demo/11` で、本文に `Closes #12` がある
      When エージェントが、`#20` と `#21` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>", "pull_request": "<#21 の読み取りの結果>"}}}
        """
      Then `relink` の `reason` が、`base` に `main` を指定して保存し直すように案内する

    @system-integration
    Scenario: 子の PR の本文に Closes が無いと、relink を返さない
      Given `feat/demo/11` の PR `#20` が `main` にマージされ、`feat/demo/12` のスタックし直しが要る状態になっている
      And `feat/demo/12` の PR `#21` が開いていて、本文に `Closes` が無い
      When エージェントが、`#20` と `#21` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>", "pull_request": "<#21 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `restacked` になり、`relink` と `warnings` が無い

    @system-integration
    Scenario: 子の PR の読み取りの結果を指定しないと、指定するように warnings で案内する
      Given `feat/demo/11` の PR `#20` が `main` にマージされ、`feat/demo/12` のスタックし直しが要る状態になっている
      When エージェントが、`#20` の読み取りの結果だけを指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `restacked` になり、`relink` が無い
      And `warnings` が、`pull_request_read` の結果を `reads.pull_request` に指定するように案内する

    @system-integration
    Scenario: 親のブランチの上へスタックし直したときは、relink と warnings のどちらも返さない
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      And `feat/demo/11` の PR `#20` が開いていて、remote の `feat/demo/11` に commit が 1 件追加されている
      When エージェントが、`feat/demo/12` で、`#20` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `restacked` になり、`relink` と `warnings` が無い

    @system-integration
    Scenario: コンフリクトの後に continue で開発ブランチへのスタックし直しを完了したときも、relink を返す
      Given `feat/demo/11` の PR `#20` が `main` にマージされた後の `pr_restack` が、コンフリクトで停止している
      And 利用者がコンフリクトを解消して、`git add` を実行している
      And `feat/demo/12` の PR `#21` が開いていて、マージ先が `main` で、本文に `Closes #12` がある
      When エージェントが、`continue` に `true` と、`#21` の読み取りの結果を指定して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {"continue": true, "reads": {"pull_request": "<#21 の読み取りの結果>"}}}
        """
      Then 結果の `outcome` が `restacked` で、`relink` の `pullRequest` が `21` になる

  @req-pr_restack-011
  Rule: pr_restack は、親の PR の読み取りの結果が reads に無いと、読み取りに使用するツールと入力を返す

    @system-integration
    Scenario: スタックしたブランチで reads を省略すると、list_pull_requests の入力を案内する
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックして push してある
      When エージェントが、`feat/demo/12` で、`reads` を省略して、`pr_restack` を呼び出す
        """
        {"name": "pr_restack", "arguments": {}}
        """
      Then 結果の `kind` が `invalid-input` になる
      And `detail` が、`list_pull_requests` を `head` が `acme:feat/demo/11`、`state` が `all` で呼び出すように案内する
      And `feat/demo/12` の先頭が、呼び出しの前から変化しない
