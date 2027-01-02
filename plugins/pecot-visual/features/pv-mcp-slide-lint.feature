Feature: slide_lint

  Slidev のスライドの全体を検査し、規則の違反を一覧にするツールです。v-slidev が、スライドを編集した後に使用します。

  @PV-MCP-SLIDE_LINT-001
  Rule: slide_lint は、Slidev のプロジェクトの pages/ にあるページと slides.md を、テーマが指定した規則で検査し、違反の位置・規則・内容を返す。ファイルは変更しない

    @system @PV-MCP-SLIDE_LINT-001-001
    Scenario: サブディレクトリのページと slides.md に違反があると、両方の違反を返す
      Given テーマが、見出しの文字数の上限を指定している
      And サブディレクトリのページの見出しが、文字数の上限を超えている
      And slides.md が、存在しないページを参照している
      When エージェントが、スライドを検査する
      Then 見出しの文字数の違反が、ページのパス・行番号・内容と一緒に返る
      And 存在しないページを参照する違反が、slides.md の行番号・内容と一緒に返る
      And Slidev のプロジェクトのファイルは変更されない

  @PV-MCP-SLIDE_LINT-002
  Rule: slide_lint は、違反を検出してもエラーにせず、違反の有無を outcome で、違反の件数を重大度ごとに返す

    @system @PV-MCP-SLIDE_LINT-002-001
    Scenario: テーマの見本から作成したページだけのデッキを検査すると、違反を返さない
      Given Slidev のプロジェクトに、テーマのすべてのレイアウトの見本から作成したページだけがある
      When エージェントが、スライドを検査する
      Then 違反の無いことが返る

    @component-integration @PV-MCP-SLIDE_LINT-002-002
    Scenario: 重大度が警告の規則だけに違反しても、違反を返す
      Given テーマが、見出しの文字数の違反の重大度を、警告に指定している
      And slides.md に登録したページの見出しが、文字数の上限を超えている
      When エージェントが、スライドを検査する
      Then 違反のあることが、エラーではない結果で返る
      And 重大度がエラーの違反が 0 件になる
      And 重大度が警告の違反が 1 件になる

  @PV-MCP-SLIDE_LINT-003
  Rule: slide_lint は、frontmatter の YAML に誤りがあると、誤りの位置と修正の方法を、違反として返す

    @component-integration @PV-MCP-SLIDE_LINT-003-001
    Scenario: ページの見出しにコロンと空白を引用符なしで記述すると、YAML の誤りを違反として返す
      Given ページの見出しに、引用符の無い「売上: 前年比」が記述されている
      When エージェントが、スライドを検査する
      Then 違反のあることが、エラーではない結果で返る
      And ページの YAML の誤りが、誤りのある行番号と一緒に違反として返る
      And 違反の内容に、値を引用符で囲む案内が記載される

    @component-integration @PV-MCP-SLIDE_LINT-003-002
    Scenario: slides.md のタイトルにコロンと空白を引用符なしで記述しても、デッキを検査し、YAML の誤りを違反として返す
      Given slides.md のタイトルに、引用符の無い「売上: 前年比」が記述されている
      And ページの見出しが、文字数の上限を超えている
      When エージェントが、スライドを検査する
      Then slides.md の YAML の誤りが、違反として返る
      And 見出しの文字数の違反が、ページのパス・行番号・内容と一緒に返る

  @PV-MCP-SLIDE_LINT-004
  Rule: slide_lint は、デッキを検査できないと、違反の有無を返さずに、問題ごとの対処の方法をエラーで返す

    @component-integration @PV-MCP-SLIDE_LINT-004-001
    Scenario: 存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given 指定するディレクトリが存在しない
      When エージェントが、存在しないディレクトリを指定して、スライドを検査する
      Then ディレクトリが存在しないことを伝えるエラーになる
      And 作成済みの Slidev のプロジェクトの指定が案内される

    @component-integration @PV-MCP-SLIDE_LINT-004-002
    Scenario: slides.md が存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given 指定するディレクトリに、slides.md が無い
      When エージェントが、slides.md の無いディレクトリを指定して、スライドを検査する
      Then slides.md が無いことを伝えるエラーになる
      And 作成済みの Slidev のプロジェクトの指定が案内される

    @component-integration @PV-MCP-SLIDE_LINT-004-003
    Scenario: YAML の誤りで slides.md のテーマの指定を読み取れないと、slides.md の修正を案内する
      Given slides.md で、テーマの指定の前の行に、引用符を閉じていないタイトルが記述されている
      When エージェントが、スライドを検査する
      Then slides.md のテーマの指定を読み取れないことを伝えるエラーになる
      And YAML の誤りの内容が返る
      And slides.md の修正が案内される
      And Slidev のプロジェクトの同期は案内されない

    @component-integration @PV-MCP-SLIDE_LINT-004-004
    Scenario: テーマが node_modules に無い Slidev のプロジェクトを指定すると、Slidev のプロジェクトの同期を案内する
      Given slides.md に指定したテーマが、node_modules に無い
      When エージェントが、スライドを検査する
      Then テーマを読み込めないことを伝えるエラーになる
      And Slidev のプロジェクトの同期が案内される

    @component-integration @PV-MCP-SLIDE_LINT-004-005
    Scenario: テーマのレイアウトの仕様に YAML の誤りがあると、誤りのあるファイルと修正の方法を返す
      Given テーマのレイアウトの仕様の説明に、引用符の無い「売上: 前年比」が記述されている
      When エージェントが、スライドを検査する
      Then レイアウトの仕様に誤りがあることを伝えるエラーになる
      And 誤りのある行番号が返る
      And テーマの名前とファイルのパスを示して、テーマのレイアウトの仕様の修正が案内される

  @PV-MCP-SLIDE_LINT-005
  Rule: slide_lint は、テーマの規則が有効なら、もし slides.md に登録されたページと pages/ のファイルが一致しないなら、違反を返す

    @component-integration @PV-MCP-SLIDE_LINT-005-001
    Scenario: pages/draft.md を slides.md に登録していないと、slides.md への登録を案内する違反を返す
        Given Slidev のプロジェクトのテーマは、検査の規則を既定のままにしている
        And Slidev のプロジェクトに、`pages/draft.md` がある
        And `slides.md` に、`pages/draft.md` の登録が無い
        When エージェントが、Slidev のプロジェクトを検査する
        Then `pages/draft.md` の違反に、`slides.md` に `src:` を追加する案内が記載される

    @component-integration @PV-MCP-SLIDE_LINT-005-002
    Scenario: 引用符・コメント・スライドの番号・先頭の / のどれかがある src: でページを登録していると、違反を返さない
        Given Slidev のプロジェクトのテーマは、ページの登録を検査する規則を有効にしている
        And ページ `pages/quoted.md` の登録が、`slides.md` に `src: "./pages/quoted.md"` と記述されている
        And ページ `pages/commented.md` の登録が、`slides.md` に `src: ./pages/commented.md  # 売上` と記述されている
        And ページ `pages/numbered.md` の登録が、`slides.md` に `src: ./pages/numbered.md#1` と記述されている
        And ページ `pages/rooted.md` の登録が、`slides.md` に `src: /pages/rooted.md` と記述されている
        When エージェントが、Slidev のプロジェクトを検査する
        Then 違反が 1 件も返されない

    @component-integration @PV-MCP-SLIDE_LINT-005-003
    Scenario: pages/draft.md の登録をコメントアウトしていると、slides.md への登録を案内する違反を返す
        Given Slidev のプロジェクトのテーマは、ページの登録を検査する規則を有効にしている
        And Slidev のプロジェクトに、`pages/draft.md` がある
        And `slides.md` で、`pages/draft.md` の `src:` が HTML のコメントの中に記述されている
        When エージェントが、Slidev のプロジェクトを検査する
        Then `pages/draft.md` の違反に、`slides.md` に `src:` を追加する案内が記載される

  @PV-MCP-SLIDE_LINT-006
  Rule: slide_lint は、テーマの規則が有効なら、もし 1 つのページが複数のスライドに分割されるなら、違反を返す

    @component-integration @PV-MCP-SLIDE_LINT-006-001
    Scenario: 本文の 8 行目に --- があると、8 行目の --- の削除を案内する違反を返す
        Given Slidev のプロジェクトのテーマは、検査の規則を既定のままにしている
        And ページ `pages/sales.md` の 8 行目の本文は `---` になっている
        When エージェントが、Slidev のプロジェクトを検査する
        Then `pages/sales.md` の違反に、8 行目の `---` を削除する案内が記載される

    @component-integration @PV-MCP-SLIDE_LINT-006-002
    Scenario: コードブロックの中に --- が 2 行あると、違反を返さない
        Given Slidev のプロジェクトのテーマは、ページの分割を検査する規則を有効にしている
        And ページ `pages/sales.md` のコードブロックの中に、`---` の行が 2 行ある
        When エージェントが、Slidev のプロジェクトを検査する
        Then 違反が 1 件も返されない

    @component-integration @PV-MCP-SLIDE_LINT-006-003
    Scenario: 本文の 8 行目に ---- があると、ページの分割を違反で返す
        Given Slidev のプロジェクトのテーマは、ページの分割を検査する規則を有効にしている
        And ページ `pages/sales.md` の 8 行目の本文は `----` になっている
        When エージェントが、Slidev のプロジェクトを検査する
        Then `pages/sales.md` の違反に、8 行目の `----` から別のスライドになることが記載される
        And `pages/sales.md` の違反に、8 行目の `----` を削除する案内が記載される

  @PV-MCP-SLIDE_LINT-007
  Rule: slide_lint は、テーマの規則が有効なら、もしページの項目の一部がレイアウトの仕様か図と合わずに表示されないなら、違反を返す

    @component-integration @PV-MCP-SLIDE_LINT-007-001
    Scenario: カードを 3 件ずつ表示するレイアウトに 4 件のカードがあると、必要な clicks の値 1 を違反で返す
        Given Slidev のプロジェクトのテーマは、クリックの回数を検査する規則を有効にしている
        And テーマのレイアウト `link` は、カードを 3 件ずつ表示すると定めている
        And レイアウトが `link` のページ `pages/links.md` に、4 件のカードがある
        And `pages/links.md` に `clicks` が無い
        When エージェントが、Slidev のプロジェクトを検査する
        Then `pages/links.md` の違反に、`clicks: 1` が必要なことが記載される

    @component-integration @PV-MCP-SLIDE_LINT-007-002
    Scenario: 印の対象の図形 none が図に無いと、図形 none が無いことを違反で返す
        Given Slidev のプロジェクトのテーマは、印の対象の図形を検査する規則を有効にしている
        And テーマのレイアウト `marked` は、draw.io の図の図形に印を表示するレイアウトとして定められている
        And Slidev のプロジェクトの draw.io の図に、図形 `none` が無い
        And レイアウトが `marked` のページ `pages/flow.md` は、印の位置として、その図の図形 `none` を指定している
        When エージェントが、Slidev のプロジェクトを検査する
        Then `pages/flow.md` の違反に、図形 `none` が図に無いことが記載される

  @PV-MCP-SLIDE_LINT-008
  Rule: slide_lint は、テーマの規則が有効なら、もしページの項目の文字数か件数がレイアウトの仕様に違反しているなら、違反を返す

    @component-integration @PV-MCP-SLIDE_LINT-008-001
    Scenario: 上限が 20 文字の見出しが 26 文字だと、文字数と上限を違反で返す
        Given Slidev のプロジェクトのテーマは、項目の文字数と件数を検査する規則を有効にしている
        And テーマのレイアウト `plain` は、`heading` の上限を 20 文字と定めている
        And レイアウトが `plain` のページ `pages/long.md` の `heading` は、26 文字になっている
        When エージェントが、Slidev のプロジェクトを検査する
        Then `pages/long.md` の違反に、`heading` の文字数 26 と上限 20 が記載される

    @component-integration @PV-MCP-SLIDE_LINT-008-002
    Scenario: 上限が 6 件のカードが 7 件あると、件数と上限を違反で返す
        Given Slidev のプロジェクトのテーマは、項目の文字数と件数を検査する規則を有効にしている
        And テーマのレイアウト `link` は、`cards` の上限を 6 件と定めている
        And レイアウトが `link` のページ `pages/links.md` に、7 件のカードがある
        When エージェントが、Slidev のプロジェクトを検査する
        Then `pages/links.md` の違反に、`cards` の件数 7 と上限 6 が記載される

  @PV-MCP-SLIDE_LINT-009
  Rule: slide_lint は、テーマの規則が有効なら、もし draw.io の図がレイアウトの枠に縮小して表示されるなら、違反を返す

  @PV-MCP-SLIDE_LINT-010
  Rule: slide_lint は、テーマの規則が有効なら、スライドの検査を開始すると、ページの項目・本文・発表者ノートを textlint で検査して違反を返す

    @component-integration @PV-MCP-SLIDE_LINT-010-001
    Scenario: 項目 body に誇張表現があると、項目の名前と修正の案内を違反で返す
        Given Slidev のプロジェクトのテーマは、検査の規則を既定のままにしている
        And ページ `pages/sales.md` の項目 `body` に、誇張表現がある
        When エージェントが、Slidev のプロジェクトを検査する
        Then `pages/sales.md` の違反に、項目の名前 `body` が記載される
        And その項目の違反に、具体的な変化を説明する案内が記載される
