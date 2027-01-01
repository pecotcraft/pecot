Feature: agent-cli-check

  @DEV_SKILLS-SKILL-AGENT_CLI_CHECK-001
  Rule: agent-cli-check は、開発者に試行を依頼する代わりに、エージェントが子の Claude Code を起動して、Claude Code の挙動を確認する

  @DEV_SKILLS-SKILL-AGENT_CLI_CHECK-002
  Rule: agent-cli-check が開発者に依頼するのは、人の資格情報が要る操作と、エージェントが読み取れない画面の確認だけにする

  @DEV_SKILLS-SKILL-AGENT_CLI_CHECK-003
  Rule: agent-cli-check は、スキルの発火とツールの呼び出しの順を、1 回の実行の結果では判定せず、`@eval` の Scenario で測定する

  @DEV_SKILLS-SKILL-AGENT_CLI_CHECK-004
  Rule: agent-cli-check は、確認の結果に、根拠にした Claude Code の公式の文書の URL と、子の Claude Code のバージョンを記載する
