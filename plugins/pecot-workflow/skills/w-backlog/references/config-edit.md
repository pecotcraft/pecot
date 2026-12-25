# 設定ファイルへの設定の追加

Step 4 で、利用者が「先に設定する」を選んだときに読む。

1. 集約リポジトリの `owner/repo` を、決定のカードで聞く。選択肢は、pecot-workflow の MCP ツール `project_get` を `key` なしで呼んだ結果の `repositories` と、「言葉で答える」にする
2. 1 の結果の `configPath` の設定ファイルの最上位に、`"aggregation_repo": "<owner/repo>"` を追加する
3. `project_get` を `key: aggregation_repo` で呼び、答えの値が返ることを確かめる
4. 変更した設定ファイルのパスと、変更を commit していないことを、Step 6 の返信に書く。commit するかは利用者が決める
