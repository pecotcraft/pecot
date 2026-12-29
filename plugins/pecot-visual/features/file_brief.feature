Feature: file_brief

  編集したスライドのレイアウトの規約を、エージェントに通知するツールです。エージェントがファイルを編集した後に、hook が使用します。

  @req-file_brief-001
  Rule: file_brief は、Slidev のプロジェクトの pages/ のページを編集すると、ページの layout に対応する参照の YAML から、規約の節を原文のまま 3500 バイトまで返す

    @system
    Scenario: ページを編集すると、参照の YAML のパスと、規約の節を返す
      Given テーマの `legacy-panel` の参照の YAML に、規約の節の `status`・`best_practices`・`anti_patterns` が記述されている
      And 同じ YAML に、規約ではない節の `props` と `examples` も記述されている
      When エージェントが `layout: legacy-panel` のページ `pages/panel.md` を作成し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/pages/panel.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `hookSpecificOutput.additionalContext` に、参照の YAML のパスが記載される
      And `status`・`best_practices`・`anti_patterns` の節が、YAML の記述と同じ文字列で記載される
      And `props` と `examples` の節は記載されない
      And ページと参照の YAML の内容は変わらない

    @component-integration
    Scenario: 箇条書きに字下げが無く、途中に行頭からのコメントがあっても、節のすべての項目を返す
      Given Slidev のプロジェクトの `references/flat.yaml` の `best_practices` に、字下げの無い箇条書きの項目が 2 つあり、項目の間に行頭からのコメントがある
      And `best_practices` の後ろに、行頭からのコメントと、`anti_patterns` の節が続く
      When エージェントが `layout: flat` のページ `pages/flat.md` を作成し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/pages/flat.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `additionalContext` に、`best_practices` の 2 つの項目とその間のコメントが、YAML の記述と同じ文字列で記載される
      And `anti_patterns` の節も記載され、その直前のコメントは記載されない

    @component-integration
    Scenario: 参照の YAML に節を追加すると、次のページの編集から、追加した節も返す
      Given Slidev のプロジェクトの `references/memo.yaml` に、規約の節は `best_practices` だけが記述されている
      And `layout: memo` のページ `pages/memo.md` の編集で、`file_brief` が 1 回実行されている
      And その後に、MCP サーバを再起動せずに、`references/memo.yaml` に `anti_patterns` の節が追加されている
      When エージェントが `pages/memo.md` をもう一度編集し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/pages/memo.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `additionalContext` に、`best_practices` と `anti_patterns` の両方の節が記載される

    @component-integration
    Scenario: 規約の節が 3500 バイトを超えると、上限に収まる行までを返し、省略した行数を知らせる
      Given Slidev のプロジェクトの `references/long.yaml` の `best_practices` に、合計で 3500 バイトを超える項目が記述されている
      When エージェントが `layout: long` のページ `pages/long.md` を作成し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/pages/long.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `additionalContext` に、参照の YAML のパスと、3500 バイトに収まる行までが、YAML の記述と同じ文字列で記載される
      And `additionalContext` の最後の行に、省略した行数が記載される

    @component-integration
    Scenario: ほかの layout の参照の YAML に構文の誤りがあっても、編集したページの規約を返す
      Given Slidev のプロジェクト `/work/talk` の `references/broken.yaml` に、構文の誤りがある
      And テーマの `plain` の参照の YAML に、規約の節が記述されている
      When エージェントが `layout: plain` のページ `pages/cover.md` を作成し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "/work/talk/pages/cover.md", "cwd": "/work/talk"}
        """
      Then 結果の `additionalContext` に、`plain` の規約の節が記載される

  @req-file_brief-002
  Rule: file_brief は、編集したファイルに対応する規約が無いと、空のオブジェクトを返す

    @component-integration
    Scenario: slides.md を編集すると、空のオブジェクトを返す
      Given Slidev のプロジェクトに `slides.md` がある
      When エージェントが `slides.md` を編集し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/slides.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `isError` が `true` にならず、`structuredContent` が `{}` になる

    @component-integration
    Scenario: layout の無いページを編集すると、空のオブジェクトを返す
      Given Slidev のプロジェクトのページ `pages/no-layout.md` のフロントマターに `layout` が無い
      When エージェントが `pages/no-layout.md` を編集し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/pages/no-layout.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `isError` が `true` にならず、`structuredContent` が `{}` になる

    @component-integration
    Scenario: 参照の YAML が無い layout のページを編集すると、空のオブジェクトを返す
      Given Slidev のプロジェクトに `layout: no-such-layout` のページ `pages/unknown.md` がある
      And テーマと Slidev のプロジェクトのどちらにも、`no-such-layout.yaml` は無い
      When エージェントが `pages/unknown.md` を編集し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/pages/unknown.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `isError` が `true` にならず、`structuredContent` が `{}` になる

  @req-file_brief-003
  Rule: file_brief は、規約を取得できないと、エラーにせず、規約を取得できないことと理由を返す

    @component-integration
    Scenario: テーマが node_modules に無いと、規約を取得できないことと、slide_sync の実行の案内を返す
      Given Slidev のプロジェクト `/work/talk` の `node_modules` に、`slides.md` の `theme` に指定したテーマは無い
      And `/work/talk` に `layout: plain` のページ `pages/cover.md` がある
      When エージェントが `pages/cover.md` を編集し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "/work/talk/pages/cover.md", "cwd": "/work/talk"}
        """
      Then 結果の `isError` が `true` にならない
      And 結果の `additionalContext` に、規約を取得できないこと・理由 `theme-unlinked`・`slide_sync` の実行の案内が記載される

    @component-integration
    Scenario: layout の参照の YAML に構文の誤りがあると、YAML のパスと誤りの内容を返す
      Given Slidev のプロジェクト `/work/talk` の `references/broken.yaml` に、構文の誤りがある
      When エージェントが `layout: broken` のページ `pages/broken.md` を作成し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "/work/talk/pages/broken.md", "cwd": "/work/talk"}
        """
      Then 結果の `isError` が `true` にならない
      And 結果の `additionalContext` に、規約を取得できないこと・`references/broken.yaml` のパス・YAML の誤りの内容が記載される

    @component-integration
    Scenario: ページのフロントマターに構文の誤りがあると、行番号と誤りの内容を返す
      Given Slidev のプロジェクト `/work/talk` に、ページ `pages/sales.md` がある
      When エージェントが `pages/sales.md` のフロントマターに `heading: 売上: 前年比` と記述し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "/work/talk/pages/sales.md", "cwd": "/work/talk"}
        """
      Then 結果の `isError` が `true` にならない
      And 結果の `additionalContext` に、規約を取得できないこと・`pages/sales.md` のパス・行番号と誤りの内容が記載される
