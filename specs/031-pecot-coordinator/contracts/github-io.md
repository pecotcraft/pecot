# Contract: スレッドの GitHub の読み書きと、使う手

スレッドが使う pecot-workflow の GitHub の読み書きを、この表の手に移す（FR-013〜FR-019）。
GitHub Actions だけで動く処理（`auto_*`・`review_finish`・`board_sync`・`tracker_sync`）は `actions/` に移し、この表に載せない（FR-010・FR-012）。

調べた元:

- GitHub MCP Server のソース: github/github-mcp-server の commit `7edc2dd123a8923db389de8772170663cb2d8e17`（2026-11-25）。ツールの入力は `pkg/github/__toolsnaps__/*.snap`、Insiders は `docs/insiders-features.md`
- pecot-workflow の呼び出し: `plugins/pecot-workflow/cli/src/infra/github/` と、それを呼ぶ `commands/`
- クラウドのスレッドでの確かめ（2026-11-26、利用者がスレッドに残した記録）
- このスレッドでの確かめ（2026-11-26）: claude.ai のコネクタの GitHub 公式の MCP で、sandbox の Issue（pecotcraft/pecot-sandbox#632、題に `[cuj 756-m7q2]`）に書いた。クラウドのスレッドと同じく claude.ai のサーバーからつなぐ MCP
- Phase 2 の確かめ（2026-11-26、#789）: claude.ai のコネクタを toolset ごとに 3 つ（`/x/projects`・`/insiders`・`/x/actions`）つなぎ、sandbox で動かした。操作と結果は [verification/github-io.md](../verification/github-io.md)
- コネクタを 1 つにまとめる確かめ（2026-11-30、#983）: github/github-mcp-server の commit `1a3b6a7a9151343200f3566ac24ea5db29f7319e` の `docs/remote-server.md`（URL Path Parameters）と `docs/feature-flags.md`（Enabling a flag）
- Copilot CLI で前提のツールを出す確かめ（2026-12-01、#985）: 端末の GitHub Copilot CLI 1.0.117 で動かした。操作と結果は [verification/github-io.md](../verification/github-io.md) の T015。
  ツールを名前で指しても feature flag を外さないことは、github/github-mcp-server の commit `1a3b6a7a9151343200f3566ac24ea5db29f7319e` の
  `pkg/inventory/filters.go`（`isToolEnabled`）と `pkg/github/issue_dependencies.go`（2 つのツールの `FeatureRule`）で読んだ

「手」の列の値:

- `公式の MCP`: GitHub MCP Server の一般のツールにある
- `features`: features の `issue_dependencies`（claude.ai のコネクタは `?features=`、Copilot CLI は `X-MCP-Features` ヘッダー）で出るツール
- `actions/`: 公式の MCP に無いので、`actions/` のワークフローの中で行う。スキルが `actions_run_trigger` で起動する（FR-016）

claude.ai のコネクタは、全部の toolset を開く `/x/all` に features を付けた 1 本でつなぐ。

```text
https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral
```

insiders は使わない。insiders は `list_*` の結果を CSV にし（`csv_output`）、チェックのツールに渡せないため。
GitHub Copilot CLI の組み込みの GitHub MCP（`github-mcp-server`）には、features を渡す設定が無い。
`--enable-all-github-mcp-tools` で全部の toolset を開いても、前提のツールは出ない。
GitHub MCP Server は、ツールを名前で指しても feature flag を外さないので、`--add-github-mcp-tool` でも出ない。
そこで、同じ名前のサーバで組み込みを上書きし、`/x/all` に `X-MCP-Features` ヘッダーで同じ features を渡す。

```bash
copilot \
  --additional-mcp-config '{"mcpServers":{"github-mcp-server":{"type":"http","url":"https://api.githubcopilot.com/mcp/x/all","headers":{"X-MCP-Features":"issue_dependencies,mcp_apps_disable_form_deferral"},"tools":["*"]}}}' \
  --mcp-github-auth github-mcp-server=https://api.githubcopilot.com
```

