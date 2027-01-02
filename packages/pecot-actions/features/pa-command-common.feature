Feature: コマンドの共通ルール

  @PA-COMMAND-COMMON-001
  Rule: pecot-actions の開発者向けのコマンドは、もし 1 つ目の引数が未定義か、必須の引数が不足しているなら、ファイルを変更せずに終了コード 2 で終了する

    @system @PA-COMMAND-COMMON-001-001
    Scenario: ワークフローの写しの更新で、定義の無い引数を指定すると、ファイルを変更せずに終了コード 2 で終了する
      Given 利用者に配布する写しが、元のワークフローと異なっている
      When 開発者が、ワークフローの写しの更新で、定義の無い引数を指定する
      Then コマンドが終了コード 2 で終了する
      And 写しは変更されない

    @system @PA-COMMAND-COMMON-001-002
    Scenario: GitHub の Issue の機能の一覧の作成で、必須の引数を指定しないと、ファイルを変更せずに終了コード 2 で終了する
      Given GitHub の Issue の機能の一覧がある
      When 開発者が、GitHub の Issue の機能の一覧の作成で、必須の引数を指定しない
      Then コマンドが終了コード 2 で終了する
      And GitHub の Issue の機能の一覧は変更されない

    @system @PA-COMMAND-COMMON-001-003
    Scenario: インタフェース定義書の作成で、必須の引数を指定しないと、ファイルを変更せずに終了コード 2 で終了する
      Given インタフェース定義書がある
      When 開発者が、インタフェース定義書の作成で、必須の引数を指定しない
      Then コマンドが終了コード 2 で終了する
      And インタフェース定義書は変更されない

    @system @PA-COMMAND-COMMON-001-004
    Scenario: action のバージョンの反映で、定義の無い引数を指定すると、ファイルを変更せずに終了コード 2 で終了する
      Given Dependabot が、リポの開発用のワークフローの `actions/checkout` を v7.0.2 に更新した
      When 開発者が、action のバージョンの反映で、定義の無い引数を指定する
      Then コマンドが終了コード 2 で終了する
      And 利用者に配布するワークフローは変更されない

  @PA-COMMAND-COMMON-002
  Rule: pecot-actions の開発者向けのコマンドは、もし 1 つ目の引数が未定義か、必須の引数が不足しているなら、使い方を表示する

    @system @PA-COMMAND-COMMON-002-001
    Scenario: ワークフローの写しの更新で、定義の無い引数を指定すると、使い方を表示する
      Given 利用者に配布する写しが、元のワークフローと異なっている
      When 開発者が、ワークフローの写しの更新で、定義の無い引数を指定する
      Then `error: usage: pnpm run sync-templates --check | --write` と表示される

    @system @PA-COMMAND-COMMON-002-002
    Scenario: GitHub の Issue の機能の一覧の作成で、必須の引数を指定しないと、使い方を表示する
      Given GitHub の Issue の機能の一覧がある
      When 開発者が、GitHub の Issue の機能の一覧の作成で、必須の引数を指定しない
      Then `error: usage: issue-surface-extract.ts --out <file> [--api-version <version>]` と表示される

    @system @PA-COMMAND-COMMON-002-003
    Scenario: インタフェース定義書の作成で、必須の引数を指定しないと、使い方を表示する
      Given インタフェース定義書がある
      When 開発者が、インタフェース定義書の作成で、必須の引数を指定しない
      Then `error: usage: export-interface.ts --check | --write` と表示される

    @system @PA-COMMAND-COMMON-002-004
    Scenario: action のバージョンの反映で、定義の無い引数を指定すると、使い方を表示する
      Given Dependabot が、リポの開発用のワークフローの `actions/checkout` を v7.0.2 に更新した
      When 開発者が、action のバージョンの反映で、定義の無い引数を指定する
      Then `error: usage: pnpm run sync-template-pins --write` と表示される
