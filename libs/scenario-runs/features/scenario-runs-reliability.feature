Feature: 信頼性

  @req-scenario-runs-reliability-001
  Rule: シナリオの step の GitHub への要求に、GitHub が一時的なエラー（HTTP の 500 番台）を返したときは、待ってから 2 回まで呼び直す。3 回続くか、ほかのエラーのときは、シナリオを失敗にする

    @component-integration
    Scenario: GitHub が 502 を 1 回返しても、呼び直してシナリオを続ける
      Given GitHub が、PR の作成に、1 回目は 502 を、2 回目は成功を返す
      When 開発者が次のコマンドで、テスト環境に書き込むシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then PR の作成は 2 回呼び出され、step は成功する

    @component-integration
    Scenario: GitHub が 502 を 3 回続けて返すと、3 回呼び出して失敗する
      Given GitHub が、PR の作成に、3 回続けて 502 を返す
      When 開発者が次のコマンドで、テスト環境に書き込むシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then PR の作成は 3 回呼び出され、step は失敗する

    @component-integration
    Scenario: GitHub が 404 を返すと、呼び直さずに失敗する
      Given GitHub が、PR の作成に 404 を返す
      When 開発者が次のコマンドで、テスト環境に書き込むシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then PR の作成は 1 回だけ呼び出され、step は失敗する
