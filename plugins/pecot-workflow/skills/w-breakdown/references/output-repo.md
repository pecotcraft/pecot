# 作成先のリポジトリの判定

Step 2 で、speckit の成果物（`specs/` 配下のファイル）を作るリポジトリを決めるときに読む。

`session_show` の `repository`（CWD のリポ）と、Step 1 で確かめた `project.aggregation_repo` を比べる。

- `aggregation_repo` が null か、CWD のリポと同じなら、CWD のリポで進む
- 異なるときは中止し、`aggregation_repo` のリポのワークツリーで w-breakdown を再実行するよう案内する
- `repository` が無いときは、現在地が想定のリポかを決定のカードで聞く
