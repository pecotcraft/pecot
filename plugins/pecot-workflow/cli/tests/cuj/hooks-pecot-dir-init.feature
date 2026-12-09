Feature: pecot-workflow

  Scenario: .pecot の無いリポでスキルを使うと、フックが .pecot/.gitignore を作り、git status を変えない
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And フックの確かめの流す先に、.pecot の無い git のリポを使う
    When 利用者が次の依頼を送る
      """
      /pecot-w:w-help pecot の使い方を教えて
      """
    Then フックが子の作業ディレクトリに、pecot-gitignore-ensure.sh の内容の .pecot/.gitignore を作る
    And フックの後も、子の作業ディレクトリの git status に変更が出ない
    And 子のセッションがエラー無く答える
