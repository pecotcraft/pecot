Feature: sandbox-workflows-sync.yml

  @req-sandbox-workflows-sync-001
  Rule: sandbox-workflows-sync.yml は、テスト環境 `pecotcraft/pecot-sandbox` の main の写しを、main のファイルから作成した内容に更新する。main の pecot-actions のワークフローのテンプレート 4 つか `sandbox-ops.yml` を変更すると、更新する

    @system @scenario-sandbox-workflows-sync-001
    Scenario: 1 つの写しが main の内容と異なると、その写しだけを 1 つの commit で更新する
      Given テスト環境の自動レビューのワークフローの写しが、main から作成した内容と異なる
      And テスト環境のほかの 4 つの写しが、main から作成した内容と一致している
      When 開発者が、自動レビューのワークフローのテンプレートを変更する PR を main にマージする
      Then テスト環境の main に、自動レビューのワークフローの写しだけを更新する commit が 1 つ追加される

    @system @scenario-sandbox-workflows-sync-002
    Scenario: すべての写しが main の内容と一致していると、commit を追加しない
      Given テスト環境の 5 つの写しが、main から作成した内容と一致している
      When 開発者が、テスト環境の写しの更新を開始する
      Then テスト環境の main に、commit が追加されない
