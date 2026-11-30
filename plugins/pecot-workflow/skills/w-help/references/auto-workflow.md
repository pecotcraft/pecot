# 自動処理のワークフロー

Issue に起動ラベルを付けると、GitHub Actions の上で w-auto を回し、計画・直し・テスト・PR の作成まで進める雛形です。置くかどうかは任意です。w-auto は、この雛形からだけ起こします。

自動処理は PR を作るところで終わります。マージ・クローズ・リリースはしません。自動処理が作った PR の CI が落ちたときは、上限の回数まで同じブランチで直します。

## 前提

- pecot-workflow の MCP ツール `workflow_install` と `workflow_doctor` があること。呼んで、ツールが見つからないと言われなければよい
- リポが github.com の organization のリポで、ボードも同じ organization にあること。user 所有のボードは対象外。GitHub App の権限に、user の Projects の項目が無いためだ
- GHES では確かめていない（「GHES」の節）
- 既定のブランチを、PR を求める ruleset で守っていること。ツールの規則は境界にならない。既定のブランチへの直接の push を止めるのは、ruleset と App の権限だ
- pecot のボードと設定ファイルがあること。無ければ、先に w-onboarding の Step 1〜2 で作る
- モデルの利用の認証を、自動レビューと同じ形で用意できること（[自動レビューのワークフロー](review-workflow.md) の「導入」の 3 と「Workload Identity Federation」の節）

## 導入

w-onboarding の「自動処理を入れる」の Step は、この順に進めます。

### 1. github-ops を置く

`workflow_doctor`（`name: "github-ops"`）で、`.github/workflows/pecot-github-ops.yml` があるかを見ます。

- 無ければ、`workflow_install`（`name: "github-ops"`）で置く。ボードの欄の追加（4）と、設定の確かめ（10）が github-ops を使う
- github-ops は、自動処理と同じ App の変数と secret を使う。2・3 で一緒にそろう
- github-ops の雛形が版 5 より古ければ、`force: true` で置き直す。版 5 から、`workflow-doctor` がボードの既定の自動化と起動ラベルの名前を返す
- `workflow_dispatch` で起動できるのは、既定のブランチにあるワークフローだけだ。置いたか置き直したときは、2・3 と一緒に PR のマージを頼み、終わるまで待ってから 4 へ進む

### 2. GitHub App を作る

自動処理は、利用者が作る GitHub App のトークンで動きます。Claude の GitHub App は要りません。

利用者に、次の URL を開いてもらいます。`<owner>` は organization の名前、`<repo>` は雛形を置くリポです。

```text
https://github.com/organizations/<owner>/settings/apps/new?name=pecot-agent&url=https://github.com/<owner>/<repo>&public=false&webhook_active=false&contents=write&issues=write&pull_requests=write&actions=read&secrets=read&actions_variables=read&organization_projects=write
```

1. 開いた画面で、名前と、Permissions の値が下の表と同じかを確かめる。違えば、画面で直す
2. インストール先の選択（Where can this GitHub App be installed）は、「Only on this account」のままにする
3. 「Create GitHub App」を押す
4. 作った App の画面の「Client ID」を控える
5. 同じ画面の「Private keys」で「Generate a private key」を押し、落ちてきた `.pem` のファイルを控える
6. 左の「Install App」で organization の「Install」を押す。「Only select repositories」で、雛形を置くリポだけを選ぶ

App の権限は、自動処理と github-ops が要る権限の合計です。ワークフローは、トークンを発行するときに、job ごとに要る権限だけに絞ります。

| 権限 | 値 | 使い道 |
|---|---|---|
| Repository の Contents | Read and write | 自動処理のブランチの作成と push、github-ops の `project-link`・`release-create` |
| Repository の Issues | Read and write | 計画と結果のコメント、起動ラベルを外す |
| Repository の Pull requests | Read and write | 自動処理の PR の作成と読み取り |
| Repository の Actions | Read-only | CI の run と、落ちた CI のログの読み取り |
| Repository の Secrets | Read-only | github-ops の `workflow-doctor` が、secret の名前を読む。値は読まない |
| Repository の Variables | Read-only | github-ops の `workflow-doctor` が、変数の名前を読む |
| Organization の Projects | Read and write | 進行の欄と既定の Status の書き込み、github-ops の `project-fields`・`project-view`・`project-link`・`workflow-doctor` |

