Feature: pr_wait

  PR の CI の完了か、PR のマージを待つツールです。w-pr が、PR を作成・更新した後に使用します。

  @req-pr_wait-001
  Rule: pr_wait は、GitHub の REST API で PR を読み、CI の完了か PR の状態の変化を待って、結果を返す

    @component-integration
    Scenario: CI が成功した PR の CI の完了を待つと、CI の成功を返す
      Given PR の CI が、成功している
      And 環境変数に GitHub のトークンがあり、`gh` は導入されていない
      When エージェントが、PR の CI の完了を待つ
      Then CI の成功が返される

  @req-pr_wait-002
  Rule: pr_wait は、MCP の tasks に対応するクライアントには task を返し、待ちが完了すると task の結果を返す

    @component-integration
    Scenario: tasks に対応する MCP のクライアントが実行中の CI の完了を待つと、CI の完了の前に task を返す
      Given MCP のクライアントが、tasks に対応している
      And PR の CI が、実行中になっている
      When エージェントが、PR の CI の完了を待つ
      Then CI の完了の前に、task が返される
      And 完了した task の結果として、CI の成功が返される

  @req-pr_wait-003
  Rule: pr_wait は、GitHub への要求を順番に送信する

    @component-integration
    Scenario: PR の CI の完了を待つと、GitHub が、pr_wait の各要求を、前の要求への応答の後に受信する
      Given PR の CI が、成功している
      When エージェントが、PR の CI の完了を待つ
      Then GitHub が、チェックの読み取りと commit の status の読み取りの要求を受信する
      And GitHub が、各要求を、前の要求への応答の後に受信する
