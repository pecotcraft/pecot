Feature: 要件の識別子とテストレポート

  @req-requirements-001
  Rule: 要件の識別子は、Rule にだけ、`@req-<.feature のファイル名>-<番号>` の形で 1 つ付与でき、識別子はリポで一意にする

    @component-integration
    Scenario: `@req-a-001` を付与した Rule が 1 つだけなら、配下に Scenario が 2 つあっても検査を通る
      Given 一時のリポの `a.feature` に `@req-a-001` の Rule が 1 つだけあり、その配下に Scenario と Scenario Outline が 1 つずつある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/tests/features/a.feature"
        """
      Then コマンドがエラーを表示せずに終了する

    @component-integration
    Scenario: 別々の .feature の Rule が同じ番号を使っても、検査が成功する
      Given 一時のリポの plugins の `a.feature` の Rule に `@req-a-001` があり、libs の `b.feature` の Rule に `@req-b-001` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/tests/features/a.feature"
        """
      Then コマンドがエラーを表示せずに終了する

    @component-integration
    Scenario: 識別子のファイル名が、Rule のある .feature の名前と違うと止まる
      Given 一時のリポの `a.feature` の Rule に `@req-b-001` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/tests/features/a.feature"
        """
      Then `@req-b-001` の行に `requirement id must be @req-a-<number>` と出力し、失敗する

    @component-integration
    Scenario: 名前が同じ 2 つの .feature の Rule の識別子が重なると、両方の場所を表示して止まる
      Given 一時のリポの plugins の `a.feature` と libs の `a.feature` の Rule に、同じ `@req-a-003` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/tests/features/a.feature"
        """
      Then コマンドが失敗し、重なる Rule の 2 つの場所を示す次のメッセージを表示する
        """
        $FIXTURE/plugins/alpha/tests/features/a.feature:3: requirement id '@req-a-003' is also used at $FIXTURE/libs/beta/tests/features/a.feature:3
        """

    @component-integration
    Scenario: 英小文字・数字・`_`・`-` のほかの文字を名前に含む .feature の識別子で止まる
      Given 一時のリポの `W-foo.feature` の Rule に `@req-W-foo-001` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/tests/features/W-foo.feature"
        """
      Then `@req-W-foo-001` の行に `requirement id needs a .feature name of a-z, 0-9, _ and -` と出力し、失敗する

    @component-integration
    Scenario: 形式の誤った識別子で止まり、`@req-a-1000` では止まらない
      Given `a.feature` の Rule に `@req-a-7`・`@req-a-0007`・`@REQ-a-007`・`@req-007`・`@req-a-1000` を 1 つずつ付与している
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/tests/features/a.feature"
        """
      Then `@req-a-7`・`@req-a-0007`・`@REQ-a-007`・`@req-007` の行に `requirement id must be @req-a-<number>` と出力し、失敗する
      And `@req-a-1000` の行には出力が無い

    @component-integration
    Scenario: Rule の外の識別子と、1 つの Rule の 2 つ目の識別子で止まる
      Given Feature・Scenario・Examples に `@req-` のタグがあり、1 つの Rule に `@req-a-011` と `@req-a-012` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/tests/features/a.feature"
        """
      Then Feature・Scenario・Examples の行に `requirement id belongs on a Rule` と出力する
      And その Rule の行に `requirement id must be 1 per Rule` と出力し、失敗する

  @req-requirements-002
  Rule: テストレポートは、要件ごとの結果の数を `test-report/requirements.json` に記載する

    @component-integration
    Scenario: ファイル名を含む識別子ごとに結果の数を記載し、結果の無い要件のキーは記載しない
      Given Allure の結果に、`@req-a-001` のタグの結果が 2 件、`@requirement` のタグの結果が 1 件あり、`@req-a-002` の結果が無い
      When 開発者が次のコマンドを実行する
        """
        python3 "$FIXTURE/generate-local.py" --output "$REPORT"
        """
      Then テストレポートの `requirements.json` が次の内容になる
        """
        {"req-a-001": 2}
        """

    @component-integration
    Scenario: 実行の記録から作る @eval のシナリオの結果も、要件の絞り込みと数に入る
      Given `@req-sample-001` の Rule の配下の `@eval` のシナリオに、実行の記録がある
      When 開発者が次のコマンドを実行する
        """
        (cd "$FIXTURE" && node "$OLDPWD/libs/scenario-runs/bin/scenario-runs.mjs" allure --project pecot-workflow --out "$RESULTS") &&
        python3 "$FIXTURE/generate-local.py" --output "$REPORT"
        """
      Then 実行の記録の結果の `tag` のラベルが `@req-sample-001` になる
      And テストレポートの `requirements.json` の `req-sample-001` が 1 になる
