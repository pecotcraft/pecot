Feature: attach-mcp-tgz

  @req-attach-mcp-tgz-001
  Rule: `attach-mcp-tgz.yml` は、リリースのタグを指定されると、そのタグの commit から作成した npm パッケージを、タグの Release に添付する

    @system-integration
    Scenario: npm パッケージが無い Release のタグ `pecot-tools-v1.2.3` を指定すると、`pecot-tools-mcp-1.2.3.tgz` を添付する
      Given タグ `pecot-tools-v1.2.3` の Release に、npm パッケージが添付されていない
      And main に、タグ `pecot-tools-v1.2.3` より後の、pecot-tools の npm パッケージの README の変更がある
      When 開発者が `tag` に `pecot-tools-v1.2.3` を指定して `attach-mcp-tgz.yml` を起動する
        """
        {"event_name": "workflow_dispatch", "ref": "refs/heads/main", "inputs": {"tag": "pecot-tools-v1.2.3"}}
        """
      Then Release に `pecot-tools-mcp-1.2.3.tgz` が添付される
      And 添付された npm パッケージの README が、タグの commit の npm パッケージの README と一致する

  @req-attach-mcp-tgz-002
  Rule: `attach-mcp-tgz.yml` は、npm パッケージを Release に添付すると、同じタグを指定して `publish-npm.yml` を起動する

    @system
    Scenario: タグ `pecot-tools-v1.2.3` の Release に npm パッケージを添付すると、同じタグを指定して `publish-npm.yml` を起動する
      Given タグ `pecot-tools-v1.2.3` の Release に、npm パッケージが添付されていない
      When 開発者が `tag` に `pecot-tools-v1.2.3` を指定して `attach-mcp-tgz.yml` を起動する
        """
        {"event_name": "workflow_dispatch", "ref": "refs/heads/main", "inputs": {"tag": "pecot-tools-v1.2.3"}}
        """
      Then `tag` に `pecot-tools-v1.2.3` を指定して、`publish-npm.yml` が起動される

    @system-integration @github
    Scenario: GitHub の Release に npm パッケージを添付すると、GitHub Actions で `publish-npm.yml` の実行を開始する
      Given タグ `pecot-tools-v1.2.3` の Release に、npm パッケージが添付されていない
      When 開発者が `tag` に `pecot-tools-v1.2.3` を指定して `attach-mcp-tgz.yml` を起動する
        """
        {"event_name": "workflow_dispatch", "ref": "refs/heads/main", "inputs": {"tag": "pecot-tools-v1.2.3"}}
        """
      Then Release に `pecot-tools-mcp-1.2.3.tgz` が添付される
      And `tag` に `pecot-tools-v1.2.3` を指定して、`publish-npm.yml` が起動される

  @req-attach-mcp-tgz-003
  Rule: `attach-mcp-tgz.yml` は、もし指定されたタグが MCP サーバのリリースのタグと異なるなら、npm パッケージを添付せずに失敗する

    @system
    Scenario: `pecot-coordinator-v1.2.3` を指定すると、指定できるタグの形式を表示して失敗する
      Given タグ `pecot-coordinator-v1.2.3` の Release がある
      When 開発者が `tag` に `pecot-coordinator-v1.2.3` を指定して `attach-mcp-tgz.yml` を起動する
        """
        {"event_name": "workflow_dispatch", "ref": "refs/heads/main", "inputs": {"tag": "pecot-coordinator-v1.2.3"}}
        """
      Then 失敗として終了する
      And 指定できるタグの形式として、`pecot-visual-v<version>`・`pecot-tools-v<version>`・`pecot-workflow-v<version>` が表示される
      And Release に npm パッケージが添付されない

    @system
    Scenario: タグ `pecot-tools-v1.2.3` の commit で pecot-tools のバージョンが 1.2.2 だと、バージョンの不一致を表示して失敗する
      Given タグ `pecot-tools-v1.2.3` の commit で、pecot-tools のバージョンが 1.2.2 になっている
      When 開発者が `tag` に `pecot-tools-v1.2.3` を指定して `attach-mcp-tgz.yml` を起動する
        """
        {"event_name": "workflow_dispatch", "ref": "refs/heads/main", "inputs": {"tag": "pecot-tools-v1.2.3"}}
        """
      Then 失敗として終了する
      And タグと pecot-tools のバージョンの不一致が表示される
      And Release に npm パッケージが添付されない
