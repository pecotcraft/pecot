# pecot の action

利用者のリポのワークフローが `uses:` で呼ぶ GitHub Actions の action と、そのワークフローの雛形です。どの action も AI を呼ばずに動きます。

## action の一覧

| action | 中身 | 呼ぶ雛形 |
|---|---|---|
| `board-sync` | ボードの列と札を、判定どおりに直す | `pecot-board-sync.yml` |
| `session-finish` | マージした PR の Issue を閉じ、待っていた Issue を動かす。ブランチは消さない | `pecot-board-sync.yml` |
| `review-finish` | 自動レビューが止まったときだけ、PR にその旨を書く | `pecot-review.yml` |
| `auto-gate` | 自動処理を進めるかと、その種類を決める | `pecot-auto.yml` |
| `auto-start` | 自動処理を始め、続けるための文脈をファイルに書く | `pecot-auto.yml` |
| `auto-finish` | 自動処理の結果のコメントを書き、待ちの Status を書いて起動ラベルを外す | `pecot-auto.yml` |
| `release-check` | リリースを出す前に、alert・CHANGELOG・タグ・リリースするコミットを確かめる | なし（このリポの `release.yml`） |
| `tracker-sync` | Dependabot の PR か security alert を、Tracker 1 件にそろえる | なし（このリポの `security-alerts.yml`・`dependabot-prs.yml`） |
| `github-ops` | 公式の GitHub の MCP に手の無い操作を 1 つ行い、結果を `PECOT_RESULT` の行に出す | `pecot-github-ops.yml` |

## github-ops の操作

スキルが、公式の GitHub の MCP の `actions_run_trigger` で `pecot-github-ops.yml` を起動します。`operation` で操作を選び、操作ごとの値を `params` に JSON で渡します。

| operation | params | result | token |
|---|---|---|---|
| `link-branch` | `issue`・`branch`・`base`（省くと既定のブランチ） | `issue`・`branch`・`base`・`sha` | `GITHUB_TOKEN` |
| `stack-register` | `pr`・`parent_pr` | `change`（`created`・`added`・`unchanged`）・`number`・`pull_requests` | `GITHUB_TOKEN` |
| `project-fields` | `project`・`changes`（`create`・`rename`・`delete`・`set-options` の並び） | `project`・`applied`・`fields`（欄と選択肢の ID） | App（Organization projects: write） |
| `project-view` | `project`・`name`・`column`・`row` | `created`・`number`・`url` | App（Organization projects: write） |
| `project-link` | `project`・`repo`（省くとこのリポ） | `project`・`repo`・`status`（`linked`・`already_linked`） | App（Organization projects: write・Contents: write） |
| `repo-settings` | なし | `delete_branch_on_merge`・`default_branch`・`owner_type` | `GITHUB_TOKEN` |
| `workflow-doctor` | `project`（省ける。ボードの番号） | `secrets`・`variables`（名前と `complete`）・`workflows`（置いた雛形の目印）・`trigger_label`（起動ラベルの名前）・`auto_project`（変数 `PECOT_AUTO_PROJECT` の値。空なら無い）。`project` を渡すと、`project_workflows`（`project` と、既定の自動化の `name`・`enabled`）か、読めなかった理由の `project_workflows_error` | App（Secrets: read・Variables: read。`project` を渡すと Organization の Projects: write も。GitHub は、ボードの自動化を書ける token にだけ返す） |
| `release-create` | `tag`・`sha`・`body`・`name`（省くとタグ）・`prerelease` | `id`・`tag`・`url` | App（Contents: write） |
| `pr-attach` | `pr`・`branch`（`pecot-attach/<ID>`） | `pr`・`files`・`deleted_branches` | fine-grained PAT（アップロードと本文の書き換え）と `GITHUB_TOKEN`（ブランチの読み取りと削除） |
| `markdown-render` | `branch`（`pecot-render/<ID>`） | `branch`・`sha`・`files`（`markdown`・`html` の組）・`deleted_branches` | `GITHUB_TOKEN`（Contents: write） |

- 結果は、job のログの `PECOT_RESULT {"operation","request_id","ok","result"}` の 1 行に出る。失敗したときは `result` の代わりに `error`（`kind`・`message`）が入り、job も失敗になる
- 呼び出し元は、`request_id` に自分で決めた ID を渡し、実行の名前（`pecot github-ops <operation> <request_id>`）で自分の実行を探す
- 何を書くかの判断は呼び出し元が持つ。`workflow-doctor` は名前と目印を返すだけで、揃っているかを判定しない
- `workflow-doctor` の run では、token の step が `permission-actions-variables` に警告を出す
  - 入力が宣言されていないだけで、Variables: read の権限は付く
  - 上流の Issue は github/rest-api-description#5437・actions/create-github-app-token#231
