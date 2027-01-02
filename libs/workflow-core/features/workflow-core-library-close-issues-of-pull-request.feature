Feature: Close merged Issues

  `closeIssuesOfPullRequest()`

  マージされた PR の Issue を閉じる関数です。session finish の action が、PR のマージの後に使用します。

  @WORKFLOW_CORE-LIBRARY-CLOSE_ISSUES_OF_PULL_REQUEST-001
  Rule: workflow-core は、マージされた PR のブランチの名前を `/` で区切った末尾に番号があると、その番号の Issue を閉じる

    @component-integration @WORKFLOW_CORE-LIBRARY-CLOSE_ISSUES_OF_PULL_REQUEST-001-001
    Scenario: マージされた PR のブランチの名前の末尾に番号があると、その番号の Issue を閉じる
      Given ブランチ feat/x/387 の PR が、開発ブランチにマージされている
      And PR に、閉じる Issue の記載も、紐づけた Issue も無い
      When action が、マージの後の Issue の処理を実行する
      Then Issue #387 だけが閉じる

    @component-integration @WORKFLOW_CORE-LIBRARY-CLOSE_ISSUES_OF_PULL_REQUEST-001-002
    Scenario: マージされた PR のブランチの名前が feat/387-x だと、どの Issue も閉じない
      Given ブランチ feat/387-x の PR が、開発ブランチにマージされている
      And PR に、閉じる Issue の記載も、紐づけた Issue も無い
      When action が、マージの後の Issue の処理を実行する
      Then どの Issue も閉じない
