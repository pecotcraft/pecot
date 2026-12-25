Feature: pecot-text-lint

  @req-pecot-text-lint-001
  Rule: .feature の題・説明・step の文・コメントを、ほかのテストの文字列と同じ文の規則で検査する

    @component
    Scenario: Scenario の名前の違反を、ファイルの行と桁で報告する
      Given .feature の 3 行目の Scenario の名前に、助詞「も」を 2 回含む文がある
      When その .feature を文の規則にかける
        """
        sample.feature
        """
      Then 3 行目の、2 つ目の「も」の桁で no-doubled-joshi の違反が報告される

    @component
    Scenario: step の文の違反を報告する
      Given .feature の Given の step に、101 字の文がある
      When その .feature を文の規則にかける
        """
        sample.feature
        """
      Then その step の行で sentence-length の違反が報告される

    @component
    Scenario: Feature の説明とコメントの違反を報告する
      Given Feature の説明の行と、# で始まるコメントの行に、それぞれ違反がある
      When その .feature を文の規則にかける
        """
        sample.feature
        """
      Then 2 つの行のそれぞれで違反が報告される

  @req-pecot-text-lint-002
  Rule: doc string と表のセルの中身は、テストが製品に渡す入力なので検査しない

    @component
    Scenario: doc string の中の違反は報告しない
      Given step の doc string に、101 字の文がある
      When その .feature を文の規則にかける
        """
        sample.feature
        """
      Then 違反は報告されない

    @component
    Scenario: 表のセルの中の違反は報告しない
      Given step の表のセルに、101 字の文がある
      When その .feature を文の規則にかける
        """
        sample.feature
        """
      Then 違反は報告されない

  @req-pecot-text-lint-003
  Rule: コードのファイルは、コメントと日本語を含む文字列を検査する。識別子と、JSON と YAML のキーは検査しない

    @component-integration
    Scenario: コメントと文字列を検査し、識別子は検査しない
      Given `src/sample.ts` のコメント、文字列、変数の名前に、助詞「も」を 2 回含む語句が 1 つずつある
      When 開発者が `pecot-text-lint src/sample.ts` を実行する
        """
        pecot-text-lint src/sample.ts
        """
      Then コメントの行と文字列の行の違反だけが出力される

    @component-integration
    Scenario: JSON と YAML は、値を検査し、キーは検査しない
      Given `data/sample.json` と `data/sample.yaml` のキーと値に、助詞「も」を 2 回含む文が 1 つずつある
      When 開発者が `pecot-text-lint data/sample.json data/sample.yaml` を実行する
        """
        pecot-text-lint data/sample.json data/sample.yaml
        """
      Then 2 つのファイルの値の違反だけが出力される

  @req-pecot-text-lint-004
  Rule: .textlintignore に記載したファイルは検査しない

    @system
    Scenario: .textlintignore のパスは、相対パスと絶対パスのどちらで指定しても検査しない
      Given `.textlintignore` に `specs/**` の行がある
      And `specs/a.md`・`specs/b.md`・`docs/a.md` のそれぞれに、違反のある文がある
      When 開発者が、`specs/a.md` の相対パス、`specs/b.md` の絶対パス、`docs/a.md` を指定して `pecot-text-lint` を実行する
        """
        pecot-text-lint specs/a.md $DIRECTORY/specs/b.md docs/a.md
        """
      Then `docs/a.md` の違反だけが出力される

  @req-pecot-text-lint-005
  Rule: textlint-disable のコメントから textlint-enable のコメントまでは、違反を報告しない。規則の名前を記載すると、その規則だけを無効にする

    @system
    Scenario: 文書のコメントで無効にした範囲の違反は報告しない
      Given `docs/quote.md` に、`textlint-disable` のコメント、違反のある文、`textlint-enable` のコメント、違反のある文が、この順にある
      When 開発者が `pecot-text-lint docs/quote.md` を実行する
        """
        pecot-text-lint docs/quote.md
        """
      Then `textlint-enable` のコメントの後の違反だけが出力される

    @system
    Scenario: コードのコメントで無効にした範囲の違反は報告しない
      Given `src/sample.ts`・`src/sample.vue`・`features/sample.feature` のそれぞれに、同じ順のコメントと違反のある文がある
      When 開発者が `pecot-text-lint src/sample.ts src/sample.vue features/sample.feature` を実行する
        """
        pecot-text-lint src/sample.ts src/sample.vue features/sample.feature
        """
      Then ファイルごとに、`textlint-enable` のコメントの後の違反だけが出力される

    @system
    Scenario: 規則の名前を記載すると、ほかの規則の違反は報告する
      Given `docs/rule.md` に、`<!-- textlint-disable no-doubled-joshi -- 引用の文 -->` のコメントがある
      And コメントの後の文に、`no-doubled-joshi` と `sentence-length` の両方の違反がある
      When 開発者が `pecot-text-lint docs/rule.md` を実行する
        """
        pecot-text-lint docs/rule.md
        """
      Then `sentence-length` の違反だけが出力される

  @req-pecot-text-lint-006
  Rule: --commit-msg を指定すると、git のコミットメッセージのファイルから、コメントと差分、件名の先頭の type(scope): を除いて検査する

    @component-integration
    Scenario: コメントと差分と本文に違反があると、本文の違反だけを出力する
      Given コミットメッセージの件名が、scope が 5 つある `type(scope):` で始まる
      And 3 行目の `#` で始まるコメントと、4 行目の本文に、違反のある文がある
      And `git commit -v` が末尾に追加した差分にも、違反のある文がある
      When 開発者が `pecot-text-lint --commit-msg .git/COMMIT_EDITMSG` を実行する
        """
        pecot-text-lint --commit-msg .git/COMMIT_EDITMSG
        """
      Then `.git/COMMIT_EDITMSG` の 4 行目の違反だけが出力される
      And 終了コード 1 で終了する
