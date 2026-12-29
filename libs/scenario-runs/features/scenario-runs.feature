Feature: scenario-runs

  @req-scenario-runs-001
  Rule: scenario-runs select は、現在のファイルと一致する記録が 1 つも無い eval を、`no-record`・`changed`・`unknown-files` のどれかの理由とともに出力する

    @system
    Scenario: 記録の無い eval を、理由 `no-record` で出力する
      Given 一時のリポジトリに、実行の記録の無い w-pr の eval のシナリオがある
      When 開発者が次のコマンドを、一時のリポジトリで実行する
        """
        scenario-runs select --project pecot-workflow
        """
      Then 出力に、w-pr の eval が理由 `no-record` で含まれる

    @system-integration
    Scenario: 記録の後にスキルを変更した eval を、理由 `changed` で出力する
      Given 一時のリポジトリの w-pr の eval に実行の記録があり、記録の後に、読み込まれた SKILL.md を変更している
      When 開発者が次のコマンドを、一時のリポジトリで実行する
        """
        scenario-runs select --project pecot-workflow
        """
      Then 出力に、w-pr の eval が理由 `changed` で含まれる

    @system
    Scenario: 記録の後に `references/after-merge.md` を削除すると、w-pr の eval を理由 `changed` とともに出力する
      Given リポジトリに、SKILL.md と `references/after-merge.md` を読み込んだ w-pr の eval の記録がある
      And 記録の後に、開発者が `references/after-merge.md` を削除した
      When 開発者が次のコマンドを、一時のリポジトリで実行する
        """
        scenario-runs select --project pecot-workflow
        """
      Then w-pr の eval が、理由 `changed` とともに出力される

    @system
    Scenario: 読み込まれたファイルが不明の記録だけがある eval を、理由 `unknown-files` で出力する
      Given 一時のリポジトリの w-pr の eval に、読み込まれたファイルを不明と記載した記録が 1 つある
      When 開発者が次のコマンドを、一時のリポジトリで実行する
        """
        scenario-runs select --project pecot-workflow
        """
      Then 出力に、w-pr の eval が理由 `unknown-files` で含まれる

    @system-integration
    Scenario: 現在のファイルと一致する記録があれば、後から実行した記録があっても出力しない
      Given 一時のリポジトリの w-pr の eval に記録が 2 つあり、10 時の記録は現在のファイルと一致し、11 時の記録は現在の SKILL.md と一致しない
      When 開発者が次のコマンドを、一時のリポジトリで実行する
        """
        scenario-runs select --project pecot-workflow
        """
      Then 出力に、w-pr の eval は含まれない

    @system
    Scenario: eval でないシナリオは、記録が無くても出力しない
      Given 一時のリポジトリに、実行の記録の無い w-pr の eval のシナリオと、eval でない @system のシナリオがある
      When 開発者が次のコマンドを、一時のリポジトリで実行する
        """
        scenario-runs select --project pecot-workflow
        """
      Then 出力に、eval でないシナリオは含まれない

  @req-scenario-runs-002
  Rule: scenario-runs prune は、`.feature` にあるシナリオの記録を、シナリオごとに 1 つ（コミットされたファイルと一致する記録を優先）を除いて削除する

    @system
    Scenario: コミットされた SKILL.md と一致する 10 時の記録と、一致しない 11 時の記録があると、11 時の記録だけを削除する
      Given リポジトリに、コミットされた SKILL.md と一致する、w-pr の eval の 10 時の記録がある
      And リポジトリに、コミットされた SKILL.md と一致しない、w-pr の eval の 11 時の記録がある
      When 開発者が次のコマンドを、一時のリポジトリで実行する
        """
        scenario-runs prune
        """
      Then 11 時の記録が削除される
      And 10 時の記録が削除されない

  @req-scenario-runs-005
  Rule: scenario-runs prune は、`.feature` に無いシナリオの記録を、すべて削除する

    @system-integration
    Scenario: `.feature` から削除したシナリオの記録が 2 つあると、2 つとも削除する
      Given リポジトリに、`.feature` にある w-pr の eval の記録が 1 つある
      And リポジトリに、`.feature` から削除したシナリオの記録が 2 つある
      When 開発者が次のコマンドを、一時のリポジトリで実行する
        """
        scenario-runs prune
        """
      Then `.feature` から削除したシナリオの記録が、2 つとも削除される
      And w-pr の eval の記録が削除されない

  @req-scenario-runs-003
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

  @req-scenario-runs-004
  Rule: scenario-runs allure は、1 つの Scenario に記録が複数あるとき、最後に実行した記録を Allure の結果にする

    @component-integration
    Scenario: 2 つの PR の記録がマージされた main では、後から実行した記録がテストレポートに出力される
      Given main に w-pr の @eval の記録が 2 つあり、10 時に実行した記録の通過率は 1、11 時に実行した記録の通過率は 0.67 になっている
      When 開発者が次のコマンドで eval-records を実行する
        """
        pnpm exec nx run pecot-workflow:eval-records
        """
      Then w-pr の @eval の結果は失敗になり、通過率は 0.67 になる
