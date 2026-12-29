Feature: 情報セキュリティ

  @req-ci-information-security-001
  Rule: MCP サーバの npm パッケージは、利用者に配布しない MCP サーバのソースコード・ソースマップ・証明書を含まない

    @system-integration
    Scenario: pecot-tools の npm パッケージの中身に、ソースコードとソースマップと証明書がない
      Given HEAD に pecot-tools のリリースのタグがない
      And pecot-tools の開発版の脆弱性の確認が正常終了している
      When `publish-npm.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --dry-run` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --dry-run --skip-build
        """
      Then 中身の一覧に、`cli/src/` のファイルと、拡張子が `.map`・`.pem` のファイルがない

    @system
    Scenario: build がソースマップを出力すると、ソースマップを除いて npm パッケージを作成する
      Given pecot-tools の build が、`cli/dist/main.js` と `cli/dist/main.js.map` を出力する
      And pecot-tools の開発版の脆弱性の確認が、正常終了している
      When `publish-npm.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --dry-run` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --dry-run
        """
      Then npm パッケージの中身の一覧に、`cli/dist/main.js` が表示される
      And npm パッケージの中身の一覧に、`cli/dist/main.js.map` が表示されない

  @req-ci-information-security-002
  Rule: ドキュメントサイトは、このリポジトリの、ドキュメントサイトとテストレポートのワークフローの実行が作成した内容だけを公開する

    @system-integration @github
    Scenario: 保管用のブランチが存在しないと、ブランチを作成し、main の実行が作成した開発版を保管する
      Given GitHub のリポジトリに、保管用のブランチ `pages-store` が存在しない
      And main の `pages-build.yml` の実行が、開発版の内容を artifact として保存している
      When `pages-deploy.yml` が、その実行の完了を受け取る
        """
        {"workflow_run": {"id": $RUN_ID, "path": ".github/workflows/pages-build.yml", "event": "push", "head_sha": "$HEAD"}}
        """
      Then `pages-store` が作成され、開発版の内容が保管される

    @system-integration
    Scenario: fork のリポジトリの実行が作成した内容は、保管しない
      Given `pages-build.yml` の実行の `head_repository` が、fork のリポジトリになっている
      When `pages-deploy.yml` が、その実行の完了を受け取る
        """
        {"workflow_run": {"path": ".github/workflows/pages-build.yml", "event": "push", "head_sha": "$C2"}}
        """
      Then 「head_repository がこのリポではありません」と概要に表示される
      And 保管用のブランチの内容が変わらない

    @system-integration
    Scenario: 名前が同じで、ファイルが別のワークフローの実行が作成した内容は、保管しない
      Given 実行のワークフローの名前が、`pages-build` になっている
      And そのワークフローのファイルが、`pages-build.yml` と `test-report.yml` のどちらでもない
      When `pages-deploy.yml` が、その実行の完了を受け取る
        """
        {"workflow_run": {"event": "push", "head_sha": "$C2"}}
        """
      Then 「workflow の path が」で始まる理由が、概要に表示される
      And 保管用のブランチの内容が変わらない

  @req-ci-information-security-003
  Rule: MCP サーバのリリースは、もし npm パッケージと一緒に利用者の環境へインストールされるパッケージに、重大度が high 以上の脆弱性があるなら、中止される

    @system-integration
    Scenario: pecot-tools の npm パッケージと一緒にインストールされるパッケージが、重大度が high の脆弱性を持つと、リリースが失敗する
      Given main に、pecot-tools と pecot-coordinator の version plan がある
      And pecot-tools の npm パッケージと一緒にインストールされるパッケージが、重大度が high の脆弱性を持つ
      When 開発者が、version plan のあるコミットで、`release.yml` を本番で実行する
        """
        {"dry-run": false}
        """
      Then 失敗として終了し、脆弱性のあるパッケージの名前と、advisory の ID がログに表示される
      And pecot-tools のリリースのコミットとタグが作成されない
      And 同じ実行でリリースする pecot-coordinator のリリースのコミットとタグも作成されない

    @system-integration
    Scenario: pecot-workflow の npm パッケージと一緒にインストールされるパッケージが、重大度が high の脆弱性を持つと、リリースが失敗する
      Given main に、pecot-workflow の version plan がある
      And pecot-workflow の npm パッケージと一緒にインストールされるパッケージが、重大度が high の脆弱性を持つ
      When 開発者が、version plan のあるコミットで、`release.yml` を本番で実行する
        """
        {"dry-run": false}
        """
      Then 失敗として終了し、脆弱性のあるパッケージの名前と、advisory の ID がログに表示される
      And pecot-workflow のリリースのコミットとタグが作成されない

    @system-integration
    Scenario: pecot-tools の npm パッケージと一緒にインストールされるパッケージが、重大度が moderate の脆弱性だけを持つと、リリースが続行される
      Given main に、pecot-tools の version plan がある
      And pecot-tools の npm パッケージと一緒にインストールされるパッケージが、重大度が moderate の脆弱性だけを持つ
      When 開発者が、version plan のあるコミットで、`release.yml` を本番で実行する
        """
        {"dry-run": false}
        """
      Then リリースが続行され、moderate の脆弱性があるパッケージの件数がログに表示される

    @system-integration
    Scenario: pecot-visual の npm パッケージと一緒にインストールされるパッケージが、重大度が high の脆弱性を持つと、パッケージと advisory を表示して失敗する
      Given `.nx/version-plans` に、pecot-visual の version plan がある
      And pecot-visual の npm パッケージと一緒にインストールされるパッケージが、重大度が high の脆弱性を持つ
      When `release.yml` が `bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual` を実行する
        """
        bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual --dist="$DIST" --runtime-dist="$RUNTIME_DIST" --plans-dir="$PLANS_DIR" --registry="$REGISTRY"
        """
      Then 終了コードが 1 になる
      And 脆弱性のあるパッケージの名前と、advisory の ID が表示される

    @system-integration
    Scenario: pecot-visual の npm パッケージと一緒にインストールされるパッケージが、重大度が moderate の脆弱性だけを持つと、件数を表示して正常終了する
      Given `.nx/version-plans` に、pecot-visual の version plan がある
      And pecot-visual の npm パッケージと一緒にインストールされるパッケージが、重大度が moderate の脆弱性だけを持つ
      When `release.yml` が `bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual` を実行する
        """
        bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual --dist="$DIST" --runtime-dist="$RUNTIME_DIST" --plans-dir="$PLANS_DIR" --registry="$REGISTRY"
        """
      Then 終了コードが 0 になり、moderate の脆弱性があるパッケージの件数が表示される

    @system
    Scenario: pecot-visual が実行時にインストールする vite で high の脆弱性が見つかると、vite と advisory の ID を表示して失敗する
      Given `.nx/version-plans` に、pecot-visual の version plan がある
      And 重大度が high の advisory が、pecot-visual が実行時にインストールする `vite` で公開されている
      When `release.yml` が `bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual` を実行する
        """
        bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual
        """
      Then 終了コード 1 で終了する
      And `vite` と、advisory の ID が表示される

  @req-ci-information-security-012
  Rule: MCP サーバのリリースは、開発者が例外のリストに登録した脆弱性を、中止の条件に含めない

    @system-integration
    Scenario: 重大度が high の脆弱性が、例外として登録されていると、正常終了する
      Given `.nx/version-plans` に、pecot-visual の version plan がある
      And pecot-visual が実行時にインストールするパッケージの `picomatch` に、重大度が high の advisory `GHSA-fc5q-39xc-vjpf` がある
      And ほかに、重大度が high 以上の脆弱性がない
      And 例外のリスト（`audit-exceptions.json`）に、`picomatch` の `GHSA-fc5q-39xc-vjpf` が登録されている
      When `release.yml` が `bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual` を実行する
        """
        bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual --dist="$DIST" --runtime-dist="$RUNTIME_DIST" --plans-dir="$PLANS_DIR" --registry="$REGISTRY"
        """
      Then 終了コードが 0 になり、除外した advisory の ID とパッケージの名前が表示される

  @req-ci-information-security-004
  Rule: MCP サーバのリリースは、もし npm パッケージと一緒にインストールされるパッケージの脆弱性の情報を npm のレジストリから取得できないなら、中止される

    @system-integration
    Scenario: pecot-tools のリリースで、脆弱性の情報を取得する npm のレジストリに接続できないと、リリースが失敗する
      Given main に、pecot-tools の version plan がある
      And 脆弱性の情報を取得する npm のレジストリが、接続を拒否する
      When 開発者が、version plan のあるコミットで、`release.yml` を本番で実行する
        """
        {"dry-run": false}
        """
      Then 失敗として終了し、脆弱性の情報を取得できなかったことがログに表示される
      And pecot-tools のリリースのコミットとタグが作成されない

    @system-integration
    Scenario: pecot-visual のリリースで、脆弱性の情報を取得する npm のレジストリに接続できないと、失敗する
      Given `.nx/version-plans` に、pecot-visual の version plan がある
      And 脆弱性の情報を取得する npm のレジストリが、接続を拒否する
      When `release.yml` が `bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual` を実行する
        """
        bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual --dist="$DIST" --runtime-dist="$RUNTIME_DIST" --plans-dir="$PLANS_DIR" --registry="$REGISTRY"
        """
      Then 終了コードが 1 になり、「監査未実施のため中止」と表示される

    @system-integration
    Scenario: npm のレジストリが脆弱性の情報を提供していないと、失敗する
      Given `.nx/version-plans` に、pecot-visual の version plan がある
      And 脆弱性の情報を取得する npm のレジストリが、どのパッケージにも脆弱性を返さない
      When `release.yml` が `bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual` を実行する
        """
        bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual --dist="$DIST" --runtime-dist="$RUNTIME_DIST" --plans-dir="$PLANS_DIR" --registry="$REGISTRY"
        """
      Then 終了コードが 1 になり、「監査未実施のため中止」と表示される

    @system
    Scenario: npm audit が接続のエラーで終了すると、エラーを表示して失敗する
      Given `.nx/version-plans` に、pecot-visual の version plan がある
      And npm のレジストリに接続できず、`npm audit` が `ECONNREFUSED` のエラーで終了する
      When `release.yml` が `bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual` を実行する
        """
        bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual
        """
      Then 終了コード 1 で終了する
      And 「監査未実施のため中止」が表示される

  @req-ci-information-security-005
  Rule: MCP サーバのリリースの処理は、もし npm パッケージと一緒にインストールされるパッケージのバージョンが脆弱性の確認の後で変わっているなら、npm パッケージを公開しない

    @system-integration
    Scenario Outline: <plugin> の脆弱性の確認の後で、一緒にインストールされるパッケージのバージョンが変わると、npm パッケージを Release へ添付せず、失敗する
      Given <plugin> のバージョンが、1.2.3 になっている
      And HEAD に、タグ `<plugin>-v1.2.3` と、そのタグの Release がある
      And <plugin> のリリースの前の脆弱性の確認が正常終了している
      And 確認の後に、一緒にインストールされるパッケージのバージョンが、npm で更新された
      When `release.yml` が `bash plugins/<plugin>/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/<plugin>/cli/bin/publish-mcp-dist.sh --skip-build
        """
      Then 終了コードが 1 になり、確認した依存と npm パッケージの依存の不一致が表示される
      And 比較した npm パッケージの依存が、確認の時点の依存と一致する
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

      Examples:
        | plugin         |
        | pecot-tools    |
        | pecot-workflow |
        | pecot-visual   |

    @system
    Scenario: 脆弱性の確認の後で zod のバージョンが更新されると、npm パッケージを Release に添付せず、失敗する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And HEAD に、タグ `pecot-tools-v1.2.3` と、そのタグの Release がある
      And pecot-tools のリリースの前の脆弱性の確認が、zod の 4.6.7 で正常終了している
      And 確認の後に、npm の zod の最新のバージョンが 4.6.8 になった
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh
        """
      Then 終了コード 1 で終了する
      And 「監査した依存ツリーと配布ツリーが一致しません」が表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

  @req-ci-information-security-006
  Rule: MCP サーバの開発版の公開は、一緒にインストールされるパッケージが、重大度が high 以上の脆弱性を持っていても中止されず、件数を警告として表示する

    @system-integration
    Scenario: pecot-tools の開発版の公開で、一緒にインストールされるパッケージが high の脆弱性を持つと、警告を表示して公開する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And main に、pecot-tools のファイルだけを変更した commit が push された
      And pecot-tools の npm パッケージと一緒にインストールされるパッケージのうち 1 件が、重大度が high の脆弱性を持つ
      When GitHub が、main への push で `publish-npm.yml` を起動する
        """
        {"event_name": "push", "ref": "refs/heads/main", "run_number": 57}
        """
      Then 警告に、high 以上の脆弱性のあるパッケージの件数として 1 件と表示される
      And `@pecot/tools-mcp` の `1.2.4-dev.57` が、dist-tag `next` で公開される

    @system-integration
    Scenario: pecot-visual の開発版の脆弱性の確認で `--dev` を指定すると、high の脆弱性があっても正常終了する
      Given pecot-visual の npm パッケージと一緒にインストールされるパッケージのうち 1 件が、重大度が high の脆弱性を持つ
      When `publish-npm.yml` が `bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual --dev` を実行する
        """
        bash libs/ci/bin/audit-mcp-dist.sh --plugin=pecot-visual --dev --dist="$DIST" --runtime-dist="$RUNTIME_DIST" --registry="$REGISTRY"
        """
      Then 終了コードが 0 になり、警告に、high 以上の脆弱性のあるパッケージの件数として 1 件と表示される

  @req-ci-information-security-007
  Rule: MCP サーバの npm パッケージは、このリポジトリの main とリリースのタグから実行した `publish-npm.yml` だけが npm に公開し、利用者は公開元を npm で確認できる

    @system
    Scenario: 正式版を公開すると、利用者が npm で公開元のリポジトリとワークフローを確認できる
      Given タグ `pecot-tools-v1.2.3` の Release に、バージョンが 1.2.3 の `@pecot/tools-mcp` の npm パッケージが添付されている
      And npm に、`@pecot/tools-mcp` の 1.2.3 が公開されていない
      When リリースの処理が、`tag` に `pecot-tools-v1.2.3` を指定して `publish-npm.yml` を起動する
        """
        {"event_name": "workflow_dispatch", "ref": "refs/tags/pecot-tools-v1.2.3", "inputs": {"tag": "pecot-tools-v1.2.3"}}
        """
      Then npm に、`@pecot/tools-mcp` の 1.2.3 が、dist-tag `latest` で公開される
      And 公開の job が、公開元の証明（provenance）を記録する OIDC の権限と、Environment `npm-publish` を指定している

    @system
    Scenario: リポジトリが private のときは、公開せずに失敗する
      Given タグ `pecot-tools-v1.2.3` の Release に、バージョンが 1.2.3 の `@pecot/tools-mcp` の npm パッケージが添付されている
      And npm に、`@pecot/tools-mcp` の 1.2.3 が公開されていない
      And リポジトリが private になっている
      When リリースの処理が、`tag` に `pecot-tools-v1.2.3` を指定して `publish-npm.yml` を起動する
        """
        {"event_name": "workflow_dispatch", "ref": "refs/tags/pecot-tools-v1.2.3", "inputs": {"tag": "pecot-tools-v1.2.3"}}
        """
      Then 失敗として終了し、npm に `@pecot/tools-mcp` の 1.2.3 が公開されない

  @req-ci-information-security-008
  Rule: ボードを同期する Lambda は、署名が webhook の secret と一致しない要求では、ワークフローを起動しない

    @system
    Scenario: ほかの App の secret で署名した要求では、ワークフローを起動しない
      Given 要求の署名が、security-alerts の App の secret で作成されている
      When その要求が、`/dependabot-prs` に送信される
        """
        POST /dependabot-prs
        X-GitHub-Event: pull_request
        """
      Then ワークフローは起動されない
      And Lambda が、状態コード 401 と `invalid signature` を返す

  @req-ci-information-security-009
  Rule: ボードを同期する Lambda は、token・エラーメッセージ・webhook の本文を、ログに出力しない。本文のうち、`action` と alert の番号だけは出力する

    @system
    Scenario: ワークフローの起動に失敗しても、token とエラーメッセージをログに出力しない
      Given GitHub が、ワークフローの起動の要求に状態コード 500 を返す
      When GitHub が、このリポジトリの `dependabot_alert` のイベントを `/security-alerts` に送信する
        """
        POST /security-alerts
        X-GitHub-Event: dependabot_alert
        """
      Then ログに、失敗した段階 `dispatch` と状態コード 500 が出力される
      And ログに、token とエラーメッセージが出力されない

  @req-ci-information-security-010
  Rule: PR で main に追加する変更は、CodeQL が Actions・JavaScript と TypeScript・Python のコードの解析を完了した変更だけにする

  @req-ci-information-security-011
  Rule: 開発コンテナのイメージの build は、checksum が一致しない actionlint を配置せずに、失敗する

    @system
    Scenario: 取得した actionlint の checksum が一致しないと、build が失敗する
      Given 取得した actionlint のファイルの checksum が、定義の値と異なる
      When 開発者が、開発コンテナのイメージを build する
        """
        bash .devcontainer/features/actionlint/install.sh
        """
      Then build が失敗する
      And actionlint は、イメージに配置されない
