# 分解の作業の再開

Step 5 で、Step 4 で既存の分解のタスクを使ったときに読む。次の順に行い、済んだ工程の次から再開する。

1. 対象の spec のディレクトリを、次のコマンドで求める。`<開発ブランチ>` は Step 1 で確かめた `develop_branch` を指す。`develop_branch` が null なら止め、pecot-workflow の MCP ツール `project_link` で `develop_branch` を設定するよう利用者に案内する

   ```bash
   git diff --name-only origin/<開発ブランチ>...HEAD -- specs/
   ```

2. 出たファイルの `specs/<NNN-名前>/` を対象にする。1 つも無ければ、新しく始める。2 つ以上あれば、決定のカードで選んでもらう。候補が 4 つを超えるときは、「利用者に聞く」のページの「候補が 4 つを超えるとき」のとおりにする
3. `.specify/feature.json` が無いか、別のディレクトリを指すときは、次の形に書き直す。speckit 本体はこのファイルで対象のディレクトリを求める

   ```json
   {
     "feature_directory": "specs/<NNN-名前>"
   }
   ```

4. 済んだ工程を、`git log --format=%s origin/<開発ブランチ>..HEAD -- specs/<NNN-名前>/` で求める。新しいほうから読み、最初に工程の名前が出た commit で決める。続ける場所は次のとおり

   | 最後に承認した工程 | 再開する工程 |
   |---|---|
   | tasks | Step 10 |
   | plan | Step 8 |
   | clarify | Step 7 の `/speckit.plan` |
   | specify | Step 7 の `/speckit.clarify` |
   | 無い | Step 6 の承認（spec.md が無ければ `/speckit.specify` から） |
