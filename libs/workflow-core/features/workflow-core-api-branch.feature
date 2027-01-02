Feature: ブランチの操作

  @WORKFLOW_CORE-API-BRANCH-001
  Rule: ブランチの先頭の SHA は、ブランチが存在しないと、エラーではなく「無い」になる

    @system-integration @WORKFLOW_CORE-API-BRANCH-001-001
    Scenario: ブランチが存在すると、先頭の SHA を返す
      Given SHA を取得するブランチが存在する
      When ツールが、ブランチの先頭の SHA を取得する
      Then ブランチの先頭の SHA が返る

    @system-integration @WORKFLOW_CORE-API-BRANCH-001-002
    Scenario: ブランチが存在しないと、「無い」を返す
      Given SHA を取得するブランチが存在しない
      When ツールが、ブランチの先頭の SHA を取得する
      Then 「無い」が返る

  @WORKFLOW_CORE-API-BRANCH-002
  Rule: 2 つのブランチの共通の祖先は、共通のコミットが存在しないと、エラーではなく「無い」になる

    @system-integration @WORKFLOW_CORE-API-BRANCH-002-001
    Scenario: 共通のコミットがあると、共通の祖先を返す
      Given 子ブランチが、main の先頭のコミットを含む
      When ツールが、子ブランチと main の共通の祖先を取得する
      Then main の先頭の SHA が返る

    @system-integration @WORKFLOW_CORE-API-BRANCH-002-002
    Scenario: 共通のコミットが無いと、「無い」を返す
      Given 子ブランチと main に、共通のコミットが無い
      When ツールが、子ブランチと main の共通の祖先を取得する
      Then 「無い」が返る

  @WORKFLOW_CORE-API-BRANCH-003
  Rule: remote のブランチの確認は、手元のブランチと作業ディレクトリのファイルを変更しない

    @system-integration @WORKFLOW_CORE-API-BRANCH-003-001
    Scenario: remote の親ブランチの先頭を確認しても、手元の追跡ブランチは移動しない
      Given remote の親ブランチに、手元に無いコミットが 1 件追加されている
      When ツールが、remote のブランチの先頭を確認する
      Then 追加されたコミットの SHA が返る
      And 手元の追跡ブランチの指すコミットが、確認の前と一致する

  @WORKFLOW_CORE-API-BRANCH-004
  Rule: remote のブランチとの比較は、もし git が内容の差のほかの理由で失敗したなら、「異なる」の結果を返さずに、エラーになる

    @system-integration @WORKFLOW_CORE-API-BRANCH-004-001
    Scenario: 比較する remote のブランチが存在しないと、異なると判定せず、エラーになる
      Given 比較する remote のブランチが存在しない
      When ツールが、子ブランチを、存在しない remote のブランチと比較する
      Then git の失敗を示すエラーになる

  @WORKFLOW_CORE-API-BRANCH-005
  Rule: 子ブランチを remote のブランチに一致させると、チェックアウトしているブランチを変更せずに、先頭が remote のブランチのコミットになる

    @system-integration @WORKFLOW_CORE-API-BRANCH-005-001
    Scenario: 先頭が異なる remote の子ブランチに一致させると、同じコミットになる
      Given 手元の子ブランチの先頭が、remote の子ブランチの先頭と異なる
      When ツールが、手元の子ブランチを remote の子ブランチに一致させる
      Then 手元の子ブランチの先頭が、remote の子ブランチと同じコミットになる
      And 作業ディレクトリのブランチが、子ブランチのままになる

  @WORKFLOW_CORE-API-BRANCH-006
  Rule: remote のブランチにだけあるコミットの一覧は、前後の行も含めて同じ変更のコミットが手元にあるものと、base のブランチのコミットを含まない

    @system-integration @WORKFLOW_CORE-API-BRANCH-006-001
    Scenario: GitHub が子ブランチを書き換えただけだと、一覧が空になる
      Given 親ブランチが、squash で main にマージされている
      And GitHub が、remote の子ブランチを main の上に書き換えている
      And ツールが、remote から fetch している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が空になる

    @system-integration @WORKFLOW_CORE-API-BRANCH-006-002
    Scenario: 書き換えられた remote の子ブランチにコミットが追加されていると、追加されたコミットだけを返す
      Given 親ブランチが、squash で main にマージされている
      And GitHub が、remote の子ブランチを main の上に書き換えている
      And remote の子ブランチに、レビューの提案を適用したコミットが追加されている
      And ツールが、remote から fetch している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が、レビューの提案を適用したコミットの 1 件になる

    @system-integration @WORKFLOW_CORE-API-BRANCH-006-003
    Scenario: 書き換えられていない remote の子ブランチにコミットが追加されていると、追加されたコミットだけを返す
      Given remote の子ブランチに、レビューの提案を適用したコミットが追加されている
      And remote の親ブランチにも、新しいコミットがある
      And ツールが、remote から fetch している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が、レビューの提案を適用したコミットの 1 件になる

    @system-integration @WORKFLOW_CORE-API-BRANCH-006-004
    Scenario: 親ブランチの修正が子ブランチの変更の近くの行にあると、スタックし直す前は、書き換えられたコミットを一覧に含む
      Given 子ブランチがファイルの 8 行目を、親ブランチの修正が同じファイルの 5 行目を変更している
      And 親ブランチが、squash で main にマージされている
      And GitHub が、remote の子ブランチを main の上に書き換えている
      And ツールが、remote から fetch している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が、GitHub が書き換えたコミットの 1 件になる

    @system-integration @WORKFLOW_CORE-API-BRANCH-006-005
    Scenario: 親ブランチの修正が子ブランチの変更の近くの行にあっても、スタックし直した後は一覧が空になる
      Given 子ブランチがファイルの 8 行目を、親ブランチの修正が同じファイルの 5 行目を変更している
      And 親ブランチが、squash で main にマージされている
      And GitHub が、remote の子ブランチを main の上に書き換えている
      And ツールが、remote から fetch している
      And 子ブランチを、remote の main にスタックし直している
      When ツールが、remote の子ブランチにだけあるコミットの一覧を取得する
      Then 一覧が空になる

  @WORKFLOW_CORE-API-BRANCH-007
  Rule: remote のブランチを置き換える push は、remote のブランチの先頭が、ツールが確認した commit のときだけ実行する。先頭が異なると、remote を変更せずに拒否を返す

    @system-integration @WORKFLOW_CORE-API-BRANCH-007-001
    Scenario: remote の子ブランチの先頭が、ツールが確認したコミットと一致すると、remote の子ブランチを置き換える
      Given 子ブランチをスタックし直している
      And remote の子ブランチの先頭が、ツールが確認したコミットと一致する
      When ツールが、子ブランチを push する
      Then push が成功する
      And remote の子ブランチの先頭が、手元の子ブランチと同じコミットになる

    @system-integration @WORKFLOW_CORE-API-BRANCH-007-002
    Scenario: remote の子ブランチの先頭が、ツールが確認したコミットと異なると、push を拒否する
      Given 子ブランチに、push していないコミットがある
      And remote の子ブランチの先頭が、ツールが確認したコミットと異なる
      When ツールが、子ブランチを push する
      Then push が拒否される
      And remote の子ブランチの先頭が、push の前と一致する

  @WORKFLOW_CORE-API-BRANCH-008
  Rule: remote のブランチの確認は、ブランチが無い場合と、remote に接続できない場合を区別する

    @system-integration @WORKFLOW_CORE-API-BRANCH-008-001
    Scenario: remote にブランチがあると、先頭の SHA を返す
      Given 先頭を確認するブランチが、remote にある
      When ツールが、remote のブランチの先頭を確認する
      Then remote に接続できたことと、先頭の SHA が返る

    @system-integration @WORKFLOW_CORE-API-BRANCH-008-002
    Scenario: remote にブランチが無いと、接続できたことだけを返す
      Given 先頭を確認するブランチが、remote に無い
      When ツールが、remote のブランチの先頭を確認する
      Then remote に接続できたことだけが返る

    @system-integration @WORKFLOW_CORE-API-BRANCH-008-003
    Scenario: remote に接続できないと、接続できないことを返す
      Given ツールが、remote に接続できない
      When ツールが、remote のブランチの先頭を確認する
      Then remote に接続できないことが返る

  @WORKFLOW_CORE-API-BRANCH-009
  Rule: remote からの fetch が失敗すると、git のエラーメッセージを返す

    @system-integration @WORKFLOW_CORE-API-BRANCH-009-001
    Scenario: 存在しない remote から fetch すると、remote の名前を含むエラーメッセージを返す
      Given fetch する remote が存在しない
      When ツールが、remote から fetch する
      Then fetch が失敗する
      And git のエラーメッセージに、remote の名前が含まれる
