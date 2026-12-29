Feature: pr_attachment_render

  Markdown を、GitHub と同じ表示の HTML のページに変換して保存するツールです。w-pr が、PR に添付するスクリーンショットを撮影するときに使用します。

  @req-pr_attachment_render-001
  Rule: pr_attachment_render は、Markdown を github-ops で描画し、github-markdown-css 付きのページを保存して、パスを返す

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
