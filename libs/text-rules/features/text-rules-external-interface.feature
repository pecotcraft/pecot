Feature: 外部インタフェース

  @req-text-rules-external-interface-001
  Rule: 同じ Markdown の文書を、コマンドと lintText のどちらで検査しても、同じ違反を同じ位置に報告する

    @component-integration @scenario-text-rules-external-interface-001
    Scenario: 文書の 3 行目に助詞「も」が 2 回あると、コマンドの検査とスライドの検査が、同じ位置に同じ違反を報告する
      Given 文書の 3 行目に、助詞「も」を 2 回含む文がある
      When 開発者が、文書を text-rules で検査する
      And スライドの検査が、同じ文書を text-rules で検査する
      Then 開発者に、3 行目の 2 つ目の「も」の、助詞の重複の違反だけが報告される
      And スライドの検査に、3 行目の 2 つ目の「も」の、助詞の重複の違反だけが報告される

  @req-text-rules-external-interface-002
  Rule: pecot-text-lint は、もし違反があるなら、違反ごとにファイルのパス・位置・規則の名前・理由を 1 行で出力する

    @system @scenario-text-rules-external-interface-002
    Scenario: BOM で始まる、改行が CRLF の文書の 3 行目に違反があると、元の文書での違反の位置を出力する
      Given BOM で始まる、改行が CRLF の文書がある
      And 文書の 3 行目に、助詞「も」を 2 回含む文がある
      When 開発者が、文書を text-rules で検査する
      Then 文書のパス、2 つ目の「も」の行と列、規則の名前、理由が、1 行で出力される
      And 終了コード 1 で終了する

    @system @scenario-text-rules-external-interface-003
    Scenario: コードの文字列で違反の前に改行と「あ」のエスケープがあると、コードでの違反の位置を出力する
      Given コードの文字列に、助詞「も」を 2 回含む文がある
      And 文の前に、改行のエスケープと「あ」のエスケープがある
      When 開発者が、コードを text-rules で検査する
      Then エスケープを変換する前のコードでの、2 つ目の「も」の行と列が出力される
      And 終了コード 1 で終了する

    @component-integration @scenario-text-rules-external-interface-007
    Scenario: 見出しの後の段落の先頭に 101 字の文があると、3 行目の 1 列目に文の長さの違反を報告する
      Given 文書の 1 行目に、見出しがある
      And 文書の 3 行目の段落の先頭に、101 字の文がある
      When 開発者が、文書を text-rules で検査する
      Then 3 行目の 1 列目だけに、文の長さの違反が報告される

    @component-integration @scenario-text-rules-external-interface-008
    Scenario: 見出しの後の箇条書きの項目の先頭に 101 字の文があると、3 行目の 3 列目に文の長さの違反を報告する
      Given 文書の 1 行目に、見出しがある
      And 文書の 3 行目の箇条書きの項目の先頭に、101 字の文がある
      When 開発者が、文書を text-rules で検査する
      Then 3 行目の 3 列目だけに、文の長さの違反が報告される

  @req-text-rules-external-interface-004
  Rule: pecot-text-lint は、もし違反があるなら、終了コード 1 で終了する

  @req-text-rules-external-interface-005
  Rule: pecot-text-lint は、違反の無いファイルを検査すると、終了コード 0 で終了する

    @system @scenario-text-rules-external-interface-004
    Scenario: 文書に違反の無い文だけがあると、何も出力せずに終了コード 0 で終了する
      Given 文書に、違反の無い文だけがある
      When 開発者が、文書を text-rules で検査する
      Then 何も出力されない
      And 終了コード 0 で終了する

  @req-text-rules-external-interface-003
  Rule: lintText は、スライドの項目を検査するとき、行の先頭の記号を Markdown の記法として扱わない

    @component-integration @scenario-text-rules-external-interface-005
    Scenario: スライドの項目が `- 概要を説明します` だと、違反を報告しない
      Given スライドの項目が、`- 概要を説明します` になっている
      When スライドの検査が、項目を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-text-rules-external-interface-006
    Scenario: スライドの本文が `- 概要を説明します` だと、箇条書きの文体の違反を報告する
      Given スライドの本文が、`- 概要を説明します` になっている
      When スライドの検査が、本文を text-rules で検査する
      Then 箇条書きの文体の違反だけが報告される
