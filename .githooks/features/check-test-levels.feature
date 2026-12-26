Feature: check-test-levels

  @req-check-test-levels-001
  Rule: check-test-levels は、test-levels.txt のテストレベルが ISTQB の 4 つの名前でなければ失敗する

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
