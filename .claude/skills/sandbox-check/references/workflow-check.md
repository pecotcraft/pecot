# 配布するワークフローの確認

Step 5 で、利用者に配布するワークフローか pecot の action の変更を、マージの前に動かして確かめるときに読む。

利用者に配る workflow は、このリポの `main` の `.github/workflows/` と同じ写しを、テスト環境の `main` にも置いている。`sandbox-diff.sh` は、テンプレートではなく、この 2 つの写しを比べる。

テスト環境には `packages/pecot-actions/` が無い。テスト環境の写しは、pecot の action を `pecotcraft/pecot/packages/pecot-actions/<処理>@main` で呼ぶ。このリポだけの step（`Check out the pecot actions`）も持たない。
`pecot-*:*:begin`〜`:end` の囲みの中は、利用者が自分のリポに合わせて書く。テスト環境ではワークフローの既定のまま置く。
`sandbox-diff.sh` は、この 3 つの違いをそろえてから比べる。囲みの中は比べない。

| 配るもの | `sandbox-diff.sh` の比べ方 | 確かめの手順 |
|:---|:---|:---|
| ボードの同期（`pecot-board-sync.yml`） | 有無と中身 | このページの手順 1〜6 |
| 自動レビュー（`pecot-review.yml`） | 有無と中身 | 「自動レビューの確認」のページ |
| 引き継ぎ（`pecot-handoff.yml`） | 有無と中身 | 「引き継ぎの確認」のページ |
| 手の無い操作（`pecot-github-ops.yml`） | 有無と中身 | `pecotcraft/pecot` の `specs/031-pecot-coordinator/tasks.md` の T073。手順 1〜3・5・6 で写しを入れて戻し、手順 4 の代わりに `actions_run_trigger` で operation ごとに起動する |

利用者に配る `packages/pecot-actions/workflows/pecot-board-sync.yml` か、それが呼ぶ action を直したときは、マージの前に動かす。テスト環境の `.github/workflows/` に入れる。`uses:` は、作業ブランチの `packages/pecot-actions/<処理>/dist/index.mjs` を読む。
テスト環境の `main` の workflow を書き換えるので、この確かめは一度に 1 人で行う。

1. 作業ツリーで `pnpm exec nx run pecot-actions:build` を打って `dist` を作り直し、作業ブランチに commit して push する
2. 作業ツリーのテンプレートを写し、pecot の action の行を `pecotcraft/pecot/packages/pecot-actions/<処理>@<作業ブランチの名前>` に置き換える
3. テスト環境の clone で、写しを入れる PR を SKILL.md の手順で作る。`gh pr merge <番号> -R pecotcraft/pecot-sandbox` で merge queue に入れる。マージ方法は merge queue が決めるので、`--squash` などを付けない。
   `issues` の契機では既定のブランチの workflow を実行するので、マージするまで修正した workflow は実行されない。`pull_request` の契機では、PR を base のブランチにマージした状態の workflow を実行する。
   `workflow_dispatch` は、起動するときに渡す `ref` のブランチの定義で動く。既定のブランチに同じ名前のファイルがあれば、写しを入れたブランチを `ref` にして、マージの前に動かせる
4. PR・Issue を変えるか、`gh workflow run pecot-board-sync.yml -R pecotcraft/pecot-sandbox` で起動し、次の 2 つを確かめる
   - 実行の `Sync the board` の step が成功し、ログに `moved:`・`set:` の行が出ること
   - `projects_list`（`list_project_items`）で読んだ、動かす見込みのカードの列か Status が変わったこと
5. 写しをこのリポの `main` の中身に戻す。方法は「sandbox-ops での比較と片付け」のページの「ワークフローの写しの更新」の表の「手で更新する方法」
6. sandbox-ops の diff でずれが 0 件であることを確かめる

定期の起動はテスト環境には届かない。テスト環境の写しは `schedule` を持たない。このリポの Lambda（`tools/ci/src/board-sync/`）は、`handler.mjs` がリポの ID を比べて、`pecotcraft/pecot` だけを起動する。
