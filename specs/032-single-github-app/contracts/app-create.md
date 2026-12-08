# Contract: MCP ツール app_create

pecot-workflow の MCP サーバのツールです。利用者の端末で実行する Claude Code のセッションから実行します。
定義書は `plugins/pecot-workflow/interface/authored.yaml` に記載し、結果の構造は定義書の `outputSchema` と一致させます。

## 入力

| 引数 | 型 | 必須 | 説明 |
|---|---|---|---|
| `repos` | string の配列 | はい | 鍵を登録するリポ。`owner/repo` の形で 1 つ以上。持ち主はどれも同じにする |
| `owner_type` | `organization` か `user` | はい | 作成画面の URL を決める。組織は `organizations/<owner>/settings/apps/new`、個人のアカウントは `settings/apps/new` |
| `name` | string | いいえ | App の名前の案。省略すると `pecot-<owner>`。作成画面で利用者が変更できる |

## 処理

1. 127.0.0.1 の空いているポートで HTTP サーバーを起動する
2. elicitation の URL モードで、HTTP サーバーのページの URL を提示する
3. HTTP サーバーのページが、manifest を作成画面へ POST する。state は送信先の URL のクエリに指定する
4. `/callback` で一時コードと state を受け取り、`notifications/elicitation/complete` を送ってから、state を照合する
5. `POST /app-manifests/{code}/conversions` で交換する
6. `repos` のリポごとに、`gh variable set PECOT_APP_CLIENT_ID` と `gh secret set PECOT_APP_PRIVATE_KEY` を実行する。秘密鍵は標準入力で入力する
7. HTTP サーバーを停止し、結果を返す

## 結果

秘密鍵・client secret・webhook の secret は結果に含めません。

| 項目 | 説明 |
|---|---|
| `app.slug` | 作成した App の slug |
| `app.html_url` | App の設定画面の URL |
| `install_url` | App をリポにインストールする画面の URL（`https://github.com/apps/<slug>/installations/new`） |
| `registered` | リポごとに、登録の済んだ variable と secret の名前の一覧 |
| `problems` | 失敗の原因と、やり直しの手順。成功の場合は空 |

## エラー

| `problems` の code | 状況 | 案内する手順 |
|---|---|---|
| `declined` | 利用者が URL を開くことを拒否した | 何も作成していない。もう一度 `app_create` を実行する |
| `timeout` | 10 分のうちにリダイレクトが届かなかった | 作成画面で App を作成していれば、その App を削除してから、もう一度実行する |
| `state-mismatch` | state が一致しない | 交換していない。もう一度実行する |
| `conversion-failed` | 期限切れなどで交換が失敗した | 作成済みの App を削除してから、もう一度実行する |
| `register-failed` | gh の登録が失敗した | App の設定画面で新しい秘密鍵を生成し、リポの secret に登録する |
