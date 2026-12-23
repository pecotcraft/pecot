Feature: pecot-workflow-playwright
  エージェントは、作業ディレクトリに保存したページを、サーバを起動せずにブラウザで開きたい

  @req-pecot-workflow-playwright-001
  Rule: pecot-workflow の Playwright MCP は、file:// の URL のページを開く

    @system-integration
    Scenario: 作業ディレクトリの下の HTML のページを file:// の URL で開ける
      Given 作業ディレクトリの下に `page.html` がある
      When エージェントが、pecot-workflow の Playwright MCP の `browser_navigate` を次の入力で呼び出す
        """
        {"url": "file://$PAGE"}
        """
      Then `page.html` のページが開く
