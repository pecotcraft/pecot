Feature: pecot-rc

  @REPO-COMMAND-PECOT_RC-001
  Rule: pecot-rc.sh は、作業ツリーの pecot-w・pecot-t・pecot-v を読み込んだ Claude Code の remote-control を起動する。permission mode を指定しなければ、`auto` を指定する

    @system-integration @REPO-COMMAND-PECOT_RC-001-001
    Scenario: permission mode を指定せずにサブディレクトリから起動すると、作業ツリーのプラグインを読み込み、`auto` を指定する
      Given 開発者が、リポジトリのサブディレクトリにいる
      When 開発者が、作業ツリーのプラグインを読み込む Claude Code を起動する
      Then Claude Code の remote-control が起動する
      And permission mode に `auto` が指定される
      And 作業ツリーの pecot-w・pecot-t・pecot-v が読み込まれる
