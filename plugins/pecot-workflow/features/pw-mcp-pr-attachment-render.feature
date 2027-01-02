Feature: pr_attachment_render

  Markdown を、GitHub と同じ表示の HTML のページに変換して保存するツールです。w-pr が、PR に添付するスクリーンショットを撮影するときに使用します。

  @PW-MCP-PR_ATTACHMENT_RENDER-001
  Rule: pr_attachment_render は、Markdown を github-ops で描画し、github-markdown-css 付きのページとして保存する

    @system-integration @github @PW-MCP-PR_ATTACHMENT_RENDER-001-001
    Scenario: Markdown のファイル `render.md` を変換すると、GitHub が描画した本文のページ `render.html` を保存する
      Given 手元に、見出しと Mermaid の図がある Markdown のファイル `render.md` がある
      When エージェントが、Markdown のファイルを HTML のページに変換する
      Then 保存先に、`render.html` が作成される
      And 作成したページの絶対パスが返される
      And `render.html` に、GitHub が描画した本文がある
      And `render.html` に、github-markdown-css のスタイルがある
      And 手元の clone のファイル・index・HEAD が、変化しない

    @system @PW-MCP-PR_ATTACHMENT_RENDER-001-002
    Scenario: Markdown のファイル `plan.md` と `body.md` を変換すると、ファイルごとのページを保存する
      Given `acme/demo` の既定のブランチに、`pecot-github-ops.yml` がある
      And リポジトリに、Markdown のファイル `plan.md` と `body.md` がある
      When エージェントが、Markdown のファイルを HTML のページに変換する
      Then 保存先に、`plan.html` と `body.html` が作成される
      And どちらのページにも、GitHub が描画した本文がある
      And どちらのページにも、github-markdown-css のスタイルがある
      And 2 つのページの絶対パスが返される

  @PW-MCP-PR_ATTACHMENT_RENDER-002
  Rule: `pr_attachment_render` は、もし `pecot-github-ops.yml` の実行が開始されないなら、合計 3 回まで起動する

  @PW-MCP-PR_ATTACHMENT_RENDER-003
  Rule: `pr_attachment_render` は、もし 3 回の実行がどれも開始されないなら、GitHub が実行を開始しなかったことを失敗の理由として返す

    @system @PW-MCP-PR_ATTACHMENT_RENDER-003-001
    Scenario: 3 回の `markdown-render` の実行がどれも開始されないと、3 回の実行の URL を失敗の理由と一緒に返す
      Given リポジトリに、Markdown のファイル `body.md` がある
      And `markdown-render` の実行が、どれも開始されない
      When エージェントが、Markdown のファイルを HTML のページに変換する
      Then `markdown-render` が、3 回起動される
      And GitHub の要求の失敗を理由に、失敗する
      And GitHub が 3 回の実行をどれも開始しなかったことが、理由として返される
      And 3 回の実行の URL が返される

  @PW-MCP-PR_ATTACHMENT_RENDER-004
  Rule: pr_attachment_render は、手元のブランチとコミットしていない変更を、呼び出しの前の状態に維持する

  @PW-MCP-PR_ATTACHMENT_RENDER-005
  Rule: pr_attachment_render は、処理が完了すると、ファイルの送信に使用した一時的なブランチを GitHub に残さない

  @PW-MCP-PR_ATTACHMENT_RENDER-006
  Rule: pr_attachment_render は、MCP の tasks に対応するクライアントから呼び出されると、結果を task で返す