job ごとに発行する権限の組は、[認証・設定ファイル](auth-config.md) の「エージェント用の認証」にあります。

### 3. 変数と secret を登録する

Settings > Secrets and variables > Actions に置きます。モデルの認証の名前は、自動レビューと引き継ぎと同じです。

| 名前 | 種類 | 中身 |
|---|---|---|
| `PECOT_AGENT_APP_CLIENT_ID` | 変数 | 2 の 4 で控えた Client ID |
| `PECOT_AGENT_APP_PRIVATE_KEY` | secret | 2 の 5 の `.pem` のファイルの中身。先頭と末尾の行も含めて貼る |
| `CLAUDE_CODE_OAUTH_TOKEN` | secret | モデルの利用の認証。手元の端末で `claude setup-token` を打って作り、1 行で貼る |
| `PECOT_AGENT_ANTHROPIC_FEDERATION_RULE_ID`・`PECOT_AGENT_ANTHROPIC_ORGANIZATION_ID`・`PECOT_AGENT_ANTHROPIC_SERVICE_ACCOUNT_ID`・`PECOT_AGENT_ANTHROPIC_WORKSPACE_ID` | 変数 | `CLAUDE_CODE_OAUTH_TOKEN` の代わりに、Workload Identity Federation で払うとき |

- 変数と secret は、リポの単位か organization の単位に置く。organization に置くときは、公開先を「Selected repositories」にして、使うリポだけを選ぶ
- GitHub Free の organization では、private のリポから organization の secret と変数を読めない。そのときは、リポの単位に置く
- 変数が空のまま起動ラベルを付けると、job `setup` が足りない設定を Issue のコメントで知らせ、起動ラベルを外す

### 4. ボードの Status に待ちの値を足す

自動処理は、止まったときに既定の Status を `Needs Attention` にします。その値をボードに足し、設定ファイルに入れます。

1. `projects_list`（`list_project_fields`）でボードの欄を読み、`project_check`（`method: "fields"`）に渡す
2. `problems` に `Status` の `missing-option` があれば、github-ops の `project-fields` で足す。手順は w-onboarding の Step 2 の「欄とビューを作る」の 3・4
3. 欄を読み直し、`project_activate` で設定ファイルを作り直す。`fields.status` に `needs_attention` が入る

ボードの既定の自動化（`Item added to project`・`Pull request linked to issue`・`Item closed`）は、有効のままにします。自動処理は、着手・PR の作成・クローズの時点で既定の Status を書かず、この自動化に任せます。

### 5. リポを設定に入れる

雛形を置くリポが設定ファイルの `repositories` に無ければ、`/pecot-w:w-repo-add` の Step 3 の手順で足します。`project_activate` は、設定にあるリポをそのまま残し、新しく足しません。

リポが 2 つ以上の設定に入るときは、変数 `PECOT_AUTO_PROJECT` に使う設定の名前を置きます（「変えられる値」の節）。

### 6. 雛形を置く

pecot-workflow の MCP ツール `workflow_install`（`name: "auto"`）で、雛形をリポに書き出します。

- 雛形: `${CLAUDE_PLUGIN_ROOT}/cli/templates/workflow/pecot-auto.yml`
- 置き先: 利用者のリポの `.github/workflows/pecot-auto.yml`
- 既にファイルがあると、上書きせずに止まる。更新は「雛形を更新する」の節

### 7. 起動ラベルを作る

起動ラベルは、`workflow_install` が作りません。次の値で作ります。

| 項目 | 値 |
|---|---|
| 名前 | `pecot-auto`。変数 `PECOT_AUTO_LABEL` を置いたときは、その値 |
| 色 | `5319E7` |
| 説明 | `付けると、GitHub Actions が Issue を直して PR を作ります。` |

