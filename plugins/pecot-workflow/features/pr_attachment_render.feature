Feature: pr_attachment_render

  Markdown を、GitHub と同じ表示の HTML のページに変換して保存するツールです。w-pr が、PR に添付するスクリーンショットを撮影するときに使用します。

  @req-pr_attachment_render-001
  Rule: pr_attachment_render は、Markdown を github-ops で描画し、github-markdown-css 付きのページとして保存する

    @system-integration @github
    Scenario: Markdown のファイルを指定すると、GitHub の描画のページが保存される
      Given 描かせる Markdown のファイルが手元にある
      When エージェントが `pr_attachment_render` を次の入力で呼び出す
        """
        {"files": ["$CUJ_WORK/render.md"], "destination": "$CUJ_WORK/pages", "directory": "$CUJ_CLONE"}
        """
      Then 保存先に `render.html` が保存され、結果の `pages` にそのパスがある
      And 保存された `render.html` が、github-markdown-css と、GitHub が描画した本文を含む
      And テスト環境のリポの clone の作業ツリー・index・HEAD は変わらない

    @system
    Scenario: Markdown のファイルを 2 つ指定すると、ファイルごとのページを保存する
      Given `acme/demo` の既定のブランチに、`pecot-github-ops.yml` がある
      And 作業ツリーに、`plan.md` と `body.md` がある
      When エージェントが `pr_attachment_render` を次の入力で呼び出す
        """
        {"files": ["plan.md", "body.md"], "destination": "pages"}
        """
      Then 保存先に `plan.html` と `body.html` が作成される
      And どちらのページも、GitHub が描画した内容と github-markdown-css を含む
      And 結果の pages が、2 つのページの絶対パスになる
