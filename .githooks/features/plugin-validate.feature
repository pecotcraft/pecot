Feature: plugin-validate

  @req-plugin-validate-001
  Rule: plugin-validate は、プラグインかマーケットプレイスの定義を変更する commit で定義を検証し、誤りを含む commit を中止する

    @system-integration @scenario-plugin-validate-001
    Scenario: すべてのプラグインとマーケットプレイスの定義が正しいと、commit を作成する
      Given すべてのプラグインとマーケットプレイスの定義が正しい
      When 開発者が、プラグインのスキルを変更して commit する
      Then commit が作成される
      And 検証の失敗が 1 件も表示されない

    @system-integration @scenario-plugin-validate-002
    Scenario: pecot-visual の SKILL.md の frontmatter が閉じていないと、pecot-visual の検証の結果だけを表示して commit を中止する
      Given pecot-visual の SKILL.md の frontmatter が閉じていない
      And ほかのプラグインとマーケットプレイスの定義は正しい
      When 開発者が、その SKILL.md を commit する
      Then commit が中止される
      And pecot-visual の検証の結果が表示される
      And pecot-workflow の検証の結果が表示されない

    @component-integration @scenario-plugin-validate-003
    Scenario: 開発者の環境に Claude Code が無いと、検証を省略せずに commit を中止する
      Given 開発者の環境に、定義の検証に使用する Claude Code が無い
      When 開発者が、プラグインのスキルを変更して commit する
      Then commit が中止される
      And Claude Code の不足が表示される

    @system @scenario-plugin-validate-004
    Scenario: pecot-workflow とマーケットプレイスの定義に誤りがあると、残りの対象も検証し、誤りのある 2 つの検証の結果だけを表示して commit を中止する
      Given pecot-workflow とマーケットプレイスの定義に、誤りがある
      And ほかの 3 つのプラグインの定義は正しい
      When 開発者が、プラグインのスキルを変更して commit する
      Then commit が中止される
      And 誤りのある 2 つの検証の結果だけが表示される
