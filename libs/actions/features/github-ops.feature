Feature: github ops

  公式の GitHub のコネクタではできない操作を、GitHub に行う action です。pecot-workflow のスキルが起動した、pecot-github-ops.yml が使用します。

  @req-github-ops-001
  Rule: github-ops の workflow-doctor は、App のインストールの権限を返す

    @system-integration @github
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
      And App のインストールに secrets の権限が無く、GitHub がトークンの発行の要求にエラーを返す
      When エージェントが workflow-doctor を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "actor": "maintainer", "event": {"inputs": {"operation": "workflow-doctor", "request_id": "r1", "params": "{}"}}}
        """
      Then app の job の github-ops の action が、PECOT_RESULT の ok が true の行を出力する
      And PECOT_RESULT の result.installation.permissions.contents の値が write になる
      And PECOT_RESULT の result.installation.permissions に secrets が無い
      And github-ops の action の出力に、secret の値が含まれない

    @component-integration @sandbox-exclusive
    Scenario: GitHub がインストールの取得の要求に毎回エラーを返す場合は、名前の一覧を取得せずに、secret と variable の登録の有無を返す
      Given pecot-github-ops.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"], "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"]}
        """
      And GitHub が App のインストールの取得の要求にだけ、3 回とも 500 のエラーを返す
      When エージェントが workflow-doctor を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "actor": "maintainer", "event": {"inputs": {"operation": "workflow-doctor", "request_id": "r1", "params": "{}"}}}
        """
      Then app の job の github-ops の action が、PECOT_RESULT の ok が true の行を出力する
      And PECOT_RESULT の result.registered.variables.PECOT_WORKFLOW_APP_CLIENT_ID の値が true になる
      And PECOT_RESULT の result.registered.secrets.PECOT_WORKFLOW_APP_PRIVATE_KEY の値が true になる
      And PECOT_RESULT の result.secrets.complete の値が false になる
      And PECOT_RESULT の result.variables.complete の値が false になる
      And PECOT_RESULT の result に installation が無い
      And GitHub が、App のインストールの取得の要求を 3 回受ける
      And github-ops の action の出力に、インストールの取得のエラーの内容が 1 行で出力される

  @req-github-ops-002
  Rule: github-ops の workflow-doctor は、`Unexpected input(s)` の警告を出力せずに、secret と variable の名前の一覧を返す

    @system-integration @github @sandbox-exclusive
    Scenario: workflow-doctor を起動すると、警告が表示されずに、secret と variable の名前の一覧を返す
      Given テスト環境のリポの新しいブランチに、このブランチの pecot-github-ops.yml をコミットする
      When 利用者が次のコマンドを実行する
        """
        gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=workflow-doctor" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={}"
        """
      Then pecot-github-ops.yml の実行が 1 件あり、どれも success で終わる
      And pecot-github-ops.yml の実行で、app の job だけが動く
      And pecot-github-ops.yml の 1 件目の実行の Annotations に、"permission-actions-variables" の警告が表示されない
      And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、result.secrets.complete の値が true になる
      And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、result.variables.complete の値が true になる
