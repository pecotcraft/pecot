# Research: 利用者が作成する GitHub App を 1 つにする

spec の FR の実装の方式を決めるための調査の結果です。出典は、2026-12-07 に Context7 で取得した文書です。

## R1. 一時コードを受け取る場所

- **Decision**: pecot-workflow の MCP サーバに、ツール `app_create` を追加する。利用者の端末で実行する Claude Code のセッションが、このツールを実行する
- **Rationale**: clarify で、交換と登録は利用者の端末で実行すると決めた。constitution の原則 II は、プラグインの機能を MCP のツールで公開し、同じ機能の CLI のコマンドを別に追加しないと定めている。clarify の答えの「端末の CLI」は、端末で実行する pecot-workflow の MCP サーバのツールとして実装する
- **Alternatives considered**:
  - npx で実行するコマンドを新しく追加する: 原則 II に反する
  - クラウドのスレッドの MCP サーバで受け取る: 利用者のブラウザは、クラウドの VM の localhost に接続できない

## R2. 作成画面の URL を利用者に提示する方法

- **Decision**: MCP の elicitation の URL モードで、localhost のページの URL を利用者に提示する。MCP の 2026-07-28 の仕様の形にする。
  ツールは URL モードの要求を含む `input_required` の結果を返し、クライアントの呼び直しで答えを受け取る（Multi Round-Trip Requests）
- **Rationale**: MCP の仕様（2025-11-25 から）は、資格情報を扱う操作を URL モードで扱うよう定めている（「Servers MUST use URL mode for interactions involving such sensitive information」）。URL モードでは、URL のほかのデータがクライアントに渡らない。
  秘密鍵をモデルとの会話に通さないという clarify の判断と一致する
- ツールは、利用者が作成画面で App を作成し、localhost にリダイレクトされるまで待つ。待つ時間の上限は、一時コードの有効期限より短い 10 分にする
- 2026-12-08 に、Claude Code v2.1.339 と最小の MCP サーバ（`--plugin-dir` で読み込んだプラグインの stdio サーバ）で、次のとおり確かめた
  - Claude Code は、`initialize` で `elicitation: {form: {}, url: {}}` を宣言した。公式の文書（`https://code.claude.com/docs/en/mcp.md` の「Elicitation modes Claude Code declares」）は、v2.1.287 以降の stdio サーバへの宣言として記載している
  - 2026-12-08 の確認は、2025-11-25 の仕様の `elicitation/create` と `notifications/elicitation/complete` の形で確認した。次の 2026-12-09 の確認で、この形は今の Claude Code では動作しないことを確認した
- 2026-12-09 に、Claude Code v2.1.340・SDK 2.4.0 と最小の MCP サーバで、次のとおり確かめた（#1103）
  - Claude Code は MCP 2026-07-28 で接続し、URL モードを宣言した。2026-07-28 の仕様は URL モードを Multi Round-Trip Requests の要求に変更し、完了の通知と `elicitationId` を削除した
  - SDK 2.4.0 では `elicitInput`・`createElicitationCompletionNotifier` が `@deprecated` になり、2026-07-28 の接続では `elicitInput` が例外を投げる
  - ツールが `inputRequired({ inputRequests: { … inputRequired.elicitUrl(…) } })` を返すと、Claude Code は URL と「Open in browser」「I'm done, continue」「Decline」を表示した。
    「I'm done, continue」を押すと同じツールを呼び直し、`inputResponse(…)` は `action: accept` を返した
  - 2025 版の接続には、SDK の legacy shim が `elicitation/create` を送って呼び直しを代行する
  - そのため `app_create` は、1 回目の呼び出しで HTTP サーバを起動して `input_required` を返し、呼び直しで `/callback` の受け取りを待つ。HTTP サーバは呼び出しをまたいでサーバのプロセスの中で生かし、`requestState` の乱数の id で探す。
    `requestState` はプロセスごとの乱数の鍵の HMAC で署名する（仕様の MUST）
  - ツールの呼び出しの打ち切りは、環境変数 `MCP_TOOL_TIMEOUT` で決まる。既定は約 28 時間で、クラウドの環境は 60 秒に設定している。60 秒の環境では、150 秒待つツールが 60 秒で打ち切られた。サーバの設定の `timeout`（ミリ秒）は環境変数より優先され、`900000` を指定すると 92 秒待つツールが成功した。
    pecot-workflow の `.mcp.json` の pecot-workflow のサーバに `timeout: 900000` を指定する
  - stdio のサーバの無応答の打ち切り（既定 30 分）と、2 分を過ぎた呼び出しのバックグラウンドへの移動は、10 分の待機の間には発生しない。公式の文書は、elicitation のダイアログを開いている間はバックグラウンドへ移動しないと記載している
  - URL の長さの上限は約 8,000 字で、localhost のページの URL はこれより短い