- 資格情報は、`--mcp-github-auth` で、Copilot CLI にサインインした GitHub のアカウントのものを渡す
- claude.ai のコネクタと同じ `?features=` の URL は使えない。`--mcp-github-auth` が、query string のある URL を「The MCP endpoint must be a literal, credential-free URL on its approved origin.」で断る
- サーバの名前は、組み込みと同じ `github-mcp-server` にする。Copilot CLI の custom agent の `tools` にある `github/*` は、組み込みのサーバ `github-mcp-server` を指す。別の名前で足したサーバのツールは、custom agent に渡らない

## 1. 公式の MCP で行う

| 読み書き | 今の pecot-workflow のツール | GitHub 公式の MCP のツール | 2026-11-26 の実物 |
|---|---|---|---|
| Issue の起票・題・本文・ラベル・Issue type・milestone | `issue_create`・`issue_edit` | `issue_write`（create・update）・`update_issue_*` | 起票・ラベルは通った |
| Issue を閉じる・開き直す（`state_reason`） | `session_finish`・`issue_reopen` | `issue_write`（update の `state`・`state_reason`） | 閉じるのは `not_planned`・`completed` が、そのとおり残った。開き直しは `state: open` だけを渡す。Phase 2 では `state_reason: reopened` が入力の検証で断られ、渡さずに開くと GitHub が `REOPENED` にした |
| Issue fields の値を書く・消す | `issue_create`・`issue_edit` の `attributes` | `issue_write` の `issue_fields`（single select は `field_option_name`、日付は `value`、消すときは `delete: true`） | 2026-11-26 に通った。書く・消すの両方 |
| 親（sub-issue） | `issue_create` の `parent_epic` | `sub_issue_write`・`issue_write` の `parent_issue_number` | `sub_issue_write` は通った |
| Issue へのコメント | `issue_comment` | `add_issue_comment`・`update_issue_comment` | 通った。本文は変わらない |
| Issue・PR・ボードの読み取り | `issue_show`・`issue_check`・`board_show`・`pr_show`・`pr_check` | `issue_read`・`list_issues`・`search_issues`・`pull_request_read`・`projects_get`・`projects_list` | 通った |
| ボードに足す・外す | `board_add`・`issue_create` | `projects_write`（`add_project_item`・`delete_project_item`） | 通った |
| 進行の欄・ボードのフィールドを書く・消す | `board_move`・`session_start`・`issue_edit` | `projects_write`（`update_project_item`。Issue の番号で item を引き、single select は値の名前で渡し、`null` で消す） | 通った。single select・日付を書いて、`null` で消せた |
| アーカイブした item を戻す | `issue_reopen` | `projects_write` で外して足し直し、`Status` を `null` で消してから欄を書き直し、最後に `issue_write` で開く | 通った。アーカイブした item は書き換えられず、足し直すと欄が消えた別の item になる。`Status` が `Done` のまま開くと、ボードの自動化が Issue を閉じ直す。この順で、`issue_reopen` と同じ状態に戻った |
| ボードとビューを作る | `project_create` | `projects_write`（`create_project`・`create_project_view`） | 通った。pecot の欄と、ビューの列・行の分け方は作れないので、`actions/` の `project-fields`・`project-view` で足す |
| ブランチを作る | `session_start` | `create_branch` | 通った |
| PR を作る・本文・draft・base を変える | `pr_create`・`pr_restack` | `create_pull_request`・`update_pull_request` | 作成は通った。本文は変わらない |
| スタック PR を親のマージの後に載せ替える | `pr_restack` | 行わない。Stacks に登録した PR は、親のマージの後に GitHub が載せ替える | 通った。`update_pull_request_branch` はスタック PR を 403 で断った |
| 担当者・レビュアー | `issue_create`・`pr_create` | `issue_write` の `assignees`・`update_pull_request` の `reviewers` | 通った。App が作った PR に、利用者をレビュアーとして頼めた。今の `pr_create` はレビュアーを頼まない |
| リリース・タグの読み取り | `release_check` | `list_releases`・`get_latest_release`・`get_release_by_tag`・`list_tags` | `list_releases`・`list_tags` は 2026-11-26 に通った（sandbox にはまだ無いので空） |
| ブランチ間の commit の数 | `release_check` | `list_commits` を数える | 2026-11-26 に通った |
| リポの持ち主の種類・既定のブランチ | `project_*`・`release_*` | 既定のブランチは `search_repositories`（`minimal_output: false`）。持ち主の種類は `get_me` の login と比べ、同じなら人、違えば組織とする | 通った。ボードを作れるのは自分か、自分が入っている組織だけなので、login と違う持ち主は組織になる |
| ファイルの commit | （git） | `push_files`・`create_or_update_file` | 通った |
| `actions/` のワークフローを起動して結果を読む | なし（新しい） | `actions_run_trigger`・`actions_list`・`actions_get`・`get_job_logs` | 通った。起動は run の ID を返さないので、`run-name` に入れた値を `list_workflow_runs` の `display_title` で探す。job summary を読むツールは無いので、結果は `get_job_logs` でログの行から読む |

