@e2e
Feature: pecot のマーケットプレイス

  Scenario: マーケットプレイスを足して 4 つのプラグインを入れると、どれも成功し、一覧に 4 つが並ぶ
    Given 流す先に手元のディレクトリを使う
    And 導入の確かめのために、Claude Code の設定のディレクトリを空にする
    When 利用者が次のコマンドを実行する
      """
      claude plugin marketplace add https://github.com/pecotcraft/pecot.git
      claude plugin install pecot-w@pecot
      claude plugin install pecot-v@pecot
      claude plugin install pecot-t@pecot
      claude plugin install pecot-c@pecot
      """
    Then 導入のコマンドがすべて終了コード 0 で終わる
    And 導入したプラグインの一覧に、マーケットプレイスの 4 つのプラグインが並ぶ
