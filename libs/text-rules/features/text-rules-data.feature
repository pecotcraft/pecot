Feature: データ

  @req-text-rules-data-001
  Rule: text-rules は、コードと HTML のタグの属性の中の違反を報告しない

    @component-integration
    Scenario: コードと HTML のタグの中に違反のある文があっても、違反を報告しない
      Given 助詞「も」を 2 回含む文が、バッククォートの中、コードブロックの中、HTML のタグの属性だけに記載されている
      When 開発者がこの内容を Markdown の文書と Python の文字列に記載し、`pecot-text-lint docs/code.md src/code.py` を実行する
        """
        pecot-text-lint docs/code.md src/code.py
        """
      Then 標準出力に何も出力されない
      And 終了コード 0 で終了する

    @component-integration
    Scenario: 文末が「である」の項目の次の項目で、インラインコードに `設定します。` があると、違反を報告しない
      Given 文書に、文末が「である」の箇条書きの項目がある
      And 次の項目のインラインコードに、`設定します。` がある
      When 書き手が文書を検査する
      Then 違反が 1 件も報告されない

    @component-integration
    Scenario: 箇条書きの項目の中のコードブロックに `**重要**: 値` があると、違反を報告しない
      Given 箇条書きの項目の中のコードブロックに、`**重要**: 値` がある
      When 書き手が文書を検査する
      Then 違反が 1 件も報告されない

    @component-integration
    Scenario: `書くが` のインラインコードを含む文に `読むが` があると、違反を報告しない
      Given 文書に、`書くが` のインラインコードを含む文がある
      And 同じ文のインラインコードの外に、`読むが` が 1 回だけある
      When 書き手が文書を検査する
      Then 違反が 1 件も報告されない

    @component-integration
    Scenario: HTML のタグの属性に `✅ 完了` があると、違反を報告しない
      Given 箇条書きの項目の HTML のタグの属性に、`✅ 完了` がある
      When 書き手が文書を検査する
      Then 違反が 1 件も報告されない

  @req-text-rules-data-003
  Rule: text-rules は、文の長さに URL を含めない

    @component-integration
    Scenario: URL を除くと 100 字以内になる文は、違反にしない
      Given 文の長さが、120 字の URL を含めると 100 字を超え、除くと 100 字以内になる
      When 開発者がこの文を Markdown の文書と Python の文字列に記載し、`pecot-text-lint docs/url.md src/url.py` を実行する
        """
        pecot-text-lint docs/url.md src/url.py
        """
      Then 標準出力に何も出力されない
      And 終了コード 0 で終了する

  @req-text-rules-data-002
  Rule: 箇条書きの項目と段落は、句点がなくても、それぞれを 1 つの文として検査する。文末に句点がないことは違反にしない

    @component-integration
    Scenario: 40 字の項目が 3 つ並んでも、1 つの長い文として検査しない
      Given 箇条書きに、句点の無い 40 字の項目が 3 つある
      When 開発者がこの箇条書きを Markdown の文書と Python の文字列に記載し、`pecot-text-lint docs/list.md src/list.py` を実行する
        """
        pecot-text-lint docs/list.md src/list.py
        """
      Then 標準出力に何も出力されない
      And 終了コード 0 で終了する

    @component-integration
    Scenario: 空行がない 3 行は、1 つの段落として検査する
      Given 文書 `docs/join.md` に、句点の無い 40 字の行が、空行を挟まずに 3 行続く
      When 開発者が `pecot-text-lint docs/join.md` を実行する
        """
        pecot-text-lint docs/join.md
        """
      Then 1 行目の `sentence-length` の違反が出力される
      And 終了コード 1 で終了する
