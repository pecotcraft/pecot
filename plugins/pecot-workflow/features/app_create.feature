Feature: app_create

  GitHub App を作成し、鍵を GitHub の variable と secret に登録するツールです。App の鍵が必要なワークフローを導入するときに、エージェントが使用します。

  @req-app_create-001
  Rule: `name` を省くと、作成画面の App の名前を `pecot-workflow-<owner>` にする

    @component-integration
    Scenario: 組織 acme のリポで `name` を省くと、作成画面の App の名前が `pecot-workflow-acme` になる
      Given 利用者の gh のログインが組織 acme の owner で、組織 acme とリポ `acme/a` に `PECOT_WORKFLOW_APP_*` が登録されていない
      And 利用者の Claude Code が URL の elicitation を宣言している
      When エージェントが次の入力で `app_create` を呼び出し、利用者が提示された URL を開く
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then GitHub の作成画面に送信される manifest の `name` が `pecot-workflow-acme` になる

    @component-integration
    Scenario: `name` に `acme-board` を指定すると、作成画面の App の名前が `acme-board` になる
      Given 利用者の gh のログインが組織 acme の owner で、組織 acme とリポ `acme/a` に `PECOT_WORKFLOW_APP_*` が登録されていない
      And 利用者の Claude Code が URL の elicitation を宣言している
      When エージェントが次の入力で `app_create` を呼び出し、利用者が提示された URL を開く
        """
        {"repos": ["acme/a"], "owner_type": "organization", "name": "acme-board"}
        """
      Then GitHub の作成画面に送信される manifest の `name` が `acme-board` になる

  @req-app_create-002
  Rule: 鍵を `PECOT_WORKFLOW_APP_CLIENT_ID`・`PECOT_WORKFLOW_APP_PRIVATE_KEY` の名前で登録する

    @component-integration
    Scenario: 組織 acme の 2 つのリポのために、組織の secret と variable の `PECOT_WORKFLOW_APP_*` を 1 組作成する
      Given 組織 acme が有料のプランで、利用者の gh のログインが acme の owner になっている
      And 組織 acme とリポ `acme/a`・`acme/b` に `PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["acme/a", "acme/b"], "owner_type": "organization"}
        """
      Then 組織 acme の Actions に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が 1 つ登録される
      And 組織 acme の Actions に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が 1 つ登録される
      And 組織の鍵の公開先が `acme/a`・`acme/b` になる
      And 結果の `structuredContent` の `registered` が 1 件になる
      And その `variables` が `["PECOT_WORKFLOW_APP_CLIENT_ID"]`、`secrets` が `["PECOT_WORKFLOW_APP_PRIVATE_KEY"]` になる

    @component-integration
    Scenario: 個人のアカウントの `kohei/x` には、リポの secret と variable の `PECOT_WORKFLOW_APP_*` を作成する
      Given 利用者の gh のログインがリポ `kohei/x` の admin で、`kohei/x` に `PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["kohei/x"], "owner_type": "user"}
        """
      Then `kohei/x` の Actions に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が登録される
      And `kohei/x` の Actions に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録される

    @system
    Scenario: 組織の 2 つのリポを指定すると、組織の secret と variable に鍵が登録される
      Given 組織 acme が有料のプランで、利用者の gh のログインが acme の owner になっている
      And 組織 acme とリポ `acme/a`・`acme/b` に `PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["acme/a", "acme/b"], "owner_type": "organization"}
        """
      Then 組織 acme の Actions に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が 1 つ登録される
      And 組織 acme の Actions に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が 1 つ登録される
      And 組織の鍵の公開先が `acme/a`・`acme/b` になる
      And secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` に登録される値を、登録先の鍵で復号すると、App の秘密鍵と一致する

    @system
    Scenario: 個人のアカウントのリポを指定すると、リポの secret と variable に鍵が登録される
      Given 利用者の gh のログインがリポ `kohei/x` の admin で、`kohei/x` に `PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["kohei/x"], "owner_type": "user"}
        """
      Then `kohei/x` の Actions に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が登録される
      And `kohei/x` の Actions に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録される
      And secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` に登録される値を、登録先の鍵で復号すると、App の秘密鍵と一致する

  @req-app_create-003
  Rule: app_create は、gh を実行せずに、GitHub の REST API で variable と secret を登録する

    @component-integration
    Scenario: gh の secret と variable のコマンドを実行せずに、variable と secret が登録される
      Given 利用者の gh のログインがリポ `kohei/x` の admin で、`kohei/x` に `PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["kohei/x"], "owner_type": "user"}
        """
      Then `kohei/x` の Actions に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録される
      And `kohei/x` の Actions に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が登録される
      And `gh secret set` と `gh variable set` は実行されない

  @req-app_create-004
  Rule: `app_create` は、利用者が GitHub の作成画面で App を作成すると、App をリポにインストールする URL を返す。作成画面は、`owner_type` が `organization` なら組織の画面、`user` なら個人のアカウントの画面にする

    @component-integration
    Scenario: 組織 acme の作成画面で App を作成すると、App とインストールの URL を返す
      Given 利用者の gh のログインが組織 acme の owner で、組織 acme とリポ `acme/a` に `PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App `pecot-workflow-acme` を作成する
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 利用者が開いた作成画面の URL が、クエリを除いて `https://github.com/organizations/acme/settings/apps/new` になる
      And 結果の `app` の `html_url` が `https://github.com/apps/pecot-workflow-acme` になる
      And 結果の `install_url` が `https://github.com/apps/pecot-workflow-acme/installations/new` になる

    @component-integration
    Scenario: 個人のアカウント kohei のリポを指定すると、個人のアカウントの作成画面を開く
      Given 利用者の gh のログインがリポ `kohei/x` の admin で、`kohei/x` に `PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["kohei/x"], "owner_type": "user"}
        """
      Then 利用者が開いた作成画面の URL が、クエリを除いて `https://github.com/settings/apps/new` になる

  @req-app_create-005
  Rule: `app_create` は、GitHub Free の組織の private のリポと、`registration` が `repository` のリポの鍵を、リポの Actions に登録する

    @component-integration
    Scenario: GitHub Free の組織の private のリポと public のリポを指定すると、private のリポだけに、リポの鍵を登録する
      Given 組織 acme が GitHub Free のプランで、private のリポ `acme/a` と public のリポ `acme/b` がある
      And 利用者の gh のログインが組織 acme の owner で、`PECOT_WORKFLOW_APP_*` はどこにも登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["acme/a", "acme/b"], "owner_type": "organization"}
        """
      Then 組織 acme の Actions に鍵が登録され、その鍵の公開先が `acme/b` だけになる
      And `acme/a` の Actions に鍵が登録される
      And 結果の `registered` が、組織とリポ `acme/a` の 2 件になる

    @component-integration
    Scenario: GitHub Free の組織の private のリポだけを指定すると、組織に別の App の鍵があっても、リポに鍵を登録する
      Given 組織 acme が GitHub Free のプランで、private のリポ `acme/a` に `PECOT_WORKFLOW_APP_*` が登録されていない
      And 組織 acme には、別の App の `PECOT_WORKFLOW_APP_CLIENT_ID` が登録されている
      And 利用者の gh のログインが組織 acme の owner で、トークンに `admin:org` のスコープが無い
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then `acme/a` の Actions に鍵が登録され、組織 acme の鍵は変更されない

    @component-integration
    Scenario: 組織のリポで registration に repository を指定すると、リポごとに鍵を登録する
      Given 組織 acme が有料のプランで、利用者の gh のログインがリポ `acme/a`・`acme/b` の admin になっている
      And `acme/a`・`acme/b` に `PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["acme/a", "acme/b"], "owner_type": "organization", "registration": "repository"}
        """
      Then `acme/a` と `acme/b` の Actions に、鍵が 1 組ずつ登録される
      And 組織 acme の Actions に、鍵は登録されない

    @system-integration @github @sandbox-exclusive
    Scenario: registration に repository を指定すると、GitHub のリポの secret と variable に鍵が登録される
      Given テスト環境のリポの Actions に、`PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub の作成画面で App を作成すると、GitHub がテスト用の App の鍵を返す
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["$PECOT_SANDBOX_REPOSITORY"], "owner_type": "organization", "registration": "repository"}
        """
      Then テスト環境のリポの Actions に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が登録される
      And テスト環境のリポの Actions に、App の client ID を値に持つ variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録される
      And 結果の `structuredContent` の `registered` が 1 件になる

  @req-app_create-006
  Rule: `app_create` は、App の秘密鍵を結果に出力せず、暗号化した値だけを GitHub に送信する

    @component-integration
    Scenario: App を作成しても、結果に秘密鍵を含めず、登録先の公開鍵で暗号化した値を送信する
      Given 利用者の gh のログインが組織 acme の owner で、組織 acme とリポ `acme/a` に `PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 結果に App の秘密鍵が含まれない
      And GitHub に送信される値は、暗号化されていない秘密鍵を含まない
      And secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` に登録される値を、登録先の鍵で復号すると、App の秘密鍵と一致する

    @component-integration
    Scenario: 鍵の登録に失敗しても、結果に秘密鍵を含めない
      Given 利用者の gh のログインが組織 acme の owner で、組織 acme とリポ `acme/a` に `PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、組織 acme の secret の登録を 403 で拒否する
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 結果の `isError` が true で、結果に App の秘密鍵が含まれない

  @req-app_create-007
  Rule: `app_create` は、クライアントが URL の elicitation に対応していないと、作成画面の URL を提示せずに、Claude Code で実行する案内をエラーで返す

    @component-integration
    Scenario: URL の elicitation に対応していないクライアントから呼び出すと、Claude Code で実行する案内を返す
      Given MCP のクライアントが、URL の elicitation への対応を宣言していない
      When クライアントが次の入力で `app_create` を呼び出す
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 結果の `isError` が true で、`kind` が `preflight-failed`、問題の `code` が `elicitation-unsupported` になる
      And 問題の `message` に、Claude Code のセッションで `app_create` を呼び出すことが記載される

  @req-app_create-008
  Rule: `app_create` は、`repos` が同じ owner の 1 つ以上の `owner/repo` でないと、作成画面の URL を提示せずに、リポの形式の案内をエラーで返す

    @component-integration
    Scenario: repos が空か、owner の無いリポを含むと、リポの形式を案内する
      Given 利用者の Claude Code が URL の elicitation を宣言している
      When エージェントが `app_create` を次の入力で 1 回ずつ呼び出す
        """
        {"repos": [], "owner_type": "organization"}
        {"repos": ["acme/a", "b"], "owner_type": "organization"}
        """
      Then どちらの結果も `isError` が true で、`kind` が `invalid-input`、問題の `code` が `invalid-repos` になる
      And 問題の `message` に、同じ owner のリポを `owner/repo` の形式で 1 つ以上指定することが記載される
      And 作成画面の URL は提示されない

  @req-app_create-009
  Rule: `app_create` は、利用者の gh のログインに鍵の登録に必要な権限が無いと、作成画面の URL を提示せずに、必要な権限をエラーで返す

    @component-integration
    Scenario: 組織の owner でないと、組織の owner に依頼する案内を返す
      Given 利用者の gh のログインが、組織 acme の member で、owner ではない
      When エージェントが次の入力で `app_create` を呼び出す
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 作成画面の URL は提示されず、結果の `kind` が `preflight-failed`、問題の `code` が `permission-missing` になる
      And 問題の `message` に、組織の owner に `app_create` の呼び出しを依頼することが記載される

    @component-integration
    Scenario: gh のトークンに admin:org のスコープが無いと、スコープを追加するコマンドを案内する
      Given 組織 acme が有料のプランで、利用者の gh のログインが acme の owner になっている
      And gh のトークンに `admin:org` のスコープが無い
      When エージェントが次の入力で `app_create` を呼び出す
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 作成画面の URL は提示されず、結果の `kind` が `preflight-failed`、問題の `code` が `permission-missing` になる
      And 問題の `message` に、`gh auth refresh -s admin:org` の実行が記載される

    @component-integration
    Scenario: 鍵を登録するリポの admin でないと、リポの admin に依頼する案内を返す
      Given 利用者の gh のログインが、リポ `kohei/x` の admin ではない
      When エージェントが次の入力で `app_create` を呼び出す
        """
        {"repos": ["kohei/x"], "owner_type": "user"}
        """
      Then 作成画面の URL は提示されず、結果の `kind` が `preflight-failed`、問題の `code` が `permission-missing` になる
      And 問題の `message` に、`kohei/x` の admin に `app_create` の呼び出しを依頼することが記載される

  @req-app_create-010
  Rule: `app_create` は、鍵を登録する組織か `repos` のリポに `PECOT_WORKFLOW_APP_*` があると、作成画面の URL を提示せずに、対処の方法をエラーで返す

    @component-integration
    Scenario: 組織に `PECOT_WORKFLOW_APP_CLIENT_ID` があると、App を作成せずに、問題の `code` が `already-registered` になる
      Given 組織 acme に variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録されている
      When エージェントが次の入力で `app_create` を呼び出す
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 作成画面の URL を提示しない
      And 結果の `isError` が true で、`structuredContent` の `problems` が 1 件になる
      And その問題の `code` が `already-registered` で、`message` が `PECOT_WORKFLOW_APP_CLIENT_ID` を名指しする

    @component-integration
    Scenario: 組織に secret だけがあると、secret を上書きせずに、使用していない鍵の削除を案内する
      Given 組織 acme が有料のプランで、利用者の gh のログインが acme の owner になっている
      And 組織 acme に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` は無く、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が登録されている
      When エージェントが次の入力で `app_create` を呼び出す
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 作成画面の URL は提示されず、結果の `kind` が `preflight-failed`、問題の `code` が `already-registered` になる
      And 問題の `message` に、使用していない `PECOT_WORKFLOW_APP_*` を組織から削除して、`app_create` をもう一度呼び出すことが記載される

    @component-integration
    Scenario: 組織の鍵の公開先のリポに secret があると、リポの鍵が組織の鍵より優先されることを案内する
      Given 組織 acme が有料のプランで、利用者の gh のログインが acme の owner になっている
      And 組織 acme に鍵は無く、リポ `acme/a` に secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が登録されている
      When エージェントが次の入力で `app_create` を呼び出す
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 作成画面の URL は提示されず、結果の `kind` が `preflight-failed`、問題の `code` が `already-registered` になる
      And 問題の `message` に、リポの鍵が組織の鍵より優先されることと、リポの鍵の削除が記載される

    @component-integration
    Scenario: 個人のアカウントのリポに variable があると、鍵を上書きせずに、リポの除外か鍵の削除を案内する
      Given 利用者の gh のログインがリポ `kohei/x` の admin で、`kohei/x` に variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録されている
      When エージェントが次の入力で `app_create` を呼び出す
        """
        {"repos": ["kohei/x"], "owner_type": "user"}
        """
      Then 作成画面の URL は提示されず、結果の `kind` が `preflight-failed`、問題の `code` が `already-registered` になる
      And 問題の `message` に、`repos` からの `kohei/x` の除外と、`kohei/x` の鍵の削除が記載される

  @req-app_create-011
  Rule: `app_create` は、作成画面の URL を提示した後に App の鍵を取得できないと、鍵を登録せずに、対処の方法をエラーで返す

    @component-integration
    Scenario: 利用者が URL を開くことを拒否すると、もう一度呼び出す案内を返す
      Given 利用者の gh のログインが組織 acme の owner で、組織 acme とリポ `acme/a` に `PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、利用者が URL を開くことを拒否する
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 鍵は登録されず、結果の `kind` が `aborted`、問題の `code` が `declined` になる
      And 問題の `message` に、`app_create` をもう一度呼び出し、作成画面を開くことが記載される

    @component-integration
    Scenario: 作成画面で App を作成しないまま 10 分を経過すると、作成した App がある場合の削除を案内する
      Given 利用者の gh のログインが組織 acme の owner で、組織 acme とリポ `acme/a` に `PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面を開き、App を作成せずに Claude Code で続行し、URL の提示から 10 分を経過する
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 鍵は登録されず、結果の `kind` が `other`、問題の `code` が `timeout` になる
      And 問題の `message` に、App を削除する設定画面 `https://github.com/organizations/acme/settings/apps` が記載される

    @component-integration
    Scenario: GitHub からのリダイレクトの state が一致しないと、一時コードを使用しない
      Given 利用者の gh のログインが組織 acme の owner で、組織 acme とリポ `acme/a` に `PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、作成画面に送信した値と異なる `state` のリダイレクトが、ブラウザから届く
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 一時コードは App の鍵に交換されず、鍵は登録されない
      And 結果の `kind` が `other`、問題の `code` が `state-mismatch` になる
      And 問題の `message` に、App を削除する設定画面 `https://github.com/organizations/acme/settings/apps` が記載される

    @component-integration
    Scenario: GitHub が一時コードの交換を拒否すると、作成した App の削除を案内する
      Given 利用者の gh のログインが組織 acme の owner で、組織 acme とリポ `acme/a` に `PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、一時コードの交換に 404 を返す
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 鍵は登録されず、結果の `kind` が `github-api`、問題の `code` が `conversion-failed` になる
      And 問題の `message` に、App を削除する設定画面 `https://github.com/organizations/acme/settings/apps` が記載される

    @system
    Scenario: GitHub が一時コードを 404 で拒否すると、鍵を登録せずに conversion-failed を返す
      Given 利用者の gh のログインが組織 acme の owner で、組織 acme とリポ `acme/a` に `PECOT_WORKFLOW_APP_*` が登録されていない
      And GitHub が、一時コードの交換に 404 を返す
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する
        """
        {"repos": ["acme/a"], "owner_type": "organization"}
        """
      Then 結果の `isError` が true で、`kind` が `github-api`、問題の `code` が `conversion-failed` になる
      And 組織 acme とリポ `acme/a` の Actions に、鍵は登録されない

    @system-integration @github
    Scenario: 無効な一時コードを GitHub に送信すると、鍵を登録せずに conversion-failed を返す
      Given テスト環境のリポの Actions に、`PECOT_WORKFLOW_APP_*` が登録されていない
      When エージェントが次の入力で `app_create` を呼び出し、無効な一時コードのリダイレクトが、ブラウザから届く
        """
        {"repos": ["$PECOT_SANDBOX_REPOSITORY"], "owner_type": "organization", "registration": "repository"}
        """
      Then 結果の `isError` が true で、`kind` が `github-api`、問題の `code` が `conversion-failed` になる
      And テスト環境のリポの Actions に、鍵は登録されない

  @req-app_create-012
  Rule: `app_create` は、App の作成の後に鍵の登録に失敗すると、鍵の登録が完了した登録先と、残りの登録先に鍵を登録する方法をエラーで返す

    @component-integration
    Scenario: 組織への登録の後にリポへの登録に失敗すると、組織の鍵と、リポに鍵を登録する手順を返す
      Given 組織 acme が GitHub Free のプランで、private のリポ `acme/a` と public のリポ `acme/b` がある
      And 利用者の gh のログインが組織 acme の owner で、`PECOT_WORKFLOW_APP_*` はどこにも登録されていない
      And GitHub が、`acme/a` の secret の登録を 403 で拒否する
      When エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App `pecot-workflow-acme` を作成する
        """
        {"repos": ["acme/a", "acme/b"], "owner_type": "organization"}
        """
      Then 結果の `isError` が true で、`kind` が `partial-failure`、問題の `code` が `register-failed` になる
      And 結果の `registered` が、組織 acme の 1 件になる
      And 問題の `message` に、秘密鍵を作成し直す次の設定画面が記載される
        """
        https://github.com/organizations/acme/settings/apps/pecot-workflow-acme
        """
      And 問題の `message` に、App の client ID と、鍵を登録するリポ `acme/a` が記載される
