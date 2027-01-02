Feature: List remote-only commits

  `remoteOnlyChanges()`

  remote のブランチにだけあるコミットの一覧を取得する関数です。ツール `pr_restack` が、push で失われるコミットを確認するときに使用します。

  @WORKFLOW_CORE-LIBRARY-REMOTE_ONLY_CHANGES-001
  Rule: remote のブランチにだけあるコミットの一覧は、前後の行も含めて同じ変更のコミットが手元にあるものと、base のブランチのコミットを含まない

    @system-integration @WORKFLOW_CORE-LIBRARY-REMOTE_ONLY_CHANGES-001-001
    Scenario: GitHub が子ブランチを書き換えただけだと、一覧が空になる
      Given 親ブランチが、squash で main にマージされている
      And GitHub が、remote の子ブランチを main の上に書き換えている
      And ツールが、remote から fetch している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が空になる

    @system-integration @WORKFLOW_CORE-LIBRARY-REMOTE_ONLY_CHANGES-001-002
    Scenario: 書き換えられた remote の子ブランチにコミットが追加されていると、追加されたコミットだけを返す
      Given 親ブランチが、squash で main にマージされている
      And GitHub が、remote の子ブランチを main の上に書き換えている
      And remote の子ブランチに、レビューの提案を適用したコミットが追加されている
      And ツールが、remote から fetch している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が、レビューの提案を適用したコミットの 1 件になる

    @system-integration @WORKFLOW_CORE-LIBRARY-REMOTE_ONLY_CHANGES-001-003
    Scenario: 書き換えられていない remote の子ブランチにコミットが追加されていると、追加されたコミットだけを返す
      Given remote の子ブランチに、レビューの提案を適用したコミットが追加されている
      And remote の親ブランチにも、新しいコミットがある
      And ツールが、remote から fetch している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が、レビューの提案を適用したコミットの 1 件になる

    @system-integration @WORKFLOW_CORE-LIBRARY-REMOTE_ONLY_CHANGES-001-004
    Scenario: 親ブランチの修正が子ブランチの変更の近くの行にあると、スタックし直す前は、書き換えられたコミットを一覧に含む
      Given 子ブランチがファイルの 8 行目を、親ブランチの修正が同じファイルの 5 行目を変更している
      And 親ブランチが、squash で main にマージされている
      And GitHub が、remote の子ブランチを main の上に書き換えている
      And ツールが、remote から fetch している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が、GitHub が書き換えたコミットの 1 件になる

    @system-integration @WORKFLOW_CORE-LIBRARY-REMOTE_ONLY_CHANGES-001-005
    Scenario: 親ブランチの修正が子ブランチの変更の近くの行にあっても、スタックし直した後は一覧が空になる
      Given 子ブランチがファイルの 8 行目を、親ブランチの修正が同じファイルの 5 行目を変更している
      And 親ブランチが、squash で main にマージされている
      And GitHub が、remote の子ブランチを main の上に書き換えている
      And ツールが、remote から fetch している
      And 子ブランチを、remote の main にスタックし直している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が空になる
