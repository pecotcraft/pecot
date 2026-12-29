Feature: user-prompt-submit-hook

  @req-user-prompt-submit-hook-001
  Rule: UserPromptSubmit フックは、利用者に pecot-workflow のスキルの実行を要求されると、対象のリポジトリに `.pecot` を作成する

    @system-integration
    Scenario: 2 つのリポジトリをつないだスレッドで w-ready を実行すると、両方のリポジトリに作成し、親のディレクトリには作成しない
      Given ディレクトリ `/home/user` は Git リポジトリでなく、直下にリポジトリ `app` と `docs` がある
      Given どちらのリポジトリにも `.pecot` のディレクトリが無い
      When 利用者が `/home/user` で開始したスレッドで `/pecot-w:w-ready` を実行する
        """
        {"hook_event_name": "UserPromptSubmit", "prompt": "/pecot-w:w-ready", "cwd": "/home/user"}
        """
      Then `app` と `docs` に、`.pecot/.gitignore` が作成される
      Then `/home/user` に `.pecot` のディレクトリが作成されない

    @system-integration
    Scenario: 初めて w-ready を実行すると、README.md と CHANGELOG.md と hooks-config.json を作成しない
      Given Git リポジトリに `.pecot` のディレクトリが無い
      When 利用者が `/pecot-w:w-ready` を実行する
        """
        {"hook_event_name": "UserPromptSubmit", "prompt": "/pecot-w:w-ready", "cwd": "<リポジトリ>"}
        """
      Then `.pecot/.gitignore` が作成される
      Then `.pecot/README.md` と `.pecot/CHANGELOG.md` が作成されない
      Then `.pecot/config/hooks-config.json` が作成されない
