Feature: テストレポートへの実行の記録の表示

  @req-allure-001
  Rule: テストレポートに、@system のシナリオを実行の記録の結果で並べる

    @component-integration
    Scenario: @eval の無いシナリオの記録は、Given・When・Then の step を持つテストになる
      Given passed の記録を持つ @system のシナリオがある
      When 利用者が次のコマンドで記録を Allure の結果にする
        """
        scenario-runs allure --project pecot-workflow --out <dir>
        """
      Then シナリオの名前の Allure の結果が `status` `passed` で書かれ、`steps` に `.feature` の Given・When・Then の文が順に並ぶ
      And `labels` の `layer` が `system`、`epic` が `pecot-workflow` になり、`start` が記録の実行日時、parameters の commit が記録の commit になる

    @component-integration
    Scenario: @eval のシナリオの記録は、通過率を結果の欄に持つ
      Given 通過率 0.67・前回の通過率 1.0 の記録を持つ @eval のシナリオがある
      When 利用者が次のコマンドで記録を Allure の結果にする
        """
        scenario-runs allure --project pecot-workflow --out <dir>
        """
      Then 結果の `parameters` に、2 つの通過率と実行の回数・閾値が書かれる
      And 2 回目の実行で通過率が変わっても、Allure が同じテストの履歴として読む

    @component-integration
    Scenario: 記録の無いシナリオは、記録が無いことを示す skipped のテストになる
      Given 記録の無い @system のシナリオがある
      When 利用者が次のコマンドで記録を Allure の結果にする
        """
        scenario-runs allure --project pecot-workflow --out <dir>
        """
      Then そのシナリオの結果が `status` `skipped` で、`statusDetails.message` が「実行の記録がありません」になる

    @system-integration
    Scenario: 変換した結果が、リリース版のテストレポートで自動テストと並ぶ
      Given pecot-workflow のタグのコミットに、@system のシナリオの記録がある
      When test-report.yml が、タグのコミットで次のテストスイートを実行してリリース版のテストレポートを作る
        """
        pnpm exec nx run pecot-workflow:test-features-records
        """
      Then レポートの epic「pecot-workflow」の下に、自動テストと並んで、@system のシナリオのテストが出る