説明は、ラベルの一覧の画面で、名前と並んで出ます。

- 公式の MCP の `label_write`（`method: "create"`）で作る。`labels` の toolset が要る（w-help の「公式の MCP をつなぐ」）
- `labels` の toolset が無ければ、利用者に頼む。`https://github.com/<owner>/<repo>/labels` を開き、「New label」を押して、上の 3 つを入れて「Create label」を押す

### 8. 囲みに書く

置いた雛形の `pecot-auto:*:begin` と `:end` の印の間に、リポに合わせた行を書きます。囲みの外は書き換えません。

| 囲み | 書くもの |
|---|---|
| `pecot-auto:ci-workflows` | CI のワークフローの名前。`workflows: ["CI"]` の配列を、リポの CI の `name:` に替える。初めの `CI` は仮の名前で、その名前の CI が無ければ CI を直す動きは起きない |
| `pecot-auto:prepare` | 直しとテストの前に要る step。依存のインストールなど |
| `pecot-auto:allowed-tools` | テストと準備に要るコマンドの許可。`PECOT_AUTO_EXTRA_ALLOWED_TOOLS` に、`Bash(npm test:*)` の形でカンマ区切りで書く |

- CI の名前は、`.github/workflows/` のファイルの `name:` の値と同じにする。`name:` の無いワークフローは、GitHub の画面に出る名前で書く
- `workflow_run` は、既定のブランチにある雛形でしか起きない。雛形を既定のブランチへ入れるまで、CI を直す動きは始まらない

### 9. 既定のブランチへ入れる

`pecot-auto.yml` と、`.pecot/config/projects/` の設定ファイルをコミットし、PR で既定のブランチへ入れます。

- 自動処理は、既定のブランチの設定ファイルを読む
- `issues`・`workflow_run` の契機は、既定のブランチのワークフローで動く。`workflow_dispatch` で起動できるのも、既定のブランチにあるワークフローだけだ。入れる前は、どの雛形も動かない

### 10. 確かめる

pecot-workflow の MCP ツール `workflow_doctor`（`name: "auto"`）で、そろっているかを確かめます。読む順は次のとおりです。

1. github-ops の `workflow-doctor` を、`params` に `{"project": <ボードの番号>}` を入れて起動し、`PECOT_RESULT` の行を読む。起動の仕方は [github-ops で書く](github-ops.md)
2. 公式の MCP の `get_label` で、結果の `trigger_label` の名前のラベルを読む
3. 公式の MCP の `actions_list`（`list_workflows`）で、リポのワークフローを読む
4. `workflow_doctor` の `reads` に、1 を `settings`、2 を `label`、3 を `workflows` で渡す

`label` は、`get_label` の結果を `result` に、誤りの文を `error` に入れます。ラベルが無いときは `error` です。

| 項目 | `name` | 足りないときの `state` と直し方 |
|---|---|---|
| 雛形と版 | 雛形の置き先・`workflow template auto` | `missing`・`outdated`。更新は「雛形を更新する」の節 |
| 変数と secret | 3 の表の名前 | `missing` |
| 起動ラベル | `label <名前>` | `missing`。7 で作る |
| 設定の Status | `project config fields.status` | `missing`。4・5 で直す |
| 待ちの値 | `Status option Needs Attention` | `missing`。4 で直す |
| 既定の自動化 | `project workflow <名前>` | `disabled`。ボードの右上の「…」の「Workflows」で、その名前を有効にする |
| CI の名前 | `workflow named <名前>` | `missing`。8 の囲みを直す |
| CI が止められている | `workflow <名前>` | `disabled`。`state` が `active` でない CI だ（手で止めた `disabled_manually`、60 日動かずに止められた `disabled_inactivity` など）。Actions の画面で有効にする |
| App の権限 | `GitHub App permissions` | いつも `skipped`。「App の権限を確かめる」の節 |

