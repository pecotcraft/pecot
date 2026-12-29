Feature: pr_check

  PR を作成・更新する前に、本文と base の誤りを確認するツールです。w-pr が、PR を作成・更新するときに使用します。

  @req-pr_check-002
  Rule: PR をマージしたら Issue が閉じるように、本文に Closes を書き忘れていないかを確認する

    @component-integration
    Scenario: 本文に Closes が無いと、追加する Closes の行を返す
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And `acme/demo` の `#12` が Task で、ブランチ `feat/demo/12` を push してある
      When エージェントが、`head` が `feat/demo/12`、`base` が `main` で、本文に `Closes` が無い次の PR を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "main", "body": "見本の変更です。\n", "reads": {"issue": "<#12 の読み取りの結果>"}}}
        """
      Then 結果の `problems` が、`code` が `missing-closes`、`candidates` が `["Closes #12"]` の 1 件になる

  @req-pr_check-004
  Rule: pr_check は、もし commit か push の済んでいない変更があるなら、必要な操作を案内する

    @system-integration
    Scenario: push していない commit が残っていると、push するように案内する
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And ブランチ `feat/demo/12` に、push していない commit が 1 件ある
      When エージェントが、`head` が `feat/demo/12`、`base` が `main` で、本文に `Closes #12` がある次の PR を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}}
        """
      Then 結果の `problems` が、`code` が `unpushed-commits` の 1 件になる

    @system-integration
    Scenario: commit していないファイルが残っていると、commit するように案内する
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And ブランチ `feat/demo/12` を push してあり、作業ツリーに commit していないファイルがある
      When エージェントが、`head` が `feat/demo/12`、`base` が `main` で、本文に `Closes #12` がある次の PR を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}}
        """
      Then 結果の `problems` が、`code` が `uncommitted-changes` の 1 件になる

    @system
    Scenario: push していない commit と、commit していないファイルの両方があると、2 件の問題を返す
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And ブランチ `feat/demo/12` に、push していない commit が 1 件ある
      And 作業ツリーに、commit していないファイルがある
      When エージェントが、`head` が `feat/demo/12`、`base` が `main` で、本文に `Closes #12` がある次の PR を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}}
        """
      Then 結果の `problems` が、`code` が `unpushed-commits` と `uncommitted-changes` の 2 件になる

    @system
    Scenario: fork の remote に push 済みのブランチを指定すると、origin に無くても、空の problems を返す
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And Git リポジトリに、`acme/demo` を指す remote `origin` と、`octocat/demo` を指す remote `fork` がある
      And ブランチ `feat/demo/12` が、`fork` だけに push されている
      When エージェントが、`head` が `octocat:feat/demo/12`、`base` が `main` で、本文に `Closes #12` がある次の PR を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "octocat:feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}}
        """
      Then 結果の `problems` が空になる

    @system-integration
    Scenario: stash が残っていても、commit と push が済んでいると、空の problems を返す
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And ブランチ `feat/demo/12` を push してあり、着手の前の変更が stash に 1 件ある
      When エージェントが、`head` が `feat/demo/12`、`base` が `main` で、本文に `Closes #12` がある次の PR を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}}
        """
      Then 結果の `problems` が空になる

    @system-integration
    Scenario: head の owner が fork の owner だと、fork の remote のブランチで判定する
      Given `acme/demo` を含むプロジェクトの設定があり、host が `github.com` になっている
      And Git リポジトリに、次の remote がある
        | 名前   | URL                                 |
        | origin | git@github.com:acme/demo.git        |
        | fork   | https://github.com/octocat/demo.git |
      And ローカルのブランチ `feat/demo/12` があり、どの remote にも push されていない
      When MCP のクライアントが、`head` が `octocat:feat/demo/12` の次の入力で `pr_check` を呼び出す
        """
        {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "octocat:feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}
        """
      Then problems が、field が `head`、code が `unpushed-commits` の 1 件になる
      And その message が次の文になる
        """
        Push Status: fork/feat/demo/12 does not exist (not pushed) (fix: git push fork feat/demo/12)
        """

    @system-integration
    Scenario: head の owner と一致する remote が 2 つあると、git remote の出力の最初の remote のブランチで判定する
      Given `acme/demo` を含むプロジェクトの設定があり、host が `github.com` になっている
      And Git リポジトリに、次の remote がある
        | 名前   | URL                                  |
        | origin | git@github.com:acme/demo.git         |
        | fork   | https://github.com/octocat/demo.git  |
        | alpha  | https://github.com/octocat/other.git |
      And ローカルのブランチ `feat/demo/12` があり、どの remote にも push されていない
      When MCP のクライアントが、`head` が `octocat:feat/demo/12` の次の入力で `pr_check` を呼び出す
        """
        {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "octocat:feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}
        """
      Then problems の message が次の文になる
        """
        Push Status: alpha/feat/demo/12 does not exist (not pushed) (fix: git push alpha feat/demo/12)
        """

    @system-integration
    Scenario: head の owner と一致する remote が無いと、remote を追加するコマンドを案内する
      Given `acme/demo` を含むプロジェクトの設定があり、host が `github.com` になっている
      And Git リポジトリに、次の remote がある
        | 名前   | URL                          |
        | origin | git@github.com:acme/demo.git |
        | local  | /srv/git/x.git               |
      And ローカルのブランチ `feat/demo/12` がある
      When MCP のクライアントが、`head` が `octocat:feat/demo/12` の次の入力で `pr_check` を呼び出す
        """
        {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "octocat:feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}
        """
      Then problems が、field が `head`、code が `unpushed-commits` の 1 件になる
      And その message が次の文になる
        """
        Push Status: no git remote points to a repository of octocat on github.com (fix: git remote add fork https://github.com/octocat/demo.git)
        """

    @system-integration
    Scenario: スタックしたブランチが remote と異なっていると、check を指定しない pr_restack を案内する
      Given `acme/demo` で、ブランチ `feat/demo/12` を、`session_start` で `feat/demo/11` の上にスタックしてある
      And 手元と remote の `feat/demo/12` に、互いに無い commit があり、remote の `feat/demo/11` が削除されている
      When エージェントが、`head` が `feat/demo/12` の PR を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "feat/demo/11", "body": "見本の変更です。\n\nCloses #12\n", "reads": {"pull_requests": "<#20 の読み取りの結果>"}}}
        """
      Then `code` が `unpushed-commits` の問題の `message` が、入力を指定しない `pr_restack` の呼び出しを案内する

  @req-pr_check-005
  Rule: 別の PR の上にスタックした PR で、マージ先のブランチを間違えていないかを確認する

    @component-integration
    Scenario: 親の PR をマージする前に main を指定すると、親の PR のブランチを返す
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And `#12` の作業を、`feat/demo/10` の上にスタックして `session_start` で記録してある
      And ブランチ `feat/demo/12` をチェックアウトして push してある
      And `feat/demo/10` の PR `#11` が開いている
      When エージェントが、`head` が `feat/demo/12`、`base` が `main` で、`#11` の読み取りの結果を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n", "reads": {"pull_requests": "<#11 の読み取りの結果>"}}}
        """
      Then 結果の `problems` が、`code` が `base-mismatch`、`candidates` が `["feat/demo/10"]` の 1 件になる

    @component-integration
    Scenario: 親の PR をマージした後に親の PR のブランチを指定すると、main を返す
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And `#12` の作業を、`feat/demo/10` の上にスタックして `session_start` で記録してある
      And ブランチ `feat/demo/12` をチェックアウトして push してある
      And `feat/demo/10` の PR `#11` がマージ済みになっている
      When エージェントが、`head` が `feat/demo/12`、`base` が `feat/demo/10` で、`#11` の読み取りの結果を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "feat/demo/10", "body": "見本の変更です。\n\nCloses #12\n", "reads": {"pull_requests": "<#11 の読み取りの結果>"}}}
        """
      Then 結果の `problems` が、`code` が `base-mismatch`、`candidates` が `["main"]` の 1 件になる

    @component-integration
    Scenario: 親の PR が開発ブランチ以外のブランチへマージされた後に、そのブランチを指定すると、空の problems を返す
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And `#12` の作業を、`feat/demo/11` の上にスタックして `session_start` で記録してある
      And ブランチ `feat/demo/12` をチェックアウトして push してある
      And `feat/demo/11` の PR `#21` が `feat/demo/10` へマージ済みになっている
      When エージェントが、`head` が `feat/demo/12`、`base` が `feat/demo/10` で、`#21` の読み取りの結果を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "feat/demo/10", "body": "見本の変更です。\n\nCloses #12\n", "reads": {"pull_requests": "<#21 の読み取りの結果>"}}}
        """
      Then 結果の `problems` が空になる

    @component-integration
    Scenario: 親の PR が開発ブランチ以外のブランチへマージされた後に main を指定すると、親の PR のマージ先のブランチを返す
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And `#12` の作業を、`feat/demo/11` の上にスタックして `session_start` で記録してある
      And ブランチ `feat/demo/12` をチェックアウトして push してある
      And `feat/demo/11` の PR `#21` が `feat/demo/10` へマージ済みになっている
      When エージェントが、`head` が `feat/demo/12`、`base` が `main` で、`#21` の読み取りの結果を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n", "reads": {"pull_requests": "<#21 の読み取りの結果>"}}}
        """
      Then 結果の `problems` が、`code` が `base-mismatch`、`candidates` が `["feat/demo/10"]` の 1 件になる

    @component-integration
    Scenario: pr_restack で integration/demo へスタックし直した後に integration/demo を指定すると、空の problems を返す
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And `feat/demo/11` の PR `#21` が `integration/demo` へマージ済みになっている
      And エージェントが、`feat/demo/12` を `pr_restack` で `integration/demo` へスタックし直して push してある
      When エージェントが、`head` が `feat/demo/12`、`base` が `integration/demo` の PR を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "integration/demo", "body": "見本の変更です。\n\nCloses #12\n"}}
        """
      Then 結果の `problems` が空になる

    @component-integration
    Scenario: 開発ブランチ以外のブランチから着手した作業で main を指定すると、着手したブランチを返す
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And `#12` の作業を、`integration/demo` から着手して `session_start` で記録してある
      And ブランチ `feat/demo/12` をチェックアウトして push してある
      When エージェントが、`head` が `feat/demo/12`、`base` が `main` の PR を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "feat/demo/12", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}}
        """
      Then 結果の `problems` が、`code` が `base-mismatch`、`candidates` が `["integration/demo"]` の 1 件になる

  @req-pr_check-006
  Rule: Issue に紐づくブランチから PR を作成しているかを確認する

    @component-integration
    Scenario: Issue の番号が無いブランチを指定すると、Issue に紐づくブランチを使用するように案内する
      Given プロジェクトの設定に `acme/demo` があり、開発ブランチが `main` になっている
      And Issue の作業を `session_start` で記録してあり、ブランチ `claude/project-thread-abc123` を push してある
      When エージェントが、`head` が `claude/project-thread-abc123`、`base` が `main` の次の PR を指定して、`pr_check` を呼び出す
        """
        {"name": "pr_check", "arguments": {"method": "create", "owner": "acme", "repo": "demo", "title": "feat(demo): #12 見本の変更", "head": "claude/project-thread-abc123", "base": "main", "body": "見本の変更です。\n\nCloses #12\n"}}
        """
      Then 結果の `problems` が、`code` が `head-issue` の 1 件になる
