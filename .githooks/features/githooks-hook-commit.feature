Feature: コミットの検査

  @GITHOOKS-HOOK-COMMIT-001
  Rule: check-direct-commit は、main への変更を PR だけにするために、main のブランチでの commit を中止する。コミットメッセージが `chore(release)` で始まる、リリースのコミットは中止しない

    @system-integration @GITHOOKS-HOOK-COMMIT-001-001
    Scenario: main のブランチでリリースのコミットを作成すると、commit を中止しない
      Given 開発者が、main のブランチにいる
      And コミットメッセージが、`chore(release)` で始まっている
      When 開発者が commit する
      Then commit が作成される

  @GITHOOKS-HOOK-COMMIT-002
  Rule: gitlint は、コミットメッセージの 1 行目が `type: 説明` か `type(scope): 説明` の形式でない commit と、説明に日本語の文字を含まない commit を中止する。revert・リリース・Dependabot のコミットは、日本語の文字を含まなくても中止しない

    @system-integration @GITHOOKS-HOOK-COMMIT-002-001
    Scenario: コミットメッセージの説明が英語だけだと、commit を中止する
      Given コミットメッセージが、`feat: add export command` になっている
      When 開発者が commit する
      Then commit が中止される
      And 「コミットメッセージの説明部分に日本語を含めてください」が表示される

    @system-integration @GITHOOKS-HOOK-COMMIT-002-002
    Scenario: Dependabot のコミットメッセージの説明が英語だけだと、commit を中止しない
      Given コミットメッセージが、`build(deps): bump vitest from 4.0.0 to 4.0.1` になっている
      When 開発者が commit する
      Then commit が作成される

    @system-integration @GITHOOKS-HOOK-COMMIT-002-003
    Scenario: eslint を更新する Dependabot のコミットメッセージの説明が英語だけだと、commit を中止しない
      Given コミットメッセージが、`build(deps): bump eslint from 9.0.0 to 9.0.1` になっている
      When 開発者が commit する
      Then commit が中止される
