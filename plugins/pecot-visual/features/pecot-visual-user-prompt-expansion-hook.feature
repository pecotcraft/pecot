Feature: pecot-visual-user-prompt-expansion-hook

  @req-pecot-visual-user-prompt-expansion-hook-001
  Rule: UserPromptExpansion フックは、利用者に pecot-visual のスキルの実行を要求されると、`.pecotv` の下のドラフトを git の管理の対象から外す

    @system-integration @scenario-pecot-visual-user-prompt-expansion-hook-001
    Scenario: 短い名前の `/v-drawio` を実行すると、図のドラフトが `git status` に表示されない
        Given Git リポジトリに `.pecotv` のディレクトリが無い
        When 利用者が、短い名前の `/v-drawio` で、図の作成を依頼する
        Then v-drawio が作成した図のドラフトが、`git status` に表示されない

    @system-integration @scenario-pecot-visual-user-prompt-expansion-hook-002
    Scenario: 初めて v-drawio を実行すると、README.md と CHANGELOG.md を作成しない
        Given Git リポジトリに `.pecotv` のディレクトリが無い
        When 利用者が、v-drawio のスキルを実行する
        Then リポジトリのルートに `.pecotv/.gitignore` が作成される
        And `.pecotv` に、README.md と CHANGELOG.md は作成されない
