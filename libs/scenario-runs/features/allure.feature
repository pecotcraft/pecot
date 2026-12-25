Feature: scenario-runs allure

  @req-allure-001
  Rule: scenario-runs allure は、@eval の Scenario の実行の記録だけを Allure の結果にする。@system と @system-integration の Scenario の結果は書かない

    @component-integration
    Scenario: @eval でない @system の Scenario は、記録が無くても結果を書かない
      Given pecot-workflow に、@eval でない @system の Scenario と、記録のある @eval の Scenario がある
      When 利用者が次のコマンドで記録を Allure の結果にする
        """
        scenario-runs allure --project pecot-workflow --out <dir>
        """
      Then @eval の Scenario の結果だけが書かれ、@system の Scenario の結果は書かれない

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
    Scenario: 記録の無い @eval の Scenario は、記録が無いことを示す skipped のテストになる
      Given pecot-workflow に、記録の無い @eval の Scenario がある
      When 利用者が次のコマンドで記録を Allure の結果にする
        """
        scenario-runs allure --project pecot-workflow --out <dir>
        """
      Then そのシナリオの結果が `status` `skipped` で、`statusDetails.message` が「実行の記録がありません」になる

    @system-integration
    Scenario: 変換した結果が、リリース版のテストレポートで自動テストと並ぶ
      Given pecot-workflow のタグのコミットに、@eval のシナリオの記録がある
      When test-report.yml が、タグのコミットで次のテストスイートを実行してリリース版のテストレポートを作る
        """
        pnpm exec nx run pecot-workflow:eval-records
        """
      Then レポートの epic「pecot-workflow」の下に、自動テストと並んで、@eval のシナリオのテストが出る

  @req-allure-002
  Rule: scenario-runs allure は、1 つの Scenario に記録が複数あるとき、最後に実行した記録を Allure の結果にする

    @component-integration
    Scenario: 2 つの PR の記録がマージされた main では、後から実行した記録がテストレポートに出力される
      Given main に w-pr の @eval の記録が 2 つあり、10 時に実行した記録の通過率は 1、11 時に実行した記録の通過率は 0.67 になっている
      When 開発者が次のコマンドで eval-records を実行する
        """
        pnpm exec nx run pecot-workflow:eval-records
        """
      Then w-pr の @eval の結果は失敗になり、通過率は 0.67 になる
