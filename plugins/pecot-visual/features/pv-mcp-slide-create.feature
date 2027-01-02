Feature: slide_create

  テーマを指定して、Slidev のプロジェクトを作成するツールです。v-slidev が、新しいスライドの作成を始めるときに使用します。

  @PV-MCP-SLIDE_CREATE-001
  Rule: slide_create は、指定したテーマを参照し、テーマの見本から作成したページがある Slidev のプロジェクトを作成する

    @system-integration @PV-MCP-SLIDE_CREATE-001-001
    Scenario: git のテーマをタグで指定すると、テーマの見本のページを表示できる Slidev のプロジェクトを作成する
      Given テーマのリポジトリのタグ v1.0.0 に、表紙・章の見出し・結びのレイアウトの見本がある
      When エージェントが、タグ v1.0.0 のテーマで Slidev のプロジェクトを作成する
      Then Slidev のプロジェクトが作成される
      And 作成された Slidev のプロジェクトのパスが返る
      And slides.md が、表紙・章の見出し・結びのページをこの順に参照する
      And Slidev のプロジェクトをビルドすると、3 枚のページがテーマのレイアウトで出力される

    @component-integration @PV-MCP-SLIDE_CREATE-001-002
    Scenario: ローカルのテーマを指定すると、そのディレクトリを直接参照する Slidev のプロジェクトを作成する
      Given ローカルのディレクトリに、見本のあるテーマがある
      When エージェントが、テーマを指定して Slidev のプロジェクトを作成する
      Then Slidev のプロジェクトが作成される
      And Slidev のプロジェクトが、テーマの複製ではなく、指定したディレクトリのテーマを参照する

    @system @PV-MCP-SLIDE_CREATE-001-003
    Scenario: git のテーマのタグ v2.0.0 を指定すると、v2.0.0 のテーマを参照する Slidev のプロジェクトを作成する
      Given テーマのリポジトリのタグ v2.0.0 に、表紙・結びのレイアウトの見本がある
      When エージェントが、タグ v2.0.0 のテーマで Slidev のプロジェクトを作成する
      Then Slidev のプロジェクトが作成される
      And 作成された Slidev のプロジェクトのパスが返る
      And slides.md が、表紙・結びのページをこの順に参照する
      And Slidev のプロジェクトのテーマのバージョンが 2.0.0 になる

  @PV-MCP-SLIDE_CREATE-002
  Rule: slide_create は、git のテーマを、指定したタグの版で Slidev のプロジェクトごとに使用する

    @system-integration @PV-MCP-SLIDE_CREATE-002-001
    Scenario: 別の版のテーマで Slidev のプロジェクトを追加しても、既存の Slidev のプロジェクトのテーマの版は変わらない
      Given テーマのリポジトリに、タグ v1.0.0 と v1.0.1 がある
      And 1 つ目の Slidev のプロジェクトが、タグ v1.0.0 のテーマで作成されている
      When エージェントが、タグ v1.0.1 のテーマで 2 つ目の Slidev のプロジェクトを作成する
      Then 2 つ目の Slidev のプロジェクトをビルドすると、v1.0.1 のレイアウトで出力される
      And 1 つ目の Slidev のプロジェクトをビルドすると、v1.0.0 のレイアウトで出力される

    @system @PV-MCP-SLIDE_CREATE-002-002
    Scenario: v1.0.0 の Slidev のプロジェクトがある環境で v2.0.0 を指定すると、既存のプロジェクトのテーマは v1.0.0 のままになる
      Given テーマのリポジトリに、タグ v1.0.0 と v2.0.0 がある
      And 1 つ目の Slidev のプロジェクトが、タグ v1.0.0 のテーマで作成されている
      When エージェントが、タグ v2.0.0 のテーマで 2 つ目の Slidev のプロジェクトを作成する
      Then 2 つ目の Slidev のプロジェクトのテーマのバージョンが 2.0.0 になる
      And 1 つ目の Slidev のプロジェクトのテーマのバージョンが 1.0.0 のままになる

  @PV-MCP-SLIDE_CREATE-003
  Rule: slide_create は、取得済みの版のテーマを、テーマのリポジトリに接続できなくても使用する

    @system-integration @PV-MCP-SLIDE_CREATE-003-001
    Scenario: 取得済みの版のテーマを指定すると、リポジトリに接続できなくても Slidev のプロジェクトを作成する
      Given 1 つ目の Slidev のプロジェクトが、タグ v1.0.0 のテーマで作成されている
      And テーマのリポジトリに、作成の後に接続できなくなっている
      When エージェントが、タグ v1.0.0 のテーマで 2 つ目の Slidev のプロジェクトを作成する
      Then 2 つ目の Slidev のプロジェクトが作成される

    @system @PV-MCP-SLIDE_CREATE-003-002
    Scenario: 取得済みの v2.0.0 を指定すると、リポジトリのホストの名前を解決できなくても Slidev のプロジェクトを作成する
      Given 1 つ目の Slidev のプロジェクトが、タグ v2.0.0 のテーマで作成されている
      And テーマのリポジトリのホストの名前を、解決できなくなっている
      When エージェントが、タグ v2.0.0 のテーマで 2 つ目の Slidev のプロジェクトを作成する
      Then 2 つ目の Slidev のプロジェクトが作成される

  @PV-MCP-SLIDE_CREATE-004
  Rule: slide_create は、テーマの提示カテゴリと、選択できるレイアウトの一覧を、提示カテゴリの順で返す

    @component-integration @PV-MCP-SLIDE_CREATE-004-001
    Scenario: 非推奨のレイアウトがあると、同じ提示カテゴリの最後に返す
      Given テーマに、提示カテゴリ「文章」と「図」がこの順にある
      And 「図」に、推奨のレイアウトと非推奨のレイアウトがある
      When エージェントが、テーマを指定して Slidev のプロジェクトを作成する
      Then 提示カテゴリが、「文章」、「図」の順に返る
      And 「文章」のレイアウトの後に、「図」のレイアウトが返る
      And 「図」のレイアウトの最後に、非推奨のレイアウトが返る

  @PV-MCP-SLIDE_CREATE-005
  Rule: slide_create は、Slidev のプロジェクトを作成できると、lint の違反とテーマの設定の不足を、成功の結果に含める

    @component-integration @PV-MCP-SLIDE_CREATE-005-001
    Scenario: テーマの見本に lint の違反があると、Slidev のプロジェクトを作成し、違反の内容を返す
      Given テーマの表紙の見本に、レイアウトに無いプロパティがある
      When エージェントが、テーマを指定して Slidev のプロジェクトを作成する
      Then Slidev のプロジェクトが作成される
      And レイアウトに無いプロパティの違反が、ページのパスと一緒に返る

    @component-integration @PV-MCP-SLIDE_CREATE-005-002
    Scenario: テーマにリンクの色の設定が無いと、Slidev のプロジェクトを作成し、PPTX への影響を警告で返す
      Given テーマに、リンクの色の設定が無い
      When エージェントが、テーマを指定して Slidev のプロジェクトを作成する
      Then Slidev のプロジェクトが作成される
      And リンクが PPTX に変換されないことが、警告で返る
      And 警告に、リンクの色を設定する方法が記載される

  @PV-MCP-SLIDE_CREATE-006
  Rule: slide_create は、project_dir が既にあるとエラーを返し、force に true を指定したときだけ、新しい Slidev のプロジェクトに置き換える

    @component-integration @PV-MCP-SLIDE_CREATE-006-001
    Scenario: 既存の Slidev のプロジェクトを指定すると、何も変更せずに、作成先が既に存在することを伝えるエラーを返す
      Given 作成先に、利用者が編集したページのある Slidev のプロジェクトがある
      When エージェントが、テーマを指定して Slidev のプロジェクトを作成する
      Then 作成先が既に存在することを伝えるエラーになる
      And Slidev のプロジェクトのファイルは変更されない

    @component-integration @PV-MCP-SLIDE_CREATE-006-002
    Scenario: 既存のプロジェクトの上書きを指定すると、既存の Slidev のプロジェクトを、新しい Slidev のプロジェクトに置き換える
      Given 作成先に、利用者が追加したページのある Slidev のプロジェクトがある
      When エージェントが、既存のプロジェクトの上書きを指定して、Slidev のプロジェクトを作成する
      Then Slidev のプロジェクトのページが、テーマの見本から作成したページだけになる

    @component-integration @PV-MCP-SLIDE_CREATE-006-003
    Scenario: 指定したテーマが作成先の中にあると、既存のプロジェクトの上書きを指定しても、何も削除せずにエラーを返す
      Given 作成先に、Slidev のプロジェクトがある
      And 指定するテーマが、作成先の中にある
      When エージェントが、既存のプロジェクトの上書きを指定して、Slidev のプロジェクトを作成する
      Then テーマが作成先の中にあることを伝えるエラーになる
      And テーマを作成先の外に移動するか、別の作成先を指定するよう案内される
      And Slidev のプロジェクトのファイルは、テーマも含めて変更されない

  @PV-MCP-SLIDE_CREATE-007
  Rule: slide_create は、もしテーマか project_dir に問題があるなら、Slidev のプロジェクトを作成せずに、問題ごとの対処の方法をエラーで返す

    @system-integration @PV-MCP-SLIDE_CREATE-007-001
    Scenario: 既存のプロジェクトの上書きを指定しても、作成に失敗すると、既存の Slidev のプロジェクトを変更しない
      Given 作成先に、利用者が編集したページのある Slidev のプロジェクトがある
      And テーマのリポジトリに接続できない
      When エージェントが、既存のプロジェクトの上書きを指定して、タグ v1.0.0 のテーマで Slidev のプロジェクトを作成する
      Then テーマのリポジトリに接続できないことを伝えるエラーになる
      And Slidev のプロジェクトのファイルは変更されない

    @component-integration @PV-MCP-SLIDE_CREATE-007-002
    Scenario: git の URL にタグを指定しないと、タグの追加を案内する
      Given 作成先のディレクトリが存在しない
      When エージェントが、タグを指定せずに、git のテーマで Slidev のプロジェクトを作成する
      Then タグの指定が無いことを伝えるエラーになる
      And タグの追加が案内される
      And Slidev のプロジェクトは作成されない

    @system-integration @PV-MCP-SLIDE_CREATE-007-003
    Scenario: リポジトリに無いタグを指定すると、タグの名前の確認を案内する
      Given テーマのリポジトリに、タグ v9.9.9 が無い
      When エージェントが、タグ v9.9.9 のテーマで Slidev のプロジェクトを作成する
      Then 指定したタグが無いことを伝えるエラーになる
      And タグの名前の確認が案内される
      And Slidev のプロジェクトは作成されない

    @system-integration @PV-MCP-SLIDE_CREATE-007-004
    Scenario: テーマの依存をインストールできないと、テーマの依存の確認を案内する
      Given タグ v1.0.0 のテーマに、npm のレジストリに無いパッケージへの依存がある
      When エージェントが、タグ v1.0.0 のテーマで Slidev のプロジェクトを作成する
      Then テーマの依存をインストールできないことを伝えるエラーになる
      And テーマの依存の確認が案内される
      And ネットワークの確認が案内される
      And Slidev のプロジェクトは作成されない

    @component-integration @PV-MCP-SLIDE_CREATE-007-005
    Scenario: テーマではないディレクトリを指定すると、テーマのディレクトリの指定を案内する
      Given テーマとして指定するディレクトリに、package.json が無い
      When エージェントが、package.json の無いディレクトリをテーマに指定して、Slidev のプロジェクトを作成する
      Then 指定したディレクトリがテーマではないことを伝えるエラーになる
      And package.json のあるテーマのディレクトリの指定が案内される
      And Slidev のプロジェクトは作成されない

    @component-integration @PV-MCP-SLIDE_CREATE-007-006
    Scenario: 書き込みの権限が無くて作成先を作成できないと、別の場所の指定を案内する
      Given 作成先の親のディレクトリに、書き込みの権限が無い
      When エージェントが、テーマを指定して Slidev のプロジェクトを作成する
      Then 作成先に書き込めないことを伝えるエラーになる
      And 書き込みの権限があるディレクトリの中の作成先の指定が案内される

    @system @PV-MCP-SLIDE_CREATE-007-007
    Scenario: リポジトリに存在しないタグ v1.0.1 を指定すると、タグが無いことを伝えるエラーを返す
      Given テーマのリポジトリに、タグ v1.0.0 だけがある
      When エージェントが、タグ v1.0.1 のテーマで Slidev のプロジェクトを作成する
      Then 指定したタグが無いことを伝えるエラーになる
      And タグの名前の確認が案内される
      And Slidev のプロジェクトは作成されない

    @system @PV-MCP-SLIDE_CREATE-007-008
    Scenario: テーマの依存のインストールが失敗すると、依存をインストールできないことを伝えるエラーを返す
      Given タグ v1.0.0 のテーマに、npm のレジストリに無いパッケージへの依存がある
      When エージェントが、タグ v1.0.0 のテーマで Slidev のプロジェクトを作成する
      Then テーマの依存をインストールできないことを伝えるエラーになる
      And テーマの依存の確認が案内される
      And Slidev のプロジェクトは作成されない

    @system @PV-MCP-SLIDE_CREATE-007-009
    Scenario: 上書きを指定しても、リポジトリが接続を拒否すると、既存の Slidev のプロジェクトを変更せずに、接続できないことを伝えるエラーを返す
      Given 作成先に、利用者が編集したページのある Slidev のプロジェクトがある
      And テーマのリポジトリが接続を拒否する
      When エージェントが、既存のプロジェクトの上書きを指定して、タグ v1.0.0 のテーマで Slidev のプロジェクトを作成する
      Then テーマのリポジトリに接続できないことを伝えるエラーになる
      And Slidev のプロジェクトのファイルは変更されない

    @system @PV-MCP-SLIDE_CREATE-007-010
    Scenario: git の認証情報を設定せずに、認証の必要なリポジトリを指定すると、認証に失敗したことを伝えるエラーを返し、認証の設定を案内する
      Given テーマのリポジトリが認証を要求する
      And 利用者の環境に、そのリポジトリの git の認証情報が無い
      When エージェントが、タグ v1.0.0 のテーマで Slidev のプロジェクトを作成する
      Then テーマのリポジトリの認証に失敗したことを伝えるエラーになる
      And git の認証情報の設定が案内される
      And Slidev のプロジェクトは作成されない

    @system-integration @PV-MCP-SLIDE_CREATE-007-011
    Scenario: HTTPS のリポジトリが 401 を返すと、認証に失敗したことを伝えるエラーを返す
      Given テーマのリポジトリの HTTPS のサーバが、認証情報の無い要求に 401 を返す
      And 利用者の環境に、そのリポジトリの git の認証情報が無い
      When エージェントが、タグ v1.0.0 のテーマで Slidev のプロジェクトを作成する
      Then テーマのリポジトリの認証に失敗したことを伝えるエラーになる
