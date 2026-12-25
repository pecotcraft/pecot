Feature: 情報セキュリティ

  @req-pecot-visual-information-security-001
  Rule: pecot-visual のリリースは、MCP サーバの npm パッケージと一緒に利用者の環境へインストールされるパッケージが、重大度が high 以上の脆弱性を持つ場合に中止される。開発者が例外のリストに登録した脆弱性は、対象に含めない

    @system-integration
    Scenario: 一緒にインストールされるパッケージが、重大度が high の脆弱性を持つと、パッケージと advisory を表示して失敗する
      Given `.nx/version-plans` に、pecot-visual の version plan がある
      And pecot-visual の npm パッケージと一緒にインストールされるパッケージが、重大度が high の脆弱性を持つ
      When `release.yml` が `bash plugins/pecot-visual/cli/bin/audit-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-visual/cli/bin/audit-mcp-dist.sh --dist="$DIST" --runtime-dist="$RUNTIME_DIST" --plans-dir="$PLANS_DIR" --registry="$REGISTRY"
        """
      Then 終了コードが 1 になる
      And 脆弱性のあるパッケージの名前と、advisory の ID が表示される

    @system-integration
    Scenario: 重大度が high の脆弱性が、例外として登録されていると、正常終了する
      Given `.nx/version-plans` に、pecot-visual の version plan がある
      And pecot-visual が実行時にインストールするパッケージの `picomatch` に、重大度が high の advisory `GHSA-fc5q-39xc-vjpf` がある
      And ほかに、重大度が high 以上の脆弱性がない
      And 例外のリスト（`audit-exceptions.json`）に、`picomatch` の `GHSA-fc5q-39xc-vjpf` が登録されている
      When `release.yml` が `bash plugins/pecot-visual/cli/bin/audit-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-visual/cli/bin/audit-mcp-dist.sh --dist="$DIST" --runtime-dist="$RUNTIME_DIST" --plans-dir="$PLANS_DIR" --registry="$REGISTRY"
        """
      Then 終了コードが 0 になり、除外した advisory の ID とパッケージの名前が表示される

    @system-integration
    Scenario: 重大度が moderate の脆弱性だけだと、件数を表示して正常終了する
      Given `.nx/version-plans` に、pecot-visual の version plan がある
      And pecot-visual の npm パッケージと一緒にインストールされるパッケージが、重大度が moderate の脆弱性だけを持つ
      When `release.yml` が `bash plugins/pecot-visual/cli/bin/audit-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-visual/cli/bin/audit-mcp-dist.sh --dist="$DIST" --runtime-dist="$RUNTIME_DIST" --plans-dir="$PLANS_DIR" --registry="$REGISTRY"
        """
      Then 終了コードが 0 になり、moderate の脆弱性があるパッケージの件数が表示される

    @system-integration
    Scenario: 開発版の公開で `--dev` を指定すると、high の脆弱性があっても正常終了する
      Given pecot-visual の npm パッケージと一緒にインストールされるパッケージのうち 1 件が、重大度が high の脆弱性を持つ
      When `publish-npm.yml` が `bash plugins/pecot-visual/cli/bin/audit-mcp-dist.sh --dev` を実行する
        """
        bash plugins/pecot-visual/cli/bin/audit-mcp-dist.sh --dev --dist="$DIST" --runtime-dist="$RUNTIME_DIST" --registry="$REGISTRY"
        """
      Then 終了コードが 0 になり、警告に、high 以上の脆弱性のあるパッケージの件数として 1 件と表示される

  @req-pecot-visual-information-security-002
  Rule: pecot-visual のリリースは、MCP サーバの npm パッケージと一緒にインストールされるパッケージの脆弱性の情報を、npm のレジストリから取得できないと中止される

    @system-integration
    Scenario: 脆弱性の情報を取得する npm のレジストリに接続できないと、失敗する
      Given `.nx/version-plans` に、pecot-visual の version plan がある
      And 脆弱性の情報を取得する npm のレジストリが、接続を拒否する
      When `release.yml` が `bash plugins/pecot-visual/cli/bin/audit-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-visual/cli/bin/audit-mcp-dist.sh --dist="$DIST" --runtime-dist="$RUNTIME_DIST" --plans-dir="$PLANS_DIR" --registry="$REGISTRY"
        """
      Then 終了コードが 1 になり、「監査未実施のため中止」と表示される

    @system-integration
    Scenario: npm のレジストリが脆弱性の情報を提供していないと、失敗する
      Given `.nx/version-plans` に、pecot-visual の version plan がある
      And 脆弱性の情報を取得する npm のレジストリが、どのパッケージにも脆弱性を返さない
      When `release.yml` が `bash plugins/pecot-visual/cli/bin/audit-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-visual/cli/bin/audit-mcp-dist.sh --dist="$DIST" --runtime-dist="$RUNTIME_DIST" --plans-dir="$PLANS_DIR" --registry="$REGISTRY"
        """
      Then 終了コードが 1 になり、「監査未実施のため中止」と表示される

  @req-pecot-visual-information-security-003
  Rule: pecot-visual のリリースの処理は、MCP サーバの npm パッケージと一緒にインストールされるパッケージのバージョンが、脆弱性の確認の後で変わっていると、npm パッケージを公開しない

    @system-integration
    Scenario: 脆弱性の確認の後で、一緒にインストールされるパッケージのバージョンが変わると、npm パッケージを Release へ添付せず、失敗する
      Given pecot-visual の版が、1.2.3 になっている
      And HEAD に、タグ `pecot-visual-v1.2.3` と、そのタグの Release がある
      And HEAD の親のコミットで、リリースの前の脆弱性の確認（`audit-mcp-dist.sh`）が正常終了している
      And 確認の後に、一緒にインストールされるパッケージの新しいバージョンが npm に公開され、インストールされるバージョンが変わった
      When `release.yml` が `bash plugins/pecot-visual/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-visual/cli/bin/publish-mcp-dist.sh --skip-build
        """
      Then 終了コードが 1 になり、「監査した依存ツリーと配布ツリーが一致しません」と表示される
      And 比較した配布ツリーの指紋が、確認の時点の指紋と一致する
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない
