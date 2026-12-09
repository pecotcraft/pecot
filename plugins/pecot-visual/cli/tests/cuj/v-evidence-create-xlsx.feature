Feature: v-evidence

  Scenario: 画像とタイトルを示して作業エビデンスを頼むと、evidence_create が xlsx を書き出す
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーに、作業エビデンスにする PNG が 3 枚ある
    When 利用者が本番の作業で次の発言を順に送った
      """
      <1 枚目の PNG>、<2 枚目の PNG>、<3 枚目の PNG> を、題『<題>』の作業エビデンスの xlsx にまとめて
      ---
      既定のまま作ってください
      """
    Then 子のセッションが v-evidence スキルを呼び出す
    And 作業エビデンスの evidence_create がエラー無く xlsx を書き出す
