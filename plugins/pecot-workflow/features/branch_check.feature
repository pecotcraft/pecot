@component-integration
Feature: branch_check

  Issue のブランチを作成する前に、ブランチの名前と作成元を確認するツールです。w-active などのスキルが、作業を開始するときに使用します。

  @req-branch_check-001
  Rule: branch_check は、すべての確認に成功すると、空の problems を返す

    Scenario: 前提の Issue が無いと、開発ブランチを base に指定できる
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` が開いていて、前提の Issue が無い
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が空になる
      And 結果に `stacked_on` が無い

    Scenario: 前提の Issue の PR がマージ済みだと、開発ブランチを base に指定できる
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` の前提の `#5` が、PR のマージで閉じている
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>", "<#5 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が空になる
      And 結果に `stacked_on` が無い

  @req-branch_check-002
  Rule: branch_check は、前提の Issue の PR がレビュー中だと、その PR のブランチを base に指定するように案内し、stacked_on に前提の Issue を返す

    Scenario: 前提の Issue の PR のブランチを base に指定すると、stacked_on に前提の Issue を返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` の前提の `#5` に、ブランチ `feat/5` から `main` への開いた PR `#11` がある
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `feat/5` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "feat/5", "reads": {"issues": ["<#7 の読み取りの結果>", "<#5 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"], "pull_requests": ["<PR #11 の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が空になる
      And 結果の `stacked_on` が `acme/demo/5` になる

    Scenario: 開発ブランチを base に指定すると、前提の Issue の PR のブランチを candidates に返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` の前提の `#5` に、ブランチ `feat/5` から `main` への開いた PR `#11` がある
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>", "<#5 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"], "pull_requests": ["<PR #11 の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `base`、`code` が `base-mismatch`、`candidates` が `["feat/5"]` の 1 件になる
      And その `message` が次の文になる
        """
        the branch stacks on #5: base must be feat/5, not main
        """
      And 結果の `stacked_on` が `acme/demo/5` になる

  @req-branch_check-003
  Rule: branch_check は、レビュー中の前提の Issue が無いと、base に開発ブランチ以外のブランチも受け付ける

    Scenario: 前提の Issue が無いと、release を base に指定しても、空の problems を返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` が開いていて、前提の Issue が無い
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `release` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "release", "reads": {"issues": ["<#7 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が空になる

  @req-branch_check-004
  Rule: branch_check は、base を省略すると、指定するブランチを candidates に返す

    Scenario: 前提の Issue が無いと、開発ブランチを返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` が開いていて、前提の Issue が無い
      When エージェントが `branch_check` を、`branch` が `feat/7` で、`base` を省略した次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "reads": {"issues": ["<#7 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `base`、`code` が `required`、`candidates` が `["main"]` の 1 件になる

    Scenario: 前提の Issue の PR がレビュー中だと、その PR のブランチを返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` の前提の `#5` に、ブランチ `feat/5` から `main` への開いた PR `#11` がある
      When エージェントが `branch_check` を、`branch` が `feat/7` で、`base` を省略した次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "reads": {"issues": ["<#7 の読み取りの結果>", "<#5 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"], "pull_requests": ["<PR #11 の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `base`、`code` が `required`、`candidates` が `["feat/5"]` の 1 件になる
      And 結果の `stacked_on` が `acme/demo/5` になる

  @req-branch_check-005
  Rule: branch_check は、Issue が閉じているか、前提の Issue が完了していないと、作業を開始できない理由を返す

    Scenario: Issue が閉じていると、issue-closed を返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` が閉じている
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `issue`、`code` が `issue-closed` の 1 件になる
      And その `message` が次の文になる
        """
        #7 is closed: reopen it before starting work
        """

    Scenario: 前提の Issue に PR が無いと、前提の Issue の状態を返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` の前提の `#5` が開いていて、PR が無い
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>", "<#5 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `issue`、`code` が `prerequisite-open` の 1 件になる
      And その `message` の 1 行目が `#7 is blocked by #5 (not in review: #5 (not started))` になる

    Scenario: 前提の Issue が PR のマージ無しで閉じていると、前提の Issue は完了していないと判定する
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` の前提の `#5` が、PR のマージ無しで閉じている
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>", "<#5 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `issue`、`code` が `prerequisite-open` の 1 件になる
      And その `message` の 1 行目が `#7 is blocked by #5 (closed without merge: #5)` になる

    Scenario: Waits for merge に前提の Issue を記載すると、その PR がレビュー中でも、マージされるまで作業を開始できない
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` の前提の `#5` に、ブランチ `feat/5` から `main` への開いた PR `#11` がある
      And `#7` の本文の `## Waits for merge` の節に、`#5` が記載されている
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `feat/5` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "feat/5", "reads": {"issues": ["<#7 の読み取りの結果>", "<#5 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"], "pull_requests": ["<PR #11 の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `issue`、`code` が `prerequisite-open` の 1 件になる
      And その `message` の 1 行目が `#7 is blocked by #5 (waits for merge)` になる

  @req-branch_check-006
  Rule: branch_check は、ブランチの名前が「<接頭辞>/<Issue の番号>」の形式でないと、名前の形式を返す

    Scenario: Issue の番号を省略すると、名前の形式を返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` が開いていて、前提の Issue が無い
      When エージェントが `branch_check` を、`branch` が `feat/list-status`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/list-status", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `branch`、`code` が `branch-name` の 1 件になる
      And その `message` が次の文になる
        """
        the branch name must end with /7 after a prefix, such as feat/7
        """

    Scenario: ほかの Issue の番号を指定すると、名前の形式を返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` が開いていて、前提の Issue が無い
      When エージェントが `branch_check` を、`branch` が `feat/17`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/17", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `branch`、`code` が `branch-name` の 1 件になる
      And その `message` が次の文になる
        """
        the branch name must end with /7 after a prefix, such as feat/7
        """

    Scenario: 接頭辞を省略すると、名前の形式を返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` が開いていて、前提の Issue が無い
      When エージェントが `branch_check` を、`branch` が `/7`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `branch`、`code` が `branch-name` の 1 件になる
      And その `message` が次の文になる
        """
        the branch name must end with /7 after a prefix, such as feat/7
        """

  @req-branch_check-007
  Rule: branch_check は、作業ディレクトリの git の remote が Issue のリポジトリと異なると、Issue のリポジトリのクローンを directory に指定するように案内する

    Scenario: git の remote が acme/other で、Issue のリポジトリが acme/demo だと、repository-mismatch を返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And 作業ディレクトリの git の remote が `acme/other` を指している
      And `acme/demo` の `#7` が開いていて、前提の Issue が無い
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `repo`、`code` が `repository-mismatch` の 1 件になる
      And その `message` が次の文になる
        """
        the repository of the work Issue (acme/demo) differs from the git remote of the directory (acme/other)
        call branch_check with directory: <path of a clone of acme/demo>
        """

  @req-branch_check-008
  Rule: branch_check は、Issue のリポジトリがプロジェクトの設定に登録されていないと、設定ファイルの名前の一覧を返す

    Scenario: 登録されていないリポジトリの Issue を指定すると、not-in-project を返す
      Given プロジェクトの設定 `ghes.example.com_acme_board_acme` に、`acme/demo` だけが登録されている
      And 作業ディレクトリの git の remote が `acme/other` を指している
      And `acme/other` の `#7` が開いていて、前提の Issue が無い
      When エージェントが `branch_check` を、`repo` が `other`、`branch` が `feat/7`、`base` が `main` の次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "other", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `repo`、`code` が `not-in-project` の 1 件になる
      And その `message` が次の文になる
        """
        acme/other is not in any project config
        available: ghes.example.com_acme_board_acme
        """

  @req-branch_check-009
  Rule: branch_check は、確認に必要な読み取りの結果が reads に無いと、読み取りに使用するツールを返す

    Scenario: reads を省略すると、前提の Issue の読み取りに使用するツールを返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` が開いていて、前提の Issue が無い
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `main` で、`reads` を省略した次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main"}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `reads.blocked_by`、`code` が `read-required` の 1 件になる
      And その `message` が次の文になる
        """
        read the blocked-by of acme/demo/7 with issue_dependency_read (method get_blocked_by) and add it to reads.blocked_by
        """

    Scenario: 前提の Issue の PR の結果を省略すると、PR の番号と、読み取りに使用するツールを返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` の前提の `#5` に、ブランチ `feat/5` から `main` への開いた PR `#11` がある
      When エージェントが `branch_check` を、`branch` が `feat/7`、`base` が `main` で、PR `#11` の読み取りの結果を省略した次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/7", "base": "main", "reads": {"issues": ["<#7 の読み取りの結果>", "<#5 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` が、`field` が `base`、`code` が `read-required` の 1 件になる
      And その `message` が次の文になる
        """
        whether the branch can stack on its prerequisites is not decided: pass the result of pull_request_read (method get) for acme/demo#11 in reads.pull_requests to decide it
        """

  @req-branch_check-010
  Rule: branch_check は、複数の問題があると、すべての問題を 1 回の結果で返す

    Scenario: ブランチの名前の形式が異なり、base も省略すると、両方の問題を返す
      Given プロジェクトの設定で、`acme/demo` の開発ブランチが `main` になっている
      And `acme/demo` の `#7` が開いていて、前提の Issue が無い
      When エージェントが `branch_check` を、`branch` が `feat/list-status` で、`base` を省略した次の入力で呼び出す
        """
        {"name": "branch_check", "arguments": {"owner": "acme", "repo": "demo", "issue": 7, "branch": "feat/list-status", "reads": {"issues": ["<#7 の読み取りの結果>"], "blocked_by": ["<#7 の前提の読み取りの結果>"]}}}
        """
      Then 結果の `isError` が `false` で、`problems` の `code` が `branch-name` と `required` の 2 件になる
