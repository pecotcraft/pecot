@e2e
Feature: pecot-board-sync

  Scenario: 鍵の変数が無いリポで雛形の board-sync を起動すると、sync の job を飛ばし、run は失敗しない
    Given 流す先に検証用のリポとボードを使う
    And 検証用のリポのブランチに作業ツリーの pecot-board-sync の雛形を入れる
    And 検証用のリポの変数 PECOT_BOARD_SYNC_APP_CLIENT_ID を雛形の確かめの間だけ外す
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-board-sync.yml/dispatches" -f ref="$CUJ_REF"
      """
    Then 雛形の pecot-board-sync の run が、workflow_dispatch の契機で失敗せずに終わる
    And 雛形の pecot-board-sync の run で、sync の job が skipped になる
