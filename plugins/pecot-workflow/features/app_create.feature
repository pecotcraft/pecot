Feature: app_create
  保守者と利用者は、app_create で作成した App の名前と鍵の名前から、pecot-workflow のものだと読み取りたい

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
