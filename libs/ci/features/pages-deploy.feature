Feature: pages-deploy

  @req-pages-deploy-001
  Rule: 公開の実行中に開発者が更新した内容を、次の公開ですべて公開する

  @req-pages-deploy-002
  Rule: `pages-publish.yml` は、公開したプレビューのすべての PR に、成功の `pages / preview` を表示する

    @system-integration @github @scenario-pages-deploy-001
    Scenario: `pages / preview` の無い PR のプレビューを公開すると、PR に成功の `pages / preview` を表示する
      Given GitHub に、`pages / preview` の無い、開いている PR がある
      When GitHub が、その PR のプレビューの公開を開始する
      Then その PR に、成功の `pages / preview` が表示される
      And `pages / preview` のリンク先が、その PR のプレビューになる

  @req-pages-deploy-003
  Rule: テストの添付ファイルの HTML に、ドキュメントサイトに無いファイルへのリンクがあっても、テストレポートを公開する

  @req-pages-deploy-004
  Rule: 定義書かテストレポートの内容が、公開の前の検査で誤りと判定されると、`pages-deploy` の実行を失敗にし、誤りの内容をログに表示する

    @system-integration @scenario-pages-deploy-002
    Scenario: リンク先の無いリンクが開発版にあると、開発版を保管せずに失敗する
      Given 開発版に、公開されていないプレビューへのリンクがある
      And 保管用のブランチが無い
      When GitHub が、開発版の保管を開始する
      Then 開発版の保管が失敗する
      And リンク先の無いリンクが表示される
      And 保管用のブランチが作成されない

    @system-integration @scenario-pages-deploy-003
    Scenario: シンボリックリンクが開発版にあると、開発版を保管せずに失敗する
      Given 開発版に、シンボリックリンクがある
      And 保管用のブランチが無い
      When GitHub が、開発版の保管を開始する
      Then 開発版の保管が失敗する
      And シンボリックリンクがあることを示すメッセージが表示される
      And 保管用のブランチが作成されない

  @req-pages-deploy-005
  Rule: ドキュメントサイトの開発版を、公開済みの commit より古い commit の内容に戻さない

    @system-integration @scenario-pages-deploy-004
    Scenario: 保管済みの開発版より古い commit の開発版の保管を開始すると、保管せずに正常に終了する
      Given 保管用のブランチに、main の新しい commit の開発版が保管されている
      When GitHub が、それより古い commit の開発版の保管を開始する
      Then 開発版の保管が正常に終了する
      And 保管済みの開発版より古いことが表示される
      And 保管用のブランチの内容が変わらない

    @system-integration @scenario-pages-deploy-005
    Scenario: テストレポートが保管されていないと、保管済みの定義書より古い commit のテストレポートも保管する
      Given 保管用のブランチに、main の新しい commit の開発版が保管されている
      And 保管用のブランチに、開発版のテストレポートが無い
      When GitHub が、それより古い commit のテストレポートの保管を開始する
      Then テストレポートが保管される

  @req-pages-deploy-006
  Rule: マージかクローズした PR のプレビューを、ドキュメントサイトから削除する

    @system-integration @scenario-pages-deploy-006
    Scenario: クローズした PR のプレビューがあるときにほかの PR のプレビューを保管すると、クローズした PR のプレビューを削除する
      Given 保管用のブランチに、開発版が保管されている
      And 保管用のブランチに、PR #5 のプレビューが保管されている
      And 開いている PR が、PR #12 だけになっている
      When GitHub が、PR #12 のプレビューの保管を開始する
      Then PR #12 のプレビューが保管される
      And PR #5 のプレビューが削除される
      And 開発版の内容が変わらない

    @system-integration @scenario-pages-deploy-007
    Scenario: PR をクローズすると、その PR のプレビューを削除する
      Given 保管用のブランチに、開いている PR のプレビューが保管されている
      When 開発者が、その PR をクローズする
      Then その PR のプレビューが削除される

  @req-pages-deploy-007
  Rule: ドキュメントサイトの公開は、公開した内容が配信されたことを確認してから、成功で終了する

    @system @scenario-pages-deploy-008
    Scenario: 公開した内容が配信されないと、公開を 1 回やり直して失敗する
      Given GitHub Pages が、公開の要求に成功を返す
      And ドキュメントサイトが、前に公開した内容を返し続ける
      When GitHub が、公開した内容の配信の確認を開始する
      Then 公開が 1 回やり直される
      And ドキュメントサイトの公開が失敗する
      And 公開した内容が配信されないことを示すメッセージが表示される

  @req-pages-deploy-008
  Rule: pages-deploy は、もし開発版の commit が main に無いなら、開発版を保管しない

    @system-integration @scenario-pages-deploy-009
    Scenario: main に無い commit の開発版の保管を開始すると、保管しない
      Given 保管用のブランチに、main の新しい commit の開発版が保管されている
      And 別の開発版の commit が、main に無い
      When GitHub が、その commit の開発版の保管を開始する
      Then 開発版の commit が main に無いことが表示される
      And 保管用のブランチの内容が変わらない

  @req-pages-deploy-009
  Rule: pages-deploy は、開発版を保管すると、同時に追加されたほかの保管の内容を上書きしない

    @system-integration @scenario-pages-deploy-010
    Scenario: 開発版の保管の途中で PR のプレビューが追加されると、開発版とプレビューを両方とも保管する
      Given 開発版の保管の途中で、保管用のブランチに PR #9 のプレビューが追加される
      When GitHub が、開発版の保管を開始する
      Then 2 回目の試行で、開発版が保管される
      And PR #9 のプレビューが、保管用のブランチに残る

    @system @scenario-pages-deploy-011
    Scenario: 開発版の保管の途中で PR のプレビューが 2 回連続して追加されると、開発版と 2 つのプレビューをすべて保管する
      Given 開発版の 1 回目の保管の途中で、保管用のブランチに PR #9 のプレビューが追加される
      And 開発版の 2 回目の保管の途中で、保管用のブランチに PR #10 のプレビューが追加される
      When GitHub が、開発版の保管を開始する
      Then 3 回目の試行で、開発版が保管される
      And PR #9 のプレビューが、保管用のブランチに残る
      And PR #10 のプレビューが、保管用のブランチに残る
