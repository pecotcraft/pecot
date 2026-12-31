Feature: board sync

  Issue と PR の状態を、ボードに反映する action です。Issue か PR の状態が変わったときに、pecot-board-sync.yml が使用します。

  @req-board-sync-001
  Rule: board-sync は、ブランチと PR の無い Issue を、着手できる場合は Ready の列に移動し、前提を待つ場合は Blocked の列に移動する

    @system
    Scenario: 前提の Issue が、マージされた PR で閉じられると、その Issue を待つ Issue が Ready に移動する
      Given ボードの Blocked の列に、Issue #9 だけを前提とする Issue #4 がある
      And #9 は、マージされた PR で閉じられている
      And #4 に、ブランチと PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #4 が Ready の列に移動する

    @system
    Scenario: 前提の Issue の PR がレビュー中になると、その Issue を待つ Issue が Ready に移動する
      Given ボードの Blocked の列に、Issue #9 だけを前提とする Issue #4 がある
      And #9 は開いていて、開発ブランチへの開いた PR が 1 つある
      And #4 に、ブランチと PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #4 が Ready の列に移動する

    @system
    Scenario: Ready の Issue に、着手されていない前提が追加されると、Blocked に移動する
      Given ボードの Ready の列に Issue #1 があり、#1 の前提に Issue #9 が追加されている
      And #9 は開いていて、ブランチと PR は無い
      And #1 に、ブランチと PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #1 が Blocked の列に移動する

    @system
    Scenario: ブランチと PR の無い Issue が Active の列にあると、Ready に移動する
      Given ボードの Active の列に Issue #2 があり、#2 に前提・ブランチ・PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #2 が Ready の列に移動する

    @system
    Scenario: 2 つの Issue が互いを前提にしていると、どちらも Blocked に移動する
      Given ボードの Ready の列に Issue #1 と #2 があり、#1 は #2 を前提とし、#2 は #1 を前提としている
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #1 と #2 が Blocked の列に移動する

  @req-board-sync-002
  Rule: board-sync は、ブランチか PR がある Issue の列と Status を変更しない。その Issue が Ready・Active・In Review の列にあり、前提を待つ場合は、警告をログに出力する

    @system
    Scenario: ブランチがある Active の Issue は、前提が完了していなくても、Active のまま残り、警告が出力される
      Given ボードの Active の列に Issue #2 があり、#2 にブランチ `feat/2` がある
      And #2 の前提の Issue #9 は開いていて、ブランチと PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #2 は Active の列に残り、Status も変更されない
      And ログに `warning: #2 is in Active but blocked by #9` が出力される
      And board-sync の step は成功する

    @system
    Scenario: ブランチがある Blocked の Issue は、前提が無くても、Blocked のまま残る
      Given ボードの Blocked の列に Issue #4 があり、#4 にブランチ `feat/4` がある
      And #4 に前提は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #4 は Blocked の列に残る

  @req-board-sync-003
  Rule: board-sync は、Backlog・Pending・Archived の列にあるカードと、PR・Epic・Tracker のカードの、列と Status を変更しない

    @system
    Scenario: 前提がすべて完了した Issue でも、Pending の列にあると、Pending のまま残る
      Given ボードの Pending の列に Issue #8 があり、#8 に前提・ブランチ・PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #8 は Pending の列に残る

    @system
    Scenario: Backlog の列の Issue は、前提が完了していなくても、Backlog のまま残る
      Given ボードの Backlog の列に Issue #7 があり、#7 の前提の Issue #9 は開いている
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #7 は Backlog の列に残る

    @system
    Scenario: Blocked の列にある PR・Epic・Tracker のカードは、Blocked のまま残る
      Given ボードの Blocked の列に、PR #10 のカード、題が `[Tracker]` から始まる Issue #11、sub-issue がある Epic の Issue #12 がある
      And #11 と #12 に、前提・ブランチ・PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then 3 つのカードは Blocked の列に残る

  @req-board-sync-004
  Rule: board-sync は、マージされずに閉じられた前提がある Issue の Status を Needs Attention にする。その前提が無くなると、Status を Todo に戻す

    @system
    Scenario: 前提の Issue が PR 無しで閉じられると、その Issue を待つ Issue は Blocked に移動し、Status が Needs Attention になる
      Given ボードの Ready の列に、Issue #5 だけを前提とする Issue #1 がある
      And #5 は、マージされた PR が無いまま閉じられている
      And #1 に、ブランチと PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #1 が Blocked の列に移動する
      And #1 の Status が Needs Attention になる

    @system
    Scenario: 前提の Issue がマージされた PR で閉じ直されると、Status が Todo に戻る
      Given ボードの Ready の列に Issue #1 があり、#1 の Status は Needs Attention になっている
      And #1 の前提の Issue #5 は、マージされた PR で閉じられている
      And #1 に、ブランチと PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #1 の Status が Todo になる
      And #1 は Ready の列に残る

    @system
    Scenario: 閉じられた前提の Issue が開き直されると、Blocked のまま Status が Todo に戻る
      Given ボードの Blocked の列に、Issue #5 だけを前提とする Issue #1 がある
      And #1 の Status は Needs Attention になっている
      And #5 は開き直されていて、ブランチと PR は無い
      And #1 に、ブランチと PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #1 の Status が Todo になる
      And #1 は Blocked の列に残る

    @system-integration @github @sandbox-exclusive @sandbox-main-pecot-board-sync
    Scenario: テスト環境のボードで、前提の Issue を閉じる PR のマージの後に手動で起動すると、Ready の Issue の Needs Attention が Todo に戻る
      Given テスト環境のリポの main に、このブランチの pecot-board-sync.yml をコミットする
      And テスト環境のボードに前提の Issue と、それを待つ Blocked の Issue がある
      And 前提の Issue を閉じる PR がマージされ、待っていた Issue が Ready の列に移動している
      And 待っていた Issue の Status を "Needs Attention" にしてある
      When 利用者が次のコマンドを実行する
        """
        gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-board-sync.yml/dispatches" -f ref=main
        """
      Then pecot-board-sync.yml の実行が、workflow_dispatch の契機で動き、結論が success になる
      And 待っていた Issue の pecot-status が Ready のまま、Status が Todo になる

  @req-board-sync-005
  Rule: board-sync は、board-sync を起動したイベントに関係の無い Issue も、判定のとおりに変更する。列と Status が判定と一致している Issue は変更しない

    @system
    Scenario: Issue を閉じて起動されると、その Issue と前提の関係の無い Issue も、判定のとおりの列に移動する
      Given ボードの Blocked の列に Issue #4 があり、#4 に前提・ブランチ・PR は無い
      And ボードに、#4 と前提の関係の無い Issue #20 がある
      When 利用者が、#20 を閉じる
        """
        {"event_name": "issues", "actor": "maintainer", "event": {"action": "closed", "repository": {"default_branch": "main", "name": "demo"}, "issue": {"number": 20}}}
        """
      Then #4 が Ready の列に移動する

    @system
    Scenario: 続けて 2 回起動すると、2 回目はボードを変更しない
      Given ボードの Blocked の列に Issue #4 があり、#4 に前提・ブランチ・PR は無い
      And 利用者が `pecot-board-sync.yml` を手動で起動し、#4 が Ready の列に移動している
      When 利用者が、`pecot-board-sync.yml` をもう一度、手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then ボードのカードは変更されない
      And board-sync の step は成功する

  @req-board-sync-006
  Rule: board-sync は、列を移動した Issue ごとに、移動前の列・移動後の列・理由をログに出力する。Status を変更した Issue ごとに、変更後の Status を出力する

    @system
    Scenario: Issue を Blocked に移動すると、移動の行に、完了していない前提の Issue が出力される
      Given ボードの Ready の列に Issue #1 があり、#1 の前提の Issue #9 は開いていて、ブランチと PR は無い
      And #1 に、ブランチと PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then ログに `moved: #1 Ready -> Blocked (blocked by #9 (not in review: #9 (not started)))` が出力される

    @system
    Scenario: Status を変更すると、変更後の Status が出力される
      Given ボードの Ready の列に Issue #1 があり、#1 の前提の Issue #5 は、マージされた PR が無いまま閉じられている
      And #1 に、ブランチと PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then ログに `moved: #1 Ready -> Blocked (blocked by #5 (closed without merge: #5))` が出力される
      And ログに `set: Status of #1 to Needs Attention` が出力される

    @system
    Scenario: ボードに複数のリポジトリの Issue があると、設定の先頭でないリポジトリの Issue は、`owner/repo#N` の形式で出力される
      Given プロジェクトの設定の `repositories` が、`acme/demo`、`acme/other` の順に並んでいる
      And ボードの Blocked の列に `acme/other` の Issue #6 があり、#6 に前提・ブランチ・PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then ログに `moved: acme/other#6 Blocked -> Ready (startable)` が出力される

  @req-board-sync-007
  Rule: board-sync は、もし GitHub がレート制限以外のエラーで一部のカードの変更を拒否したなら、残りのカードを変更する

    @system
    Scenario: 1 件の Issue の移動を GitHub が拒否しても、ほかの Issue は移動し、step は失敗する
      Given ボードの Ready の列に、開いた前提を待つ Issue #1 がある
      And ボードの Blocked の列に、前提の無い Issue #4 がある
      And #1 と #4 に、ブランチと PR は無い
      And GitHub が、#1 のカードの変更の要求に「Resource not accessible by integration」のエラーを返す
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #4 が Ready の列に移動する
      And ログに、`warning: could not move #1:` から始まる行が出力される
      And ログに `error: could not write 1 Issue to the board` が出力される
      And board-sync の step は失敗する

    @system
    Scenario: Archived のカードを 1 件削除できなくても、ほかのカードは削除し、step は失敗する
      Given ボードの Archived の列に、カードが 22 件ある
      And GitHub が、削除の対象の 2 件のうち 1 件の削除の要求に「Resource not accessible by integration」のエラーを返す
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then 1 件のカードがボードから削除される
      And ログに `error: could not delete 1 archived item from the board` が出力される
      And board-sync の step は失敗する

  @req-board-sync-008
  Rule: board-sync は、着手できるかを判定できない Issue を変更せず、判定できない理由を警告としてログに出力する

    @system
    Scenario: 開発ブランチが設定されていないリポジトリの Issue は、列が変更されず、理由が出力される
      Given プロジェクトの設定に、`acme/demo` の `develop_branch` が設定されていない
      And ボードの Ready の列に `acme/demo` の Issue #1 があり、#1 の前提の Issue #9 は開いている
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #1 は Ready の列に残る
      And ログに `warning: could not judge #1: develop_branch is not set for acme/demo` が出力される
      And board-sync の step は成功する

  @req-board-sync-009
  Rule: board-sync は、Archived の列のカードを、カードの更新日時の新しい 20 件を除いて、ボードから削除する。Issue は削除しない

    @system
    Scenario: Archived のカードが 22 件あると、カードの更新日時の古い 2 件をボードから削除する
      Given ボードの Archived の列に、カードが 22 件ある
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then カードの更新日時の古い 2 件が、ボードから削除される
      And 2 件の Issue は、リポジトリに残る
      And ログに `deleted: 2 archived items` が出力される

    @system
    Scenario: Archived のカードが 20 件だと、カードを削除しない
      Given ボードの Archived の列に、カードが 20 件ある
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then Archived の列のカードは 20 件のまま残る

    @system-integration @github @sandbox-exclusive @sandbox-main-pecot-board-sync
    Scenario: テスト環境のボードで、Archived のカードが 20 件を超えると、最初に置いたカードがボードから削除され、Issue は残る
      Given テスト環境のリポの main に、このブランチの pecot-board-sync.yml をコミットする
      And テスト環境のボードの Archived の列に、Issue のカードが 21 件ある
      When 利用者が次のコマンドを実行する
        """
        gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-board-sync.yml/dispatches" -f ref=main
        """
      Then pecot-board-sync.yml の実行が、workflow_dispatch の契機で動き、結論が success になる
      And 最初に Archived の列に置いたカードが、ボードから無くなる
      And そのカードの Issue は、テスト環境のリポに残る

  @req-board-sync-010
  Rule: board-sync は、入力 `project` に名前を指定されたプロジェクトの設定のボードを同期する。指定が無い場合は、アクティブな設定のボードを同期する。アクティブな設定が無く、設定が 1 つだけの場合は、その設定のボードを同期する

    @system
    Scenario: 設定が 2 つあるリポジトリで project に名前を指定すると、その設定のボードを同期する
      Given 利用者のリポジトリに、プロジェクトの設定 `first` と `second` があり、アクティブな設定は `first` になっている
      And `second` のボードの Blocked の列に Issue #4 があり、#4 に前提・ブランチ・PR は無い
      And 利用者が作成したワークフローは、board-sync の action に `project: second` を指定している
      When 利用者が、そのワークフローを手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then `second` のボードで、#4 が Ready の列に移動する
      And `first` のボードは変更されない

    @system
    Scenario: 設定が 2 つあるリポジトリで project を指定しないと、アクティブな設定のボードだけを同期する
      Given 利用者のリポジトリに、プロジェクトの設定 `first` と `second` があり、アクティブな設定は `first` になっている
      And `first` と `second` のボードの Blocked の列に、前提・ブランチ・PR の無い Issue が 1 件ずつある
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then `first` のボードの Issue が Ready の列に移動する
      And `second` のボードは変更されない

    @system
    Scenario: アクティブな設定が無くても、設定が 1 つだけなら、その設定のボードを同期する
      Given 利用者のリポジトリに、プロジェクトの設定が 1 つだけあり、アクティブな設定は無い
      And その設定のボードの Blocked の列に Issue #4 があり、#4 に前提・ブランチ・PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #4 が Ready の列に移動する

  @req-board-sync-011
  Rule: board-sync は、入力として `token` と `project` だけを受け取る。ボードを変更せずに実行する入力は無い

    @system
    Scenario: 利用者のワークフローが dry-run に true を指定しても、ボードは変更される
      Given ボードの Blocked の列に Issue #4 があり、#4 に前提・ブランチ・PR は無い
      And 利用者が作成したワークフローは、board-sync の action に `dry-run: true` を指定している
      When 利用者が、そのワークフローを手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #4 が Ready の列に移動する

  @req-board-sync-012
  Rule: board-sync は、もし GitHub の一時的なエラーか接続の失敗で要求が失敗したなら、同じ要求を最大 3 回再送する

    @system
    Scenario: GitHub がカードの変更の要求に「Something went wrong」のエラーを 1 回返すと、要求を再送し、カードを Ready の列に移動する
      Given ボードの Blocked の列に、Issue #4 がある
      And #4 に、前提・ブランチ・PR は無い
      And GitHub が、#4 のカードの変更の 1 回目の要求にだけ、「Something went wrong while executing your query」のエラーを返す
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #4 が Ready の列に移動する
      And board-sync の step は成功する

    @system
    Scenario: GitHub がカードの一覧の要求に 502 を 1 回返すと、一覧の要求を再送し、カードを Ready の列に移動する
      Given ボードの Blocked の列に、Issue #4 がある
      And #4 に、前提・ブランチ・PR は無い
      And GitHub が、ボードのカードの一覧の 1 回目の要求にだけ、502 を返す
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #4 が Ready の列に移動する
      And board-sync の step は成功する

    @system
    Scenario: GitHub がカードの変更の要求に応答せず、接続を 1 回切断すると、要求を再送し、カードを Ready の列に移動する
      Given ボードの Blocked の列に、Issue #4 がある
      And #4 に、前提・ブランチ・PR は無い
      And GitHub が、#4 のカードの変更の 1 回目の要求にだけ応答せず、接続を切断する
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then #4 が Ready の列に移動する
      And board-sync の step は成功する

    @system
    Scenario: GitHub がカードの変更のすべての要求に「Something went wrong」のエラーを返すと、要求を 3 回再送し、エラーの内容を出力する
      Given ボードの Blocked の列に、Issue #4 がある
      And #4 に、前提・ブランチ・PR は無い
      And GitHub が、#4 のカードの変更のすべての要求に、「Something went wrong while executing your query」のエラーを返す
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then GitHub が、#4 のカードの変更の要求を 4 回受信する
      And ログに、`warning: could not move #4:` から始まる行が出力される
      And その行に、「Something went wrong while executing your query」が含まれる
      And #4 は Blocked の列に残る
      And board-sync の step は失敗する

  @req-board-sync-013
  Rule: board-sync は、もし Archived のカードの削除に失敗したなら、カードごとに Issue か PR の番号とエラーの内容をログに出力する

    @system
    Scenario: GitHub が「Resource not accessible by integration」を返し、#101 のカードを削除できないと、#101 とエラーの内容を出力する
      Given ボードの Archived の列に、カードが 22 件ある
      And 22 件のうち、#100 と #101 のカードの更新日時が最も古い
      And GitHub が、#101 のカードの削除の要求を「Resource not accessible by integration」のエラーで拒否する
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then ログに、`warning: could not delete the card of #101:` から始まる行が出力される
      And その行に、「Resource not accessible by integration」が含まれる

    @system
    Scenario: 設定の先頭でないリポジトリの Issue のカードを削除できないと、番号を `acme/other#101` の形式で出力する
      Given プロジェクトの設定の `repositories` が、`acme/demo`、`acme/other` の順に並んでいる
      And ボードの Archived の列に、カードが 22 件ある
      And 22 件のうち、`acme/demo` の #100 と `acme/other` の #101 のカードの更新日時が最も古い
      And GitHub が、`acme/other` の #101 のカードの削除の要求を「Resource not accessible by integration」のエラーで拒否する
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then ログに、`warning: could not delete the card of acme/other#101:` から始まる行が出力される
      And その行に、「Resource not accessible by integration」が含まれる

  @req-board-sync-014
  Rule: board-sync は、もし削除の対象のカードがボードから削除されているなら、step を失敗にせず、残りのカードを削除する

    @system
    Scenario: 削除の対象のカード 2 件のうち、1 件が削除されていると、残りの 1 件を削除し、step は成功する
      Given ボードの Archived の列に、カードが 22 件ある
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      And board-sync がカードの一覧を取得した後に、別の同期が、削除の対象の 2 件のうち 1 件をボードから削除する
        """
        {"operation": "DeleteProjectItem", "itemId": "PVTI_100"}
        """
      Then 残りの 1 件のカードが、ボードから削除される
      And ログに `deleted: 1 archived items` が出力される
      And ログに、`warning: could not delete the card of` から始まる行は出力されない
      And board-sync の step は成功する

  @req-board-sync-015
  Rule: board-sync は、もしボードの読み取りかカードの変更に失敗したなら、step を失敗にする

    @system
    Scenario: GitHub がボードの読み取りにエラーを返すと、ボードを変更せずに、step は失敗する
      Given GitHub が、ボードのカードの一覧の要求に「Resource not accessible by integration」のエラーを返す
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then ボードのカードは変更されない
      And ログに、`error: could not read project board:` から始まる行が出力される
      And board-sync の step は失敗する

  @req-board-sync-016
  Rule: board-sync は、もし GraphQL API のレート制限の残りが 0 なら、ボードを読み取らずに、step を失敗にする

    @system
    Scenario: GraphQL API のレート制限の残りが 0 だと、ボードを読み取らずに、step は失敗する
      Given GitHub の GraphQL API のレート制限の残りが 0 になっている
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then GitHub が、ボードのカードの一覧の要求を受信しない
      And board-sync の step は失敗する
