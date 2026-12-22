@system-integration @sandbox
Feature: pecot-github-ops

  Scenario: repo-settings を起動すると、ok を返し、テスト環境のリポの設定のずれが 0 件になる
    Given テスト環境のリポの新しいブランチに、このブランチの pecot-github-ops.yml をコミットする
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=repo-settings" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={}"
      """
    Then pecot-github-ops.yml の実行が 1 件あり、どれも success で終わる
    And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、ok の値が true になる
    And Scenario の後に、sandbox-ops の diff でテスト環境のリポの設定のずれが 0 件になる
