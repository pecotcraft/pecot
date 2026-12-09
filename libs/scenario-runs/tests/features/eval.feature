@component-integration
Feature: シナリオの実行

  Scenario: @eval の Scenario は、claude plugin eval を 3 回実行し、閾値で合否を決める
    Given @eval のタグを付けた Scenario が 1 つあり、When の doc string と 2 つの Then を持つ
    And claude plugin eval の代わりに、score 0.5 を返す偽のコマンドを置く
    When 開発者が次のコマンドを実行する
      """
      node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE" --release
      """
    Then 偽のコマンドが、doc string を依頼の文として、2 つの Then を採点の基準として受け取る
    And その Scenario が、閾値 0.66 を下回って失敗する

  Scenario: 普段の実行では、@eval の Scenario を実行しない
    Given @eval の Scenario と、@eval の無い @system の Scenario が 1 つずつある
    And claude plugin eval の代わりに、score 0.5 を返す偽のコマンドを置く
    When 開発者が次のコマンドを実行する
      """
      node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE"
      """
    Then @eval の無い Scenario だけが実行され、偽の claude plugin eval は呼ばれない
