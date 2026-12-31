Feature: 機能

  @req-pecot-visual-function-001
  Rule: drawio_create と drawio_export は、.drawio ファイルの icon:// の参照を、アイコンの画像のデータに変換する

    @component-integration
    Scenario: icon:// の参照がある図を drawio_create で変換すると、アイコンの画像のデータを含む URL を返す
      Given `/work/flow.drawio` に、pecot-visual に同梱のアイコンを `icon://` で参照する図が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then 結果の `url` に含まれる図では、`icon://` の参照がすべてアイコンの画像のデータに変換されている

    @system-integration
    Scenario: icon:// の参照がある図を drawio_export で書き出すと、アイコンの画像のデータを含む SVG を作成する
      Given `/work/flow.drawio` に、pecot-visual に同梱のアイコンを `icon://` で参照する図が保存されている
      When エージェントが `drawio_export` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then `/work/flow.drawio.svg` では、`icon://` の参照がすべてアイコンの画像のデータに変換されている

  @req-pecot-visual-function-002
  Rule: slide_lint と file_lint は、テーマの規則が有効なら、もし slides.md に登録されたページと pages/ のファイルが一致しないなら、違反を返す

    @component-integration
    Scenario: pages/draft.md を slides.md に登録していないと、slides.md への登録を案内する違反を返す
      Given Slidev のプロジェクト `/work/talk` のテーマに、`pecot-theme.json` が無い
      And `/work/talk` に `pages/draft.md` がある
      And `slides.md` に、`pages/draft.md` の `src:` が無い
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `violations` に、`pages/draft.md` の違反が記載される
      And その違反に、`slides.md` に `src:` を追加する案内が記載される

    @component-integration
    Scenario: slides.md で参照する pages/none.md が無いと、pages/none.md が無いことを違反で返す
      Given Slidev のプロジェクト `/work/talk` のテーマに、`pecot-theme.json` が無い
      And `/work/talk` に `pages/none.md` が無い
      When エージェントが `slides.md` に `src: ./pages/none.md` を記述し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/talk/slides.md", "cwd": "/work/talk"}
        """
      Then 結果の `additionalContext` に、`./pages/none.md` が存在しないことが記載される

    @component-integration
    Scenario: 引用符・コメント・スライドの番号・先頭の / のどれかがある src: でページを登録していると、違反を返さない
      Given Slidev のプロジェクトのテーマは、ページの登録を検査する規則を有効にしている
      And ページ `pages/quoted.md` の登録が、`slides.md` に `src: "./pages/quoted.md"` と記述されている
      And ページ `pages/commented.md` の登録が、`slides.md` に `src: ./pages/commented.md  # 売上` と記述されている
      And ページ `pages/numbered.md` の登録が、`slides.md` に `src: ./pages/numbered.md#1` と記述されている
      And ページ `pages/rooted.md` の登録が、`slides.md` に `src: /pages/rooted.md` と記述されている
      When エージェントが、Slidev のプロジェクトを検査する
      Then 違反が 1 件も返されない

    @component-integration
    Scenario: slides.md の見出しの後のコードブロックに、存在しない pages/sample.md の src: の例があると、違反を返さない
      Given Slidev のプロジェクトのテーマは、ページの登録を検査する規則を有効にしている
      And Slidev のプロジェクトに、`pages/sample.md` が無い
      When エージェントが、`slides.md` の見出しの後のコードブロックに `src: ./pages/sample.md` を記述し、フックが `slides.md` を検査する
      Then 違反が 1 件も返されない

    @component-integration
    Scenario: pages/draft.md の登録をコメントアウトしていると、slides.md への登録を案内する違反を返す
      Given Slidev のプロジェクトのテーマは、ページの登録を検査する規則を有効にしている
      And Slidev のプロジェクトに、`pages/draft.md` がある
      And `slides.md` で、`pages/draft.md` の `src:` が HTML のコメントの中に記述されている
      When エージェントが、Slidev のプロジェクトを検査する
      Then `pages/draft.md` の違反に、`slides.md` に `src:` を追加する案内が記載される

  @req-pecot-visual-function-003
  Rule: slide_lint と file_lint は、テーマの規則が有効なら、もし 1 つのページが複数のスライドに分割されるなら、違反を返す

    @component-integration
    Scenario: 本文の 8 行目に --- があると、8 行目の --- の削除を案内する違反を返す
      Given Slidev のプロジェクト `/work/talk` のテーマに、`pecot-theme.json` が無い
      And ページ `pages/sales.md` の 8 行目の本文は `---` になっている
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `violations` に、`pages/sales.md` の違反が記載される
      And その違反に、8 行目の `---` を削除する案内が記載される

    @component-integration
    Scenario: コードブロックの中に --- が 2 行あると、違反を返さない
      Given Slidev のプロジェクトのテーマは、ページの分割を検査する規則を有効にしている
      And ページ `pages/sales.md` のコードブロックの中に、`---` の行が 2 行ある
      When エージェントが、Slidev のプロジェクトを検査する
      Then 違反が 1 件も返されない

    @component-integration
    Scenario: 発表者ノートの中に --- があると、違反を返さない
      Given Slidev のプロジェクトのテーマは、ページの分割を検査する規則を有効にしている
      When エージェントが、`pages/sales.md` の発表者ノートの中に `---` の行を記述し、フックが `pages/sales.md` を検査する
      Then 違反が 1 件も返されない

    @component-integration
    Scenario: 本文の 8 行目に ---- があると、ページの分割を違反で返す
      Given Slidev のプロジェクトのテーマは、ページの分割を検査する規則を有効にしている
      And ページ `pages/sales.md` の 8 行目の本文は `----` になっている
      When エージェントが、Slidev のプロジェクトを検査する
      Then `pages/sales.md` の違反に、8 行目の `----` から別のスライドになることが記載される
      And `pages/sales.md` の違反に、8 行目の `----` を削除する案内が記載される

    @component-integration
    Scenario: frontmatter の前にテキストがあると、ページの分割を違反で返す
      Given Slidev のプロジェクトのテーマは、ページの分割を検査する規則を有効にしている
      When エージェントが、frontmatter の前にテキストがある `pages/sales.md` を作成し、フックが `pages/sales.md` を検査する
      Then `pages/sales.md` の違反に、frontmatter の前のテキストが別のスライドになることが記載される
      And `pages/sales.md` の違反に、frontmatter をファイルの先頭に記述する案内が記載される

  @req-pecot-visual-function-004
  Rule: slide_lint と file_lint は、テーマの規則が有効なら、もしページの項目の一部がレイアウトの仕様か図と合わずに表示されないなら、違反を返す

    @component-integration
    Scenario: レイアウトに無い項目 summary を記述すると、レイアウトで使用できる項目を違反で返す
      Given Slidev のプロジェクト `/work/talk` のテーマは、規則 `slidev-pages-lint/no-unknown-props` を有効にしている
      And テーマのレイアウト `plain` には、`heading` と `body` の項目だけがある
      When エージェントが、`plain` のページ `pages/sales.md` に項目 `summary` を記述し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/talk/pages/sales.md", "cwd": "/work/talk"}
        """
      Then 結果の `additionalContext` に、`summary` が `plain` に無いことが記載される
      And 結果の `additionalContext` に、使用できる項目 `heading` と `body` が記載される

    @component-integration
    Scenario: カードを 3 件ずつ表示するレイアウトに 4 件のカードがあると、必要な clicks の値 1 を違反で返す
      Given Slidev のプロジェクト `/work/talk` のテーマは、規則 `slidev-pages-lint/validate-clicks` を有効にしている
      And テーマのレイアウト `link` は、カードを 3 件ずつ表示すると定めている
      And レイアウトが `link` のページ `pages/links.md` に、4 件のカードがある
      And `pages/links.md` に `clicks` が無い
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `violations` に、`pages/links.md` の違反が記載される
      And その違反に、`clicks: 1` が必要なことが記載される

    @component-integration
    Scenario: 印の対象の図形 none が図に無いと、図形 none が無いことを違反で返す
      Given Slidev のプロジェクト `/work/talk` のテーマは、規則 `slidev-pages-lint/no-missing-marker-cell` を有効にしている
      And テーマのレイアウト `marked` は、draw.io の図の図形に印を表示するレイアウトとして定められている
      And `/diagrams/flow.drawio` の図に、図形 `none` が無い
      And レイアウトが `marked` のページ `pages/flow.md` は、印の位置として `/diagrams/flow.drawio` の図形 `none` を指定している
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `violations` に、`pages/flow.md` の違反が記載される
      And その違反に、図形 `none` が図に無いことが記載される

  @req-pecot-visual-function-005
  Rule: slide_lint と file_lint は、テーマの規則が有効なら、もしページの項目の文字数か件数がレイアウトの仕様に違反しているなら、違反を返す

    @component-integration
    Scenario: 上限が 20 文字の見出しが 26 文字だと、文字数と上限を違反で返す
      Given Slidev のプロジェクト `/work/talk` のテーマは、規則 `text-constraints/max-chars` を有効にしている
      And テーマのレイアウト `plain` は、`heading` の上限を 20 文字と定めている
      And レイアウトが `plain` のページ `pages/long.md` の `heading` は、26 文字になっている
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `violations` に、`pages/long.md` の違反が記載される
      And その違反に、`heading` の文字数 26 と上限 20 が記載される

    @component-integration
    Scenario: 上限が 6 件のカードが 7 件あると、件数と上限を違反で返す
      Given Slidev のプロジェクト `/work/talk` のテーマは、規則 `text-constraints/max-chars` を有効にしている
      And テーマのレイアウト `link` は、`cards` の上限を 6 件と定めている
      And レイアウトが `link` のページ `pages/links.md` に、7 件のカードがある
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `violations` に、`pages/links.md` の違反が記載される
      And その違反に、`cards` の件数 7 と上限 6 が記載される

    @component-integration
    Scenario: カードが 1 件で分類が 2 件だと、2 つの件数の不一致を違反で返す
      Given Slidev のプロジェクト `/work/talk` のテーマは、規則 `slidev-pages-lint/require-matching-length` を有効にしている
      And テーマのレイアウト `link` は、`labels` の件数を `cards` の件数と同じにすると定めている
      When エージェントが、`cards` が 1 件で `labels` が 2 件の `link` のページ `pages/links.md` を作成し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/talk/pages/links.md", "cwd": "/work/talk"}
        """
      Then 結果の `additionalContext` に、`labels` の件数 2 と `cards` の件数 1 が一致しないことが記載される

  @req-pecot-visual-function-006
  Rule: slide_lint と file_lint は、テーマの規則が有効なら、もし draw.io の図がレイアウトの枠に縮小して表示されるなら、違反を返す

    @component-integration
    Scenario: 400×300px の枠に幅 801px の図を指定すると、上限 340×240px と縮小の割合 46% を違反で返す
      Given Slidev のプロジェクト `/work/talk` のテーマは、規則 `slidev-pages-lint/no-scaled-drawio` を有効にしている
      And テーマのレイアウト `panel` は、図の枠を 400×300px と定めている
      And 枠の中に 60px の余白が必要なので、縮小せずに表示できる図の上限は 340×240px になっている
      And `/work/talk/public/diagrams/wide.drawio` の図の大きさは、801×101px になっている
      When エージェントが、`/diagrams/wide.drawio` を指定した `panel` のページ `pages/flow.md` を作成し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/talk/pages/flow.md", "cwd": "/work/talk"}
        """
      Then 結果の `additionalContext` に、図の大きさ 801×101px と上限 340×240px が記載される
      And 結果の `additionalContext` に、縮小の割合 46% が記載される

  @req-pecot-visual-function-007
  Rule: slide_lint と file_lint は、テーマの規則が有効なら、スライドの検査を開始すると、ページの項目・本文・発表者ノートを textlint で検査して違反を返す

    @component-integration
    Scenario: 項目 body に誇張表現があると、項目の名前と修正の案内を違反で返す
      Given Slidev のプロジェクト `/work/talk` のテーマに、`pecot-theme.json` が無い
      And ページ `pages/sales.md` の項目 `body` に、誇張表現がある
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `violations` に、`pages/sales.md` の違反が記載される
      And その違反に、項目の名前 `body` と、具体的な変化を説明する案内が記載される

    @component-integration
    Scenario: 本文の 7 行目と発表者ノートの 10 行目に誇張表現があると、2 つの行番号を違反で返す
      Given Slidev のプロジェクト `/work/talk` のテーマに、`pecot-theme.json` が無い
      When エージェントが、本文の 7 行目と発表者ノートの 10 行目に誇張表現がある `pages/sales.md` を作成し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/talk/pages/sales.md", "cwd": "/work/talk"}
        """
      Then 結果の `additionalContext` に、本文の 7 行目の違反が記載される
      And 結果の `additionalContext` に、発表者ノートの 10 行目の違反が記載される
