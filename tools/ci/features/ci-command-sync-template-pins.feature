Feature: sync-template-pins

  @CI-COMMAND-SYNC_TEMPLATE_PINS-001
  Rule: `sync-template-pins` は、Dependabot が `.github/workflows/` で更新した action のバージョンを、利用者に配布するワークフローと写しに反映する

    @system @CI-COMMAND-SYNC_TEMPLATE_PINS-001-001
    Scenario: Dependabot が action のバージョンを更新すると、利用者に配布するワークフローと写しに、同じバージョンが反映される
      Given Dependabot が、リポの開発用のワークフローの `actions/checkout` を v7.0.2 に更新した
      And 利用者に配布するワークフローと写しの `actions/checkout` は、v7.0.1 のまま残っている
      When GitHub Actions が、Dependabot の PR で、action のバージョンを反映する
      Then 利用者に配布するワークフローの `actions/checkout` が v7.0.2 になる
      And 写しの `actions/checkout` が v7.0.2 になる
      And `updated: packages/pecot-actions/workflows/pecot-review.yml` と表示される

    @system @CI-COMMAND-SYNC_TEMPLATE_PINS-001-002
    Scenario: action のバージョンを反映しても、pecot の action のバージョンは変更されない
      Given リポの開発用のワークフローは、pecot の action を、リポの中のパスで指定している
      And 利用者に配布するワークフローは、pecot の action を、リリースのタグで指定している
      When GitHub Actions が、Dependabot の PR で、action のバージョンを反映する
      Then 利用者に配布するワークフローの pecot の action は、リリースのタグのまま変更されない

    @system @CI-COMMAND-SYNC_TEMPLATE_PINS-001-003
    Scenario: Dependabot が CI の action のバージョンを更新すると、テスト環境のワークフローに、同じバージョンが反映される
      Given Dependabot が、CI のワークフローの `actions/checkout` を v7.0.2 に更新した
      And テスト環境のワークフローの `actions/checkout` は、v7.0.1 のまま残っている
      When GitHub Actions が、Dependabot の PR で、action のバージョンを反映する
      Then テスト環境のワークフローの `actions/checkout` が v7.0.2 になる

    @system @CI-COMMAND-SYNC_TEMPLATE_PINS-001-004
    Scenario: 1 つのワークフローに同じ action のバージョンが 2 つあると、失敗する
      Given リポの開発用のワークフローに、`actions/checkout` の v7.0.1 の行と v7.0.2 の行がある
      When GitHub Actions が、Dependabot の PR で、action のバージョンを反映する
      Then コマンドが失敗する
      And `actions/checkout has two versions in one workflow` と表示される

  @CI-COMMAND-SYNC_TEMPLATE_PINS-002
  Rule: `sync-template-pins` は、もし 1 つ目の引数が不足しているか、未定義なら、ファイルを変更せずに終了コード 2 で終了する

    @system @CI-COMMAND-SYNC_TEMPLATE_PINS-002-001
    Scenario: action のバージョンの反映で、定義の無い引数を指定すると、ファイルを変更せずに終了コード 2 で終了する
      Given Dependabot が、リポの開発用のワークフローの `actions/checkout` を v7.0.2 に更新した
      When 開発者が、action のバージョンの反映で、定義の無い引数を指定する
      Then コマンドが終了コード 2 で終了する
      And 利用者に配布するワークフローは変更されない

  @CI-COMMAND-SYNC_TEMPLATE_PINS-003
  Rule: `sync-template-pins` は、もし 1 つ目の引数が不足しているか、未定義なら、使い方を表示する

    @system @CI-COMMAND-SYNC_TEMPLATE_PINS-003-001
    Scenario: action のバージョンの反映で、定義の無い引数を指定すると、使い方を表示する
      Given Dependabot が、リポの開発用のワークフローの `actions/checkout` を v7.0.2 に更新した
      When 開発者が、action のバージョンの反映で、定義の無い引数を指定する
      Then `error: usage: pnpm run sync-template-pins --write` と表示される
