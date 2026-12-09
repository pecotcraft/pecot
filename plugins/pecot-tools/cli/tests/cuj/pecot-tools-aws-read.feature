Feature: pecot-tools

  Scenario: S3 のバケットの一覧を頼むと、aws_s3_ls がエラー無くバケットの一覧を返す
    Given 利用者がクラウドのスレッドで pecot-tools を読み込んでいる
    And 本番の作業の前提として、利用者の端末の Remote Control のセッションが pecot のプロファイルで AWS にログインしている
    When 利用者が本番の作業で次の発言を順に送った
      """
      pecot のプロファイルで S3 のバケットを一覧して
      """
    Then 子のセッションが aws_s3_ls のツールを呼び出す
    And pecot-tools の aws_s3_ls が isError でなく、バケットの一覧を返す
