Feature: スキルの提供

  @PV-MCP-SKILL_RESOURCES-001
  Rule: pecot-visual の MCP サーバは、すべてのスキルのファイルを、MCP の Resources と Skills Extension で提供する

    @component-integration @PV-MCP-SKILL_RESOURCES-001-001
    Scenario: Resources の一覧を取得すると、すべてのスキルの SKILL.md を返す
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        When クライアントが、MCP の Resources の一覧を取得する
        Then すべてのスキルの `SKILL.md` の URI・名前・説明・形式が返る

    @component-integration @PV-MCP-SKILL_RESOURCES-001-002
    Scenario: Skills Extension でスキルの一覧を取得すると、すべてのスキルと、そのファイルの URI を返す
        Given Skills Extension に対応したクライアントが、pecot-visual の MCP サーバだけを使用している
        When クライアントが、スキルの一覧を取得する
        Then すべてのスキルの URI・名前・説明が返る
        And スキルごとに、そのスキルのすべてのファイルの URI が返る

    @component-integration @PV-MCP-SKILL_RESOURCES-001-003
    Scenario: スキルのファイルの URI を指定すると、そのファイルの内容を返す
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        When クライアントが、スキルの一覧にあるすべての URI のファイルを読み込む
        Then どの URI の内容も、pecot-visual のスキルの同じファイルと一致する

  @PV-MCP-SKILL_RESOURCES-002
  Rule: スキルの重複を防ぐため、プラグインを導入した環境では、pecot-visual の MCP サーバはスキルを提供しない

    @system @PV-MCP-SKILL_RESOURCES-002-001
    Scenario: プラグインを導入した Claude Code では、MCP サーバがスキルを提供しない
        Given 利用者が、Claude Code に pecot-visual のプラグインを導入している
        When Claude Code が、プラグインの設定で起動した MCP サーバに接続する
        Then MCP サーバは、Resources と Skills Extension を提供しない
        And スキルを読み込むツールが、ツールの一覧に含まれない

  @PV-MCP-SKILL_RESOURCES-003
  Rule: pecot-visual の MCP サーバは、スキルを読み込めないと、起動せずに理由を標準エラー出力に表示する

    @system @PV-MCP-SKILL_RESOURCES-003-001
    Scenario: スキルのファイルが無いと、起動せずに理由を表示する
        Given インストールされた MCP サーバに、スキルのファイルが無い
        When クライアントが、MCP サーバを起動する
        Then MCP サーバが、起動せずに終了する
        And スキルを読み込めなかった理由が、標準エラー出力に表示される
