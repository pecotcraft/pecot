Feature: ドキュメントサイトの公開

  @REPO-WORKFLOW-DOCS_SITE-001
  Rule: pages-build は、もしリリース版のタグの commit が main に無いなら、リリース版を作成せずに失敗として終了する

    @system-integration @REPO-WORKFLOW-DOCS_SITE-001-001
    Scenario: 最新のリリースのタグが main に無い commit を指していると、リリース版を作成せずに失敗する
      Given プラグイン A の最新のリリースのタグが、main に無い commit を指している
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then リリース版の作成が失敗する
      And プラグイン A のタグと commit が表示される

  @REPO-WORKFLOW-DOCS_SITE-002
  Rule: pages-build は、リリース版のページを、プラグインと pecot-actions ごとに、正式版の最新のバージョンのタグの commit から作成する

    @system-integration @REPO-WORKFLOW-DOCS_SITE-002-001
    Scenario: 正式版とプレリリースのタグがあると、正式版の最新のバージョンから作成する
      Given プラグイン A に、正式版の 1.9.0 とプレリリースの 2.0.0-rc.1 のタグがある
      And プラグイン B に、正式版の 0.1.0 と 0.2.0 のタグがある
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then プラグイン A のページが、1.9.0 の commit から作成される
      And プラグイン B のページが、0.2.0 の commit から作成される
      And プラグインに共通のページが、最も新しい 0.2.0 の commit から作成される

    @system-integration @REPO-WORKFLOW-DOCS_SITE-002-002
    Scenario: 設定と異なる形式の新しいタグがあると、設定された形式のタグから作成する
      Given pecot-actions のタグの形式が、プラグインのタグと異なる形式に設定されている
      And pecot-actions に、設定された形式の 1.0.0 と、プラグインと同じ形式の 9.0.0 のタグがある
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then pecot-actions のページが、1.0.0 の commit から作成される

    @system @REPO-WORKFLOW-DOCS_SITE-002-003
    Scenario: バージョンが 1.9.0 と 1.10.0 のタグがあると、1.10.0 から作成する
      Given プラグイン A に、正式版の 1.9.0 と 1.10.0 のタグがある
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then プラグイン A のページが、1.10.0 の commit から作成される

    @system @REPO-WORKFLOW-DOCS_SITE-002-004
    Scenario: スキルだけの pecot-coordinator に 0.6.1 と 0.7.0 のタグがあると、pecot-coordinator のページを 0.7.0 から作成する
      Given pecot-coordinator に、正式版の 0.6.1 と 0.7.0 のタグがある
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then pecot-coordinator のページが、0.7.0 の commit から作成される

  @REPO-WORKFLOW-DOCS_SITE-003
  Rule: 公開の実行中に開発者が更新した内容を、次の公開ですべて公開する

  @REPO-WORKFLOW-DOCS_SITE-004
  Rule: `pages-publish.yml` は、公開したプレビューのすべての PR に、成功の `pages / preview` を表示する

    @system-integration @github @REPO-WORKFLOW-DOCS_SITE-004-001
    Scenario: `pages / preview` の無い PR のプレビューを公開すると、PR に成功の `pages / preview` を表示する
      Given GitHub に、`pages / preview` の無い、開いている PR がある
      When GitHub が、その PR のプレビューの公開を開始する
      Then その PR に、成功の `pages / preview` が表示される
      And `pages / preview` のリンク先が、その PR のプレビューになる

  @REPO-WORKFLOW-DOCS_SITE-005
  Rule: テストの添付ファイルの HTML に、ドキュメントサイトに無いファイルへのリンクがあっても、テストレポートを公開する

  @REPO-WORKFLOW-DOCS_SITE-006
  Rule: 定義書かテストレポートの内容が、公開の前の検査で誤りと判定されると、`pages-deploy` の実行を失敗にし、誤りの内容をログに表示する

    @system-integration @REPO-WORKFLOW-DOCS_SITE-006-001
    Scenario: リンク先の無いリンクが開発版にあると、開発版を保管せずに失敗する
      Given 開発版に、公開されていないプレビューへのリンクがある
      And 保管用のブランチが無い
      When GitHub が、開発版の保管を開始する
      Then 開発版の保管が失敗する
      And リンク先の無いリンクが表示される
      And 保管用のブランチが作成されない

    @system-integration @REPO-WORKFLOW-DOCS_SITE-006-002
    Scenario: シンボリックリンクが開発版にあると、開発版を保管せずに失敗する
      Given 開発版に、シンボリックリンクがある
      And 保管用のブランチが無い
      When GitHub が、開発版の保管を開始する
      Then 開発版の保管が失敗する
      And シンボリックリンクがあることを示すメッセージが表示される
      And 保管用のブランチが作成されない

  @REPO-WORKFLOW-DOCS_SITE-007
  Rule: ドキュメントサイトの開発版を、公開済みの commit より古い commit の内容に戻さない

    @system-integration @REPO-WORKFLOW-DOCS_SITE-007-001
    Scenario: 保管済みの開発版より古い commit の開発版の保管を開始すると、保管せずに正常に終了する
      Given 保管用のブランチに、main の新しい commit の開発版が保管されている
      When GitHub が、それより古い commit の開発版の保管を開始する
      Then 開発版の保管が正常に終了する
      And 保管済みの開発版より古いことが表示される
      And 保管用のブランチの内容が変わらない

    @system-integration @REPO-WORKFLOW-DOCS_SITE-007-002
    Scenario: テストレポートが保管されていないと、保管済みの定義書より古い commit のテストレポートも保管する
      Given 保管用のブランチに、main の新しい commit の開発版が保管されている
      And 保管用のブランチに、開発版のテストレポートが無い
      When GitHub が、それより古い commit のテストレポートの保管を開始する
      Then テストレポートが保管される

  @REPO-WORKFLOW-DOCS_SITE-008
  Rule: マージかクローズした PR のプレビューを、ドキュメントサイトから削除する

    @system-integration @REPO-WORKFLOW-DOCS_SITE-008-001
    Scenario: クローズした PR のプレビューがあるときにほかの PR のプレビューを保管すると、クローズした PR のプレビューを削除する
      Given 保管用のブランチに、開発版が保管されている
      And 保管用のブランチに、PR #5 のプレビューが保管されている
      And 開いている PR が、PR #12 だけになっている
      When GitHub が、PR #12 のプレビューの保管を開始する
      Then PR #12 のプレビューが保管される
      And PR #5 のプレビューが削除される
      And 開発版の内容が変わらない

    @system-integration @REPO-WORKFLOW-DOCS_SITE-008-002
    Scenario: PR をクローズすると、その PR のプレビューを削除する
      Given 保管用のブランチに、開いている PR のプレビューが保管されている
      When 開発者が、その PR をクローズする
      Then その PR のプレビューが削除される

  @REPO-WORKFLOW-DOCS_SITE-009
  Rule: ドキュメントサイトの公開は、公開した内容が配信されたことを確認してから、成功で終了する

    @system @REPO-WORKFLOW-DOCS_SITE-009-001
    Scenario: 公開した内容が配信されないと、公開を 1 回やり直して失敗する
      Given GitHub Pages が、公開の要求に成功を返す
      And ドキュメントサイトが、前に公開した内容を返し続ける
      When GitHub が、公開した内容の配信の確認を開始する
      Then 公開が 1 回やり直される
      And ドキュメントサイトの公開が失敗する
      And 公開した内容が配信されないことを示すメッセージが表示される

  @REPO-WORKFLOW-DOCS_SITE-010
  Rule: pages-deploy は、もし開発版の commit が main に無いなら、開発版を保管しない

    @system-integration @REPO-WORKFLOW-DOCS_SITE-010-001
    Scenario: main に無い commit の開発版の保管を開始すると、保管しない
      Given 保管用のブランチに、main の新しい commit の開発版が保管されている
      And 別の開発版の commit が、main に無い
      When GitHub が、その commit の開発版の保管を開始する
      Then 開発版の commit が main に無いことが表示される
      And 保管用のブランチの内容が変わらない

  @REPO-WORKFLOW-DOCS_SITE-011
  Rule: pages-deploy は、開発版を保管すると、同時に追加されたほかの保管の内容を上書きしない

    @system-integration @REPO-WORKFLOW-DOCS_SITE-011-001
    Scenario: 開発版の保管の途中で PR のプレビューが追加されると、開発版とプレビューを両方とも保管する
      Given 開発版の保管の途中で、保管用のブランチに PR #9 のプレビューが追加される
      When GitHub が、開発版の保管を開始する
      Then 2 回目の試行で、開発版が保管される
      And PR #9 のプレビューが、保管用のブランチに残る

    @system @REPO-WORKFLOW-DOCS_SITE-011-002
    Scenario: 開発版の保管の途中で PR のプレビューが 2 回連続して追加されると、開発版と 2 つのプレビューをすべて保管する
      Given 開発版の 1 回目の保管の途中で、保管用のブランチに PR #9 のプレビューが追加される
      And 開発版の 2 回目の保管の途中で、保管用のブランチに PR #10 のプレビューが追加される
      When GitHub が、開発版の保管を開始する
      Then 3 回目の試行で、開発版が保管される
      And PR #9 のプレビューが、保管用のブランチに残る
      And PR #10 のプレビューが、保管用のブランチに残る

  @REPO-WORKFLOW-DOCS_SITE-012
  Rule: ドキュメントサイトは、このリポジトリの、ドキュメントサイトとテストレポートのワークフローの実行が作成した内容だけを公開する

    @system-integration @github @REPO-WORKFLOW-DOCS_SITE-012-001
    Scenario: 保管用のブランチが無いと、ブランチを作成して、main の実行が作成した開発版を保管する
      Given GitHub に、ドキュメントサイトの保管用のブランチが無い
      And main の実行が、開発版のドキュメントサイトを作成している
      When GitHub が、開発版の保管を開始する
      Then GitHub に、保管用のブランチが作成される
      And GitHub の保管用のブランチの開発版が、main の実行で作成された開発版と一致する

    @system-integration @REPO-WORKFLOW-DOCS_SITE-012-002
    Scenario: fork のリポジトリの実行が開発版を作成すると、その開発版を保管しない
      Given fork のリポジトリの実行が、開発版のドキュメントサイトを作成している
      When GitHub が、開発版の保管を開始する
      Then このリポジトリの実行でないことが表示される
      And 保管用のブランチの内容が変わらない

    @system-integration @REPO-WORKFLOW-DOCS_SITE-012-003
    Scenario: 名前だけが同じ別のワークフローの実行が開発版を作成すると、その開発版を保管しない
      Given ドキュメントサイトのワークフローと同じ名前の、別のワークフローの実行が、開発版を作成している
      When GitHub が、開発版の保管を開始する
      Then ドキュメントサイトのワークフローの実行でないことが表示される
      And 保管用のブランチの内容が変わらない
