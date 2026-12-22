@system-integration @sandbox
Feature: pecot-board-sync

  Scenario: 鍵の変数が無いリポで pecot-board-sync.yml を起動すると、sync の job を飛ばし、run は失敗しない
    Given pecot-sandbox の新しいブランチに、このブランチの pecot-board-sync.yml をコミットする
    And pecot-sandbox の変数 PECOT_BOARD_SYNC_APP_CLIENT_ID を Scenario の間だけ削除する
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-board-sync.yml/dispatches" -f ref="$CUJ_REF"
      """
    Then pecot-board-sync.yml の実行が、workflow_dispatch の契機で失敗せずに終わる
    And pecot-board-sync.yml の実行で、sync の job が skipped になる
