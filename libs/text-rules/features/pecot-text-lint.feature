Feature: pecot-text-lint

  @req-pecot-text-lint-001
  Rule: .feature の題・説明・step の文・コメントを、ほかのテストの文字列と同じ文の規則で検査する

    @component @scenario-pecot-text-lint-001
    Scenario: 3 行目の Scenario の名前に助詞「も」が 2 回あると、2 つ目の「も」に違反を報告する
      Given .feature の 3 行目の Scenario の名前に、助詞「も」を 2 回含む文がある
      When 開発者が、.feature を text-rules で検査する
      Then 3 行目の 2 つ目の「も」に、助詞の重複の違反が報告される

    @component @scenario-pecot-text-lint-002
    Scenario: 4 行目の step に 101 字の文があると、4 行目に文の長さの違反を報告する
      Given .feature の 4 行目の step に、101 字の文がある
      When 開発者が、.feature を text-rules で検査する
      Then 4 行目に、文の長さの違反が報告される

    @component @scenario-pecot-text-lint-003
    Scenario: 2 行目の Feature の説明と 4 行目のコメントに冗長な表現があると、両方の行に違反を報告する
      Given .feature の 2 行目の Feature の説明に、冗長な表現がある
      And .feature の 4 行目のコメントに、冗長な表現がある
      When 開発者が、.feature を text-rules で検査する
      Then 2 行目に、冗長な表現の違反が報告される
      And 4 行目に、冗長な表現の違反が報告される

  @req-pecot-text-lint-002
  Rule: doc string と表のセルの中身は、テストが製品に渡す入力なので検査しない

    @component @scenario-pecot-text-lint-004
    Scenario: doc string に 101 字の文があると、違反を報告しない
      Given .feature の doc string に、101 字の文がある
      When 開発者が、.feature を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component @scenario-pecot-text-lint-005
    Scenario: 表のセルに 101 字の文があると、違反を報告しない
      Given .feature の表のセルに、101 字の文がある
      When 開発者が、.feature を text-rules で検査する
      Then 違反が 1 件も報告されない

  @req-pecot-text-lint-003
  Rule: コードのファイルは、コメントと日本語を含む文字列を検査する。識別子と、JSON と YAML のキーは検査しない

    @component-integration @scenario-pecot-text-lint-006
    Scenario: コードのコメント・文字列・変数の名前に助詞「も」が 2 回ずつあると、コメントと文字列の違反だけを報告する
      Given コードのコメントに、助詞「も」を 2 回含む文がある
      And 同じコードの文字列に、助詞「も」を 2 回含む文がある
      And 同じコードの変数の名前に、助詞「も」が 2 回ある
      When 開発者が、コードを text-rules で検査する
      Then コメントと文字列だけに、助詞の重複の違反が報告される

    @component-integration @scenario-pecot-text-lint-007
    Scenario: JSON と YAML のキーと値に助詞「も」が 2 回ずつあると、値の違反だけを報告する
      Given JSON のキーと値のそれぞれに、助詞「も」を 2 回含む文がある
      And YAML のキーと値のそれぞれに、助詞「も」を 2 回含む文がある
      When 開発者が、JSON と YAML を text-rules で検査する
      Then JSON の値と YAML の値だけに、助詞の重複の違反が報告される

  @req-pecot-text-lint-004
  Rule: .textlintignore に記載したファイルは検査しない

    @system @scenario-pecot-text-lint-008
    Scenario: .textlintignore に記載した仕様書を相対パスと絶対パスで指定すると、どちらの仕様書の違反も報告しない
      Given .textlintignore に、仕様書のディレクトリが記載されている
      And 仕様書のディレクトリに、違反のある仕様書が 2 つある
      And ほかのディレクトリに、違反のある手順書がある
      When 開発者が、仕様書を相対パスと絶対パスで 1 つずつ指定し、手順書と一緒に text-rules で検査する
      Then 手順書の違反だけが報告される

  @req-pecot-text-lint-005
  Rule: textlint-disable のコメントから textlint-enable のコメントまでは、違反を報告しない。規則の名前を記載すると、その規則だけを無効にする

    @system @scenario-pecot-text-lint-009
    Scenario: 文書の 1 つ目の文をコメントで検査の対象外にすると、2 つ目の文の違反だけを報告する
      Given 文書に、違反のある文が 2 つある
      And 1 つ目の文が、textlint-disable のコメントと textlint-enable のコメントの間にある
      When 開発者が、文書を text-rules で検査する
      Then 2 つ目の文の違反だけが報告される

    @system @scenario-pecot-text-lint-010
    Scenario: TypeScript・Vue・.feature の 1 つ目の文をコメントで検査の対象外にすると、2 つ目の文の違反だけを報告する
      Given TypeScript・Vue・.feature のファイルのそれぞれに、違反のある文が 2 つある
      And どのファイルでも、1 つ目の文が、textlint-disable のコメントと textlint-enable のコメントの間にある
      When 開発者が、3 つのファイルを text-rules で検査する
      Then どのファイルでも、2 つ目の文の違反だけが報告される

    @system @scenario-pecot-text-lint-011
    Scenario: 助詞の重複の規則だけをコメントで無効にすると、同じ文の文の長さの違反だけを報告する
      Given 文書に、助詞「も」を 2 回含む、100 字を超える文がある
      And 文の前に、助詞の重複の規則の名前を記載した textlint-disable のコメントがある
      When 開発者が、文書を text-rules で検査する
      Then 文の長さの違反だけが報告される

  @req-pecot-text-lint-006
  Rule: --commit-msg を指定すると、git のコミットメッセージのファイルから、コメントと差分、件名の先頭の type(scope): を除いて検査する

    @component-integration @scenario-pecot-text-lint-012
    Scenario: コミットメッセージのコメント・本文・差分に違反があると、本文の違反だけを報告する
      Given コミットメッセージの件名が、scope が 5 つある type(scope): で始まっている
      And コミットメッセージの 3 行目のコメントに、違反のある文がある
      And コミットメッセージの 4 行目の本文に、違反のある文がある
      And コミットメッセージの末尾の差分に、違反のある文がある
      When 開発者が、コミットメッセージを text-rules で検査する
      Then 4 行目の本文の違反だけが報告される

  @req-pecot-text-lint-007
  Rule: pecot-text-lint は、もし違反があるなら、違反ごとにファイルのパス・位置・規則の名前・理由を 1 行で出力する

    @system @scenario-pecot-text-lint-013
    Scenario: BOM で始まる、改行が CRLF の文書の 3 行目に違反があると、元の文書での違反の位置を出力する
      Given BOM で始まる、改行が CRLF の文書がある
      And 文書の 3 行目に、助詞「も」を 2 回含む文がある
      When 開発者が、文書を text-rules で検査する
      Then 文書のパス、2 つ目の「も」の行と列、規則の名前、理由が、1 行で出力される
      And 終了コード 1 で終了する

    @system @scenario-pecot-text-lint-014
    Scenario: コードの文字列で違反の前に改行と「あ」のエスケープがあると、コードでの違反の位置を出力する
      Given コードの文字列に、助詞「も」を 2 回含む文がある
      And 文の前に、改行のエスケープと「あ」のエスケープがある
      When 開発者が、コードを text-rules で検査する
      Then エスケープを変換する前のコードでの、2 つ目の「も」の行と列が出力される
      And 終了コード 1 で終了する

    @component-integration @scenario-pecot-text-lint-027
    Scenario: 見出しの後の段落の先頭に 101 字の文があると、3 行目の 1 列目に文の長さの違反を報告する
      Given 文書の 1 行目に、見出しがある
      And 文書の 3 行目の段落の先頭に、101 字の文がある
      When 開発者が、文書を text-rules で検査する
      Then 3 行目の 1 列目だけに、文の長さの違反が報告される

    @component-integration @scenario-pecot-text-lint-028
    Scenario: 見出しの後の箇条書きの項目の先頭に 101 字の文があると、3 行目の 3 列目に文の長さの違反を報告する
      Given 文書の 1 行目に、見出しがある
      And 文書の 3 行目の箇条書きの項目の先頭に、101 字の文がある
      When 開発者が、文書を text-rules で検査する
      Then 3 行目の 3 列目だけに、文の長さの違反が報告される

  @req-pecot-text-lint-012
  Rule: pecot-text-lint は、もし違反があるなら、終了コード 1 で終了する

  @req-pecot-text-lint-013
  Rule: pecot-text-lint は、違反の無いファイルを検査すると、終了コード 0 で終了する

    @system @scenario-pecot-text-lint-015
    Scenario: 文書に違反の無い文だけがあると、何も出力せずに終了コード 0 で終了する
      Given 文書に、違反の無い文だけがある
      When 開発者が、文書を text-rules で検査する
      Then 何も出力されない
      And 終了コード 0 で終了する

  @req-pecot-text-lint-008
  Rule: pecot-text-lint は、検査する文章に含まれるコード・HTML のタグの属性・HTML のコメントの中の違反を報告しない

    @component-integration @scenario-pecot-text-lint-016
    Scenario: 文書のインラインコード・コードブロック・HTML のタグの属性だけに助詞「も」を 2 回含む文があると、違反を報告しない
      Given 文書のインラインコード・コードブロック・HTML のタグの属性だけに、助詞「も」を 2 回含む文がある
      And コードのファイルの文字列に、文書と同じ内容がある
      When 開発者が、文書とコードのファイルを text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-pecot-text-lint-017
    Scenario: 文末が「である」の項目の次の項目で、インラインコードに `設定します。` があると、違反を報告しない
      Given 文書に、文末が「である」の箇条書きの項目がある
      And 次の項目のインラインコードに、`設定します。` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-pecot-text-lint-018
    Scenario: 箇条書きの項目の中のコードブロックに `**重要**: 値` があると、違反を報告しない
      Given 箇条書きの項目の中のコードブロックに、`**重要**: 値` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-pecot-text-lint-019
    Scenario: `書くが` のインラインコードを含む文に `読むが` があると、違反を報告しない
      Given 文書に、`書くが` のインラインコードを含む文がある
      And 同じ文のインラインコードの外に、`読むが` が 1 回だけある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-pecot-text-lint-020
    Scenario: HTML のタグの属性に `✅ 完了` があると、違反を報告しない
      Given 箇条書きの項目の HTML のタグの属性に、`✅ 完了` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-pecot-text-lint-021
    Scenario: 文末が「である」の項目の次の項目で、HTML のコメントに `設定します。` があると、違反を報告しない
      Given 文書に、文末が「である」の箇条書きの項目がある
      And 次の項目の HTML のコメントに、`設定します。` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-pecot-text-lint-022
    Scenario: 箇条書きの項目の HTML のコメントに `✅ 完了` があると、違反を報告しない
      Given 箇条書きの項目の HTML のコメントに、`✅ 完了` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-pecot-text-lint-023
    Scenario: 段落の HTML のコメントに `**重要**: 値` があると、違反を報告しない
      Given 段落の HTML のコメントに、`**重要**: 値` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

  @req-pecot-text-lint-009
  Rule: pecot-text-lint は、文の長さに URL を含めない

    @component-integration @scenario-pecot-text-lint-024
    Scenario: 120 字の URL を除くと 100 字以内になる文があると、違反を報告しない
      Given 文書に、120 字の URL を含めると 100 字を超え、除くと 100 字以内になる文がある
      And コードのファイルの文字列に、文書と同じ内容がある
      When 開発者が、文書とコードのファイルを text-rules で検査する
      Then 違反が 1 件も報告されない

  @req-pecot-text-lint-010
  Rule: pecot-text-lint は、箇条書きの項目と段落を、句点がなくても、それぞれ 1 つの文として検査する

    @component-integration @scenario-pecot-text-lint-025
    Scenario: 句点の無い 40 字の項目が 3 つあると、違反を報告しない
      Given 文書の箇条書きに、句点の無い 40 字の項目が 3 つある
      And コードのファイルの文字列に、文書と同じ内容がある
      When 開発者が、文書とコードのファイルを text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-pecot-text-lint-026
    Scenario: 句点の無い 40 字の行が空行を挟まずに 3 行あると、1 行目に文の長さの違反を報告する
      Given 文書に、句点の無い 40 字の行が、空行を挟まずに 3 行ある
      When 開発者が、文書を text-rules で検査する
      Then 1 行目に、文の長さの違反が報告される

  @req-pecot-text-lint-011
  Rule: pecot-text-lint は、文末に句点がないことを違反にしない
