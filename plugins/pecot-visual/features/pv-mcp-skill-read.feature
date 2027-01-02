Feature: skill_read

  コネクタに同梱されたスキルのファイルを返すツールです。スキルを読み込めないクライアントで、エージェントが使用します。

  @PV-MCP-SKILL_READ-001
  Rule: skill_read は、指定された URI のファイルを MCP の Resources と同じ内容で返す。SKILL.md には、そのスキルのほかのファイルの URI も添える

    @component-integration @PV-MCP-SKILL_READ-001-001
    Scenario: SKILL.md の URI を指定すると、手順と、そのスキルのほかのファイルの URI を返す
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        When エージェントが、v-evidence のスキルの `SKILL.md` を読み込む
        Then 読み込んだ内容が、MCP の Resources の同じファイルの内容と一致する
        And スキルのほかのファイルの URI が返る

    @component-integration @PV-MCP-SKILL_READ-001-002
    Scenario: SKILL.md が参照するファイルの URI を指定すると、そのファイルの内容を返す
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        When エージェントが、v-evidence のスキルの `SKILL.md` が参照するファイルを読み込む
        Then 読み込んだ内容が、MCP の Resources の同じファイルの内容と一致する

  @PV-MCP-SKILL_READ-002
  Rule: skill_read の説明は、すべてのスキルの URI と、スキルごとの用途を記載する

    @component-integration @PV-MCP-SKILL_READ-002-001
    Scenario: ツールの一覧を取得すると、skill_read の説明に、すべてのスキルの URI と用途がある
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        When クライアントが、ツールの一覧を取得する
        Then skill_read の説明に、すべてのスキルの `SKILL.md` の URI が記載されている
        And skill_read の説明に、スキルごとの用途が記載されている

  @PV-MCP-SKILL_READ-003
  Rule: skill_read は、指定された URI のファイルが存在しないと、エラーを返し、存在するファイルの URI を案内する

    @component-integration @PV-MCP-SKILL_READ-003-001
    Scenario: 存在しないファイルを指定すると、そのスキルのファイルの URI を案内する
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        When エージェントが、v-evidence のスキルに無いファイルの読み込みを要求する
        Then スキルのファイルが無いことを伝えるエラーになる
        And すべてのスキルの `SKILL.md` の URI が案内される
        And 同じスキルにあるファイルの URI が案内される

    @component-integration @PV-MCP-SKILL_READ-003-002
    Scenario: スキルのディレクトリの外のファイルを指定すると、エラーを返す
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        When エージェントが、スキルのディレクトリの外にあるファイルの読み込みを要求する
        Then スキルのファイルが無いことを伝えるエラーになる
        And 指定したファイルの内容は返らない
