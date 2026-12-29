Feature: slide_sync

  Slidev のプロジェクトのテーマと、生成ファイルを更新するツールです。v-slidev が、テーマのバージョンを変更した後に使用します。

  @req-slide_sync-001
  Rule: slide_sync は、slides.md の YAML の誤りで theme を読み取れないと、ファイルを変更せずに slides.md の修正を案内する

    @component-integration
    Scenario: slides.md のタイトルの引用符を閉じていないと、利用者のレイアウトを削除せずに、修正を案内する
      Given Slidev のプロジェクト `/work/talk` の `layouts/` に、利用者の作成したレイアウトがある
      And `slides.md` で、`theme` の前の行に、引用符を閉じずに `title: "売上の報告` と記述している
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-unreadable` になる
      And 結果の `detail` に、`slides.md` の修正が記載される
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる

  @req-slide_sync-002
  Rule: slide_sync は、package.json に指定したバージョンのテーマを、Slidev のプロジェクトで使用できるようにする

    @system-integration
    Scenario: テーマのタグを新しいバージョンに変更すると、新しいバージョンのテーマで表示できる
      Given テーマのリポジトリにタグ `v1.0.0` と `v1.0.1` があり、`/work/talk` は `v1.0.0` のテーマで作成されている
      And `/work/talk` に、利用者の作成したページとレイアウトがある
      And その後に、`/work/talk/package.json` のテーマのタグを `v1.0.1` に変更している
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果はエラーにならず、`/work/talk` を Slidev でビルドすると、`v1.0.1` のレイアウトで出力される
      And `/work/talk` の `slides.md`・`package.json`・`pages/`・`layouts/` は、呼び出しの前と同じ内容になる

    @component-integration
    Scenario: リポジトリを clone した直後で node_modules が無くても、テーマを使用できるようにする
      Given Slidev のプロジェクト `/work/talk` に `node_modules` が無い
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果はエラーにならず、`theme` に、`package.json` に指定したテーマの名前とバージョンが記載される
      And `/work/talk/node_modules` から、そのテーマを読み取れる

    @system
    Scenario: package.json のタグを v1.0.0 から v2.0.0 に変更すると、node_modules のテーマを 2.0.0 にする
      Given テーマのリポジトリに、タグ `v1.0.0` と `v2.0.0` がある
      And Slidev のプロジェクト `/work/talk` は `v1.0.0` のテーマで作成されている
      And 利用者が `/work/talk/package.json` のテーマのタグを `v2.0.0` に変更した
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果はエラーにならない
      And 結果の `theme` の `spec` が `git+<リポジトリの URL>#v2.0.0` になる
      And `/work/talk/node_modules` のテーマのバージョンが 2.0.0 になる

  @req-slide_sync-007
  Rule: slide_sync は、Slidev のプロジェクトの node_modules を作成し直す

  @req-slide_sync-008
  Rule: slide_sync は、利用者の作成したファイルを変更しない

  @req-slide_sync-003
  Rule: slide_sync は、vite.config.ts と start.mjs をプラグインの現在の内容に更新し、更新したファイルの名前を警告で返す

    @component-integration
    Scenario: 利用者が vite.config.ts を編集していると、現在の内容に更新し、追加の設定を記述するファイルを案内する
      Given Slidev のプロジェクト `/work/talk` の `vite.config.ts` を、利用者が編集している
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果はエラーにならず、`/work/talk/vite.config.ts` は、`slide_create` が作成する内容と同じになる
      And 警告に、`vite.config.ts` を更新したことと、追加の設定を `setup/vite-plugins.ts` に記述することが記載される

  @req-slide_sync-004
  Rule: slide_sync は、テーマで選択できるレイアウトの一覧と、すべてのページの lint の違反を、成功の結果に含める

    @component-integration
    Scenario: レイアウトに存在しないプロパティを使用するページがあると、違反の内容を成功の結果で返す
      Given Slidev のプロジェクト `/work/talk` のページ `pages/sales.md` に、レイアウトに無いプロパティ `not_a_prop` がある
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果はエラーにならず、`lint` の `outcome` が `violations` になる
      And 結果の `lint` に、違反したファイル `pages/sales.md` と規則 `slidev-pages-lint/no-unknown-props` が記載される
      And 結果の `layouts` に、テーマの選択できるすべてのレイアウトが記載される

  @req-slide_sync-005
  Rule: slide_sync は、テーマを参照していない Slidev のプロジェクトを変更せずに、テーマの指定の方法をエラーで案内する

    @component-integration
    Scenario: テーマを参照していないと、利用者のレイアウトを削除せずに、テーマの指定の方法を案内する
      Given Slidev のプロジェクト `/work/old` は、テーマを参照していない
      And `/work/old` の `layouts/` に、利用者の作成したレイアウトがある
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/old"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-none` になる
      And 結果の `detail` に、`package.json` の `dependencies` と `slides.md` の `theme` にテーマを指定してから、`slide_sync` を呼び出すことが記載される
      And `/work/old` のファイルは、呼び出しの前と同じ内容になる

  @req-slide_sync-006
  Rule: slide_sync は、もし dir か package.json のテーマの指定に問題があるなら、ファイルを変更せずに、問題ごとの対処の方法をエラーで返す

    @component-integration
    Scenario: テーマのバージョンを npm のレジストリの形式で指定していると、node_modules を変更せずに、指定の形式を案内する
      Given Slidev のプロジェクト `/work/talk` の `package.json` で、テーマのバージョンを `^1.0.0` と指定している
      And 利用者は npm で、`/work/talk/node_modules` にテーマをインストールしている
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-unsupported-spec` になる
      And 結果の `detail` に、`git+https` の URL か `file:` のパスでテーマを指定することが記載される
      And `/work/talk` のファイルは、`node_modules` も含めて、呼び出しの前と同じ内容になる

    @component-integration
    Scenario: package.json を JSON として読み取れないと、package.json の修正を案内する
      Given Slidev のプロジェクト `/work/talk` の `package.json` に、JSON の構文の誤りがある
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-unlinked` になる
      And 結果の `detail` に、`package.json` の誤りの内容と、`package.json` の修正が記載される
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる

    @component-integration
    Scenario: package.json が無いと、package.json の作成を案内する
      Given Slidev のプロジェクト `/work/talk` の `slides.md` にテーマの名前を指定していて、`package.json` は存在しない
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-unlinked` になる
      And 結果の `detail` に、`package.json` を作成し、`dependencies` にテーマを指定することが記載される
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる

    @system-integration
    Scenario: リポジトリに存在しないタグを指定していると、タグの名前の確認を案内する
      Given Slidev のプロジェクト `/work/talk` の `package.json` で、テーマのリポジトリに無いタグ `v9.9.9` を指定している
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-tag` になる
      And 結果の `detail` に、タグの名前の確認が記載される
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる

    @component-integration
    Scenario: 存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given ディレクトリ `/work/none` は存在しない
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/none"}
        """
      Then 結果の `isError` が `true`、`kind` が `dir-not-found` になる
      And 結果の `detail` に、`slide_create` で作成したディレクトリを指定することが記載される

    @system
    Scenario: package.json のタグを、リポジトリに存在しない v1.0.1 に変更すると、theme-tag のエラーを返す
      Given テーマのリポジトリに、タグ `v1.0.0` だけがある
      And Slidev のプロジェクト `/work/talk` は `v1.0.0` のテーマで作成されている
      And 利用者が `/work/talk/package.json` のテーマのタグを `v1.0.1` に変更した
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-tag` になる
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる
