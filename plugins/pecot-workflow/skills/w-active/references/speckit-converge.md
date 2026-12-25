# 実装と spec の比較

Step 7 の 3 で、tasks.md に未完了のタスクが残っていないときに読む。

spec の要件が実装されないまま Epic の作業が完了することを防ぐため、最後のフェーズの実装の後に、実装と spec を比較する。

1. `.specify/feature.json` を、次の内容にする。`/speckit.converge` は、このファイルで対象のディレクトリを決める

   ```json
   {
     "feature_directory": "specs/<ディレクトリ>"
   }
   ```

2. `/speckit.converge` を実行する
3. 結果ごとに、次の処理を実行する

   | 結果 | 処理 |
   |---|---|
   | Converged（tasks.md は変わらない） | 結果が Converged であることを、PR の作成の後の返信に記載する |
   | tasks.md に `## Phase N: Convergence` の節が追加された | tasks.md を commit して PR に含める。追加されたタスクと、PR のマージの後に `/pecot-w:w-issueize` で Issue を作成する案内を、PR の作成の後の返信に記載する |

追加されたタスクは Issue にし、利用者が計画を承認した後に実装する。
