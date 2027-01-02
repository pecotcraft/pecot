Feature: file_validate

  編集したレイアウトの仕様の YAML を検証し、誤りをエージェントに通知するツールです。エージェントがファイルを編集した後に、hook が使用します。

  @PV-MCP-FILE_VALIDATE-001
  Rule: file_validate は、テーマか Slidev のプロジェクトの参照の YAML を編集すると、同じディレクトリのすべての参照の YAML をスキーマで検証し、違反を返す

    @system @PV-MCP-FILE_VALIDATE-001-001
    Scenario: レイアウトの仕様の YAML がスキーマに違反すると、編集していない YAML の違反も含めて、YAML の名前と違反の内容を通知する
        Given テーマのレイアウトの仕様の YAML の 1 つに、スキーマの違反がある
        When エージェントが、別のレイアウトの仕様の YAML から、必須の項目を削除する
        And フックが、レイアウトの仕様の YAML を検証する
        Then 必須の項目の不足が、編集した YAML の名前と一緒に、エージェントに通知される
        And 編集していない YAML の違反も、エージェントに通知される
        And テーマのどのレイアウトの仕様の YAML も、内容が変わらない

    @component-integration @PV-MCP-FILE_VALIDATE-001-002
    Scenario: レイアウトの仕様の YAML に構文の誤りがあると、違反として通知する
        Given テーマのレイアウトの仕様の YAML に、スキーマの違反は無い
        When エージェントが、テーマのレイアウトの仕様の YAML に、引用符を閉じていない行を追加する
        And フックが、レイアウトの仕様の YAML を検証する
        Then YAML の構文の誤りが、編集した YAML の名前と一緒に、違反としてエージェントに通知される

    @component-integration @PV-MCP-FILE_VALIDATE-001-003
    Scenario: テーマがレイアウトの仕様の YAML のディレクトリの名前を変更していても、違反を通知する
        Given テーマが、レイアウトの仕様の YAML のディレクトリの名前を変更している
        When エージェントが、テーマのレイアウトの仕様の YAML から、必須の項目を削除する
        And フックが、レイアウトの仕様の YAML を検証する
        Then 必須の項目の不足が、編集した YAML の名前と一緒に、エージェントに通知される

  @PV-MCP-FILE_VALIDATE-002
  Rule: file_validate は、参照の YAML から違反を検出しないか、編集したファイルが参照の YAML でないと、空のオブジェクトを返す

    @component-integration @PV-MCP-FILE_VALIDATE-002-001
    Scenario: テーマのレイアウトの仕様の YAML から違反を検出しないと、エージェントに何も通知しない
        Given テーマのレイアウトの仕様の YAML に、スキーマの違反は無い
        When エージェントが、テーマのレイアウトの仕様の YAML の、説明の文を変更する
        And フックが、レイアウトの仕様の YAML を検証する
        Then エージェントに何も通知されない

    @component-integration @PV-MCP-FILE_VALIDATE-002-002
    Scenario: Slidev のプロジェクトの YAML がテーマの共通の定義を参照していても、エージェントに何も通知しない
        Given テーマに、複数のレイアウトの仕様に共通の定義の YAML がある
        And Slidev のプロジェクトに、共通の定義の YAML は無い
        When エージェントが、共通の定義を参照する正しい YAML を、Slidev のプロジェクトに作成する
        And フックが、レイアウトの仕様の YAML を検証する
        Then エージェントに何も通知されない

    @component-integration @PV-MCP-FILE_VALIDATE-002-003
    Scenario: レイアウトの仕様のディレクトリの外の YAML を編集すると、エージェントに何も通知しない
        Given テーマが、レイアウトの仕様の YAML のディレクトリを 1 つ指定している
        When エージェントが、そのディレクトリの外に、レイアウトの仕様のスキーマに違反する YAML を作成する
        And フックが、レイアウトの仕様の YAML を検証する
        Then エージェントに何も通知されない

  @PV-MCP-FILE_VALIDATE-003
  Rule: file_validate は、検証を完了できないと、エラーにせず、参照の YAML を検証していないことと理由を返す

    @component-integration @PV-MCP-FILE_VALIDATE-003-001
    Scenario: テーマがインストールされていないと、YAML を検証していないことを通知し、Slidev のプロジェクトの同期を案内する
        Given Slidev のプロジェクトに、テーマがインストールされていない
        When エージェントが、Slidev のプロジェクトのレイアウトの仕様の YAML を編集する
        And フックが、レイアウトの仕様の YAML を検証する
        Then エラーは返らない
        And YAML を検証していないことが、エージェントに通知される
        And テーマがインストールされていないことが、理由として通知される
        And Slidev のプロジェクトの同期が、エージェントに案内される

  @PV-MCP-FILE_VALIDATE-004
  Rule: file_validate は、検証の結果を 3000 バイトまで返し、省略した違反の件数を知らせる

    @component-integration @PV-MCP-FILE_VALIDATE-004-001
    Scenario: 検証の結果が 3000 バイトを超えると、上限までの結果と、省略した違反の件数を通知する
        Given テーマに、スキーマの違反が 1 件ずつあるレイアウトの仕様の YAML が 99 個ある
        When エージェントが、スキーマの違反が 1 件ある 100 個目の YAML を作成する
        And フックが、レイアウトの仕様の YAML を検証する
        Then 3000 バイトに収まる行までの検証の結果が、エージェントに通知される
        And 通知の最後の行に、省略した違反の件数が記載される
        And 通知した違反と省略した違反の合計が、100 件になる
