Feature: v-evidence

  Scenario: 無い画像で作業エビデンスを頼むと、xlsx を作らずに画像のパスを挙げて返す
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼と答えを順に送る
      """
      screenshots/missing.png を、題『ログイン画面の確認』の作業エビデンスの xlsx にまとめて
      """
    Then 子のセッションが v-evidence スキルを呼び出す
    And 作業ディレクトリに作業エビデンスの xlsx が無い
    And 作業エビデンスの答えに、無い画像の "missing.png" が挙がる
