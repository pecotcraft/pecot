# 設定ファイルへの設定の追加

Step 5 の再開で、Step 1 で確かめた `develop_branch` が null のときに読む。

設定ファイルは、`.pecot/config/projects/` にあるプロジェクトの設定の JSON を指す。値は利用者が決め、エージェントが設定ファイルを直接変更する。

1. リポジトリの開発ブランチの名前を、決定のカードで利用者に聞く。リポジトリの既定のブランチを推奨の選択肢にする
2. Step 1 の `project_get` の結果の `configPath` の設定ファイルを変更する。`repositories` の、そのリポジトリの項目に、答えを `develop_branch` として追加する。ほかの項目の値は変更しない

   ```json
   {
     "owner": "example-org",
     "name": "example-app",
     "develop_branch": "main"
   }
   ```

3. pecot-workflow の MCP ツール `project_get` を `key` なしで呼び、`repositories` に答えの値があることを確かめる。無ければ、追加した項目の名前と位置を修正する
4. 変更した設定ファイルのパスと、変更を commit していないことを返信に記載する。変更を commit するかは利用者が決める
5. 答えのブランチを開発ブランチにして、「分解の作業の再開」の手順 1 のコマンドから続ける
