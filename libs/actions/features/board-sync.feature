Feature: board sync

  Issue と PR の状態を、ボードに反映する action です。Issue か PR の状態が変わったときに、pecot-board-sync.yml が使用します。

  @req-board-sync-001
  Rule: board-sync は、もしブランチと PR の無い Issue に着手できないなら、その Issue を Blocked の列に移動する

    @system @scenario-board-sync-003
    Scenario: Ready の Issue に、着手されていない前提が追加されると、Blocked に移動する
      Given ボードの Ready の列に、Issue #1 がある
      And #1 の前提に、#9 が追加された
      And #9 は、着手されていない
      And #1 に、ブランチと PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then #1 が Blocked の列に移動する

    @system @scenario-board-sync-005
    Scenario: 2 つの Issue が互いを前提にしていると、どちらも Blocked に移動する
      Given ボードの Ready の列に、Issue #1 と #2 がある
      And #1 と #2 は、互いを前提としている
      When 利用者が、ボードの同期を手動で開始する
      Then #1 と #2 が Blocked の列に移動する

    @system @scenario-board-sync-046
    Scenario: 前提の Issue の PR が `feat/4` へマージされ、`feat/4` が `main` へマージされていないと、その Issue を待つ Issue が Blocked に移動する
      Given ボードの Ready の列に、Issue #1 がある
      And #1 は、#5 を前提としている
      And #5 は閉じられていて、その PR が `feat/4` へマージされている
      And `feat/4` は、開発ブランチの `main` へマージされていない
      And #1 に、ブランチと PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then #1 が Blocked の列に移動する

  @req-board-sync-019
  Rule: board-sync は、ブランチと PR の無い Issue に着手できる状態の間、その Issue を Ready の列に移動する

    @system @scenario-board-sync-001
    Scenario: 前提の Issue が、マージされた PR で閉じられると、その Issue を待つ Issue が Ready に移動する
      Given ボードの Blocked の列に、Issue #4 がある
      And #4 は、#9 を前提としている
      And #9 は、マージされた PR で閉じられている
      And #4 に、ブランチと PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then #4 が Ready の列に移動する

    @system @scenario-board-sync-002
    Scenario: 前提の Issue の PR がレビュー中になると、その Issue を待つ Issue が Ready に移動する
      Given ボードの Blocked の列に、Issue #4 がある
      And #4 は、#9 を前提としている
      And #9 の PR が、レビュー中になっている
      And #4 に、ブランチと PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then #4 が Ready の列に移動する

    @system @scenario-board-sync-004
    Scenario: ブランチと PR の無い Issue が Active の列にあると、Ready に移動する
      Given ボードの Active の列に、前提・ブランチ・PR の無い Issue がある
      When 利用者が、ボードの同期を手動で開始する
      Then その Issue が、Ready の列に移動する

  @req-board-sync-002
  Rule: board-sync は、ブランチか PR がある Issue の列と Status を変更しない。その Issue が Ready・Active・In Review の列にあり、前提を待つ場合は、警告をログに出力する

    @system @scenario-board-sync-006
    Scenario: ブランチがある Active の Issue は、前提が完了していなくても、Active のまま残り、警告が出力される
      Given ボードの Active の列に、Issue #2 がある
      And #2 に、ブランチがある
      And #2 は、#9 を前提としている
      And #9 は、着手されていない
      When 利用者が、ボードの同期を手動で開始する
      Then #2 は、Active の列に残る
      And #2 の Status は変更されない
      And ログに `warning: #2 is in Active but blocked by #9` が出力される
      And ボードの同期は成功する

    @system @scenario-board-sync-007
    Scenario: ブランチがある Blocked の Issue は、前提が無くても、Blocked のまま残る
      Given ボードの Blocked の列に、前提の無い Issue がある
      And その Issue に、ブランチがある
      When 利用者が、ボードの同期を手動で開始する
      Then その Issue は、Blocked の列に残る

  @req-board-sync-003
  Rule: board-sync は、Backlog・Pending・Archived の列にあるカードと、PR・Epic・Tracker のカードの、列と Status を変更しない

    @system @scenario-board-sync-008
    Scenario: 前提の無い Issue でも、Pending の列にあると、Pending のまま残る
      Given ボードの Pending の列に、前提・ブランチ・PR の無い Issue がある
      When 利用者が、ボードの同期を手動で開始する
      Then その Issue は、Pending の列に残る

    @system @scenario-board-sync-009
    Scenario: Backlog の列の Issue は、前提が完了していなくても、Backlog のまま残る
      Given ボードの Backlog の列に、Issue #7 がある
      And #7 は、#9 を前提としている
      And #9 は、着手されていない
      When 利用者が、ボードの同期を手動で開始する
      Then #7 は、Backlog の列に残る

    @system @scenario-board-sync-010
    Scenario: Blocked の列にある PR・Epic・Tracker のカードは、Blocked のまま残る
      Given ボードの Blocked の列に、PR・Tracker・Epic のカードがある
      And Tracker と Epic に、前提・ブランチ・PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then 3 つのカードは、Blocked の列に残る

  @req-board-sync-020
  Rule: board-sync は、In Review の列の Issue が PR のマージで閉じられている間、その Issue の列を変更しない

    @system @scenario-board-sync-047
    Scenario: In Review の列の Issue が PR のマージで閉じられていると、In Review のまま残る
      Given ボードの In Review の列に、Issue がある
      And その Issue は、PR のマージで閉じられている
      When 利用者が、ボードの同期を手動で開始する
      Then その Issue は、In Review の列に残る

  @req-board-sync-004
  Rule: board-sync は、マージされずに閉じられた前提がある Issue の Status を Needs Attention にする。その前提が無くなると、Status を Todo に戻す

    @system @scenario-board-sync-011
    Scenario: 前提の Issue が PR 無しで閉じられると、その Issue を待つ Issue は Blocked に移動し、Status が Needs Attention になる
      Given ボードの Ready の列に、Issue #1 がある
      And #1 は、#5 を前提としている
      And #5 は、マージされた PR の無いまま閉じられている
      And #1 に、ブランチと PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then #1 が Blocked の列に移動する
      And #1 の Status が Needs Attention になる

    @system @scenario-board-sync-012
    Scenario: 前提の Issue がマージされた PR で閉じ直されると、Status が Todo に戻る
      Given ボードの Ready の列に、Issue #1 がある
      And #1 の Status は、Needs Attention になっている
      And #1 は、#5 を前提としている
      And #5 は、マージされた PR で閉じられている
      And #1 に、ブランチと PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then #1 の Status が Todo になる
      And #1 は、Ready の列に残る

    @system @scenario-board-sync-013
    Scenario: 閉じられた前提の Issue が開き直されると、Blocked のまま Status が Todo に戻る
      Given ボードの Blocked の列に、Issue #1 がある
      And #1 は、#5 を前提としている
      And #1 の Status は、Needs Attention になっている
      And #5 は、開き直された
      And #1 に、ブランチと PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then #1 の Status が Todo になる
      And #1 は、Blocked の列に残る

    @system-integration @github @sandbox-exclusive @sandbox-main-pecot-board-sync @scenario-board-sync-014
    Scenario: 前提の Issue が、マージされた PR で閉じられた後に同期すると、Ready の列にある Issue の Needs Attention が Todo に変わる
      Given 利用者のリポに、ボードの同期のワークフローがある
      And ボードに、前提の Issue と、それを待つ Blocked の Issue がある
      And 前提の Issue を閉じる PR がマージされた
      And 待っていた Issue が、Ready の列に移動した
      And 待っていた Issue の Status は、Needs Attention になっている
      When 利用者が、ボードの同期を手動で開始する
      Then ボードの同期は成功する
      And 待っていた Issue の Status が、Todo になる
      And 待っていた Issue は、Ready の列に残る

  @req-board-sync-005
  Rule: board-sync は、board-sync を起動したイベントに関係の無い Issue も、判定のとおりに変更する。列と Status が判定と一致している Issue は変更しない

    @system @scenario-board-sync-015
    Scenario: Issue を閉じると、その Issue を前提としない Issue も、判定のとおりの列に移動する
      Given ボードの Blocked の列に、Issue #4 がある
      And #4 に、前提・ブランチ・PR は無い
      And ボードの Active の列に、Issue #20 がある
      And #20 に、ブランチがある
      When 利用者が、#20 を閉じる
      Then #4 が Ready の列に移動する

    @system @scenario-board-sync-016
    Scenario: 続けて 2 回同期すると、2 回目はボードを変更しない
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And ボードの同期で、その Issue が Ready の列に移動した
      When 利用者が、ボードの同期を手動で開始する
      Then ボードのカードは変更されない
      And ボードの同期は成功する

  @req-board-sync-006
  Rule: board-sync は、列を移動した Issue ごとに、移動前の列・移動後の列・理由をログに出力する。Status を変更した Issue ごとに、変更後の Status を出力する

    @system @scenario-board-sync-017
    Scenario: Issue を Blocked に移動すると、移動の行に、完了していない前提の Issue が出力される
      Given ボードの Ready の列に、Issue #1 がある
      And #1 は、#9 を前提としている
      And #9 は、着手されていない
      And #1 に、ブランチと PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then ログに `moved: #1 Ready -> Blocked (blocked by #9 (not in review: #9 (not started)))` が出力される

    @system @scenario-board-sync-018
    Scenario: Status を変更すると、変更後の Status が出力される
      Given ボードの Ready の列に、Issue #1 がある
      And #1 は、#5 を前提としている
      And #5 は、マージされた PR の無いまま閉じられている
      And #1 に、ブランチと PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then ログに `moved: #1 Ready -> Blocked (blocked by #5 (closed without merge: #5))` が出力される
      And ログに `set: Status of #1 to Needs Attention` が出力される

    @system @scenario-board-sync-019
    Scenario: ボードに 2 つのリポの Issue があると、設定の 2 番目のリポの Issue は、`owner/repo#N` の形式で出力される
      Given プロジェクトの設定に、`acme/demo` と `acme/other` のリポが、この順に登録されている
      And ボードの Blocked の列に、`acme/other` の Issue #6 がある
      And #6 に、前提・ブランチ・PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then ログに `moved: acme/other#6 Blocked -> Ready (startable)` が出力される

  @req-board-sync-007
  Rule: board-sync は、もし GitHub がレート制限以外のエラーで一部のカードの変更を拒否したなら、残りのカードを変更する

    @system @scenario-board-sync-020
    Scenario: 1 件の Issue の移動を GitHub が拒否しても、ほかの Issue は移動し、ボードの同期は失敗する
      Given ボードの Ready の列に、Issue #1 がある
      And #1 は、着手されていない Issue を前提としている
      And ボードの Blocked の列に、Issue #4 がある
      And #4 に、前提・ブランチ・PR は無い
      And #1 に、ブランチと PR は無い
      And GitHub が、#1 のカードの変更を「Resource not accessible by integration」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then #4 が Ready の列に移動する
      And ログに、`warning: could not move #1:` から始まる行が出力される
      And ログに `error: could not write 1 Issue to the board` が出力される
      And ボードの同期は失敗する

    @system @scenario-board-sync-021
    Scenario: Archived のカードを 1 件削除できなくても、ほかのカードは削除し、ボードの同期は失敗する
      Given ボードの Archived の列に、カードが 22 件ある
      And GitHub が、削除の対象の 2 件のうち 1 件の削除を「Resource not accessible by integration」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then 1 件のカードが、ボードから削除される
      And ログに `error: could not delete 1 archived item from the board` が出力される
      And ボードの同期は失敗する

  @req-board-sync-008
  Rule: board-sync は、着手できるかを判定できない Issue を変更せず、判定できない理由を警告としてログに出力する

    @system @scenario-board-sync-022
    Scenario: 開発ブランチが設定されていないリポの Issue は、列が変更されず、理由が出力される
      Given プロジェクトの設定に、`acme/demo` の開発ブランチが無い
      And ボードの Ready の列に、`acme/demo` の Issue #1 がある
      And #1 は、#9 を前提としている
      And #9 は、着手されていない
      When 利用者が、ボードの同期を手動で開始する
      Then #1 は、Ready の列に残る
      And ログに `warning: could not judge #1: develop_branch is not set for acme/demo` が出力される
      And ボードの同期は成功する

  @req-board-sync-009
  Rule: board-sync は、Archived の列のカードを、カードの更新日時の新しい 20 件を除いて、ボードから削除する。Issue は削除しない

    @system @scenario-board-sync-023
    Scenario: Archived のカードが 22 件あると、カードの更新日時の古い 2 件をボードから削除する
      Given ボードの Archived の列に、カードが 22 件ある
      When 利用者が、ボードの同期を手動で開始する
      Then カードの更新日時の古い 2 件が、ボードから削除される
      And 削除されたカードの Issue は、リポに残る
      And ログに `deleted: 2 archived items` が出力される

    @system @scenario-board-sync-024
    Scenario: Archived のカードが 20 件だと、カードを削除しない
      Given ボードの Archived の列に、カードが 20 件ある
      When 利用者が、ボードの同期を手動で開始する
      Then Archived の列のカードは、20 件のまま残る

    @system-integration @github @sandbox-exclusive @sandbox-main-pecot-board-sync @scenario-board-sync-025
    Scenario: Archived の列に Issue のカードが 21 件あると、最初に Archived の列に移動したカードを削除し、Issue はリポに残る
      Given 利用者のリポに、ボードの同期のワークフローがある
      And ボードの Archived の列に、Issue のカードが 21 件ある
      When 利用者が、ボードの同期を手動で開始する
      Then ボードの同期は成功する
      And 最初に Archived の列に移動したカードが、ボードから削除される
      And 削除されたカードの Issue は、リポに残る

  @req-board-sync-010
  Rule: board-sync は、入力 `project` に名前を指定されたプロジェクトの設定のボードを同期する。指定が無い場合は、アクティブな設定のボードを同期する。アクティブな設定が無く、設定が 1 つだけの場合は、その設定のボードを同期する

    @system @scenario-board-sync-026
    Scenario: 設定が 2 つあるリポで `project` に名前を指定すると、その設定のボードを同期する
      Given 利用者のリポに、プロジェクトの設定 `first` と `second` がある
      And アクティブな設定は、`first` になっている
      And `second` のボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And 利用者のワークフローは、`project` に `second` を指定している
      When 利用者が、ボードの同期を手動で開始する
      Then `second` のボードの Issue が、Ready の列に移動する
      And `first` のボードは変更されない

    @system @scenario-board-sync-027
    Scenario: 設定が 2 つあるリポで `project` を指定しないと、アクティブな設定のボードだけを同期する
      Given 利用者のリポに、プロジェクトの設定 `first` と `second` がある
      And アクティブな設定は、`first` になっている
      And `first` と `second` のボードの Blocked の列に、前提・ブランチ・PR の無い Issue が 1 件ずつある
      When 利用者が、ボードの同期を手動で開始する
      Then `first` のボードの Issue が、Ready の列に移動する
      And `second` のボードは変更されない

    @system @scenario-board-sync-028
    Scenario: アクティブな設定が無くても、設定が 1 つだけなら、その設定のボードを同期する
      Given 利用者のリポに、プロジェクトの設定が 1 つだけある
      And アクティブな設定は無い
      And ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      When 利用者が、ボードの同期を手動で開始する
      Then その Issue が、Ready の列に移動する

  @req-board-sync-011
  Rule: board-sync は、入力として `token` と `project` だけを受け取る。ボードを変更せずに実行する入力は無い

    @system @scenario-board-sync-029
    Scenario: 利用者のワークフローが、ボードを変更しない実行を指定しても、ボードは変更される
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And 利用者のワークフローは、ボードを変更しない実行を指定している
      When 利用者が、ボードの同期を手動で開始する
      Then その Issue が、Ready の列に移動する

  @req-board-sync-012
  Rule: board-sync は、もし GitHub の一時的なエラーか接続の失敗で要求が失敗したなら、同じ要求を最大 3 回再送する

    @system @scenario-board-sync-030
    Scenario: GitHub がカードの変更の要求に「Something went wrong」のエラーを 1 回返すと、要求を再送し、カードを Ready の列に移動する
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの変更の 1 回目の要求にだけ、「Something went wrong while executing your query」のエラーを返す
      When 利用者が、ボードの同期を手動で開始する
      Then その Issue が、Ready の列に移動する
      And ボードの同期は成功する

    @system @scenario-board-sync-031
    Scenario: GitHub がカードの一覧の要求に 502 のエラーを 1 回返すと、一覧の要求を再送し、カードを Ready の列に移動する
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの一覧の 1 回目の要求にだけ、502 のエラーを返す
      When 利用者が、ボードの同期を手動で開始する
      Then その Issue が、Ready の列に移動する
      And ボードの同期は成功する

    @system @scenario-board-sync-032
    Scenario: GitHub がカードの変更の要求に応答せず、接続を 1 回切断すると、要求を再送し、カードを Ready の列に移動する
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの変更の 1 回目の要求にだけ応答せず、接続を切断する
      When 利用者が、ボードの同期を手動で開始する
      Then その Issue が、Ready の列に移動する
      And ボードの同期は成功する

    @system @scenario-board-sync-033
    Scenario: GitHub がカードの変更のすべての要求に「Something went wrong」のエラーを返すと、要求を 3 回再送し、エラーの内容を出力する
      Given ボードの Blocked の列に、Issue #4 がある
      And #4 に、前提・ブランチ・PR は無い
      And GitHub が、#4 のカードの変更を「Something went wrong while executing your query」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、カードの変更の要求を 4 回受信する
      And ログに、`warning: could not move #4:` から始まる行が出力される
      And その行に、「Something went wrong while executing your query」が含まれる
      And #4 は、Blocked の列に残る
      And ボードの同期は失敗する

  @req-board-sync-013
  Rule: board-sync は、もし Archived のカードの削除に失敗したなら、カードごとに Issue か PR の番号とエラーの内容をログに出力する

    @system @scenario-board-sync-034
    Scenario: GitHub が「Resource not accessible by integration」を返し、#101 のカードを削除できないと、#101 とエラーの内容を出力する
      Given ボードの Archived の列に、カードが 22 件ある
      And 22 件のうち、#100 と #101 のカードの更新日時が最も古い
      And GitHub が、#101 のカードの削除を「Resource not accessible by integration」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then ログに、`warning: could not delete the card of #101:` から始まる行が出力される
      And その行に、「Resource not accessible by integration」が含まれる

    @system @scenario-board-sync-035
    Scenario: 設定の 2 番目のリポの Issue のカードを削除できないと、番号を `acme/other#101` の形式で出力する
      Given プロジェクトの設定に、`acme/demo` と `acme/other` のリポが、この順に登録されている
      And ボードの Archived の列に、カードが 22 件ある
      And 22 件のうち、`acme/demo` の #100 と `acme/other` の #101 のカードの更新日時が最も古い
      And GitHub が、`acme/other` の #101 のカードの削除を「Resource not accessible by integration」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then ログに、`warning: could not delete the card of acme/other#101:` から始まる行が出力される
      And その行に、「Resource not accessible by integration」が含まれる

  @req-board-sync-014
  Rule: board-sync は、もし削除の対象のカードがボードから削除されているなら、step を失敗にせず、残りのカードを削除する

    @system @scenario-board-sync-036
    Scenario: 削除の対象のカード 2 件のうち、1 件が削除されていると、残りの 1 件を削除し、step は成功する
      Given ボードの Archived の列に、カードが 22 件ある
      When 利用者が、ボードの同期を手動で開始する
      And 実行中に、別の同期が、削除の対象の 2 件のうち 1 件をボードから削除する
      Then 残りの 1 件のカードが、ボードから削除される
      And ログに `deleted: 1 archived items` が出力される
      And ログに、`warning: could not delete the card of` から始まる行は出力されない
      And board-sync の step は成功する

  @req-board-sync-015
  Rule: board-sync は、もしボードの読み取りかカードの変更に失敗したなら、step を失敗にする

    @system @scenario-board-sync-037
    Scenario: GitHub がボードの読み取りにエラーを返すと、ボードを変更せずに、step は失敗する
      Given GitHub が、ボードの読み取りを「Resource not accessible by integration」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then ボードのカードは変更されない
      And ログに、`error: could not read project board:` から始まる行が出力される
      And board-sync の step は失敗する

  @req-board-sync-016
  Rule: board-sync は、もし GraphQL API のレート制限の残りが 0 なら、ボードを読み取らずに、step を失敗にする

    @system @scenario-board-sync-038
    Scenario: GraphQL API のレート制限の残りが 0 だと、ボードを読み取らずに、step は失敗する
      Given GitHub の GraphQL API のレート制限の残りが 0 になっている
      When 利用者が、ボードの同期を手動で開始する
      Then ボードは読み取られない
      And board-sync の step は失敗する

  @req-board-sync-017
  Rule: board-sync は、もし GitHub がレート制限エラーを返したなら、残りの要求を送信せず、step を失敗にする

    @system @scenario-board-sync-039
    Scenario: GitHub が #4 のカードの変更に「API rate limit exceeded」のエラーを返すと、#6 のカードの変更の要求を送信せずに、step は失敗する
      Given ボードの Blocked の列に、Issue #4 と #6 がある
      And #4 と #6 に、前提・ブランチ・PR は無い
      And GitHub が、#4 のカードの変更を「API rate limit exceeded」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、#4 のカードの変更の要求の後に、ほかの要求を受信しない
      And #4 と #6 は、Blocked の列に残る
      And board-sync の step は失敗する

    @system @scenario-board-sync-040
    Scenario: GitHub が #4 の前提の読み取りに「API rate limit exceeded」のエラーを返すと、残りの要求を送信せずに、step は失敗する
      Given ボードの Blocked の列に、Issue #4 と #6 がある
      And GitHub が、#4 の前提の読み取りを「API rate limit exceeded」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、#4 の前提の読み取りの要求の後に、ほかの要求を受信しない
      And board-sync の step は失敗する

    @system @scenario-board-sync-041
    Scenario: GitHub がカードの削除に「You have exceeded a secondary rate limit」のエラーを返すと、残りのカードの削除の要求を送信せずに、step は失敗する
      Given ボードの Archived の列に、カードが 22 件ある
      And GitHub が、カードの削除を「You have exceeded a secondary rate limit」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、カードの削除の要求を 1 件だけ受信する
      And GitHub が、カードの削除の要求の後に、ほかの要求を受信しない
      And board-sync の step は失敗する

  @req-board-sync-018
  Rule: board-sync は、もしレート制限が原因で要求の送信を停止したなら、停止の原因と、再実行できる時刻をログに出力する

    @system @scenario-board-sync-042
    Scenario: レート制限の残りが 0 で、解除の時刻が 2026-12-31T01:00:00Z だと、再実行できる時刻に 2026-12-31T01:00:00Z を出力する
      Given GitHub のレート制限の残りが 0 になっている
      And そのレート制限の解除の時刻が 2026-12-31T01:00:00Z になっている
      When 利用者が、ボードの同期を手動で開始する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行に、`the remaining requests were not sent` が含まれる
      And その行に、`re-run this job after 2026-12-31T01:00:00Z` が含まれる

    @system @scenario-board-sync-043
    Scenario: エラーの応答のレート制限の残りが 0 だと、応答にある解除の時刻を、再実行できる時刻に出力する
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの変更を「API rate limit exceeded」のエラーで拒否する
      And エラーの応答のレート制限の残りが 0 になっている
      And エラーの応答のレート制限の解除の時刻が 2026-12-31T01:00:00Z になっている
      When 利用者が、ボードの同期を手動で開始する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行に、`the remaining requests were not sent` が含まれる
      And その行に、`re-run this job after 2026-12-31T01:00:00Z` が含まれる

    @system @scenario-board-sync-044
    Scenario: エラーの応答が 120 秒の待機を指示すると、エラーを受信した時刻の 120 秒後を、再実行できる時刻に出力する
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの変更を「You have exceeded a secondary rate limit」のエラーで拒否する
      And エラーの応答が、120 秒の待機を指示している
      When 利用者が、ボードの同期を手動で開始する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行の時刻が、エラーを受信した時刻の 120 秒後になる

    @system @scenario-board-sync-045
    Scenario: エラーの応答に待機の指示が無く、レート制限の残りが 4000 だと、エラーを受信した時刻の 60 秒後を、再実行できる時刻に出力する
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの変更を「You have exceeded a secondary rate limit」のエラーで拒否する
      And エラーの応答に、待機の指示が無い
      And エラーの応答のレート制限の残りが 4000 になっている
      And エラーの応答のレート制限の解除の時刻が、エラーを受信した時刻の 30 分後になっている
      When 利用者が、ボードの同期を手動で開始する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行の時刻が、エラーを受信した時刻の 60 秒後になる
