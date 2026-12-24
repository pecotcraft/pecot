Feature: pages-deploy

  @req-pages-deploy-001
  Rule: 公開の実行中に開発者が更新した内容を、次の公開ですべて公開する

  @req-pages-deploy-002
  Rule: 公開したプレビューのすべての PR に、成功の `pages / preview` を表示する

  @req-pages-deploy-003
  Rule: テストの添付ファイルの HTML に、公開サイトに無いファイルへのリンクがあっても、テストレポートを公開する

  @req-pages-deploy-004
  Rule: 定義書かテストレポートの内容が、公開の前の検査で誤りと判定されると、`pages-deploy` の実行を失敗にし、誤りの内容をログに表示する
