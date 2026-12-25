Feature: plugin-validate

  @req-plugin-validate-001
  Rule: plugin-validate は、プラグインかマーケットプレイスの定義を変更する commit で定義を検証し、誤りを含む commit を中止する

    @system-integration
    Scenario: すべての対象が検証にパスすると、commit を中止しない
      Given すべてのプラグインとマーケットプレイスの定義が、どれも正しい
      When 開発者が、プラグインの `SKILL.md` を変更して commit する
        """
        .githooks/pre-commit/plugin-validate.sh
        """
      Then plugin-validate が、すべてのプラグインとマーケットプレイスの定義を `claude plugin validate --strict` で検証する
      And plugin-validate が終了コード 0 で終了する

    @system-integration
    Scenario: 1 つのプラグインの SKILL.md の frontmatter が閉じていないと、そのプラグインの検証の結果だけを表示して commit を中止する
      Given `plugins/pecot-visual` の `SKILL.md` の frontmatter が閉じていない
      And ほかのプラグインとマーケットプレイスの定義は正しい
      When 開発者が、その `SKILL.md` を commit する
        """
        .githooks/pre-commit/plugin-validate.sh
        """
      Then plugin-validate が 0 以外の終了コードで終了する
      And `plugins/pecot-visual` の検証の結果が表示され、`plugins/pecot-workflow` の検証の結果は表示されない

    @component-integration
    Scenario: claude コマンドが PATH に無いと、検証を省略せずに commit を中止する
      Given `claude` コマンドが PATH に無い
      When 開発者が、プラグインの `SKILL.md` を変更して commit する
        """
        .githooks/pre-commit/plugin-validate.sh
        """
      Then plugin-validate が 0 以外の終了コードで終了する
      And `claude` コマンドの無いことが表示される
