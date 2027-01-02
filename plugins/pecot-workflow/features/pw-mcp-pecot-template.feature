Feature: 本文のテンプレート

  Issue・PR・コメントの本文の見出しと書き方を返すリソースです。エージェントが、本文を作成するときに使用します。

  @PW-MCP-PECOT_TEMPLATE-001
  Rule: pecot-workflow は、エージェントに本文のテンプレートを要求されると、見出し・読者・書き方・記入例を返す

    @component-integration @PW-MCP-PECOT_TEMPLATE-001-001
    Scenario: Task のテンプレートを要求されると、Goal と Acceptance の見出しと、読者・書き方・記入例を返す
      Given エージェントが、pecot-workflow に接続している
      When エージェントが、Task の Issue のテンプレートを要求する
      Then Goal と Acceptance の見出しが返る
      And 本文の読者、書き方、記入例が返る
