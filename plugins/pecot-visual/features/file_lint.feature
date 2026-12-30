Feature: file_lint

  編集したファイルを検査し、規則の違反をエージェントに通知するツールです。エージェントがファイルを編集した後に、hook が使用します。

  @req-file_lint-001
  Rule: file_lint は、Slidev のプロジェクトの pages/ のページか slides.md を編集すると、テーマの規則で検査し、違反を返す

    @system
    Scenario: ページの見出しが文字数の上限を超えると、違反した規則の名前を返す
      Given Slidev のプロジェクトのテーマは、見出しの文字数の上限を、規則 `text-constraints/max-chars` で定めている
      When エージェントが、見出しの文字数が上限を超えるページ `pages/long.md` を作成し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/pages/long.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `hookSpecificOutput.additionalContext` に、`pages/long.md` のパスと `text-constraints/max-chars` が記載される
      And `pages/long.md` の内容は変わらない

    @component-integration
    Scenario: slides.md で参照するページのファイルが無いと、違反を返す
      Given Slidev のプロジェクトに `pages/none.md` は無い
      When エージェントが `slides.md` に `src: ./pages/none.md` を記述し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/slides.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `additionalContext` に、`slidev-pages-lint/no-missing-page` と `./pages/none.md` が記載される

    @component-integration
    Scenario: 重大度が warn の規則だけに違反しても、違反を返す
      Given Slidev のプロジェクトのテーマは、規則 `text-constraints/max-chars` の重大度を `warn` に指定している
      When エージェントが、見出しの文字数が上限を超えるページ `pages/long.md` を作成し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/pages/long.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `additionalContext` に、`text-constraints/max-chars` が記載される

    @component-integration
    Scenario: ページの見出しにコロンと空白を引用符なしで記述すると、YAML の誤りを違反として返す
      Given Slidev のプロジェクト `/work/talk` に、ページ `pages/sales.md` がある
      When エージェントが `pages/sales.md` の frontmatter に `heading: 売上: 前年比` と記述し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/talk/pages/sales.md", "cwd": "/work/talk"}
        """
      Then 結果の `additionalContext` に、`slidev-pages-lint/valid-frontmatter` と、値を引用符で囲む案内が記載される

  @req-file_lint-002
  Rule: file_lint は、git のリポジトリのルートの `.textlintignore` に記載されたファイルが編集されると、検査せずに、空のオブジェクトを返す

    @system-integration
    Scenario: リポジトリのルートの .textlintignore に記載された文書を編集すると、空のオブジェクトを返す
      Given git のリポジトリ `/work/repo` のルートの `.textlintignore` に、`specs/**` が記載されている
      When エージェントが、誇張表現のある文書 `/work/repo/specs/spec.md` を作成し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/repo/specs/spec.md", "cwd": "/work/repo/specs"}
        """
      Then 結果の `structuredContent` が `{}` になる

    @system
    Scenario: ルートの .textlintignore に drafts/** があると、drafts/memo.md の違反を返さない
      Given git のリポジトリ `/work/repo` のルートの `.textlintignore` に、`drafts/**` が記載されている
      And `/work/repo/drafts/memo.md` に、誇張表現がある
      When フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/repo/drafts/memo.md", "cwd": "/work/repo/drafts"}
        """
      Then 結果の `structuredContent` が `{}` になる

  @req-file_lint-006
  Rule: file_lint は、スライド以外の文書・コード・設定・`.feature` が編集されると、その直後に textlint で検査し、違反を返す

    @component-integration
    Scenario: 文書に textlint の規則の違反があると、違反した位置と規則の名前を返す
      Given 作業ディレクトリ `/work` は Slidev のプロジェクトではない
      When エージェントが、3 行目に誇張表現のある文書 `/work/docs/note.md` を作成し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/docs/note.md", "cwd": "/work"}
        """
      Then 結果の `additionalContext` に、`/work/docs/note.md:3:1` と `no-ai-hype-expressions` が記載される
      And `/work/docs/note.md` の内容は変わらない

  @req-file_lint-003
  Rule: file_lint は、編集したファイルから違反を検出しないと、空のオブジェクトを返す

    @component-integration
    Scenario: ページから違反を検出しないと、空のオブジェクトを返す
      Given Slidev のプロジェクトのページ `pages/clean.md` に、テーマの規則の違反は無い
      When エージェントが `pages/clean.md` を編集し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/pages/clean.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `structuredContent` が `{}` になる

    @component-integration
    Scenario: 文書から違反を検出しないと、空のオブジェクトを返す
      Given 文書 `/work/docs/clean.md` に、textlint の規則の違反は無い
      When エージェントが `/work/docs/clean.md` を編集し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/docs/clean.md", "cwd": "/work"}
        """
      Then 結果の `structuredContent` が `{}` になる

  @req-file_lint-004
  Rule: file_lint は、検査を完了できないと、エラーにせず、ファイルを検査していないことと理由を返す

    @component-integration
    Scenario: テーマが node_modules に無い Slidev のプロジェクトのページを編集すると、ページを検査していないことと、slide_sync の実行の案内を返す
      Given Slidev のプロジェクトの `node_modules` に、`slides.md` の `theme` に指定したテーマは無い
      When エージェントがページ `pages/cover.md` を編集し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/pages/cover.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `isError` が `true` にならない
      And 結果の `additionalContext` に、`eslint not run` と、理由 `theme-unlinked` と、`slide_sync` の実行の案内が記載される

    @component-integration
    Scenario: 編集した文書が削除されていると、文書を検査していないことと理由を返す
      Given エージェントが編集した文書 `/work/docs/gone.md` は、すでに削除されている
      When フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/docs/gone.md", "cwd": "/work"}
        """
      Then 結果の `isError` が `true` にならない
      And 結果の `additionalContext` に、`text lint not run` と、文書の読み込みに失敗した理由が記載される

  @req-file_lint-005
  Rule: file_lint は、テーマの規則の違反を 3500 バイトまで、textlint の違反を 3000 バイトまで返し、省略した違反の件数を知らせる

    @component-integration
    Scenario: ページの違反が 3500 バイトを超えると、上限までの違反と、省略した違反の件数を返す
      Given Slidev のプロジェクトのテーマの `plain` のレイアウトに、`unknown_0` から `unknown_79` までの項目は無い
      When エージェントが、この 80 個の項目を記述した `layout: plain` のページ `pages/many.md` を作成し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/pages/many.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 結果の `additionalContext` に、3500 バイトに収まる行までの違反が記載される
      And 最後の行に、省略した違反の件数が記載され、記載された違反の件数との合計が 80 になる

    @component-integration
    Scenario: 文書の違反が 3000 バイトを超えると、上限までの違反と、省略した違反の件数を返す
      Given 作業ディレクトリ `/work` は Slidev のプロジェクトではない
      When エージェントが、textlint の規則の違反が 1 件ずつある段落を 60 個記述した文書 `/work/docs/many.md` を作成し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/docs/many.md", "cwd": "/work"}
        """
      Then 結果の `additionalContext` に、3000 バイトに収まる行までの違反が記載される
      And 最後の行に、省略した違反の件数が記載され、記載された違反の件数との合計が 60 になる
