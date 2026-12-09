Feature: w-help

  Scenario: w-help スキルを名指しして手元のリポの状態を尋ねると、w-help スキルがエラー無く答える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And スキルの前提として、子のセッションの作業ディレクトリを git のリポにしてある
    When 利用者が次の依頼を送る
      """
      pecot の w-help スキルを使って、このリポのブランチモードと作業中の Issue を教えて
      """
    Then 子のセッションが w-help スキルを呼び出す
    And 子のセッションがエラー無く答える
