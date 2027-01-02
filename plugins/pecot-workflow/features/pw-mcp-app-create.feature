Feature: app_create

  GitHub App を作成し、鍵を GitHub の variable と secret に登録するツールです。App の鍵が必要なワークフローを導入するときに、エージェントが使用します。

  @PW-MCP-APP_CREATE-013
  Rule: `app_create` は、App の作成を開始されると、pecot のワークフローに必要な権限を設定した App の作成画面を表示する

    @component-integration @PW-MCP-APP_CREATE-013-001
    Scenario: 組織 acme の `acme/a` で使用する App を作成すると、作成される App に、ワークフローに必要な 6 つの権限だけが設定される
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then 作成される App の Contents と Projects の権限が、読み取りと書き込みになる
      And 作成される App の Issues・Pull requests・Secrets・Variables の権限が、読み取りだけになる
      And 作成される App に、GitHub がすべての App に付与する Metadata を除いて、ほかの権限が設定されない
      And 作成される App をインストールできるアカウントが、App の owner だけになる

  @PW-MCP-APP_CREATE-001
  Rule: `app_create` は、App の名前を指定されないと、作成画面の App の名前に `pecot-workflow-<owner>` を入力する

    @component-integration @PW-MCP-APP_CREATE-001-001
    Scenario: 組織 acme のリポジトリで App の名前を指定しないと、作成画面の App の名前が `pecot-workflow-acme` になる
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、App の名前を指定せずに、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then GitHub の作成画面の App の名前が、`pecot-workflow-acme` になる

    @component-integration @PW-MCP-APP_CREATE-001-002
    Scenario: App の名前に `acme-board` を指定すると、作成画面の App の名前が `acme-board` になる
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、App の名前に `acme-board` を指定して、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then GitHub の作成画面の App の名前が、`acme-board` になる

  @PW-MCP-APP_CREATE-014
  Rule: `app_create` は、App の作成を開始されると、指定されたリポジトリの owner のアカウントの作成画面を表示する

    @component-integration @PW-MCP-APP_CREATE-014-001
    Scenario: 個人のアカウントの `kohei/x` で使用する App を作成すると、個人のアカウントの作成画面を開く
      Given 利用者が、`kohei/x` の admin になっている
      And `kohei/x` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`kohei/x` で使用する App を、GitHub の作成画面で作成する
      Then 作成画面の URL が、`https://github.com/settings/apps/new` になる

    @system @PW-MCP-APP_CREATE-014-002
    Scenario: 組織 acme の `acme/a` で使用する App を作成すると、組織 acme の作成画面を開く
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then 作成画面の URL が、`https://github.com/organizations/acme/settings/apps/new` になる

    @system-integration @github @sandbox-exclusive @PW-MCP-APP_CREATE-014-003
    Scenario: GitHub の組織のリポジトリで使用する App を作成すると、その組織の作成画面を開く
      Given GitHub の組織のリポジトリに、`PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、作成した App の鍵を返す
      When 利用者が、鍵の登録先にリポジトリを指定して、GitHub の組織のリポジトリで使用する App を、GitHub の作成画面で作成する
      Then 作成画面の URL が、リポジトリの owner の組織の作成画面になる

  @PW-MCP-APP_CREATE-004
  Rule: `app_create` は、App が作成されると、App をリポジトリにインストールする URL を返す

    @component-integration @PW-MCP-APP_CREATE-004-001
    Scenario: 組織 acme の `acme/a` で使用する App を作成すると、App をインストールする URL を返す
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then GitHub の作成画面の App の名前が、`pecot-workflow-acme` になる
      And 作成した App の URL として、`https://github.com/apps/pecot-workflow-acme` が返される
      And App をインストールする URL として、`https://github.com/apps/pecot-workflow-acme/installations/new` が返される

    @component-integration @PW-MCP-APP_CREATE-004-002
    Scenario: 利用者が作成画面で App の名前を `acme-bot` に変更すると、`acme-bot` をインストールする URL を返す
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App の名前を、GitHub の作成画面で `acme-bot` に変更して作成する
      Then App をインストールする URL として、`https://github.com/apps/acme-bot/installations/new` が返される

  @PW-MCP-APP_CREATE-002
  Rule: `app_create` は、App が作成されると、App の鍵を、ワークフローが読み取る名前の variable と secret に登録する

    @system @PW-MCP-APP_CREATE-002-001
    Scenario: 組織 acme の `acme/a` と `acme/b` で使用する App を作成すると、暗号化した秘密鍵を組織の secret に登録する
      Given 組織 acme が、有料のプランになっている
      And 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a`・`acme/b` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` と `acme/b` で使用する App を、GitHub の作成画面で作成する
      Then 組織 acme に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が 1 つ登録される
      And 組織 acme に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が 1 つ登録される
      And 組織 acme の鍵の公開先が、`acme/a` と `acme/b` になる
      And 登録される secret を復号した値が、App の秘密鍵と一致する

    @system @PW-MCP-APP_CREATE-002-002
    Scenario: 個人のアカウントの `kohei/x` で使用する App を作成すると、暗号化した秘密鍵を `kohei/x` の secret に登録する
      Given 利用者が、`kohei/x` の admin になっている
      And `kohei/x` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`kohei/x` で使用する App を、GitHub の作成画面で作成する
      Then `kohei/x` に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が 1 つ登録される
      And `kohei/x` に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が 1 つ登録される
      And 登録される secret を復号した値が、App の秘密鍵と一致する

  @PW-MCP-APP_CREATE-015
  Rule: `app_create` は、鍵の登録先が組織なら、組織の鍵を読み取れるリポジトリを指定されると、指定されたリポジトリだけに公開する組織の鍵を 1 組登録する

    @component-integration @PW-MCP-APP_CREATE-015-001
    Scenario: 組織 acme の `acme/a` と `acme/b` で使用する App を作成すると、組織に secret と variable を 1 つずつ登録する
      Given 組織 acme が、有料のプランになっている
      And 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a`・`acme/b` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` と `acme/b` で使用する App を、GitHub の作成画面で作成する
      Then 組織 acme に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が 1 つ登録される
      And 組織 acme に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が 1 つ登録される
      And 組織 acme の鍵の公開先が、`acme/a` と `acme/b` になる
      And 鍵の登録先が、1 件返される
      And 登録した鍵の名前として、`PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_WORKFLOW_APP_PRIVATE_KEY` が返される

  @PW-MCP-APP_CREATE-005
  Rule: `app_create` は、組織の鍵を読み取れないリポジトリを指定されると、そのリポジトリに鍵を登録する

    @component-integration @PW-MCP-APP_CREATE-005-001
    Scenario: GitHub Free の組織の private の `acme/a` と public の `acme/b` を指定すると、`acme/a` だけに、リポジトリの鍵を登録する
      Given 組織 acme が、GitHub Free のプランになっている
      And 組織 acme に、private のリポジトリ `acme/a` がある
      And 組織 acme に、public のリポジトリ `acme/b` がある
      And 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a`・`acme/b` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` と `acme/b` で使用する App を、GitHub の作成画面で作成する
      Then 組織 acme に、App の鍵が 1 組登録される
      And 組織 acme の鍵の公開先が、`acme/b` になる
      And `acme/a` に、App の鍵が 1 組登録される
      And 鍵の登録先として、組織 acme と `acme/a` が返される

    @component-integration @PW-MCP-APP_CREATE-005-002
    Scenario: GitHub Free の組織の private の `acme/a` だけを指定すると、組織に別の App の鍵があっても、`acme/a` に鍵を登録する
      Given 組織 acme が、GitHub Free のプランになっている
      And 組織 acme に、private のリポジトリ `acme/a` がある
      And 組織 acme に、別の App の variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録されている
      And 利用者が、組織 acme の owner になっている
      And 利用者の `gh` のトークンに、`admin:org` のスコープが無い
      And `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then `acme/a` に、App の鍵が 1 組登録される
      And 組織 acme に、App の鍵が登録されない

    @component-integration @PW-MCP-APP_CREATE-005-003
    Scenario: 個人のアカウントの `kohei/x` で使用する App を作成すると、`kohei/x` に secret と variable を 1 つずつ登録する
      Given 利用者が、`kohei/x` の admin になっている
      And `kohei/x` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`kohei/x` で使用する App を、GitHub の作成画面で作成する
      Then `kohei/x` に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が 1 つ登録される
      And `kohei/x` に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が 1 つ登録される

    @component-integration @PW-MCP-APP_CREATE-005-004
    Scenario: 個人のアカウントの `kohei/x` で、鍵の登録先に組織を指定しても、`kohei/x` に鍵を登録する
      Given 利用者が、`kohei/x` の admin になっている
      And `kohei/x` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、鍵の登録先に組織を指定して、`kohei/x` で使用する App を、GitHub の作成画面で作成する
      Then `kohei/x` に、App の鍵が 1 組登録される

  @PW-MCP-APP_CREATE-016
  Rule: `app_create` は、鍵の登録先にリポジトリを指定されると、指定されたリポジトリごとに鍵を登録する

    @component-integration @PW-MCP-APP_CREATE-016-001
    Scenario: 組織 acme の `acme/a` と `acme/b` で、鍵の登録先にリポジトリを指定すると、リポジトリごとに鍵を登録する
      Given 組織 acme が、有料のプランになっている
      And 利用者が、`acme/a` と `acme/b` の admin になっている
      And `acme/a`・`acme/b` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、鍵の登録先にリポジトリを指定して、`acme/a` と `acme/b` で使用する App を、GitHub の作成画面で作成する
      Then `acme/a` に、App の鍵が 1 組登録される
      And `acme/b` に、App の鍵が 1 組登録される
      And 組織 acme に、App の鍵が登録されない

    @system-integration @github @sandbox-exclusive @PW-MCP-APP_CREATE-016-002
    Scenario: 鍵の登録先にリポジトリを指定すると、GitHub のリポジトリの secret と variable に鍵を登録する
      Given GitHub のリポジトリに、`PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、作成した App の鍵を返す
      When 利用者が、鍵の登録先にリポジトリを指定して、GitHub のリポジトリで使用する App を、GitHub の作成画面で作成する
      Then GitHub のリポジトリに、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が登録される
      And GitHub のリポジトリの variable `PECOT_WORKFLOW_APP_CLIENT_ID` の値が、App の client ID になる
      And 鍵の登録先が、1 件返される

  @PW-MCP-APP_CREATE-020
  Rule: `app_create` は、GitHub への変更の要求の間隔を、1 秒以上にする

    @component-integration @PW-MCP-APP_CREATE-020-001
    Scenario: `acme/a` と `acme/b` を登録先に指定すると、GitHub が受信する 5 件の変更の要求の間隔が、どれも 1 秒以上になる
      Given 組織 acme が、有料のプランになっている
      And 利用者が、`acme/a` と `acme/b` の admin になっている
      And `acme/a`・`acme/b` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、鍵の登録先にリポジトリを指定して、`acme/a` と `acme/b` で使用する App を、GitHub の作成画面で作成する
      Then GitHub が、App の鍵の取得の要求を 1 件受信する
      And GitHub が、secret と variable の登録の要求を、`acme/a` と `acme/b` で 2 件ずつ受信する
      And 5 件の要求の間隔が、どれも 1 秒以上になる

  @PW-MCP-APP_CREATE-006
  Rule: `app_create` は、App の秘密鍵を、GitHub に登録する暗号化した secret だけに出力する

    @component-integration @PW-MCP-APP_CREATE-006-001
    Scenario: App の作成に成功すると、秘密鍵を結果に出力せず、暗号化した値を GitHub に送信する
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then 返される結果に、App の秘密鍵が含まれない
      And GitHub への要求に、暗号化されていない秘密鍵が含まれない
      And 登録される secret を復号した値が、App の秘密鍵と一致する

    @component-integration @PW-MCP-APP_CREATE-006-002
    Scenario: GitHub が組織 acme の secret の登録を拒否すると、秘密鍵を含まないエラーを返す
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、組織 acme の secret の登録を拒否する
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then エラーが返される
      And 返される結果に、App の秘密鍵が含まれない

  @PW-MCP-APP_CREATE-017
  Rule: `app_create` は、もし表示した作成画面と異なる画面からリダイレクトが届いたなら、鍵を登録せずに中止する

    @component-integration @PW-MCP-APP_CREATE-017-001
    Scenario: 別の作成画面からのリダイレクトが届くと、App の鍵を登録せずに中止する
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When ブラウザが、`acme/a` で使用する App の作成に、別の作成画面からのリダイレクトを送信する
      Then 作成画面の不一致を理由に、App の作成が失敗する
      And 組織とリポジトリに、App の鍵が登録されない
      And 作成した App を削除する画面として、`https://github.com/organizations/acme/settings/apps` が案内される

  @PW-MCP-APP_CREATE-018
  Rule: `app_create` は、もし作成された App の owner が指定されたリポジトリの owner と異なるなら、鍵を登録せずに、作成した App を削除する画面を返す

    @system @PW-MCP-APP_CREATE-018-001
    Scenario: `kohei/x` で使用する App を、ブラウザでログイン中の `kohei-work` に作成すると、鍵を登録せずに、App を削除する画面を案内する
      Given 利用者が、`kohei/x` の admin になっている
      And `kohei/x` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      And 利用者が、ブラウザで GitHub の `kohei-work` にログインしている
      When 利用者が、`kohei/x` で使用する App を、GitHub の作成画面で作成する
      Then App の owner の不一致を理由に、App の作成が失敗する
      And `kohei/x` に、App の鍵が登録されない
      And `kohei-work` の App を削除する画面として、`https://github.com/settings/apps` が案内される
      And ブラウザで `kohei` にログインして、App をもう一度作成するように案内される

  @PW-MCP-APP_CREATE-010
  Rule: `app_create` は、もし鍵の登録先か指定されたリポジトリに `PECOT_WORKFLOW_APP_*` があるなら、作成画面を表示せずに、登録済みの App を使用する方法か鍵を削除する方法を返す

    @component-integration @PW-MCP-APP_CREATE-010-001
    Scenario: 組織 acme に variable `PECOT_WORKFLOW_APP_CLIENT_ID` があると、App を作成せずに、登録済みの鍵の名前を返す
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録されている
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then 登録済みの鍵の存在を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And 登録済みの鍵の名前として、`PECOT_WORKFLOW_APP_CLIENT_ID` が返される

    @component-integration @PW-MCP-APP_CREATE-010-002
    Scenario: 組織 acme に secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけがあると、使用していない鍵の削除を案内する
      Given 組織 acme が、有料のプランになっている
      And 利用者が、組織 acme の owner になっている
      And 組織 acme に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけが登録されている
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then 登録済みの鍵の存在を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And 使用していない鍵を組織から削除して、App をもう一度作成するように案内される

    @component-integration @PW-MCP-APP_CREATE-010-003
    Scenario: 組織の鍵の公開先の `acme/a` に secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` があると、リポジトリの鍵の削除を案内する
      Given 組織 acme が、有料のプランになっている
      And 利用者が、組織 acme の owner になっている
      And 組織 acme に、`PECOT_WORKFLOW_APP_*` が登録されていない
      And `acme/a` に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけが登録されている
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then 登録済みの鍵の存在を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And リポジトリの鍵が組織の鍵より優先されることが返される
      And リポジトリの鍵を削除するように案内される

    @component-integration @PW-MCP-APP_CREATE-010-004
    Scenario: 個人のアカウントの `kohei/x` に variable `PECOT_WORKFLOW_APP_CLIENT_ID` があると、`kohei/x` の除外か鍵の削除を案内する
      Given 利用者が、`kohei/x` の admin になっている
      And `kohei/x` に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` だけが登録されている
      When エージェントが、`kohei/x` で使用する App の作成を開始する
      Then 登録済みの鍵の存在を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And `kohei/x` を App の対象から除外する方法が案内される
      And `kohei/x` の鍵を削除する方法が案内される

    @component-integration @PW-MCP-APP_CREATE-010-005
    Scenario: 組織 acme に App の鍵が 1 組登録されていると、登録済みの App を `acme/a` で使用する手順を案内する
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme に、App の鍵が 1 組登録されている
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then 登録済みの鍵の存在を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And 登録済みの App を、使用するリポジトリにインストールするように案内される
      And 組織の鍵の公開先に、使用するリポジトリを追加するように案内される

  @PW-MCP-APP_CREATE-009
  Rule: `app_create` は、もし利用者の gh のログインで鍵を登録できないなら、作成画面を表示せずに、鍵を登録できるようにする方法を返す

    @component-integration @PW-MCP-APP_CREATE-009-001
    Scenario: 組織 acme の owner でないと、組織の owner への依頼を案内する
      Given 利用者が、組織 acme の owner でない member になっている
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then 権限の不足を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And 組織の owner に、App の作成を依頼するように案内される

    @component-integration @PW-MCP-APP_CREATE-009-002
    Scenario: `gh` のトークンに `admin:org` のスコープが無いと、スコープを追加するコマンドを案内する
      Given 組織 acme が、有料のプランになっている
      And 利用者が、組織 acme の owner になっている
      And 利用者の `gh` のトークンに、`admin:org` のスコープが無い
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then 権限の不足を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And `gh auth refresh -s admin:org` を実行するように案内される

    @component-integration @PW-MCP-APP_CREATE-009-003
    Scenario: 鍵を登録する `kohei/x` の admin でないと、`kohei/x` の admin への依頼を案内する
      Given 利用者が、`kohei/x` の admin でない
      When エージェントが、`kohei/x` で使用する App の作成を開始する
      Then 権限の不足を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And `kohei/x` の admin に、App の作成を依頼するように案内される

    @component-integration @PW-MCP-APP_CREATE-009-004
    Scenario: 利用者が `gh` にログインしていないと、ログインするコマンドを案内する
      Given 利用者が、`gh` にログインしていない
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then `gh` の認証の失敗を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And `gh auth login` を実行するように案内される

  @PW-MCP-APP_CREATE-007
  Rule: `app_create` は、もしクライアントが作成画面の URL を提示できないなら、App を作成せずに、Claude Code での App の作成を案内する

    @component-integration @PW-MCP-APP_CREATE-007-001
    Scenario: URL の elicitation に対応していないクライアントで App の作成を開始すると、Claude Code での実行を案内する
      Given MCP のクライアントが、URL の elicitation に対応していない
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then URL の elicitation への未対応を理由に、App の作成が失敗する
      And Claude Code のセッションで App を作成するように案内される

  @PW-MCP-APP_CREATE-008
  Rule: `app_create` は、もし指定されたリポジトリから App の owner を 1 つに決定できないなら、作成画面を表示せずに、リポジトリの指定の形式を返す

    @component-integration @PW-MCP-APP_CREATE-008-001
    Scenario: リポジトリを指定しないか、owner の無い `b` を指定すると、リポジトリの形式を案内する
      Given 利用者が、組織 acme の owner になっている
      When エージェントが、リポジトリを指定せずに、App の作成を開始する
      And エージェントが、`acme/a` と owner の無い `b` で使用する App の作成を開始する
      Then どちらの App の作成も、リポジトリの指定の誤りを理由に失敗する
      And 同じ owner のリポジトリを `owner/repo` の形式で 1 つ以上指定するように案内される
      And 作成画面の URL が、利用者に提示されない

  @PW-MCP-APP_CREATE-019
  Rule: `app_create` は、もし指定されたリポジトリを GitHub から読み取れないなら、作成画面を表示せずに、リポジトリの指定の確認を案内する

    @system @PW-MCP-APP_CREATE-019-001
    Scenario: 組織 acme に無い `acme/typo` を指定すると、App を作成せずに、`acme/typo` の確認を案内する
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme に、リポジトリ `acme/typo` が無い
      When エージェントが、`acme/typo` で使用する App の作成を開始する
      Then リポジトリを読み取れないことを理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And `acme/typo` の名前と、`gh` のログインの読み取りの権限を確認するように案内される

    @system-integration @github @PW-MCP-APP_CREATE-019-002
    Scenario: GitHub に無いリポジトリを指定すると、App を作成せずに、リポジトリの確認を案内する
      Given GitHub に、指定するリポジトリが無い
      When エージェントが、GitHub に無いリポジトリで使用する App の作成を開始する
      Then リポジトリを読み取れないことを理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない

  @PW-MCP-APP_CREATE-011
  Rule: `app_create` は、もし作成画面を表示した後に App の鍵を取得できないなら、鍵を登録せずに、作成した App を削除する画面を返す

    @component-integration @PW-MCP-APP_CREATE-011-001
    Scenario: 利用者が作成画面を開くことを拒否すると、作成画面をもう一度開くように案内する
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App の作成画面を開くことを拒否する
      Then 利用者の拒否を理由に、App の作成が失敗する
      And 組織とリポジトリに、App の鍵が登録されない
      And 作成画面をもう一度開くように案内される
      And 作成した App がある場合に削除する画面として、`https://github.com/organizations/acme/settings/apps` が案内される

    @component-integration @PW-MCP-APP_CREATE-011-002
    Scenario: App を作成しないまま 10 分を経過すると、作成した App がある場合の削除の画面を案内する
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App の作成画面を開き、App を作成しないまま 10 分を経過する
      Then 時間切れを理由に、App の作成が失敗する
      And 組織とリポジトリに、App の鍵が登録されない
      And 作成した App を削除する画面として、`https://github.com/organizations/acme/settings/apps` が案内される

    @component-integration @PW-MCP-APP_CREATE-011-003
    Scenario: GitHub が一時コードの交換を拒否すると、作成した App の削除の画面を案内する
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、一時コードの交換を拒否する
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then 一時コードの交換の失敗を理由に、App の作成が失敗する
      And 組織とリポジトリに、App の鍵が登録されない
      And 作成した App を削除する画面として、`https://github.com/organizations/acme/settings/apps` が案内される

    @system @PW-MCP-APP_CREATE-011-004
    Scenario: GitHub が一時コードの交換を拒否すると、組織 acme と `acme/a` のどちらにも鍵を登録しない
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、一時コードの交換を拒否する
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then 一時コードの交換の失敗を理由に、App の作成が失敗する
      And 組織とリポジトリに、App の鍵が登録されない

    @system-integration @github @PW-MCP-APP_CREATE-011-005
    Scenario: 無効な一時コードのリダイレクトが届くと、GitHub のリポジトリに鍵を登録しない
      Given GitHub のリポジトリに、`PECOT_WORKFLOW_APP_*` が登録されていない
      When ブラウザが、GitHub のリポジトリで使用する App の作成に、無効な一時コードのリダイレクトを送信する
      Then 一時コードの交換の失敗を理由に、App の作成が失敗する
      And GitHub のリポジトリに、App の鍵が登録されない

    @component-integration @PW-MCP-APP_CREATE-011-006
    Scenario: 利用者が App を作成した後に続行を拒否すると、作成した App を削除する画面を案内する
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App を作成した後に、Claude Code の画面で続行を拒否する
      Then 利用者の拒否を理由に、App の作成が失敗する
      And 組織とリポジトリに、App の鍵が登録されない
      And 作成した App を削除する画面として、`https://github.com/organizations/acme/settings/apps` が案内される

  @PW-MCP-APP_CREATE-012
  Rule: `app_create` は、もし App が作成された後に鍵の登録が失敗したなら、鍵の登録が完了した登録先と、残りの登録先に鍵を登録する手順を返す

    @component-integration @PW-MCP-APP_CREATE-012-001
    Scenario: 組織 acme への登録の後に `acme/a` への登録に失敗すると、組織の鍵と、`acme/a` に鍵を登録する手順を返す
      Given 組織 acme が、GitHub Free のプランになっている
      And 組織 acme に、private のリポジトリ `acme/a` がある
      And 組織 acme に、public のリポジトリ `acme/b` がある
      And 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a`・`acme/b` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、`acme/a` の secret の登録を拒否する
      When 利用者が、`acme/a` と `acme/b` で使用する App を、GitHub の作成画面で作成する
      Then App の作成の後に、鍵の登録が失敗する
      And GitHub の作成画面の App の名前が、`pecot-workflow-acme` になる
      And 鍵の登録先として、組織 acme だけが返される
      And 秘密鍵を作成し直す画面として、`https://github.com/organizations/acme/settings/apps/pecot-workflow-acme` が案内される
      And 作成した App の client ID が返される
      And 残りの鍵の登録先として、`acme/a` が案内される
