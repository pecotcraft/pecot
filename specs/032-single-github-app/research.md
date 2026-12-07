# Research: 利用者が作成する GitHub App を 1 つにする

spec の FR の実装の方式を決めるための調査の結果です。出典は、2026-12-07 に Context7 で取得した文書です。

## R1. 一時コードを受け取る場所

- **Decision**: pecot-workflow の MCP サーバに、ツール `app_create` を追加する。利用者の端末で実行する Claude Code のセッションが、このツールを実行する
- **Rationale**: clarify で、交換と登録は利用者の端末で実行すると決めた。constitution の原則 II は、プラグインの機能を MCP のツールで公開し、同じ機能の CLI のコマンドを別に追加しないと定めている。clarify の答えの「端末の CLI」は、端末で実行する pecot-workflow の MCP サーバのツールとして実装する
- **Alternatives considered**:
  - npx で実行するコマンドを新しく追加する: 原則 II に反する
  - クラウドのスレッドの MCP サーバで受け取る: 利用者のブラウザは、クラウドの VM の localhost に接続できない

## R2. 作成画面の URL を利用者に提示する方法

- **Decision**: MCP の elicitation の URL モード（`elicitation/create` の `mode: "url"`）で、ツールの処理の途中に、localhost のページの URL を利用者に提示する。Claude Code が URL モードに対応していることは、tasks の最初のフェーズで確かめる
- **Rationale**: MCP の仕様（2025-11-25 から）は、資格情報を扱う操作を URL モードで扱うよう定めている（「Servers MUST use URL mode for interactions involving such sensitive information」）。URL モードでは、URL のほかのデータがクライアントに渡らない。秘密鍵をモデルとの会話に通さないという clarify の判断と一致する
- ツールは、利用者が作成画面で App を作成し、localhost にリダイレクトされるまで待つ。待つ時間の上限は、一時コードの有効期限より短い 10 分にする。Claude Code がツールの呼び出しを打ち切るまでの時間も、最初のフェーズで確かめる
- **Alternatives considered**:
  - ツールの結果のテキストで URL を返し、別のツールの呼び出しで完了を待つ: 仕様に URL モードがあるので、同じ役割の独自の手順を追加することになる（原則 IV）。Claude Code が URL モードに対応していないことを確かめた場合だけ、この方法を利用者に特別採用として提示する
  - form モードで一時コードを入力させる: 仕様は資格情報を form モードで扱うことを禁じている。利用者が値をコピーすることにもなる

## R3. manifest の流れ

GitHub Docs「Registering a GitHub App from a manifest」の手順に従います。

- 作成画面を開く方法は、`manifest` パラメタを `https://github.com/organizations/<組織>/settings/apps/new`（個人のアカウントは `https://github.com/settings/apps/new`）へ POST するフォームにする。GET のリンクでは開けないので、localhost のページがフォームを自動で送信する
- `state` パラメタに乱数を指定する。リダイレクトで戻った値が一致しない場合は、交換しない
- `redirect_url` は `http://127.0.0.1:<空いているポート>/callback` にする。Probot のセットアップも localhost で同じ流れを実行している
- 一時コードは 1 時間以内に `POST /app-manifests/{code}/conversions` で交換する。応答には App の ID・`pem`（秘密鍵）・`webhook_secret` などが含まれる。Client ID が応答に含まれることは、tasks の最初のフェーズで実物で確かめる
- manifest に `hook_attributes` を記載せず、webhook を使わない（FR-002）。`public` は `false` にする

## R4. 登録

- **Decision**: `gh secret set PECOT_APP_PRIVATE_KEY --repo <owner>/<repo>` に、秘密鍵を標準入力で入力する。Client ID は `gh variable set PECOT_APP_CLIENT_ID --repo <owner>/<repo> --body <値>` で登録する
- **Rationale**: 利用者の gh のログインで登録できる。秘密鍵をコマンドの引数に含めないので、プロセスの一覧に表示されない。秘密鍵はファイルに保存しない
- **Alternatives considered**: REST の API で、リポの公開鍵で暗号化して登録する。暗号化の処理を実装することになり、gh で足りる（原則 VIII）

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

- App の名前は、このリポが `pecot-pecotcraft`、検証用のリポが `pecot-pecotcraft-sandbox` にする（spec の FR-015）
- App の作成画面で「Create GitHub App」を押す操作は、利用者の端末の Claude のブラウザで、利用者のログインのまま実行する
- 移行の後に、`pecot-agent-sandbox`・`pecot-board-sync-sandbox`・`pecot-board-sync` の App と、前の形の鍵を削除する。削除は戻せない操作なので、削除の前に利用者に承認を依頼する
