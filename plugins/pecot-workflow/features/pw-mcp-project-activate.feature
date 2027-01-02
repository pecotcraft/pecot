@component-integration
Feature: project_activate

  GitHub のボードの列の ID を設定ファイルに記録し、作業に使用するボードを決めるツールです。エージェントが、初めてボードを使用するとき、ボードの列を追加・変更したとき、作業に使用するボードを変更するときに使用します。

  @PW-MCP-PROJECT_ACTIVATE-001
  Rule: project_activate は、ボードを指定されると、そのボードの列の ID を設定ファイルに記録する

    @PW-MCP-PROJECT_ACTIVATE-001-001
    Scenario: 7 つの列があるボードを指定すると、7 つの列の ID を記録した設定ファイルを作成する
      Given リポジトリに、プロジェクトの設定ファイルが無い
      And `acme` のボードの `pecot-status` に、`Blocked` を含む 7 つの列がある
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then ボードの設定ファイルが作成される
      And 設定ファイルに、7 つの列の ID が記録される

    @PW-MCP-PROJECT_ACTIVATE-001-002
    Scenario: `Ready` の列をボードで作成し直すと、設定ファイルの `Ready` の ID を新しい ID に変更する
      Given リポジトリに、ボードの設定ファイルがある
      And 利用者が、ボードの `Ready` の列を削除して、同じ名前で作成し直した
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then 設定ファイルの `Ready` の列の ID が、作成し直した列の ID になる

    @PW-MCP-PROJECT_ACTIVATE-001-003
    Scenario: `Blocked` の列が無いボードを指定すると、ほかの 6 つの列の ID を記録する
      Given リポジトリに、プロジェクトの設定ファイルが無い
      And `acme` のボードの `pecot-status` に、`Blocked` 以外の 6 つの列がある
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then 設定ファイルに、6 つの列の ID が記録される
      And 設定ファイルに、`Blocked` の列が記録されない

  @PW-MCP-PROJECT_ACTIVATE-002
  Rule: project_activate は、ボードを指定されると、人の対応を待つ印の ID を設定ファイルに記録する

    @PW-MCP-PROJECT_ACTIVATE-002-001
    Scenario: `Status` に `Needs Attention` があるボードを指定すると、`Needs Attention` の ID を記録する
      Given リポジトリに、プロジェクトの設定ファイルが無い
      And `acme` のボードの `Status` に、`Needs Attention` の選択肢がある
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then 設定ファイルに、`Needs Attention` の ID が記録される

  @PW-MCP-PROJECT_ACTIVATE-003
  Rule: project_activate は、ボードを指定されると、そのボードのプロジェクトをアクティブにする

    @PW-MCP-PROJECT_ACTIVATE-003-001
    Scenario: ボード `#1` の使用中にボード `#2` を指定すると、アクティブなプロジェクトが `#2` に変わる
      Given リポジトリに、ボード `#1` と `#2` の設定ファイルがある
      And ボード `#1` のプロジェクトがアクティブになっている
      When エージェントが、ボード `#2` のプロジェクトをアクティブにする
      Then プロジェクトの一覧で、ボード `#2` のプロジェクトだけがアクティブになる

    @PW-MCP-PROJECT_ACTIVATE-003-002
    Scenario: 設定ファイルの名前 `github.com_acme_2` を指定すると、アクティブなプロジェクトがボード `#2` に変わる
      Given リポジトリに、ボード `#1` と `#2` の設定ファイルがある
      And ボード `#1` のプロジェクトがアクティブになっている
      When エージェントが、設定ファイルの名前 `github.com_acme_2` だけを指定して、プロジェクトをアクティブにする
      Then プロジェクトの一覧で、ボード `#2` のプロジェクトだけがアクティブになる

  @PW-MCP-PROJECT_ACTIVATE-004
  Rule: project_activate は、もし読み取ったボードが指定されたボードと異なるなら、何も変更せずに、指定されたボードの読み取りを案内する

    @PW-MCP-PROJECT_ACTIVATE-004-001
    Scenario: ボード `#3` を指定してボード `#1` を読み取ると、ボード `#3` の読み取りを案内する
      Given `acme` に、ボード `#1` と `#3` がある
      And リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、ボード `#1` の読み取りの結果で、ボード `#3` のプロジェクトをアクティブにする
      Then ボード `#3` を読み取るように案内される
      And プロジェクトの設定ファイルが作成されない

    @PW-MCP-PROJECT_ACTIVATE-004-002
    Scenario: 所有者に `acme` を指定して `other` のボードを読み取ると、`acme` のボードの読み取りを案内する
      Given `acme` と `other` に、同じ番号のボードがある
      And リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、`other` のボードの読み取りの結果で、`acme` のボードのプロジェクトをアクティブにする
      Then `acme` のボードを読み取るように案内される
      And プロジェクトの設定ファイルが作成されない

    @PW-MCP-PROJECT_ACTIVATE-004-003
    Scenario: `ghes.example.com` のボードを指定して `github.com` のボードを読み取ると、`ghes.example.com` のボードの読み取りを案内する
      Given `ghes.example.com` と `github.com` の `acme` に、同じ番号のボードがある
      And リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、`github.com` のボードの読み取りの結果で、`ghes.example.com` のボードのプロジェクトをアクティブにする
      Then `ghes.example.com` のボードを読み取るように案内される
      And プロジェクトの設定ファイルが作成されない

  @PW-MCP-PROJECT_ACTIVATE-005
  Rule: project_activate は、もし指定された名前の設定ファイルが無いなら、設定ファイルの名前の一覧を返す

    @PW-MCP-PROJECT_ACTIVATE-005-001
    Scenario: 存在しない `github.com_acme_9` を指定すると、指定できる名前として `github.com_acme_1` を返す
      Given リポジトリに、設定ファイル `github.com_acme_1` だけがある
      When エージェントが、設定ファイルの名前 `github.com_acme_9` を指定して、プロジェクトをアクティブにする
      Then 設定ファイルが見つからないことを理由に、失敗する
      And 指定できる設定ファイルの名前として、`github.com_acme_1` が返される

  @PW-MCP-PROJECT_ACTIVATE-006
  Rule: project_activate は、もしボードに必要な列が無いなら、何も変更せずに、`project_check` での確認を案内する

    @PW-MCP-PROJECT_ACTIVATE-006-001
    Scenario: `Ready` の列が無いボードを指定すると、`Ready` の不足を返し、`project_check` を案内する
      Given リポジトリに、プロジェクトの設定ファイルが無い
      And `acme` のボードの `pecot-status` に、`Ready` の列が無い
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then 不足する列として、`Ready` が返される
      And `project_check` で、ボードに不足する列を確認するように案内される
      And プロジェクトの設定ファイルが作成されない

    @PW-MCP-PROJECT_ACTIVATE-006-002
    Scenario: `pecot-status` が無いボードを指定すると、`pecot-status` の不足を返し、`project_check` を案内する
      Given リポジトリに、プロジェクトの設定ファイルが無い
      And `acme` のボードに、`pecot-status` のフィールドが無い
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then 不足するフィールドとして、`pecot-status` が返される
      And `project_check` で、ボードに不足する列を確認するように案内される
      And プロジェクトの設定ファイルが作成されない

  @PW-MCP-PROJECT_ACTIVATE-007
  Rule: project_activate は、もしボードの読み取りの結果が不足しているなら、何も変更せずに、読み取りに使用するツールを返す

    @PW-MCP-PROJECT_ACTIVATE-007-001
    Scenario: ボードとフィールドの両方を読み取っていないと、2 つの読み取りに使用するツールを返す
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、ボードとフィールドの両方を読み取らずに、プロジェクトをアクティブにする
      Then ボードを、公式の MCP のツール `projects_get` で読み取るように案内される
      And フィールドを、公式の MCP のツール `projects_list` で読み取るように案内される
      And プロジェクトの設定ファイルが作成されない

    @PW-MCP-PROJECT_ACTIVATE-007-002
    Scenario: フィールドの一覧の 1 ページ目だけを読み取ると、続きのページの読み取りを案内する
      Given リポジトリに、プロジェクトの設定ファイルが無い
      And `acme` のボードのフィールドの一覧が、2 ページある
      When エージェントが、フィールドの一覧の 1 ページ目だけを読み取り、プロジェクトをアクティブにする
      Then フィールドの続きのページを読み取るように案内される
      And プロジェクトの設定ファイルが作成されない

  @PW-MCP-PROJECT_ACTIVATE-008
  Rule: project_activate は、既存の設定ファイルを更新すると、利用者が登録したリポジトリの設定を維持する

    @PW-MCP-PROJECT_ACTIVATE-008-001
    Scenario: `acme/demo` の開発ブランチに `develop` を登録していると、更新の後も `develop` を維持する
      Given ボードの設定ファイルに、`acme/demo` と、その開発ブランチの `develop` が登録されている
      And 利用者が、ボードの `Ready` の列を削除して、同じ名前で作成し直した
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then 設定ファイルの `acme/demo` の開発ブランチが、`develop` のまま変化しない

    @PW-MCP-PROJECT_ACTIVATE-008-002
    Scenario: Epic を作成するリポジトリに `acme/roadmap` を登録していると、更新の後も `acme/roadmap` を維持する
      Given ボードの設定ファイルに、Epic を作成するリポジトリとして `acme/roadmap` が登録されている
      And 利用者が、ボードの `Ready` の列を削除して、同じ名前で作成し直した
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then Epic を作成するリポジトリが、`acme/roadmap` のまま変化しない

  @PW-MCP-PROJECT_ACTIVATE-009
  Rule: project_activate は、もし読み取れない設定ファイルがあるなら、何も変更せずに、設定ファイルの誤りを返す

    @PW-MCP-PROJECT_ACTIVATE-009-001
    Scenario: 設定ファイルの JSON が途中で終わっていると、JSON の誤りを返す
      Given ボードの設定ファイルの JSON が、途中で終わっている
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then 設定ファイルの JSON の誤りを理由に、失敗する
      And 設定ファイルが変化しない

    @PW-MCP-PROJECT_ACTIVATE-009-002
    Scenario: 別の名前の `team-board.json` の JSON が途中で終わっていると、`team-board.json` の誤りを返す
      Given リポジトリに、設定ファイル `team-board.json` だけがある
      And `team-board.json` の JSON が、途中で終わっている
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then `team-board.json` の JSON の誤りを理由に、失敗する
      And 新しい設定ファイルが作成されない

  @PW-MCP-PROJECT_ACTIVATE-010
  Rule: project_activate は、設定ファイルがあるボードを指定されると、2 つ目を作成せずに、その設定ファイルを更新する

    @PW-MCP-PROJECT_ACTIVATE-010-001
    Scenario: 同じボードの設定ファイルが `team-board.json` の名前であると、`github.com_acme_1.json` に名前を変更する
      Given ボード `#1` の設定ファイルが、`team-board.json` だけになっている
      And `team-board.json` に、`acme/demo` が登録されている
      When エージェントが、ボード `#1` のプロジェクトをアクティブにする
      Then ボード `#1` の設定ファイルが、`github.com_acme_1.json` だけになる
      And `github.com_acme_1.json` に、`acme/demo` が登録されている
      And 変更の前と後の名前が返される

    @PW-MCP-PROJECT_ACTIVATE-010-002
    Scenario: 所有者を `Acme` と指定すると、`acme` のボードの設定ファイルを更新する
      Given リポジトリに、`acme` のボードの設定ファイルがある
      When エージェントが、所有者に `Acme` を指定して、ボードのプロジェクトをアクティブにする
      Then プロジェクトの一覧に、`acme` のボードのプロジェクトだけが表示される

  @PW-MCP-PROJECT_ACTIVATE-011
  Rule: project_activate は、もし同じボードの設定ファイルが 2 つ以上あるなら、何も変更せずに、すべての名前を返す

    @PW-MCP-PROJECT_ACTIVATE-011-001
    Scenario: `team-board.json` と `github.com_acme_1.json` が同じボードの設定ファイルだと、2 つの名前を返す
      Given ボード `#1` の設定ファイルが、`team-board.json` と `github.com_acme_1.json` の 2 つある
      When エージェントが、ボード `#1` のプロジェクトをアクティブにする
      Then 1 つを残して削除する設定ファイルとして、`team-board.json` と `github.com_acme_1.json` が返される
      And 2 つの設定ファイルが変化しない

  @PW-MCP-PROJECT_ACTIVATE-012
  Rule: project_activate は、プロジェクトをアクティブにすると、設定ファイルを変更したかどうかを返す

    @PW-MCP-PROJECT_ACTIVATE-012-001
    Scenario: 設定ファイルが無いと、設定ファイルを作成したことを返す
      Given リポジトリに、プロジェクトの設定ファイルが無い
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then 設定ファイルを作成したことが返される

    @PW-MCP-PROJECT_ACTIVATE-012-002
    Scenario: `Ready` の列をボードで作成し直すと、設定ファイルを更新したことを返す
      Given リポジトリに、ボードの設定ファイルがある
      And 利用者が、ボードの `Ready` の列を削除して、同じ名前で作成し直した
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then 設定ファイルを更新したことが返される

    @PW-MCP-PROJECT_ACTIVATE-012-003
    Scenario: 設定ファイルの内容がボードと同じだと、設定ファイルを変更しなかったことを返す
      Given リポジトリに、今のボードと同じ内容の設定ファイルがある
      When エージェントが、ボードのプロジェクトをアクティブにする
      Then 設定ファイルを変更しなかったことが返される
      And 設定ファイルが変化しない
