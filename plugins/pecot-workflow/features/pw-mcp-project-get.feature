@component-integration
Feature: project_get

  対象のリポジトリのボードに登録された設定を返すツールです。w-backlog などのスキルが、Epic を作成するリポジトリと開発ブランチを確認するときに使用します。

  @PW-MCP-PROJECT_GET-002
  Rule: project_get は、対象のリポジトリを登録したボードの設定を返す

    @PW-MCP-PROJECT_GET-002-001
    Scenario: `acme/demo` をボード `#1` だけに登録していると、`#2` がアクティブでも、`#1` の設定を返す
      Given ボード `#1` に、`acme/demo` が登録されている
      And ボード `#2` に、`acme/web` だけが登録されている
      And ボード `#2` のプロジェクトがアクティブになっている
      When エージェントが、`acme/demo` のクローンで、プロジェクトの設定を取得する
      Then ボード `#1` の設定が返される

    @PW-MCP-PROJECT_GET-002-002
    Scenario: アクティブなプロジェクトが存在しなくても、`acme/demo` を登録したボード `#1` の設定を返す
      Given ボード `#1` に、`acme/demo` が登録されている
      And アクティブなプロジェクトが存在しない
      When エージェントが、`acme/demo` の新しいクローンで、プロジェクトの設定を取得する
      Then ボード `#1` の設定が返される

    @PW-MCP-PROJECT_GET-002-003
    Scenario: Epic を作成するリポジトリとして `acme/roadmap` をボード `#1` に登録していると、`#1` の設定を返す
      Given ボード `#1` に、Epic を作成するリポジトリとして `acme/roadmap` が登録されている
      And `acme/roadmap` を登録していないボード `#2` のプロジェクトが、アクティブになっている
      When エージェントが、`acme/roadmap` のクローンで、プロジェクトの設定を取得する
      Then ボード `#1` の設定が返される

  @PW-MCP-PROJECT_GET-003
  Rule: project_get は、対象のリポジトリが 2 つ以上のボードに登録されている間、そのうちのアクティブなプロジェクトの設定を返す

    @PW-MCP-PROJECT_GET-003-001
    Scenario: `acme/demo` をボード `#1` と `#2` に登録していると、アクティブな `#2` の設定を返す
      Given ボード `#1` と `#2` の両方に、`acme/demo` が登録されている
      And ボード `#2` のプロジェクトがアクティブになっている
      When エージェントが、`acme/demo` のクローンで、プロジェクトの設定を取得する
      Then ボード `#2` の設定が返される

  @PW-MCP-PROJECT_GET-004
  Rule: project_get は、もし使用するボードを決定できないなら、設定を返さずに、理由と対処方法を返す

    @PW-MCP-PROJECT_GET-004-001
    Scenario: `acme/demo` を登録した 2 つのボードのどちらもアクティブでないと、どちらかをアクティブにするように案内する
      Given `acme/demo` を登録した設定ファイルとして、`github.com_acme_1` と `github.com_acme_2` がある
      And `acme/demo` を登録していない `github.com_acme_3` が、アクティブになっている
      When エージェントが、`acme/demo` のクローンで、プロジェクトの設定を取得する
      Then ボードの設定が返されない
      And `acme/demo` が 2 つのボードに登録されていることが、理由として返される
      And `github.com_acme_1` か `github.com_acme_2` をアクティブにするように案内される

    @PW-MCP-PROJECT_GET-004-002
    Scenario: `acme/new` がどのボードにも登録されていないと、設定ファイルへの登録を案内する
      Given 設定ファイルが、`acme/demo` だけを登録した `github.com_acme_1` の 1 つだけになっている
      And `github.com_acme_1` が、アクティブになっている
      When エージェントが、`acme/new` のクローンで、プロジェクトの設定を取得する
      Then ボードの設定が返されない
      And `acme/new` がどのボードにも登録されていないことが、理由として返される
      And `github.com_acme_1` の設定ファイルに、`acme/new` を登録するように案内される

    @PW-MCP-PROJECT_GET-004-003
    Scenario: GitHub の remote が無いリポジトリで設定を取得すると、リポジトリの指定を案内する
      Given GitHub の remote が無い Git リポジトリに、アクティブなボード `#1` の設定ファイルがある
      When エージェントが、リポジトリを指定せずに、プロジェクトの設定を取得する
      Then ボードの設定が返されない
      And 対象のリポジトリを決定できないことが、理由として返される
      And リポジトリを指定するように案内される

  @PW-MCP-PROJECT_GET-005
  Rule: project_get は、もし読み取れない設定ファイルがあるなら、設定を返さずに、設定ファイルのパスと誤りの内容を返す

    @PW-MCP-PROJECT_GET-005-001
    Scenario: アクティブでない `team-board.json` の JSON が途中で終わっていると、`team-board.json` の誤りを返す
      Given `acme/demo` を登録したボード `#1` のプロジェクトが、アクティブになっている
      And 別のボードの設定ファイル `team-board.json` の JSON が、途中で終わっている
      When エージェントが、`acme/demo` のクローンで、プロジェクトの設定を取得する
      Then ボードの設定が返されない
      And `team-board.json` のパスと、JSON の誤りが返される

  @PW-MCP-PROJECT_GET-006
  Rule: project_get は、Epic を作成するリポジトリを返す

    @PW-MCP-PROJECT_GET-006-001
    Scenario: Epic を作成するリポジトリに `acme/roadmap` が登録されていると、`acme/roadmap` を返す
      Given ボードの設定に、Epic を作成するリポジトリとして `acme/roadmap` が登録されている
      When エージェントが、`acme/roadmap` のクローンで、プロジェクトの設定を取得する
      Then Epic を作成するリポジトリとして、`acme/roadmap` が返される

  @PW-MCP-PROJECT_GET-007
  Rule: project_get は、ボードに登録されたすべてのリポジトリを、開発ブランチ・リリースブランチと一緒に返す

    @PW-MCP-PROJECT_GET-007-001
    Scenario: `acme/demo` と `acme/web` が登録されていると、2 つのリポジトリとそれぞれのブランチを返す
      Given ボードの設定に、開発ブランチが `develop`、リリースブランチが `main` の `acme/demo` が登録されている
      And ボードの設定に、開発ブランチが `main`、リリースブランチが `release` の `acme/web` が登録されている
      When エージェントが、`acme/demo` のクローンで、プロジェクトの設定を取得する
      Then `acme/demo` の開発ブランチとして `develop`、リリースブランチとして `main` が返される
      And `acme/web` の開発ブランチとして `main`、リリースブランチとして `release` が返される

  @PW-MCP-PROJECT_GET-008
  Rule: project_get は、もし Epic を作成するリポジトリかブランチが設定ファイルに登録されていないなら、推測した値を返さずに、未登録であることを返す

    @PW-MCP-PROJECT_GET-008-001
    Scenario: Epic を作成するリポジトリが登録されていないと、未登録であることを返す
      Given ボードの設定に、`acme/demo` だけが登録されている
      And ボードの設定に、Epic を作成するリポジトリが登録されていない
      When エージェントが、`acme/demo` のクローンで、プロジェクトの設定を取得する
      Then Epic を作成するリポジトリが、未登録の項目として返される

    @PW-MCP-PROJECT_GET-008-002
    Scenario: `acme/demo` の開発ブランチが登録されていないと、`main` のブランチがあっても、未登録であることを返す
      Given ボードの設定に、開発ブランチの無い `acme/demo` が登録されている
      And `acme/demo` に、ブランチ `main` がある
      When エージェントが、`acme/demo` のクローンで、プロジェクトの設定を取得する
      Then `acme/demo` の開発ブランチが、未登録の項目として返される

    @PW-MCP-PROJECT_GET-008-003
    Scenario: `acme/demo` の開発ブランチの名前が空だと、未登録であることを返す
      Given ボードの設定に登録された `acme/demo` の開発ブランチの名前が、空になっている
      When エージェントが、`acme/demo` のクローンで、プロジェクトの設定を取得する
      Then `acme/demo` の開発ブランチが、未登録の項目として返される

  @PW-MCP-PROJECT_GET-001
  Rule: project_get は、設定を読み取った設定ファイルの絶対パスを返す

    @PW-MCP-PROJECT_GET-001-001
    Scenario: `github.com_acme_2` がアクティブでも、`github.com_acme_1.json` の設定を返すと、`github.com_acme_1.json` の絶対パスを返す
      Given `acme/demo` を登録した設定ファイルが、`github.com_acme_1.json` だけになっている
      And アクティブなプロジェクトが、`github.com_acme_2` になっている
      When エージェントが、`acme/demo` のクローンで、プロジェクトの設定を取得する
      Then `github.com_acme_1.json` の絶対パスが返される
