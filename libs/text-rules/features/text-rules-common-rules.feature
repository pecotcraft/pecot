Feature: 共通ルール

  @req-text-rules-common-rules-001
  Rule: 同じ Markdown の文書を、コマンドと lintText のどちらで検査しても、同じ違反を同じ位置に報告する

    @component-integration @scenario-text-rules-common-rules-001
    Scenario: 文書の 3 行目に助詞「も」が 2 回あると、コマンドの検査とスライドの検査が、同じ位置に同じ違反を報告する
      Given 文書の 3 行目に、助詞「も」を 2 回含む文がある
      When 開発者が、文書を text-rules で検査する
      And スライドの検査が、同じ文書を text-rules で検査する
      Then 開発者に、3 行目の 2 つ目の「も」の、助詞の重複の違反だけが報告される
      And スライドの検査に、3 行目の 2 つ目の「も」の、助詞の重複の違反だけが報告される

  @req-text-rules-common-rules-002
  Rule: text-rules は、もし文が textlint の preset-ai-writing か preset-ja-technical-writing の規則に違反するなら、違反を報告する

    @component-integration @scenario-text-rules-common-rules-002
    Scenario: 文書に `次世代の検索機能です。` があると、preset-ai-writing の規則が定める、誇張した表現の違反を報告する
      Given 文書に、`次世代の検索機能です。` がある
      When 開発者が、文書を text-rules で検査する
      Then `次世代の` だけに、誇張した表現の違反が報告される

    @component-integration @scenario-text-rules-common-rules-003
    Scenario: 文書に `設定は利用者は変更できません。` があると、preset-ja-technical-writing の規則が定める、助詞の重複の違反を報告する
      Given 文書に、`設定は利用者は変更できません。` がある
      When 開発者が、文書を text-rules で検査する
      Then 2 つ目の「は」だけに、助詞の重複の違反が報告される

    @component-integration @scenario-text-rules-common-rules-004
    Scenario: 箇条書きの項目に、2 行目がインラインコードで始まる 120 字の文があると、1 行目の 3 列目に文の長さの違反を報告する
      Given 文書の 1 行目と 2 行目に、箇条書きの項目の 120 字の文がある
      And 文の 2 行目が、インラインコードで始まっている
      When 開発者が、文書を text-rules で検査する
      Then 1 行目の 3 列目だけに、文の長さの違反が報告される
