# 設定ファイルへの設定の追加

Step 5 の再開で、Step 1 で確かめた `develop_branch` が null のときに読む。

1. リポジトリの開発ブランチの名前を、決定のカードで聞く。推奨は既定のブランチにする
2. Step 1 の結果の `configPath` の設定ファイルで、`repositories` のそのリポジトリの項目に、`"develop_branch": "<答え>"` を追加する
3. `project_get` を `key` なしで呼び、答えの値が返ることを確かめる
4. 変更した設定ファイルのパスと、変更を commit していないことを伝える。commit するかは利用者が決める
