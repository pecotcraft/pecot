# Issue の pecot-lane

このリポの Issue は、ボード（pecotcraft の org project 1）の `pecot-lane` で、作業の領域ごとのレーンに分類します。
値は `pecot-workflow`・`pecot-visual`・`pecot-tools`・`repo` の 4 つです。
Issue を起票するときは、次の決まりでレーンを決め、`project_fields` の `pecot-lane` に記載します。スキルは、利用者が分類の値を指定したときだけ値を記載します。この決まりが、その指定にあたります。

## Epic の子の Issue と関連の Issue

Epic の子の Issue と、Epic の作業から出た関連の Issue は、Epic と同じレーンにします。
関連の Issue は、Epic の子の Issue の調査・計画・レビュー・実装の途中で必要となり、Epic の sub-issue としてつながないまま起票する Issue です。
変更するファイルが別のプラグインにあっても、Epic のレーンにします。

- 例: Epic #1214（`repo`）の子の作業で、計画のテンプレート（`plugins/pecot-workflow`）の誤りを修正するために起票した #1238 は、`repo` にする

## Epic

Epic のレーンは、Epic のゴールで動作を変更するプラグインで決めます。

| 変更の対象 | レーン | 今の Epic の例 |
|:---|:---|:---|
| `plugins/pecot-workflow` | `pecot-workflow` | #47・#969・#1150 |
| `plugins/pecot-coordinator` | `pecot-workflow` | #755 |
| `plugins/pecot-visual` | `pecot-visual` | #37・#39・#43 |
| `plugins/pecot-tools` | `pecot-tools` | #48 |
| 複数のプラグイン | `repo` | #1071 |
| このリポジトリの開発の仕組み（ツールチェーン・CI・テストレポート・公開サイト） | `repo` | #46・#645・#1214 |

`pecot-coordinator` のレーンはありません。coordinator は pecot-workflow の流れの Issue を割り振るプラグインなので、`pecot-workflow` にします。
