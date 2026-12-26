Feature: 保守

  @req-pecot-actions-maintenance-001
  Rule: どのワークフローも、ファイルの 1 行目に名前と版の番号を記載している

    @component-integration
    Scenario: workflow-doctor を起動すると、配置されているワークフローの 1 行目の名前と版の番号を返す
      Given pecot-github-ops.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"], "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"]}
        """
      And 利用者のリポに、1 行目が `# pecot-workflow-template: board-sync 3` の pecot-board-sync.yml が配置されている
      When エージェントが workflow-doctor を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "actor": "maintainer", "event": {"inputs": {"operation": "workflow-doctor", "request_id": "r1", "params": "{}"}}}
        """
      Then app の job の github-ops の action が、PECOT_RESULT の ok が true の行を出力する
      And PECOT_RESULT の pecot-board-sync.yml の template が board-sync、version が 3 になる
