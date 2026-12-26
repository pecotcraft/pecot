@system-integration
Feature: 移行

  @req-nx-release-migration-001
  Rule: リリースは、プラグインの `plugin.json` と、ライブラリと pecot-actions の `package.json` のバージョンを、リリースしたバージョンに更新する

    Scenario: pecot-coordinator を minor でリリースすると、`plugin.json` のバージョンが 0.6.0 になる
      Given `plugins/pecot-coordinator/.claude-plugin/plugin.json` のバージョンが 0.5.1 になっている
      And main に、pecot-coordinator を minor に指定した version plan がある
      When 開発者が、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$SHA"}
        """
      Then リリースのコミットで、`plugins/pecot-coordinator/.claude-plugin/plugin.json` のバージョンが 0.6.0 になる
      And `plugins/pecot-coordinator/.claude-plugin/plugin.json` のほかの項目が変更されない

    Scenario: text-rules を patch でリリースすると、`package.json` のバージョンが 0.2.19 になる
      Given `libs/text-rules/package.json` のバージョンが 0.2.18 になっている
      And main に、text-rules を patch に指定した version plan がある
      When 開発者が、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$SHA"}
        """
      Then リリースのコミットで、`libs/text-rules/package.json` のバージョンが 0.2.19 になる
      And `libs/text-rules/package.json` のほかの項目が変更されない

  @req-nx-release-migration-002
  Rule: pecot-actions をリリースすると、利用者に配布するワークフローが参照する action のバージョンが、リリースしたバージョンになる

    Scenario: pecot-actions を 3.0.0 から 3.1.0 にリリースすると、利用者に配布するワークフローが `@pecot-actions/v3.1.0` を参照する
      Given 利用者に配布するワークフローが、`@pecot-actions/v3.0.0` を参照している
      And main に、pecot-actions を minor に指定した version plan がある
      When 開発者が、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$SHA"}
        """
      Then リリースのコミットで、利用者に配布するワークフローが、`@pecot-actions/v3.1.0` を参照する

    Scenario: リリースの前のバージョンで始まる別のバージョンへの参照は、変更しない
      Given 利用者に配布するワークフローが、`@pecot-actions/v3.0.0` を参照している
      And `actions/workflows/` のワークフローに、`@pecot-actions/v3.0.0-next.1` への参照がある
      And main に、pecot-actions を minor に指定した version plan がある
      When 開発者が、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$SHA"}
        """
      Then `actions/workflows/` のワークフローの `@pecot-actions/v3.0.0-next.1` への参照が変更されない

  @req-nx-release-migration-003
  Rule: 配布物が依存するライブラリをリリースすると、ライブラリに依存する配布物のバージョンも、配布物の version plan が無くても、同じリリースで patch のバージョンに更新する

    Scenario: text-rules だけの version plan でリリースすると、pecot-visual のバージョンも更新する
      Given `libs/text-rules/package.json` のバージョンが 0.2.18 になっている
      And `plugins/pecot-visual/.claude-plugin/plugin.json` のバージョンが 7.0.0 になっている
      And main に、text-rules を patch に指定した version plan だけがある
      When 開発者が、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$SHA"}
        """
      Then リリースのコミットで、`libs/text-rules/package.json` のバージョンが 0.2.19 になる
      And 同じコミットで、`plugins/pecot-visual/.claude-plugin/plugin.json` のバージョンが 7.0.1 になる

    Scenario: workflow-core だけの version plan でリリースすると、pecot-actions と pecot-workflow のバージョンも更新する
      Given `libs/workflow-core/package.json` のバージョンが 0.8.0 になっている
      And 利用者に配布するワークフローが、`@pecot-actions/v3.0.0` を参照している
      And `plugins/pecot-workflow/.claude-plugin/plugin.json` のバージョンが 17.0.0 になっている
      And main に、workflow-core を patch に指定した version plan だけがある
      When 開発者が、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$SHA"}
        """
      Then リリースのコミットで、`libs/workflow-core/package.json` のバージョンが 0.8.1 になる
      And 同じコミットで、`libs/actions/package.json` のバージョンが 3.0.1 になる
      And 同じコミットで、`plugins/pecot-workflow/.claude-plugin/plugin.json` のバージョンが 17.0.1 になる
      And 同じコミットで、利用者に配布するワークフローが、`@pecot-actions/v3.0.1` を参照する

    Scenario: `nx.json` で pecot-actions が workflow-core より前にあっても、workflow-core のリリースで pecot-actions のバージョンも更新する
      Given `nx.json` のリリースグループの並びで、pecot-actions が workflow-core より前にある
      And `libs/workflow-core/package.json` のバージョンが 0.8.0 になっている
      And 利用者に配布するワークフローが、`@pecot-actions/v3.0.0` を参照している
      And `plugins/pecot-workflow/.claude-plugin/plugin.json` のバージョンが 17.0.0 になっている
      And main に、workflow-core を patch に指定した version plan だけがある
      When 開発者が、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$SHA"}
        """
      Then リリースのコミットで、`libs/workflow-core/package.json` のバージョンが 0.8.1 になる
      And 同じコミットで、`libs/actions/package.json` のバージョンが 3.0.1 になる
      And 同じコミットで、`plugins/pecot-workflow/.claude-plugin/plugin.json` のバージョンが 17.0.1 になる
      And 同じコミットで、利用者に配布するワークフローが、`@pecot-actions/v3.0.1` を参照する

    Scenario: pecot-actions だけの version plan でリリースすると、pecot-workflow のバージョンも更新する
      Given 利用者に配布するワークフローが、`@pecot-actions/v3.0.0` を参照している
      And `plugins/pecot-workflow/.claude-plugin/plugin.json` のバージョンが 17.0.0 になっている
      And main に、pecot-actions を minor に指定した version plan だけがある
      When 開発者が、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$SHA"}
        """
      Then リリースのコミットで、`plugins/pecot-workflow/.claude-plugin/plugin.json` のバージョンが 17.0.1 になる
      And 同じコミットで、利用者に配布するワークフローが、`@pecot-actions/v3.1.0` を参照する
