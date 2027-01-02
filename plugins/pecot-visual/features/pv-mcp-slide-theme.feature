Feature: slide_theme

  Slidev のプロジェクトのテーマの設定と、レイアウトの一覧を返すツールです。v-slidev と v-drawio が、レイアウトや図の書式を決めるときに使用します。

  @PV-MCP-SLIDE_THEME-001
  Rule: slide_theme は、Slidev のプロジェクトが参照するテーマの宣言と、選択できるレイアウトの一覧を返す。ファイルは変更しない

    @system @PV-MCP-SLIDE_THEME-001-001
    Scenario: テーマを参照する Slidev のプロジェクトを指定すると、テーマの宣言とレイアウトの一覧を返す
      Given テーマが、書体・文字サイズ・図の枠の寸法を宣言している
      And テーマに、選択できるレイアウトが 8 個ある
      And テーマに、選択の対象外にしたレイアウトがある
      When エージェントが、テーマの情報を取得する
      Then テーマが宣言した書体・文字サイズ・図の枠の寸法が返る
      And 選択できる 8 個のレイアウトの名前・説明・提示カテゴリが返る
      And 選択の対象外にしたレイアウトは返らない
      And テーマの名前が返る
      And テーマのすべての提示カテゴリが返る
      And スライドの検査の結果は返らない
      And Slidev のプロジェクトのファイルは変更されない

    @component-integration @PV-MCP-SLIDE_THEME-001-002
    Scenario: Slidev のプロジェクトとテーマの両方にレイアウトの仕様があると、プロジェクトの仕様の説明を返す
      Given テーマに、レイアウトの仕様がある
      And Slidev のプロジェクトに、テーマと説明の異なる、同じレイアウトの仕様がある
      When エージェントが、テーマの情報を取得する
      Then 同じレイアウトが 1 個だけ返る
      And そのレイアウトの説明が、Slidev のプロジェクトの仕様の説明になる

  @PV-MCP-SLIDE_THEME-002
  Rule: slide_theme は、テーマが宣言を省略した項目に、既定の値を返す

    @component-integration @PV-MCP-SLIDE_THEME-002-001
    Scenario: テーマに宣言が無いと、既定の値を返し、警告する
      Given テーマの宣言が無い
      When エージェントが、テーマの情報を取得する
      Then 本文の書体に、既定の sans-serif が返る
      And 本文の文字サイズに、既定の 12 が返る
      And テーマに宣言の無いことが、警告で返る

  @PV-MCP-SLIDE_THEME-003
  Rule: slide_theme は、テーマの宣言かレイアウトの仕様に誤りがあると、誤りの内容と修正の方法をエラーで返す

    @component-integration @PV-MCP-SLIDE_THEME-003-001
    Scenario: テーマの宣言に誤りがあると、誤りのある項目の名前を返す
      Given テーマの宣言で、本文の文字サイズに -1 が指定されている
      When エージェントが、テーマの情報を取得する
      Then テーマの宣言に誤りがあることを伝えるエラーになる
      And 誤りのある項目の名前が返る
      And テーマの宣言の記述の方法を説明する文書のパスが返る
      And 同じ文書の URI が返る

    @component-integration @PV-MCP-SLIDE_THEME-003-002
    Scenario: テーマのレイアウトの仕様に YAML の誤りがあると、誤りのあるファイルと修正の方法を返す
      Given テーマのレイアウトの仕様の説明に、引用符の無い「売上: 前年比」が記述されている
      When エージェントが、テーマの情報を取得する
      Then レイアウトの仕様に誤りがあることを伝えるエラーになる
      And 誤りのある行番号が返る
      And テーマの名前とファイルのパスを示して、テーマのレイアウトの仕様の修正が案内される

    @component-integration @PV-MCP-SLIDE_THEME-003-003
    Scenario: Slidev のプロジェクトのレイアウトの仕様に YAML の誤りがあると、プロジェクトのファイルの修正を案内する
      Given Slidev のプロジェクトのレイアウトの仕様の説明に、引用符の無い「売上: 前年比」が記述されている
      When エージェントが、テーマの情報を取得する
      Then レイアウトの仕様に誤りがあることを伝えるエラーになる
      And 誤りのある行番号が返る
      And ファイルのパスを示して、Slidev のプロジェクトのレイアウトの仕様の修正が案内される

  @PV-MCP-SLIDE_THEME-004
  Rule: slide_theme は、dir か、Slidev のプロジェクトのテーマの指定に問題があると、問題ごとの対処の方法をエラーで返す

    @component-integration @PV-MCP-SLIDE_THEME-004-001
    Scenario: 存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given 指定するディレクトリが存在しない
      When エージェントが、存在しないディレクトリを指定して、テーマの情報を取得する
      Then ディレクトリが存在しないことを伝えるエラーになる
      And 作成済みの Slidev のプロジェクトの指定が案内される

    @component-integration @PV-MCP-SLIDE_THEME-004-002
    Scenario: slides.md が存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given 指定するディレクトリに、slides.md が無い
      When エージェントが、slides.md の無いディレクトリを指定して、テーマの情報を取得する
      Then slides.md が無いことを伝えるエラーになる
      And 作成済みの Slidev のプロジェクトの指定が案内される

    @component-integration @PV-MCP-SLIDE_THEME-004-003
    Scenario: テーマを参照していない Slidev のプロジェクトを指定すると、テーマを指定する方法を案内する
      Given Slidev のプロジェクトが、テーマを参照していない
      When エージェントが、テーマの情報を取得する
      Then テーマを参照していないことを伝えるエラーになる
      And package.json と slides.md でのテーマの指定が案内される

    @component-integration @PV-MCP-SLIDE_THEME-004-004
    Scenario: テーマが node_modules に無い Slidev のプロジェクトを指定すると、Slidev のプロジェクトの同期を案内する
      Given slides.md に指定したテーマが、node_modules に無い
      When エージェントが、テーマの情報を取得する
      Then テーマを読み込めないことを伝えるエラーになる
      And Slidev のプロジェクトの同期が案内される
      And Slidev のプロジェクトのファイルは変更されない
