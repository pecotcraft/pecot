Feature: interface-spec/describe-title

  @req-interface-spec-describe-title-001
  Rule: `interface-spec/describe-title` は、テストのファイルのいちばん外側の `describe` の題が、インタフェース定義書にあるツールの名前でないと報告する

    @component
    Scenario: 題がインタフェース定義書にあるツールの名前だと、報告しない
      Given 規則の設定の `generated.json` が、名前が `alpha_tool` のツールを持つ
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        describe('alpha_tool', () => {})
        """
      Then 何も報告しない

    @component
    Scenario: 題がインタフェース定義書に無い名前だと、その題を報告する
      Given 規則の設定の `generated.json` が、名前が `unknown_tool` のツールを持たない
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        describe('unknown_tool', () => {})
        """
      Then 「describe の題 'unknown_tool' が定義書の name に無い」を含む報告が 1 件ある

    @component
    Scenario: 題を変数で指定すると、名前を比較できないので報告する
      Given 規則の設定の `generated.json` が、名前が `alpha_tool` のツールを持つ
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        describe(title, () => {})
        """
      Then 「describe の題が文字列のリテラルでない」を含む報告が 1 件ある
