Feature: pecot-visual-user-prompt-expansion-hook

  @req-pecot-visual-user-prompt-expansion-hook-001
  Rule: UserPromptExpansion フックは、利用者に pecot-visual のスキルの実行を要求されると、`.pecotv` の下のドラフトを git の管理の対象から外す

    @system-integration
    Scenario: 短い名前の `/v-drawio` を実行すると、図のドラフトが `git status` に表示されない
      Given Git リポジトリに `.pecotv` のディレクトリが無い
      When 利用者が `/v-drawio Web サーバーと DB の構成図を作成して` を実行する
        """
        {"hook_event_name": "UserPromptExpansion", "expansion_type": "slash_command", "command_name": "pecot-v:v-drawio", "command_args": "Web サーバーと DB の構成図を作成して", "command_source": "plugin", "prompt": "/v-drawio Web サーバーと DB の構成図を作成して", "cwd": "<リポジトリ>"}
        """
      Then v-drawio が作成したドラフトの `.pecotv/work/drawio/web-db.drawio` が、`git status` に表示されない

    @system-integration
    Scenario: 初めて `/pecot-v:v-drawio` を実行すると、README.md と CHANGELOG.md を作成しない
      Given Git リポジトリに `.pecotv` のディレクトリが無い
      When 利用者が `/pecot-v:v-drawio` を実行する
        """
        {"hook_event_name": "UserPromptExpansion", "expansion_type": "slash_command", "command_name": "pecot-v:v-drawio", "command_args": "", "command_source": "plugin", "prompt": "/pecot-v:v-drawio", "cwd": "<リポジトリ>"}
        """
      Then `.pecotv/.gitignore` が作成される
      And `.pecotv/README.md` と `.pecotv/CHANGELOG.md` が作成されない
