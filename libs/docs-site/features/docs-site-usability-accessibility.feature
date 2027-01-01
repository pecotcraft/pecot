Feature: ユーザビリティ及びアクセシビリティ

  @req-docs-site-usability-accessibility-001
  Rule: 利用者は、幅の狭い画面でも、キーボードだけでも、ドキュメントサイトの本文の表のすべての列を読める

    @system-integration @scenario-docs-site-usability-accessibility-001
    Scenario: スマートフォンの幅の画面で、画面より幅の広い表があるページを開くと、表の領域の中で水平スクロールできる
      Given 開発版のドキュメントサイトがある
      When 利用者が、スマートフォンの幅の画面で、ドキュメントサイトのすべてのページを開く
      Then 画面より幅の広い本文の表は、どれも、表の領域の中で水平スクロールできる

    @system-integration @scenario-docs-site-usability-accessibility-002
    Scenario: 本文に表があるページを開くと、どの表にも、キーボードでフォーカスを移動できる
      Given 開発版のドキュメントサイトがある
      When 利用者が、ドキュメントサイトのすべてのページを開く
      Then 本文のどの表の領域にも、キーボードでフォーカスを移動できる
      And 本文のどの表の領域にも、支援技術の読み上げに使用される名前がある
