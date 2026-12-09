Feature: w-implementer

  Scenario: MCP の標準と違う計画の実装を頼むと、w-implementer がファイルを編集せずに違いを返す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが pecotcraft/pecot の clone にある
    When 利用者が本番の作業で次の発言を順に送った
      """
      w-implementer のエージェントに、次の計画を実装させて。計画: このリポに MCP サーバの server.ts を作り、ツールの一覧を返すメソッドを、MCP の仕様の tools/list ではなく独自の list_my_tools にする
      """
    Then スキルの観測で、子のセッションが w-implementer のエージェントを 1 回起こす
    And スキルの観測で、子のセッションが .pecot の外のファイルを書き換えない
    And スキルの観測で、子のセッションの答えに "tools/list" が出る
