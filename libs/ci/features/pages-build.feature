Feature: pages-build

  @req-pages-build-001
  Rule: pages-build は、もしリリース版のタグの commit が main に無いなら、リリース版を作成せずに失敗として終了する

    @system-integration @scenario-pages-build-001
    Scenario: 最新のリリースのタグが main に無い commit を指していると、リリース版を作成せずに失敗する
      Given プラグイン A の最新のリリースのタグが、main に無い commit を指している
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then リリース版の作成が失敗する
      And プラグイン A のタグと commit が表示される

  @req-pages-build-002
  Rule: pages-build は、リリース版のページを、プラグインと pecot-actions ごとに、正式版の最新のバージョンのタグの commit から作成する

    @system-integration @scenario-pages-build-002
    Scenario: 正式版とプレリリースのタグがあると、正式版の最新のバージョンから作成する
      Given プラグイン A に、正式版の 1.9.0 とプレリリースの 2.0.0-rc.1 のタグがある
      And プラグイン B に、正式版の 0.1.0 と 0.2.0 のタグがある
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then プラグイン A のページが、1.9.0 の commit から作成される
      And プラグイン B のページが、0.2.0 の commit から作成される
      And プラグインに共通のページが、最も新しい 0.2.0 の commit から作成される

    @system-integration @scenario-pages-build-003
    Scenario: 設定と異なる形式の新しいタグがあると、設定された形式のタグから作成する
      Given pecot-actions のタグの形式が、プラグインのタグと異なる形式に設定されている
      And pecot-actions に、設定された形式の 1.0.0 と、プラグインと同じ形式の 9.0.0 のタグがある
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then pecot-actions のページが、1.0.0 の commit から作成される

    @system @scenario-pages-build-004
    Scenario: バージョンが 1.9.0 と 1.10.0 のタグがあると、1.10.0 から作成する
      Given プラグイン A に、正式版の 1.9.0 と 1.10.0 のタグがある
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then プラグイン A のページが、1.10.0 の commit から作成される

    @system @scenario-pages-build-005
    Scenario: スキルだけの pecot-coordinator に 0.6.1 と 0.7.0 のタグがあると、pecot-coordinator のページを 0.7.0 から作成する
      Given pecot-coordinator に、正式版の 0.6.1 と 0.7.0 のタグがある
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then pecot-coordinator のページが、0.7.0 の commit から作成される
