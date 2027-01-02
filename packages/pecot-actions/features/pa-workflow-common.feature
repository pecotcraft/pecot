Feature: ワークフローの共通ルール

  @PA-WORKFLOW-COMMON-001
  Rule: 利用者は、GitHub App を 1 つだけ作成する。`pecot-github-ops.yml` と `pecot-board-sync.yml` は、同じ変数と secret を使用する。変数は `PECOT_WORKFLOW_APP_CLIENT_ID`、secret は `PECOT_WORKFLOW_APP_PRIVATE_KEY` とする

    @component @PA-WORKFLOW-COMMON-001-001
    Scenario: GitHub App の Client ID と秘密鍵だけが登録されているリポで PR をマージすると、PR の Issue を閉じる処理とボードの同期が実行される
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 変数 `PECOT_WORKFLOW_APP_CLIENT_ID` と secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけが登録されている
      When 利用者が、PR をマージする
      Then PR の Issue を閉じる処理が実行される
      And ボードの同期が実行される
      And ボードの同期は、変数 `PECOT_WORKFLOW_APP_CLIENT_ID` と secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` で、App のトークンを発行する

    @component-integration @sandbox-exclusive @PA-WORKFLOW-COMMON-001-002
    Scenario: GitHub App の Client ID と秘密鍵だけが登録されているリポで導入の設定を診断すると、secret と変数の名前の一覧を返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And 変数 `PECOT_WORKFLOW_APP_CLIENT_ID` と secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけが登録されている
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And secret の名前の一覧が、すべて返る
      And 変数の名前の一覧が、すべて返る
      And トークンは、診断の処理だけが発行する
      And 発行したトークンは、診断の後に失効する
      And ログと結果に、発行したトークンの値は出力されない

  @PA-WORKFLOW-COMMON-002
  Rule: モデルの認証の設定を使用するのは、Claude Code を実行する `pecot-review.yml` と `pecot-handoff.yml` だけで、2 つは同じ設定を使用する。pecot の action は、モデルを呼び出さない

    @component @PA-WORKFLOW-COMMON-002-001
    Scenario: Claude Code の OAuth トークンだけを登録して PR を作成すると、そのトークンでレビューが実行される
      Given 利用者のリポに、自動レビューのワークフローがある
      And Claude Code の OAuth トークンだけが登録されている
      When 利用者が、PR を作成する
      Then レビューは、登録された OAuth トークンだけで Claude Code を実行する

    @component @PA-WORKFLOW-COMMON-002-002
    Scenario: Claude Code の OAuth トークンだけを登録して PR をマージすると、引き継ぎも、そのトークンで実行される
      Given 利用者のリポに、引き継ぎのワークフローがある
      And Claude Code の OAuth トークンだけが登録されている
      When 利用者が、PR をマージする
      Then 引き継ぎは、登録された OAuth トークンだけで Claude Code を実行する

    @component @PA-WORKFLOW-COMMON-002-003
    Scenario: Claude Code の OAuth トークンを登録して導入の設定を診断しても、pecot の action は、そのトークンを受け取らない
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And Claude Code の OAuth トークンが登録されている
      When スキルが、導入の設定を診断する
      Then pecot の action は、Claude Code の OAuth トークンを受け取らない

    @component @PA-WORKFLOW-COMMON-002-004
    Scenario: Claude Code の OAuth トークンを登録して PR を作成しても、pecot の action は、そのトークンを受け取らない
      Given 利用者のリポに、自動レビューのワークフローがある
      And Claude Code の OAuth トークンだけが登録されている
      When 利用者が、PR を作成する
      Then pecot の action は、Claude Code の OAuth トークンを受け取らない

    @system @PA-WORKFLOW-COMMON-002-005
    Scenario: モデルの認証の設定が無いリポでも、Issue のブランチを作成できる
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、紐づくブランチの無い Issue がある
      And モデルの認証の設定が登録されていない
      When スキルが、Issue のブランチを作成する
      Then 操作の結果に、作成されたブランチの名前が入る

    @system @PA-WORKFLOW-COMMON-002-006
    Scenario: モデルの認証の設定が無いリポでも、ボードの同期は成功する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And モデルの認証の設定が登録されていない
      When 利用者が、ボードの同期を手動で開始する
      Then ボードの同期は成功する

  @PA-WORKFLOW-COMMON-003
  Rule: pecot-actions のワークフローは、もし GitHub App のトークンを使用する action がレート制限で停止したなら、トークンの失効を GitHub に要求しない

    @system @PA-WORKFLOW-COMMON-003-001
    Scenario: GitHub がボードの欄の取得に「API rate limit exceeded」のエラーを返すと、GitHub の操作のワークフローは、トークンを失効させずに失敗する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And GitHub が、ボードの欄の取得を「API rate limit exceeded」のエラーで拒否する
      When スキルが、ボードに欄を追加する
      Then GitHub が、欄の取得の要求の後に、ほかの要求を受信しない
      And ワークフローの実行は失敗する

    @system @PA-WORKFLOW-COMMON-003-002
    Scenario: GitHub がカードの一覧の取得に「API rate limit exceeded」のエラーを返すと、ボードの同期のワークフローは、トークンを失効させずに失敗する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And GitHub App の設定が登録されている
      And GitHub が、カードの一覧の取得を「API rate limit exceeded」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、カードの一覧の取得の要求の後に、ほかの要求を受信しない
      And ワークフローの実行は失敗する
