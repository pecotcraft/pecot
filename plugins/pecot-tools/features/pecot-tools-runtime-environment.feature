Feature: 情報システム稼働環境

  @req-pecot-tools-runtime-environment-001
  Rule: awscli が見つからないか、版が 2.22 未満のときは、awscli-missing の失敗を返す

    @component-integration
    Scenario: awscli が導入されていない環境でツールを呼び出すと、awscli-missing になる
      Given PATH に `aws` が無い
      When クライアントが、`aws_sts_get_caller_identity` を呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then isError が true で、kind が awscli-missing になる

    @component-integration
    Scenario: awscli の版が 2.15.0 だと、aws sso login を起動せずに、awscli-missing になる
      Given PATH の `aws` の版が、2.15.0 になっている
      When クライアントが、`aws_sso_login` を呼び出す
        """
        {"name": "aws_sso_login", "arguments": {}}
        """
      Then isError が true で、kind が awscli-missing になる
      Then `aws sso login` は起動されない

  @req-pecot-tools-runtime-environment-002
  Rule: pecot-tools の MCP サーバは、Node.js が 24.24.0 以降の 24 系でも 26.15.1 以降でもないと、起動せずに、必要なバージョンを標準エラー出力に表示する

    @component-integration
    Scenario: Node.js 24.23.0 で起動すると、起動せずに、必要なバージョンを表示する
      Given 利用者の環境の Node.js のバージョンが、24.23.0 になっている
      When Claude Code が、次のコマンドで pecot-tools の MCP サーバを起動する
        """
        npx --prefix=${CLAUDE_PLUGIN_DATA} -y @pecot/tools-mcp@<バージョン>
        """
      Then MCP サーバが終了コード 1 で終了する
      And 標準エラー出力に、`required: 24.x: 24.24.0 or later, 26.x: 26.15.1 or later` が表示される

    @component-integration
    Scenario: Node.js 26.15.0 で起動すると、起動せずに、必要なバージョンを表示する
      Given 利用者の環境の Node.js のバージョンが、26.15.0 になっている
      When Claude Code が、次のコマンドで pecot-tools の MCP サーバを起動する
        """
        npx --prefix=${CLAUDE_PLUGIN_DATA} -y @pecot/tools-mcp@<バージョン>
        """
      Then MCP サーバが終了コード 1 で終了する
      And 標準エラー出力に、`required: 24.x: 24.24.0 or later, 26.x: 26.15.1 or later` が表示される
