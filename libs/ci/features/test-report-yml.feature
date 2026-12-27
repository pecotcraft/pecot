Feature: test-report.yml

  @req-test-report-yml-001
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

  @req-test-report-yml-002
  Rule: テストレポートは、テスト環境につなぐ target の Scenario ごとに、その Scenario を最後に実行した結果を表示する

    @component
    Scenario: 一部の Scenario だけを実行した後も、実行しなかった Scenario の結果が表示される
      Given マージされた PR の CI が、test-features-github の Scenario のうち、1 つの Scenario だけを実行した
      When テストレポートを作成する run が、次のコマンドで、テストレポートの材料の結果を取得する
        """
        python3 libs/ci/src/test_report/dev_sources.py fetch
        """
      Then 実行した Scenario の結果は、その CI の結果になる
      And 実行しなかった Scenario の結果は、最後に実行したときの結果のまま残る

    @component
    Scenario: 削除した Scenario は、テストレポートに表示されない
      Given マージされた PR が、test-features-github が実行する Scenario を 1 つ削除している
      When テストレポートを作成する run が、次のコマンドで、テストレポートの材料の結果を取得する
        """
        python3 libs/ci/src/test_report/dev_sources.py fetch
        """
      Then 削除した Scenario の結果は、材料に残らない

  @req-test-report-yml-003
  Rule: テストレポートを作成する run は、結果の無い Scenario を、テスト環境につなぐ target でも実行する

    @component
    Scenario: 結果の無い Scenario は、テストレポートを作成する run が実行する
      Given test-features-github のテストスイートに、引き継ぐ結果が無い
      When テストレポートを作成する run が、次のコマンドで、main で実行するテストスイートを決める
        """
        python3 libs/ci/src/test_report/dev_sources.py resolve
        """
      Then main で実行するテストスイートは、test-features-github だけになる

    @component
    Scenario: リリース版のテストレポートを作成する run も、テスト環境につなぐテストスイートを実行する
      Given リリースのタグのコミットのテストスイートの表に、test-features-github がある
      When テストレポートを作成する run が、次のコマンドで、main で実行するテストスイートを決める
        """
        python3 libs/ci/src/pages_site/release_sources.py --report release
        """
      Then main で実行するテストスイートに、test-features-github が含まれる

  @req-test-report-yml-004
  Rule: テストレポートは、テストの結果を ISTQB のテストレベルで集計する

    @component-integration
    Scenario: test-levels.txt でテストレベルが system のファイルの結果は、layer のラベルが system になる
      Given project の test-levels.txt に、テストのファイルのテストレベルを system とする行がある
      When 開発者が次のコマンドを実行する
        """
        source libs/ci/src/test_report/allure-result.sh && allure_result_layer alpha/tests/a.bats "$FIXTURE"
        """
      Then layer のラベルの値として system を出力する

  @req-test-report-yml-005
  Rule: テストレポートのテストピラミッドは、テストの独立性が高い順に下からテストレベルを並べる

    @component-integration
    Scenario: テストピラミッドが、下から component・component-integration・system・system-integration の 4 段で表示される
      Given $RESULTS に、4 つのテストレベルのテストの結果が 1 件ずつある
      When 開発者が次のコマンドを実行する
        """
        pnpm exec allure generate --config libs/ci/src/test_report/allurerc.mjs --output "$REPORT" --clean "$RESULTS"
        """
      Then テストピラミッドのグラフのデータが、下から component・component-integration・system・system-integration の 4 段になる
      And Allure の既定のほかのグラフも生成される
