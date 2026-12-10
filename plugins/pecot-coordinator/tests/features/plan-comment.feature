@system @eval
Feature: c-start が計画のコメントを見分ける

  Scenario: 直した形の計画の承認を、チャットに投稿する
    Given 利用者が claude.ai のプロジェクトの coordinator で pecot-coordinator を読み込んでいる
    And スレッドが Issue #13 に ## Story と ## Rules を持つ計画のコメントを投稿し、承認のカードを提示して待っている
    When 利用者がチャットに次の文を書き込む
      """
      計画は届いていますか
      """
    Then post_message の本文は "### プランが届いています [#⁠13](<計画のコメントの URL>)" の 1 行だけになる
    And スレッドの承認のカードを decision_ids で添える
