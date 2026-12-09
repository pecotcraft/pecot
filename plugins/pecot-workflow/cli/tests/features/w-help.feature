@e2e @eval
Feature: w-help

  Scenario: pecot の使い方を尋ねると、w-help スキルが呼び出されてエラー無く答える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼を送る
      """
      pecot の使い方を教えてください。ボードの Ready と Blocked はどう違い、Ready のタスクにはどうやって着手すればよいですか。
      """
    Then 子のセッションが w-help スキルを呼び出す
    And 子のセッションがエラー無く答える
