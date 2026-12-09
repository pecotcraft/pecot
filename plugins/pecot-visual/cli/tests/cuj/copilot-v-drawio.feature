Feature: v-drawio

  Scenario: Copilot CLI で AWS の構成図を頼むと、v-drawio が起き、draw.io の URL のファイルを書き出す
    Given 利用者が Copilot CLI で pecot-visual を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼を送る
      """
      AWS の構成図を draw.io で描いて
      """
    Then 子のセッションが v-drawio スキルを呼び出す
    And 作業ディレクトリに、draw.io を開く URL のファイルができる
