Feature: user-prompt-submit-hook

  @req-user-prompt-submit-hook-001
  Rule: UserPromptSubmit フックは、利用者に pecot-workflow のスキルの実行を要求されると、対象のリポジトリに `.pecot` を作成する

    @system-integration @scenario-user-prompt-submit-hook-001
    Scenario: 2 つのリポジトリがあるディレクトリで w-ready スキルを実行すると、両方のリポジトリに `.pecot` を作成し、親のディレクトリには作成しない
      Given Git リポジトリでないディレクトリ `/home/user` の直下に、リポジトリ `app` と `docs` がある
      And `app` と `docs` に、`.pecot` のディレクトリが無い
      When 利用者が、`/home/user` で w-ready スキルを実行する
      Then `app` と `docs` に、`.pecot/.gitignore` が作成される
      And `/home/user` に、`.pecot` のディレクトリが作成されない

    @system-integration @scenario-user-prompt-submit-hook-002
    Scenario: リポジトリで初めて w-ready スキルを実行すると、`README.md`・`CHANGELOG.md`・`hooks-config.json` を作成しない
      Given リポジトリに、`.pecot` のディレクトリが無い
      When 利用者が、w-ready スキルを実行する
      Then リポジトリに、`.pecot/.gitignore` が作成される
      And リポジトリに、`.pecot/README.md` が作成されない
      And リポジトリに、`.pecot/CHANGELOG.md` が作成されない
      And リポジトリに、`.pecot/config/hooks-config.json` が作成されない
