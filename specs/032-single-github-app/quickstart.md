# Quickstart: 利用者が作成する GitHub App を 1 つにする

plan の CUJ を実行するときの前提と手順です。値の定義は [data-model.md](data-model.md)、`app_create` の入出力は [contracts/app-create.md](contracts/app-create.md) にあります。

## 前提条件

- 利用者の端末で、pecot-workflow を有効にした Claude Code のセッションを実行できる
- 端末の gh が使い捨てのリポ `pecotcraft/cuj-<Issue番号>-<乱数>` に secret を登録できるアカウントでログインしている
- 使い捨てのリポに、新しい形の雛形（`pecot-github-ops.yml`・`pecot-board-sync.yml`）を配置した

## 手順と結果

手順ごとに、次の結果になることを確かめます。

1. 端末のセッションで、`app_create` を `repos: [<使い捨てのリポ>]`・`owner_type: organization`・`registration: repository`・`name: pecot-workflow-cuj-<Issue番号>-<乱数>` で実行する。組織の鍵は `pecot-workflow-pecotcraft` が使うので、使い捨てのリポの鍵はリポに登録する。
   結果: elicitation で、127.0.0.1 の URL が提示される
2. URL を開き、作成画面で「Create GitHub App」を押す。
   結果: ツールが完了し、`registered` に、登録先 `repository` の `PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_WORKFLOW_APP_PRIVATE_KEY` が含まれる
3. 結果の `install_url` を開き、App を使い捨てのリポにインストールする。
   結果: インストールの画面のほかに、利用者が入力する値が無い
4. github-ops の `project-fields`・`project-view`・`project-link`・`workflow-doctor` を実行する。
   結果: すべての操作の `PECOT_RESULT` が `"ok": true` になる
5. 使い捨てのリポで PR をマージする。
   結果: ボードの同期が成功し、ボードの列が更新される
6. `workflow_doctor` を実行する。
   結果: 鍵と権限の項目が合格になる
7. ツールの結果・会話の記録・Actions のログを `BEGIN RSA PRIVATE KEY` で検索する。
   結果: 一致する行が無い
