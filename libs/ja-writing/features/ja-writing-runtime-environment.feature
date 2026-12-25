Feature: 情報システム稼働環境

  @req-ja-writing-runtime-environment-001
  Rule: 辞書か文書が導入されていなくて確認できないときは、エラーなしで終了せず、確認できないことと導入のコマンドを報告する

    @component-integration
    Scenario: 辞書と一覧が導入されていないと、それぞれの導入のコマンドを報告する
      Given 辞書と一覧が 1 つも導入されていない
      And 文書に、見出しと、動詞を含む文がある
      When 利用者が次のコマンドを実行する
        """
        pnpm exec textlint --ignore-path /dev/null <文書>
        """
      Then KNP・日本語 WordNet・一覧のそれぞれが導入されていないことが報告される
      And それぞれの `bash libs/ja-writing/bin/setup-resources.sh <名前>` の形のコマンドが報告される
