Feature: session finish

  マージされた PR の Issue を閉じる action です。PR がマージされたときに、pecot-board-sync.yml が使用します。

  @PA-ACTION-SESSION_FINISH-001
  Rule: `session-finish` は、PR がマージされると、PR に紐づく同じリポジトリの Issue と、ブランチの名前の末尾の `/` の後の番号の Issue を閉じる

    @system @PA-ACTION-SESSION_FINISH-001-001
    Scenario: #12 のブランチから作成した `develop` への PR の本文に #14 を閉じるキーワードがあると、#12 と #14 を閉じる
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And リポジトリの既定のブランチが、`main` になっている
      And ブランチの名前の末尾が `/12` の、`develop` への PR がある
      And その PR の本文に、#14 を閉じるキーワードがある
      And Issue #12 と #14 が開いている
      When 利用者が、その PR をマージする
      Then #12 と #14 が、「完了」の理由で閉じる

    @system @PA-ACTION-SESSION_FINISH-001-002
    Scenario: 本文にキーワードが無くても、ブランチの名前の末尾が 12 の PR をマージすると、#12 を閉じる
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And ブランチの名前の末尾が `/12` の PR がある
      And その PR の本文に、Issue を閉じるキーワードは無い
      And Issue #12 が開いている
      When 利用者が、その PR をマージする
      Then #12 が「完了」の理由で閉じる

    @system @PA-ACTION-SESSION_FINISH-001-003
    Scenario: PR の Development の欄に別のリポジトリの Issue があると、同じリポジトリの Issue だけを閉じる
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And PR の Development の欄に、同じリポジトリの Issue #14 と、別のリポジトリの Issue #30 がある
      And 同じリポジトリの Issue #30 が開いている
      When 利用者が、その PR をマージする
      Then 同じリポジトリの #14 が閉じる
      And 同じリポジトリの #30 は、開いたまま残る

  @PA-ACTION-SESSION_FINISH-002
  Rule: `session-finish` は、もし PR がマージされていないなら、Issue を閉じずに、step を失敗にする

    @system @PA-ACTION-SESSION_FINISH-002-001
    Scenario: 開いている PR を指定すると、#12 を閉じずに、step は失敗する
      Given 本文に #12 を閉じるキーワードがある PR が、マージされずに開いている
      When 利用者のワークフローが、その PR を指定して `session-finish` を実行する
      Then Issue #12 は、開いたまま残る
      And `session-finish` の step は失敗する
      And PR がマージされていないことが、ログに出力される

  @PA-ACTION-SESSION_FINISH-003
  Rule: `session-finish` は、もし PR に紐づく Issue かブランチの名前の番号の Issue が Epic なら、その Epic を閉じない

    @system @PA-ACTION-SESSION_FINISH-003-001
    Scenario: PR の本文に Epic #3 と Issue #12 を閉じるキーワードがあると、#12 だけを閉じる
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And 本文に #3 と #12 を閉じるキーワードがある、`develop` への PR がある
      And #3 は、開いている Epic になっている
      And Issue #12 が開いている
      When 利用者が、その PR をマージする
      Then #12 が閉じる
      And Epic #3 は、開いたまま残る

    @system @PA-ACTION-SESSION_FINISH-003-002
    Scenario: ブランチ `docs/3` の PR をマージしても、Epic #3 は開いたまま残る
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And ブランチの名前が `docs/3` の PR がある
      And #3 は、開いている Epic になっている
      When 利用者が、その PR をマージする
      Then Epic #3 は、開いたまま残る

  @PA-ACTION-SESSION_FINISH-004
  Rule: `session-finish` は、もし PR に紐づく Issue かブランチの名前の番号の Issue がすでに閉じているなら、Issue の状態と、閉じた理由を変更しない

    @system @PA-ACTION-SESSION_FINISH-004-001
    Scenario: 「対応しない」の理由で閉じた #12 は、PR をマージしても、理由が「対応しない」のまま残る
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And 本文に #12 を閉じるキーワードがある、`develop` への PR がある
      And #12 は、「対応しない」の理由で閉じている
      When 利用者が、その PR をマージする
      Then #12 の閉じた理由は、「対応しない」のまま残る
      And `session-finish` の step は成功する

    @system @PA-ACTION-SESSION_FINISH-004-002
    Scenario: session-finish が #12 を読み取った後に GitHub が #12 を閉じると、#12 がすでに閉じていることを出力し、step は成功する
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And 本文に #12 を閉じるキーワードがある、既定のブランチへの PR がある
      And GitHub が、`session-finish` の #12 の読み取りの後に、#12 を閉じる
      When 利用者が、その PR をマージする
      Then ログに、#12 がすでに閉じていることが出力される
      And `session-finish` の step は成功する

  @PA-ACTION-SESSION_FINISH-005
  Rule: `session-finish` は、もし本文のキーワードかブランチの名前の番号が PR の番号なら、その PR を閉じない

    @system @PA-ACTION-SESSION_FINISH-005-001
    Scenario: ブランチ `fix/30` の PR をマージしても、番号が 30 の PR は開いたまま残る
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And ブランチの名前が `fix/30` の PR がある
      And 番号が 30 の別の PR が、開いている
      When 利用者が、ブランチ `fix/30` の PR をマージする
      Then 番号が 30 の PR は、開いたまま残る
      And ログに、Issue #30 は存在しないと出力される

    @system-integration @github @sandbox-exclusive @sandbox-main-pecot-board-sync @PA-ACTION-SESSION_FINISH-005-002
    Scenario: 開いている PR の番号で終わるブランチの PR をマージすると、Issue が無いことを出力し、番号の PR は開いたまま残る
      Given 利用者のリポに、ボードの同期のワークフローがある
      And GitHub App の設定が登録されている
      And 番号で指定される PR が、開いている
      And ブランチの名前の末尾が、その番号の PR がある
      When 利用者が、その PR をマージする
      Then PR の Issue を閉じる処理は成功する
      And PR の Issue を閉じる処理のログに、その番号の Issue は存在しないと出力される
      And 番号で指定された PR は、開いたまま残る

  @PA-ACTION-SESSION_FINISH-006
  Rule: `session-finish` は、もし本文のキーワードかブランチの名前の番号の Issue が無いなら、step を失敗とせずに、Issue が無いことをログに出力する

    @system @PA-ACTION-SESSION_FINISH-006-001
    Scenario: ブランチ `release/2026` の PR をマージすると、#2026 が無いことを出力し、step は成功する
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And ブランチの名前が `release/2026` の PR がある
      And リポジトリに、番号が 2026 の Issue と PR は無い
      When 利用者が、その PR をマージする
      Then ログに、Issue #2026 は存在しないと出力される
      And `session-finish` の step は成功する

    @system @PA-ACTION-SESSION_FINISH-006-002
    Scenario: 本文に、存在しない #999 を閉じるキーワードがあると、#999 が無いことを出力し、step は成功する
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And 本文に #999 を閉じるキーワードがある、`develop` への PR がある
      And リポジトリに、番号が 999 の Issue と PR は無い
      When 利用者が、その PR をマージする
      Then ログに、Issue #999 は存在しないと出力される
      And `session-finish` の step は成功する

    @system-integration @github @sandbox-exclusive @sandbox-main-pecot-board-sync @PA-ACTION-SESSION_FINISH-006-003
    Scenario: Issue と PR に無い番号で終わるブランチの PR をマージすると、Issue が無いことを出力し、処理は成功する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And GitHub App の設定が登録されている
      And ブランチの名前の末尾が、リポジトリの Issue と PR に無い番号の PR がある
      When 利用者が、その PR をマージする
      Then PR の Issue を閉じる処理は成功する
      And PR の Issue を閉じる処理のログに、その番号の Issue は存在しないと出力される

  @PA-ACTION-SESSION_FINISH-007
  Rule: `session-finish` は、もし GitHub のエラーで PR を読み取れないなら、Issue を閉じずに、step を失敗にする

    @system @PA-ACTION-SESSION_FINISH-007-001
    Scenario: GitHub の障害で PR を読み取れないと、#12 を閉じずに、step は失敗する
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And 本文に #12 を閉じるキーワードがある、`develop` への PR がある
      And Issue #12 が開いている
      And GitHub が、障害のため PR の内容を返さない
      When 利用者が、その PR をマージする
      Then Issue #12 は、開いたまま残る
      And `session-finish` の step は失敗する

  @PA-ACTION-SESSION_FINISH-008
  Rule: `session-finish` は、もし GitHub がレート制限以外のエラーで一部の Issue の読み取りかクローズを拒否したなら、残りの Issue を閉じる

    @system @PA-ACTION-SESSION_FINISH-008-001
    Scenario: GitHub が #12 を閉じる要求を拒否しても、#14 を閉じる
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And 本文に #12 と #14 を閉じるキーワードがある、`develop` への PR がある
      And Issue #12 と #14 が開いている
      And GitHub が、#12 を閉じる要求を「Resource not accessible by integration」のエラーで拒否する
      When 利用者が、その PR をマージする
      Then #14 が閉じる

  @PA-ACTION-SESSION_FINISH-009
  Rule: `session-finish` は、もし GitHub のエラーで閉じられない Issue があるなら、step を失敗にする

    @system @PA-ACTION-SESSION_FINISH-009-001
    Scenario: GitHub が #12 を閉じる要求を拒否すると、step は失敗する
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And 本文に #12 を閉じるキーワードがある、`develop` への PR がある
      And Issue #12 が開いている
      And GitHub が、#12 を閉じる要求を「Resource not accessible by integration」のエラーで拒否する
      When 利用者が、その PR をマージする
      Then `session-finish` の step は失敗する

    @system @PA-ACTION-SESSION_FINISH-009-002
    Scenario: GitHub の障害で #12 を読み取れないと、#12 を閉じずに、step は失敗する
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And 本文に #12 を閉じるキーワードがある、`develop` への PR がある
      And Issue #12 が開いている
      And GitHub が、障害のため #12 の内容を返さない
      When 利用者が、その PR をマージする
      Then Issue #12 は、開いたまま残る
      And `session-finish` の step は失敗する

  @PA-ACTION-SESSION_FINISH-010
  Rule: `session-finish` は、PR の Issue ごとの結果と、閉じなかった理由をログに出力する

    @system @PA-ACTION-SESSION_FINISH-010-001
    Scenario: #12 を閉じ、Epic #3 と閉じている #14 を閉じないと、3 件の結果を出力する
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And 本文に #3・#12・#14 を閉じるキーワードがある、`develop` への PR がある
      And #3 は、開いている Epic になっている
      And Issue #12 が開いている
      And Issue #14 は、すでに閉じている
      When 利用者が、その PR をマージする
      Then ログに、#12 を閉じたことが出力される
      And ログに、#3 を Epic のため閉じなかったことが出力される
      And ログに、#14 がすでに閉じていることが出力される

    @system @PA-ACTION-SESSION_FINISH-010-002
    Scenario: GitHub が #12 を閉じる要求を拒否すると、GitHub のエラーの内容を出力する
      Given 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And 本文に #12 を閉じるキーワードがある、`develop` への PR がある
      And Issue #12 が開いている
      And GitHub が、#12 を閉じる要求を「Resource not accessible by integration」のエラーで拒否する
      When 利用者が、その PR をマージする
      Then ログに、#12 を閉じられなかったことと、「Resource not accessible by integration」が出力される

  @PA-ACTION-SESSION_FINISH-011
  Rule: `session-finish` は、ボードの設定が無いリポジトリでも、PR の Issue を閉じる

    @system @PA-ACTION-SESSION_FINISH-011-001
    Scenario: ボードの設定が無いリポジトリでも、PR をマージすると #12 を閉じる
      Given リポジトリに、ボードの設定が無い
      And 利用者のワークフローは、PR がマージされると `session-finish` を実行する
      And 本文に #12 を閉じるキーワードがある、`develop` への PR がある
      And Issue #12 が開いている
      When 利用者が、その PR をマージする
      Then #12 が閉じる
      And `session-finish` の step は成功する