- **Alternatives considered**:
  - ツールの結果のテキストで URL を返し、別のツールの呼び出しで完了を待つ: 仕様に URL モードがあり、Claude Code も対応しているので、同じ役割の独自の手順を追加することになる（原則 IV）
  - form モードで一時コードを入力させる: 仕様は資格情報を form モードで扱うことを禁じている。利用者が値をコピーすることにもなる

## R3. manifest の流れ

GitHub Docs「Registering a GitHub App from a manifest」の手順に従います。

- 作成画面を開く方法は、`manifest` パラメタを `https://github.com/organizations/<組織>/settings/apps/new`（個人のアカウントは `https://github.com/settings/apps/new`）へ POST するフォームにする。GET のリンクでは開けないので、localhost のページがフォームを自動で送信する
- `state` パラメタに乱数を指定する。GitHub Docs の例のとおり、`state` はフォームの送信先の URL のクエリ（`.../settings/apps/new?state=<乱数>`）に指定する。リダイレクトで戻った値が一致しない場合は、交換しない
- `redirect_url` は `http://127.0.0.1:<空いているポート>/callback` にする。Probot のセットアップも、`http://localhost:3000` で同じ流れを実行している（Probot の docs/development.md）。
  実物の作成画面でのリダイレクトは、`app_create` で検証用の App を作成するとき（tasks の T018）に確かめる。spec 一式を作成したクラウドの Claude Code のセッションからは、利用者のブラウザを操作できなかったため
- 一時コードは 1 時間以内に `POST /app-manifests/{code}/conversions` で交換する。応答には App の ID・`slug`・`client_id`・`client_secret`・`webhook_secret`・`pem`（秘密鍵）が含まれる。REST API の文書は `client_id` を必須の項目としている。
  `client_secret`・`webhook_secret`・`pem` は結果に含めない
- manifest に `hook_attributes` を記載せず、webhook を使わない（FR-002）。`public` は `false` にする

## R4. 登録

- **Decision**: 組織が owner のリポでは、鍵を組織の secret・variable に 1 組だけ登録し、公開先を `repos` のリポにする。
  `gh secret set PECOT_WORKFLOW_APP_PRIVATE_KEY --org <組織> --repos <リポ>,<リポ>` に秘密鍵を標準入力で入力し、Client ID は `gh variable set PECOT_WORKFLOW_APP_CLIENT_ID --org <組織> --repos <リポ>,<リポ> --body <値>` で登録する
- 例外として、次のリポには `--repo <owner>/<repo>` でリポに登録する
  - GitHub Free の組織の private のリポ。GitHub Docs は、GitHub Free の組織の secret・variable を private のリポから読めないと記載している。
    `app_create` は `GET /orgs/{org}` の `plan.name` と、`GET /repos/{owner}/{repo}` の `visibility` で見分ける。`plan` は組織の owner に返される
  - 個人のアカウントのリポ。組織の secret が無い
  - 引数の `registration` に `repository` を指定したリポ。同じ組織に、同じ鍵の名前の App が 2 つあるとき（このリポと検証用のリポ）に使う
- 組織に `PECOT_WORKFLOW_APP_CLIENT_ID` の variable があるときは、組織に登録せずに止まる。`gh secret set --org --repos` は組織の secret の値と公開先の一覧を置き換え、前の公開先のリポが鍵を読めなくなるため。
  REST API の文書の「Set selected repositories for an organization secret」は、公開先の一覧を置き換える操作と記載している。有無は `GET /orgs/{org}/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID` で確かめる
- 組織への登録には、組織の owner の権限と、gh のログインの `admin:org` のスコープが要る。`app_create` は、作成画面の URL を提示する前に、`GET /user/memberships/orgs/{org}` の `role` が `admin` であることと、gh のスコープを確かめる。足りなければ、App を作成せずに止まる
- **Rationale**: 後から同じ組織の別のリポで使い始めるとき、公開先にリポを足すだけで済み、鍵を作り直さない（clarify の 2026-12-08 の答え）。`.claude/rules/github-apps.md` の決まりの 5 番の「同じ値を複数のリポで使う鍵は、組織に 1 つ置く」とも合う。秘密鍵をコマンドの引数に含めないので、プロセスの一覧に表示されない。
  秘密鍵はファイルに保存しない
- 公開先にリポを足す操作は、組織の設定画面の「Secrets and variables」か、`PUT /orgs/{org}/actions/secrets/{name}/repositories/{repository_id}`（variable は `.../actions/variables/...`）で実行でき、鍵の値は要らない
- **Alternatives considered**:
  - すべてリポに登録する: 後から使うリポを足すたびに、App の設定画面で秘密鍵を生成し、ファイルで受け取ることになる（FR-005 と SC-001 に反する）
  - REST の API で、組織の公開鍵で暗号化して登録する: 暗号化の処理を実装することになり、gh で足りる（原則 VIII）

