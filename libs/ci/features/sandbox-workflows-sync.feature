Feature: sandbox-workflows-sync.yml

  @req-sandbox-workflows-sync-001
  Rule: sandbox-workflows-sync.yml は、テスト環境 `pecotcraft/pecot-sandbox` の main の写しを、main のファイルから作成した内容に更新する。main の pecot-actions のワークフローのテンプレート 4 つか `sandbox-ops.yml` を変更すると、更新する

    @system
    Scenario: 写しのうち、main から作成した内容と異なるファイルだけを、1 つの commit で更新する
      Given テスト環境の `pecot-review.yml` が、main から作成した内容と異なる
      And テスト環境のほかの 4 つの写しが、main から作成した内容と一致している
      When `pecot-review.yml` のテンプレートを変更する PR が、main にマージされる
        """
        bash libs/ci/bin/sandbox-workflows-sync.sh pecotcraft/pecot-sandbox 3
        """
      Then テスト環境の main に、`pecot-review.yml` だけを変更する commit が 1 つ作成される

    @system
    Scenario: 写しがすべて main から作成した内容と同じなら、commit を作成しない
      Given テスト環境の 5 つの写しが、main から作成した内容と一致している
      When 開発者が `sandbox-workflows-sync.yml` を起動する
        """
        bash libs/ci/bin/sandbox-workflows-sync.sh pecotcraft/pecot-sandbox 3
        """
      Then テスト環境の main に、commit は作成されない
