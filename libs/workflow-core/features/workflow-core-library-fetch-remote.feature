Feature: Fetch remote

  `fetchRemote()`

  remote から fetch する関数です。ツール `pr_restack` が、スタックし直す前に使用します。

  @WORKFLOW_CORE-LIBRARY-FETCH_REMOTE-001
  Rule: remote からの fetch が失敗すると、git のエラーメッセージを返す

    @system-integration @WORKFLOW_CORE-LIBRARY-FETCH_REMOTE-001-001
    Scenario: 存在しない remote から fetch すると、remote の名前を含むエラーメッセージを返す
      Given fetch する remote が存在しない
      When ツールが、remote から fetch する
      Then fetch が失敗する
      And git のエラーメッセージに、remote の名前が含まれる
