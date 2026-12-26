Feature: 信頼性

  @req-pecot-workflow-reliability-001
  Rule: サーバは、ツールが git のコマンドの終了を待つ間も、同じ接続の、ツールの呼び出し以外の要求に応答する

    @system-integration
    Scenario Outline: git の remote への接続が応答しない間も、ping に応答する（<ツール>）
      Given MCP のクライアントが protocolVersion が 2025-11-25 の接続で、サーバに接続している
      And git の remote への接続が応答を返さず、終了もしない
      And クライアントが呼び出した `<ツール>` が、`<ツールが終了を待つ git のコマンド>` の終了を待っている
      When クライアントが同じ接続で ping を送る
        """
        {"method": "ping"}
        """
      Then サーバが git のコマンドの終了を待たずに、ping に応答する

      Examples:
        | ツール         | ツールが終了を待つ git のコマンド |
        | pr_restack     | git fetch                         |
        | pr_check       | git ls-remote                     |
        | session_finish | git pull                          |

    @system-integration
    Scenario: git の remote への接続が応答しない間も、ツールの一覧の要求に応答する
      Given MCP のクライアントが protocolVersion が 2026-07-28 の接続で、サーバに接続している
      And git の remote への接続が応答を返さず、終了もしない
      And クライアントが呼び出した `pr_restack` が、`git fetch` の終了を待っている
      When クライアントが同じ接続で `tools/list` を送る
        """
        {"method": "tools/list"}
        """
      Then サーバが `git fetch` の終了を待たずに、ツールの一覧を返す

  @req-pecot-workflow-reliability-002
  Rule: ツールは、呼び出しがキャンセルされると、実行中の git のプロセスを終了させ、変更を開始する前であればブランチと pecot の状態のファイルを変更しない

    @system-integration
    Scenario Outline: git のコマンドの実行中に呼び出しをキャンセルすると、git のプロセスが終了し、その後の呼び出しに応答する（<ツール>）
      Given MCP のクライアントが protocolVersion が 2025-11-25 の接続で、サーバに接続している
      And git の remote への接続が応答を返さず、終了もしない
      And クライアントが呼び出した `<ツール>` が、git のコマンドの終了を待っている
      When クライアントがその呼び出しをキャンセルする
        """
        {"method": "notifications/cancelled"}
        """
      Then git のコマンドのプロセスと、その子プロセスが終了する
      And サーバがキャンセルされた呼び出しに応答を返さない
      And ブランチと、pecot の状態のファイルが、呼び出しの前から変化しない
      And 同じ接続で `session_show` を `{"directory": "."}` で呼び出すと、結果を返す

      Examples:
        | ツール         |
        | pr_restack     |
        | pr_check       |
        | session_finish |

  @req-pecot-workflow-reliability-003
  Rule: サーバは、ホストが接続を閉じると、実行中の git のプロセスを終了させてから終了する

    @system-integration
    Scenario: git のコマンドの終了を待つ間にホストが接続を閉じると、git のプロセスとサーバのプロセスが終了する
      Given MCP のクライアントが protocolVersion が 2026-07-28 の接続で、サーバに接続している
      And git の remote への接続が応答を返さず、終了もしない
      And クライアントが呼び出した `pr_restack` が、`git fetch` の終了を待っている
      When ホストが、サーバとの接続を閉じる
        """
        サーバの標準入力を閉じる
        """
      Then git のコマンドのプロセスと、その子プロセスが終了する
      And サーバのプロセスが終了する