## R5. manifest の権限

github-ops とボードの同期の雛形が、トークンの発行で指定する権限の和にします。

| 権限 | 値 | 使う操作 |
|---|---|---|
| `organization_projects` | `write` | github-ops の `project-fields`・`project-view`・`project-link`、ボードの同期 |
| `contents` | `write` | github-ops の `project-link`。ボードの同期は `read` |
| `issues` | `read` | ボードの同期 |
| `pull_requests` | `read` | ボードの同期 |
| `secrets` | `read` | github-ops の `workflow-doctor` |
| `actions_variables` | `read` | github-ops の `workflow-doctor` |

`metadata: read` は、GitHub がすべての App に付与します。
manifest と雛形の権限が一致することは、pecot-workflow のテストで確かめます（FR-001）。

## R6. 権限の不足の確かめ方

- **Decision**: github-ops の `workflow-doctor` の操作が、App の JWT で `GET /repos/{owner}/{repo}/installation` を実行し、応答の `permissions` を返す。`workflow_doctor` が、その値を manifest の権限と比べる
- 利用者が App の設定画面で権限を追加しても、インストールで変更の要求を承認するまで、インストールの `permissions` は変わらない（GitHub Docs「Modifying a GitHub App registration」）。報告する追加の手順には、承認の操作を含める
- **Rationale**: インストールのトークンでは、付与された権限の一覧を取得できない。インストールの情報の API は App の JWT で実行する
- **Alternatives considered**: 権限ごとにトークンの発行を試す。発行の回数が権限の数と同じになり、失敗の理由も区別しにくい

## R7. 以前の名前の報告

`workflow_doctor` は、github-ops の `workflow-doctor` の操作で、secret と variable の名前を取得しています。
名前に `PECOT_AGENT_APP_` か `PECOT_BOARD_SYNC_APP_` で始まるものがあれば、古い鍵の名前と移行の手順を報告します（FR-011）。
ボードの同期の PAT の名前（`PECOT_BOARD_SYNC_USE_PAT`・`PECOT_BOARD_SYNC_TOKEN`）は、今と同じ名前で使うので報告しません。

## R8. 権限の追加をリリースノートに記載する方法

- **Decision**: `.claude/rules/github-apps.md` に、manifest に権限を追加する PR は、version plan に追加した権限と利用者の手順を記載するという決まりを追加する
- **Rationale**: pecot のリリースノートは、`.nx/version-plans/` の version plan から作成される。manifest を変更した PR は、雛形も同じ PR で変更するので、version plan の欠けは pre-push と CI の `version-plan` が検出する

## R9. このリポジトリの移行

- App の名前は、このリポが `pecot-workflow-pecotcraft`、検証用のリポが `pecot-workflow-pecotcraft-sandbox` にする（spec の FR-015）
- このリポの鍵は組織に登録し、公開先を `pecotcraft/pecot` だけにする。配布する既定の登録の形を、このリポで使う。検証用のリポの鍵は、`registration: repository` でリポに登録する。組織には同じ名前の鍵を 1 組しか登録できないため
- App の作成画面で「Create GitHub App」を押す操作は、利用者の端末のブラウザで、利用者のログインのまま実行する
- 移行の後に、`pecot-agent-sandbox`・`pecot-board-sync-sandbox`・`pecot-board-sync` の App と、前の形の鍵を削除する。削除は戻せない操作なので、削除の前に利用者に承認を依頼する
- 鍵は gh で削除する。REST API の文書には、App のインストールを削除する操作（`DELETE /app/installations/{installation_id}`）だけがあり、App の登録を削除する操作が無い。App の登録の削除は、App の設定画面の「Delete GitHub App」で利用者が実行する。
  spec 一式を作成したクラウドの Claude Code のセッションからは利用者のブラウザを操作できなかったため、設定画面のリンクを決定のカードに記載して依頼する

## R10. Claude Code のほかのクライアント

- **Decision**: `app_create` は、クライアントが `initialize` で elicitation の URL モードを宣言したときだけ実行する。宣言が無いクライアントでは、App を作成せずに、`elicitation-unsupported` の `problems` を返し、Claude Code での実行を案内する
- **Rationale**: pecot-workflow は Copilot CLI にも配る（`plugins/pecot-workflow/mcp.json`）。Copilot CLI の URL モードへの対応は確かめていない。宣言の有無で分ければ、確かめていないクライアントでも、App を作成した後に鍵を受け取れない状態にならない
- constitution の原則 II の MCP Inspector の `--cli` での呼び出しでは、作成画面の操作に進まない入力で確かめる。持ち主の違う 2 つのリポを `repos` に渡し、App を作成せずに `invalid-repos` の `problems` が返ることを確かめる。
  作成画面の操作を伴う確かめは、利用者の端末の Claude Code で実行する（tasks の T018）
