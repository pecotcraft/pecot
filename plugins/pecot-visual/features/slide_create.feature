Feature: slide_create

  テーマを指定して、Slidev のプロジェクトを作成するツールです。v-slidev が、新しいスライドの作成を始めるときに使用します。

  @req-slide_create-001
  Rule: slide_create は、指定したテーマを参照し、テーマの見本から作成したページがある Slidev のプロジェクトを作成する

    @system-integration
    Scenario: git のテーマをタグで指定すると、テーマの見本のページを表示できる Slidev のプロジェクトを作成する
      Given テーマのリポジトリにタグ `v1.0.0` があり、テーマに `cover`・`section`・`end` のレイアウトの見本がある
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v1.0.0"}
        """
      Then 結果はエラーにならず、`projectDir` が `/work/talk` になる
      And `/work/talk/slides.md` は、`cover`・`section`・`end` のページをこの順に参照する
      And `/work/talk` を Slidev でビルドすると、テーマのレイアウトで 3 枚のページが出力される

    @component-integration
    Scenario: ローカルのテーマを指定すると、そのディレクトリを直接参照する Slidev のプロジェクトを作成する
      Given `/work/theme` に、見本のあるテーマがある
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "file:/work/theme"}
        """
      Then 結果はエラーにならず、`/work/talk` が作成される
      And `/work/talk` が参照するテーマは、`/work/theme` を複製したものではなく、`/work/theme` そのものになる

    @system
    Scenario: git のテーマのタグ v2.0.0 を指定すると、v2.0.0 のテーマを参照する Slidev のプロジェクトを作成する
      Given テーマのリポジトリのタグ `v2.0.0` に、`cover` と `end` のレイアウトの見本がある
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v2.0.0"}
        """
      Then 結果はエラーにならない
      And 結果の `projectDir` が `/work/talk` になる
      And `/work/talk/slides.md` が `cover` と `end` のページをこの順に参照する
      And `/work/talk/node_modules` のテーマのバージョンが 2.0.0 になる

  @req-slide_create-002
  Rule: slide_create は、git のテーマを、指定したタグの版で Slidev のプロジェクトごとに使用する

    @system-integration
    Scenario: 別の版のテーマで Slidev のプロジェクトを追加しても、既存の Slidev のプロジェクトのテーマの版は変わらない
      Given テーマのリポジトリにタグ `v1.0.0` と `v1.0.1` があり、`/work/first` は `v1.0.0` のテーマで作成されている
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/second", "theme": "git+<リポジトリの URL>#v1.0.1"}
        """
      Then `/work/second` を Slidev でビルドすると、`v1.0.1` のレイアウトで出力される
      And `/work/first` を Slidev でビルドすると、`v1.0.0` のレイアウトで出力される

    @system
    Scenario: v1.0.0 の /work/first がある環境で v2.0.0 を指定すると、/work/first のテーマは v1.0.0 のままになる
      Given テーマのリポジトリに、タグ `v1.0.0` と `v2.0.0` がある
      And `/work/first` は `v1.0.0` のテーマで作成されている
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/second", "theme": "git+<リポジトリの URL>#v2.0.0"}
        """
      Then `/work/second/node_modules` のテーマのバージョンが 2.0.0 になる
      And `/work/first/node_modules` のテーマのバージョンが 1.0.0 のままになる

  @req-slide_create-003
  Rule: slide_create は、取得済みの版のテーマを、テーマのリポジトリに接続できなくても使用する

    @system-integration
    Scenario: 取得済みの版のテーマを指定すると、リポジトリに接続できなくても Slidev のプロジェクトを作成する
      Given `/work/first` が `v1.0.0` のテーマで作成されていて、その後、テーマのリポジトリに接続できなくなっている
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/second", "theme": "git+<リポジトリの URL>#v1.0.0"}
        """
      Then 結果はエラーにならず、`/work/second` が作成される

    @system
    Scenario: 取得済みの v2.0.0 を指定すると、リポジトリのホストの名前を解決できなくても /work/second を作成する
      Given `/work/first` は `v2.0.0` のテーマで作成されている
      And テーマのリポジトリのホストの名前を、解決できなくなっている
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/second", "theme": "git+<リポジトリの URL>#v2.0.0"}
        """
      Then 結果はエラーにならない
      And `/work/second` が作成される

  @req-slide_create-004
  Rule: slide_create は、テーマの提示カテゴリと、選択できるレイアウトの一覧を、提示カテゴリの順で返す

    @component-integration
    Scenario: 非推奨のレイアウトがあると、同じ提示カテゴリの最後に返す
      Given `/work/theme` のテーマに、提示カテゴリ「文章」と「図」がこの順にある
      And 「図」には、推奨のレイアウト `marked`・`panel` と、非推奨のレイアウト `legacy-panel` がある
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "file:/work/theme"}
        """
      Then 結果の `categories` は、「文章」、「図」の順になる
      And 結果の `layouts` では、「文章」のレイアウトの後に「図」のレイアウトが並ぶ
      And `legacy-panel` は「図」の最後にあり、`deprecated` が `true` になる

  @req-slide_create-005
  Rule: slide_create は、Slidev のプロジェクトを作成できると、lint の違反とテーマの設定の不足を、成功の結果に含める

    @component-integration
    Scenario: テーマの見本に lint の違反があると、Slidev のプロジェクトを作成し、違反の内容を返す
      Given `/work/theme` のテーマで、`cover` の見本に、レイアウトに無いプロパティ `not_a_prop` がある
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "file:/work/theme"}
        """
      Then 結果はエラーにならず、`/work/talk` が作成される
      And 結果の `lint` の `outcome` が `violations` になる
      And 結果の `lint` に、違反したファイル `pages/cover.md` と規則 `slidev-pages-lint/no-unknown-props` が記載される

    @component-integration
    Scenario: テーマにリンクの色の設定が無いと、Slidev のプロジェクトを作成し、PPTX への影響を警告で返す
      Given `/work/theme` のテーマの `pecot-theme.json` に、`pptx.linkColor` の設定が無い
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "file:/work/theme"}
        """
      Then 結果はエラーにならず、`/work/talk` が作成される
      And 結果の `warnings` に、リンクが PPTX に変換されないことと、`pptx.linkColor` の設定の方法が記載される

  @req-slide_create-006
  Rule: slide_create は、project_dir が既にあるとエラーを返し、force に true を指定したときだけ、新しい Slidev のプロジェクトに置き換える

    @component-integration
    Scenario: 既存の Slidev のプロジェクトを指定すると、何も変更せずに dest-exists のエラーを返す
      Given `/work/talk` に、利用者が編集したページのある Slidev のプロジェクトがある
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "file:/work/theme"}
        """
      Then 結果の `isError` が `true`、`kind` が `dest-exists` になる
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる

    @component-integration
    Scenario: force に true を指定すると、既存の Slidev のプロジェクトを、新しい Slidev のプロジェクトに置き換える
      Given `/work/talk` に、利用者が追加したページ `pages/old.md` のある Slidev のプロジェクトがある
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "file:/work/theme", "force": true}
        """
      Then 結果はエラーにならず、`/work/talk` にはテーマの見本から作成したページだけがある

    @component-integration
    Scenario: 指定したテーマが既存の project_dir の中にあると、force に true を指定しても、何も削除せずにエラーを返す
      Given `/work/talk` に Slidev のプロジェクトがあり、その中の `/work/talk/theme` にテーマがある
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "file:/work/talk/theme", "force": true}
        """
      Then 結果の `isError` が `true`、`kind` が `invalid-option` になる
      And 結果の `detail` に、テーマを `project_dir` の外に移動するか、別の `project_dir` を指定することが記載される
      And `/work/talk` のファイルは、`/work/talk/theme` のテーマも含めて、呼び出しの前と同じ内容になる

  @req-slide_create-007
  Rule: slide_create は、もしテーマか project_dir に問題があるなら、Slidev のプロジェクトを作成せずに、問題ごとの対処の方法をエラーで返す

    @system-integration
    Scenario: force に true を指定しても、作成に失敗すると、既存の Slidev のプロジェクトを変更しない
      Given `/work/talk` に、利用者が編集したページのある Slidev のプロジェクトがある
      And テーマのリポジトリに接続できない
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v1.0.0", "force": true}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-connection` になる
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる

    @component-integration
    Scenario: git の URL にタグを指定しないと、タグの追加を案内する
      Given `/work/talk` が存在しない
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+https://example.com/team/theme.git"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-tag-required` になる
      And 結果の `detail` に、`#<tag>` の追加が記載され、`/work/talk` は作成されない

    @system-integration
    Scenario: リポジトリに無いタグを指定すると、タグの名前の確認を案内する
      Given テーマのリポジトリに、タグ `v9.9.9` が無い
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v9.9.9"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-tag` になる
      And 結果の `detail` に、タグの名前の確認が記載され、`/work/talk` は作成されない

    @system-integration
    Scenario: テーマの依存をインストールできないと、テーマの依存の確認を案内する
      Given タグ `v1.0.0` のテーマの `package.json` に、npm のレジストリに無いパッケージへの依存がある
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v1.0.0"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-install` になる
      And 結果の `detail` に、テーマの `package.json` の `dependencies` と、ネットワークの確認が記載され、`/work/talk` は作成されない

    @component-integration
    Scenario: テーマではないディレクトリを指定すると、テーマのディレクトリの指定を案内する
      Given `/work/empty` に `package.json` が無い
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "file:/work/empty"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-unknown` になる
      And 結果の `detail` に、`package.json` のあるテーマのディレクトリの指定が記載され、`/work/talk` は作成されない

    @component-integration
    Scenario: 書き込みの権限が無くて project_dir を作成できないと、別の場所の指定を案内する
      Given ディレクトリ `/work/readonly` に、書き込みの権限が無い
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/readonly/talk", "theme": "file:/work/theme"}
        """
      Then 結果の `isError` が `true`、`kind` が `copy-failed` になる
      And 結果の `detail` に、書き込みの権限があるディレクトリの中の `project_dir` を指定することが記載される

    @system
    Scenario: リポジトリに存在しないタグ v1.0.1 を指定すると、theme-tag のエラーを返す
      Given テーマのリポジトリに、タグ `v1.0.0` だけがある
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v1.0.1"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-tag` になる
      And 結果の `detail` に、タグの名前の確認が記載される
      And `/work/talk` は作成されない

    @system
    Scenario: テーマの依存のインストールが失敗すると、theme-install のエラーを返す
      Given テーマのリポジトリのタグ `v1.0.0` のテーマに、npm のレジストリに無いパッケージへの依存がある
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v1.0.0"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-install` になる
      And 結果の `detail` に、テーマの `package.json` の `dependencies` の確認が記載される
      And `/work/talk` は作成されない

    @system
    Scenario: 接続を拒否するリポジトリを force で指定すると、既存の Slidev のプロジェクトを変更せずに theme-connection のエラーを返す
      Given `/work/talk` に、利用者が編集したページのある Slidev のプロジェクトがある
      And テーマのリポジトリが接続を拒否する
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v1.0.0", "force": true}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-connection` になる
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる

    @system
    Scenario: git の認証情報を設定せずに、認証の必要なリポジトリを指定すると、theme-auth のエラーを返し、認証の設定を案内する
      Given テーマのリポジトリが認証を要求する
      And 利用者の環境に、そのリポジトリの git の認証情報が無い
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v1.0.0"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-auth` になる
      And 結果の `detail` に、git の認証情報の設定が記載される
      And `/work/talk` は作成されない

    @system-integration
    Scenario: HTTPS のリポジトリが 401 を返すと、theme-auth のエラーを返す
      Given テーマのリポジトリの HTTPS のサーバが、認証情報の無い要求に 401 を返す
      And 利用者の環境に、そのリポジトリの git の認証情報が無い
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v1.0.0"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-auth` になる
