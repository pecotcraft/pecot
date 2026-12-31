Feature: release.yml

  @req-release-yml-001
  Rule: release.yml は、開発者が完全な SHA で指定した main の commit からプラグインをリリースし、リリースのコミットを main に反映する

    @system-integration
    Scenario: 本番で実行すると、リリースのコミットが main の先頭になる
      Given main に、リリースする変更がある
      And リリースの実行中に、main に commit が追加されない
      When 開発者が、main の commit の完全な SHA を指定して、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$BASE"}
        """
      Then origin の main の先頭がリリースのコミットになり、リリースのタグがそのコミットを指す
      And 一時ブランチが削除される

    @system-integration
    Scenario: 本番で短縮形の SHA を指定すると、リリースせずに失敗する
      Given 開発者が、`sha` に main の commit の SHA の先頭 7 桁を指定している
      When 開発者が、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$SHA"}
        """
      Then `sha` の確認が失敗し、リリースが実行されない

    @system-integration
    Scenario: リリースのコミットが作成されなかったときは、main を変更せず、一時ブランチを削除する
      Given 一時ブランチの先頭が、リリースの起点の commit のままになっている
      When `release.yml` が、リリースのコミットを main に反映する
        """
        libs/ci/bin/release-land.sh $BASE release/run-1-1
        """
      Then リリースのコミットを作成しなかったことが表示される
      And origin の main が変わらず、一時ブランチが削除される

    @system
    Scenario: リリースの実行中に main へ commit が追加されていないと、マージのコミットを作成せずに、リリースのコミットを main に反映する
      Given origin の main の先頭が、リリースの起点の commit のままになっている
      When `release.yml` が、リリースのコミットを main に反映する
        """
        libs/ci/bin/release-land.sh $BASE release/run-1-1
        """
      Then リリースのコミットが、マージのコミットを作成せずに main へ push される
      And 同じ push で、一時ブランチが削除される
      And 反映した commit の SHA と `fast-forward` が表示される

  @req-release-yml-002
  Rule: release.yml の dry-run は、リリースの計画だけを作成し、main を変更しない

    @system-integration
    Scenario: dry-run で実行すると、リリースの計画を作成し、main を変更しない
      Given main に、リリースする変更がある
      When 開発者が、`sha` を指定せずに、`release.yml` を dry-run で実行する
        """
        {"dry-run": true, "sha": ""}
        """
      Then nx release が dry-run で実行され、その出力がログに表示される
      And origin の main が変わらず、一時ブランチも作成されない

  @req-release-yml-003
  Rule: release.yml は、もしリリースが途中で失敗したなら、push 済みのリリースのコミットを削除せずに、失敗として終了する

    @system-integration
    Scenario: main の変更とリリースのコミットがコンフリクトすると、エラーで終了する
      Given origin の main に追加された commit とリリースのコミットが、同じファイルを別の内容に変更している
      When `release.yml` が、リリースのコミットを main に反映する
        """
        libs/ci/bin/release-land.sh $BASE release/run-1-1
        """
      Then 終了コード 1 で終了し、リリースのコミットを main に反映できない理由が表示される
      And origin の main が変わらず、一時ブランチが残る

    @system-integration
    Scenario: push のたびに main へ commit が追加されると、push を 5 回実行して中止する
      Given `release.yml` が push するたびに、その直前に origin の main に commit が追加される
      When `release.yml` が、リリースのコミットを main に反映する
        """
        libs/ci/bin/release-land.sh $BASE release/run-1-1
        """
      Then push を 5 回実行した後に、終了コード 1 で終了する
      And 一時ブランチが残る

    @system-integration
    Scenario: リモートのリポジトリが push を拒否すると、push を再試行しない
      Given origin のリポジトリが、main への push を拒否する
      When `release.yml` が、リリースのコミットを main に反映する
        """
        libs/ci/bin/release-land.sh $BASE release/run-1-1
        """
      Then push を再試行せずに、終了コード 1 で終了する
      And origin の main が変わらず、一時ブランチが残る

    @system-integration
    Scenario: nx release が push の後に終了コード 3 で失敗すると、main に反映して終了コード 3 で終了する
      Given nx release が、一時ブランチとタグを push した後に、終了コード 3 で失敗する
      When 開発者が、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$BASE"}
        """
      Then origin の main に、リリースのコミットが反映される
      And 終了コード 3 で終了する

    @system-integration
    Scenario: nx release が push の前に失敗すると、main に反映しない
      Given nx release が、一時ブランチを push する前に失敗する
      When 開発者が、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$BASE"}
        """
      Then 終了コード 1 で終了し、origin の main が変わらない

    @system
    Scenario: main への push の権限が不足していると、push を再試行せずに終了コード 1 で終了する
      Given GitHub が、main への push を、権限の不足による 403 のエラーで拒否する
      When `release.yml` が、リリースのコミットを main に反映する
        """
        libs/ci/bin/release-land.sh $BASE release/run-1-1
        """
      Then push が 1 回だけ実行され、終了コード 1 で終了する
      And GitHub のエラーが表示される
      And 一時ブランチを削除する push が、再実行されない

    @system-integration @github
    Scenario: 読み取りの権限だけのトークンで main に push すると、GitHub の 403 のエラーを表示し、push を再試行しない
      Given GitHub のリポジトリに、リリースのコミットの一時ブランチがある
      And `release.yml` のトークンの権限が、リポジトリの読み取りだけになっている
      When `release.yml` が、リリースのコミットを main に反映する
        """
        libs/ci/bin/release-land.sh $BASE release/run-1-1
        """
      Then GitHub の 403 のエラーが表示される
      And push を再試行せずに、終了コード 1 で終了する
      And GitHub の main が変わらず、一時ブランチが残る

  @req-release-yml-004
  Rule: release.yml の dry-run は、再実行の残った @eval のシナリオを単位ごとに分けて job summary へ出し、リリースは止めない

    @system-integration
    Scenario: 記録の無い @system の Scenario は、再実行の残ったシナリオに並ばない
      Given pecot-workflow に、記録の無い @system の Scenario（@eval でないもの）と、読み込んだファイルの変わった @eval の Scenario がある
      When 利用者が release.yml を次の入力で起動する
        """
        dry-run=true
        """
      Then job summary の pecot-workflow の見出しの下に、@eval の Scenario だけが場所と理由つきで並ぶ
      And artifact `release-plan` の `summary.md` にも、同じ節が入る
      And dry-run は成功で終わる

    @system-integration
    Scenario: 再実行の残ったシナリオが無い単位は「なし」と出る
      Given pecot-tools では、@system のシナリオがすべて記録を持ち、読み込んだファイルも変わっていない
      When 利用者が release.yml を次の入力で起動する
        """
        dry-run=true
        """
      Then job summary の pecot-tools の見出しの下に「なし」と出る

    @system-integration
    Scenario: 再実行の残ったシナリオを求められないときも、dry-run は案を出して成功で終わる
      Given pecot-workflow の記録のファイルが、JSON として読めない
      When 利用者が release.yml を次の入力で起動する
        """
        dry-run=true
        """
      Then 「再実行の残ったシナリオ」の節に、求められなかったことと、エラーの 1 行が出る
      And dry-run は成功で終わる

    @system-integration
    Scenario: 現在のファイルと一致する記録があれば、後から実行した記録があっても、再実行の対象にならない
      Given main に w-pr の @eval の記録が 2 つある
      And 10 時に実行した記録の blob は、すべて今のファイルと一致する
      And 11 時に実行した記録の blob は、今の w-pr の SKILL.md と違う
      When 利用者が release.yml を次の入力で起動する
        """
        dry-run=true
        """
      Then job summary の pecot-workflow の見出しの下に、w-pr の @eval が並ばない

  @req-release-yml-005
  Rule: リリースは、Scenario ごとに、1 つを除いて記録を削除する

    @system-integration
    Scenario: 記録が 2 つある Scenario は、リリースの後に、現在のファイルと一致する記録だけになる
      Given main に w-pr の @eval の記録が 2 つあり、10 時に実行した記録の blob だけが、すべて今のファイルと一致する
      When 利用者が release.yml を次の入力で起動する
        """
        dry-run=false
        """
      Then リリースの commit の後、w-pr の @eval の記録は、10 時に実行した記録の 1 つだけになる

    @system-integration
    Scenario: どの記録も現在のファイルと一致しない Scenario は、最後に実行した記録だけになる
      Given main に w-pr の @eval の記録が 2 つあり、どちらの記録の blob も、今の w-pr の SKILL.md と違う
      When 利用者が release.yml を次の入力で起動する
        """
        dry-run=false
        """
      Then リリースの commit の後、w-pr の @eval の記録は、後から実行した記録の 1 つだけになる

  @req-release-yml-006
  Rule: release.yml は、本番の実行の間、もし main のシステム統合テストの最新の結果が失敗なら、リリースを開始せずに失敗として終了する

    @system-integration
    Scenario: システム統合テストの最新の実行が失敗していると、タグと Release を作成せずに失敗する
      Given main の先頭の commit で、システム統合テストの最新の実行が失敗している
      When 開発者が、`sha` に main の先頭の commit の完全な SHA を指定して、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$BASE"}
        """
      Then `release.yml` の実行が失敗する
      And タグと Release が作成されない
      And 失敗したシステム統合テストの実行の URL が表示される

    @system-integration @github
    Scenario: GitHub のリポジトリに失敗した実行があると、GitHub の実行の URL を表示して失敗する
      Given GitHub のリポジトリの main で、システム統合テストのワークフローの最新の実行が失敗している
      When `release.yml` が、システム統合テストの結果を確認する
        """
        libs/ci/bin/check-main-system-integration.sh $SHA
        """
      Then 失敗した実行の URL が表示される
      And 終了コード 1 で終了する

  @req-release-yml-007
  Rule: release.yml は、本番の実行の間、もし対象の commit のシステム統合テストが終了していないなら、リリースを開始せずに失敗として終了する

    @system-integration
    Scenario: 対象の commit のシステム統合テストが実行中だと、終了していないことを表示して失敗する
      Given main の先頭の commit のシステム統合テストが実行中になっている
      And 1 つ前の commit のシステム統合テストが成功している
      When 開発者が、`sha` に main の先頭の commit の完全な SHA を指定して、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$BASE"}
        """
      Then `release.yml` の実行が失敗する
      And タグと Release が作成されない
      And 対象の commit のシステム統合テストが終了していないことが表示される
