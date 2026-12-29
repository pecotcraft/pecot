Feature: slide_theme

  Slidev のプロジェクトのテーマの設定と、レイアウトの一覧を返すツールです。v-slidev と v-drawio が、レイアウトや図の書式を決めるときに使用します。

  @req-slide_theme-001
  Rule: slide_theme は、Slidev のプロジェクトが参照するテーマの宣言と、選択できるレイアウトの一覧を返す。ファイルは変更しない

    @system
    Scenario: テーマを参照する Slidev のプロジェクトを指定すると、テーマの宣言とレイアウトの一覧を返す
      Given Slidev のプロジェクト `/work/talk` のテーマは、書体・文字サイズ・図の枠の寸法を宣言している
      And テーマに、選択できるレイアウトが 8 個と、`status` が `hidden` のレイアウト `scratch` がある
      When エージェントが `slide_theme` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `declaration` の `fonts`・`fontSizes`・`drawio.panels` が、テーマの宣言と同じ値になる
      And 結果の `layouts` に、選択できる 8 個のレイアウトの名前・説明・提示カテゴリが記載され、`scratch` は記載されない
      And 結果の `theme` にテーマの名前が、`categories` にテーマの提示カテゴリが記載され、結果に `lint` は無い
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる

    @component-integration
    Scenario: Slidev のプロジェクトとテーマの両方にレイアウトの仕様があると、プロジェクトの仕様の説明を返す
      Given Slidev のプロジェクト `/work/talk` のテーマに、レイアウト `plain` がある
      And `/work/talk/references/plain.yaml` に、利用者がテーマと異なる説明を記述している
      When エージェントが `slide_theme` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `layouts` に `plain` が 1 個だけあり、その説明は利用者が記述した説明になる

  @req-slide_theme-002
  Rule: slide_theme は、テーマが宣言を省略した項目に、既定の値を返す

    @component-integration
    Scenario: テーマに pecot-theme.json が無いと、既定の値を返し、警告する
      Given Slidev のプロジェクト `/work/talk` のテーマに、`pecot-theme.json` が無い
      When エージェントが `slide_theme` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果はエラーにならず、`declaration` の `fonts.body` が `["sans-serif"]`、`fontSizes.body` が `12` になる
      And 結果の `warnings` に、`pecot-theme.json` の無いテーマであることが記載される

  @req-slide_theme-003
  Rule: slide_theme は、テーマの宣言かレイアウトの仕様に誤りがあると、誤りの内容と修正の方法をエラーで返す

    @component-integration
    Scenario: pecot-theme.json に誤りがあると、誤りのある項目の名前を返す
      Given Slidev のプロジェクト `/work/talk` のテーマの `pecot-theme.json` で、`fontSizes.body` に `-1` を指定している
      When エージェントが `slide_theme` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-invalid-shape` になる
      And 結果の `detail` に、`fontSizes.body` の誤りと、`pecot-theme.json` の記述の方法を説明する文書のパスが記載される
      And 結果の `detail` に、同じ文書の URI `skill://v-slidev/references/theme-declaration.md` が記載される

    @component-integration
    Scenario: テーマのレイアウトの仕様に YAML の誤りがあると、誤りのあるファイルと修正の方法を返す
      Given Slidev のプロジェクト `/work/talk` のテーマの `references/sales.yaml` に、`description: 売上: 前年比` と記述している
      When エージェントが `slide_theme` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `invalid-reference` になる
      And 結果の `detail` に、誤りのある行番号と、テーマの名前と、テーマの `references/sales.yaml` を修正する案内が記載される

    @component-integration
    Scenario: Slidev のプロジェクトのレイアウトの仕様に YAML の誤りがあると、プロジェクトのファイルの修正を案内する
      Given Slidev のプロジェクト `/work/talk` の `references/sales.yaml` に、`description: 売上: 前年比` と記述している
      When エージェントが `slide_theme` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `invalid-reference` になる
      And 結果の `detail` に、誤りのある行番号と、`/work/talk/references/sales.yaml` を修正する案内が記載される

  @req-slide_theme-004
  Rule: slide_theme は、dir か、Slidev のプロジェクトのテーマの指定に問題があると、問題ごとの対処の方法をエラーで返す

    @component-integration
    Scenario: 存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given ディレクトリ `/work/none` は存在しない
      When エージェントが `slide_theme` を次の入力で呼び出す
        """
        {"dir": "/work/none"}
        """
      Then 結果の `isError` が `true`、`kind` が `dir-not-found` になる
      And 結果の `detail` に、`slide_create` で作成したディレクトリを指定することが記載される

    @component-integration
    Scenario: slides.md が存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given ディレクトリ `/work/empty` に `slides.md` が無い
      When エージェントが `slide_theme` を次の入力で呼び出す
        """
        {"dir": "/work/empty"}
        """
      Then 結果の `isError` が `true`、`kind` が `not-slidev-project` になる
      And 結果の `detail` に、`slide_create` で作成したディレクトリを指定することが記載される

    @component-integration
    Scenario: テーマを参照していない Slidev のプロジェクトを指定すると、テーマを指定する方法を案内する
      Given テーマを参照していない Slidev のプロジェクト `/work/talk` がある
      When エージェントが `slide_theme` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-none` になる
      And 結果の `detail` に、テーマを参照していないことと、テーマを指定する方法が記載される

    @component-integration
    Scenario: テーマが node_modules に無い Slidev のプロジェクトを指定すると、slide_sync の呼び出しを案内する
      Given Slidev のプロジェクト `/work/talk` の `node_modules` に、`slides.md` の `theme` に指定したテーマは無い
      When エージェントが `slide_theme` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-unlinked` になる
      And 結果の `detail` に、`slide_sync` の呼び出しが案内される
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる
