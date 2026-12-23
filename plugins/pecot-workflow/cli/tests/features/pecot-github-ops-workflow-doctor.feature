@system-integration @sandbox
Feature: pecot-github-ops

  @req-pecot-github-ops-workflow-doctor-001
  Rule: github-ops の workflow-doctor は、`Unexpected input(s)` の警告を出力せずに、secret と variable の名前の一覧を返す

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
