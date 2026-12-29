@component-integration
Feature: issue_check

  Issue を作成する前に、内容の誤りを確認するツールです。w-ready などのスキルが、Issue を起票するときに使用します。

  @req-issue_check-002
  Rule: 起票する Issue が、pecot-w の命名規則に沿っているかを確認する

    Scenario: ほかの sub-issue が使用している番号を指定すると、未使用の番号のタイトルを返す
      Given プロジェクトの設定に `acme/demo` があり、ボードの `pecot-status` に `Backlog`・`Ready`・`Blocked` の選択肢がある
      And 親 Epic の `acme/demo#3` に、タイトルが `[Task] #3-01: 一覧を作成する` の sub-issue がある
      When エージェントが、親 Epic が `#3`、タイトルが `[Task] #3-01: 状態を表示する` の Task を指定して、`issue_check` を呼び出す
        """
        {"name": "issue_check", "arguments": {"method": "create", "issues": [{"kind": "task", "owner": "acme", "repo": "demo", "body": "一覧に状態を表示する。", "title": "[Task] #3-01: 状態を表示する", "parent_owner": "acme", "parent_repo": "demo", "parent_issue_number": 3, "project_fields": [{"name": "pecot-status", "value": "Ready"}]}], "reads": {"project_fields": "<欄>", "sub_issues": ["<#3 の sub-issue の読み取りの結果>"]}}}
        """
      Then 結果の `problems` の `candidates` が `["[Task] #3-02: 状態を表示する"]` になる

    Scenario: Task のタイトルに接頭辞が存在しないと、[Task] を追加したタイトルを返す
      Given プロジェクトの設定に `acme/demo` があり、ボードの `pecot-status` に `Backlog`・`Ready`・`Blocked` の選択肢がある
      When エージェントが、タイトルが `状態を表示する` の Task を指定して、`issue_check` を呼び出す
        """
        {"name": "issue_check", "arguments": {"method": "create", "issues": [{"kind": "task", "owner": "acme", "repo": "demo", "body": "一覧に状態を表示する。", "title": "状態を表示する", "project_fields": [{"name": "pecot-status", "value": "Ready"}]}], "reads": {"project_fields": "<欄>"}}}
        """
      Then 結果の `problems` の `candidates` が `["[Task] 状態を表示する"]` になる

  @req-issue_check-003
  Rule: まだ着手できない Issue を、Ready にしていないかを確認する

    Scenario: 前提の Issue に PR が無いときに Ready を指定すると、Blocked を返す
      Given プロジェクトの設定に `acme/demo` があり、ボードの `pecot-status` に `Backlog`・`Ready`・`Blocked` の選択肢がある
      And `acme/demo` の `#5` が開いていて、PR が無い
      When エージェントが、前提の Issue が `#5`、`pecot-status` が `Ready` の Task を指定して、`issue_check` を呼び出す
        """
        {"name": "issue_check", "arguments": {"method": "create", "issues": [{"kind": "task", "owner": "acme", "repo": "demo", "body": "一覧に状態を表示する。", "title": "[Task] 状態を表示する", "blocked_by": [{"issue": "acme/demo/5"}], "project_fields": [{"name": "pecot-status", "value": "Ready"}]}], "reads": {"project_fields": "<欄>", "issues": ["<#5 の読み取りの結果>"]}}}
        """
      Then 結果の `problems` の `candidates` が `["Blocked"]` になる

  @req-issue_check-004
  Rule: sub-issue に、親 Epic の pecot-lane を付け忘れていないかを確認する

    Scenario: 親 Epic の pecot-lane が web だと、web を返す
      Given プロジェクトの設定に `acme/demo` があり、ボードの `pecot-status` に `Backlog`・`Ready`・`Blocked` の選択肢がある
      And ボードには `pecot-lane` のフィールドもある
      And 親 Epic の `acme/demo#3` のカードの `pecot-lane` が `web` になっている
      When エージェントが、親 Epic が `#3` で、`pecot-lane` を省略した Task を指定して、`issue_check` を呼び出す
        """
        {"name": "issue_check", "arguments": {"method": "create", "issues": [{"kind": "task", "owner": "acme", "repo": "demo", "body": "一覧に状態を表示する。", "title": "[Task] #3-01: 状態を表示する", "parent_owner": "acme", "parent_repo": "demo", "parent_issue_number": 3, "project_fields": [{"name": "pecot-status", "value": "Ready"}]}], "reads": {"project_fields": "<欄>", "project_items": ["<カード>"], "sub_issues": [{"parent": "acme/demo/3", "result": {"sub_issues": []}}]}}}
        """
      Then 結果の `problems` の `candidates` が `["web"]` になる

  @req-issue_check-005
  Rule: マージが必要な前提の Issue とその理由を、本文に書き忘れていないかを確認する

    Scenario: 本文に「## Waits for merge」が存在しないと、前提の Issue の番号と理由を返す
      Given プロジェクトの設定に `acme/demo` があり、ボードの `pecot-status` に `Backlog`・`Ready`・`Blocked` の選択肢がある
      And `acme/demo` の `#5` が開いていて、PR が無い
      When エージェントが、前提の Issue が `#5`、`wait` が `merge`、`reason` が `スキーマの変更が必要` の Task を指定して、`issue_check` を呼び出す
        """
        {"name": "issue_check", "arguments": {"method": "create", "issues": [{"kind": "task", "owner": "acme", "repo": "demo", "body": "一覧に状態を表示する。", "title": "[Task] 状態を表示する", "blocked_by": [{"issue": "acme/demo/5", "wait": "merge", "reason": "スキーマの変更が必要"}], "project_fields": [{"name": "pecot-status", "value": "Blocked"}]}], "reads": {"project_fields": "<欄>", "issues": ["<#5 の読み取りの結果>"]}}}
        """
      Then 結果の `problems` の `candidates` が `["- #5: スキーマの変更が必要"]` になる
