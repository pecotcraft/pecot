Feature: 外部インタフェース

  @req-scenario-runs-external-interface-001
  Rule: シナリオの step が公式の GitHub MCP サーバと gh で実行する書き込みは、書き込み先がテスト環境のリポとボードでなければ、GitHub へ送る前に失敗とする。シナリオが作成したボードには書き込める

    @component-integration
    Scenario: テスト環境でないリポへの Issue の作成は、GitHub へ送らずに失敗する
      Given テスト環境のリポに `pecotcraft/pecot-sandbox` を指定している
      And シナリオの step が、公式の GitHub MCP サーバの `issue_write` で、`pecotcraft/pecot` に Issue を作成する
      When 開発者が次のコマンドで、テスト環境に書き込むシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then `issue_write` は GitHub に送られない
      And step は、テスト環境の外に書き込もうとしたことを表示して失敗する

    @component
    Scenario: テスト環境でないリポに gh で書き込もうとすると、実行せずに失敗する
      Given テスト環境のリポに `pecotcraft/pecot-sandbox` を指定している
      And シナリオの step が、`gh api -X POST repos/pecotcraft/pecot/issues` を実行する
      When 開発者が次のコマンドで、テスト環境に書き込むシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then step は、gh を実行する前に、テスト環境の外に書き込もうとしたことを表示して失敗する

    @component-integration
    Scenario: 書き込み先のリポの owner を指定していない書き込みは、GitHub へ送らずに失敗する
      Given テスト環境のリポに `pecotcraft/pecot-sandbox` を指定している
      And シナリオの step が、公式の GitHub MCP サーバの `add_issue_comment` を、owner を指定せずに呼び出す
      When 開発者が次のコマンドで、テスト環境に書き込むシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then `add_issue_comment` は GitHub に送られない
      And step は、owner が無いことを表示して失敗する

    @component-integration
    Scenario: テスト環境でないリポの読み取りは、GitHub に送る
      Given テスト環境のリポに `pecotcraft/pecot-sandbox` を指定している
      And シナリオの step が、公式の GitHub MCP サーバの `issue_read` で、`pecotcraft/pecot` の Issue を読み取る
      When 開発者が次のコマンドで、テスト環境に書き込むシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then `issue_read` は GitHub に送られ、step は成功する

    @component-integration
    Scenario: シナリオが作成したボードには書き込める
      Given テスト環境のリポに `pecotcraft/pecot-sandbox` を指定している
      And シナリオの step が、公式の GitHub MCP サーバの `projects_write` でボードを作成し、そのボードに項目を追加する
      When 開発者が次のコマンドで、テスト環境に書き込むシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then 2 つの `projects_write` は、どちらも GitHub に送られる

    @component-integration
    Scenario: テスト環境でないボードへの項目の追加は、GitHub へ送らずに失敗する
      Given テスト環境のリポに `pecotcraft/pecot-sandbox` を指定している
      And シナリオの step が、公式の GitHub MCP サーバの `projects_write` で、テスト環境でないボードに項目を追加する
      When 開発者が次のコマンドで、テスト環境に書き込むシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then `projects_write` は GitHub に送られない
      And step は、テスト環境の外に書き込もうとしたことを表示して失敗する

  @req-scenario-runs-external-interface-002
  Rule: テスト環境に書き込むシナリオは、題に実行ごとの接頭辞を付けて作成した Issue と PR を、シナリオの成否にかかわらず、終了時に閉じる。閉じられなければ、シナリオを失敗にする

    @component-integration
    Scenario: シナリオの終了時に、題に接頭辞のある Issue と PR を閉じる
      Given テスト環境のリポに、シナリオが題に実行ごとの接頭辞を付けて作成した Issue と PR が 1 件ずつある
      When 開発者が次のコマンドで、テスト環境に書き込むシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then Issue と PR を閉じる要求が、1 件ずつ GitHub に送られる

    @component-integration
    Scenario: Then が失敗したシナリオでも、終了時の片付けを実行する
      Given 終了時の片付けを登録し、Then が失敗するシナリオがある
      When 開発者が次のコマンドを実行する
        """
        node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE"
        """
      Then コマンドは失敗する
      And 終了時の片付けは実行されている

    @component-integration
    Scenario: 終了時の片付けが失敗すると、Then が成功していても、シナリオを失敗にする
      Given 失敗する終了時の片付けを登録し、Then が成功するシナリオがある
      When 開発者が次のコマンドを実行する
        """
        node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE"
        """
      Then コマンドは失敗する
      And 出力に、片付けの失敗の理由がある

  @req-scenario-runs-external-interface-003
  Rule: `scenario-runs` のどのコマンドも、結果を JSON で標準出力に出力する。失敗すると、理由を 1 行で標準エラー出力に出力し、終了コード 1 で終了する

    @system-integration
    Scenario: git のリポジトリの外で実行すると、理由を 1 行で出力し、終了コード 1 で終了する
      Given 開発者が、git のリポジトリの外のディレクトリにいる
      When 開発者が次のコマンドを実行する
        """
        node "$SCENARIO_RUNS" list
        """
      Then 標準出力には何も出力されない
      And 標準エラー出力に、`scenario-runs:` で始まる 1 行だけが出力される
      And 終了コードは 1 になる

    @system-integration
    Scenario: 存在しないコマンドを指定すると、使い方を 1 行で出力し、終了コード 1 で終了する
      Given 開発者が、git のリポジトリの中のディレクトリにいる
      When 開発者が次のコマンドを実行する
        """
        node "$SCENARIO_RUNS" show
        """
      Then 標準出力には何も出力されない
      And 標準エラー出力に、`scenario-runs:` で始まる 1 行だけが出力される
      And 終了コードは 1 になる

    @system-integration
    Scenario: list は、シナリオの一覧を JSON で標準出力に出力する
      Given 開発者が、eval のシナリオを 1 つ持つ git のリポジトリの中のディレクトリにいる
      When 開発者が次のコマンドを実行する
        """
        node "$SCENARIO_RUNS" list --project pecot-workflow
        """
      Then 標準出力は JSON として読み取れる
      And 終了コードは 0 になる
