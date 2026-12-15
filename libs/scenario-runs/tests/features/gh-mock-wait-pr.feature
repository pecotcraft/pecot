@component-integration
Feature: wait-pr.cjs と eval の gh の mock

  Rule: wait-pr.cjs は、mock の fixture の CI の結果を返す

    Scenario: wait-pr.cjs ci を mock の fixture で実行すると、CI_PASSED を出力する
      Given Scenario の mock の github に、PR #21 と、空の timeline の fixture がある
      And Scenario の mock の github に、PR #21 の head の commit で成功した check の fixture がある
      When 開発者が mock の gh を `PATH` の先頭にして次のコマンドを実行する
        """
        node plugins/pecot-workflow/skills/w-pr/scripts/wait-pr.cjs ci https://github.com/example-org/example-app/pull/21
        """
      Then 標準出力は `CI_PASSED` の 1 行になる
      And 終了コードは 0 になる