- ボードは、リポと同じ組織のものだけを扱う。個人のアカウントのボードは扱わない
- App の token が使えるのは、ワークフローのリポだけにする。`project-link` だけは、`params.repo` の別のリポもつなげるように、リポを絞らない
- `release-create` に `GITHUB_TOKEN` を使わないのは、`GITHUB_TOKEN` で作ったリリースが `on: release` のワークフローを起こさないため
- `pr-attach` は、一時ブランチ `pecot-attach/<ID>` の画像を PR の本文に載せ（user-attachments の URL）、ブランチを消す。`GITHUB_TOKEN` と App の token では、画像を上げる endpoint が 404 になるので、`attach-token` に fine-grained PAT を渡す
  - PAT を置くのは `pecot-github-ops.yml` の `PECOT_ATTACH_TOKEN`。`pr-attach` を使うときだけ要る
  - 本文で載せる画像の `./<名前>` を指すリンクは、画像の記法（`![説明](./<名前>)`）に直してから載せる。Claude Code のクラウドのセッションで保存した本文は、画像の記法がリンクになるため
  - 直すリンクがあれば、直した本文を `--body-file` で gh に渡す。無ければ本文の flag を渡さず、gh が今の本文を保つ
  - ブランチの読み取りと削除は `GITHUB_TOKEN` で行う。起動に失敗して残った `pecot-attach/*` は、次の `pr-attach` か `markdown-render` が 24 時間より古いものを消す
- `markdown-render` は、一時ブランチ `pecot-render/<ID>` の直下の `.md` を、GitHub の描画（`POST /markdown`、gfm）で HTML にする
  - 描いた `<名前>.html` を足した commit を、同じブランチの先頭に積む。呼び出し元は、その commit を fetch する
  - Markdown の `#123` などは、ワークフローのリポを起点に描く
  - 呼び出し元が後で fetch するので、渡されたブランチは消さない。`pecot-attach/*`・`pecot-render/*` のうち 24 時間より古いものは、次の `markdown-render` か `pr-attach` が消す
  - Claude Code のクラウドのセッションのプロキシは、リポの範囲でない `POST /markdown` を止める。そのため Actions で描く

inputs と outputs は、各 action の `action.yml` にあります。振る舞いの項目は `interface/authored.yaml` にあります。

## 導入

雛形は `templates/` にあります。pecot-workflow の MCP ツール `workflow_install` で置きます。

- `workflow_install` は、雛形の `pecotcraft/pecot/actions/<処理>@pecot-actions/v<版>` を、タグの commit の SHA に直して書く
- 置いたあとの設定は `workflow_doctor` で確かめる
- 前に置いた雛形が npx で `@pecot/workflow-mcp` を呼んでいるときは、`workflow_doctor` が `outdated` を返す。`workflow_install` を `force: true` で呼んで置き直す

雛形ごとに要る secret と variable は、次のとおりです。

| 雛形 | secret と variable |
|---|---|
| `pecot-board-sync.yml` | variable `PECOT_BOARD_SYNC_APP_CLIENT_ID` と secret `PECOT_BOARD_SYNC_APP_PRIVATE_KEY`。または variable `PECOT_BOARD_SYNC_USE_PAT` と secret `PECOT_BOARD_SYNC_TOKEN` |
| `pecot-review.yml` | secret `CLAUDE_CODE_OAUTH_TOKEN` か、variable `PECOT_AGENT_ANTHROPIC_*` の 4 つ |
| `pecot-handoff.yml` | `pecot-review.yml` と同じ |
| `pecot-auto.yml` | variable `PECOT_AGENT_APP_CLIENT_ID` と secret `PECOT_AGENT_APP_PRIVATE_KEY`。モデルの認証は `pecot-review.yml` と同じ |
| `pecot-github-ops.yml` | variable `PECOT_AGENT_APP_CLIENT_ID` と secret `PECOT_AGENT_APP_PRIVATE_KEY`。`pr-attach` を使うときだけ、secret `PECOT_ATTACH_TOKEN`（fine-grained PAT）も要る |

`PECOT_ATTACH_TOKEN` の fine-grained PAT は、次の条件で作ります。

- Resource owner はリポの持ち主、Repository access は Only select repositories でこのリポだけ
- Repository permissions の Contents と Pull requests を Read and write
- 組織では、owner に承認を求められることがある。PAT の持ち主には、リポの write 以上の役割が要る
- 期限が切れると `github-auth` になる。GHES では使えない
- ruleset で `pecot-attach/*` を作れないリポでは使えない

詳しい置き方は、pecot-workflow の w-help の references にあります。雛形ごとに 1 つのファイルです。

## 版の上げ方

action のリリースのタグは `pecot-actions/v<版>` です。

- 置いた雛形は、`uses:` の行を SHA で固定し、末尾のコメントにタグを書く
- `.github/dependabot.yml` に `github-actions` の ecosystem があれば、Dependabot が SHA とコメントの版を一緒に上げる
- 雛形そのものの新しい版は、`workflow_install` を `force: true` で呼んで取り込む

## 開発

- 処理の本体は `src/commands/`、action ごとの起動は `src/<処理>.ts` にある。pecot-workflow と共有する部分は `libs/workflow-core` にある
- `dist/index.js` は rollup でまとめて commit する。`pnpm exec nx run pecot-actions:build` で作り直す。build は `<処理>/dist` を消してから作る。`lint-dist` が、commit した `dist` と作り直したものが同じかを確かめる
- 雛形の正は `templates/`。マーケットプレイスはプラグインのディレクトリだけを配るので、`plugins/pecot-workflow/cli/templates/workflow/` に写しを置く。直したら `pnpm --dir actions run sync-templates --write` で写す
- `interface/generated.json` は `action.yml` から作る。`pnpm --dir actions exec tsx scripts/export-interface.ts --write` で作り直す
- このリポのワークフローは、`uses: ./actions/<処理>` で呼ぶ
