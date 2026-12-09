Feature: w-help

  Scenario: w-help スキルを名指しして手元のリポの状態を尋ねると、w-help スキルがエラー無く答える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが pecotcraft/pecot の clone にある
    When 利用者が本番の作業で次の発言を順に送った
      """
      pecot の w-help スキルを使って、このリポのブランチモードと作業中の Issue を教えて
      """
    Then 子のセッションが w-help スキルを呼び出す
    And 子のセッションがエラー無く答える
