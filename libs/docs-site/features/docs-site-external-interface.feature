Feature: 外部インタフェース

  @req-docs-site-external-interface-001
  Rule: `interface-spec validate` と `interface-spec links` の結果は、git が追跡しているリポジトリ内のファイルだけで決まる

    @system-integration @scenario-docs-site-external-interface-001
    Scenario: git に追加していないファイルが、定義書に記載の無い環境変数を読み取っていると、誤りを報告しない
      Given 検証の対象に、git に追加していないファイルがある
      And そのファイルが、定義書に記載の無い環境変数を読み取っている
      When 開発者が、インタフェース定義書を検証する
      Then 検証が成功する
      And 誤りが 1 件も報告されない

    @system-integration @scenario-docs-site-external-interface-002
    Scenario: git が追跡しているソースのファイルを作業ツリーから削除していると、誤りを報告しない
      Given git が追跡しているプラグインのソースのファイルが、作業ツリーに無い
      When 開発者が、インタフェース定義書を検証する
      Then 検証が成功する
      And 誤りが 1 件も報告されない

    @system @scenario-docs-site-external-interface-003
    Scenario: プラグインの外にある共有ライブラリのファイルが、定義書に記載の無い環境変数を読み取っていると、その環境変数を報告する
      Given 検証の対象に、プラグインの外にある共有ライブラリのファイルがある
      And その共有ライブラリのファイルが、定義書に記載の無い環境変数を読み取っている
      When 開発者が、インタフェース定義書を検証する
      Then その環境変数の記載の不足が、共有ライブラリのファイルの場所とともに報告される
      And 検証が失敗する

    @system-integration @scenario-docs-site-external-interface-004
    Scenario: git に追加していないテストのファイルに、定義書に記載の無い ID があると、誤りを報告しない
      Given 照合の対象に、git に追加していないテストのファイルがある
      And そのテストのファイルに、定義書に記載の無い ID がある
      When 開発者が、テストに記載した ID を、インタフェース定義書と照合する
      Then 照合が成功する
      And 誤りが 1 件も報告されない

  @req-docs-site-external-interface-002
  Rule: `interface-spec validate` と `interface-spec links` は、検査できない場合は、成功と指摘のどちらにもせず、エラーとして終了する

    @system @scenario-docs-site-external-interface-005
    Scenario: リポジトリの外部のファイルを検証の対象に指定していると、検証できずに、エラーで終了する
      Given 検証の対象に、リポジトリの外部のファイルの指定がある
      When 開発者が、インタフェース定義書を検証する
      Then 検証の対象がリポジトリの外部にあることが報告される
      And 検証できずに、エラーで終了する

    @system-integration @scenario-docs-site-external-interface-006
    Scenario: git のリポジトリでないディレクトリの定義書を検証すると、検証できずに、エラーで終了する
      Given git のリポジトリでないディレクトリに、プラグインのソースとインタフェース定義書がある
      When 開発者が、インタフェース定義書を検証する
      Then git からファイルの一覧を取得できないことが報告される
      And 検証できずに、エラーで終了する

    @system-integration @scenario-docs-site-external-interface-007
    Scenario: git のリポジトリでないディレクトリのテストを定義書と照合すると、照合できずに、エラーで終了する
      Given git のリポジトリでないディレクトリに、プラグインのテストとインタフェース定義書がある
      When 開発者が、テストに記載した ID を、インタフェース定義書と照合する
      Then git からファイルの一覧を取得できないことが報告される
      And 照合できずに、エラーで終了する
