Feature: 移行

  @req-ci-migration-001
  Rule: リリースの処理は、リリースしたバージョンの MCP サーバだけを、npm に公開する

    @system-integration @github
    Scenario: HEAD にリリースのタグがあるプラグインの npm パッケージを、Release に添付する
      Given pecot-tools の版が、1.2.3 になっている
      And HEAD に、タグ `pecot-tools-v1.2.3` と、そのタグの Release がある
      And pecot-tools のリリースの前の脆弱性の確認が正常終了している
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --skip-build
        """
      Then Release に `pecot-tools-mcp-1.2.3.tgz` が添付される
      And タグ `pecot-tools-v1.2.3` を指定して、`publish-npm.yml` が起動される

    @system-integration
    Scenario: HEAD にリリースのタグがないプラグインの npm パッケージは、作成しない
      Given pecot-tools の版が 1.2.3 で、HEAD にタグ `pecot-tools-v1.2.3` がない
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --skip-build
        """
      Then 終了コードが 0 になる
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

    @system-integration @github
    Scenario: タグの Release を確認できないと、npm パッケージを添付せずに失敗する
      Given pecot-tools の版が、1.2.3 になっている
      And HEAD に、タグ `pecot-tools-v1.2.3` があり、そのタグの Release がない
      And pecot-tools のリリースの前の脆弱性の確認が正常終了している
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --skip-build
        """
      Then 終了コードが 1 になり、`gh release view` のエラーの出力が表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

    @system-integration
    Scenario: `--dry-run` を指定すると、npm パッケージの中身と gh のコマンドを表示する
      Given HEAD に pecot-tools のリリースのタグがない
      And pecot-tools の開発版の脆弱性の確認が正常終了している
      When `publish-npm.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --dry-run` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --dry-run --skip-build
        """
      Then npm パッケージのファイル名と、中身のファイルの一覧が表示される
      And `gh release upload` と `gh workflow run publish-npm.yml` のコマンドが表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

    @system
    Scenario: HEAD に pecot-workflow のリリースのタグだけがあると、pecot-tools の npm パッケージを Release に添付せず、正常終了する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And HEAD に、タグ `pecot-workflow-v1.2.3` だけがある
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh
        """
      Then 終了コード 0 で終了する
      And 「HEAD に pecot-tools-v1.2.3 が無いため」が表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

    @system
    Scenario: Release に添付された npm パッケージのバージョンがタグと異なると、公開せずに失敗する
      Given タグ `pecot-tools-v1.2.3` の Release に、バージョンが 1.2.2 の `@pecot/tools-mcp` の npm パッケージが添付されている
      And npm に、`@pecot/tools-mcp` の 1.2.3 が公開されていない
      When リリースの処理が、`tag` に `pecot-tools-v1.2.3` を指定して `publish-npm.yml` を起動する
        """
        {"event_name": "workflow_dispatch", "ref": "refs/tags/pecot-tools-v1.2.3", "inputs": {"tag": "pecot-tools-v1.2.3"}}
        """
      Then 失敗として終了し、npm パッケージのバージョンがタグと異なることが表示される
      And npm に、`@pecot/tools-mcp` の 1.2.3 が公開されない

    @system
    Scenario: タグ `pecot-tools-v1.2.3` の Release があると、作成した npm パッケージを添付し、同じタグで `publish-npm.yml` を起動する
      Given GitHub に、タグ `pecot-tools-v1.2.3` の Release がある
      And `npm pack` が、`pecot-tools-mcp-1.2.3.tgz` を作成する
      When `release.yml` が、pecot-tools の npm パッケージを Release に添付する
        """
        libs/ci/bin/attach-mcp-tgz.sh --dist=dist --tag=pecot-tools-v1.2.3 --package=@pecot/tools-mcp --version=1.2.3 --repo-root=.
        """
      Then Release に `pecot-tools-mcp-1.2.3.tgz` が添付される
      And タグ `pecot-tools-v1.2.3` を指定して、`publish-npm.yml` が起動される

    @system
    Scenario: タグ `pecot-tools-v1.2.3` の Release がないと、gh のエラーを表示し、添付せずに失敗する
      Given GitHub に、タグ `pecot-tools-v1.2.3` の Release がない
      And `npm pack` が、`pecot-tools-mcp-1.2.3.tgz` を作成する
      When `release.yml` が、pecot-tools の npm パッケージを Release に添付する
        """
        libs/ci/bin/attach-mcp-tgz.sh --dist=dist --tag=pecot-tools-v1.2.3 --package=@pecot/tools-mcp --version=1.2.3 --repo-root=.
        """
      Then 終了コード 1 で終了する
      And 「Release pecot-tools-v1.2.3 を確認できません」と、`gh release view` のエラーの出力が表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

    @system
    Scenario: `npm pack` が npm パッケージのファイルを作成しないと、Release へ添付せずに失敗する
      Given `npm pack` が正常終了する
      And `pecot-tools-mcp-1.2.3.tgz` は作成されない
      When `release.yml` が、pecot-tools の npm パッケージを Release に添付する
        """
        libs/ci/bin/attach-mcp-tgz.sh --dist=dist --tag=pecot-tools-v1.2.3 --package=@pecot/tools-mcp --version=1.2.3 --repo-root=.
        """
      Then 終了コード 1 で終了する
      And 「npm pack が tgz を作りませんでした」が表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

    @system
    Scenario: pecot-workflow のリリースのタグがあると、作成した npm パッケージを Release に添付し、publish-npm.yml を起動する
      Given pecot-workflow の版が、1.2.3 になっている
      And HEAD に、タグ `pecot-workflow-v1.2.3` と、そのタグの Release がある
      And pecot-workflow のリリースの前の脆弱性の確認が正常終了している
      When `release.yml` が `bash plugins/pecot-workflow/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-workflow/cli/bin/publish-mcp-dist.sh
        """
      Then Release に `pecot-workflow-mcp-1.2.3.tgz` が添付される
      And 添付された npm パッケージに、ビルドした MCP サーバと workflow-core が含まれる
      And タグ `pecot-workflow-v1.2.3` を指定して、`publish-npm.yml` が起動される

    @system
    Scenario: HEAD に pecot-visual-v1.2.3 のタグがあると、pecot-visual の npm パッケージを Release に添付し、publish-npm.yml を起動する
      Given pecot-visual のバージョンが、1.2.3 になっている
      And HEAD に、タグ `pecot-visual-v1.2.3` と、そのタグの Release がある
      And pecot-visual のリリースの前の脆弱性の確認が、正常終了している
      When `release.yml` が `bash plugins/pecot-visual/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-visual/cli/bin/publish-mcp-dist.sh
        """
      Then Release に `pecot-visual-mcp-1.2.3.tgz` が添付される
      And タグ `pecot-visual-v1.2.3` を指定して、`publish-npm.yml` が起動される

  @req-ci-migration-002
  Rule: リリースの処理は、git にコミットしていない変更を含む npm パッケージを公開しない

    @system-integration
    Scenario: プラグインのファイルにコミットしていない変更があると、失敗する
      Given pecot-tools の版が、1.2.3 になっている
      And HEAD に、タグ `pecot-tools-v1.2.3` がある
      And `plugins/pecot-tools` に、コミットしていない変更がある
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --skip-build
        """
      Then 終了コードが 1 になり、変更したファイルのパスが表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

    @system
    Scenario: git に追加していない新しいファイルが `plugins/pecot-tools` にあると、ファイルのパスを表示して失敗する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And HEAD に、タグ `pecot-tools-v1.2.3` がある
      And `plugins/pecot-tools` に、git に追加していないファイル `cli/src/new.ts` がある
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh
        """
      Then 終了コード 1 で終了する
      And `plugins/pecot-tools/cli/src/new.ts` が表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

    @system
    Scenario: pecot-workflow が同梱する libs/workflow-core に、コミットしていない変更があると、失敗する
      Given pecot-workflow の版が、1.2.3 になっている
      And HEAD に、タグ `pecot-workflow-v1.2.3` がある
      And `libs/workflow-core` に、コミットしていない変更がある
      When `release.yml` が `bash plugins/pecot-workflow/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-workflow/cli/bin/publish-mcp-dist.sh
        """
      Then 終了コードが 1 になり、変更したファイルのパスが表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

    @system
    Scenario: pecot-visual が同梱する libs/text-rules にコミットしていない変更があると、ファイルのパスを表示して失敗する
      Given pecot-visual のバージョンが、1.2.3 になっている
      And HEAD に、タグ `pecot-visual-v1.2.3` がある
      And `libs/text-rules/src/rules.ts` に、コミットしていない変更がある
      When `release.yml` が `bash plugins/pecot-visual/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-visual/cli/bin/publish-mcp-dist.sh
        """
      Then 終了コード 1 で終了する
      And `libs/text-rules/src/rules.ts` が表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

  @req-ci-migration-003
  Rule: リリースの処理は、途中で失敗しても、同じバージョンで再実行できる

    @system-integration @github
    Scenario: npm パッケージを添付した Release に、もう一度添付する
      Given pecot-tools の版が、1.2.3 になっている
      And HEAD に、タグ `pecot-tools-v1.2.3` がある
      And そのタグの Release に、`pecot-tools-mcp-1.2.3.tgz` が添付されている
      And pecot-tools のリリースの前の脆弱性の確認が正常終了している
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --skip-build
        """
      Then 終了コードが 0 になり、Release の `pecot-tools-mcp-1.2.3.tgz` が置き換えられる
      And タグ `pecot-tools-v1.2.3` を指定して、`publish-npm.yml` が起動される

    @system
    Scenario: 公開済みのバージョンで `publish-npm.yml` をもう一度起動すると、公開せずに正常終了する
      Given npm に、`@pecot/tools-mcp` の 1.2.3 が公開されている
      When 開発者が、`tag` に `pecot-tools-v1.2.3` を指定して `publish-npm.yml` をもう一度起動する
        """
        {"event_name": "workflow_dispatch", "ref": "refs/tags/pecot-tools-v1.2.3", "inputs": {"tag": "pecot-tools-v1.2.3"}}
        """
      Then 公開済みのバージョンであることが表示され、正常終了する
      And npm の `@pecot/tools-mcp` の 1.2.3 が変更されない

  @req-ci-migration-004
  Rule: 配布物を変更する PR は、version plan が無ければ、main に追加しない

    @system-integration
    Scenario: version plan の無い PR は、必須のチェックが失敗する
      Given PR が、`plugins/pecot-tools/cli/src/` のファイルを変更している
      And PR に、version plan のファイルが無い
      When `ci.yml` が、PR の version plan を確認する
        """
        bash libs/ci/bin/check-version-plan.sh
        """
      Then 必須のチェック `version-plan` が失敗する

  @req-ci-migration-005
  Rule: リリースしたプラグインは、プラグインと同じバージョンの MCP サーバの npm パッケージを起動する

    @system-integration
    Scenario: pecot-tools をリリースすると、プラグインが起動する npm パッケージの指定が、新しいバージョンになる
      Given pecot-tools のバージョンが、1.2.3 になっている
      And main に、pecot-tools のバージョンを patch で更新する version plan がある
      When 開発者が、version plan のあるコミットで、`release.yml` を本番で実行する
        """
        {"dry-run": false}
        """
      Then pecot-tools の `plugin.json` のバージョンが 1.2.4 になる
      And pecot-tools の `.mcp.json` が `@pecot/tools-mcp@1.2.4` を指定する

  @req-ci-migration-006
  Rule: リリースの処理は、もし Release の確認か依存の照合に失敗したなら、`attach-mcp-tgz.yml` の起動を案内する

    @system
    Scenario: タグ `pecot-tools-v1.2.3` の Release が無いと、Release の作成と `attach-mcp-tgz.yml` の起動を案内する
      Given GitHub に、タグ `pecot-tools-v1.2.3` の Release が無い
      When `release.yml` が pecot-tools の npm パッケージを Release に添付する
        """
        libs/ci/bin/attach-mcp-tgz.sh --dist=dist --tag=pecot-tools-v1.2.3 --package=@pecot/tools-mcp --version=1.2.3 --repo-root=.
        """
      Then Release を作成した後に、`tag` に `pecot-tools-v1.2.3` を指定して `attach-mcp-tgz.yml` を起動する案内が表示される

    @system
    Scenario: 脆弱性を確認した依存と同梱する依存が異なると、`attach-mcp-tgz.yml` の起動を案内する
      Given 脆弱性の確認の後に、pecot-tools の依存の新しいバージョンが npm に公開された
      When `release.yml` が pecot-tools の npm パッケージを Release に添付する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh
        """
      Then `tag` に `pecot-tools-v1.2.3` を指定して `attach-mcp-tgz.yml` を起動する案内が表示される
