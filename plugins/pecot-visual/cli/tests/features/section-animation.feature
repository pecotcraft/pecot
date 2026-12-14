@system
Feature: スライドの pptx への変換

  Rule: 目視に委ねていた見た目の合否を、画像の比較で判定する

    Scenario: アニメーションの除去は、section スライドの見た目を変えない
      Given アニメーションを持つ section スライドを含む deck がある
      When 利用者が次の引数で slide_convert を呼び、deck を pptx に変換する
        """
        {"project_dir": "<deck>", "out_path": "<deck>.pptx", "cache": false}
        """
      Then 除去の前の単一スライドの pptx と、変換後の section スライドを描画した PNG が、画素で一致する
