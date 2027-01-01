Feature: interface-spec/describe-title

  @req-interface-spec-describe-title-001
  Rule: `interface-spec/describe-title` は、テストのファイルのいちばん外側の `describe` の題が、インタフェース定義書にあるツールの名前でないと報告する

    @component @scenario-interface-spec-describe-title-001
    Scenario: 題がインタフェース定義書にあるツールの名前 alpha_tool だと、何も報告しない
      Given インタフェース定義書に、ツール alpha_tool がある
      And いちばん外側の `describe` の題が、alpha_tool になっている
      When 開発者が、テストのファイルを ESLint で検査する
      Then 何も報告されない

    @component @scenario-interface-spec-describe-title-002
    Scenario: 題がインタフェース定義書に無い名前 unknown_tool だと、その題を報告する
      Given インタフェース定義書に、ツール unknown_tool が無い
      And いちばん外側の `describe` の題が、unknown_tool になっている
      When 開発者が、テストのファイルを ESLint で検査する
      Then 題 unknown_tool がインタフェース定義書に無いことだけが報告される

    @component @scenario-interface-spec-describe-title-003
    Scenario: 題を変数で指定すると、題が文字列で記載されていないことを報告する
      Given インタフェース定義書に、ツール alpha_tool がある
      And いちばん外側の `describe` の題が、変数で指定されている
      When 開発者が、テストのファイルを ESLint で検査する
      Then 題が文字列で記載されていないことだけが報告される
