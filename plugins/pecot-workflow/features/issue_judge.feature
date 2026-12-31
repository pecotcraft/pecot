@component-integration
Feature: issue_judge

  Ready と Blocked の Issue に着手できるかを判定するツールです。w-active が、着手する Issue を選択するときに使用します。

  @req-issue_judge-001
  Rule: issue_judge は、ボードの Backlog・Pending・Blocked・Ready・Active・In Review の列にある、開いた Issue と PR だけを返す

    @scenario-issue_judge-001
    Scenario: 閉じた Issue と、Archived の列の Issue があると、どちらも一覧に含めない
      Given アクティブなプロジェクトがある
      And ボードの Backlog・Pending・Blocked・Ready・Active の列に、開いた Issue `#1`・`#2`・`#3`・`#4`・`#5` が 1 件ずつある
      And ボードの In Review の列に、開いた PR `#6` がある
      And ボードの Archived の列に、開いた Issue `#7` がある
      And ボードの Ready の列に、閉じた Issue `#8` がある
      When エージェントが、ボードの Issue の一覧を取得する
      Then 一覧に、`#1`・`#2`・`#3`・`#4`・`#5`・`#6` だけが表示される

  @req-issue_judge-002
  Rule: issue_judge は、アクティブなプロジェクトが無いと、一覧を返さずに失敗を返す

    @scenario-issue_judge-002
    Scenario: リポジトリにプロジェクトの設定が無いと、アクティブなプロジェクトが無いことを失敗の理由として返す
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、ボードの Issue の一覧を取得する
      Then アクティブなプロジェクトが無いことを理由に、失敗する

  @req-issue_judge-003
  Rule: issue_judge は、前提の一覧を reads に指定した Ready と Blocked の Issue に、着手できるかの判定を返す。Epic と Tracker の判定は返さない

    @scenario-issue_judge-003
    Scenario: 前提の無い Issue・前提がレビュー中の Issue・前提が未着手の Issue があると、それぞれの判定を返す
      Given アクティブなプロジェクトがある
      And ボードの Ready の列に、前提の無い Issue `#1` がある
      And ボードの Ready の列に、前提が `#12` の Issue `#2` がある
      And ボードの Blocked の列に、前提が `#13` の Issue `#3` がある
      And `#12` に、開発ブランチへの開いた PR がある
      And `#13` が開いていて、PR が無い
      When エージェントが、ボードの Issue に着手できるかを確認する
      Then `#1` に着手できると判定される
      And `#2` は、`#12` の PR のブランチにスタックして着手できると判定される
      And `#3` は、`#13` の作業が開始されていないため、着手できないと判定される

    @scenario-issue_judge-004
    Scenario: 前提を読み取っていない Issue・Active の列の Issue・Epic があると、どの判定も返さない
      Given アクティブなプロジェクトがある
      And ボードの Ready の列に、前提の無い Issue `#1` がある
      And ボードの Ready の列に、Epic `#3` がある
      And ボードの Active の列に、Issue `#2` がある
      When エージェントが、`#2` と `#3` の前提だけを読み取って、ボードの Issue に着手できるかを確認する
      Then `#1`・`#2`・`#3` に着手できるかの判定が返されない

  @req-issue_judge-004
  Rule: issue_judge は、判定に必要な読み取りの結果が足りないと、判定を unknown にし、足りない読み取りを知らせる

    @scenario-issue_judge-005
    Scenario: 前提の Issue `#5` を読み取っていないと、判定を unknown にし、`#5` を読み取るように案内する
      Given アクティブなプロジェクトがある
      And ボードの Blocked の列に、前提が `#5` の Issue `#8` がある
      When エージェントが、`#5` を読み取らずに、ボードの Issue に着手できるかを確認する
      Then `#8` の判定が `unknown` になる
      And `#5` を、公式の MCP のツール `issue_read` で読み取るように案内される

  @req-issue_judge-005
  Rule: issue_judge は、列か Status が判定と食い違う Issue の件数を返し、pecot-board-sync のワークフローの起動を案内する

    @scenario-issue_judge-006
    Scenario: 着手できる Issue が Blocked の列に、前提を待つ Issue が Ready の列にあると、2 件と案内を返す
      Given アクティブなプロジェクトがある
      And ボードの Blocked の列に、前提の無い Issue `#7` がある
      And ボードの Ready の列に、前提が `#5` の Issue `#8` がある
      And `#5` が開いていて、PR が無い
      When エージェントが、ボードの Issue に着手できるかを確認する
      Then 列か Status が判定と食い違う Issue が、2 件と表示される
      And `pecot-board-sync` のワークフローを起動するように案内される
      And `#7` の列が、Blocked から変化しない
      And `#8` の列が、Ready から変化しない

    @scenario-issue_judge-007
    Scenario: 前提が完了した Issue の Status が Needs Attention のままだと、1 件と数える
      Given アクティブなプロジェクトがある
      And ボードの Status の選択肢に、Todo と Needs Attention がある
      And ボードの Ready の列に、Status が Needs Attention で、前提が `#5` の Issue `#8` がある
      And `#5` が、PR のマージで閉じている
      When エージェントが、ボードの Issue に着手できるかを確認する
      Then 列か Status が判定と食い違う Issue が、1 件と表示される

    @scenario-issue_judge-008
    Scenario: 着手できる Issue が Ready の列にあると、ワークフローの起動を案内しない
      Given アクティブなプロジェクトがある
      And ボードの Ready の列に、前提の無い Issue `#7` がある
      When エージェントが、ボードの Issue に着手できるかを確認する
      Then 列か Status が判定と食い違う Issue が、0 件と表示される
      And 警告が表示されない

  @req-issue_judge-006
  Rule: issue_judge は、ボードの単一選択の欄 pecot-lane の値ごとに、一覧にある Issue の件数と、Ready の列の着手できる Issue の件数を返す

    @scenario-issue_judge-009
    Scenario: 値の無い Issue と PR があると、選択肢の順に件数を返し、値の無い Issue を最後に数え、PR は数えない
      Given アクティブなプロジェクトがある
      And ボードの `pecot-lane` の選択肢が、`cli`・`docs`・`site` の順に並んでいる
      And ボードの Ready の列に、`pecot-lane` が `cli` の Issue `#1` がある
      And ボードの Ready の列に、`pecot-lane` の値の無い Issue `#2` がある
      And ボードの Active の列に、`pecot-lane` が `docs` の Issue `#3` がある
      And ボードの In Review の列に、`pecot-lane` が `cli` の PR `#4` がある
      When エージェントが、`#1` の前提だけを読み取って、ボードの Issue に着手できるかを確認する
      Then `pecot-lane` の値ごとの件数が、次の順に表示される
        | pecot-lane | Issue の件数 | 着手できる Issue の件数 |
        | cli        | 1            | 1                       |
        | docs       | 1            | 0                       |
        | site       | 0            | 0                       |
        | 値なし     | 1            | 0                       |
      And 一覧の Issue と PR の `pecot-lane` が、次のとおりに表示される
        | 番号 | pecot-lane |
        | #1   | cli        |
        | #2   | 値なし     |
        | #3   | docs       |
        | #4   | cli        |

    @scenario-issue_judge-010
    Scenario: ボードに pecot-lane の欄が無いと、件数を返さない
      Given アクティブなプロジェクトがある
      And ボードに、`pecot-lane` の欄が無い
      And ボードの Ready の列に、前提の無い Issue `#1` がある
      When エージェントが、ボードの Issue の一覧を取得する
      Then `pecot-lane` の値ごとの件数が表示されない
      And `#1` の `pecot-lane` が、値なしと表示される

  @req-issue_judge-007
  Rule: issue_judge は、reads に指定された最後のページに続きがあると、指定された分の一覧と警告を返す

    @scenario-issue_judge-011
    Scenario: 2 ページのうち 1 ページ目だけを読み取ると、1 ページ目の Issue と、続きのページがある旨の警告を返す
      Given アクティブなプロジェクトがある
      And ボードの 1 ページ目に、Ready の列の Issue `#1` と `#2` がある
      And ボードに、2 ページ目がある
      When エージェントが、1 ページ目だけを読み取って、ボードの Issue の一覧を取得する
      Then 一覧に、`#1`・`#2` だけが表示される
      And ボードに読み取っていないページがあると警告される

  @req-issue_judge-008
  Rule: issue_judge は、入力 json と repo を受け付けない

    @scenario-issue_judge-012
    Scenario Outline: `<入力>` を指定すると、一覧を返さずに、`<入力>` が定義に無い入力であることを返す
      Given アクティブなプロジェクトがある
      When エージェントが、入力 `<入力>` を指定して、ボードの Issue の一覧を取得する
      Then 入力の誤りを理由に、失敗する
      And 定義に無い入力の名前 `<入力>` が返される

      Examples:
        | 入力 |
        | json |
        | repo |
