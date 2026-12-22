Feature: github ops
  利用者は、App のインストールの権限と鍵の登録を、github-ops の workflow-doctor の 1 回の起動で知りたい

  @req-github-ops-workflow-doctor-001
  Rule: github-ops の workflow-doctor は、App のインストールの権限を返す

    @system-integration @sandbox
    Scenario: workflow-doctor を起動すると、App のインストールの権限を返す
      Given テスト環境のリポの新しいブランチに、このブランチの pecot-github-ops.yml をコミットする
      When 利用者が次のコマンドを実行する
        """
        gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=workflow-doctor" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={}"
        """
      Then pecot-github-ops.yml の実行が 1 件あり、どれも success で終わる
      And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、result.installation.permissions.issues の値が read になる
      And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、result.installation.permissions.secrets の値が read になる
      And pecot-github-ops.yml の 1 件目の実行のログに、秘密鍵の値が出力されない

    @component-integration
    Scenario: インストールの権限に `secrets` が含まれない App でも、インストールの権限を返す
      Given pecot-github-ops.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"], "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"]}
        """
      And App のインストールに secrets の権限が無く、App のトークンを発行する step が失敗する
      When エージェントが workflow-doctor を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "actor": "maintainer", "event": {"inputs": {"operation": "workflow-doctor", "request_id": "r1", "params": "{}"}}}
        """
      Then app の job の github-ops の action が、PECOT_RESULT の ok が true の行を出力する
      And PECOT_RESULT の result.installation.permissions.contents の値が write になる
      And PECOT_RESULT の result.installation.permissions に secrets が無い
      And github-ops の action の出力に、secret の値が含まれない

    @component-integration
    Scenario: インストールの取得だけが失敗した場合も、secret と variable の登録を返す
      Given pecot-github-ops.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"], "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"]}
        """
      And GitHub が、App のインストールの取得の要求にだけエラーを返す
      When エージェントが workflow-doctor を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "actor": "maintainer", "event": {"inputs": {"operation": "workflow-doctor", "request_id": "r1", "params": "{}"}}}
        """
      Then app の job の github-ops の action が、PECOT_RESULT の ok が true の行を出力する
      And PECOT_RESULT の result.registered.variables.PECOT_WORKFLOW_APP_CLIENT_ID の値が true になる
      And PECOT_RESULT の result.registered.secrets.PECOT_WORKFLOW_APP_PRIVATE_KEY の値が true になる
      And PECOT_RESULT の result.secrets.complete の値が true になる
      And PECOT_RESULT の result に installation が無い
