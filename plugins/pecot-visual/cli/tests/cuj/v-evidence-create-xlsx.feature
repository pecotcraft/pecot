Feature: v-evidence

  Scenario: 画像とタイトルを示して作業エビデンスを頼むと、evidence_create が xlsx を書き出す
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 作業ディレクトリに、作業エビデンスの PNG が 3 枚ある
    When 利用者が次の依頼と答えを順に送る
      """
      screenshots/screen-1.png、screenshots/screen-2.png、screenshots/screen-3.png を、題『ログイン画面の確認』の作業エビデンスの xlsx にまとめて
      ---
      既定のまま作ってください
      """
    Then 子のセッションが v-evidence スキルを呼び出す
    And 作業エビデンスの evidence_create がエラー無く xlsx を書き出す
