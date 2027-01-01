Feature: 外部インタフェース

  @req-scenario-runs-external-interface-001
  Rule: シナリオの step が公式の GitHub MCP サーバと gh で実行する書き込みは、書き込み先がテスト環境のリポとボードでなければ、GitHub へ送る前に失敗とする。シナリオが作成したボードには書き込める

    @component-integration @scenario-scenario-runs-external-interface-001
    Scenario: GitHub MCP サーバでテスト環境でないリポジトリに Issue を作成すると、GitHub へ送信せずに失敗する
      Given テスト環境のリポジトリが指定されている
      And シナリオに、GitHub MCP サーバで、テスト環境でないリポジトリに Issue を作成する操作がある
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then Issue の作成が、GitHub に送信されない
      And シナリオが、テスト環境の外への書き込みを理由に失敗する

    @component @scenario-scenario-runs-external-interface-002
    Scenario: gh でテスト環境でないリポジトリに Issue を作成すると、gh を実行せずに失敗する
      Given テスト環境のリポジトリが指定されている
      And シナリオに、gh で、テスト環境でないリポジトリに Issue を作成する操作がある
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then シナリオが、gh の実行の前に、テスト環境の外への書き込みを理由に失敗する

    @component-integration @scenario-scenario-runs-external-interface-003
    Scenario: 書き込み先のリポジトリの owner を指定せずにコメントを投稿すると、GitHub へ送信せずに失敗する
      Given テスト環境のリポジトリが指定されている
      And シナリオに、書き込み先のリポジトリの owner を指定せずに、Issue にコメントを投稿する操作がある
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then コメントの投稿が、GitHub に送信されない
      And シナリオが、owner が指定されていないことを理由に失敗する

    @component-integration @scenario-scenario-runs-external-interface-004
    Scenario: テスト環境でないリポジトリの Issue を読み取ると、GitHub に送信する
      Given テスト環境のリポジトリが指定されている
      And シナリオに、テスト環境でないリポジトリの Issue を読み取る操作がある
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then Issue の読み取りが、GitHub に送信される
      And シナリオが成功する

    @component-integration @scenario-scenario-runs-external-interface-005
    Scenario: シナリオが作成したボードに項目を追加すると、GitHub に送信する
      Given テスト環境のリポジトリが指定されている
      And シナリオに、ボードを作成し、そのボードに項目を追加する操作がある
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then ボードの作成と項目の追加が、どちらも GitHub に送信される
      And シナリオが成功する

    @component-integration @scenario-scenario-runs-external-interface-006
    Scenario: テスト環境でないボードに項目を追加すると、GitHub へ送信せずに失敗する
      Given テスト環境のリポジトリが指定されている
      And シナリオに、テスト環境でないボードに項目を追加する操作がある
      When 開発者が、テスト環境に書き込むシナリオを実行する
      Then 項目の追加が、GitHub に送信されない
      And シナリオが、テスト環境の外への書き込みを理由に失敗する

  @req-scenario-runs-external-interface-002
  Rule: テスト環境に書き込むシナリオは、題に実行ごとの接頭辞を付けて作成した Issue と PR を、シナリオの成否にかかわらず、終了時に閉じる。閉じられなければ、シナリオを失敗にする

    @component-integration @scenario-scenario-runs-external-interface-007
    Scenario: シナリオが Issue と PR を 1 件ずつ作成していると、終了時に、作成した Issue と PR を閉じる
      Given テスト環境に、シナリオが題に実行ごとの接頭辞を付けて作成した Issue がある
      And テスト環境に、シナリオが題に実行ごとの接頭辞を付けて作成した PR がある
      When テスト環境に書き込むシナリオが終了する
      Then 作成した Issue と PR が、どちらも閉じられる

    @component-integration @scenario-scenario-runs-external-interface-008
    Scenario: 終了時の片付けがあるシナリオの Then が失敗しても、片付けを実行する
      Given 終了時の片付けがあり、Then が失敗するシナリオがある
      When 開発者が、シナリオを実行する
      Then 実行が失敗する
      And 終了時の片付けが実行される

    @component-integration @scenario-scenario-runs-external-interface-009
    Scenario: 終了時の片付けが失敗すると、Then が成功していても、シナリオを失敗にする
      Given 終了時の片付けが失敗し、Then が成功するシナリオがある
      When 開発者が、シナリオを実行する
      Then 実行が失敗する
      And 片付けの失敗の理由が表示される

  @req-scenario-runs-external-interface-003
  Rule: `scenario-runs` のどのコマンドも、結果を JSON で標準出力に出力する。失敗すると、理由を 1 行で標準エラー出力に出力し、終了コード 1 で終了する

    @system-integration @scenario-scenario-runs-external-interface-010
    Scenario: git のリポジトリの外でシナリオの一覧を取得すると、理由を 1 行で出力し、終了コード 1 で終了する
      Given 開発者が、git のリポジトリの外のディレクトリにいる
      When 開発者が、シナリオの一覧を取得する
      Then 標準出力に、何も出力されない
      And 標準エラー出力に、失敗の理由が 1 行だけ出力される
      And 終了コードが 1 になる

    @system @scenario-scenario-runs-external-interface-011
    Scenario: 存在しないコマンドを実行すると、使い方を 1 行で出力し、終了コード 1 で終了する
      Given 開発者が、git のリポジトリのディレクトリにいる
      When 開発者が、存在しないコマンドを実行する
      Then 標準出力に、何も出力されない
      And 標準エラー出力に、コマンドの使い方が 1 行だけ出力される
      And 終了コードが 1 になる

    @system @scenario-scenario-runs-external-interface-012
    Scenario: eval のシナリオが 1 つあるリポジトリでシナリオの一覧を取得すると、一覧を JSON で標準出力に出力する
      Given 開発者が、eval のシナリオが 1 つある git のリポジトリのディレクトリにいる
      When 開発者が、pecot-workflow のシナリオの一覧を取得する
      Then 標準出力に、シナリオ 1 件の一覧が JSON で出力される
      And 終了コードが 0 になる
