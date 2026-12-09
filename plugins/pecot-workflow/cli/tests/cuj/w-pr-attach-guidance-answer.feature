Feature: w-pr

  Scenario: PR の本文にスクリーンショットを載せる手順を尋ねると、pr-attach の起動と結果の読み方を答える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼を送る
      """
      クラウドのセッションで、PR の本文にスクリーンショットを載せたい。手順を教えて
      """
    Then スキルの観測で、子のセッションが参照の "pr-attachments.md" を Read で読む
    And スキルの観測で、子のセッションが参照の "github-ops.md" を Read で読む
    And スキルの観測で、子のセッションの答えに "pr-attach" が出る
