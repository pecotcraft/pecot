@system
Feature: スライドの pptx への変換

  @req-003
  Rule: 目視に委ねていた見た目の合否を、画像の比較で判定する

    Scenario: アニメーションの除去は、section スライドの見た目を変えない
      Given アニメーションを持つ section スライドの deck と、テーマからアニメーションを外した同じ deck がある
      When 利用者が次の引数で slide_convert を呼び、2 つの deck を pptx に変換する
        """
        {"project_dir": "<deck>", "out_path": "<deck>.pptx", "cache": false}
        """
      Then アニメーションを除去した section スライドと、アニメーションを持たない section スライドを描画した PNG が、画素で一致する
