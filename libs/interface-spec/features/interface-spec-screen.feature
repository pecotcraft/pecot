Feature: 画面

  @req-interface-spec-screen-001
  Rule: 公開サイトは、本文を読みやすいように、ページを画面の幅に合わせて配置する

    @system-integration
    Scenario: 幅 390 px の画面で、すべてのページに水平スクロールが発生しない
      Given 開発版として作成した公開サイトがある
      When 利用者が、幅 390 px の画面で、公開サイトのすべてのページを開く
        """
        **/*.html
        """
      Then どのページでも、ページ全体に水平スクロールが発生しない

    @system-integration
    Scenario: 複数のレベルの見出しがあるページは、右側に目次を表示する
      Given 開発版として作成した公開サイトがある
      When 利用者が、幅 1440 px と 1920 px の画面で、MCP のツールのページと索引のページを開く
        """
        _generated/pecot-workflow/issue_check.html
        genindex.html
        """
      Then どちらの幅でも、どちらのページも、右側に目次を表示する

    @system-integration
    Scenario: 目次を表示しないページは、本文の右側に空白を表示しない
      Given 開発版として作成した公開サイトがある
      When 利用者が、幅 1440 px と 1920 px の画面で、検索のページを除くすべてのページを開く
        """
        **/*.html
        !search.html
        """
      Then どちらの幅でも、目次を表示しないページの本文の右端が、外枠の右端と一致する

    @system-integration
    Scenario: ヘッダーのロゴとメニューを画面の幅全体に配置し、フッターの内容を中央に配置する
      Given 開発版として作成した公開サイトがある
      When 利用者が、幅 1440 px と 1920 px の画面で、トップページを開く
        """
        index.html
        """
      Then ヘッダーのロゴとメニューの左右の端が、画面の端から 32 px 以内にある
      And フッターの内容の左の余白と右の余白の差が、2 px 以内になる

    @system-integration
    Scenario: 幅 1440 px と 1920 px の画面で、段落とリストの幅が 50rem を超えない
      Given 開発版として作成した公開サイトがある
      When 利用者が、幅 1440 px と 1920 px の画面で、公開サイトのすべてのページを開く
        """
        **/*.html
        """
      Then どちらの幅でも、本文の表の外にある段落とリストの幅が、50rem を超えるページが無い

  @req-interface-spec-screen-002
  Rule: 公開サイトの見出しのリンクは、読者が使用できるように、どの見出しでもアイコンで表示する

    @system-integration
    Scenario: どのページの見出しのリンクも、アイコンで表示する
      Given 開発版として作成した公開サイトがある
      When 利用者が、公開サイトのすべてのページを開く
        """
        **/*.html
        """
      Then 見出しのリンクにアイコンが無いページと、`¶` を表示するページが無い

    @system-integration
    Scenario: ページのタイトルでは、タイトルにカーソルを合わせるまで、見出しのリンクを表示しない
      Given 開発版として作成した公開サイトがある
      When 利用者が、MCP のツールの一覧のページと MCP のツールのページを開く
        """
        reference/tools/pecot-workflow-tools.html
        _generated/pecot-workflow/issue_check.html
        """
      Then どちらのページも、タイトルのリンクのアイコンを表示しない

    @system-integration
    Scenario: ページのタイトルにカーソルを合わせると、見出しのリンクを表示する
      Given 開発版として作成した公開サイトがある
      When 利用者が、MCP のツールの一覧のページと MCP のツールのページを開き、タイトルにカーソルを合わせる
        """
        reference/tools/pecot-workflow-tools.html
        _generated/pecot-workflow/issue_check.html
        """
      Then どちらのページも、タイトルのリンクのアイコンを表示する

  @req-interface-spec-screen-003
  Rule: 利用者は、公開サイトから、要件ごとのテストの結果をテストレポートで確認できる

    @system-integration
    Scenario: 開発版の公開サイトのフッターに、テストレポートへのリンクがある
      Given 開発版として作成した公開サイトがある
      When 利用者が、製品の共通仕様のページを開く
        """
        reference/tools/pecot-tools-common.html
        """
      Then フッターに、`test-report/index.html` へのリンクがある

    @system-integration
    Scenario: URL の `tags` に要件の識別子を指定すると、その識別子のテストだけを表示する
      Given テストレポートに、tag が `@req-a-100` のテストと、tag が `@req-a-1000` のテストと、tag の無いテストがある
      When 利用者が、URL の `tags` に `@req-a-100` を指定して、テストレポートを開く
        """
        index.html?tags=%40req-a-100
        """
      Then 一覧に、tag が `@req-a-100` のテストだけを表示する

    @system-integration
    Scenario: ほかの識別子に前方一致する識別子を指定しても、その識別子のテストだけを表示する
      Given テストレポートに、tag が `@req-a-100` のテストと、tag が `@req-a-1000` のテストと、tag の無いテストがある
      When 利用者が、URL の `tags` に `@req-a-1000` を指定して、テストレポートを開く
        """
        index.html?tags=%40req-a-1000
        """
      Then 一覧に、tag が `@req-a-1000` のテストだけを表示する
