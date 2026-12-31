Feature: app_create

  GitHub App を作成し、鍵を GitHub の variable と secret に登録するツールです。App の鍵が必要なワークフローを導入するときに、エージェントが使用します。

  @req-app_create-001
  Rule: `name` を省くと、作成画面の App の名前を `pecot-workflow-<owner>` にする

    @component-integration
    Scenario: 組織 acme のリポジトリで App の名前を指定しないと、作成画面の App の名前が `pecot-workflow-acme` になる
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、App の名前を指定せずに、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then GitHub の作成画面の App の名前が、`pecot-workflow-acme` になる

    @component-integration
    Scenario: App の名前に `acme-board` を指定すると、作成画面の App の名前が `acme-board` になる
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、App の名前に `acme-board` を指定して、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then GitHub の作成画面の App の名前が、`acme-board` になる

  @req-app_create-002
  Rule: 鍵を `PECOT_WORKFLOW_APP_CLIENT_ID`・`PECOT_WORKFLOW_APP_PRIVATE_KEY` の名前で登録する

    @component-integration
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

    @component-integration
    Scenario: 個人のアカウントの `kohei/x` で使用する App を作成すると、`kohei/x` に secret と variable を 1 つずつ登録する
      Given 利用者が、`kohei/x` の admin になっている
      And `kohei/x` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`kohei/x` で使用する App を、GitHub の作成画面で作成する
      Then `kohei/x` に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が 1 つ登録される
      And `kohei/x` に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が 1 つ登録される

    @system
    Scenario: 組織 acme の `acme/a` と `acme/b` で使用する App を作成すると、暗号化した秘密鍵を組織の secret に登録する
      Given 組織 acme が、有料のプランになっている
      And 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a`・`acme/b` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` と `acme/b` で使用する App を、GitHub の作成画面で作成する
      Then 組織 acme に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が 1 つ登録される
      And 組織 acme に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が 1 つ登録される
      And 組織 acme の鍵の公開先が、`acme/a` と `acme/b` になる
      And 登録される secret を復号した値が、App の秘密鍵と一致する

    @system
    Scenario: 個人のアカウントの `kohei/x` で使用する App を作成すると、暗号化した秘密鍵を `kohei/x` の secret に登録する
      Given 利用者が、`kohei/x` の admin になっている
      And `kohei/x` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`kohei/x` で使用する App を、GitHub の作成画面で作成する
      Then `kohei/x` に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が 1 つ登録される
      And `kohei/x` に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が 1 つ登録される
      And 登録される secret を復号した値が、App の秘密鍵と一致する

  @req-app_create-003
  Rule: app_create は、gh を実行せずに、GitHub の REST API で variable と secret を登録する

    @component-integration
    Scenario: `kohei/x` で使用する App を作成すると、`gh` の secret と variable のコマンドを実行せずに、鍵を登録する
      Given 利用者が、`kohei/x` の admin になっている
      And `kohei/x` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`kohei/x` で使用する App を、GitHub の作成画面で作成する
      Then `kohei/x` に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が 1 つ登録される
      And `kohei/x` に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が 1 つ登録される
      And `gh secret set` と `gh variable set` が、実行されない

  @req-app_create-004
  Rule: `app_create` は、利用者が GitHub の作成画面で App を作成すると、App をリポにインストールする URL を返す。作成画面は、`owner_type` が `organization` なら組織の画面、`user` なら個人のアカウントの画面にする

    @component-integration
    Scenario: 組織 acme の `acme/a` で使用する App を作成すると、組織の作成画面を開き、App をインストールする URL を返す
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then 作成画面の URL が、`https://github.com/organizations/acme/settings/apps/new` になる
      And GitHub の作成画面の App の名前が、`pecot-workflow-acme` になる
      And 作成した App の URL として、`https://github.com/apps/pecot-workflow-acme` が返される
      And App をインストールする URL として、`https://github.com/apps/pecot-workflow-acme/installations/new` が返される

    @component-integration
    Scenario: 個人のアカウントの `kohei/x` で使用する App を作成すると、個人のアカウントの作成画面を開く
      Given 利用者が、`kohei/x` の admin になっている
      And `kohei/x` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`kohei/x` で使用する App を、GitHub の作成画面で作成する
      Then 作成画面の URL が、`https://github.com/settings/apps/new` になる

  @req-app_create-005
  Rule: `app_create` は、GitHub Free の組織の private のリポと、`registration` が `repository` のリポの鍵を、リポの Actions に登録する

    @component-integration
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

    @component-integration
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

    @component-integration
    Scenario: 組織 acme の `acme/a` と `acme/b` で `registration` に `repository` を指定すると、リポジトリごとに鍵を登録する
      Given 組織 acme が、有料のプランになっている
      And 利用者が、`acme/a` と `acme/b` の admin になっている
      And `acme/a`・`acme/b` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`registration` に `repository` を指定して、`acme/a` と `acme/b` で使用する App を、GitHub の作成画面で作成する
      Then `acme/a` に、App の鍵が 1 組登録される
      And `acme/b` に、App の鍵が 1 組登録される
      And 組織 acme に、App の鍵が登録されない

    @system-integration @github @sandbox-exclusive
    Scenario: `registration` に `repository` を指定すると、GitHub のリポジトリの secret と variable に鍵を登録する
      Given GitHub のリポジトリに、`PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、作成した App の鍵を返す
      When 利用者が、`registration` に `repository` を指定して、GitHub のリポジトリで使用する App を、GitHub の作成画面で作成する
      Then GitHub のリポジトリに、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が登録される
      And GitHub のリポジトリの variable `PECOT_WORKFLOW_APP_CLIENT_ID` の値が、App の client ID になる
      And 鍵の登録先が、1 件返される

  @req-app_create-006
  Rule: `app_create` は、App の秘密鍵を結果に出力せず、暗号化した値だけを GitHub に送信する

    @component-integration
    Scenario: App の作成に成功すると、秘密鍵を結果に出力せず、暗号化した値を GitHub に送信する
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then 返される結果に、App の秘密鍵が含まれない
      And GitHub への要求に、暗号化されていない秘密鍵が含まれない
      And 登録される secret を復号した値が、App の秘密鍵と一致する

    @component-integration
    Scenario: GitHub が組織 acme の secret の登録を拒否すると、秘密鍵を含まないエラーを返す
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、組織 acme の secret の登録を拒否する
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then エラーが返される
      And 返される結果に、App の秘密鍵が含まれない

  @req-app_create-007
  Rule: `app_create` は、クライアントが URL の elicitation に対応していないと、作成画面の URL を提示せずに、Claude Code で実行する案内をエラーで返す

    @component-integration
    Scenario: URL の elicitation に対応していないクライアントで App の作成を開始すると、Claude Code での実行を案内する
      Given MCP のクライアントが、URL の elicitation に対応していない
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then URL の elicitation への未対応を理由に、App の作成が失敗する
      And Claude Code のセッションで App を作成するように案内される

  @req-app_create-008
  Rule: `app_create` は、`repos` が同じ owner の 1 つ以上の `owner/repo` でないと、作成画面の URL を提示せずに、リポの形式の案内をエラーで返す

    @component-integration
    Scenario: リポジトリを指定しないか、owner の無い `b` を指定すると、リポジトリの形式を案内する
      Given 利用者が、組織 acme の owner になっている
      When エージェントが、リポジトリを指定せずに、App の作成を開始する
      And エージェントが、`acme/a` と owner の無い `b` で使用する App の作成を開始する
      Then どちらの App の作成も、リポジトリの指定の誤りを理由に失敗する
      And 同じ owner のリポジトリを `owner/repo` の形式で 1 つ以上指定するように案内される
      And 作成画面の URL が、利用者に提示されない

  @req-app_create-009
  Rule: `app_create` は、利用者の gh のログインに鍵の登録に必要な権限が無いと、作成画面の URL を提示せずに、必要な権限をエラーで返す

    @component-integration
    Scenario: 組織 acme の owner でないと、組織の owner への依頼を案内する
      Given 利用者が、組織 acme の owner でない member になっている
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then 権限の不足を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And 組織の owner に、App の作成を依頼するように案内される

    @component-integration
    Scenario: `gh` のトークンに `admin:org` のスコープが無いと、スコープを追加するコマンドを案内する
      Given 組織 acme が、有料のプランになっている
      And 利用者が、組織 acme の owner になっている
      And 利用者の `gh` のトークンに、`admin:org` のスコープが無い
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then 権限の不足を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And `gh auth refresh -s admin:org` を実行するように案内される

    @component-integration
    Scenario: 鍵を登録する `kohei/x` の admin でないと、`kohei/x` の admin への依頼を案内する
      Given 利用者が、`kohei/x` の admin でない
      When エージェントが、`kohei/x` で使用する App の作成を開始する
      Then 権限の不足を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And `kohei/x` の admin に、App の作成を依頼するように案内される

  @req-app_create-010
  Rule: `app_create` は、鍵を登録する組織か `repos` のリポに `PECOT_WORKFLOW_APP_*` があると、作成画面の URL を提示せずに、対処の方法をエラーで返す

    @component-integration
    Scenario: 組織 acme に variable `PECOT_WORKFLOW_APP_CLIENT_ID` があると、App を作成せずに、登録済みの鍵の名前を返す
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録されている
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then 登録済みの鍵の存在を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And 登録済みの鍵の名前として、`PECOT_WORKFLOW_APP_CLIENT_ID` が返される

    @component-integration
    Scenario: 組織 acme に secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけがあると、使用していない鍵の削除を案内する
      Given 組織 acme が、有料のプランになっている
      And 利用者が、組織 acme の owner になっている
      And 組織 acme に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけが登録されている
      When エージェントが、`acme/a` で使用する App の作成を開始する
      Then 登録済みの鍵の存在を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And 使用していない鍵を組織から削除して、App をもう一度作成するように案内される

    @component-integration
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

    @component-integration
    Scenario: 個人のアカウントの `kohei/x` に variable `PECOT_WORKFLOW_APP_CLIENT_ID` があると、`kohei/x` の除外か鍵の削除を案内する
      Given 利用者が、`kohei/x` の admin になっている
      And `kohei/x` に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` だけが登録されている
      When エージェントが、`kohei/x` で使用する App の作成を開始する
      Then 登録済みの鍵の存在を理由に、App の作成が失敗する
      And 作成画面の URL が、利用者に提示されない
      And `kohei/x` を App の対象から除外する方法が案内される
      And `kohei/x` の鍵を削除する方法が案内される

  @req-app_create-011
  Rule: `app_create` は、作成画面の URL を提示した後に App の鍵を取得できないと、鍵を登録せずに、対処の方法をエラーで返す

    @component-integration
    Scenario: 利用者が作成画面を開くことを拒否すると、作成画面をもう一度開くように案内する
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App の作成画面を開くことを拒否する
      Then 利用者の拒否を理由に、App の作成が失敗する
      And 組織とリポジトリに、App の鍵が登録されない
      And 作成画面をもう一度開くように案内される

    @component-integration
    Scenario: App を作成しないまま 10 分を経過すると、作成した App がある場合の削除の画面を案内する
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When 利用者が、`acme/a` で使用する App の作成画面を開き、App を作成しないまま 10 分を経過する
      Then 時間切れを理由に、App の作成が失敗する
      And 組織とリポジトリに、App の鍵が登録されない
      And 作成した App を削除する画面として、`https://github.com/organizations/acme/settings/apps` が案内される

    @component-integration
    Scenario: 作成画面に送信した値と異なる `state` のリダイレクトが届くと、一時コードを使用しない
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When ブラウザが、`acme/a` で使用する App の作成画面に送信した値と異なる `state` で、リダイレクトを送信する
      Then `state` の不一致を理由に、App の作成が失敗する
      And 一時コードが、App の鍵に交換されない
      And 組織とリポジトリに、App の鍵が登録されない
      And 作成した App を削除する画面として、`https://github.com/organizations/acme/settings/apps` が案内される

    @component-integration
    Scenario: GitHub が一時コードの交換を拒否すると、作成した App の削除の画面を案内する
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、一時コードの交換を拒否する
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then 一時コードの交換の失敗を理由に、App の作成が失敗する
      And 組織とリポジトリに、App の鍵が登録されない
      And 作成した App を削除する画面として、`https://github.com/organizations/acme/settings/apps` が案内される

    @system
    Scenario: GitHub が一時コードの交換を拒否すると、組織 acme と `acme/a` のどちらにも鍵を登録しない
      Given 利用者が、組織 acme の owner になっている
      And 組織 acme と `acme/a` に、`PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、一時コードの交換を拒否する
      When 利用者が、`acme/a` で使用する App を、GitHub の作成画面で作成する
      Then 一時コードの交換の失敗を理由に、App の作成が失敗する
      And 組織とリポジトリに、App の鍵が登録されない

    @system-integration @github
    Scenario: 無効な一時コードのリダイレクトが届くと、GitHub のリポジトリに鍵を登録しない
      Given GitHub のリポジトリに、`PECOT_WORKFLOW_APP_*` が登録されていない
      When ブラウザが、GitHub のリポジトリで使用する App の作成に、無効な一時コードのリダイレクトを送信する
      Then 一時コードの交換の失敗を理由に、App の作成が失敗する
      And GitHub のリポジトリに、App の鍵が登録されない

  @req-app_create-012
  Rule: `app_create` は、App の作成の後に鍵の登録に失敗すると、鍵の登録が完了した登録先と、残りの登録先に鍵を登録する方法をエラーで返す

    @component-integration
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
