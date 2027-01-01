Feature: ワークフローの共通ルール

  @CI-WORKFLOW-COMMON-001
  Rule: このリポジトリのどのワークフローも、もし GitHub がレート制限エラーを返したなら、同じ job から GitHub の API に残りの要求を送信しない

    @system @CI-WORKFLOW-COMMON-001-001
    Scenario: GitHub が Dependabot alert の取得に「API rate limit exceeded」のエラーを返すと、リリースのワークフローは、App のトークンを失効させずに失敗する
      Given GitHub が、Dependabot alert の一覧の取得を「API rate limit exceeded」のエラーで拒否する
      When 開発者が、リリースの計画の作成を開始する
      Then GitHub が、Dependabot alert の一覧の取得の要求の後に、ほかの要求を受信しない
      And ワークフローの実行は失敗する

    @system @CI-WORKFLOW-COMMON-001-002
    Scenario: GitHub が 1 つ目のテスト用のリポの削除に「You have exceeded a secondary rate limit」のエラーを返すと、2 つ目のリポの削除の要求を送信しない
      Given `pecotcraft` に、終了した実行が作成したテスト用のリポが 2 つある
      And GitHub が、1 つ目のリポの削除を「You have exceeded a secondary rate limit」のエラーで拒否する
      When GitHub が、システム統合テストのワークフローを開始する
      Then GitHub が、1 つ目のリポの削除の要求の後に、ほかの要求を受信しない
      And 2 つ目のリポは、`pecotcraft` に残る

  @CI-WORKFLOW-COMMON-002
  Rule: このリポジトリのどのワークフローも、もし GitHub が情報の取得に一時的なエラーを返したなら、同じ要求を最大 3 回再送する

    @system-integration @CI-WORKFLOW-COMMON-002-001
    Scenario: GitHub がシステム統合テストの結果の取得に 502 のエラーを 1 回返すと、取得の要求を再送し、リリースを続ける
      Given main のシステム統合テストの最新の結果が成功になっている
      And GitHub が、システム統合テストの結果の 1 回目の取得にだけ、502 のエラーを返す
      When 開発者が、リリースの本番を開始する
      Then リリースの前の確認が成功し、リリースの処理が開始される
