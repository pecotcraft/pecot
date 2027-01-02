Feature: file_lint

  編集したファイルを検査し、規則の違反をエージェントに通知するツールです。エージェントがファイルを編集した後に、hook が使用します。

  @PV-MCP-FILE_LINT-001
  Rule: file_lint は、Slidev のプロジェクトの pages/ のページか slides.md を編集すると、テーマの規則で検査し、違反を返す

    @system @PV-MCP-FILE_LINT-001-001
    Scenario: ページの見出しが文字数の上限を超えると、見出しの文字数の違反を返す
        Given テーマが、ページの見出しの文字数の上限を定めている
        When エージェントが、見出しの文字数が上限を超えるページを作成する
        And フックが、ページを検査する
        Then 見出しの文字数の違反が、ページのパスと一緒に、エージェントに通知される
        And ページの内容は変わらない

    @component-integration @PV-MCP-FILE_LINT-001-002
    Scenario: slides.md に登録したページのファイルが無いと、違反を返す
        Given Slidev のプロジェクトがある
        And Slidev のプロジェクトに、`pages/none.md` が無い
        When エージェントが、`slides.md` に、`pages/none.md` の登録を記述する
        And フックが、`slides.md` を検査する
        Then 登録したページのファイルの不在が、エージェントに通知される

    @component-integration @PV-MCP-FILE_LINT-001-003
    Scenario: 重大度が警告の規則だけに違反しても、違反を返す
        Given テーマが、見出しの文字数の違反の重大度を、エラーではなく警告に指定している
        When エージェントが、見出しの文字数が上限を超えるページを作成する
        And フックが、ページを検査する
        Then 見出しの文字数の違反が、ページのパスと一緒に、エージェントに通知される

    @component-integration @PV-MCP-FILE_LINT-001-004
    Scenario: ページの見出しにコロンと空白を引用符なしで記述すると、フロントマターの構文の誤りを違反として返す
        Given Slidev のプロジェクトに、ページがある
        When エージェントが、ページの見出しに、コロンと空白を引用符なしで記述する
        And フックが、ページを検査する
        Then フロントマターの構文の違反が、エージェントに通知される
        And 値を引用符で囲む修正が案内される

  @PV-MCP-FILE_LINT-002
  Rule: file_lint は、git のリポジトリのルートの `.textlintignore` に記載されたファイルが編集されると、検査せずに、空のオブジェクトを返す

    @system-integration @PV-MCP-FILE_LINT-002-001
    Scenario: リポジトリのルートの .textlintignore に記載された文書を作成すると、エージェントに何も通知しない
        Given Git リポジトリのルートの `.textlintignore` に、文書のディレクトリが記載されている
        When エージェントが、そのディレクトリに、誇張表現のある文書を作成する
        And フックが、文書を検査する
        Then エージェントに何も通知されない

    @system @PV-MCP-FILE_LINT-002-002
    Scenario: .textlintignore に記載された既存の文書に誇張表現があっても、エージェントに何も通知しない
        Given Git リポジトリのルートの `.textlintignore` に、文書のディレクトリが記載されている
        And そのディレクトリの文書に、誇張表現がある
        When フックが、文書を検査する
        Then エージェントに何も通知されない

  @PV-MCP-FILE_LINT-006
  Rule: file_lint は、スライド以外の文書・コード・設定・`.feature` が編集されると、その直後に textlint で検査し、違反を返す

    @component-integration @PV-MCP-FILE_LINT-006-001
    Scenario: 文書に textlint の規則の違反があると、違反の位置と内容を返す
        Given 作業ディレクトリは、Slidev のプロジェクトではない
        When エージェントが、3 行目に誇張表現のある文書を作成する
        And フックが、文書を検査する
        Then 3 行目の誇張表現の違反が、文書のパスと一緒に、エージェントに通知される
        And 文書の内容は変わらない

  @PV-MCP-FILE_LINT-003
  Rule: file_lint は、編集したファイルから違反を検出しないと、空のオブジェクトを返す

    @component-integration @PV-MCP-FILE_LINT-003-001
    Scenario: ページから違反を検出しないと、エージェントに何も通知しない
        Given Slidev のプロジェクトに、テーマの規則に違反していないページがある
        When エージェントが、そのページの見出しを編集する
        And フックが、ページを検査する
        Then エージェントに何も通知されない

    @component-integration @PV-MCP-FILE_LINT-003-002
    Scenario: 文書から違反を検出しないと、エージェントに何も通知しない
        Given textlint の規則に違反していない文書がある
        When エージェントが、その文書を編集する
        And フックが、文書を検査する
        Then エージェントに何も通知されない

  @PV-MCP-FILE_LINT-004
  Rule: file_lint は、検査を完了できないと、エラーにせず、ファイルを検査していないことと理由を返す

    @component-integration @PV-MCP-FILE_LINT-004-001
    Scenario: テーマがインストールされていないと、ページを検査していないことを通知し、Slidev のプロジェクトの同期を案内する
        Given Slidev のプロジェクトに、テーマがインストールされていない
        When エージェントが、ページを編集する
        And フックが、ページを検査する
        Then エラーは返らない
        And ページを検査していないことが、エージェントに通知される
        And テーマがインストールされていないことが、理由として通知される
        And Slidev のプロジェクトの同期が、エージェントに案内される

    @component-integration @PV-MCP-FILE_LINT-004-002
    Scenario: 編集した文書が削除されていると、文書を検査していないことと理由を通知する
        Given エージェントが編集した文書は、すでに削除されている
        When フックが、文書を検査する
        Then エラーは返らない
        And 文書を検査していないことが、エージェントに通知される
        And 文書の読み込みの失敗が、理由として通知される

  @PV-MCP-FILE_LINT-005
  Rule: file_lint は、テーマの規則の違反を 3500 バイトまで、textlint の違反を 3000 バイトまで返し、省略した違反の件数を知らせる

    @component-integration @PV-MCP-FILE_LINT-005-001
    Scenario: ページの違反が 3500 バイトを超えると、上限までの違反と、省略した違反の件数を返す
        Given Slidev のプロジェクトがある
        When エージェントが、レイアウトに無い項目を 80 個記述したページを作成する
        And フックが、ページを検査する
        Then 3500 バイトに収まる行までの違反が、エージェントに通知される
        And 通知の最後の行に、省略した違反の件数が記載される
        And 通知した違反と省略した違反の合計が、80 件になる

    @component-integration @PV-MCP-FILE_LINT-005-002
    Scenario: 文書の違反が 3000 バイトを超えると、上限までの違反と、省略した違反の件数を返す
        Given 作業ディレクトリは、Slidev のプロジェクトではない
        When エージェントが、誇張表現のある段落を 60 個記述した文書を作成する
        And フックが、文書を検査する
        Then 3000 バイトに収まる行までの違反が、エージェントに通知される
        And 通知の最後の行に、省略した違反の件数が記載される
        And 通知した違反と省略した違反の合計が、60 件になる

  @PV-MCP-FILE_LINT-007
  Rule: file_lint は、テーマの規則が有効なら、もし slides.md に登録されたページと pages/ のファイルが一致しないなら、違反を返す

    @component-integration @PV-MCP-FILE_LINT-007-001
    Scenario: slides.md で参照する pages/none.md が無いと、pages/none.md が無いことを違反で返す
        Given Slidev のプロジェクトのテーマは、検査の規則を既定のままにしている
        And Slidev のプロジェクトに、`pages/none.md` が無い
        When エージェントが、`slides.md` に、`pages/none.md` の登録を記述する
        And フックが、`slides.md` を検査する
        Then 登録したページのファイルの不在が、エージェントに通知される

    @component-integration @PV-MCP-FILE_LINT-007-002
    Scenario: slides.md の見出しの後のコードブロックに、存在しない pages/sample.md の src: の例があると、違反を返さない
        Given Slidev のプロジェクトのテーマは、ページの登録を検査する規則を有効にしている
        And Slidev のプロジェクトに、`pages/sample.md` が無い
        When エージェントが、`slides.md` の見出しの後のコードブロックに `src: ./pages/sample.md` を記述する
        And フックが、`slides.md` を検査する
        Then 違反が 1 件も返されない

  @PV-MCP-FILE_LINT-008
  Rule: file_lint は、テーマの規則が有効なら、もし 1 つのページが複数のスライドに分割されるなら、違反を返す

    @component-integration @PV-MCP-FILE_LINT-008-001
    Scenario: 発表者ノートの中に --- があると、違反を返さない
        Given Slidev のプロジェクトのテーマは、ページの分割を検査する規則を有効にしている
        When エージェントが、`pages/sales.md` の発表者ノートの中に `---` の行を記述する
        And フックが、ページを検査する
        Then 違反が 1 件も返されない

    @component-integration @PV-MCP-FILE_LINT-008-002
    Scenario: frontmatter の前にテキストがあると、ページの分割を違反で返す
        Given Slidev のプロジェクトのテーマは、ページの分割を検査する規則を有効にしている
        When エージェントが、frontmatter の前にテキストがある `pages/sales.md` を作成する
        And フックが、ページを検査する
        Then `pages/sales.md` の違反に、frontmatter の前のテキストが別のスライドになることが記載される
        And `pages/sales.md` の違反に、frontmatter をファイルの先頭に記述する案内が記載される

  @PV-MCP-FILE_LINT-009
  Rule: file_lint は、テーマの規則が有効なら、もしページの項目の一部がレイアウトの仕様か図と合わずに表示されないなら、違反を返す

    @component-integration @PV-MCP-FILE_LINT-009-001
    Scenario: レイアウトに無い項目 summary を記述すると、レイアウトで使用できる項目を違反で返す
        Given Slidev のプロジェクトのテーマは、レイアウトに無い項目を検査する規則を有効にしている
        And テーマのレイアウト `plain` には、`heading` と `body` の項目だけがある
        When エージェントが、`plain` のページに、項目 `summary` を記述する
        And フックが、ページを検査する
        Then `summary` が `plain` に無いことが、エージェントに通知される
        And 使用できる項目の `heading` と `body` が、エージェントに通知される

  @PV-MCP-FILE_LINT-010
  Rule: file_lint は、テーマの規則が有効なら、もしページの項目の文字数か件数がレイアウトの仕様に違反しているなら、違反を返す

    @component-integration @PV-MCP-FILE_LINT-010-001
    Scenario: カードが 1 件で分類が 2 件だと、2 つの件数の不一致を違反で返す
        Given Slidev のプロジェクトのテーマは、項目の件数の一致を検査する規則を有効にしている
        And テーマのレイアウト `link` は、`labels` の件数を `cards` の件数と同じにすると定めている
        When エージェントが、`cards` が 1 件で `labels` が 2 件の `link` のページを作成する
        And フックが、ページを検査する
        Then `labels` の件数 2 と `cards` の件数 1 の不一致が、エージェントに通知される

  @PV-MCP-FILE_LINT-011
  Rule: file_lint は、テーマの規則が有効なら、もし draw.io の図がレイアウトの枠に縮小して表示されるなら、違反を返す

    @component-integration @PV-MCP-FILE_LINT-011-001
    Scenario: 400×300px の枠に幅 801px の図を指定すると、上限 340×240px と縮小の割合 46% を違反で返す
        Given Slidev のプロジェクトのテーマは、図の大きさを検査する規則を有効にしている
        And テーマのレイアウト `panel` は、図の枠を 400×300px と定めている
        And 枠の中に 60px の余白が必要なので、縮小せずに表示できる図の上限は 340×240px になっている
        And Slidev のプロジェクトの draw.io の図の大きさは、801×101px になっている
        When エージェントが、その図を指定した `panel` のページを作成する
        And フックが、ページを検査する
        Then 図の大きさ 801×101px と上限 340×240px が、エージェントに通知される
        And 縮小の割合 46% が、エージェントに通知される

  @PV-MCP-FILE_LINT-012
  Rule: file_lint は、テーマの規則が有効なら、スライドの検査を開始すると、ページの項目・本文・発表者ノートを textlint で検査して違反を返す

    @component-integration @PV-MCP-FILE_LINT-012-001
    Scenario: 本文の 7 行目と発表者ノートの 10 行目に誇張表現があると、2 つの行番号を違反で返す
        Given Slidev のプロジェクトのテーマは、検査の規則を既定のままにしている
        When エージェントが、本文の 7 行目と発表者ノートの 10 行目に誇張表現があるページを作成する
        And フックが、ページを検査する
        Then 本文の 7 行目の違反が、エージェントに通知される
        And 発表者ノートの 10 行目の違反が、エージェントに通知される
