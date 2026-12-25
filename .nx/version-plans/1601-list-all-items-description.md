---
pecot-tools: patch
---

公開サイトの `aws_lambda_list_functions` と `aws_athena_get_query_results` の説明を、実際の動作に合わせて修正する。
`max_items` を省略すると全件を返し、`max_items` で件数を制限したときだけ `nextToken` を返す。
プラグインの動作は変わらない。
