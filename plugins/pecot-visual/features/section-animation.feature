@system
Feature: slide_convert

  @req-section-animation-001
  Rule: slide_convert は、section スライドの飾りの CSS アニメーションを除き、アニメーションの無いスライドと同じ見た目の PPTX を書く

    Scenario: アニメーションの除去は、section スライドの見た目を変えない
      Given アニメーションを持つ section スライドの deck と、テーマからアニメーションを外した同じ deck がある
      When 利用者が次の引数で slide_convert を呼び、2 つの deck を pptx に変換する
        """
        {"project_dir": "<deck>", "out_path": "<deck>.pptx", "cache": false}
        """
      Then アニメーションを除去した section スライドと、アニメーションを持たない section スライドを描画した PNG が、画素で一致する
