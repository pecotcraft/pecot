Feature: 情報システム稼働環境

  @req-pecot-tools-runtime-environment-001
  Rule: awscli が見つからないか、版が 2.22 未満のときは、awscli-missing の失敗を返す

    @component-integration @scenario-pecot-tools-runtime-environment-001
    Scenario: awscli が導入されていない環境でアカウントを確認すると、`awscli-missing` のエラーになる
      Given 利用者の環境に、awscli が導入されていない
      When エージェントが、アカウントを確認する
      Then `awscli-missing` のエラーになる

    @component-integration @scenario-pecot-tools-runtime-environment-002
    Scenario: awscli のバージョンが 2.15.0 の環境でログインを開始すると、ログインを開始せずに、`awscli-missing` のエラーになる
      Given 利用者の環境の awscli のバージョンが、2.15.0 になっている
      When エージェントが、ログインを開始する
      Then `awscli-missing` のエラーになる
      Then ログインは開始されない

  @req-pecot-tools-runtime-environment-002
  Rule: pecot-tools の MCP サーバは、Node.js が脆弱性を修正した最小バージョンより古いと、起動せずに、必要なバージョンを標準エラー出力に表示する

    @component-integration @scenario-pecot-tools-runtime-environment-003
    Scenario: 最小バージョンより古い 24 系の Node.js で起動すると、起動せずに、必要なバージョンを表示する
      Given 利用者の環境の Node.js が、24 系の最小バージョンの 1 つ前のバージョンになっている
      When Claude Code が、pecot-tools の MCP サーバを起動する
      Then MCP サーバが、起動に失敗して終了する
      Then 標準エラー出力に、メジャーバージョンごとの最小バージョンが表示される

    @component-integration @scenario-pecot-tools-runtime-environment-004
    Scenario: 最小バージョンより古い 26 系の Node.js で起動すると、起動せずに、必要なバージョンを表示する
      Given 利用者の環境の Node.js が、26 系の最小バージョンの 1 つ前のバージョンになっている
      When Claude Code が、pecot-tools の MCP サーバを起動する
      Then MCP サーバが、起動に失敗して終了する
      Then 標準エラー出力に、メジャーバージョンごとの最小バージョンが表示される
