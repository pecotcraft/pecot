Feature: v-drawio

  Scenario: Azure の構成図を頼むと、v-diagram-creator に azure の DESIGN.md と ICONS.md を渡し、URL のファイルを書き出す
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼と答えを順に送る
      """
      Azure の Web アプリの構成図を draw.io で描いて
      """
    Then 子のセッションが v-drawio スキルを呼び出す
    And v-diagram-creator への指示に "architecture/azure/DESIGN.md" がある
    And v-diagram-creator への指示に "architecture/azure/ICONS.md" がある
    And 作業ディレクトリに、draw.io を開く URL のファイルができる
