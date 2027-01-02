Feature: drawio_create

  draw.io の図を、ブラウザで表示する HTML と PNG に変換するツールです。v-drawio が、図を作成した後に使用します。

  @PV-MCP-DRAWIO_CREATE-001
  Rule: drawio_create は、出力先のパスを指定されると、.drawio ファイルを、ブラウザで開くと draw.io で表示される HTML と PNG の画像に変換する

    @system-integration @PV-MCP-DRAWIO_CREATE-001-001
    Scenario: 日本語のラベルがある図と HTML の出力先を指定すると、HTML と、拡張子だけが異なる PNG を作成する
      Given 日本語のラベルを含む draw.io の図が保存されている
      And 利用者の環境に、Chromium がインストールされている
      When エージェントが、図を HTML と PNG に変換する
      Then ブラウザで開くと draw.io で図を表示する HTML が作成される
      And 図を描画した PNG が、HTML と拡張子だけが異なる名前で作成される
      And PNG に、図の元データが埋め込まれている
      And 作成した HTML のパスが返る
      And 作成した PNG のパスが返る

    @system @PV-MCP-DRAWIO_CREATE-001-002
    Scenario: 出力先に architecture.html を指定すると、同じディレクトリに architecture.png も作成する
      Given draw.io の図が保存されている
      And 図の出力先のディレクトリがある
      When エージェントが、出力先に `architecture.html` を指定して、図を変換する
      Then 出力先のディレクトリに、`architecture.html` が作成される
      And 出力先のディレクトリに、`architecture.png` が作成される
      And 作成した HTML のパスが返る
      And 作成した PNG のパスが返る

  @PV-MCP-DRAWIO_CREATE-002
  Rule: drawio_create は、出力先のパスを省略すると、ファイルを作成せずに、図を表示する draw.io の URL を返す

    @component-integration @PV-MCP-DRAWIO_CREATE-002-001
    Scenario: 出力先を指定しないと、draw.io の URL を返し、ファイルを作成しない
      Given draw.io の図が保存されている
      When エージェントが、出力先を指定せずに、図を変換する
      Then 図を表示する draw.io の URL が返る
      And ファイルは作成されない

  @PV-MCP-DRAWIO_CREATE-004
  Rule: drawio_create は、PNG を作成しない指定があると、Chromium が無くても HTML だけを作成する

    @component-integration @PV-MCP-DRAWIO_CREATE-004-001
    Scenario: Chromium がインストールされていなくても、PNG を作成しない指定があると、警告を返さずに HTML だけを作成する
      Given 警告の対象にならない draw.io の図が保存されている
      And 利用者の環境に、Chromium がインストールされていない
      When エージェントが、図を HTML だけに変換する
      Then 図を表示する HTML が作成される
      And PNG は作成されない
      And 作成した HTML のパスだけが返る
      And 警告は返らない

  @PV-MCP-DRAWIO_CREATE-005
  Rule: drawio_create は、PNG を作成できなくても HTML を作成し、成功の結果で PNG の失敗を知らせる

    @component-integration @PV-MCP-DRAWIO_CREATE-005-001
    Scenario: ブラウザをダウンロードできないと、HTML だけを作成し、対処の方法を警告で返す
      Given draw.io の図が保存されている
      And 利用者の環境に、ブラウザがインストールされていない
      And Chromium のダウンロード元に接続できない
      When エージェントが、図を HTML と PNG に変換する
      Then 図を表示する HTML が作成される
      And PNG は作成されない
      And 変換の結果が、エラーではなく成功になる
      And ブラウザのダウンロードの失敗が、警告に記載される
      And ネットワークとプロキシの設定の確認が、警告で案内される

    @component-integration @PV-MCP-DRAWIO_CREATE-005-002
    Scenario: PNG の描画に失敗すると、HTML だけを作成し、失敗の理由を警告で返す
      Given 警告の対象にならない draw.io の図が保存されている
      And PNG の描画が失敗する
      When エージェントが、図を HTML と PNG に変換する
      Then 図を表示する HTML が作成される
      And PNG は作成されない
      And 変換の結果が、エラーではなく成功になる
      And PNG の作成に失敗した理由だけが、警告に記載される

  @PV-MCP-DRAWIO_CREATE-006
  Rule: drawio_create は、もし図を作成する前の textlint の検査でラベルに違反があるなら、ファイルを作成せずに、違反をすべて返す

    @component-integration @PV-MCP-DRAWIO_CREATE-006-001
    Scenario: 4 つのラベルのうち 3 つが textlint の規則に違反していると、3 件の違反を返し、ファイルを作成しない
      Given draw.io の図に、textlint の規則に違反するラベルが 3 つある
      And 同じ図に、textlint の規則に違反しないラベルが 1 つある
      When エージェントが、図を HTML と PNG に変換する
      Then 文章が textlint の規則に違反していることを伝えるエラーになる
      And 違反する 3 つのラベルの図形・規則・違反の内容・文が返る
      And 違反しないラベルは、違反として返らない
      And ファイルは作成されない

  @PV-MCP-DRAWIO_CREATE-007
  Rule: drawio_create は、入力か出力先の指定が誤っていると、ファイルを作成せずにエラーを返す

    @component-integration @PV-MCP-DRAWIO_CREATE-007-001
    Scenario: 出力先の拡張子が .html でないと、エラーを返し、ファイルを作成しない
      Given draw.io の図が保存されている
      When エージェントが、出力先に `flow.drawio.url` を指定して、図を変換する
      Then 出力先の拡張子が誤っていることを伝えるエラーになる
      And ファイルは作成されない

    @component-integration @PV-MCP-DRAWIO_CREATE-007-002
    Scenario: 図のファイルが無いと、エラーを返し、ファイルを作成しない
      Given 変換する図のファイルが存在しない
      When エージェントが、図を HTML と PNG に変換する
      Then 図のファイルが無いことを伝えるエラーになる
      And ファイルは作成されない

  @PV-MCP-DRAWIO_CREATE-008
  Rule: drawio_create は、図のフォントの確認に使用したテーマと、テーマの取得元を、結果の theme で返す

    @component-integration @PV-MCP-DRAWIO_CREATE-008-001
    Scenario: Slidev のプロジェクトにある図を変換すると、プロジェクトが参照するテーマと、テーマの取得元を返す
      Given テーマを参照する Slidev のプロジェクトに、draw.io の図が保存されている
      When エージェントが、出力先を指定せずに、図を変換する
      Then フォントの確認に使用したテーマとして、プロジェクトのテーマが返る
      And テーマの取得元として、Slidev のプロジェクトが返る

  @PV-MCP-DRAWIO_CREATE-009
  Rule: drawio_create は、ラベルにテーマの書体が指定されていると、PNG の文字をその書体で描画する

    @system-integration @PV-MCP-DRAWIO_CREATE-009-001
    Scenario: テーマの本文の書体が実行環境に無くても、PNG の文字をその書体で描画する
      Given テーマが、本文の書体に、公開されている書体を宣言している
      And 本文の書体が、実行環境にインストールされていない
      And draw.io の図のラベルに、本文の書体が指定されている
      When エージェントが、テーマを指定して、図を HTML と PNG に変換する
      Then PNG のラベルが、本文の書体で描画される

  @PV-MCP-DRAWIO_CREATE-010
  Rule: drawio_create は、もしラベルに指定されたテーマの書体を読み込めないなら、書体の名前を警告で返す

    @system-integration @PV-MCP-DRAWIO_CREATE-010-001
    Scenario: 本文の書体を読み込めないと、PNG を作成し、本文の書体の名前を警告で返す
      Given テーマが、本文の書体に、公開されていない書体を宣言している
      And 本文の書体が、インターネットと実行環境のどちらにも無い
      And draw.io の図のラベルに、本文の書体が指定されている
      When エージェントが、テーマを指定して、図を HTML と PNG に変換する
      Then 図を描画した PNG が、HTML と拡張子だけが異なる名前で作成される
      And 変換の結果が、エラーではなく成功になる
      And 本文の書体の代わりにほかの書体で描画したことが、警告に記載される

    @system-integration @PV-MCP-DRAWIO_CREATE-010-002
    Scenario: 日本語の書体だけを読み込めないと、日本語の書体の名前だけを警告で返す
      Given テーマが、本文の書体に、公開されている書体を宣言している
      And テーマが、日本語の書体に、公開されていない書体を宣言している
      And 日本語の書体が、インターネットと実行環境のどちらにも無い
      And draw.io の図の日本語のラベルに、本文の書体と日本語の書体が指定されている
      When エージェントが、テーマを指定して、図を HTML と PNG に変換する
      Then 日本語の書体の代わりにほかの書体で描画したことが、警告に記載される
      And 本文の書体は、書体の警告に記載されない

  @PV-MCP-DRAWIO_CREATE-011
  Rule: drawio_create は、`.pecotv/.gitignore` が無い間、`.pecotv` の下にファイルを作成すると、`.pecotv` の下のファイルを git の管理の対象から外す

    @component-integration @PV-MCP-DRAWIO_CREATE-011-001
    Scenario: 図のドラフトを `.pecotv` の下で HTML と PNG に変換すると、3 つのファイルが `git status` に表示されない
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        And Git リポジトリに、`.pecotv/.gitignore` が無い
        And Git リポジトリの `.pecotv/work/drawio` に、図のドラフトがある
        When エージェントが、図のドラフトを、同じディレクトリの HTML と PNG に変換する
        Then 図のドラフト・HTML・PNG が、`git status` に表示されない

    @component-integration @PV-MCP-DRAWIO_CREATE-011-002
    Scenario: 図のドラフトをサブディレクトリ `web` の `.pecotv` の下で HTML と PNG に変換すると、3 つのファイルが `git status` に表示されない
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        And Git リポジトリのサブディレクトリ `web` に、`.pecotv/.gitignore` が無い
        And `web` の `.pecotv/work/drawio` に、図のドラフトがある
        When エージェントが、図のドラフトを、同じディレクトリの HTML と PNG に変換する
        Then 図のドラフト・HTML・PNG が、`git status` に表示されない

  @PV-MCP-DRAWIO_CREATE-012
  Rule: drawio_create は、.drawio ファイルの icon:// の参照を、アイコンの画像のデータに変換する

    @component-integration @PV-MCP-DRAWIO_CREATE-012-001
    Scenario: icon:// の参照がある図を変換すると、アイコンの画像のデータを含む URL を返す
        Given draw.io の図が、pecot-visual に同梱のアイコンを `icon://` で参照している
        When エージェントが、出力先を指定せずに、図を変換する
        Then draw.io の URL に含まれる図では、`icon://` の参照がすべてアイコンの画像のデータに変換されている
