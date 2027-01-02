@component-integration
Feature: issue_check

  Issue を作成する前に、内容の誤りと作業の進め方を確認するツールです。w-ready などのスキルが、Issue を起票するときに使用します。

  @PW-MCP-ISSUE_CHECK-006
  Rule: issue_check は、誤りの無い Issue を指定されると、誤りが無いと返す

    @PW-MCP-ISSUE_CHECK-006-001
    Scenario: Ready の列を指定した、前提の無い Task `[Task] 状態を表示する` を確認すると、誤りが無いと判定する
      Given `acme/demo` の Issue が、ボードで管理されている
      When エージェントが、Ready の列を指定した Task `[Task] 状態を表示する` に誤りが無いかを、起票の前に確認する
      Then 誤りが無いと判定される

  @PW-MCP-ISSUE_CHECK-007
  Rule: issue_check は、もしタイトルの先頭に Issue の種別が無いなら、種別を追加したタイトルを返す

    @PW-MCP-ISSUE_CHECK-007-001
    Scenario: Task のタイトルが「状態を表示する」だと、`[Task] 状態を表示する` を案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      When エージェントが、Task `状態を表示する` に誤りが無いかを、起票の前に確認する
      Then タイトルを `[Task] 状態を表示する` に修正するように案内される

  @PW-MCP-ISSUE_CHECK-002
  Rule: issue_check は、もし sub-issue のタイトルに番号が無いか、番号が同じ Epic の中で重複しているなら、未使用の番号のタイトルを返す

    @PW-MCP-ISSUE_CHECK-002-001
    Scenario: ほかの sub-issue が使用している番号 `#3-01` を指定すると、未使用の番号 `#3-02` のタイトルを案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      And Epic `#3` に、`[Task] #3-01: 一覧を作成する` の sub-issue がある
      When エージェントが、Epic の sub-issue `[Task] #3-01: 状態を表示する` に誤りが無いかを、起票の前に確認する
      Then タイトルを `[Task] #3-02: 状態を表示する` に修正するように案内される

    @PW-MCP-ISSUE_CHECK-002-002
    Scenario: sub-issue のタイトルに番号が無いと、未使用の番号 `#3-02` のタイトルを案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      And Epic `#3` に、`[Task] #3-01: 一覧を作成する` の sub-issue がある
      When エージェントが、Epic の sub-issue `[Task] 状態を表示する` に誤りが無いかを、起票の前に確認する
      Then タイトルを `[Task] #3-02: 状態を表示する` に修正するように案内される

    @PW-MCP-ISSUE_CHECK-002-003
    Scenario: 41 件の sub-issue を 2 回に分けて読み取り、1 回目に読み取った番号 `#3-01` を指定すると、未使用の番号 `#3-42` のタイトルを案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      And Epic `#3` に、`[Task] #3-01: 一覧を作成する` から `[Task] #3-41: 一覧を印刷する` までの 41 件の sub-issue がある
      When エージェントが、41 件の sub-issue を 2 回に分けて読み取り、Epic の sub-issue `[Task] #3-01: 状態を表示する` に誤りが無いかを、起票の前に確認する
      Then タイトルを `[Task] #3-42: 状態を表示する` に修正するように案内される

  @PW-MCP-ISSUE_CHECK-003
  Rule: issue_check は、もし起票する列が、Issue の種別と前提で決まる列と異なるなら、正しい列を返す

    @PW-MCP-ISSUE_CHECK-003-001
    Scenario: 前提の Issue に PR が無いときに Ready を指定すると、Blocked を案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      And 前提の Issue が開いていて、PR が無い
      When エージェントが、前提の Issue がある Task を Ready の列に配置できるかを、起票の前に確認する
      Then 列を Blocked に変更するように案内される

    @PW-MCP-ISSUE_CHECK-003-002
    Scenario: 前提の Issue が PR のマージで閉じているときに Blocked を指定すると、Ready を案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      And 前提の Issue が、PR のマージで閉じている
      When エージェントが、前提の Issue がある Task を Blocked の列に配置できるかを、起票の前に確認する
      Then 列を Ready に変更するように案内される

    @PW-MCP-ISSUE_CHECK-003-003
    Scenario: Epic に Ready を指定すると、Backlog を案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      When エージェントが、Epic を Ready の列に配置できるかを、起票の前に確認する
      Then 列を Backlog に変更するように案内される

  @PW-MCP-ISSUE_CHECK-005
  Rule: issue_check は、もしマージを待つ前提の Issue とその理由が本文に無いなら、本文に追加する行を返す

    @PW-MCP-ISSUE_CHECK-005-001
    Scenario: 本文に「## Waits for merge」が無いと、前提の Issue の番号と理由を案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      And 前提の Issue が開いていて、PR が無い
      When エージェントが、「スキーマの変更が必要」という理由で前提の Issue のマージを待つ Task に誤りが無いかを、起票の前に確認する
      Then 本文に、前提の Issue の番号と「スキーマの変更が必要」を記載するように案内される

  @PW-MCP-ISSUE_CHECK-008
  Rule: issue_check は、もし一括で起票する Issue が、後に起票する Issue を前提にしているなら、起票の順番の誤りを返す

    @PW-MCP-ISSUE_CHECK-008-001
    Scenario: 1 件目の Issue が 2 件目の Issue を前提にしていると、起票の順番が誤っていると案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      When エージェントが、「画面を作成する」、その前提の「API を作成する」の順に起票する 2 件の Task に誤りが無いかを、起票の前に確認する
      Then 「画面を作成する」の前提の「API を作成する」が、後に起票されると案内される

  @PW-MCP-ISSUE_CHECK-009
  Rule: issue_check は、一括で起票する Issue を指定されると、Issue ごとの進め方を返す

    @PW-MCP-ISSUE_CHECK-009-001
    Scenario: 「画面を作成する」が「API を作成する」を前提にしていると、「API を作成する」にスタックすると案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      When エージェントが、「API を作成する」と、それを前提にする「画面を作成する」の 2 件の Task の進め方を、起票の前に確認する
      Then 「API を作成する」に、単独で着手すると案内される
      And 「画面を作成する」を、「API を作成する」にスタックすると案内される

    @PW-MCP-ISSUE_CHECK-009-002
    Scenario: 「画面を作成する」が、互いに前提でない 2 件の Task を前提にしていると、1 本の PR にスタックできないと案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      When エージェントが、「API を作成する」「データベースを作成する」と、その 2 件を前提にする「画面を作成する」の 3 件の Task の進め方を、起票の前に確認する
      Then 「画面を作成する」は、1 本の PR にスタックできないと案内される

  @PW-MCP-ISSUE_CHECK-010
  Rule: issue_check は、もし確認に必要な読み取りの結果が足りないなら、足りない読み取りを知らせる

    @PW-MCP-ISSUE_CHECK-010-001
    Scenario: Epic の 41 件の sub-issue のうち 30 件だけを読み取ると、残りの sub-issue の読み取りを案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      And Epic に、41 件の sub-issue がある
      When エージェントが、30 件の sub-issue だけを読み取って、Epic の新しい sub-issue に誤りが無いかを、起票の前に確認する
      Then Epic の残りの sub-issue を読み取るように案内される

    @PW-MCP-ISSUE_CHECK-010-002
    Scenario: 親 Epic を読み取っていないと、親 Epic の読み取りを案内する
      Given `acme/demo` の Issue が、ボードで管理されている
      And Epic に、41 件の sub-issue がある
      When エージェントが、親 Epic を読み取らずに 30 件の sub-issue だけを読み取って、Epic の新しい sub-issue に誤りが無いかを、起票の前に確認する
      Then 親 Epic を読み取るように案内される

  @PW-MCP-ISSUE_CHECK-011
  Rule: issue_check は、Epic を作成するリポジトリが指定されていない間、作業中のリポジトリに使用するボードの設定から、Epic を作成するリポジトリを案内する

    @PW-MCP-ISSUE_CHECK-011-001
    Scenario: `acme/demo` を登録したボード `#1` に `acme/roadmap` が登録されていると、`#2` がアクティブでも、`acme/roadmap` を案内する
      Given ボード `#1` に、`acme/demo` が登録されている
      And ボード `#1` に、Epic を作成するリポジトリとして `acme/roadmap` が登録されている
      And ボード `#2` に、`acme/web` が登録されている
      And ボード `#2` に、Epic を作成するリポジトリとして `acme/plans` が登録されている
      And ボード `#2` のプロジェクトがアクティブになっている
      When エージェントが `acme/demo` のクローンで、リポジトリを指定せずに、Epic に誤りが無いかを、起票の前に確認する
      Then Epic を作成するリポジトリとして、`acme/roadmap` が案内される

    @PW-MCP-ISSUE_CHECK-011-002
    Scenario: どのプロジェクトもアクティブでなくても、`acme/demo` を登録したボード `#1` の `acme/roadmap` を案内する
      Given ボード `#1` に、`acme/demo` が登録されている
      And ボード `#1` に、Epic を作成するリポジトリとして `acme/roadmap` が登録されている
      And アクティブなプロジェクトが無い
      When エージェントが `acme/demo` のクローンで、リポジトリを指定せずに、Epic に誤りが無いかを、起票の前に確認する
      Then Epic を作成するリポジトリとして、`acme/roadmap` が案内される

  @PW-MCP-ISSUE_CHECK-012
  Rule: issue_check は、Epic を作成するリポジトリが指定されていない間、もし作業中のリポジトリに使用するボードの設定から決定できないなら、推測せずにリポジトリの指定を案内する

    @PW-MCP-ISSUE_CHECK-012-001
    Scenario: `acme/demo` を登録したボード `#1` に Epic を作成するリポジトリを登録していないと、アクティブな `#2` の `acme/plans` を案内しない
      Given ボード `#1` に、`acme/demo` が登録されている
      And ボード `#1` に、Epic を作成するリポジトリが登録されていない
      And ボード `#2` に、Epic を作成するリポジトリとして `acme/plans` が登録されている
      And ボード `#2` のプロジェクトがアクティブになっている
      When エージェントが `acme/demo` のクローンで、リポジトリを指定せずに、Epic に誤りが無いかを、起票の前に確認する
      Then Epic を作成するリポジトリとして、`acme/plans` が案内されない
      And Epic を作成するリポジトリを指定するように案内される

  @PW-MCP-ISSUE_CHECK-013
  Rule: issue_check は、Epic を作成するリポジトリが指定されていない間、もし作業中のリポジトリに使用するボードを決定できないなら、推測せずに理由と対処方法を返す

    @PW-MCP-ISSUE_CHECK-013-001
    Scenario: `acme/demo` を登録したボード `#1` と `#2` ではなく、`#3` がアクティブだと、`#1` か `#2` の設定の指定を案内する
      Given ボード `#1` と `#2` の両方に、`acme/demo` が登録されている
      And ボード `#3` に、Epic を作成するリポジトリとして `acme/plans` が登録されている
      And ボード `#3` のプロジェクトがアクティブになっている
      When エージェントが `acme/demo` のクローンで、リポジトリを指定せずに、Epic に誤りが無いかを、起票の前に確認する
      Then Epic を作成するリポジトリとして、`acme/plans` が案内されない
      And `acme/demo` が 2 つのボードに登録されていることが、理由として返される
      And 使用する設定として、`github.com_acme_1` か `github.com_acme_2` を指定するように案内される

    @PW-MCP-ISSUE_CHECK-013-002
    Scenario: `acme/new` がボードに登録されていないと、`acme/roadmap` を案内せずに、設定ファイルへの登録を案内する
      Given ボード `#1` に、`acme/demo` が登録されている
      And ボード `#1` に、Epic を作成するリポジトリとして `acme/roadmap` が登録されている
      And ボード `#1` のプロジェクトがアクティブになっている
      When エージェントが `acme/new` のクローンで、リポジトリを指定せずに、Epic に誤りが無いかを、起票の前に確認する
      Then Epic を作成するリポジトリとして、`acme/roadmap` が案内されない
      And `acme/new` がどのボードにも登録されていないことが、理由として返される
      And ボード `#1` の設定ファイルに、`acme/new` を登録するように案内される

  @PW-MCP-ISSUE_CHECK-014
  Rule: issue_check は、Epic を作成するリポジトリが指定されていない間、もし読み取れない設定ファイルがあるなら、Epic を確認せずに設定ファイルのパスと誤りの内容を返す

    @PW-MCP-ISSUE_CHECK-014-001
    Scenario: ボード `#2` の設定ファイルの JSON が途中で終わっていると、`acme/demo` を登録した `#1` がアクティブでも、`#2` の設定ファイルの誤りを返す
      Given `acme/demo` を登録したボード `#1` のプロジェクトがアクティブになっている
      And ボード `#2` の設定ファイルの JSON が、途中で終わっている
      When エージェントが `acme/demo` のクローンで、リポジトリを指定せずに、Epic に誤りが無いかを、起票の前に確認する
      Then Epic の確認の結果が返されない
      And ボード `#2` の設定ファイルのパスと、JSON の誤りが返される
