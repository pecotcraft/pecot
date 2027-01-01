Feature: interface-spec links

  @req-interface-spec-links-001
  Rule: `interface-spec links` は、テストに記載した ID のうち、インタフェース定義書に無いものを、ファイルと行番号とともに報告する

    @system @scenario-interface-spec-links-001
    Scenario: テストのすべての ID がインタフェース定義書にあると、誤りを 1 件も報告しない
      Given pecot-workflow のテストに、インタフェース定義書にある ID `PW-ISSUE-CREATE-01` がある
      And どのテストにも、ほかの ID が無い
      When 開発者が、テストに記載した ID を、インタフェース定義書と照合する
      Then 照合が成功する
      And 誤りが 1 件も報告されない

    @system @scenario-interface-spec-links-002
    Scenario: インタフェース定義書に無い ID と、ほかの製品の ID がテストにあると、2 つの ID を報告する
      Given pecot-tools のテストの 4 行目に、インタフェース定義書に無い ID `PT-AWS-S3-LS-99` がある
      And pecot-workflow のテストの 2 行目に、pecot-tools の ID `PT-COMMON-01` がある
      When 開発者が、テストに記載した ID を、インタフェース定義書と照合する
      Then `PT-AWS-S3-LS-99` が、pecot-tools のテストのファイルと行番号 4 とともに報告される
      And `PT-COMMON-01` が、pecot-workflow のテストのファイルと行番号 2 とともに報告される
      And 照合が失敗する

  @req-interface-spec-links-002
  Rule: `interface-spec links` は、`targets.json` の `coverage` が `on` の製品では、どのテストにも記載の無いインタフェース定義書の ID も報告する

    @system @scenario-interface-spec-links-003
    Scenario: テストに記載の無い ID の報告を有効にした製品で、`PW-COMMON-01` がどのテストにも無いと、`PW-COMMON-01` を報告する
      Given pecot-workflow で、テストに記載の無い ID の報告が有効になっている
      And インタフェース定義書の ID `PW-COMMON-01` が、どのテストにも無い
      When 開発者が、テストに記載した ID を、インタフェース定義書と照合する
      Then `PW-COMMON-01` がどのテストにも無いことが報告される
      And 照合が失敗する

    @system @scenario-interface-spec-links-004
    Scenario: テストに記載の無い ID の報告を無効にした製品で、`PW-COMMON-01` がどのテストにも無いと、`PW-COMMON-01` を報告しない
      Given pecot-workflow で、テストに記載の無い ID の報告が無効になっている
      And インタフェース定義書の ID `PW-COMMON-01` が、どのテストにも無い
      When 開発者が、テストに記載した ID を、インタフェース定義書と照合する
      Then `PW-COMMON-01` が報告されない
