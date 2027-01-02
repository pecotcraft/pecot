Feature: 手元のブランチの読み取り

  @PW-MCP-LOCAL_BRANCH-001
  Rule: ブランチの先頭の SHA は、ブランチが存在しないと、エラーではなく「無い」になる

    @system-integration @PW-MCP-LOCAL_BRANCH-001-001
    Scenario: ブランチが存在すると、先頭の SHA を返す
      Given SHA を取得するブランチが存在する
      When ツールが、ブランチの先頭の SHA を取得する
      Then ブランチの先頭の SHA が返る

    @system-integration @PW-MCP-LOCAL_BRANCH-001-002
    Scenario: ブランチが存在しないと、「無い」を返す
      Given SHA を取得するブランチが存在しない
      When ツールが、ブランチの先頭の SHA を取得する
      Then 「無い」が返る

  @PW-MCP-LOCAL_BRANCH-002
  Rule: 2 つのブランチの共通の祖先は、共通のコミットが存在しないと、エラーではなく「無い」になる

    @system-integration @PW-MCP-LOCAL_BRANCH-002-001
    Scenario: 共通のコミットがあると、共通の祖先を返す
      Given 子ブランチが、main の先頭のコミットを含む
      When ツールが、子ブランチと main の共通の祖先を取得する
      Then main の先頭の SHA が返る

    @system-integration @PW-MCP-LOCAL_BRANCH-002-002
    Scenario: 共通のコミットが無いと、「無い」を返す
      Given 子ブランチと main に、共通のコミットが無い
      When ツールが、子ブランチと main の共通の祖先を取得する
      Then 「無い」が返る
