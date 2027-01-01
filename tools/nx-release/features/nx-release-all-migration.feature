Feature: 移行

  @NX_RELEASE-ALL-MIGRATION-001
  Rule: リリースは、プラグインの `plugin.json` と、ライブラリと pecot-actions の `package.json` のバージョンを、リリースしたバージョンに更新する

    @system-integration @NX_RELEASE-ALL-MIGRATION-001-001
    Scenario: 0.5.1 の pecot-coordinator を minor でリリースすると、`plugin.json` のバージョンを 0.6.0 に更新する
      Given pecot-coordinator の `plugin.json` のバージョンが、0.5.1 になっている
      And main に、pecot-coordinator を minor に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then pecot-coordinator の `plugin.json` のバージョンが、0.6.0 になる
      And pecot-coordinator の `plugin.json` のほかの項目が変わらない

    @system-integration @NX_RELEASE-ALL-MIGRATION-001-002
    Scenario: 0.2.18 の text-rules を patch でリリースすると、`package.json` のバージョンを 0.2.19 に更新する
      Given text-rules の `package.json` のバージョンが、0.2.18 になっている
      And main に、text-rules を patch に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then text-rules の `package.json` のバージョンが、0.2.19 になる
      And text-rules の `package.json` のほかの項目が変わらない

  @NX_RELEASE-ALL-MIGRATION-002
  Rule: リリースは、pecot-actions のバージョンを更新すると、利用者に配布するワークフローが参照する action を、リリースしたバージョンに更新する

    @system-integration @NX_RELEASE-ALL-MIGRATION-002-001
    Scenario: 3.0.0 の pecot-actions を minor でリリースすると、利用者に配布するワークフローが参照する action を 3.1.0 に更新する
      Given pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And main に、pecot-actions を minor に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then 利用者に配布するワークフローが、action の 3.1.0 を参照する

    @system-integration @NX_RELEASE-ALL-MIGRATION-002-002
    Scenario: 3.0.0 の pecot-actions を minor でリリースすると、action の 3.0.0-next.1 への参照を変更しない
      Given pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And 別のワークフローが、action の 3.0.0-next.1 を参照している
      And main に、pecot-actions を minor に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then 別のワークフローが、action の 3.0.0-next.1 を参照したままになる

    @system-integration @NX_RELEASE-ALL-MIGRATION-002-003
    Scenario: 4.0.2 の pecot-actions を major でリリースすると、配布するワークフローの action を `packages/pecot-actions/` の 5.0.0 に更新する
      Given pecot-actions のバージョンが、4.0.2 になっている
      And 利用者に配布するワークフローが、`actions/` の action の 4.0.2 を参照している
      And main に、pecot-actions を major に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then 利用者に配布するワークフローが、`packages/pecot-actions/` の action の 5.0.0 を参照する

  @NX_RELEASE-ALL-MIGRATION-003
  Rule: 配布物が依存するライブラリをリリースすると、ライブラリに依存する配布物のバージョンも、配布物の version plan が無くても、同じリリースで patch のバージョンに更新する

    @system-integration @NX_RELEASE-ALL-MIGRATION-003-001
    Scenario: text-rules だけの version plan でリリースすると、pecot-visual のバージョンも 7.0.0 から 7.0.1 に更新する
      Given text-rules のバージョンが、0.2.18 になっている
      And pecot-visual のバージョンが、7.0.0 になっている
      And main に、text-rules を patch に指定した version plan だけがある
      When 開発者が、本番のリリースを開始する
      Then text-rules のバージョンが、0.2.19 になる
      And pecot-visual のバージョンが、7.0.1 になる

    @system-integration @NX_RELEASE-ALL-MIGRATION-003-002
    Scenario: workflow-core だけの version plan でリリースすると、pecot-actions と pecot-workflow のバージョンも patch で更新する
      Given workflow-core のバージョンが、0.8.0 になっている
      And pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And pecot-workflow のバージョンが、17.0.0 になっている
      And main に、workflow-core を patch に指定した version plan だけがある
      When 開発者が、本番のリリースを開始する
      Then workflow-core のバージョンが、0.8.1 になる
      And pecot-actions のバージョンが、3.0.1 になる
      And pecot-workflow のバージョンが、17.0.1 になる
      And 利用者に配布するワークフローが、action の 3.0.1 を参照する

    @system-integration @NX_RELEASE-ALL-MIGRATION-003-003
    Scenario: リリースの設定で pecot-actions の順番が workflow-core より前だと、workflow-core のリリースで pecot-actions のバージョンも更新する
      Given リリースの設定で、pecot-actions の順番が workflow-core より前になっている
      And workflow-core のバージョンが、0.8.0 になっている
      And pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And pecot-workflow のバージョンが、17.0.0 になっている
      And main に、workflow-core を patch に指定した version plan だけがある
      When 開発者が、本番のリリースを開始する
      Then workflow-core のバージョンが、0.8.1 になる
      And pecot-actions のバージョンが、3.0.1 になる
      And pecot-workflow のバージョンが、17.0.1 になる
      And 利用者に配布するワークフローが、action の 3.0.1 を参照する

    @system-integration @NX_RELEASE-ALL-MIGRATION-003-004
    Scenario: pecot-actions だけの version plan でリリースすると、pecot-workflow のバージョンも 17.0.0 から 17.0.1 に更新する
      Given pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And pecot-workflow のバージョンが、17.0.0 になっている
      And main に、pecot-actions を minor に指定した version plan だけがある
      When 開発者が、本番のリリースを開始する
      Then pecot-workflow のバージョンが、17.0.1 になる
      And 利用者に配布するワークフローが、action の 3.1.0 を参照する
