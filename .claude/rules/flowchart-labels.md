# フローチャートのラベルの命名規則

スキルのワークフローのフローチャートでは、図形と線のラベルを、次の表のとおりに記述します。
出典は、Camunda の [Naming BPMN elements](https://github.com/camunda/camunda-docs/blob/8c6a515073829bebb8b7992928a8da3cf48dfa16/docs/components/best-practices/modeling/naming-bpmn-elements.md) です。

| 要素 | 命名規則 | 例 |
|:---|:---|:---|
| 処理 | 「何を・どうする」を、目的語と具体的な動詞で記述する | PR を作成する |
| 分岐 | 分岐には問いを記述し、分岐から出る線には問いへの答えを記述する | PR がマージされたか → はい・いいえ |
| 開始と終了 | 状態で記述する | 中断し、利用者に伝えた |
