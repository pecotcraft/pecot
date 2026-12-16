# Contract: MCP ツール app_create

pecot-workflow の MCP サーバのツールです。利用者の端末で実行する Claude Code のセッションから実行します。
定義書は `plugins/pecot-workflow/interface/authored.yaml` に記載し、結果の構造は定義書の `outputSchema` と一致させます。

## 入力

| 引数 | 型 | 必須 | 説明 |
|---|---|---|---|
| `repos` | string の配列 | はい | 鍵を読めるようにするリポ。`owner/repo` の形で 1 つ以上。持ち主はどれも同じにする |
| `owner_type` | `organization` か `user` | はい | 作成画面の URL と、鍵の登録先を決める。組織は `organizations/<owner>/settings/apps/new`、個人のアカウントは `settings/apps/new` |
| `registration` | `organization` か `repository` | いいえ | 鍵の登録先。省略すると、`owner_type` が `organization` なら `organization`、`user` なら `repository`。`owner_type` が `user` のときは `repository` だけを受け付け、`organization` は入力の検証で拒否する |
| `name` | string | いいえ | App の名前の案。省略すると `pecot-workflow-<owner>`。作成画面で利用者が変更できる |

## 処理

1. 事前の確認をする。どれかが通らなければ、App を作成せずに `problems` を返す
   - `repos` が空でなく、持ち主がどれも同じ
   - クライアントが elicitation の URL モードを宣言している。2026-07-28 の接続では要求の envelope の `clientCapabilities`、2025 版の接続では `initialize` の宣言で確認する
   - 登録先が組織なら、`GET /user/memberships/orgs/{org}` の `role` が `admin` である
2. 登録先が組織なら、リポごとに組織の鍵を読めるかを決める。`GET /orgs/{org}` の `plan.name` が `free` で、`GET /repos/{owner}/{repo}` の `visibility` が `private` のリポは、リポに登録する
   - app_create が組織の鍵の公開先にするリポがあるときだけ、gh のログインに `admin:org` のスコープがあり、`GET /orgs/{org}/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID` が 404 であることを確認する
   - app_create が公開先にするリポは、`GET /repos/{owner}/{repo}/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID` と `.../actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY` が 404 であることを確認する。同じ名前のリポの鍵は、組織の鍵より優先される
3. 鍵をリポに登録するリポは、`GET /repos/{owner}/{repo}` の `permissions.admin` が `true` で、リポの `PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_WORKFLOW_APP_PRIVATE_KEY` が 404 であることを確認する。
   どちらかを満たさなければ、App を作成せずに `permission-missing`・`already-registered` を返す
4. 127.0.0.1 の空いているポートで HTTP サーバを起動する
5. elicitation の URL モードの要求を含む `input_required` の結果で、HTTP サーバのページの URL を提示する。`message` に、App の名前と、鍵を登録するリポと登録先を記載する。`requestState` には、HTTP サーバを探す乱数の id を署名して指定する
6. HTTP サーバのページが、manifest を作成画面へ POST する。state は送信先の URL のクエリに指定する
7. クライアントの呼び直しで、`/callback` の一時コードと state を、HTTP サーバの起動から合わせて 10 分まで待つ。受け取ったら state を照合する
8. `POST /app-manifests/{code}/conversions` で交換する
9. 鍵を登録する。どの登録先でも、secret を先に、variable を後に登録する。秘密鍵は標準入力で入力する
   - 鍵を組織に登録するリポ: `gh secret set PECOT_WORKFLOW_APP_PRIVATE_KEY --org <組織> --repos <リポ>,...` と `gh variable set PECOT_WORKFLOW_APP_CLIENT_ID --org <組織> --repos <リポ>,...` を 1 回ずつ実行する
   - 鍵をリポに登録するリポ: リポごとに `gh secret set PECOT_WORKFLOW_APP_PRIVATE_KEY --repo <owner>/<repo>` と `gh variable set PECOT_WORKFLOW_APP_CLIENT_ID --repo <owner>/<repo>` を実行する
10. HTTP サーバを停止し、結果を返す。完了・失敗・10 分の経過・呼び出しの取り消しのどれでも停止する

## 結果

秘密鍵・client secret・webhook の secret は結果に含めません。

| 項目 | 説明 |
|---|---|
| `app.slug` | 作成した App の slug |
| `app.html_url` | App の設定画面の URL |
| `install_url` | App をリポにインストールする画面の URL（`https://github.com/apps/<slug>/installations/new`） |
| `registered` | 登録ごとに、登録先（`organization` か `repository`）・公開先か登録先のリポ・登録の済んだ variable と secret の名前 |
| `problems` | 失敗の原因と、やり直しの手順。成功の場合は空 |

## エラー

| `problems` の code | 状況 | 案内する手順 |
|---|---|---|
| `elicitation-unsupported` | クライアントが URL モードを宣言していない | 何も作成していない。Claude Code のセッションで実行する |
| `invalid-repos` | `repos` が空か、持ち主が違うリポを含む | 何も作成していない。同じ持ち主のリポを指定して、もう一度実行する |
| `permission-missing` | 組織の owner でないか、組織に鍵を登録するのに gh のスコープが足りないか、鍵をリポに登録するリポの admin でない | 何も作成していない。組織の owner に実行を依頼するか、`gh auth refresh -s admin:org` の後に、もう一度実行する |
| `already-registered` | 組織か、鍵をリポに登録するリポか、app_create が組織の鍵の公開先にするリポに `PECOT_WORKFLOW_APP_*` が登録済み | 何も作成していない。組織の鍵の値と公開先を上書きしないため止まった。下の「リポジトリの追加」の手順で、公開先にリポを足す |
| `declined` | 利用者が URL を開くことを拒否したか、ダイアログを閉じた | 何も作成していない。もう一度 `app_create` を実行する |
| `timeout` | 10 分のうちにリダイレクトが届かなかった | 作成画面で App を作成していれば、その App を削除してから、もう一度実行する |
| `state-mismatch` | state が一致しない | 交換していない。もう一度実行する |
| `conversion-failed` | 期限切れなどで交換が失敗した | 作成済みの App を削除してから、もう一度実行する |
| `register-failed` | gh の登録が失敗した | App の設定画面で新しい秘密鍵を生成し、登録先に登録する |

## リポジトリの追加

`app_create` の後に、使うリポを足すときは、`app_create` を実行しません。手順は `workflow_doctor` が報告します。

- 組織に鍵があるとき: App をリポにインストールし、組織の設定画面の「Secrets and variables」で、`PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_WORKFLOW_APP_PRIVATE_KEY` の公開先にリポを足す
- 組織に登録できないリポのとき: App をリポにインストールし、App の設定画面で秘密鍵を生成して、リポに登録する
