# Data Model: 利用者が作成する GitHub App を 1 つにする

## manifest

`plugins/pecot-workflow/cli/templates/app/manifest.json` に配置し、pecot-workflow と一緒に配布します。項目は GitHub App の manifest の仕様に従います。

| 項目 | 値 | 理由 |
|---|---|---|
| `name` | `pecot-workflow-<owner>`。`app_create` が owner の名前で置き換える | clarify の答え（FR-007） |
| `url` | `https://pecotcraft.github.io/pecot/` | manifest の必須の項目。pecot の公開サイト |
| `redirect_url` | `http://127.0.0.1:<port>/callback`。`app_create` が空いているポートで置き換える | research の R3 |
| `public` | `false` | 利用者の組織だけにインストールする |
| `default_permissions` | research の R5 の表 | FR-001 |
| `hook_attributes`・`default_events` | 記載しない | FR-002 |

検証の規則は次のとおりです。

- `default_permissions` は、`pecot-github-ops.yml` と `pecot-board-sync.yml` のトークンの発行の `permission-*` の和と一致する
- 権限の値は、雛形がトークンの発行で指定する値のうち最も強い値にする（`contents` は `write`）

## 鍵

| 名前 | 種類 | 値 |
|---|---|---|
| `PECOT_WORKFLOW_APP_CLIENT_ID` | variable | conversions の応答の Client ID |
| `PECOT_WORKFLOW_APP_PRIVATE_KEY` | secret | conversions の応答の `pem` |

登録先は次のとおりです。リポジトリの追加の列は、`app_create` の後に使うリポを足すときの手順です。`app_create` は、引数の `repos` のリポについて、まとめて登録します。

| リポジトリ | 登録先 | リポジトリの追加 |
|---|---|---|
| 組織が owner のリポ | 組織の variable と secret に 1 組。公開先（Selected repositories）を `repos` にする | 公開先にリポを足す。鍵の値は要らない |
| GitHub Free の組織の private のリポ | リポの variable と secret | App の設定画面で秘密鍵を生成し、リポに登録する |
| 個人のアカウントが owner のリポ | リポの variable と secret | 上の行と同じ |
| `registration` に `repository` を指定 | リポの variable と secret | 上の行と同じ |

組織に登録できないリポで秘密鍵を生成し直すのは、`app_create` がプロセスの終了の時点で秘密鍵を破棄し、GitHub の API でも秘密鍵を取得できないためです。
組織の鍵の公開先のリポには、同じ名前のリポの鍵を登録しません。リポの鍵が組織の鍵より優先されるためです。
ボードの同期の PAT の `PECOT_BOARD_SYNC_USE_PAT`・`PECOT_BOARD_SYNC_TOKEN` は、今と同じ名前のまま使います。

## 以前の名前

リポにこの名前の鍵があると、`workflow_doctor` が移行の手順を報告します。

| 前の名前 | 新しい名前 |
|---|---|
| `PECOT_AGENT_APP_CLIENT_ID` | `PECOT_WORKFLOW_APP_CLIENT_ID` |
| `PECOT_AGENT_APP_PRIVATE_KEY` | `PECOT_WORKFLOW_APP_PRIVATE_KEY` |
| `PECOT_BOARD_SYNC_APP_CLIENT_ID` | `PECOT_WORKFLOW_APP_CLIENT_ID` |
| `PECOT_BOARD_SYNC_APP_PRIVATE_KEY` | `PECOT_WORKFLOW_APP_PRIVATE_KEY` |

## app_create の状態の遷移

条件の列は次の状態に進む条件です。

| 状態 | 条件 | 失敗の扱い |
|---|---|---|
| 事前の確認 | `repos` の持ち主・URL モードの宣言・組織の owner の権限と gh のスコープが揃い、組織に鍵が無い。鍵をリポに登録するリポは、admin の権限があり、リポに鍵が無い | 何も作成せずに、`elicitation-unsupported`・`invalid-repos`・`permission-missing`・`already-registered` を返す |
| 登録先の決定 | リポごとに、組織かリポかを決めた | ツールのエラーとして返す |
| サーバの起動 | 127.0.0.1 の空いているポートで HTTP サーバが起動した | ツールのエラーとして返す |
| URL の提示 | `input_required` の結果で URL を提示し、利用者が「I'm done, continue」でツールを呼び直した | 利用者が拒否したら、何も作成せずに終了する |
| 作成の待機 | `/callback` に一時コードと state が届いた | 10 分を過ぎたら、App が作成されていない可能性と、やり直しの手順を返す |
| state の照合 | state が一致した | 一致しなければ交換せずに終了する |
| 交換 | conversions が成功した | 期限切れなどの失敗は、作成済みの App の削除とやり直しの手順を返す |
| 登録 | gh で variable と secret の登録が成功した | 秘密鍵を破棄し、App の設定画面で新しい秘密鍵を生成して登録先に登録する手順を返す |
| 完了 | — | — |
