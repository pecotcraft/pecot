Feature: drawio_search

  draw.io の図に使用する図形とアイコンを、名前で検索するツールです。v-drawio が、図に配置する図形を選ぶときに使用します。

  @PV-MCP-DRAWIO_SEARCH-001
  Rule: drawio_search は、語を指定されると、語に一致する AWS と Azure の図形と線画のアイコンを返す

    @component-integration @PV-MCP-DRAWIO_SEARCH-001-001
    Scenario: AWS の図形から bedrock を検索すると、draw.io の Bedrock の図形と同じ見た目と大きさを返す
      Given draw.io の AWS の図形に、`Bedrock` がある
      When エージェントが、AWS の図形から `bedrock` を検索する
      Then 検索の結果の先頭が、`Bedrock` の図形になる
      And 先頭の図形の大きさが、draw.io の図形と同じになる
      And 先頭の図形の見た目が、draw.io の図形と同じになる

    @component-integration @PV-MCP-DRAWIO_SEARCH-001-002
    Scenario: Azure の図形から cosmos db を検索すると、draw.io の Cosmos DB の図形と同じ見た目を返す
      Given draw.io の Azure の図形に、`Cosmos DB` がある
      When エージェントが、Azure の図形から `cosmos db` を検索する
      Then 検索の結果の先頭が、`Cosmos DB` の図形になる
      And 先頭の図形の見た目が、draw.io の図形と同じになる

    @component-integration @PV-MCP-DRAWIO_SEARCH-001-003
    Scenario: 図形の種類を指定せずに server を検索すると、線画のアイコンと Azure の図形の両方を返す
      Given draw.io の Azure の図形に、`SQL Server` がある
      When エージェントが、図形の種類を指定せずに `server` を検索する
      Then 検索の結果に、サーバーの線画のアイコンがある
      And 検索の結果に、Azure の `SQL Server` の図形がある

  @PV-MCP-DRAWIO_SEARCH-002
  Rule: drawio_search は、一致する図形の件数が上限を超えると、名前が一致する図形を優先して、上限までの件数を返す

    @component-integration @PV-MCP-DRAWIO_SEARCH-002-001
    Scenario: 5 件が一致する lambda を上限の 2 件で検索すると、Lambda を先頭にした 2 件を返す
      Given draw.io の AWS の図形に、名前か検索用の語が `lambda` に一致する図形が 5 件ある
      When エージェントが、件数の上限を 2 件にして、AWS の図形から `lambda` を検索する
      Then 2 件の図形が返る
      And 検索の結果の先頭が、`Lambda` の図形になる

  @PV-MCP-DRAWIO_SEARCH-003
  Rule: drawio_search は、もし一致する図形が無いなら、エラーを返さず、空の一覧を返す

    @component-integration @PV-MCP-DRAWIO_SEARCH-003-001
    Scenario: 図形の無い datadog を検索すると、空の一覧を返す
      Given draw.io の AWS と Azure の図形と、線画のアイコンに、`datadog` に一致するものが無い
      When エージェントが、図形の種類を指定せずに `datadog` を検索する
      Then 図形が 1 件も返らない
      And エラーは返らない
