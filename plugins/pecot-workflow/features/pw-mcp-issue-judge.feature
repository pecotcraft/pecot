@component-integration
Feature: issue_judge

  Ready と Blocked の Issue に着手できるかを判定するツールです。w-active が、着手する Issue を選択するときに使用します。

  @PW-MCP-ISSUE_JUDGE-003
  Rule: issue_judge は、ボードの Ready と Blocked の列にある、Epic と Tracker 以外の開いた Issue に、着手できるかの判定を返す

    @PW-MCP-ISSUE_JUDGE-003-001
    Scenario: Ready の列に Issue `#1`、Blocked の列に Issue `#2` があると、`#1` と `#2` の判定を返す
      Given ボードの Ready の列に、前提の無い Issue `#1` がある
      And ボードの Blocked の列に、前提が `#3` の Issue `#2` がある
      And `#3` が開いていて、PR が無い
      When エージェントが、ボードの Issue に着手できるかを確認する
      Then `#1` に着手できると判定される
      And `#2` に着手できないと判定される

    @PW-MCP-ISSUE_JUDGE-003-002
    Scenario: Ready の列の Issue `#1` のほかに、Epic `#2` と、Active の列の Issue `#3` があると、`#1` の判定だけを返す
      Given ボードの Ready の列に、前提の無い Issue `#1` がある
      And ボードの Ready の列に、Epic `#2` がある
      And ボードの Active の列に、Issue `#3` がある
      When エージェントが、`#1` の前提だけを読み取って、ボードの Issue に着手できるかを確認する
      Then `#1` の判定だけが返される

  @PW-MCP-ISSUE_JUDGE-009
  Rule: issue_judge は、着手できるかを、ボードの列ではなく、前提の Issue の現在の状態から判定する

    @PW-MCP-ISSUE_JUDGE-009-001
    Scenario: 前提の Issue が PR のマージで閉じていると、Blocked の列の Issue に着手できると判定する
      Given ボードの Blocked の列に、前提の Issue が設定された Issue がある
      And 前提の Issue が、PR のマージで閉じている
      When エージェントが、ボードの Issue に着手できるかを確認する
      Then Blocked の列の Issue に着手できると判定される

    @PW-MCP-ISSUE_JUDGE-009-002
    Scenario: 前提の Issue に PR が無いと、Ready の列の Issue に着手できないと判定する
      Given ボードの Ready の列に、前提の Issue が設定された Issue がある
      And 前提の Issue が開いていて、PR が無い
      When エージェントが、ボードの Issue に着手できるかを確認する
      Then Ready の列の Issue に着手できないと判定される

  @PW-MCP-ISSUE_JUDGE-010
  Rule: issue_judge は、スタックして着手できる Issue に、スタック先の PR のブランチを返す

    @PW-MCP-ISSUE_JUDGE-010-001
    Scenario: 前提の Issue の PR のブランチが `feat/5` だと、`feat/5` にスタックして着手できると判定する
      Given ボードの Blocked の列に、前提の Issue が設定された Issue がある
      And 前提の Issue に、ブランチ `feat/5` から開発ブランチへの開いた PR がある
      When エージェントが、ボードの Issue に着手できるかを確認する
      Then Blocked の列の Issue に、`feat/5` にスタックして着手できると判定される

  @PW-MCP-ISSUE_JUDGE-011
  Rule: issue_judge は、もし Issue に着手できないなら、原因の前提の Issue と理由を返す

    @PW-MCP-ISSUE_JUDGE-011-001
    Scenario: 前提の `#1` が完了し、`#2` の作業が開始されていないと、`#2` の作業が開始されていないことを理由として返す
      Given ボードの Blocked の列に、前提が `#1` と `#2` の Issue がある
      And `#1` が、PR のマージで閉じている
      And `#2` が開いていて、PR が無い
      When エージェントが、ボードの Issue に着手できるかを確認する
      Then Blocked の列の Issue に着手できないと判定される
      And 原因の前提として、`#2` だけが返される
      And 理由として、`#2` の作業が開始されていないことが返される

    @PW-MCP-ISSUE_JUDGE-011-002
    Scenario: 前提の Issue の PR が `feat/4` へマージされ、`feat/4` が開発ブランチへマージされていないと、理由として、前提の変更が開発ブランチに含まれていないことを返す
      Given ボードの Ready の列に、前提の Issue が設定された Issue がある
      And 前提の Issue が閉じていて、その PR が `feat/4` へマージされている
      And `feat/4` が、開発ブランチへマージされていない
      When エージェントが、ボードの Issue に着手できるかを確認する
      Then Ready の列の Issue に着手できないと判定される
      And 理由として、前提の Issue の変更が開発ブランチに含まれていないことが返される

  @PW-MCP-ISSUE_JUDGE-004
  Rule: issue_judge は、もし Issue の判定に必要な情報が足りないなら、着手できるかを判定せずに、足りない情報を案内する

    @PW-MCP-ISSUE_JUDGE-004-001
    Scenario: Ready の列の Issue の前提の一覧を読み取っていないと、前提の一覧の読み取りを案内する
      Given ボードの Ready の列に、Issue がある
      When エージェントが、前提の一覧を読み取らずに、ボードの Issue に着手できるかを確認する
      Then Issue に着手できるかを判定できないと表示される
      And Issue の前提の一覧を読み取るように案内される

    @PW-MCP-ISSUE_JUDGE-004-002
    Scenario: 前提の Issue を読み取っていないと、前提の Issue の読み取りを案内する
      Given ボードの Blocked の列に、前提の Issue が設定された Issue がある
      When エージェントが、前提の Issue を読み取らずに、ボードの Issue に着手できるかを確認する
      Then Blocked の列の Issue に着手できるかを判定できないと表示される
      And 前提の Issue を読み取るように案内される

    @PW-MCP-ISSUE_JUDGE-004-003
    Scenario: 前提の Issue のレビュー中の PR を読み取っていないと、PR の読み取りを案内する
      Given ボードの Blocked の列に、前提の Issue が設定された Issue がある
      And 前提の Issue に、開発ブランチへの開いた PR がある
      When エージェントが、PR を読み取らずに、ボードの Issue に着手できるかを確認する
      Then Blocked の列の Issue に着手できるかを判定できないと表示される
      And PR を読み取るように案内される

    @PW-MCP-ISSUE_JUDGE-004-004
    Scenario: 前提の Issue が閉じていて、マージ済みの PR を読み取っていないと、PR の読み取りを案内する
      Given ボードの Blocked の列に、前提の Issue が設定された Issue がある
      And 前提の Issue が、PR のマージで閉じている
      When エージェントが、PR を読み取らずに、ボードの Issue に着手できるかを確認する
      Then Blocked の列の Issue に着手できるかを判定できないと表示される
      And PR を読み取るように案内される

    @PW-MCP-ISSUE_JUDGE-004-005
    Scenario: 前提の Issue のカードが読み取っていない 2 ページ目にあると、2 ページ目の読み取りを案内する
      Given ボードのカードが、2 ページに分かれている
      And 1 ページ目の Blocked の列に、前提の Issue が設定された Issue がある
      And 2 ページ目の Pending の列に、前提の Issue がある
      And 前提の Issue に、開発ブランチへの開いた PR がある
      When エージェントが、1 ページ目だけを読み取って、ボードの Issue に着手できるかを確認する
      Then Blocked の列の Issue に着手できるかを判定できないと表示される
      And ボードの続きのページを読み取るように案内される

    @PW-MCP-ISSUE_JUDGE-004-006
    Scenario: ボードに `pecot-status` の欄が無いと、`pecot-status` の欄の不足を案内する
      Given ボードに、`pecot-status` の欄が無い
      When エージェントが、ボードの Issue に着手できるかを確認する
      Then どの Issue の判定も返されない
      And `pecot-status` の欄の不足が案内される

  @PW-MCP-ISSUE_JUDGE-007
  Rule: issue_judge は、もしボードに読み取っていないページがあるなら、続きのページの読み取りを案内する

    @PW-MCP-ISSUE_JUDGE-007-001
    Scenario: 2 ページのボードの 1 ページ目だけを読み取ると、2 ページ目の読み取りを案内する
      Given ボードのカードが、2 ページに分かれている
      And 1 ページ目の Ready の列に、前提の無い Issue がある
      When エージェントが、1 ページ目だけを読み取って、ボードの Issue に着手できるかを確認する
      Then 1 ページ目の Issue に着手できると判定される
      And ボードの続きのページを読み取るように案内される
