Feature: 信頼性

  @PW-ALL-RELIABILITY-001
  Rule: push が時間切れになるかキャンセルされると、git と、git が起動した子プロセスを終了させる

    @system-integration @PW-ALL-RELIABILITY-001-001
    Scenario: push の制限時間を超えると、pre-push のフックも終了させ、時間切れを返す
      Given 子ブランチに、push していないコミットがある
      And 子ブランチのリポジトリに、終了まで 30 秒かかる pre-push のフックがある
      And push の制限時間が、2 秒になっている
      When ツールが、子ブランチを push する
      Then フックの終了を待たずに、時間切れで push が失敗する
      And フックのプロセスが終了している
      And remote の子ブランチの先頭が、push の前と一致する

    @system-integration @PW-ALL-RELIABILITY-001-002
    Scenario: push をキャンセルすると、pre-push のフックも終了させる
      Given 子ブランチに、push していないコミットがある
      And 子ブランチのリポジトリに、終了まで 30 秒かかる pre-push のフックがある
      And 子ブランチの push が、フックの終了を待っている
      When ツールが、push をキャンセルする
      Then フックの終了を待たずに、push がキャンセルで終了する
      And フックのプロセスが終了している
      And remote の子ブランチの先頭が、push の前と一致する

  @PW-ALL-RELIABILITY-002
  Rule: サーバは、ツールが git のコマンドの終了を待つ間も、同じ接続の、ツールの呼び出し以外の要求に応答する

    @system-integration @PW-ALL-RELIABILITY-002-001
    Scenario Outline: <処理>が `<git のコマンド>` の終了を待つ間も、ping に応答する
      Given ping に対応する MCP のクライアントが、サーバに接続している
      And git の remote が、接続に応答しない
      And エージェントが開始した、<処理>が、`<git のコマンド>` の終了を待っている
      When MCP のクライアントが、同じ接続で ping を送信する
      Then git のコマンドの終了の前に、ping の応答が返される

      Examples:
        | 処理                       | git のコマンド |
        | スタックしたブランチの更新 | git fetch      |
        | PR を作成する前の確認      | git ls-remote  |
        | マージの後の片付け         | git fetch      |

    @system-integration @PW-ALL-RELIABILITY-002-002
    Scenario: スタックしたブランチの更新が `git fetch` の終了を待つ間も、ツールの一覧の要求に応答する
      Given MCP のクライアントが、サーバに接続している
      And git の remote が、接続に応答しない
      And エージェントが開始した、スタックしたブランチの更新が、`git fetch` の終了を待っている
      When MCP のクライアントが、同じ接続でツールの一覧を要求する
      Then `git fetch` の終了の前に、ツールの一覧が返される

  @PW-ALL-RELIABILITY-003
  Rule: ツールは、呼び出しがキャンセルされると、実行中の git のプロセスを終了させ、変更を開始する前であればブランチと pecot の状態のファイルを変更しない

    @system-integration @PW-ALL-RELIABILITY-003-001
    Scenario Outline: <処理>が git のコマンドの終了を待つ間に呼び出しをキャンセルすると、git のプロセスを終了し、その後の呼び出しに応答する
      Given ping に対応する MCP のクライアントが、サーバに接続している
      And git の remote が、接続に応答しない
      And エージェントが開始した、<処理>が、git のコマンドの終了を待っている
      When MCP のクライアントが、その呼び出しをキャンセルする
      Then git のコマンドのプロセスと子プロセスが、終了する
      And キャンセルした呼び出しの結果が、返されない
      And ブランチと pecot の状態のファイルが、呼び出しの前から変化しない
      And 同じ接続で、作業の状態を取得できる

      Examples:
        | 処理                       |
        | スタックしたブランチの更新 |
        | PR を作成する前の確認      |
        | マージの後の片付け         |

  @PW-ALL-RELIABILITY-004
  Rule: サーバは、ホストが接続を閉じると、実行中の git のプロセスを終了させてから終了する

    @system-integration @PW-ALL-RELIABILITY-004-001
    Scenario: `git fetch` の終了を待つ間に Claude Code が接続を閉じると、git のプロセスを終了し、サーバも終了する
      Given MCP のクライアントが、サーバに接続している
      And git の remote が、接続に応答しない
      And エージェントが開始した、スタックしたブランチの更新が、`git fetch` の終了を待っている
      When Claude Code が、サーバとの接続を閉じる
      Then git のコマンドのプロセスと子プロセスが、終了する
      And サーバのプロセスが、終了する

  @PW-ALL-RELIABILITY-005
  Rule: ツールは、GitHub の処理を待つ間、呼び出しがキャンセルされると、GitHub の読み取りを終了する

    @component-integration @PW-ALL-RELIABILITY-005-001
    Scenario: 利用者が CI の完了の待ちをキャンセルすると、その後に PR を読み取らない
      Given エージェントが、実行中の CI の完了を待っている
      When 利用者が、待ちをキャンセルする
      Then GitHub が、キャンセルの後に、PR の読み取りの要求を受信しない

    @component-integration @PW-ALL-RELIABILITY-005-002
    Scenario: 利用者が PR への画像の添付をキャンセルすると、その後に添付のワークフローの状態を読み取らない
      Given エージェントが、画像を PR に添付するワークフローの完了を待っている
      When 利用者が、画像の添付をキャンセルする
      Then GitHub が、キャンセルの後に、ワークフローの状態の読み取りの要求を受信しない
