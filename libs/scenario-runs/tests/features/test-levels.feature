Feature: ISTQB のテストレベル

  @req-test-levels-004
  Rule: テストレベルはテストの役割で決める。システムテストは、外部のシステムの影響を受けずに製品自身の振る舞いを確かめ、システム統合テストは、外部のシステムの実物かテスト環境とつないでやり取りが通ることを確かめる

  @req-test-levels-005
  Rule: システム統合テストは、製品が外部のシステムとやり取りする操作の種類ごとに作り、実物が製品の想定どおりに受け付けて返すことと、製品が中身で動きを変えるエラーを実物が想定どおりに返すことを確かめる。製品の結果を外部のシステムが作る操作（Chromium・LibreOffice での描画、Sphinx でのサイトの生成、jq のフィルタ）は、実物が返す出力の中身も確かめる

  @req-test-levels-008
  Rule: システムテストは、外部のシステムをすべてテストダブルに替える。テストが作った一時のリポや模擬の registry で動かすときも、git・npm・pnpm などの実物を使わない

  @req-test-levels-006
  Rule: 製品が外部のシステムとやり取りする機能は、システム統合テストで必ず確かめる

  @req-test-levels-001
  Rule: .feature の Scenario は、テストレベルのタグに ISTQB の名前だけを使用する

    @component-integration
    Scenario: タグ @system の Scenario は、check-features を通過する
      Given テストレベルのタグが @system の 1 つだけの Scenario を含む .feature がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs "$FIXTURE/sample.feature"
        """
      Then コマンドがエラーを表示せずに終了する

    @component-integration
    Scenario: タグ @e2e の Scenario は、check-features で失敗する
      Given テストレベルのタグが @e2e だけの Scenario を含む .feature がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs "$FIXTURE/sample.feature"
        """
      Then コマンドが失敗し、次のメッセージを表示する
        """
        scenario needs exactly 1 test level tag of @component, @component-integration, @system-integration, @system; found none
        """

    @component-integration
    Scenario: タグ @eval と @component の Scenario は、check-features で失敗する
      Given タグが @component と @eval の Scenario を含む .feature がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs "$FIXTURE/sample.feature"
        """
      Then コマンドが失敗し、次のメッセージを表示する
        """
        @eval is allowed only with @system
        """

  @req-test-levels-002
  Rule: テスト環境につなぐ target は、test-features-sandbox と test-features-aws の 2 つとする。この target を持つ project は、システムテストとシステム統合テストの Scenario を、その target だけで実行する

    @component-integration
    Scenario: テスト環境につなぐ target は @system の Scenario だけを実行する
      Given タグ @system の Scenario と、失敗する @component-integration の Scenario が 1 つずつある
      When 開発者が次のコマンドを実行する
        """
        node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE"
        """
      Then 1 つの Scenario だけが実行され、パスする

    @component-integration
    Scenario: テスト環境につなぐ target は @system-integration の Scenario も実行する
      Given タグ @system の Scenario と、タグ @system-integration の Scenario が 1 つずつある
      When 開発者が次のコマンドを実行する
        """
        node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE"
        """
      Then 2 つの Scenario が実行され、パスする

    @component-integration
    Scenario: テスト環境につなぐ target を持つ project の test-features は @system の Scenario を実行しない
      Given タグ @component-integration の Scenario と、失敗する @system の Scenario が 1 つずつある
      When 開発者が、次の target のどれかを持つ各 project で、test-features のコマンドを設定のファイルだけ試しのものに替えて実行する
        """
        test-features-sandbox
        test-features-aws
        """
      Then どの project でも、1 つの Scenario だけが実行され、パスする

    @component-integration
    Scenario: テスト環境につなぐ target を持つ project の test-features は @system-integration の Scenario を実行しない
      Given タグ @component-integration の Scenario と、失敗する @system-integration の Scenario が 1 つずつある
      When 開発者が、次の target のどれかを持つ各 project で、test-features のコマンドを設定のファイルだけ試しのものに替えて実行する
        """
        test-features-sandbox
        test-features-aws
        """
      Then どの project でも、1 つの Scenario だけが実行され、パスする

  @req-test-levels-007
  Rule: テスト環境のリポとボードにつなぐ Scenario（@sandbox）は、タグが @system-integration でなければ check-features で失敗する

    @component-integration
    Scenario: タグ @sandbox と @system の Scenario は、check-features で失敗する
      Given タグ @sandbox と @system を持つ Scenario の .feature がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs "$FIXTURE/sample.feature"
        """
      Then コマンドが失敗し、次のメッセージを表示する
        """
        @sandbox is allowed only with @system-integration
        """

  @req-test-levels-003
  Rule: テストレポートは、テストの結果を ISTQB のテストレベルで集計する

    @component-integration
    Scenario: test-levels.txt でテストレベルが system のファイルの結果は、layer のラベルが system になる
      Given project の test-levels.txt に、テストのファイルのテストレベルを system とする行がある
      When 開発者が次のコマンドを実行する
        """
        source libs/ci/src/test_report/allure-result.sh && allure_result_layer alpha/tests/a.bats "$FIXTURE"
        """
      Then layer のラベルの値として system を出力する

    @component-integration
    Scenario: タグ @system の Scenario の結果は、layer のラベルが system になる
      Given タグ @system の Scenario があり、Allure の結果を書く設定がある
      When 開発者が次のコマンドを実行する
        """
        node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE"
        """
      Then Allure の結果の layer のラベルが system になる

    @component-integration
    Scenario: test-levels.txt のテストレベルが e2e の行は、check-test-levels で失敗する
      Given project の test-levels.txt に、テストレベルが e2e の行がある
      When 開発者が次のコマンドを実行する
        """
        python3 .githooks/pre-commit/check-test-levels.py --root "$FIXTURE"
        """
      Then コマンドが失敗し、次のメッセージを表示する
        """
        error: alpha/test-levels.txt:1: test level 'e2e' is not one of component, component-integration, system-integration, system
        """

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
