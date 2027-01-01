Feature: nx-env-inputs

  @req-nx-env-inputs-001
  Rule: nx-env-inputs は、`plugins`・`libs`・`actions` のファイルで使用する環境変数を nx の `inputs` に宣言していないと、push を中止する。環境変数の値だけを変更したテストスイートと lint が、前回の結果を使用しないようにする。理由を記載して免除の一覧に追加した環境変数は、宣言していなくても中止しない

    @system-integration @scenario-nx-env-inputs-001
    Scenario: `inputs` に宣言していない環境変数を使用する処理を追加すると、push を中止する
      Given ブランチで、環境変数 `PECOT_SAMPLE_FLAG` を使用する処理を pecot-tools に追加している
      And nx の `inputs` に、`PECOT_SAMPLE_FLAG` の宣言が無い
      And 免除の一覧に、`PECOT_SAMPLE_FLAG` が無い
      When 開発者が、ブランチを push する
      Then push が中止される
      And `PECOT_SAMPLE_FLAG` が表示される