- `missing`・`outdated`・`disabled` が 1 つでもあると、失敗を返す。`skipped` は、読めなかった項目で、足りないと数えない
- github-ops を動かせないときは、変数と secret・起動ラベル・既定の自動化が `skipped` になる。`warnings` が、更新するか起動し直すかを案内する
- glob の文字（`*` など）を含む CI の名前は、`skipped` になる。名前が実在するかは、Actions の画面で見る

## 動く契機

| 契機 | 動くとき |
|---|---|
| `issues` の `labeled` | 起動ラベルが付いた。付けた人がリポに書き込み権限を持つ。bot が付けたラベルでは動かない |
| `workflow_run` の `completed` | 8 の囲みの CI が、自動処理の作った PR で終わった |

コメント・編集・Issue の作成では動きません。止まったときは、結果のコメントで質問し、既定の Status を `Needs Attention` にします。コメントで答え、起動ラベルを付け直すと続きから進みます。

## 運用

### 変えられる値

リポか organization の変数に置くと、雛形の既定値より優先します。雛形を上書きしても、変数は消えません。

| 変数 | 既定値 | 意味 |
|---|---|---|
| `PECOT_AUTO_LABEL` | `pecot-auto` | 起動ラベルの名前 |
| `PECOT_AUTO_MAX_TURNS` | `80` | main のターンの上限 |
| `PECOT_AUTO_TIMEOUT_MINUTES` | `30` | job `run` の時間の上限。分。App のトークンが 1 時間で切れるので、60 より小さくする |
| `PECOT_AUTO_MAX_CI_ATTEMPTS` | `3` | 1 つのブランチで CI を直す回数の上限 |
| `PECOT_AUTO_PROJECT` | 空 | 使うプロジェクトの設定の名前。`.pecot/config/projects/` のファイル名から `.json` を除いて書く |

上限の 3 つの変数は、どれかに当たると止まり、結果のコメントに `limit` と書きます。大きな Issue が上限で止まるときは、変数を上げてから起動ラベルを付け直します。

### ボードの見え方

止まった Issue は、既定の Status の札が赤の `Needs Attention` になります。

- ビューの「Fields」で `Status` を隠していると、札が見えない。自動処理を使うビューでは、`Status` を出したままにする
- 進行の欄（`pecot-status`）は、止まっても Active のままだ

### App と secret の単位

| 選ぶもの | 勧める形 | 理由 |
|---|---|---|
| App のインストール先 | 「Only select repositories」で、使うリポだけ | トークンが届くリポを絞る |
| 変数と secret | 1 つのリポで使うならリポ、複数のリポで同じ App を使うなら organization | organization に置くときは、公開先を使うリポだけにする |

同じ名前の変数と secret をリポと organization の両方に置くと、リポの値が使われます。

### App の権限を確かめる

App にインストールで与えた権限は、`workflow_doctor` では読めません。次の画面で見ます。

1. organization の Settings > GitHub Apps を開き、App の「Configure」を押す
2. 「Permissions」に、2 の表の権限がある
3. 「Repository access」で、雛形を置くリポが選ばれている

権限が足りないと、トークンの発行が `The permissions requested are not granted to this installation.` で止まります。job `gate` で止まったときは、job `setup` が Issue に知らせます。CI の結果で起きた run（`workflow_run`）では、知らせは出ず、`gate` の job の記録だけに残ります。

App の権限を後から足したときは、organization の owner が、足した権限を承認するまで反映されません。

### 雛形を更新する

雛形の 1 行目の版の目印で、置いた雛形が古いかを確かめます。

- `workflow_install` に `check: true` を付けると、書かずに版だけを比べる。`workflow_doctor` も、古いと `outdated` を出す
- 更新は `workflow_install` に `force: true` を付けて上書きする
- 上書きの前に、8 の囲みに書いた行のうち消えるものを出す。上書きの後に、囲みに書き直す

版の目印・囲み・拒否するツールなど、自動処理に共通の決まりは、[自動レビューのワークフロー](review-workflow.md) の「自動処理に共通の決まり」にあります。

### GHES

github.com で確かめた構成です。GHES では確かめていません。token を渡す環境変数の名前が変わることなど、自動レビューの「GHES」の節と同じ点が前提になります。
