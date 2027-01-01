Feature: slide_lint

  Slidev のスライドの全体を検査し、規則の違反を一覧にするツールです。v-slidev が、スライドを編集した後に使用します。

  @req-slide_lint-001
  Rule: slide_lint は、Slidev のプロジェクトの pages/ にあるページと slides.md を、テーマが指定した規則で検査し、違反の位置・規則・内容を返す。ファイルは変更しない

    @system @scenario-slide_lint-001
    Scenario: サブディレクトリのページと slides.md に違反があると、両方の違反を返す
      Given テーマが、見出しの文字数の上限を指定している
      And サブディレクトリのページの見出しが、文字数の上限を超えている
      And slides.md が、存在しないページを参照している
      When エージェントが、スライドを検査する
      Then 見出しの文字数の違反が、ページのパス・行番号・内容と一緒に返る
      And 存在しないページを参照する違反が、slides.md の行番号・内容と一緒に返る
      And Slidev のプロジェクトのファイルは変更されない

  @req-slide_lint-002
  Rule: slide_lint は、違反を検出してもエラーにせず、違反の有無を outcome で、違反の件数を重大度ごとに返す

    @system @scenario-slide_lint-002
    Scenario: テーマの見本から作成したページだけのデッキを検査すると、違反を返さない
      Given Slidev のプロジェクトに、テーマのすべてのレイアウトの見本から作成したページだけがある
      When エージェントが、スライドを検査する
      Then 違反の無いことが返る

    @component-integration @scenario-slide_lint-003
    Scenario: 重大度が警告の規則だけに違反しても、違反を返す
      Given テーマが、見出しの文字数の違反の重大度を、警告に指定している
      And slides.md に登録したページの見出しが、文字数の上限を超えている
      When エージェントが、スライドを検査する
      Then 違反のあることが、エラーではない結果で返る
      And 重大度がエラーの違反が 0 件になる
      And 重大度が警告の違反が 1 件になる

  @req-slide_lint-003
  Rule: slide_lint は、frontmatter の YAML に誤りがあると、誤りの位置と修正の方法を、違反として返す

    @component-integration @scenario-slide_lint-004
    Scenario: ページの見出しにコロンと空白を引用符なしで記述すると、YAML の誤りを違反として返す
      Given ページの見出しに、引用符の無い「売上: 前年比」が記述されている
      When エージェントが、スライドを検査する
      Then 違反のあることが、エラーではない結果で返る
      And ページの YAML の誤りが、誤りのある行番号と一緒に違反として返る
      And 違反の内容に、値を引用符で囲む案内が記載される

    @component-integration @scenario-slide_lint-005
    Scenario: slides.md のタイトルにコロンと空白を引用符なしで記述しても、デッキを検査し、YAML の誤りを違反として返す
      Given slides.md のタイトルに、引用符の無い「売上: 前年比」が記述されている
      And ページの見出しが、文字数の上限を超えている
      When エージェントが、スライドを検査する
      Then slides.md の YAML の誤りが、違反として返る
      And 見出しの文字数の違反が、ページのパス・行番号・内容と一緒に返る

  @req-slide_lint-004
  Rule: slide_lint は、デッキを検査できないと、違反の有無を返さずに、問題ごとの対処の方法をエラーで返す

    @component-integration @scenario-slide_lint-006
    Scenario: 存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given 指定するディレクトリが存在しない
      When エージェントが、存在しないディレクトリを指定して、スライドを検査する
      Then ディレクトリが存在しないことを伝えるエラーになる
      And 作成済みの Slidev のプロジェクトの指定が案内される

    @component-integration @scenario-slide_lint-007
    Scenario: slides.md が存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given 指定するディレクトリに、slides.md が無い
      When エージェントが、slides.md の無いディレクトリを指定して、スライドを検査する
      Then slides.md が無いことを伝えるエラーになる
      And 作成済みの Slidev のプロジェクトの指定が案内される

    @component-integration @scenario-slide_lint-008
    Scenario: YAML の誤りで slides.md のテーマの指定を読み取れないと、slides.md の修正を案内する
      Given slides.md で、テーマの指定の前の行に、引用符を閉じていないタイトルが記述されている
      When エージェントが、スライドを検査する
      Then slides.md のテーマの指定を読み取れないことを伝えるエラーになる
      And YAML の誤りの内容が返る
      And slides.md の修正が案内される
      And Slidev のプロジェクトの同期は案内されない

    @component-integration @scenario-slide_lint-009
    Scenario: テーマが node_modules に無い Slidev のプロジェクトを指定すると、Slidev のプロジェクトの同期を案内する
      Given slides.md に指定したテーマが、node_modules に無い
      When エージェントが、スライドを検査する
      Then テーマを読み込めないことを伝えるエラーになる
      And Slidev のプロジェクトの同期が案内される

    @component-integration @scenario-slide_lint-010
    Scenario: テーマのレイアウトの仕様に YAML の誤りがあると、誤りのあるファイルと修正の方法を返す
      Given テーマのレイアウトの仕様の説明に、引用符の無い「売上: 前年比」が記述されている
      When エージェントが、スライドを検査する
      Then レイアウトの仕様に誤りがあることを伝えるエラーになる
      And 誤りのある行番号が返る
      And テーマの名前とファイルのパスを示して、テーマのレイアウトの仕様の修正が案内される
