Feature: v-drawio

  Scenario: AWS の構成図を頼むと、v-diagram-creator に aws の DESIGN.md を渡し、draw.io の URL のファイルを書き出す
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    When 利用者が次の依頼と答えを順に送る
      """
      S3・Lambda・DynamoDB を使う AWS の構成図を draw.io で描いて
      """
    Then 子のセッションが v-drawio スキルを呼び出す
    And v-diagram-creator への指示に "architecture/aws/DESIGN.md" がある
    And drawio_create が、draw.io を開く URL の .html のファイルをエラー無く書き出す
