Feature: drawio_search

  draw.io の図に使用する図形とアイコンを、名前で検索するツールです。v-drawio が、図に配置する図形を選ぶときに使用します。

  @req-drawio_search-001
  Rule: drawio_search は、語を指定されると、語に一致する AWS と Azure の図形と線画のアイコンを返す

    @component-integration
    Scenario: aws の bedrock を指定すると、draw.io の Bedrock の図形の style と大きさを返す
      Given エージェントが pecot-visual の MCP サーバに接続している
      When エージェントが `drawio_search` を次の入力で呼び出す
        """
        {"query": "bedrock", "library": "aws"}
        """
      Then 結果の `shapes` の先頭の `title` が `Bedrock` になる
      And 先頭の `width` が 78 になる
      And 先頭の `height` が 78 になる
      And 先頭の `style` に、`fillColor=#01A88D` がある
      And 先頭の `style` に、`resIcon=mxgraph.aws4.bedrock` がある

    @component-integration
    Scenario: azure の cosmos db を指定すると、draw.io の Cosmos DB の図形の style を返す
      Given エージェントが pecot-visual の MCP サーバに接続している
      When エージェントが `drawio_search` を次の入力で呼び出す
        """
        {"query": "cosmos db", "library": "azure"}
        """
      Then 結果の `shapes` の先頭の `title` が `Cosmos DB` になる
      And 先頭の `style` に、`image=img/lib/azure2/databases/Azure_Cosmos_DB.svg` がある

    @component-integration
    Scenario: library を省略して server を指定すると、線画のアイコンと Azure の図形の両方を返す
      Given エージェントが pecot-visual の MCP サーバに接続している
      When エージェントが `drawio_search` を次の入力で呼び出す
        """
        {"query": "server"}
        """
      Then 結果の `shapes` に、`icon` が `icon://development/server` の線画のアイコンがある
      And 結果の `shapes` に、`library` が `azure` で `title` が `SQL Server` の図形がある

  @req-drawio_search-002
  Rule: drawio_search は、一致する図形の件数が上限を超えると、名前が一致する図形を優先して、上限までの件数を返す

    @component-integration
    Scenario: 5 件が一致する lambda を上限の 2 件で検索すると、Lambda を先頭にした 2 件を返す
      Given draw.io の AWS の図形に、名前か検索用の語が `lambda` に一致する図形が 5 件ある
      When エージェントが `drawio_search` を次の入力で呼び出す
        """
        {"query": "lambda", "library": "aws", "limit": 2}
        """
      Then 結果の `shapes` が 2 件になる
      And 結果の `shapes` の先頭の `title` が `Lambda` になる

  @req-drawio_search-003
  Rule: drawio_search は、もし一致する図形が無いなら、エラーを返さず、空の一覧を返す

    @component-integration
    Scenario: 図形の無い datadog を指定すると、空の一覧を返す
      Given draw.io の AWS と Azure の図形と、線画のアイコンに、`datadog` に一致するものが無い
      When エージェントが `drawio_search` を次の入力で呼び出す
        """
        {"query": "datadog"}
        """
      Then 結果の `shapes` が 0 件になる
      And 結果に `isError` が無い
