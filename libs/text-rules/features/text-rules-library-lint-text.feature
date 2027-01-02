Feature: Lint Japanese text

  `lintText()`

  日本語の文章を検査し、違反の一覧を返す関数です。pecot-visual が、スライドや図の文章を検査するときに使用します。

  @TEXT_RULES-LIBRARY-LINT_TEXT-001
  Rule: text-rules は、スライドの項目を検査すると、行の先頭の記号を Markdown の記法として扱わない

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-001-001
    Scenario: スライドの項目が `- 概要を説明します` だと、違反を報告しない
      Given スライドの項目が、`- 概要を説明します` になっている
      When スライドの検査が、項目を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-001-002
    Scenario: スライドの本文が `- 概要を説明します` だと、箇条書きの文体の違反を報告する
      Given スライドの本文が、`- 概要を説明します` になっている
      When スライドの検査が、本文を text-rules で検査する
      Then 箇条書きの文体の違反だけが報告される

  @TEXT_RULES-LIBRARY-LINT_TEXT-002
  Rule: text-rules は、検査する文章に含まれるコード・HTML のタグの属性・HTML のコメントの中の違反を報告しない

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-002-001
    Scenario: 文書のインラインコード・コードブロック・HTML のタグの属性だけに助詞「も」を 2 回含む文があると、違反を報告しない
      Given 文書のインラインコード・コードブロック・HTML のタグの属性だけに、助詞「も」を 2 回含む文がある
      And コードのファイルの文字列に、文書と同じ内容がある
      When 開発者が、文書とコードのファイルを text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-002-002
    Scenario: 文末が「である」の項目の次の項目で、インラインコードに `設定します。` があると、違反を報告しない
      Given 文書に、文末が「である」の箇条書きの項目がある
      And 次の項目のインラインコードに、`設定します。` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-002-003
    Scenario: 箇条書きの項目の中のコードブロックに `**重要**: 値` があると、違反を報告しない
      Given 箇条書きの項目の中のコードブロックに、`**重要**: 値` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-002-004
    Scenario: `書くが` のインラインコードを含む文に `読むが` があると、違反を報告しない
      Given 文書に、`書くが` のインラインコードを含む文がある
      And 同じ文のインラインコードの外に、`読むが` が 1 回だけある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-002-005
    Scenario: HTML のタグの属性に `✅ 完了` があると、違反を報告しない
      Given 箇条書きの項目の HTML のタグの属性に、`✅ 完了` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-002-006
    Scenario: 文末が「である」の項目の次の項目で、HTML のコメントに `設定します。` があると、違反を報告しない
      Given 文書に、文末が「である」の箇条書きの項目がある
      And 次の項目の HTML のコメントに、`設定します。` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-002-007
    Scenario: 箇条書きの項目の HTML のコメントに `✅ 完了` があると、違反を報告しない
      Given 箇条書きの項目の HTML のコメントに、`✅ 完了` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-002-008
    Scenario: 段落の HTML のコメントに `**重要**: 値` があると、違反を報告しない
      Given 段落の HTML のコメントに、`**重要**: 値` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

  @TEXT_RULES-LIBRARY-LINT_TEXT-003
  Rule: text-rules は、文の長さに URL を含めない

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-003-001
    Scenario: 120 字の URL を除くと 100 字以内になる文があると、違反を報告しない
      Given 文書に、120 字の URL を含めると 100 字を超え、除くと 100 字以内になる文がある
      And コードのファイルの文字列に、文書と同じ内容がある
      When 開発者が、文書とコードのファイルを text-rules で検査する
      Then 違反が 1 件も報告されない

  @TEXT_RULES-LIBRARY-LINT_TEXT-004
  Rule: text-rules は、箇条書きの項目と段落を、句点がなくても、それぞれ 1 つの文として検査する

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-004-001
    Scenario: 句点の無い 40 字の項目が 3 つあると、違反を報告しない
      Given 文書の箇条書きに、句点の無い 40 字の項目が 3 つある
      And コードのファイルの文字列に、文書と同じ内容がある
      When 開発者が、文書とコードのファイルを text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-004-002
    Scenario: 句点の無い 40 字の行が空行を挟まずに 3 行あると、1 行目に文の長さの違反を報告する
      Given 文書に、句点の無い 40 字の行が、空行を挟まずに 3 行ある
      When 開発者が、文書を text-rules で検査する
      Then 1 行目に、文の長さの違反が報告される

  @TEXT_RULES-LIBRARY-LINT_TEXT-005
  Rule: text-rules は、文末に句点がないことを違反にしない

  @TEXT_RULES-LIBRARY-LINT_TEXT-006
  Rule: text-rules は、もし文が textlint の preset-ai-writing か preset-ja-technical-writing の規則に違反するなら、違反を報告する

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-006-001
    Scenario: 文書に `次世代の検索機能です。` があると、preset-ai-writing の規則が定める、誇張した表現の違反を報告する
      Given 文書に、`次世代の検索機能です。` がある
      When 開発者が、文書を text-rules で検査する
      Then `次世代の` だけに、誇張した表現の違反が報告される

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-006-002
    Scenario: 文書に `設定は利用者は変更できません。` があると、preset-ja-technical-writing の規則が定める、助詞の重複の違反を報告する
      Given 文書に、`設定は利用者は変更できません。` がある
      When 開発者が、文書を text-rules で検査する
      Then 2 つ目の「は」だけに、助詞の重複の違反が報告される

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-006-003
    Scenario: 箇条書きの項目に、2 行目がインラインコードで始まる 120 字の文があると、1 行目の 3 列目に文の長さの違反を報告する
      Given 文書の 1 行目と 2 行目に、箇条書きの項目の 120 字の文がある
      And 文の 2 行目が、インラインコードで始まっている
      When 開発者が、文書を text-rules で検査する
      Then 1 行目の 3 列目だけに、文の長さの違反が報告される

  @TEXT_RULES-LIBRARY-LINT_TEXT-007
  Rule: textlint-disable のコメントから textlint-enable のコメントまでは、違反を報告しない。規則の名前を記載すると、その規則だけを無効にする

    @system @TEXT_RULES-LIBRARY-LINT_TEXT-007-001
    Scenario: 文書の 1 つ目の文をコメントで検査の対象外にすると、2 つ目の文の違反だけを報告する
      Given 文書に、違反のある文が 2 つある
      And 1 つ目の文が、textlint-disable のコメントと textlint-enable のコメントの間にある
      When 開発者が、文書を text-rules で検査する
      Then 2 つ目の文の違反だけが報告される

    @system @TEXT_RULES-LIBRARY-LINT_TEXT-007-002
    Scenario: TypeScript・Vue・.feature の 1 つ目の文をコメントで検査の対象外にすると、2 つ目の文の違反だけを報告する
      Given TypeScript・Vue・.feature のファイルのそれぞれに、違反のある文が 2 つある
      And どのファイルでも、1 つ目の文が、textlint-disable のコメントと textlint-enable のコメントの間にある
      When 開発者が、3 つのファイルを text-rules で検査する
      Then どのファイルでも、2 つ目の文の違反だけが報告される

    @system @TEXT_RULES-LIBRARY-LINT_TEXT-007-003
    Scenario: 助詞の重複の規則だけをコメントで無効にすると、同じ文の文の長さの違反だけを報告する
      Given 文書に、助詞「も」を 2 回含む、100 字を超える文がある
      And 文の前に、助詞の重複の規則の名前を記載した textlint-disable のコメントがある
      When 開発者が、文書を text-rules で検査する
      Then 文の長さの違反だけが報告される

  @TEXT_RULES-LIBRARY-LINT_TEXT-008
  Rule: text-rules は、Markdown の文書を検査すると、コマンドの検査とスライドの検査で、同じ違反を同じ位置に報告する

    @component-integration @TEXT_RULES-LIBRARY-LINT_TEXT-008-001
    Scenario: 文書の 3 行目に助詞「も」が 2 回あると、コマンドの検査とスライドの検査が、同じ位置に同じ違反を報告する
      Given 文書の 3 行目に、助詞「も」を 2 回含む文がある
      When 開発者が、文書を text-rules で検査する
      And スライドの検査が、同じ文書を text-rules で検査する
      Then 開発者に、3 行目の 2 つ目の「も」の、助詞の重複の違反だけが報告される
      And スライドの検査に、3 行目の 2 つ目の「も」の、助詞の重複の違反だけが報告される
