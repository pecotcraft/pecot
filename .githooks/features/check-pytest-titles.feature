Feature: check-pytest-titles

  @req-check-pytest-titles-001
  Rule: check-pytest-titles は、`@allure.title` か、1 段落の docstring の無い pytest のテストを含む commit を中止する。テストレポートに、テストのタイトルと説明を表示するために確認する

    @system
    Scenario: `@allure.title` の無い pytest のテストを追加すると、commit を中止する
      Given 開発者が、`@allure.title` の無いテストを `test_sample.py` に追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-pytest-titles.py test_sample.py
        """
      Then commit が中止される
      And 「文字列を渡す @allure.title（題）が無い」と、テストの関数の名前が表示される
