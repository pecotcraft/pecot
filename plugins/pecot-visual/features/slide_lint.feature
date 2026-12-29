Feature: slide_lint

  Slidev のスライドの全体を検査し、規則の違反を一覧にするツールです。v-slidev が、スライドを編集した後に使用します。

  @req-slide_lint-001
  Rule: slide_lint は、Slidev のプロジェクトの pages/ にあるページと slides.md を、テーマが指定した規則で検査し、違反の位置・規則・内容を返す。ファイルは変更しない

    @system
    Scenario: サブディレクトリのページと slides.md に違反があると、両方の違反を返す
      Given Slidev のプロジェクト `/work/talk` のテーマは、見出しの文字数の上限を、規則 `text-constraints/max-chars` で定めている
      And `pages/sales/long.md` の見出しは上限を超え、`slides.md` は存在しないページ `./pages/none.md` を参照している
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `violations` に、`pages/sales/long.md` の `text-constraints/max-chars` の違反が、行番号と内容と一緒に記載される
      And 結果の `violations` に、`slides.md` の `slidev-pages-lint/no-missing-page` の違反が、行番号と内容と一緒に記載される
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる

  @req-slide_lint-002
  Rule: slide_lint は、違反を検出してもエラーにせず、違反の有無を outcome で、違反の件数を重大度ごとに返す

    @system
    Scenario: slide_page で作成したページだけのデッキを検査すると、違反を返さない
      Given Slidev のプロジェクト `/work/talk` の `slides.md` に、テーマのすべてのレイアウトのページを `slide_page` で作成して登録している
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果はエラーにならず、`outcome` が `clean`、`violations` が空になる

    @component-integration
    Scenario: 重大度が warn の規則だけに違反しても、違反を返す
      Given Slidev のプロジェクト `/work/talk` のテーマは、規則 `text-constraints/max-chars` の重大度を `warn` に指定している
      And `slides.md` に登録した `pages/long.md` の見出しは、文字数の上限を超えている。ほかの違反は無い
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果はエラーにならず、`outcome` が `violations` になる
      And 結果の `errorCount` が 0、`warningCount` が 1 になる

  @req-slide_lint-003
  Rule: slide_lint は、frontmatter の YAML に誤りがあると、誤りの位置と修正の方法を、違反として返す

    @component-integration
    Scenario: ページの見出しにコロンと空白を引用符なしで記述すると、YAML の誤りを違反として返す
      Given Slidev のプロジェクト `/work/talk` のページ `pages/sales.md` の frontmatter に、`heading: 売上: 前年比` と記述している
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `outcome` が `violations` になる
      And 結果の `violations` に、`pages/sales.md` の `slidev-pages-lint/valid-frontmatter` の違反が記載される
      And その違反に、誤りのある行番号と、値を引用符で囲む案内が記載される

    @component-integration
    Scenario: slides.md のタイトルにコロンと空白を引用符なしで記述しても、デッキを検査し、YAML の誤りを違反として返す
      Given Slidev のプロジェクト `/work/talk` の `slides.md` で、`theme` の次の行に `title: 売上: 前年比` と記述している
      And `pages/long.md` の見出しは、文字数の上限を超えている
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果はエラーにならず、`violations` に、`slides.md` の `slidev-pages-lint/valid-frontmatter` の違反が記載される
      And 結果の `violations` に、`pages/long.md` の `text-constraints/max-chars` の違反も記載される

  @req-slide_lint-004
  Rule: slide_lint は、デッキを検査できないと、違反の有無を返さずに、問題ごとの対処の方法をエラーで返す

    @component-integration
    Scenario: 存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given ディレクトリ `/work/none` は存在しない
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/none"}
        """
      Then 結果の `isError` が `true`、`kind` が `dir-not-found` になる
      And 結果の `detail` に、`slide_create` で作成したディレクトリを指定することが記載される

    @component-integration
    Scenario: slides.md が存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given ディレクトリ `/work/empty` に `slides.md` が無い
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/empty"}
        """
      Then 結果の `isError` が `true`、`kind` が `not-slidev-project` になる
      And 結果の `detail` に、`slide_create` で作成したディレクトリを指定することが記載される

    @component-integration
    Scenario: YAML の誤りで slides.md の theme を読み取れないと、slides.md の修正を案内する
      Given Slidev のプロジェクト `/work/talk` の `slides.md` で、`theme` の前の行に、引用符を閉じずに `title: "売上の報告` と記述している
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-unreadable` になる
      And 結果の `detail` に、YAML の誤りの内容と、`slides.md` の修正が記載される
      And 結果の `detail` に、`slide_sync` の呼び出しは記載されない

    @component-integration
    Scenario: テーマが node_modules に無い Slidev のプロジェクトを指定すると、slide_sync の呼び出しを案内する
      Given Slidev のプロジェクト `/work/talk` の `node_modules` に、`slides.md` の `theme` に指定したテーマは無い
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-unlinked` になる
      And 結果の `detail` に、`dir` だけを指定した `slide_sync` の呼び出しが案内される

    @component-integration
    Scenario: テーマのレイアウトの仕様に YAML の誤りがあると、誤りのあるファイルと修正の方法を返す
      Given Slidev のプロジェクト `/work/talk` のテーマの `references/sales.yaml` に、`description: 売上: 前年比` と記述している
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `invalid-reference` になる
      And 結果の `detail` に、誤りのある行番号と、テーマの名前と、テーマの `references/sales.yaml` を修正する案内が記載される
