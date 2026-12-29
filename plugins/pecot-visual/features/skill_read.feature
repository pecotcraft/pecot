Feature: skill_read

  コネクタに同梱されたスキルのファイルを返すツールです。スキルを読み込めないクライアントで、エージェントが使用します。

  @req-skill_read-001
  Rule: skill_read は、指定された URI のファイルを MCP の Resources と同じ内容で返す。SKILL.md には、そのスキルのほかのファイルの URI も添える

    @component-integration
    Scenario: SKILL.md の URI を指定すると、手順と、そのスキルのほかのファイルの URI を返す
      Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
      When エージェントが `skill_read` を次の入力で呼び出す
        """
        {"uri": "skill://v-evidence/SKILL.md"}
        """
      Then 結果の `structuredContent` の `contents` が、同じ URI の `resources/read` の `contents` と一致する
      And 結果の `content` に、`uri` が `skill://v-evidence/references/evidence-spec.md` の `resource_link` がある

    @component-integration
    Scenario: SKILL.md が参照するファイルの URI を指定すると、そのファイルの内容を返す
      Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
      When エージェントが `skill_read` を次の入力で呼び出す
        """
        {"uri": "skill://v-evidence/references/evidence-spec.md"}
        """
      Then 結果の `structuredContent` の `contents` が、同じ URI の `resources/read` の `contents` と一致する

  @req-skill_read-002
  Rule: skill_read の説明は、すべてのスキルの URI と、スキルごとの用途を記載する

    @component-integration
    Scenario: ツールの一覧を取得すると、skill_read の説明に、すべてのスキルの URI と用途がある
      Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
      When クライアントが `tools/list` を呼び出す
        """
        {"method": "tools/list"}
        """
      Then `skill_read` の説明に、すべてのスキルの `SKILL.md` の URI と、`SKILL.md` の `description` の文がある

  @req-skill_read-003
  Rule: skill_read は、指定された URI のファイルが存在しないと、エラーを返し、存在するファイルの URI を案内する

    @component-integration
    Scenario: 存在しないファイルを指定すると、そのスキルのファイルの URI を案内する
      Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
      When エージェントが `skill_read` を次の入力で呼び出す
        """
        {"uri": "skill://v-evidence/references/none.md"}
        """
      Then 結果の `isError` が `true`、`kind` が `skill-resource-not-found` になる
      And 結果の `detail` に、すべてのスキルの `SKILL.md` の URI と、`skill://v-evidence/references/evidence-spec.md` がある

    @component-integration
    Scenario: スキルのディレクトリの外のファイルを指定すると、エラーを返す
      Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
      When エージェントが `skill_read` を次の入力で呼び出す
        """
        {"uri": "skill://v-evidence/../../package.json"}
        """
      Then 結果の `isError` が `true`、`kind` が `skill-resource-not-found` になる
      And 結果に `package.json` の内容は無い
