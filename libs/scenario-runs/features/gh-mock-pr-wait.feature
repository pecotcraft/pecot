@component-integration
Feature: pr_wait と eval の github の mock

  Rule: pr_wait は、mock の github の fixture の CI の結果を返す

    Scenario: pr_wait を mock の github の fixture で呼び出すと、CI_PASSED を返す
      Given Scenario の mock の github に、PR #21 と、空の timeline の fixture がある
      And Scenario の mock の github に、PR #21 の head の commit で成功した check の fixture がある
      When 開発者が、GitHub の API の接続先を mock の github にして、pr_wait を次の入力で呼び出す
        """
        {"mode": "ci", "pr_ref": "https://github.com/example-org/example-app/pull/21"}
        """
      Then 結果の `outcome` は `CI_PASSED` になる
