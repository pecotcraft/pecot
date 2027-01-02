Feature: pecot-visual-user-prompt-expansion-hook

  @PV-HOOK-USER_PROMPT_EXPANSION-001
  Rule: UserPromptExpansion フックは、利用者に pecot-visual のスキルの実行を要求されると、`.pecotv` の下のドラフトを git の管理の対象から外す

    @system-integration @PV-HOOK-USER_PROMPT_EXPANSION-001-001
    Scenario: 短い名前の `/v-drawio` を実行すると、図のドラフトが `git status` に表示されない
        Given Git リポジトリに `.pecotv` のディレクトリが無い
        When 利用者が、短い名前の `/v-drawio` で、図の作成を依頼する
        Then v-drawio が作成した図のドラフトが、`git status` に表示されない

    @system-integration @PV-HOOK-USER_PROMPT_EXPANSION-001-002
    Scenario: 初めて v-drawio を実行すると、README.md と CHANGELOG.md を作成しない
        Given Git リポジトリに `.pecotv` のディレクトリが無い
        When 利用者が、v-drawio のスキルを実行する
        Then リポジトリのルートに `.pecotv/.gitignore` が作成される
        And `.pecotv` に、README.md と CHANGELOG.md は作成されない

  @PV-HOOK-USER_PROMPT_EXPANSION-002
  Rule: UserPromptExpansion フックは、`.pecotv/.gitignore` を作成する対象のリポジトリを、Claude の作業ディレクトリ、セッションを開始したディレクトリの順序で決定する

    @system-integration @PV-HOOK-USER_PROMPT_EXPANSION-002-001
    Scenario: リポジトリのサブディレクトリでセッションを開始し、v-drawio を実行すると、リポジトリのルートに `.pecotv/.gitignore` を作成する
        Given 利用者が、リポジトリのサブディレクトリで Claude Code を起動した
        When 利用者が、v-drawio のスキルを実行する
        Then リポジトリのルートに `.pecotv/.gitignore` が作成される
        And Claude Code を起動したディレクトリに、`.pecotv` のディレクトリは作成されない

  @PV-HOOK-USER_PROMPT_EXPANSION-003
  Rule: UserPromptExpansion フックは、もし `.pecotv/.gitignore` の作成先を決定できないなら、セッションを開始したディレクトリの直下のすべてのリポジトリを対象にする

    @system-integration @PV-HOOK-USER_PROMPT_EXPANSION-003-001
    Scenario: 直下に 2 つのリポジトリがあるディレクトリで v-drawio を実行すると、両方のリポジトリに `.pecotv/.gitignore` を作成する
        Given 利用者が、直下に 2 つのリポジトリがあるディレクトリで Claude Code を起動した
        And そのディレクトリは、Git リポジトリではない
        When 利用者が、v-drawio のスキルを実行する
        Then 両方のリポジトリに `.pecotv/.gitignore` が作成される
        And Claude Code を起動したディレクトリに、`.pecotv` のディレクトリは作成されない

    @system-integration @PV-HOOK-USER_PROMPT_EXPANSION-003-002
    Scenario: 直下にも Git リポジトリが無いディレクトリで v-drawio を実行すると、`.pecotv/.gitignore` を作成しない
        Given 利用者が、直下に Git リポジトリが無いディレクトリで Claude Code を起動した
        And そのディレクトリは、Git リポジトリではない
        When 利用者が、v-drawio のスキルを実行する
        Then Claude Code を起動したディレクトリに、`.pecotv/.gitignore` は作成されない

  @PV-HOOK-USER_PROMPT_EXPANSION-004
  Rule: UserPromptExpansion フックは、git が `.pecotv/.gitignore` を追跡している間、内容を変更しない
