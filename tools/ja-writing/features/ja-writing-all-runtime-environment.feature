Feature: 情報システム稼働環境

  @JA_WRITING-ALL-RUNTIME_ENVIRONMENT-001
  Rule: 辞書か文書が導入されていなくて確認できないときは、エラーなしで終了せず、確認できないことと導入のコマンドを報告する

    @component-integration @JA_WRITING-ALL-RUNTIME_ENVIRONMENT-001-001
    Scenario: 辞書と項目名の一覧が導入されていないと、それぞれを導入するコマンドを報告する
      Given 辞書と項目名の一覧が、1 つも導入されていない
      And 文書に、見出しと、動詞を含む文がある
      When 書き手が、文書を ja-writing で確認する
      Then 辞書と項目名の一覧のそれぞれが導入されていないことが報告される
      And それぞれを導入するコマンドが報告される
