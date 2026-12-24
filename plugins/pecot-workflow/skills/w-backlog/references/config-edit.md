# 設定ファイルへの設定の追加

Step 4 で、利用者が「先に設定する」を選んだときに読む。

設定ファイルは、`.pecot/config/projects/` にあるプロジェクトの設定の JSON を指す。値は利用者が決め、エージェントが設定ファイルを直接変更する。

1. 集約リポジトリの `owner/repo` を、決定のカードで利用者に聞く
   - 選択肢には、pecot-workflow の MCP ツール `project_get` を `key` なしで呼んだ結果の `repositories` を使う。推奨は、Epic をまとめて管理する用途のリポジトリにする
   - 最後の選択肢は「言葉で答える」にする
2. 1 の結果の `configPath` の設定ファイルに、答えを `aggregation_repo` として最上位に追加する。ほかの項目の値は変更しない

   ```json
   "aggregation_repo": "example-org/roadmap"
   ```

3. `project_get` を `key: aggregation_repo` で呼び、答えの値が、結果の `value` にあることを確かめる。無ければ、追加した項目の名前と位置を修正する
4. 変更した設定ファイルのパスと、変更を commit していないことを、Step 6 で題と本文を投稿するときに、同じ返信に記載する。変更を commit するかは利用者が決める
5. Step 5 へ進む
