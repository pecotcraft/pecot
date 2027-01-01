Feature: file_lint

  編集したファイルを検査し、規則の違反をエージェントに通知するツールです。エージェントがファイルを編集した後に、hook が使用します。

  @req-file_lint-001
  Rule: file_lint は、Slidev のプロジェクトの pages/ のページか slides.md を編集すると、テーマの規則で検査し、違反を返す

    @system @scenario-file_lint-001
    Scenario: ページの見出しが文字数の上限を超えると、見出しの文字数の違反を返す
        Given テーマが、ページの見出しの文字数の上限を定めている
        When エージェントが、見出しの文字数が上限を超えるページを作成する
        And フックが、ページを検査する
        Then 見出しの文字数の違反が、ページのパスと一緒に、エージェントに通知される
        And ページの内容は変わらない

    @component-integration @scenario-file_lint-002
    Scenario: slides.md に登録したページのファイルが無いと、違反を返す
        Given Slidev のプロジェクトがある
        And Slidev のプロジェクトに、`pages/none.md` が無い
        When エージェントが、`slides.md` に、`pages/none.md` の登録を記述する
        And フックが、`slides.md` を検査する
        Then 登録したページのファイルの不在が、エージェントに通知される

    @component-integration @scenario-file_lint-003
    Scenario: 重大度が警告の規則だけに違反しても、違反を返す
        Given テーマが、見出しの文字数の違反の重大度を、エラーではなく警告に指定している
        When エージェントが、見出しの文字数が上限を超えるページを作成する
        And フックが、ページを検査する
        Then 見出しの文字数の違反が、ページのパスと一緒に、エージェントに通知される

    @component-integration @scenario-file_lint-004
    Scenario: ページの見出しにコロンと空白を引用符なしで記述すると、フロントマターの構文の誤りを違反として返す
        Given Slidev のプロジェクトに、ページがある
        When エージェントが、ページの見出しに、コロンと空白を引用符なしで記述する
        And フックが、ページを検査する
        Then フロントマターの構文の違反が、エージェントに通知される
        And 値を引用符で囲む修正が案内される

  @req-file_lint-002
  Rule: file_lint は、git のリポジトリのルートの `.textlintignore` に記載されたファイルが編集されると、検査せずに、空のオブジェクトを返す

    @system-integration @scenario-file_lint-005
    Scenario: リポジトリのルートの .textlintignore に記載された文書を作成すると、エージェントに何も通知しない
        Given Git リポジトリのルートの `.textlintignore` に、文書のディレクトリが記載されている
        When エージェントが、そのディレクトリに、誇張表現のある文書を作成する
        And フックが、文書を検査する
        Then エージェントに何も通知されない

    @system @scenario-file_lint-006
    Scenario: .textlintignore に記載された既存の文書に誇張表現があっても、エージェントに何も通知しない
        Given Git リポジトリのルートの `.textlintignore` に、文書のディレクトリが記載されている
        And そのディレクトリの文書に、誇張表現がある
        When フックが、文書を検査する
        Then エージェントに何も通知されない

  @req-file_lint-006
  Rule: file_lint は、スライド以外の文書・コード・設定・`.feature` が編集されると、その直後に textlint で検査し、違反を返す

    @component-integration @scenario-file_lint-007
    Scenario: 文書に textlint の規則の違反があると、違反の位置と内容を返す
        Given 作業ディレクトリは、Slidev のプロジェクトではない
        When エージェントが、3 行目に誇張表現のある文書を作成する
        And フックが、文書を検査する
        Then 3 行目の誇張表現の違反が、文書のパスと一緒に、エージェントに通知される
        And 文書の内容は変わらない

  @req-file_lint-003
  Rule: file_lint は、編集したファイルから違反を検出しないと、空のオブジェクトを返す

    @component-integration @scenario-file_lint-008
    Scenario: ページから違反を検出しないと、エージェントに何も通知しない
        Given Slidev のプロジェクトに、テーマの規則に違反していないページがある
        When エージェントが、そのページの見出しを編集する
        And フックが、ページを検査する
        Then エージェントに何も通知されない

    @component-integration @scenario-file_lint-009
    Scenario: 文書から違反を検出しないと、エージェントに何も通知しない
        Given textlint の規則に違反していない文書がある
        When エージェントが、その文書を編集する
        And フックが、文書を検査する
        Then エージェントに何も通知されない

  @req-file_lint-004
  Rule: file_lint は、検査を完了できないと、エラーにせず、ファイルを検査していないことと理由を返す

    @component-integration @scenario-file_lint-010
    Scenario: テーマがインストールされていないと、ページを検査していないことを通知し、Slidev のプロジェクトの同期を案内する
        Given Slidev のプロジェクトに、テーマがインストールされていない
        When エージェントが、ページを編集する
        And フックが、ページを検査する
        Then エラーは返らない
        And ページを検査していないことが、エージェントに通知される
        And テーマがインストールされていないことが、理由として通知される
        And Slidev のプロジェクトの同期が、エージェントに案内される

    @component-integration @scenario-file_lint-011
    Scenario: 編集した文書が削除されていると、文書を検査していないことと理由を通知する
        Given エージェントが編集した文書は、すでに削除されている
        When フックが、文書を検査する
        Then エラーは返らない
        And 文書を検査していないことが、エージェントに通知される
        And 文書の読み込みの失敗が、理由として通知される

  @req-file_lint-005
  Rule: file_lint は、テーマの規則の違反を 3500 バイトまで、textlint の違反を 3000 バイトまで返し、省略した違反の件数を知らせる

    @component-integration @scenario-file_lint-012
    Scenario: ページの違反が 3500 バイトを超えると、上限までの違反と、省略した違反の件数を返す
        Given Slidev のプロジェクトがある
        When エージェントが、レイアウトに無い項目を 80 個記述したページを作成する
        And フックが、ページを検査する
        Then 3500 バイトに収まる行までの違反が、エージェントに通知される
        And 通知の最後の行に、省略した違反の件数が記載される
        And 通知した違反と省略した違反の合計が、80 件になる

    @component-integration @scenario-file_lint-013
    Scenario: 文書の違反が 3000 バイトを超えると、上限までの違反と、省略した違反の件数を返す
        Given 作業ディレクトリは、Slidev のプロジェクトではない
        When エージェントが、誇張表現のある段落を 60 個記述した文書を作成する
        And フックが、文書を検査する
        Then 3000 バイトに収まる行までの違反が、エージェントに通知される
        And 通知の最後の行に、省略した違反の件数が記載される
        And 通知した違反と省略した違反の合計が、60 件になる
