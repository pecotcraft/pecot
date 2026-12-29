@component-integration
Feature: issue_judge

  Ready と Blocked の Issue に着手できるかを判定するツールです。w-active が、着手する Issue を選択するときに使用します。

  @req-issue_judge-001
  Rule: issue_judge は、ボードの Backlog・Pending・Blocked・Ready・Active・In Review の列にある、開いた Issue と PR だけを返す

    Scenario: 閉じた Issue と Archived の列の Issue は、一覧に含まれない
      Given アクティブなプロジェクトの設定ファイルがある
      And ボードの Backlog・Pending・Blocked・Ready・Active の列に、開いた Issue `#1`・`#2`・`#3`・`#4`・`#5` が 1 件ずつある
      And ボードの In Review の列に、開いた PR `#6` がある
      And ボードの Archived の列に開いた Issue `#7` が、Ready の列に閉じた Issue `#8` がある
      When MCP のクライアントが、カードと欄の読み取りの結果を `reads` に指定して `issue_judge` を呼び出す
        """
        {"name": "issue_judge", "arguments": {"reads": {"items": ["<カード>"], "fields": "<欄>"}}}
        """
      Then 結果の一覧が `#1`・`#2`・`#3`・`#4`・`#5`・`#6` の 6 件になる

  @req-issue_judge-002
  Rule: issue_judge は、アクティブなプロジェクトが無いと、一覧を返さずに失敗を返す

    Scenario: プロジェクトの設定が無いリポジトリで呼び出すと、no-active-project になる
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When MCP のクライアントが、カードと欄の読み取りの結果を `reads` に指定して `issue_judge` を呼び出す
        """
        {"name": "issue_judge", "arguments": {"reads": {"items": [{"items": {"items": [], "pageInfo": {"hasNextPage": false}}}], "fields": {"fields": {"fields": []}}}}}
        """
      Then isError が true で、kind が no-active-project になる

  @req-issue_judge-003
  Rule: issue_judge は、前提の一覧を reads に指定した Ready と Blocked の Issue に、着手できるかの判定を返す。Epic と Tracker の判定は返さない

    Scenario: 前提の有無と状態に応じて、startable・stackable・blocked のどれかになる
      Given アクティブなプロジェクトの設定ファイルがある
      And ボードの Ready の列に、前提の無い Issue `#1` と、前提が `#12` の Issue `#2` がある
      And ボードの Blocked の列に、前提が `#13` の Issue `#3` がある
      And `#12` は開いていて、開発ブランチを base にした開いた PR が 1 件ある。`#13` は開いていて、PR が無い
      When MCP のクライアントが、カード・欄・Issue・前提・PR の読み取りの結果を `reads` に指定して `issue_judge` を呼び出す
        """
        {"name": "issue_judge", "arguments": {"reads": {"items": ["<カード>"], "fields": "<欄>", "issues": ["<#1 の Issue>", "<#2 の Issue>", "<#3 の Issue>", "<#12 の Issue>", "<#13 の Issue>"], "blocked_by": [{"issue": "acme/demo/1", "result": "<#1 の前提の一覧>"}, {"issue": "acme/demo/2", "result": "<#2 の前提の一覧>"}, {"issue": "acme/demo/3", "result": "<#3 の前提の一覧>"}], "pull_requests": ["<#12 の PR>"]}}}
        """
      Then `#1` の判定が `startable` になる
      And `#2` の判定が `stackable` で、スタック先が `#12` の PR のブランチになる
      And `#3` の判定が `blocked` で、文が `blocked by #13 (not in review: #13 (not started))` になる

    Scenario: 前提の一覧を指定していない Issue、Ready と Blocked 以外の列の Issue、Epic の判定は、null になる
      Given アクティブなプロジェクトの設定ファイルがある
      And ボードの Ready の列に、Issue `#1` と、題が `[Epic]` で始まる Issue `#3` がある
      And ボードの Active の列に Issue `#2` がある
      When MCP のクライアントが、カード・欄・`#2` と `#3` の Issue・`#2` と `#3` の前提の一覧の読み取りの結果を `reads` に指定して `issue_judge` を呼び出す
        """
        {"name": "issue_judge", "arguments": {"reads": {"items": ["<カード>"], "fields": "<欄>", "issues": ["<#2 の Issue>", "<#3 の Issue>"], "blocked_by": [{"issue": "acme/demo/2", "result": "<#2 の前提の一覧>"}, {"issue": "acme/demo/3", "result": "<#3 の前提の一覧>"}]}}}
        """
      Then `#1`・`#2`・`#3` の `readiness` が、すべて null になる

  @req-issue_judge-004
  Rule: issue_judge は、判定に必要な読み取りの結果が足りないと、判定を unknown にし、足りない読み取りを知らせる

    Scenario: 前提の Issue の読み取りの結果が無いと、読み取る Issue とツールを知らせる
      Given アクティブなプロジェクトの設定ファイルがある
      And ボードの Blocked の列に、前提が `#5` の Issue `#8` がある
      When MCP のクライアントが、カード・欄・`#8` の Issue と前提の一覧の読み取りの結果だけを `reads` に指定して `issue_judge` を呼び出す
        """
        {"name": "issue_judge", "arguments": {"reads": {"items": ["<カード>"], "fields": "<欄>", "issues": ["<#8 の Issue>"], "blocked_by": [{"issue": "acme/demo/8", "result": "<#8 の前提の一覧>"}]}}}
        """
      Then `#8` の判定が `unknown` になる
      And `#8` の判定の文が `unknown (read acme/demo/5 with issue_read (method get)` で始まる

  @req-issue_judge-005
  Rule: issue_judge は、列か Status が判定と食い違う Issue の件数を返し、pecot-board-sync のワークフローの起動を案内する

    Scenario: 着手できる Issue が Blocked の列に、前提を待つ Issue が Ready の列にあると、2 件と案内を返す
      Given アクティブなプロジェクトの設定ファイルがある
      And ボードの Blocked の列に、前提の無い Issue `#7` がある
      And ボードの Ready の列に、前提の `#5` が開いていて PR の無い Issue `#8` がある
      When MCP のクライアントが、2 件の判定に必要な読み取りの結果を `reads` に指定して `issue_judge` を呼び出す
        """
        {"name": "issue_judge", "arguments": {"reads": {"items": ["<カード>"], "fields": "<欄>", "issues": ["<#7 の Issue>", "<#8 の Issue>", "<#5 の Issue>"], "blocked_by": [{"issue": "acme/demo/7", "result": "<#7 の前提の一覧>"}, {"issue": "acme/demo/8", "result": "<#8 の前提の一覧>"}]}}}
        """
      Then `mismatches` が 2 になる
      And `warnings` が、件数 2 と、`pecot-board-sync.yml` を `actions_run_trigger` で起動する案内の 1 件になる
      And 結果の列は、`#7` が Blocked、`#8` が Ready のままになる

    Scenario: 前提が完了した Issue の Status が Needs Attention のままだと、1 件と数える
      Given アクティブなプロジェクトの設定ファイルがある
      And ボードの Status の選択肢に、Todo と Needs Attention がある
      And ボードの Ready の列に、Status が Needs Attention で、前提が `#5` の Issue `#8` がある
      And `#5` は、PR がマージされて閉じている
      When MCP のクライアントが、`#8` の判定に必要な読み取りの結果を `reads` に指定して `issue_judge` を呼び出す
        """
        {"name": "issue_judge", "arguments": {"reads": {"items": ["<カード>"], "fields": "<欄>", "issues": ["<#8 の Issue>", "<#5 の Issue>"], "blocked_by": [{"issue": "acme/demo/8", "result": "<#8 の前提の一覧>"}]}}}
        """
      Then `mismatches` が 1 になる

    Scenario: 列と Status が判定と一致すると、案内を返さない
      Given アクティブなプロジェクトの設定ファイルがある
      And ボードの Ready の列に、前提の無い Issue `#7` がある
      When MCP のクライアントが、`#7` の判定に必要な読み取りの結果を `reads` に指定して `issue_judge` を呼び出す
        """
        {"name": "issue_judge", "arguments": {"reads": {"items": ["<カード>"], "fields": "<欄>", "issues": ["<#7 の Issue>"], "blocked_by": [{"issue": "acme/demo/7", "result": "<#7 の前提の一覧>"}]}}}
        """
      Then `mismatches` が 0 で、`warnings` が無い

  @req-issue_judge-006
  Rule: issue_judge は、ボードの単一選択の欄 pecot-lane の値ごとに、一覧にある Issue の件数と、Ready の列の着手できる Issue の件数を返す

    Scenario: 選択肢の順に件数を返し、値の無い Issue を最後に数え、PR は数えない
      Given アクティブなプロジェクトの設定ファイルがある
      And ボードの `pecot-lane` の選択肢が、`cli`・`docs`・`site` の順に並んでいる
      And ボードの Ready の列に、`cli` の前提の無い Issue `#1` と、値の無い Issue `#2` がある
      And ボードの Active の列に `docs` の Issue `#3` が、In Review の列に `cli` の PR `#4` がある
      When MCP のクライアントが、カードと欄の読み取りの結果と、`#1` の Issue と前提の一覧の読み取りの結果を `reads` に指定して `issue_judge` を呼び出す
        """
        {"name": "issue_judge", "arguments": {"reads": {"items": ["<カード>"], "fields": "<欄>", "issues": ["<#1 の Issue>"], "blocked_by": [{"issue": "acme/demo/1", "result": "<#1 の前提の一覧>"}]}}}
        """
      Then `lanes` が次の順と件数になる
        | name | count | startable |
        | cli  | 1     | 1         |
        | docs | 1     | 0         |
        | site | 0     | 0         |
        | null | 1     | 0         |
      And 一覧の `lane` が、`#1` は `cli`、`#2` は null、`#3` は `docs`、`#4` は `cli` になる

    Scenario: ボードに pecot-lane の欄が無いと、lanes が空になる
      Given アクティブなプロジェクトの設定ファイルがある
      And ボードに `pecot-lane` の欄が無く、Ready の列に Issue `#1` がある
      When MCP のクライアントが、カードと欄の読み取りの結果を `reads` に指定して `issue_judge` を呼び出す
        """
        {"name": "issue_judge", "arguments": {"reads": {"items": ["<カード>"], "fields": "<欄>"}}}
        """
      Then `lanes` が空の配列で、`#1` の `lane` が null になる

  @req-issue_judge-007
  Rule: issue_judge は、reads に指定された最後のページに続きがあると、指定された分の一覧と警告を返す

    Scenario: 2 ページのうち 1 ページ目だけを指定すると、1 ページ目の Issue と、続きのページがある旨の警告を返す
      Given アクティブなプロジェクトの設定ファイルがある
      And ボードのカードの 1 ページ目に Ready の列の Issue `#1` と `#2` があり、2 ページ目が続く
      When MCP のクライアントが、カードの 1 ページ目だけを `reads` に指定して `issue_judge` を呼び出す
        """
        {"name": "issue_judge", "arguments": {"reads": {"items": ["<カード>"], "fields": "<欄>"}}}
        """
      Then 結果の一覧が `#1`・`#2` の 2 件になる
      And `warnings` が次の文の 1 件になる
        """
        the last page in reads.items has more pages: the board shows only the items read so far
        """

  @req-issue_judge-008
  Rule: issue_judge は、入力 json と repo を受け付けない

    Scenario Outline: <入力> を指定すると、一覧を返さずに入力の誤りになる
      Given アクティブなプロジェクトの設定ファイルがある
      When MCP のクライアントが `issue_judge` を、`<入力>` に `<値>` を指定して呼び出す
        """
        {"name": "issue_judge", "arguments": {"<入力>": <値>, "reads": {"items": [{"items": {"items": [], "pageInfo": {"hasNextPage": false}}}], "fields": {"fields": {"fields": []}}}}}
        """
      Then isError が true で、kind が invalid-input になる
      And detail が `invalid input: unknown key '<入力>'` になる

      Examples:
        | 入力 | 値          |
        | json | true        |
        | repo | "acme/demo" |
