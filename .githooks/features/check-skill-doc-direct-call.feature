Feature: check-skill-doc-direct-call

  @req-check-skill-doc-direct-call-001
  Rule: check-skill-doc-direct-call は、pecot-visual の SKILL.md に、次の表記があると、commit を中止する。Python のスクリプトを `python` で実行する表記と、`uv run` の表記。対象は、`plugins/pecot-visual/skills/` と `scripts/` のスクリプトにする

    @system-integration @scenario-check-skill-doc-direct-call-001
    Scenario: SKILL.md に `uv run` の表記を追加すると、commit を中止する
      Given 開発者が、pecot-visual の SKILL.md に `uv run` の表記を追加している
      When 開発者が commit する
      Then commit が中止される
      And 「SKILL.md に直叩き表記を検出」が表示される
      And 違反したファイルのパスと行の番号が表示される
