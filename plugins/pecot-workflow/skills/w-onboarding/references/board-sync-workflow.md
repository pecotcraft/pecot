# ボードを自動で修正するワークフロー

Step 5 で引き継ぎのワークフローの設定の JSON を置くときと、ボードを自動で直すワークフローを導入するときに読む。

pecot の action `board-sync` と `session-finish` を GitHub Actions で呼ぶテンプレートです。導入するかどうかは任意です。テンプレートを導入したときは、セッションの手順が列を動かさない変化も、列と札に反映されます。

## 目次

- [前提条件](#前提条件)
- [テンプレートと置き先](#テンプレートと置き先)
- [起動のトリガー](#起動のトリガー)
- [マージで閉じた PR の片付け](#マージで閉じた-pr-の片付け)
- [ボードに複数のリポジトリがあるとき](#ボードに複数のリポジトリがあるとき)
- [設定の JSON を既定ブランチに置く](#設定の-json-を既定ブランチに置く)
- [token を用意する](#token-を用意する)
- [実行の結果](#実行の結果)
- [定期の実行を足す](#定期の実行を足す)
- [バージョンを上げる](#バージョンを上げる)
- [試す](#試す)

## 前提条件

- テンプレートは pecot の action を `pecotcraft/pecot/actions/<処理>` で呼ぶ。`workflow_install` が、リリースのタグを commit の SHA に変換して書き込む
- 利用者のリポが GHES にあるときは、次の 2 つも前提になる
  - SHA で固定した版の action（`actions/checkout`・`actions/create-github-app-token`）を使える
  - github.com の pecot の action を使える。GitHub Connect で github.com の action を取れるようにするか、`actions-sync` で写す

## テンプレートと置き先

- 置き方: pecot-workflow の MCP ツール `workflow_install` を `name: board-sync` で呼ぶ
- テンプレート: `${CLAUDE_PLUGIN_ROOT}/cli/templates/workflow/pecot-board-sync.yml`
- 置き先: 利用者のリポの `.github/workflows/pecot-board-sync.yml`
- リポに導入するファイルは `workflow_install` が書いたものにする。書き換える箇所は次の 3 つに限る
  - `schedule` のコメントを外して、cron の間隔を選ぶ
  - 設定が 2 つ以上あるとき、`board-sync` と `session-finish` の step の `with:` へ `project` を足す
  - 動作を試すとき、`board-sync` の step の `with:` へ `dry-run: 'true'` を足す

## 起動のトリガー

| トリガー | 検出する変更 |
|---|---|
| `pull_request`（`opened`・`reopened`・`closed`・`ready_for_review`・`converted_to_draft`） | PR の作成・マージ・クローズ・ドラフトの切り替え |
| `issues`（`closed`・`reopened`） | Issue のクローズと開き直し |
| `workflow_dispatch` | Actions の画面からの手での起動 |

次の変化は、実行の契機になりません。`schedule` を有効にするか、Actions の画面から `workflow_dispatch` で起動して直します。

- blocked by の付け外し
- カードの移動
- PR の本文を後から編集して、その PR を Issue と結び付けたとき（`edited`）
- コンフリクトのある PR の作成・開き直し。GitHub が `pull_request` の実行を開始しない
- ワークフローが `GITHUB_TOKEN` で作成・更新した PR。GitHub は `pull_request` の実行を承認待ちにするので、書き込み権限のある人が PR の画面で承認するまで実行されない

GitHub は、`pull_request` の契機で、PR を base のブランチにマージした状態のテンプレートを実行します。テンプレートは、PR の中身でなく既定のブランチを checkout します。
公開リポでも既定の設定のままテンプレートを実行できるよう、`pull_request_target` は使いません。GitHub は、公開リポの `pull_request_target` の実行を既定で禁止します。

fork の PR の実行には secret が渡らないので、`finish` と `sync` はスキップされます。ボードは、次の実行で直ります。

### merge queue のリポ

PR を merge queue がマージしたときも、`pull_request` の `closed` の実行が起こり、secret が渡ります。

- 確かめた実行では、actor は PR を作成して queue へ追加した人と同じだった。actor が違う場合は未確認
- `Closes #N` で閉じた Issue の `issues` の実行も別に起こる。同じ group の実行は順に動き、どちらも成功する

## マージで閉じた PR の片付け

PR がマージされると、`finish` の job が、`sync` の job の前に `session-finish` の action を呼びます。PR を作成したセッションが片付けずに終わっても、GitHub 側が片付きます。

- PR が閉じる Issue を閉じ、その Issue を待っていた Issue を動かす。手元の片付けは、セッションが行う
- head ブランチはリポの Settings の General にある「Automatically delete head branches」を有効にして、GitHub に消させる
- セッションが先に片付けていれば、閉じた Issue は `unchanged` と出て、そのまま成功する
- 列は、続く `sync` が閉じた Issue のカードを直して動かす

`finish` が動くのは、次の 3 つがそろうときだけです。

- `pull_request` の `closed` で、PR がマージされた
- head が同じリポのブランチ。fork の PR は、secret が渡らず、同じ名前の Issue に触れるので対象外
- head ブランチの名前の末尾が `/<番号>`（pecot のタスクのブランチの形）。2 ブランチのモードのリリースの PR は head が開発ブランチ（例: `develop`）なので、片付けの対象から外れる

token の変数がそろっていないときは、`finish` もスキップされます。

### `finish` の権限

`finish` は、実行の `GITHUB_TOKEN` を使います。job の権限は `contents: read`・`issues: write`・`pull-requests: read` で、Issue のクローズに要る分だけです。

- ボードの GitHub App と PAT の権限は今のままで足りる
- workflow 全体の権限は `contents: read` のまま。`finish` の job だけが広げる
- `finish` は concurrency の group の外で動く。マージの直後に続く `issues` の実行に、片付けを取り消されないようにするため
- `finish` が失敗しても、`sync` は動く

## ボードに複数のリポジトリがあるとき

契機が拾うのは、テンプレートを導入したリポの PR と Issue だけです。ほかのリポの変化はそのリポにテンプレートを導入するか、`schedule` で補います。

- 全部のリポにテンプレートを導入する
- 1 つのリポに導入し、ほかのリポの変化は `schedule` で補う

設定の JSON はテンプレートを導入するリポごとに配置します。

## 設定の JSON を既定ブランチに置く

Actions の checkout には `.active` が入りません。`.pecot/config/projects/<設定名>.json` が既定ブランチに入っている必要があります。

1. どれが設定かを調べる。pecot-workflow の MCP ツール `board_show` の Overview にある Project の名前が、ファイル名になる
2. ルートの `.gitignore` が `.pecot/` を丸ごと除外しているときは、その行を外す
3. `.pecot/.gitignore` が設定の JSON を許可しているか確かめる。許可の一覧は `pecot-gitignore-ensure.sh` が生成し、`!/config/projects/*.json` の行が JSON を戻す
4. 設定の JSON を既定ブランチへマージする
5. 設定の JSON が 1 つなら、action はそれを使う。JSON が 2 つ以上あるときは設定名が要るので、テンプレートの 2 つの step（`board-sync`・`session-finish`）の `with:` に `project: <設定名>` を足す

## token を用意する

どちらか 1 つを用意します。どちらの variable も無い間は、job がスキップされます。`workflow_doctor` を `name: board-sync` で呼ぶと、そろっているかを確かめられます。

### GitHub App

ボードとリポの所有者が同じ組織のときに使います。テンプレートが発行する token は、その所有者への installation の範囲に限られるためです。個人のアカウントのボードと、所有者の違うボードには合いません。

- App の権限
  - 組織の Projects: read and write
  - リポの Issues・Pull requests・Contents: read
- リポの variable `PECOT_BOARD_SYNC_APP_CLIENT_ID` に App の Client ID を設定する
- リポの secret `PECOT_BOARD_SYNC_APP_PRIVATE_KEY` に秘密鍵を登録する

### PAT

個人のアカウントのボードと、リポと所有者の違うボードでは、こちらを使います。

- classic PAT を使う。権限は `project` で、private のリポなら `repo` も要る
- リポの variable `PECOT_BOARD_SYNC_USE_PAT` に `true` を設定する
- リポの secret `PECOT_BOARD_SYNC_TOKEN` に PAT を登録する

この 2 つの場面では classic PAT を使います。
fine-grained PAT は個人のアカウントの Projects を扱えず、持ち主の違うリポとボードをまたげません（GitHub の [personal access token の文書](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)）。
ボードとリポが同じ組織なら、PAT より GitHub App を使います。

## 実行の結果

書き込みが 1 件でも失敗すると、step が失敗で終わります。token の権限が足りないときは、ここで気づけます。

## 定期の実行を足す

テンプレートの `schedule` はコメントです。`schedule` を使うときは、コメントを外して cron の間隔を選びます。

- `schedule` で、画面での blocked by の付け外しと、カードの手での移動も拾える
- private のリポでは、1 回の実行が切り上げで 1 分と数えられる。毎時の実行は月で約 720 回
- 料金は GitHub の Actions の料金のページで確かめる

### GraphQL の点数

1 回の実行で使う点数はボードの大きさで決まります。GitHub の点数の計算法でクエリを数えると、上限は次の式です。

`4 × ⌈N / 100⌉ + R + W + S`

| 記号 | カウントする項目 | 1 回の消費ポイント |
|---|---|---|
| N | ボードの全アイテムの数。`Done` と閉じた Issue も含む | 100 件の 1 ページで 4 点。1 件ごとに 4 つの一覧を読むため |
| R | 個別に読む Issue の数。`Ready`・`Blocked`・`Active`・`In Review` の開いた Issue。前提の無い `Ready` と、PR・Tracker を除く | 1 件 1 点。前提が 9 件以上ある Issue は 2 点以上 |
| W | ボードに書き込む列と札の数。ログの `moved:`・`set:` の行の数 | 1 回 1 点として数える |
| S | スタック先の PR を引き足した数。前提の PR が開発ブランチに届かないときだけ起こる | 1 回 1 点 |

- 例: N が 31・R が 7・W が 4・S が 0 の実行は、式で 15 点になる。終わりの行の値は 8 点だった
- token の点数の上限は 1 時間に 5000 点。App の token は installation ごとに数える
- PAT は、持ち主が手元で使う点数と 5000 点を分け合う
- 終わりの `count: GraphQL points used` の行は、前後の実行と点数が入れ替わって見えることがある（0 点の実行もあった）。1 回の値ではなく、数回の平均で読む

## バージョンを上げる

pecot の action は commit の SHA で固定し、行の末尾のコメントにリリースのタグ（`# pecot-actions/v<版>`）を書いています。

- `.github/dependabot.yml` に `github-actions` の ecosystem があれば、Dependabot が SHA とコメントの版を一緒に上げる PR を作成する
- テンプレートの新しい版を取り込むときは、`workflow_install` を `force` で呼んで置き直す

## 試す

Actions の画面から `workflow_dispatch` で 1 回起動し、ログの `moved:`・`set:`・warning の行を読みます。ボードへ書かずに動作を確認するときは、`board-sync` の step の `with:` へ `dry-run: 'true'` を足します。
