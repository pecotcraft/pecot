@system-integration
Feature: リリースの前の再実行の残ったシナリオの表示

  @req-release-summary-001
  Rule: release.yml の dry-run は、再実行の残ったシナリオを単位ごとに分けて job summary へ出し、リリースは止めない

    Scenario: 再実行の残ったシナリオが、単位ごとに場所と理由つきで出る
      Given pecot-workflow に、記録の無いシナリオと、読み込んだファイルの変わった @eval のシナリオがある
      When 利用者が release.yml を次の入力で起動する
        """
        dry-run=true
        """
      Then job summary の「再実行の残ったシナリオ」の節で、pecot-workflow の見出しの下に 2 つのシナリオが `.feature` の場所と理由つきで並ぶ
      And artifact `release-plan` の `summary.md` にも、同じ節が入る
      And dry-run は成功で終わる

    Scenario: 再実行の残ったシナリオが無い単位は「なし」と出る
      Given pecot-tools では、@system のシナリオがすべて記録を持ち、読み込んだファイルも変わっていない
      When 利用者が release.yml を次の入力で起動する
        """
        dry-run=true
        """
      Then job summary の pecot-tools の見出しの下に「なし」と出る

    Scenario: 再実行の残ったシナリオを求められないときも、dry-run は案を出して成功で終わる
      Given pecot-workflow の記録のファイルが、JSON として読めない
      When 利用者が release.yml を次の入力で起動する
        """
        dry-run=true
        """
      Then 「再実行の残ったシナリオ」の節に、求められなかったことと、エラーの 1 行が出る
      And dry-run は成功で終わる
