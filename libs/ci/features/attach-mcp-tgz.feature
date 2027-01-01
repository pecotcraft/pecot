Feature: attach-mcp-tgz

  @req-attach-mcp-tgz-001
  Rule: `attach-mcp-tgz.yml` は、リリースのタグを指定されると、そのタグの commit から作成した npm パッケージを、タグの Release に添付する

    @system-integration @scenario-attach-mcp-tgz-001
    Scenario: npm パッケージが無い pecot-tools 1.2.3 の Release への添付を開始すると、リリースの時点の npm パッケージを添付する
      Given pecot-tools 1.2.3 の Release に、npm パッケージが添付されていない
      And main に、pecot-tools 1.2.3 のリリースより後の、npm パッケージの README の変更がある
      When 開発者が、pecot-tools 1.2.3 の Release への npm パッケージの添付を開始する
      Then Release に、pecot-tools 1.2.3 の npm パッケージが添付される
      And 添付された npm パッケージの README が、リリースの時点の README と一致する

  @req-attach-mcp-tgz-002
  Rule: `attach-mcp-tgz.yml` は、npm パッケージを Release に添付すると、同じタグを指定して `publish-npm.yml` を起動する

    @system @scenario-attach-mcp-tgz-002
    Scenario: pecot-tools 1.2.3 の Release に npm パッケージを添付すると、リリースと同じタグを指定して `publish-npm.yml` を起動する
      Given pecot-tools 1.2.3 の Release に、npm パッケージが添付されていない
      When 開発者が、pecot-tools 1.2.3 の Release への npm パッケージの添付を開始する
      Then リリースと同じタグを指定して、`publish-npm.yml` が起動される

    @system-integration @github @scenario-attach-mcp-tgz-003
    Scenario: GitHub のリポジトリの Release に npm パッケージを添付すると、GitHub で `publish-npm.yml` の実行を開始する
      Given pecot-tools 1.2.3 の Release に、npm パッケージが添付されていない
      When 開発者が、pecot-tools 1.2.3 の Release への npm パッケージの添付を開始する
      Then Release に、pecot-tools 1.2.3 の npm パッケージが添付される
      And リリースと同じタグを指定して、`publish-npm.yml` が起動される

  @req-attach-mcp-tgz-003
  Rule: `attach-mcp-tgz.yml` は、もし指定されたタグが MCP サーバのリリースのタグと異なるなら、npm パッケージを添付せずに失敗する

    @system @scenario-attach-mcp-tgz-004
    Scenario: MCP サーバの無い pecot-coordinator 1.2.3 の Release への添付を開始すると、指定できるタグの形式を表示して失敗する
      Given pecot-coordinator 1.2.3 の Release がある
      When 開発者が、pecot-coordinator 1.2.3 の Release への npm パッケージの添付を開始する
      Then npm パッケージの添付が失敗する
      And MCP サーバのあるプラグインのタグの形式が表示される
      And Release に npm パッケージが添付されない

    @system @scenario-attach-mcp-tgz-005
    Scenario: pecot-tools 1.2.3 のタグの commit でバージョンが 1.2.2 だと、バージョンの不一致を表示して失敗する
      Given pecot-tools 1.2.3 のタグの commit で、pecot-tools のバージョンが 1.2.2 になっている
      When 開発者が、pecot-tools 1.2.3 の Release への npm パッケージの添付を開始する
      Then npm パッケージの添付が失敗する
      And タグと pecot-tools のバージョンの不一致が表示される
      And Release に npm パッケージが添付されない
