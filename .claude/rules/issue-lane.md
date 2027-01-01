# Issue の pecot-lane

このリポの Issue は、ボード（pecotcraft の org project 1）の `pecot-lane` で、作業の領域ごとのレーンに分類します。
値は `pecot-workflow`・`pecot-visual`・`pecot-tools`・`docs`・`repo` の 5 つです。
Issue を起票するときは、次の決まりでレーンを決め、`project_fields` の `pecot-lane` に記載します。スキルは、利用者が分類の値を指定したときだけ値を記載します。この決まりが、その指定にあたります。

## Epic の子の Issue

Epic の子の Issue は、Epic と同じレーンにします。

## Epic と、Epic の子でない Issue

Epic と、Epic の子でない Issue のレーンは、変更の対象で決めます。Epic では、ゴールで変更するもの（プラグインの動作、ドキュメントサイト、テストレポートなど）を、変更の対象とします。要件定義書のサイトを作成するツールを配布する Epic は、`docs` にします。

| 変更の対象 | レーン | Epic の例 |
|:---|:---|:---|
| `plugins/pecot-workflow` | `pecot-workflow` | #47・#969・#1150 |
| `packages/pecot-actions`（pecot-actions のワークフローが `uses:` で実行する action）・`libs/workflow-core`（pecot-workflow に同梱） | `pecot-workflow` | #969 |
| `plugins/pecot-coordinator` | `pecot-workflow` | #755 |
| `plugins/pecot-visual` | `pecot-visual` | #37・#39・#43 |
| `libs/text-rules`（pecot-visual に同梱） | `pecot-visual` | |
| `plugins/pecot-tools` | `pecot-tools` | #48 |
| 複数のプラグイン | `repo` | #1071 |
| ドキュメントサイトとテストレポート（表示する内容と、作成・公開の処理）。例: `tools/docs-site`、`tools/ci/src/pages_site`、`pages-*.yml`、`test-report.yml`、`tools/ci/src/test_report` のレポートを作成する処理 | `docs` | #645・#1708 |
| `tools` の下の、ほかの開発ツール（利用者に配布しない） | `repo` | |
| このリポジトリの開発の仕組み（ツールチェーン・CI・リリース・ボードを同期する Lambda・テストの仕組み） | `repo` | #46・#1722 |

次の Issue は、表の 2 つの行に当てはまるように見えます。レーンは、次のとおりに決めます。

- プラグインか開発ツールの変更に合わせて、サイトの文章も更新する Issue は、プラグインか開発ツールの行で決める
- `tools/ci/src/test_report` の変更でも、テストの実行・テストレベル・step の検査の変更を目的とする Issue は、`repo` にする
- `tools/living-docs` か `tools/scenario-runs` を変更する Issue は、テストレポートに表示する内容の変更を目的とするときだけ、`docs` にする
- ゴールで、ドキュメントサイトに加えてプラグインの動作も変更する Epic は、`repo` にする
  - 例: #1214 は、サイトの要件の作成元と、pecot-workflow がテストを作成する手順を変更する

`pecot-coordinator` のレーンはありません。coordinator は pecot-workflow の流れの Issue を割り振るプラグインなので、`pecot-workflow` にします。

起票するエージェントが受け持つレーンは、判断に使用しません。Epic の子の作業から出た Issue も、Epic の子でなければ、この表で決めます。

- 例: `repo` の Epic #1214 の子の作業から起票した #1752 は、`pecot-workflow` にする。変更の対象が w-active のスキルのため
