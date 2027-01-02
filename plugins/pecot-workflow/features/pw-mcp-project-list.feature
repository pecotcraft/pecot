@component-integration
Feature: project_list

  設定ファイルがあるボードの一覧と、Issue のリポジトリに使用するボードを返すツールです。w-active などのスキルが、カードを読み書きするボードを調べるときに使用します。

  @PW-MCP-PROJECT_LIST-001
  Rule: project_list は、設定ファイルがあるすべてのボードの、設定ファイルの名前・所有者・番号を返す

    @PW-MCP-PROJECT_LIST-001-001
    Scenario: `acme` のボード `#1` と `#2` の設定ファイルがあると、2 つのボードを返す
      Given リポジトリに、`acme` のボード `#1` の設定ファイル `github.com_acme_1` がある
      And リポジトリに、`acme` のボード `#2` の設定ファイル `github.com_acme_2` がある
      When エージェントが、プロジェクトの一覧を取得する
      Then `github.com_acme_1` のボードとして、`acme` の `#1` が返される
      And `github.com_acme_2` のボードとして、`acme` の `#2` が返される

  @PW-MCP-PROJECT_LIST-002
  Rule: project_list は、どのプロジェクトがアクティブかを返す

    @PW-MCP-PROJECT_LIST-002-001
    Scenario: ボード `#2` のプロジェクトがアクティブだと、`#2` だけをアクティブとして返す
      Given リポジトリに、ボード `#1` と `#2` の設定ファイルがある
      And ボード `#2` のプロジェクトがアクティブになっている
      When エージェントが、プロジェクトの一覧を取得する
      Then ボード `#2` のプロジェクトだけが、アクティブとして返される

  @PW-MCP-PROJECT_LIST-003
  Rule: project_list は、対象のリポジトリが 1 つのボードだけに登録されている間、そのボードを、リポジトリの Issue に使用するボードとして返す

    @PW-MCP-PROJECT_LIST-003-001
    Scenario: `acme/demo` をボード `#1` だけに登録していると、`#2` がアクティブでも、`#1` を返す
      Given ボード `#1` に、`acme/demo` が登録されている
      And ボード `#2` に、`acme/web` が登録されている
      And ボード `#2` のプロジェクトがアクティブになっている
      When エージェントが、`acme/demo` のクローンで、プロジェクトの一覧を取得する
      Then `acme/demo` の Issue に使用するボードとして、`#1` が返される

    @PW-MCP-PROJECT_LIST-003-002
    Scenario: `acme/demo` のクローンで `acme/web` を指定すると、`acme/web` を登録したボード `#2` を返す
      Given ボード `#1` に、`acme/demo` が登録されている
      And ボード `#2` に、`acme/web` が登録されている
      When エージェントが、`acme/demo` のクローンで `acme/web` を指定して、プロジェクトの一覧を取得する
      Then `acme/web` の Issue に使用するボードとして、`#2` が返される

    @PW-MCP-PROJECT_LIST-003-003
    Scenario: Epic を作成するリポジトリとして `acme/roadmap` をボード `#1` に登録していると、`#1` を返す
      Given ボード `#1` に、Epic を作成するリポジトリとして `acme/roadmap` が登録されている
      And リポジトリに、`acme/roadmap` を登録していないボード `#2` の設定ファイルがある
      When エージェントが、`acme/roadmap` を指定して、プロジェクトの一覧を取得する
      Then `acme/roadmap` の Issue に使用するボードとして、`#1` が返される

  @PW-MCP-PROJECT_LIST-004
  Rule: project_list は、対象のリポジトリが 2 つ以上のボードに登録されている間、そのうちのアクティブなプロジェクトのボードを、使用するボードとして返す

    @PW-MCP-PROJECT_LIST-004-001
    Scenario: `acme/demo` をボード `#1` と `#2` に登録していると、アクティブな `#2` を返す
      Given ボード `#1` と `#2` の両方に、`acme/demo` が登録されている
      And ボード `#2` のプロジェクトがアクティブになっている
      When エージェントが、`acme/demo` のクローンで、プロジェクトの一覧を取得する
      Then `acme/demo` の Issue に使用するボードとして、`#2` が返される

  @PW-MCP-PROJECT_LIST-005
  Rule: project_list は、もし使用するボードを決定できないなら、ボードを推測せずに、理由と対処方法を返す

    @PW-MCP-PROJECT_LIST-005-001
    Scenario: `acme/demo` を登録した 2 つのボードのどちらもアクティブでないと、どちらかをアクティブにするように案内する
      Given ボード `#1` と `#2` の両方に、`acme/demo` が登録されている
      And アクティブなプロジェクトが無い
      When エージェントが、`acme/demo` のクローンで、プロジェクトの一覧を取得する
      Then `acme/demo` の Issue に使用するボードが返されない
      And `acme/demo` が 2 つのボードに登録されていることが、理由として返される
      And `github.com_acme_1` か `github.com_acme_2` をアクティブにするように案内される

    @PW-MCP-PROJECT_LIST-005-002
    Scenario: `acme/demo` がどのボードにも登録されていないと、設定ファイルへの登録を案内する
      Given リポジトリに、`acme/web` だけを登録したボード `#1` の設定ファイルがある
      When エージェントが、`acme/demo` のクローンで、プロジェクトの一覧を取得する
      Then `acme/demo` の Issue に使用するボードが返されない
      And `acme/demo` がどのボードにも登録されていないことが、理由として返される
      And ボード `#1` の設定ファイルに、`acme/demo` を登録するように案内される

    @PW-MCP-PROJECT_LIST-005-003
    Scenario: 設定ファイルが 1 つも無いと、ボードの設定ファイルの作成を案内する
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、プロジェクトの一覧を取得する
      Then 使用するボードが返されない
      And 設定ファイルの無いことが、理由として返される
      And `project_activate` で、ボードの設定ファイルを作成するように案内される

    @PW-MCP-PROJECT_LIST-005-004
    Scenario: GitHub の remote が無いクローンでリポジトリを指定しないと、リポジトリの指定を案内する
      Given GitHub の remote が無い Git リポジトリに、ボード `#1` の設定ファイルがある
      When エージェントが、リポジトリを指定せずに、プロジェクトの一覧を取得する
      Then ボード `#1` が一覧に含まれる
      And 使用するボードが返されない
      And 対象のリポジトリを決定できないことが、理由として返される
      And リポジトリを指定するように案内される

    @PW-MCP-PROJECT_LIST-005-005
    Scenario: ボード `#2` の設定ファイルの JSON が途中で終わっていると、使用するボードを返さず、設定ファイルの修正を案内する
      Given ボード `#1` に、`acme/demo` が登録されている
      And ボード `#2` の設定ファイルの JSON が、途中で終わっている
      When エージェントが、`acme/demo` のクローンで、プロジェクトの一覧を取得する
      Then `acme/demo` の Issue に使用するボードが返されない
      And ボード `#2` に登録されたリポジトリを読み取れないことが、理由として返される
      And ボード `#2` の設定ファイルを修正するように案内される

  @PW-MCP-PROJECT_LIST-006
  Rule: project_list は、もし読み取れない設定ファイルがあるなら、設定ファイルのパスと誤りの内容を返す

    @PW-MCP-PROJECT_LIST-006-001
    Scenario: ボード `#2` の設定ファイルの JSON が途中で終わっていると、`#1` と、`#2` の設定ファイルの誤りを返す
      Given リポジトリに、ボード `#1` の設定ファイルがある
      And ボード `#2` の設定ファイルの JSON が、途中で終わっている
      When エージェントが、プロジェクトの一覧を取得する
      Then ボード `#1` が一覧に含まれる
      And ボード `#2` の設定ファイルのパスと、JSON の誤りが返される
