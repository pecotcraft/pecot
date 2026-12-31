Feature: 外部インタフェース

  @req-ja-writing-external-interface-001
  Rule: どの環境でも同じ文書に同じ結果を報告するように、外から取得する辞書と文書は版を固定する。固定した内容と違うファイルは、確認に使用しない

    @system-integration @scenario-ja-writing-external-interface-001
    Scenario: 版を固定した後に公式の文書が更新されると、固定した版の日本語の文書だけから本文の一覧を作成する
      Given 公式の文書に、日本語の文書と英語の文書がある
      And 項目名と比べる文書が、今の版の日本語の文書に固定されている
      And 固定した版の後に、日本語の文書に行が追加された
      When 開発者が、項目名の一覧を導入する
      Then 本文の一覧に、固定した版の日本語の文書の行がある
      And 本文の一覧に、英語の文書の行が無い
      And 本文の一覧に、後で追加された行が無い

    @system @scenario-ja-writing-external-interface-002
    Scenario: 取得したガイドの内容が、固定した内容と違うと、項目名の一覧を作成せずに終了する
      Given 取得するガイドの内容が、固定した内容と違う
      When 開発者が、項目名の一覧を導入する
      Then ガイドの内容が固定した内容と違うことが、エラーとして表示される
      And 項目名の一覧が作成されない

  @req-ja-writing-external-interface-002
  Rule: 書き手が該当の箇所をすぐ修正できるよう、節と動詞の報告は語句の行と列を、項目名の報告は項目名の行を表示する

    @system @scenario-ja-writing-external-interface-003
    Scenario: 1 行目に見出し「落ちたケース」、3 行目に項目「試す依頼」があると、見出しの行と、項目の行と列を表示する
      Given 文書の 1 行目に、見出し「落ちたケース」がある
      And 文書の 3 行目に、箇条書きの項目「試す依頼」がある
      When 書き手が、文書を ja-writing で確認する
      Then 見出し「落ちたケース」の報告に、1 行目が表示される
      And 項目「試す依頼」の報告に、3 行目の「試す依頼」の列が表示される

  @req-ja-writing-external-interface-003
  Rule: 文の解析の結果が無いときは、問題なしとして終了しない。その文の位置で、節と動詞を自分で確認するよう書き手に依頼する

    @system @scenario-ja-writing-external-interface-004
    Scenario: 2 行目の文を解析できないと、節と動詞を自分で確認するよう、2 行目に報告する
      Given 文書の 2 行目に、解析できない文がある
      When 書き手が、文書を ja-writing で確認する
      Then 2 行目に、節の確認の依頼が報告される
      And 2 行目に、動詞の確認の依頼が報告される
