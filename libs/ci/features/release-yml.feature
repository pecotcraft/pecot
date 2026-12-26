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
  Rule: リリースが途中で失敗すると、失敗として終了し、push 済みのリリースのコミットを削除しない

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
