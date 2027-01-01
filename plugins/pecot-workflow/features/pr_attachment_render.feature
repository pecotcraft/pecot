Feature: pr_attachment_render

  Markdown を、GitHub と同じ表示の HTML のページに変換して保存するツールです。w-pr が、PR に添付するスクリーンショットを撮影するときに使用します。

  @req-pr_attachment_render-001
  Rule: pr_attachment_render は、Markdown を github-ops で描画し、github-markdown-css 付きのページとして保存する

    @system-integration @github @scenario-pr_attachment_render-001
    Scenario: Markdown のファイル `render.md` を変換すると、GitHub が描画した本文のページ `render.html` を保存する
      Given 手元に、見出しと Mermaid の図がある Markdown のファイル `render.md` がある
      When エージェントが、Markdown のファイルを HTML のページに変換する
      Then 保存先に、`render.html` が作成される
      And 作成したページの絶対パスが返される
      And `render.html` に、GitHub が描画した本文がある
      And `render.html` に、github-markdown-css のスタイルがある
      And 手元の clone のファイル・index・HEAD が、変化しない

    @system @scenario-pr_attachment_render-002
    Scenario: Markdown のファイル `plan.md` と `body.md` を変換すると、ファイルごとのページを保存する
      Given `acme/demo` の既定のブランチに、`pecot-github-ops.yml` がある
      And リポジトリに、Markdown のファイル `plan.md` と `body.md` がある
      When エージェントが、Markdown のファイルを HTML のページに変換する
      Then 保存先に、`plan.html` と `body.html` が作成される
      And どちらのページにも、GitHub が描画した本文がある
      And どちらのページにも、github-markdown-css のスタイルがある
      And 2 つのページの絶対パスが返される