## 2. features で出るツールで行う

| 読み書き | 今の pecot-workflow のツール | GitHub 公式の MCP のツール | 2026-11-26 の実物 |
|---|---|---|---|
| 前提（blocked-by）を付ける・外す・読む | `issue_create` の `blocked_by`・`issue_block`・`issue_unblock`・`issue_show` | `issue_dependency_write`・`issue_dependency_read` | `/insiders` のコネクタで通った。前提だけを書くので、カードの `Blocked` への移動は `projects_write` で別に行う。2026-12-01 に、Copilot CLI 1.0.117 の `X-MCP-Features` ヘッダーの形で `issue_dependency_read` が通った。custom agent の中でも通った |

## 3. `actions/` で行う

token の列の値は、[contracts/actions-interface.md](actions-interface.md) の 2 節に書く。

| 読み書き | 今の pecot-workflow のツール | 今の呼び方 | 2026-11-26 の実物 |
|---|---|---|---|
| ブランチと Issue のつながり（Development 欄） | `session_start` | GraphQL `createLinkedBranch` | 通った |
| スタック PR の登録・読み取り | `pr_create`・`pr_merge` | REST Stacks API | 通った |
| ボードのフィールドを作る・名前を変える・消す・選択肢を直す | `project_init` | GraphQL `createProjectV2Field`・`updateProjectV2Field`・`deleteProjectV2Field` | 通った |
| ビューの列・行の分け方 | `project_create` | REST `POST /orgs/{org}/projectsV2/{number}/views` の `group_by`・`vertical_group_by` | 通った |
| リポをボードにつなぐ | `project_link` | GraphQL `linkProjectV2ToRepository` | 通った |
| リポの「head ブランチを自動で消す」設定を読む | なし（新しい。FR-018） | REST `GET /repos/{owner}/{repo}` の `delete_branch_on_merge` | 通った。公式の MCP の `search_repositories` は返さない |
| Actions の secret と variable の名前の一覧 | `workflow_doctor` | REST `/actions/secrets`・`/actions/variables` | 試した 3 つの token は、どれも権限が無く 403 だった |
| リリースを作る | `release_create` | REST `POST /releases` | 通った |
| PR に画像を載せる（user-attachments） | w-pr の `gh pr edit --attach`（端末） | 同じ。クラウドでは gh が PR を引けないので、Actions の `pr-attach` で gh を起こす | 2026-11-28 に sandbox で試した。`GITHUB_TOKEN`・App の installation token・App の user access token は 404。gh の OAuth トークンと fine-grained PAT（Contents・Pull requests の write）は 201 |
| Markdown を GitHub と同じ HTML にする（スクリーンショットの下見） | w-pr の `gh api markdown`（`POST /markdown`） | Actions の `markdown-render` が `POST /markdown` を呼ぶ。Markdown と HTML は一時ブランチ `pecot-render/<ID>` で受け渡す | 2026-11-28 に、リポにつながったクラウドのスレッドで `POST /markdown` は 403（リポの範囲の endpoint でない）。Issue の `body_html` は通り、`POST /markdown` の gfm と同じ HTML だった |

