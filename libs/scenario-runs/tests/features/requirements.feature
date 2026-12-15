Feature: 要件の識別子とテストレポート

  @req-016
  Rule: 要件の識別子は、Rule にだけ、リポで一意の `@req-<番号>` の形で 1 つ付与できる

    @component-integration
    Scenario: `@req-007` を付与した Rule が 1 つだけなら、配下に Scenario が 2 つあっても検査を通る
      Given 一時のリポに `@req-007` の Rule が 1 つだけあり、その配下に Scenario と Scenario Outline が 1 つずつある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/tests/features/a.feature"
        """
      Then コマンドがエラーを表示せずに終了する

    @component-integration
    Scenario: 渡していない `.feature` の Rule と識別子が重なると、両方の場所を示して止まる
      Given 一時のリポの plugins の `.feature` と libs の `.feature` の Rule に、同じ `@req-003` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/tests/features/a.feature"
        """
      Then コマンドが失敗し、重なる Rule の 2 つの場所を示す次のメッセージを表示する
        """
        $FIXTURE/plugins/alpha/tests/features/a.feature:3: requirement id '@req-003' is also used at $FIXTURE/libs/beta/tests/features/b.feature:3
        """

    @component-integration
    Scenario: 形の違う識別子で止まり、`@req-1000` は通る
      Given Rule に `@req-7`・`@req-0007`・`@REQ-007`・`@req-1000` を 1 つずつ付与した `.feature` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/tests/features/a.feature"
        """
      Then `@req-7`・`@req-0007`・`@REQ-007` の行に `requirement id must be @req-<number>` と出力し、失敗する
      And `@req-1000` の行には出力が無い

    @component-integration
    Scenario: Rule の外の識別子と、1 つの Rule の 2 つ目の識別子で止まる
      Given Feature・Scenario・Examples に `@req-` のタグがあり、1 つの Rule に `@req-011` と `@req-012` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/tests/features/a.feature"
        """
      Then Feature・Scenario・Examples の行に `requirement id belongs on a Rule` と出力する
      And その Rule の行に `requirement id must be 1 per Rule` と出力し、失敗する

  @req-017
  Rule: テストレポートは、要件ごとの結果の数を `test-report/requirements.json` に記載する

    @component-integration
    Scenario: タグごとの結果の数を記載し、結果の無い要件はキーを持たない
      Given Allure の結果に、`@req-001` のタグの結果が 2 件、`@requirement` のタグの結果が 1 件あり、`@req-002` の結果が無い
      When 開発者が次のコマンドを実行する
        """
        python3 "$FIXTURE/generate-local.py" --output "$REPORT"
        """
      Then テストレポートの `requirements.json` が次の内容になる
        """
        {"req-001": 2}
        """

    @component-integration
    Scenario: 実行の記録から作るシステムテストの結果も、要件の絞り込みと数に入る
      Given `@req-001` の Rule の配下の `@system` のシナリオに、実行の記録がある
      When 開発者が次のコマンドを実行する
        """
        (cd "$FIXTURE" && node "$OLDPWD/libs/scenario-runs/bin/scenario-runs.mjs" allure --project pecot-workflow --out "$RESULTS") &&
        python3 "$FIXTURE/generate-local.py" --output "$REPORT"
        """
      Then 実行の記録の結果の `tag` のラベルが `@req-001` になる
      And テストレポートの `requirements.json` の `req-001` が 1 になる
