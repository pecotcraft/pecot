Feature: pecot-text-lint

  @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-001
  Rule: .feature の題・説明・step の文・コメントを、ほかのテストの文字列と同じ文の規則で検査する

    @component @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-001-001
    Scenario: 3 行目の Scenario の名前に助詞「も」が 2 回あると、2 つ目の「も」に違反を報告する
      Given .feature の 3 行目の Scenario の名前に、助詞「も」を 2 回含む文がある
      When 開発者が、.feature を text-rules で検査する
      Then 3 行目の 2 つ目の「も」に、助詞の重複の違反が報告される

    @component @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-001-002
    Scenario: 4 行目の step に 101 字の文があると、4 行目に文の長さの違反を報告する
      Given .feature の 4 行目の step に、101 字の文がある
      When 開発者が、.feature を text-rules で検査する
      Then 4 行目に、文の長さの違反が報告される

    @component @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-001-003
    Scenario: 2 行目の Feature の説明と 4 行目のコメントに冗長な表現があると、両方の行に違反を報告する
      Given .feature の 2 行目の Feature の説明に、冗長な表現がある
      And .feature の 4 行目のコメントに、冗長な表現がある
      When 開発者が、.feature を text-rules で検査する
      Then 2 行目に、冗長な表現の違反が報告される
      And 4 行目に、冗長な表現の違反が報告される

  @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-002
  Rule: doc string と表のセルの中身は、テストが製品に渡す入力なので検査しない

    @component @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-002-001
    Scenario: doc string に 101 字の文があると、違反を報告しない
      Given .feature の doc string に、101 字の文がある
      When 開発者が、.feature を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-002-002
    Scenario: 表のセルに 101 字の文があると、違反を報告しない
      Given .feature の表のセルに、101 字の文がある
      When 開発者が、.feature を text-rules で検査する
      Then 違反が 1 件も報告されない

  @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-003
  Rule: コードのファイルは、コメントと日本語を含む文字列を検査する。識別子と、JSON と YAML のキーは検査しない

    @component-integration @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-003-001
    Scenario: コードのコメント・文字列・変数の名前に助詞「も」が 2 回ずつあると、コメントと文字列の違反だけを報告する
      Given コードのコメントに、助詞「も」を 2 回含む文がある
      And 同じコードの文字列に、助詞「も」を 2 回含む文がある
      And 同じコードの変数の名前に、助詞「も」が 2 回ある
      When 開発者が、コードを text-rules で検査する
      Then コメントと文字列だけに、助詞の重複の違反が報告される

    @component-integration @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-003-002
    Scenario: JSON と YAML のキーと値に助詞「も」が 2 回ずつあると、値の違反だけを報告する
      Given JSON のキーと値のそれぞれに、助詞「も」を 2 回含む文がある
      And YAML のキーと値のそれぞれに、助詞「も」を 2 回含む文がある
      When 開発者が、JSON と YAML を text-rules で検査する
      Then JSON の値と YAML の値だけに、助詞の重複の違反が報告される

  @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-004
  Rule: .textlintignore に記載したファイルは検査しない

    @system @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-004-001
    Scenario: .textlintignore に記載した仕様書を相対パスと絶対パスで指定すると、どちらの仕様書の違反も報告しない
      Given .textlintignore に、仕様書のディレクトリが記載されている
      And 仕様書のディレクトリに、違反のある仕様書が 2 つある
      And ほかのディレクトリに、違反のある手順書がある
      When 開発者が、仕様書を相対パスと絶対パスで 1 つずつ指定し、手順書と一緒に text-rules で検査する
      Then 手順書の違反だけが報告される

  @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-005
  Rule: --commit-msg を指定すると、git のコミットメッセージのファイルから、コメントと差分、件名の先頭の type(scope): を除いて検査する

    @component-integration @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-005-001
    Scenario: コミットメッセージのコメント・本文・差分に違反があると、本文の違反だけを報告する
      Given コミットメッセージの件名が、scope が 5 つある type(scope): で始まっている
      And コミットメッセージの 3 行目のコメントに、違反のある文がある
      And コミットメッセージの 4 行目の本文に、違反のある文がある
      And コミットメッセージの末尾の差分に、違反のある文がある
      When 開発者が、コミットメッセージを text-rules で検査する
      Then 4 行目の本文の違反だけが報告される

  @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-006
  Rule: pecot-text-lint は、もし違反があるなら、違反ごとにファイルのパス・位置・規則の名前・理由を 1 行で出力する

    @system @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-006-001
    Scenario: BOM で始まる、改行が CRLF の文書の 3 行目に違反があると、元の文書での違反の位置を出力する
      Given BOM で始まる、改行が CRLF の文書がある
      And 文書の 3 行目に、助詞「も」を 2 回含む文がある
      When 開発者が、文書を text-rules で検査する
      Then 文書のパス、2 つ目の「も」の行と列、規則の名前、理由が、1 行で出力される
      And 終了コード 1 で終了する

    @system @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-006-002
    Scenario: コードの文字列で違反の前に改行と「あ」のエスケープがあると、コードでの違反の位置を出力する
      Given コードの文字列に、助詞「も」を 2 回含む文がある
      And 文の前に、改行のエスケープと「あ」のエスケープがある
      When 開発者が、コードを text-rules で検査する
      Then エスケープを変換する前のコードでの、2 つ目の「も」の行と列が出力される
      And 終了コード 1 で終了する

    @component-integration @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-006-003
    Scenario: 見出しの後の段落の先頭に 101 字の文があると、3 行目の 1 列目に文の長さの違反を報告する
      Given 文書の 1 行目に、見出しがある
      And 文書の 3 行目の段落の先頭に、101 字の文がある
      When 開発者が、文書を text-rules で検査する
      Then 3 行目の 1 列目だけに、文の長さの違反が報告される

    @component-integration @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-006-004
    Scenario: 見出しの後の箇条書きの項目の先頭に 101 字の文があると、3 行目の 3 列目に文の長さの違反を報告する
      Given 文書の 1 行目に、見出しがある
      And 文書の 3 行目の箇条書きの項目の先頭に、101 字の文がある
      When 開発者が、文書を text-rules で検査する
      Then 3 行目の 3 列目だけに、文の長さの違反が報告される

  @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-007
  Rule: pecot-text-lint は、もし違反があるなら、終了コード 1 で終了する

  @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-008
  Rule: pecot-text-lint は、違反の無いファイルを検査すると、終了コード 0 で終了する

    @system @TEXT_RULES-COMMAND-PECOT_TEXT_LINT-008-001
    Scenario: 文書に違反の無い文だけがあると、何も出力せずに終了コード 0 で終了する
      Given 文書に、違反の無い文だけがある
      When 開発者が、文書を text-rules で検査する
      Then 何も出力されない
      And 終了コード 0 で終了する
