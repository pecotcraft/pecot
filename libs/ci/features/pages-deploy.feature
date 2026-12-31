Feature: pages-deploy

  @req-pages-deploy-001
  Rule: 公開の実行中に開発者が更新した内容を、次の公開ですべて公開する

  @req-pages-deploy-002
  Rule: `pages-publish.yml` は、公開したプレビューのすべての PR に、成功の `pages / preview` を表示する

    @system-integration @github
    Scenario: `pages / preview` の無い PR のプレビューを公開すると、PR に成功の `pages / preview` を表示する
      Given GitHub に、`pages / preview` の無い、開いている PR がある
      When `pages-publish.yml` が、その PR のプレビューを公開する
        """
        {"previews": {"$PR": "$HEAD"}}
        """
      Then 公開したプレビューのコミットに、成功の `pages / preview` が表示される
      And `pages / preview` のリンク先が、その PR のプレビューの URL になる

  @req-pages-deploy-003
  Rule: テストの添付ファイルの HTML に、ドキュメントサイトに無いファイルへのリンクがあっても、テストレポートを公開する

  @req-pages-deploy-004
  Rule: 定義書かテストレポートの内容が、公開の前の検査で誤りと判定されると、`pages-deploy` の実行を失敗にし、誤りの内容をログに表示する

    @system-integration
    Scenario: リンク先が保管用のブランチに存在しない開発版は、保管せずに失敗する
      Given 開発版の定義書に、保管用のブランチに無い PR のプレビューへのリンクがある
      And リモートのリポジトリに、保管用のブランチが無い
      When `pages-deploy.yml` が、その開発版を保管する
        """
        {"workflow_run": {"path": ".github/workflows/pages-build.yml", "event": "push", "head_sha": "$C1"}}
        """
      Then 終了コード 1 で終了し、リンク先の無いリンクがログに表示される
      And 保管用のブランチが作成されない

    @system-integration
    Scenario: シンボリックリンクを含む tar は、保管せずに失敗する
      Given 定義書の tar に、シンボリックリンクが含まれている
      And リモートのリポジトリに、保管用のブランチが無い
      When `pages-deploy.yml` が、その tar を受け取る
        """
        {"workflow_run": {"path": ".github/workflows/pages-build.yml", "event": "push", "head_sha": "$C1"}}
        """
      Then 終了コード 1 で終了し、誤りの内容がログに表示される
      And 保管用のブランチが作成されない

  @req-pages-deploy-005
  Rule: ドキュメントサイトの開発版を、公開済みの commit より古い commit の内容に戻さない

    @system-integration
    Scenario: 保管済みの commit より前の commit の開発版は、保管せずに正常に終了する
      Given 保管用のブランチに、main の新しい commit の開発版が保管されている
      When `pages-deploy.yml` が、それより古い commit の開発版を保管する
        """
        {"workflow_run": {"path": ".github/workflows/pages-build.yml", "event": "push", "head_sha": "$C1"}}
        """
      Then 終了コード 0 で終了し、開発版を保管しない理由が概要に表示される
      And 保管用のブランチの内容が変わらない

    @system-integration
    Scenario: 開発版のテストレポートの新旧は、保管済みのテストレポートとだけ比較する
      Given 保管用のブランチに、新しい commit の開発版の定義書が保管されている
      And 開発版のテストレポートは、まだ保管されていない
      When `pages-deploy.yml` が、定義書より古い commit の開発版のテストレポートを保管する
        """
        {"workflow_run": {"path": ".github/workflows/test-report.yml", "event": "workflow_run", "head_sha": "$C1"}}
        """
      Then テストレポートが保管される

  @req-pages-deploy-006
  Rule: マージかクローズした PR のプレビューを、ドキュメントサイトから削除する

    @system-integration
    Scenario: ほかの PR のプレビューを保管するときに、クローズした PR のプレビューが削除される
      Given 保管用のブランチに、開発版と PR #5 のプレビューが保管されている
      And オープンの PR が #12 だけになっている
      When `pages-deploy.yml` が、PR #12 のプレビューを保管する
        """
        {"workflow_run": {"path": ".github/workflows/pages-build.yml", "event": "pull_request", "head_sha": "$C2", "pull_request": 12}}
        """
      Then 保管用のブランチに `pr/12/` があり、`pr/5/` が無い
      And 開発版の内容が変わらない

    @system-integration
    Scenario: PR をクローズすると、その PR のプレビューが削除される
      Given 保管用のブランチに、PR #4 のプレビューが保管されている
      And PR #4 がクローズされている
      When PR #4 のクローズで起動した `pages-build.yml` が完了し、`pages-deploy.yml` が起動する
        """
        {"workflow_run": {"path": ".github/workflows/pages-build.yml", "event": "pull_request", "head_sha": "$C1", "pull_request": 4}}
        """
      Then 保管用のブランチから `pr/4/` が削除される

  @req-pages-deploy-007
  Rule: ドキュメントサイトの公開は、公開した内容が配信されたことを確認してから、成功で終了する

    @system
    Scenario: 配信される内容が古いままだと、公開し直し、それでも古いと失敗する
      Given GitHub Pages が公開の成功を返している
      And ドキュメントサイトの URL が、前の公開の内容を返し続ける
      When `pages-publish.yml` が、公開した内容の配信を確認する
        """
        {"page_url": "$PAGE_URL", "version": "new-version"}
        """
      Then 公開が 1 回やり直される
      And やり直した後も古い内容のままなので、公開の job が失敗する
