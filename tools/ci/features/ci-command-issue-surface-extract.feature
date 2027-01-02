Feature: issue-surface-extract

  @CI-COMMAND-ISSUE_SURFACE_EXTRACT-001
  Rule: `issue-surface-extract.ts` は、GitHub の公開するスキーマから、定期の確認で差が無いと判定される、GitHub の Issue の機能の一覧を作成する

    @system @CI-COMMAND-ISSUE_SURFACE_EXTRACT-001-001
    Scenario: GitHub のスキーマに項目が追加されると、作成した一覧に、その項目が含まれる
      Given GitHub のスキーマの Issue の作成の入力に、項目 `issueFieldValues` がある
      When 開発者が、GitHub の Issue の機能の一覧を作成する
      Then 一覧に、`issueFieldValues` の項目が含まれる
      And 作成した一覧のファイルと、項目の件数が表示される

    @system @CI-COMMAND-ISSUE_SURFACE_EXTRACT-001-002
    Scenario: スキーマが一覧の作成から変わっていないと、定期の確認で、差が無いと判定される
      Given 開発者が、今の GitHub のスキーマから一覧を作成した
      And GitHub のスキーマは、一覧の作成の後に変更されていない
      And 差を知らせる Issue のうち、開いているものは無い
      When 定期の確認が、GitHub のスキーマを一覧と比べる
      Then 差は無いと判定される
      And 差を知らせる Issue は作成されない

    @system @CI-COMMAND-ISSUE_SURFACE_EXTRACT-001-003
    Scenario: API のバージョンを指定しないと、pecot の action が使用するバージョンのスキーマから一覧を作成する
      Given pecot の action が使用する REST API のバージョンは、`2022-11-28` になっている
      When 開発者が、GitHub の Issue の機能の一覧を作成する
      Then 一覧の REST API のバージョンが、`2022-11-28` になる

    @system @CI-COMMAND-ISSUE_SURFACE_EXTRACT-001-004
    Scenario: スキーマを取得できないと、失敗し、一覧のファイルを変更しない
      Given GitHub のスキーマの取得先が、エラーを返す
      When 開発者が、GitHub の Issue の機能の一覧を作成する
      Then コマンドが失敗する
      And 一覧のファイルは変更されない

  @CI-COMMAND-ISSUE_SURFACE_EXTRACT-002
  Rule: `issue-surface-extract.ts` は、もし必須の引数が不足しているか、未定義の引数があるなら、ファイルを変更せずに終了コード 2 で終了する

    @system @CI-COMMAND-ISSUE_SURFACE_EXTRACT-002-001
    Scenario: GitHub の Issue の機能の一覧の作成で、必須の引数を指定しないと、ファイルを変更せずに終了コード 2 で終了する
      Given GitHub の Issue の機能の一覧がある
      When 開発者が、GitHub の Issue の機能の一覧の作成で、必須の引数を指定しない
      Then コマンドが終了コード 2 で終了する
      And GitHub の Issue の機能の一覧は変更されない

  @CI-COMMAND-ISSUE_SURFACE_EXTRACT-003
  Rule: `issue-surface-extract.ts` は、もし必須の引数が不足しているか、未定義の引数があるなら、使い方を表示する

    @system @CI-COMMAND-ISSUE_SURFACE_EXTRACT-003-001
    Scenario: GitHub の Issue の機能の一覧の作成で、必須の引数を指定しないと、使い方を表示する
      Given GitHub の Issue の機能の一覧がある
      When 開発者が、GitHub の Issue の機能の一覧の作成で、必須の引数を指定しない
      Then `error: usage: issue-surface-extract.ts --out <file> [--api-version <version>]` と表示される
