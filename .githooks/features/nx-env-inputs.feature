Feature: nx-env-inputs

  @req-nx-env-inputs-001
  Rule: nx-env-inputs は、`plugins`・`libs`・`actions` のファイルで使用する環境変数を nx の `inputs` に宣言していないと、push を中止する。環境変数の値だけを変更したテストスイートと lint が、前回の結果を使用しないようにする。理由を記載して免除の一覧に追加した環境変数は、宣言していなくても中止しない

    @system-integration
    Scenario: 宣言していない環境変数を使用する処理を追加すると、push を中止する
      Given ブランチが、`process.env.PECOT_SAMPLE_FLAG` を使用する処理を `plugins/pecot-tools/cli/src/` に追加している
      And `nx.json` の `inputs` にも、免除の一覧にも、`PECOT_SAMPLE_FLAG` が無い
      When 開発者が `git push` を実行する
        """
        .githooks/pre-push/check-nx-env-inputs.sh
        """
      Then push が中止される
      And `PECOT_SAMPLE_FLAG` が表示される
