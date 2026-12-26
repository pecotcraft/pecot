Feature: pecot-rc

  @req-pecot-rc-001
  Rule: pecot-rc.sh は、作業ツリーの pecot-w・pecot-t・pecot-v を読み込んだ Claude Code の remote-control を起動する。permission mode を指定しなければ、`auto` を指定する

    @system-integration
    Scenario: サブディレクトリから実行しても、作業ツリーのプラグインを読み込む
      Given 開発者が、リポジトリの `plugins/` のディレクトリにいる
      When 開発者が `../.devcontainer/pecot-rc.sh` を実行する
        """
        ../.devcontainer/pecot-rc.sh
        """
      Then Claude Code の remote-control が、`--permission-mode auto` を指定して起動される
      And 環境変数 `CLAUDE_CODE_PLUGIN_DIRS` に、作業ツリーの 3 つのプラグインのディレクトリが設定される
