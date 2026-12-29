Feature: slide_page

  選択したレイアウトから、Slidev のページのファイルを作成するツールです。v-slidev が、スライドにページを追加するときに使用します。

  @req-slide_page-001
  Rule: slide_page は、指定したレイアウトの見本から、pages/ の直下にページを作成し、レイアウトの仕様を返す。slides.md は変更しない

    @system
    Scenario: レイアウトとファイル名を指定すると、見本のページを作成し、レイアウトの仕様を返す
      Given Slidev のプロジェクト `/work/talk` のテーマに、見本のあるレイアウト `plain` がある
      When エージェントが `slide_page` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "layout": "plain", "file": "sales"}
        """
      Then `/work/talk/pages/sales.md` が、`plain` の見本と同じ内容で作成される
      And 結果の `path` が `/work/talk/pages/sales.md` になり、`reference` に `plain` の仕様の全文が記載される
      And `/work/talk/slides.md` は、呼び出しの前と同じ内容になる

    @component-integration
    Scenario: Slidev のプロジェクトに pages/ が無いと、pages/ を作成してページを作成する
      Given Slidev のプロジェクト `/work/talk` のテーマに、見本のあるレイアウト `plain` がある
      And `/work/talk` に `pages/` が無い
      When エージェントが `slide_page` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "layout": "plain", "file": "sales"}
        """
      Then 結果はエラーにならず、`/work/talk/pages/sales.md` が作成される

    @component-integration
    Scenario: 見本を frontmatter: |- で記述したレイアウトでも、見本のページを作成する
      Given Slidev のプロジェクト `/work/talk` のテーマで、レイアウト `plain` の見本を `frontmatter: |-` で記述している
      When エージェントが `slide_page` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "layout": "plain", "file": "sales"}
        """
      Then 結果はエラーにならず、`/work/talk/pages/sales.md` が、`plain` の見本と同じ内容で作成される

  @req-slide_page-002
  Rule: slide_page は、レイアウトの仕様が参照する共通の仕様を、すべて返す。その共通の仕様が存在しないと、ページを作成せずにエラーを返す

    @component-integration
    Scenario: 共通の仕様の名前を 1 行の配列で記述したレイアウトでも、共通の仕様を返す
      Given Slidev のプロジェクト `/work/talk` のテーマで、レイアウト `plain` の仕様に `includes: [_common]` と記述している
      When エージェントが `slide_page` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "layout": "plain", "file": "sales"}
        """
      Then 結果の `includes` の `_common` に、テーマの `_common.yaml` の全文が記載される

    @component-integration
    Scenario: 参照する共通の仕様がテーマに存在しないと、ページを作成せずに、共通の仕様の追加を案内する
      Given Slidev のプロジェクト `/work/talk` のテーマで、レイアウト `plain` の仕様に `includes` で `_common` を指定している
      And テーマに `_common.yaml` が無い
      When エージェントが `slide_page` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "layout": "plain", "file": "sales"}
        """
      Then 結果の `isError` が `true`、`kind` が `broken-reference` になる
      And 結果の `detail` に、テーマに `_common.yaml` を追加することが記載され、`/work/talk/pages/sales.md` は作成されない

  @req-slide_page-003
  Rule: slide_page は、同じ名前のページが存在するとエラーを返し、force に true を指定したときだけ、ページを上書きする

    @component-integration
    Scenario: 同じ名前のページが存在すると、ページを変更せずに file-exists のエラーを返す
      Given Slidev のプロジェクト `/work/talk` のテーマに、見本のあるレイアウト `plain` がある
      And `/work/talk` に、利用者の編集した `pages/sales.md` がある
      When エージェントが `slide_page` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "layout": "plain", "file": "sales"}
        """
      Then 結果の `isError` が `true`、`kind` が `file-exists` になる
      And 結果の `detail` に、`force` の指定か、別のファイル名の指定が案内される
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる

    @component-integration
    Scenario: force に true を指定すると、同じ名前のページを見本の内容で上書きする
      Given Slidev のプロジェクト `/work/talk` のテーマに、見本のあるレイアウト `plain` がある
      And `/work/talk` に、利用者の編集した `pages/sales.md` がある
      When エージェントが `slide_page` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "layout": "plain", "file": "sales", "force": true}
        """
      Then 結果はエラーにならず、`/work/talk/pages/sales.md` は `plain` の見本と同じ内容になる

  @req-slide_page-004
  Rule: slide_page は、dir・layout・file の指定に問題があると、ページを作成せずに、問題ごとの対処の方法をエラーで返す

    @component-integration
    Scenario: テーマに存在しないレイアウトを指定すると、選択できるレイアウトの一覧を返す
      Given Slidev のプロジェクト `/work/talk` のテーマに、レイアウト `none` が無い
      When エージェントが `slide_page` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "layout": "none", "file": "sales"}
        """
      Then 結果の `isError` が `true`、`kind` が `unknown-layout` になる
      And 結果の `categories` にテーマの提示カテゴリが、`layouts` に選択できるすべてのレイアウトが記載される
      And `/work/talk/pages/sales.md` は作成されない

    @component-integration
    Scenario: 数字で始まるファイル名を指定すると、英字で始まるファイル名の指定を案内する
      Given Slidev のプロジェクト `/work/talk` のテーマに、見本のあるレイアウト `plain` がある
      When エージェントが `slide_page` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "layout": "plain", "file": "01-sales"}
        """
      Then 結果の `isError` が `true`、`kind` が `numeric-filename-prefix` になる
      And 結果の `detail` に、数字で始まらない英語のファイル名の指定が記載され、`/work/talk/pages/01-sales.md` は作成されない

    @component-integration
    Scenario: パスの区切りを含むファイル名を指定すると、pages/ の外にファイルを作成せずにエラーを返す
      Given Slidev のプロジェクト `/work/talk` のテーマに、見本のあるレイアウト `plain` がある
      When エージェントが `slide_page` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "layout": "plain", "file": "../sales"}
        """
      Then 結果の `isError` が `true`、`kind` が `invalid-file-name` になる
      And 結果の `detail` に、`pages/` の直下だけにページを作成することが記載され、`/work/talk/sales.md` は作成されない

    @component-integration
    Scenario: 存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given ディレクトリ `/work/none` は存在しない
      When エージェントが `slide_page` を次の入力で呼び出す
        """
        {"dir": "/work/none", "layout": "plain", "file": "sales"}
        """
      Then 結果の `isError` が `true`、`kind` が `dir-not-found` になる
      And 結果の `detail` に、`slide_create` で作成したディレクトリを指定することが記載され、`/work/none` は作成されない

    @component-integration
    Scenario: slides.md が存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given ディレクトリ `/work/empty` に `slides.md` が無い
      When エージェントが `slide_page` を次の入力で呼び出す
        """
        {"dir": "/work/empty", "layout": "plain", "file": "sales"}
        """
      Then 結果の `isError` が `true`、`kind` が `not-slidev-project` になる
      And 結果の `detail` に、`slide_create` で作成したディレクトリを指定することが記載され、`/work/empty/pages/sales.md` は作成されない
