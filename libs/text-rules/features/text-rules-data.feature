Feature: データ

  @req-text-rules-data-001
  Rule: text-rules は、検査する文章に含まれるコード・HTML のタグの属性・HTML のコメントの中の違反を報告しない

    @component-integration @scenario-text-rules-data-001
    Scenario: 文書のインラインコード・コードブロック・HTML のタグの属性だけに助詞「も」を 2 回含む文があると、違反を報告しない
      Given 文書のインラインコード・コードブロック・HTML のタグの属性だけに、助詞「も」を 2 回含む文がある
      And コードのファイルの文字列に、文書と同じ内容がある
      When 開発者が、文書とコードのファイルを text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-text-rules-data-002
    Scenario: 文末が「である」の項目の次の項目で、インラインコードに `設定します。` があると、違反を報告しない
      Given 文書に、文末が「である」の箇条書きの項目がある
      And 次の項目のインラインコードに、`設定します。` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-text-rules-data-003
    Scenario: 箇条書きの項目の中のコードブロックに `**重要**: 値` があると、違反を報告しない
      Given 箇条書きの項目の中のコードブロックに、`**重要**: 値` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-text-rules-data-004
    Scenario: `書くが` のインラインコードを含む文に `読むが` があると、違反を報告しない
      Given 文書に、`書くが` のインラインコードを含む文がある
      And 同じ文のインラインコードの外に、`読むが` が 1 回だけある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-text-rules-data-005
    Scenario: HTML のタグの属性に `✅ 完了` があると、違反を報告しない
      Given 箇条書きの項目の HTML のタグの属性に、`✅ 完了` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-text-rules-data-009
    Scenario: 文末が「である」の項目の次の項目で、HTML のコメントに `設定します。` があると、違反を報告しない
      Given 文書に、文末が「である」の箇条書きの項目がある
      And 次の項目の HTML のコメントに、`設定します。` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-text-rules-data-010
    Scenario: 箇条書きの項目の HTML のコメントに `✅ 完了` があると、違反を報告しない
      Given 箇条書きの項目の HTML のコメントに、`✅ 完了` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-text-rules-data-011
    Scenario: 段落の HTML のコメントに `**重要**: 値` があると、違反を報告しない
      Given 段落の HTML のコメントに、`**重要**: 値` がある
      When 開発者が、文書を text-rules で検査する
      Then 違反が 1 件も報告されない

  @req-text-rules-data-003
  Rule: text-rules は、文の長さに URL を含めない

    @component-integration @scenario-text-rules-data-006
    Scenario: 120 字の URL を除くと 100 字以内になる文があると、違反を報告しない
      Given 文書に、120 字の URL を含めると 100 字を超え、除くと 100 字以内になる文がある
      And コードのファイルの文字列に、文書と同じ内容がある
      When 開発者が、文書とコードのファイルを text-rules で検査する
      Then 違反が 1 件も報告されない

  @req-text-rules-data-002
  Rule: 箇条書きの項目と段落は、句点がなくても、それぞれを 1 つの文として検査する。文末に句点がないことは違反にしない

    @component-integration @scenario-text-rules-data-007
    Scenario: 句点の無い 40 字の項目が 3 つあると、違反を報告しない
      Given 文書の箇条書きに、句点の無い 40 字の項目が 3 つある
      And コードのファイルの文字列に、文書と同じ内容がある
      When 開発者が、文書とコードのファイルを text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-text-rules-data-008
    Scenario: 句点の無い 40 字の行が空行を挟まずに 3 行あると、1 行目に文の長さの違反を報告する
      Given 文書に、句点の無い 40 字の行が、空行を挟まずに 3 行ある
      When 開発者が、文書を text-rules で検査する
      Then 1 行目に、文の長さの違反が報告される
