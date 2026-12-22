Feature: workflow_doctor
  利用者は、github-ops とボードの同期に必要な App の鍵がリポから読めるかを、ワークフローの失敗より前に知りたい

  @req-workflow-doctor-settings-001
  Rule: github-ops とボードの同期に必要な App の鍵を、`PECOT_WORKFLOW_APP_*` の名前で確認する

    @component-integration
    Scenario: 鍵が `PECOT_WORKFLOW_APP_*` だけの場合は、github-ops とボードの同期の App の鍵の項目が ok になる
      Given リポに、同梱のワークフローと同じ内容の pecot-github-ops.yml と pecot-board-sync.yml がある
      And エージェントが github-ops の workflow-doctor で、リポの secret と変数の名前を取得している
        """
        {"secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"], "variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"]}
        """
      When エージェントが取得した一覧を reads.settings に指定し、次の name ごとに workflow_doctor を 1 回ずつ呼び出す
        """
        ["github-ops", "board-sync"]
        """
      Then どちらの結果も structuredContent の ready が true になる
      And github-ops の結果の items で、名前に "PECOT_WORKFLOW_APP_" を含む項目の state がすべて ok になる
      And board-sync の結果の items で、名前に "PECOT_WORKFLOW_APP_" を含む項目の state がすべて ok になる

    @component-integration
    Scenario: 鍵が `PECOT_AGENT_APP_*` と `PECOT_BOARD_SYNC_APP_*` だけの場合は、`PECOT_WORKFLOW_APP_*` の不足を報告する
      Given リポに、同梱のワークフローと同じ内容の pecot-github-ops.yml と pecot-board-sync.yml がある
      And エージェントが github-ops の workflow-doctor で、リポの secret と変数の名前を取得している
        """
        {"secrets": ["PECOT_AGENT_APP_PRIVATE_KEY", "PECOT_BOARD_SYNC_APP_PRIVATE_KEY"], "variables": ["PECOT_AGENT_APP_CLIENT_ID", "PECOT_BOARD_SYNC_APP_CLIENT_ID"]}
        """
      When エージェントが取得した一覧を reads.settings に指定し、次の name ごとに workflow_doctor を 1 回ずつ呼び出す
        """
        ["github-ops", "board-sync"]
        """
      Then どちらの結果も isError が true になり、structuredContent の kind が repo-setting-missing になる
      And github-ops の結果の items で、名前に "PECOT_WORKFLOW_APP_" を含む項目の state がすべて missing になる
      And board-sync の結果の items で、名前に "PECOT_WORKFLOW_APP_" を含む項目の state がすべて missing になる
