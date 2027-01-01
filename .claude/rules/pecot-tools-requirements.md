# pecot-tools の要件

pecot-tools は awscli のラッパーなので、要件（Rule）にするのは、pecot-tools のコードが結果を決める動作だけにします。
計画の作成・レビュー・`.feature` の変更では、要件にするかどうかを、次の決まりで判断します。同じ判断を利用者に質問しません。

## 1. 対象

`plugins/pecot-tools/cli/src/` にある処理を削除すると、エージェントに返る結果が変わる動作だけを Rule にします。
結果が変わらない動作は、AWS か awscli が決めている動作です。この動作の Rule とシナリオは作成しません。

## 2. ツールの説明文

説明文の内容の Rule とシナリオは作成しません。AWS の文書かコードと読み比べ、結果を PR に記載します。
説明文だけを変更する計画の Rules は「なし」にします。

## 3. 共通の Rule

2 つ以上のツールにある同じ動作は、主語を「pecot-tools は」とした 1 件の Rule にし、共通ルールの `.feature` に記載します。
ツールごとの値の違いは、シナリオに記載します。

## 4. ツールごとの Rule

awscli の結果を返すツールの Rule は、「結果を返す」の 1 件にします。
シナリオは、結果を返す例 1 件と、「1. 対象」に当てはまる動作の例だけにします。
Rule を追加するのは、そのツールだけにある動作が「1. 対象」に当てはまるときだけにします。

## 5. 書き方

1 つの Rule には 1 つの動作を短い 1 文で記載します。
Rule には「上限を超えたなら」のように条件だけを記載し、上限の日数などの具体的な値はシナリオに記載します。
文の構文は、`plugins/pecot-workflow/skills/w-active/references/feature-files.md` の「Rule とシナリオの書き方」に従います。
既存の Rule に含まれる動作には、シナリオだけを追加します。

## 例

| 動作 | 判断 | 理由 |
|---|---|---|
| `aws_sqs_get_queue_attributes` で属性の名前を省略すると、すべての属性を返す | Rule にする | pecot-tools が `All` を補う。補わなければ、属性は返らない |
| ARN や URL の書式に違反する値を拒否する | 共通の Rule にする | 複数のツールで、pecot-tools が awscli の実行の前に拒否する |
| `aws_logs_get_log_events` で `start_from_head` を指定しないと、新しいイベントから返す | Rule にしない | pecot-tools も `false` を指定するが、AWS の既定値と同じなので、結果は変わらない |
| `region` を省略すると、プロファイルのリージョンを使用する | Rule にしない | pecot-tools は `--region` を指定せず、awscli がリージョンを決める |
| 結果が 0 件のとき、空の配列を返す | Rule にしない | AWS の空の配列をそのまま返す。`aws_s3_ls` と `aws_sqs_list_queues` は、pecot-tools が空の出力を変換するので、Rule かシナリオに記載する |
| `period` の値の範囲 | Rule にしない | AWS が決める。説明文で案内する |
