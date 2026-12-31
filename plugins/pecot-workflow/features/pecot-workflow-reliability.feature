Feature: 信頼性

  @req-pecot-workflow-reliability-001
  Rule: サーバは、ツールが git のコマンドの終了を待つ間も、同じ接続の、ツールの呼び出し以外の要求に応答する

    @system-integration @scenario-pecot-workflow-reliability-001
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
        | マージの後の片付け         | git pull       |

    @system-integration @scenario-pecot-workflow-reliability-002
    Scenario: スタックしたブランチの更新が `git fetch` の終了を待つ間も、ツールの一覧の要求に応答する
      Given MCP のクライアントが、サーバに接続している
      And git の remote が、接続に応答しない
      And エージェントが開始した、スタックしたブランチの更新が、`git fetch` の終了を待っている
      When MCP のクライアントが、同じ接続でツールの一覧を要求する
      Then `git fetch` の終了の前に、ツールの一覧が返される

  @req-pecot-workflow-reliability-002
  Rule: ツールは、呼び出しがキャンセルされると、実行中の git のプロセスを終了させ、変更を開始する前であればブランチと pecot の状態のファイルを変更しない

    @system-integration @scenario-pecot-workflow-reliability-003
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

  @req-pecot-workflow-reliability-003
  Rule: サーバは、ホストが接続を閉じると、実行中の git のプロセスを終了させてから終了する

    @system-integration @scenario-pecot-workflow-reliability-004
    Scenario: `git fetch` の終了を待つ間に Claude Code が接続を閉じると、git のプロセスを終了し、サーバも終了する
      Given MCP のクライアントが、サーバに接続している
      And git の remote が、接続に応答しない
      And エージェントが開始した、スタックしたブランチの更新が、`git fetch` の終了を待っている
      When Claude Code が、サーバとの接続を閉じる
      Then git のコマンドのプロセスと子プロセスが、終了する
      And サーバのプロセスが、終了する
