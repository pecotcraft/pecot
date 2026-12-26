Feature: sync-template-pins

  @req-sync-template-pins-001
  Rule: `sync-template-pins` は、Dependabot が `.github/workflows/` で更新した action のバージョンを、利用者に配布するワークフローと写しに反映する

    @system
    Scenario: Dependabot が更新した action のバージョンが、利用者に配布するワークフローと写しに反映される
      Given Dependabot が、`.github/workflows/pecot-review.yml` の `actions/checkout` を v7.0.2 に更新している
      And `actions/workflows/pecot-review.yml` と、pecot-workflow が利用者に配布する写しの `actions/checkout` は、v7.0.1 のまま残っている
      When `dependabot-commit.yml` が `pnpm --dir libs/actions run sync-template-pins --write` を実行する
        """
        pnpm --dir libs/actions run sync-template-pins --write
        """
      Then `actions/workflows/pecot-review.yml` の `actions/checkout` が v7.0.2 になる
      And pecot-workflow が利用者に配布する写しの `pecot-review.yml` の `actions/checkout` が v7.0.2 になる
      And `updated: actions/workflows/pecot-review.yml` と表示される

    @system
    Scenario: pecot の action のバージョンは変更されない
      Given `.github/workflows/pecot-review.yml` は、pecot の action を `./.pecot-actions/actions/review-finish` で指定している
      And `actions/workflows/pecot-review.yml` の `pecotcraft/pecot/actions/review-finish` が、リリースのタグで指定されている
      When `dependabot-commit.yml` が `pnpm --dir libs/actions run sync-template-pins --write` を実行する
        """
        pnpm --dir libs/actions run sync-template-pins --write
        """
      Then `actions/workflows/pecot-review.yml` の `pecotcraft/pecot/actions/review-finish` は、リリースのタグのまま変更されない

    @system
    Scenario: テスト環境の `sandbox-ops.yml` に、`ci.yml` の action のバージョンが反映される
      Given Dependabot が、`.github/workflows/ci.yml` の `actions/checkout` を v7.0.2 に更新している
      And `libs/ci/src/sandbox-ops.yml` の `actions/checkout` は、v7.0.1 のまま残っている
      When `dependabot-commit.yml` が `pnpm --dir libs/actions run sync-template-pins --write` を実行する
        """
        pnpm --dir libs/actions run sync-template-pins --write
        """
      Then `libs/ci/src/sandbox-ops.yml` の `actions/checkout` が v7.0.2 になる

    @system
    Scenario: 1 つのワークフローで同じ action のバージョンが 2 つあると、失敗する
      Given `.github/workflows/pecot-review.yml` に、`actions/checkout` の v7.0.1 の行と v7.0.2 の行がある
      When `dependabot-commit.yml` が `pnpm --dir libs/actions run sync-template-pins --write` を実行する
        """
        pnpm --dir libs/actions run sync-template-pins --write
        """
      Then コマンドが終了コード 1 で終了する
      And `actions/checkout has two versions in one workflow` と表示される
