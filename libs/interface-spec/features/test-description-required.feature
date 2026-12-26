Feature: test-description/required

  @req-test-description-required-001
  Rule: `test-description/required` は、テストが本体の先頭で `explains` に説明の文を渡していないと報告する

    @component
    Scenario: 本体の先頭で説明の文を渡すテストは、報告しない
      Given 規則 `test-description/required` を有効にしている
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        it('t', async () => { await explains('合計を確認する'); run() })
        """
      Then 何も報告しない

    @component
    Scenario: 説明の無いテストを報告する
      Given 規則 `test-description/required` を有効にしている
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        it('t', () => { run() })
        """
      Then 「テストの本体の先頭で await explains('…') を呼んでいない」を含む報告が 1 件ある

    @component
    Scenario: ほかの処理の後で説明を渡すテストを報告する
      Given 規則 `test-description/required` を有効にしている
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        it('t', async () => { run(); await explains('合計を確認する') })
        """
      Then 「explains を、本体の先頭の verifies・explains の並びの外で呼んでいる」を含む報告がある

    @component
    Scenario: 説明を変数で渡すテストを報告する
      Given 規則 `test-description/required` を有効にしている
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        it('t', async () => { await explains(text) })
        """
      Then 「explains に、空でない文字列かテンプレートリテラルを渡していない」を含む報告が 1 件ある
