Feature: gitlint

  @req-gitlint-001
  Rule: gitlint は、コミットメッセージの 1 行目が `type: 説明` か `type(scope): 説明` の形式でない commit と、説明に日本語の文字を含まない commit を中止する。revert・リリース・Dependabot のコミットは、日本語の文字を含まなくても中止しない

    @system-integration @scenario-gitlint-001
    Scenario: コミットメッセージの説明が英語だけだと、commit を中止する
      Given コミットメッセージが、`feat: add export command` になっている
      When 開発者が commit する
      Then commit が中止される
      And 「コミットメッセージの説明部分に日本語を含めてください」が表示される

    @system-integration @scenario-gitlint-002
    Scenario: Dependabot のコミットメッセージの説明が英語だけだと、commit を中止しない
      Given コミットメッセージが、`build(deps): bump vitest from 4.0.0 to 4.0.1` になっている
      When 開発者が commit する
      Then commit が作成される
