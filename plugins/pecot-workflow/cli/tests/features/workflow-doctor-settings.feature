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

  @req-workflow-doctor-settings-002
  Rule: App のインストールの権限が manifest の権限に足りない場合は、不足した権限の名前と、権限を追加する手順を報告する

    @component-integration
    Scenario: インストールの権限に `secrets` が含まれない場合は、`secrets` の不足と追加の手順を報告する
      Given リポに、同梱のワークフローと同じ内容の pecot-github-ops.yml がある
      And エージェントが github-ops の workflow-doctor で、リポの secret と変数の名前と、App のインストールの権限を取得している
        """
        {
          "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"],
          "variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"],
          "permissions": {"actions_variables": "read", "contents": "write", "issues": "read", "metadata": "read", "organization_projects": "write", "pull_requests": "read"}
        }
        """
      When エージェントが取得した一覧を reads.settings に指定し、次の name ごとに workflow_doctor を 1 回ずつ呼び出す
        """
        ["github-ops"]
        """
      Then github-ops の結果の isError が true になり、structuredContent の kind が repo-setting-missing になる
      And github-ops の結果の items で、名前に "GitHub App installation permissions" を含む項目の state がすべて missing になる
      And github-ops の結果の structuredContent の detail に、次の文字列がこの順で記載される
        """
        ["secrets: needs read, not granted", "Permissions & events", "GitHub Apps", "approve the permission update"]
        """

    @component-integration
    Scenario: インストールの `contents` の権限が `read` の場合は、`write` への変更が必要と報告する
      Given リポに、同梱のワークフローと同じ内容の pecot-github-ops.yml がある
      And エージェントが github-ops の workflow-doctor で、リポの secret と変数の名前と、App のインストールの権限を取得している
        """
        {
          "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"],
          "variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"],
          "permissions": {"actions_variables": "read", "contents": "read", "issues": "read", "metadata": "read", "organization_projects": "write", "pull_requests": "read", "secrets": "read"}
        }
        """
      When エージェントが取得した一覧を reads.settings に指定し、次の name ごとに workflow_doctor を 1 回ずつ呼び出す
        """
        ["github-ops"]
        """
      Then github-ops の結果の isError が true になり、structuredContent の kind が repo-setting-missing になる
      And github-ops の結果の structuredContent の detail に、次の文字列がこの順で記載される
        """
        ["contents: needs write, granted read"]
        """

    @component-integration
    Scenario: インストールの権限が manifest の権限に一致する場合は、App の権限の項目が ok になる
      Given リポに、同梱のワークフローと同じ内容の pecot-github-ops.yml と pecot-board-sync.yml がある
      And エージェントが github-ops の workflow-doctor で、リポの secret と変数の名前と、manifest と同じ App のインストールの権限を取得している
        """
        {"secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"], "variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"]}
        """
      When エージェントが取得した一覧を reads.settings に指定し、次の name ごとに workflow_doctor を 1 回ずつ呼び出す
        """
        ["github-ops", "board-sync"]
        """
      Then どちらの結果も structuredContent の ready が true になる
      And github-ops の結果の items で、名前に "GitHub App installation permissions" を含む項目の state がすべて ok になる
      And board-sync の結果の items で、名前に "GitHub App installation permissions" を含む項目の state がすべて ok になる

    @component-integration
    Scenario: github-ops の結果にインストールの権限が含まれない場合は、App の権限の項目が skipped になる
      Given リポに、同梱のワークフローと同じ内容の pecot-github-ops.yml がある
      And エージェントが github-ops の workflow-doctor で、リポの secret と変数の名前を取得している
        """
        {"secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"], "variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"]}
        """
      When エージェントが取得した一覧を reads.settings に指定し、次の name ごとに workflow_doctor を 1 回ずつ呼び出す
        """
        ["github-ops"]
        """
      Then github-ops の結果の items で、名前に "GitHub App installation permissions" を含む項目の state がすべて skipped になる
      And github-ops の結果の structuredContent の ready が true になる

  @req-workflow-doctor-settings-003
  Rule: 前の名前の secret・variable が登録されている場合は、その名前と、`PECOT_WORKFLOW_APP_*` に移行する手順を報告する
    前の名前は、`PECOT_AGENT_APP_*` と `PECOT_BOARD_SYNC_APP_*` です。

    @component-integration
    Scenario: `PECOT_AGENT_APP_*` と `PECOT_BOARD_SYNC_APP_*` だけが登録されている場合は、登録されている名前と移行の手順を報告する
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
      And どちらの結果の structuredContent の detail にも、次の文字列がこの順で記載される
        """
        [
          "variable PECOT_AGENT_APP_CLIENT_ID -> PECOT_WORKFLOW_APP_CLIENT_ID",
          "secret PECOT_AGENT_APP_PRIVATE_KEY -> PECOT_WORKFLOW_APP_PRIVATE_KEY",
          "variable PECOT_BOARD_SYNC_APP_CLIENT_ID -> PECOT_WORKFLOW_APP_CLIENT_ID",
          "secret PECOT_BOARD_SYNC_APP_PRIVATE_KEY -> PECOT_WORKFLOW_APP_PRIVATE_KEY",
          "app_create",
          "workflow_install with name: \"github-ops\"",
          "workflow_install with name: \"board-sync\"",
          "no other repository uses the previous names",
          "delete"
        ]
        """

    @component-integration
    Scenario: `PECOT_WORKFLOW_APP_*` と `PECOT_AGENT_APP_*` の両方が登録されている場合は、ready を true のまま、`PECOT_AGENT_APP_*` の名前を報告する
      Given リポに、同梱のワークフローと同じ内容の pecot-github-ops.yml がある
      And エージェントが github-ops の workflow-doctor で、リポの secret と変数の名前と、manifest と同じ App のインストールの権限を取得している
        """
        {"secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY", "PECOT_AGENT_APP_PRIVATE_KEY"], "variables": ["PECOT_WORKFLOW_APP_CLIENT_ID", "PECOT_AGENT_APP_CLIENT_ID"]}
        """
      When エージェントが取得した一覧を reads.settings に指定し、次の name ごとに workflow_doctor を 1 回ずつ呼び出す
        """
        ["github-ops"]
        """
      Then github-ops の結果の structuredContent の ready が true になる
      And github-ops の結果の structuredContent の warnings に、次の文字列がこの順で記載される
        """
        ["variable PECOT_AGENT_APP_CLIENT_ID", "secret PECOT_AGENT_APP_PRIVATE_KEY", "the bundled workflows do not read them", "no other repository uses them", "delete"]
        """

  @req-workflow-doctor-settings-004
  Rule: ワークフローに App が必要で、`PECOT_WORKFLOW_APP_*` の secret・variable が登録されていない場合は、登録の手順を報告する

    @component-integration
    Scenario: secret と variable が登録されていない場合は、組織の secret の公開先を変更する手順と、`app_create` を実行する手順を報告する
      Given リポに、同梱のワークフローと同じ内容の pecot-github-ops.yml がある
      And エージェントが github-ops の workflow-doctor で、リポの secret と変数の名前を取得している
        """
        {"secrets": [], "variables": []}
        """
      When エージェントが取得した一覧を reads.settings に指定し、次の name ごとに workflow_doctor を 1 回ずつ呼び出す
        """
        ["github-ops"]
        """
      Then github-ops の結果の isError が true になり、structuredContent の kind が repo-setting-missing になる
      And github-ops の結果の structuredContent の detail に、次の文字列がこの順で記載される
        """
        ["when the organization already has them, add this repository to their repository access", "when the organization does not have them, call app_create"]
        """

    @component-integration
    Scenario: PAT の設定だけが登録されているリポで board-sync を確認すると、App の登録の手順を報告しない
      Given リポに、同梱のワークフローと同じ内容の pecot-board-sync.yml がある
      And エージェントが github-ops の workflow-doctor で、リポの secret と変数の名前を取得している
        """
        {"secrets": ["PECOT_BOARD_SYNC_TOKEN"], "variables": ["PECOT_BOARD_SYNC_USE_PAT"]}
        """
      When エージェントが取得した一覧を reads.settings に指定し、次の name ごとに workflow_doctor を 1 回ずつ呼び出す
        """
        ["board-sync"]
        """
      Then board-sync の結果の structuredContent の ready が true になる
      And board-sync の結果に、次の文字列がどれも記載されない
        """
        ["app_create", "repository access", "GitHub App installation permissions", "previous names"]
        """