## 4. 行わない

| 読み書き | 扱い |
|---|---|
| リモートのブランチを消す（`session_finish`・`branch_delete`・`release_merge`） | pecot は消さない。リポの「head ブランチを自動で消す」設定に任せる（FR-018）。例外は、pecot が自分で作った `pecot-attach/` の一時ブランチで、Actions の `pr-attach` が `GITHUB_TOKEN` で消す |
| マージ（`pr_merge` の本来の使い方） | 利用者が GitHub の画面で行う |
| 非同期のマージ（`merge-async`。sandbox で画面のマージを再現する） | merge queue のあるリポでは、Actions の token も公式の MCP の `merge_pull_request` も、キューに入れられなかった。sandbox の CUJ では、今の `pr merge` と同じく、手元の利用者の token で入れる |

## 5. `gh api` の REST で行う（FR-013 の例外）

# 1434 で、この節の待ち受けのスクリプトを pecot-workflow の MCP ツール `pr_wait` に置き換えた。`pr_wait` は gh を実行せずに、次の表の REST API を直接呼び出す。gh は、トークンの取得（`gh auth token`）だけに使用する。例外の理由は `.claude/rules/pecot-workflow-tools.md` の表にある。以下は、置き換える前の記録である。

w-pr の待ち受けのスクリプト（`skills/w-pr/scripts/wait-pr.cjs`）は、background で PR を読み続ける。
background のスクリプトからは MCP のツールを呼べず、公式の MCP には queue の状態を返すツールも無い。
クラウドのプロキシは GraphQL を止め、REST は通す（[cloud-environments の GitHub proxy](https://code.claude.com/docs/en/cloud-environments)）。
そこで、この読み取りだけは `gh api` の REST で行う。

| 読むもの | REST | 2026-11-28 の実物 |
|---|---|---|
| merge queue の出入り | `GET /repos/{owner}/{repo}/issues/{n}/timeline` の `added_to_merge_queue`・`removed_from_merge_queue` | sandbox の PR #790 で、GraphQL の `AddedToMergeQueueEvent`・`RemovedFromMergeQueueEvent` と同じ数が返った。マージのときは `merged` の後に `removed_from_merge_queue` が並ぶ |
| PR の状態・コンフリクト・head | `GET /repos/{owner}/{repo}/pulls/{n}` の `state`・`merged`・`mergeable`・`head.sha` | 通った |
| head の CI | `GET .../commits/{sha}/check-runs?filter=latest` と `GET .../commits/{sha}/status` の `statuses` | 2 つから求めた結果が、pecot の PR #930・#927・#868・#865・#681 と sandbox の PR #790 で、GraphQL の `statusCheckRollup` と同じだった。combined status の `state` は、status が 0 件でも `pending` になる。sandbox の PR #799 で、ruleset の必須チェック `version-plan` の報告が無くても、`statusCheckRollup` は `SUCCESS` だった |

- ページは、`gh api --paginate --slurp` で `link` ヘッダの `rel="next"` をたどって読む
- `added_to_merge_queue`・`removed_from_merge_queue` は、GitHub の文書の issue event types の一覧に無い。REST で queue の出入りを PR に紐づけて読めるのは、この出来事だけなので使う（2026-11-28 に利用者が許した）。返らなくなったときは `DEQUEUED` を出さずに待ち続け、マージ・クローズ・コンフリクトは今までどおり拾う
- クラウドでは、セッションにつないだリポの API だけが通る。つないでいないリポは 403 になり、待ち受けは止まる
- 必須チェックは読まない。`statusCheckRollup` と同じく、報告の届いた CI だけでまとめる（2026-11-29 に利用者が決めた）
- GHES で、timeline の queue の出来事が使えるかは確かめていない
