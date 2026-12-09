# 自動レビューのワークフロー

w-onboarding の Step 5 で自動レビューを導入するときと、w-help の Step 2 で運用の質問へ回答するときに読む。

PR を作ると、GitHub Actions の上で w-review のレビューを回し、インラインコメントと指摘の一覧を PR に載せるテンプレートです。導入するかどうかは任意です。w-review はこのテンプレートからだけ起動します。

自動レビューは指摘を投稿して終わります。採否の判断と直しは、PR を作った人のセッションの w-pr が Step 5 で続けます。

## 目次

- [前提条件](#前提条件)
- [導入](#導入)
  - [1. テンプレートを導入する](#1-テンプレートを導入する)
  - [2. Claude の GitHub App をインストールする](#2-claude-の-github-app-をインストールする)
  - [3. モデルの認証の secret を登録する](#3-モデルの認証の-secret-を登録する)
  - [4. 確かめる](#4-確かめる)
  - [5. 既定のブランチへ反映する](#5-既定のブランチへ反映する)
- [コンフリクトしていた PR](#コンフリクトしていた-pr)
- [起動のキーワード](#起動のキーワード)
- [Workload Identity Federation](#workload-identity-federation)
- [テンプレートを変更した PR](#テンプレートを変更した-pr)
- [運用](#運用)
- [自動レビューの決まり](#自動レビューの決まり)

## 前提条件

- pecot-workflow の MCP ツール `workflow_install` と `workflow_doctor` を呼べること
- リポが github.com にあること。GHES は未確認（「GHES」の節）
- Claude の GitHub App をリポにインストールできること。組織の方針でインストールできないリポと GHES は、自動レビューの対象外
- モデルの利用の認証を、次のどちらかで用意できること
  - Claude のサブスクリプション（既定）
  - Claude Platform の Workload Identity Federation

## 導入

### 1. テンプレートを導入する

pecot-workflow の MCP ツール `workflow_install`（`name: "review"`）で、テンプレートをリポに書き出します。

- テンプレート: `${CLAUDE_PLUGIN_ROOT}/cli/templates/workflow/pecot-review.yml`
- 置き先: 利用者のリポの `.github/workflows/pecot-review.yml`
- 既にファイルがあると止まる。更新は「テンプレートを更新する」の節

### 2. Claude の GitHub App をインストールする

[Claude の GitHub App](https://github.com/apps/claude) を、テンプレートを導入するリポにインストールします。Claude Code の `/install-github-app` からもインストールできます。

- インラインコメントはこの App のトークンで投稿し、`claude[bot]` で付く。指摘の一覧は実行の `GITHUB_TOKEN` で投稿し、`github-actions[bot]` で付く
- App のトークンは Contents・Issues・Pull requests の write を持ち、絞れない。エージェントに渡す書き換えのツールは無く、`Bash` は PR を読む `gh pr diff`・`gh pr view` だけを許して、リポの書き換えを防ぐ
- 投稿者は github-ops の鍵（`PECOT_AGENT_APP_*`）を登録しても、`claude[bot]` と `github-actions[bot]` のまま

### 3. モデルの認証の secret を登録する

Settings > Secrets and variables > Actions に、secret `CLAUDE_CODE_OAUTH_TOKEN` を登録します。

- トークンは手元の端末で `claude setup-token` を実行して作る
- 1 行で貼る。改行が入ると `401 OAuth access token is invalid` で止まる
- サブスクリプションでなく API の利用料を支払うときは、secret の代わりに「Workload Identity Federation」の節の 4 つの変数を登録する

### 4. 確かめる

pecot-workflow の MCP ツール `workflow_doctor`（`name: "review"`）で、テンプレートと設定がそろっているかを確かめます。

- テンプレートの有無と版、secret と変数の名前の有無を確認する。読むのは名前の有無だけ
- Claude の App が入っているかは読めないので、`skipped` で出る。確かめ方は「Claude の App が入っているか」の節
- secret と変数の一覧を読むのに要る権限は、「認証・設定ファイル」の「エージェント用の認証」にある

### 5. 既定のブランチへ反映する

テンプレートをコミットし、既定のブランチへ反映します。`workflow_doctor` は作業ツリーのファイルを読むので、既定のブランチへ反映するまでは、通っても自動レビューは動きません。

- Claude の App のトークンは、ワークフローのファイルが既定のブランチと同じ中身のときだけ受け取れる
- テンプレートを足す PR そのものでは、レビューは飛ばされる（「テンプレートを変更した PR」の節）

テンプレートを反映した後に PR を作るか、draft の PR を ready にすると、最初のレビューが始まります。

## コンフリクトしていた PR

GitHub は、base とコンフリクトしている PR では、PR を作ったときと ready にしたときのワークフローを動かしません。テンプレートは PR への push でも起動し、まだ自動レビューの付いていない PR だけをレビューします。

- 開いた時点でコンフリクトしていた PR は、コンフリクトを解いた push で最初のレビューが始まる
- 自動レビューの跡は、bot が投稿した指摘の一覧と、自動レビューが止まったことを知らせるコメントで確認する。跡のある PR への push では、job は動くがレビューを飛ばす
- base の側の変更でコンフリクトが消えたときは、PR のイベントが起きない。合言葉で起動する
- テンプレートを導入する前からある PR のうち、自動レビューの付いていないものは、導入した後の最初の push でレビューが始まる
- テンプレートを変更した PR はレビューが飛ばされて跡が残らないので、push のたびに job が動く。消費するのは runner の時間だけ

## 起動のキーワード

PR に合言葉のコメントを投稿すると、もう一度レビューが始まります。既定の合言葉は `@pecotbot review` です。

- コメントの本文が合言葉と同じか、合言葉の直後が空白か改行のときだけ起動する（`@pecotbot reviewer` と、文の途中の合言葉は対象外）
- 起動できるのは、リポに書き込み権限のある人だけ。書き込み権限の無い人のコメントでは、PR に何も付かず、実行の記録に成功の run が残る
- 合言葉のコメントより後に PR へ push されたコミットは、レビューの対象外。push した後に、もう一度合言葉を投稿する
- 受け付けると、コメントに 👀 のリアクションが付く
- 2 巡目以降は、前の指摘が直ったかを先に確認して、指摘の一覧に「直った」か「対応」を書く。新しい指摘には PR の中の通し番号の続きを割り当てる
- 合言葉を変更するときは、変数 `PECOT_REVIEW_TRIGGER_PHRASE` を登録する

## Workload Identity Federation

Claude Platform の組織で料金を支払うときの認証です。secret `CLAUDE_CODE_OAUTH_TOKEN` の代わりに、次の 4 つの変数を登録します。

| 変数 | 中身 |
|---|---|
| `PECOT_AGENT_ANTHROPIC_FEDERATION_RULE_ID` | federation のルールの ID |
| `PECOT_AGENT_ANTHROPIC_ORGANIZATION_ID` | 組織の ID |
| `PECOT_AGENT_ANTHROPIC_SERVICE_ACCOUNT_ID` | service account の ID |
| `PECOT_AGENT_ANTHROPIC_WORKSPACE_ID` | workspace の ID |

ルールの subject の prefix は GitHub の API が返す値から作ります。

1. `gh api repos/<owner>/<repo>/actions/oidc/customization/sub --jq .sub_claim_prefix` を実行する
2. 返った値（例: `repo:pecotcraft@351183614/pecot-sandbox@1455471836`）を、ルールの subject の prefix にする

2026-07-15 より後に作ったリポでは、subject が組織とリポの ID を含む形になります。Anthropic の文書の例は古い形で、そのまま使うとルールに拒まれます。

- 組織にクレジットが無いと、`Credit balance is too low` で止まる
- secret `CLAUDE_CODE_OAUTH_TOKEN` があると、そちらが先に使われる

## テンプレートを変更した PR

Claude の App を使う構成では、テンプレートのファイルを足す・変更する PR は、レビューが飛ばされます。

- action が、ワークフローのファイルが既定のブランチと違うことを確認して、レビューを飛ばす
- job は成功で終わり、コメントは付かない。実行の記録に `Workflow validation failed` が出る
- テンプレートを変更した PR は、人がレビューする

## 運用

### 設定値

リポの変数に登録すると、テンプレートの既定値より優先します。変数が無ければ、既定値で動きます。

| 変数 | 既定値 | 意味 |
|---|---|---|
| `PECOT_REVIEW_TRIGGER_PHRASE` | `@pecotbot review` | 起動し直しの合言葉 |
| `PECOT_REVIEW_ALLOWED_BOTS` | `[]` | PR をレビューする bot の名前。JSON の配列で指定する（例: `["my-app[bot]"]`） |
| `PECOT_REVIEW_MODEL` | `opus` | レビューに使うモデル。別名（`opus`・`sonnet` など）か、完全な名前で指定する |
| `PECOT_REVIEW_EFFORT` | `high` | effort の段階。`low`・`medium`・`high`・`xhigh`・`max` のどれか |
| `PECOT_REVIEW_MAX_TURNS` | `60` | main のターンの上限 |
| `PECOT_REVIEW_TIMEOUT_MINUTES` | `30` | job の時間の上限。分 |
| `PECOT_REVIEW_PROJECT` | 空 | レビューで使うプロジェクトの設定の名前。`.pecot/config/projects/` のファイル名から `.json` を除いて指定する |
| `PECOT_REVIEW_WEB_ACCESS` | `true` | `false` にすると、外の文書の参照を止める |

`PECOT_REVIEW_PROJECT` は、リポが 2 つ以上のプロジェクトの設定に入っているときに登録します。登録しないと、pecot の MCP ツールが設定を選べず、レビューが止まります。設定が 1 つのリポでは省けます。

設定ファイルの名前は `<host>_<owner>_<番号>.json` です。旧い名前のファイルは `project_activate` が新しい名前に変更します。名前を変更した後は `PECOT_REVIEW_PROJECT` を新しい名前に更新します。

変数はテンプレートを上書きしても残ります。

### 外の文書を参照する

自動レビューは指摘の根拠に、外の公式の文書を参照します。

| 手段 | 参照できる情報 |
|---|---|
| Context7 | ライブラリ・フレームワークの文書 |
| `WebSearch` | 検索の結果の題と URL だけ |
| `WebFetch` | `docs.github.com` と、Claude Code が承認なしで読ませる組み込みの文書のドメインのページだけ |

`WebFetch` で読むドメインはテンプレートの `pecot-review:allowed-tools` の行で足します。`PECOT_REVIEW_EXTRA_ALLOWED_TOOLS` に `WebFetch(domain:example.com)` の形で指定します。PR に仕込まれた指示で読まされても困らない、信頼できるドメインだけを足します。

検索の語と URL には、diff の文の入ることがあります。private のリポでコードを外部へ送信したくないときは、変数 `PECOT_REVIEW_WEB_ACCESS` を `false` にします。

Context7 は、API キーが無くても使えます。キーを使うと、回数の上限が上がります。Context7 でキーを作り、secret `CONTEXT7_API_KEY` に登録します。

### bot の PR をレビューする

テンプレートの既定値では、bot が作った PR はレビューの対象外です。名前を `PECOT_REVIEW_ALLOWED_BOTS` の配列に足すと、その bot の PR もレビューします。

名前は `[bot]` まで含めた同じ文字列にします。

### Dependabot の PR

Dependabot が起動した実行は、Actions の secret でなく Dependabot の secret を読みます。

1. `PECOT_REVIEW_ALLOWED_BOTS` に `"dependabot[bot]"` を足す
2. 使うモデルの認証の secret を、Settings > Secrets and variables > Dependabot にも登録する

### 停止したときの確認方法

レビューを終えたときは、指摘の一覧だけが付きます。止まったときは、`Review stopped` で始まるコメントが 1 つ付きます。

| 結果 | 発生した事象 | 次にすること |
|---|---|---|
| `limit` | ターンか時間の上限で止まった | `PECOT_REVIEW_MAX_TURNS`・`PECOT_REVIEW_TIMEOUT_MINUTES` を増やし、合言葉で起動し直す |
| `setup-missing` | 要る権限か設定が足りない | コメントにある足りないものを整える。Claude の App が入っていないときもこれになる。整えてから合言葉で起動し直す |
| `failed` | それ以外の失敗。モデルの API の失敗（認証・クレジット）を含む | 実行の記録を読み、原因を解消してから合言葉で起動し直す |

コメントの「止まった場所」が「インラインコメントを投稿した後」なら、インラインコメントは付いていて、指摘の一覧がまだありません。起動し直すと、前の指摘と同じ趣旨のものは、指摘の一覧が前のスレッドを指します。

PR のチェックの行から、実行の記録へ移動できます。時間の上限の `cancelled` と、人が実行を手で取り消したときは、同じ表示になります。

### 実行の記録

run の Summary に、レビューの実行の記録が出ます。PR のチェックの行から run を開き、Summary を確認します。

| 表 | 中身 |
|---|---|
| `Review run` | 使われたモデルと effort、ターンの数、結果 |
| `Tool calls` | 呼んだツールを順に。ツールの名前と、読んだパス・実行したコマンド・URL などの対象 |
| `Denied calls` | 許可が無くて拒まれた呼び出しの、ツールの名前と対象 |

effort は Claude Code が実際に使った値です。準備の step が環境変数 `CLAUDE_CODE_EFFORT_LEVEL` を設定すると、変数 `PECOT_REVIEW_EFFORT` より強く、その値が出ます。

出るのは、ツールの名前と対象（パス・コマンド・パターン・URL・検索の語。200 文字まで）です。ツールの出力・Claude の考えた文・入力の中の本文の項目（コメントの本文など）は出ません。対象は、拒まれた呼び出しも含め、Claude が書いた文を含むことがあります。対象はコードスパンで囲んで表示するので、文字のまま表示されます。記録を作れなかったときも、レビューの結果は変わりません。

### トークンを作り直す

`claude setup-token` で作ったトークンが切れると、モデルの API の認証で止まり、`failed` のコメントが付きます。

1. 手元で `claude setup-token` を実行し、新しいトークンを作る
2. secret `CLAUDE_CODE_OAUTH_TOKEN` を、1 行で上書きする

### 課金方式を切り替える

| 切り替え | 手順 |
|---|---|
| サブスクリプションから Workload Identity Federation へ | 4 つの変数を登録してから、secret `CLAUDE_CODE_OAUTH_TOKEN` を削除する |
| Workload Identity Federation からサブスクリプションへ | secret `CLAUDE_CODE_OAUTH_TOKEN` を登録する。4 つの変数は残してよい |

切り替わりは secret の有無だけで決まります。

### テンプレートを更新する

テンプレートの 1 行目の版の目印で、導入したテンプレートが古いかを確かめます。

- `workflow_install` に `check: true` を指定すると、版を比べるだけの確認になる。`workflow_doctor` も、古いと `outdated` を出力する
- 更新は `workflow_install` に `force: true` を指定して上書きする
- 上書きの前に、利用者が足した行のうち消えるものを表示する。囲みの中に足した行は上書きの後に足し直す

利用者が足してよい行は、次の 2 つの囲みの中だけです。

| 囲み | 追加するもの |
|---|---|
| `pecot-review:allowed-tools` | レビューの準備に要るツールの許可。job の `env` の `PECOT_REVIEW_EXTRA_ALLOWED_TOOLS` にカンマ区切りで指定する |
| `pecot-review:prepare` | 依存のインストールなど、レビューの前に動かす step。上の step と同じ `if` を設定する |

版 6 で、上の step の `if` が変わりました。テンプレートを版 5 から更新するときは、`pecot-review:prepare` に足した step の `if` も上の step と同じ式に変更します。変更すると、レビューを飛ばす push の run で、足した step もスキップされます。

テンプレートは job の `concurrency` に `queue: max` を指定します。actionlint 1.7.12 はこの項目を知らず、`unexpected key "queue"` を出力します。GitHub は受け付けるので、actionlint の設定でこのファイルの指摘を外します。

後始末の step は pecot の action の review-finish を呼びます。`workflow_install` はテンプレートの `@pecot-actions/v<版>` をタグの commit の SHA に変換して導入し、行の末尾のコメントにタグを書きます。
新しい版は Dependabot の `github-actions` の更新か、`workflow_install` の `force: true` で取り込みます。

### Claude の App が入っているか

確かめるのは、次のどちらかの画面です。

- リポの Settings > GitHub Apps に `Claude` がある
- 組織のリポなら、組織の Settings > GitHub Apps の `Claude` の Configure で、対象のリポが選ばれている

入っていないと、レビューが始まった後で `setup-missing` のコメントが付きます。

### GHES

github.com で確かめた構成です。GHES は未確認です。

- Claude の GitHub App は github.com の App で、token の交換先も固定の URL なので、GHES の構成は未確認。テンプレートが用意している道は、Claude の App だけ
- token を渡す環境変数の名前が変わる。名前は `PECOT_GITHUB_<HOST>_TOKEN` で、`<HOST>` はホスト名を大文字にし、ドットをアンダースコアに替えたもの
- テンプレートの Review の step の `env` にある `PECOT_GITHUB_COM_TOKEN` を、その名前に替える。Finish の step の action は `token` の input を動いているホストの名前の変数に渡すので、そのまま使える
- 次の 3 つも前提になる
  - テンプレートが SHA で固定した版の action（`anthropics/claude-code-action` など）を使える
  - Actions の実行環境から npm の registry に届く
  - Actions の実行環境から、github.com の `pecotcraft/pecot` に届く。テンプレートはそこからプラグインと pecot の action を取得する

## 自動レビューの決まり

自動レビューのテンプレートに定めた決まりです。

| 決まり | 形 |
|---|---|
| 認証の名前 | エージェント用の変数と secret は、「認証・設定ファイル」の「エージェント用の認証」の名前を使う。名前は、テンプレートをまたいで共通にする |
| 版の表示 | 1 行目のコメントに、テンプレートの名前と整数の版を書く。版は、テンプレートの中身を変更するたびに 1 つ増やす。action の版だけの変更は、据え置く。`.github/dependabot.yml` に `github-actions` の ecosystem があれば、写しの action の版は利用者の Dependabot が更新する。無ければ、`workflow_install` の `force: true` で置き直す。`workflow_install` の `check` と `workflow_doctor` が、この版を比べる |
| 追加する行の識別子 | `# pecot-<名前>:<囲み>:begin` と `# pecot-<名前>:<囲み>:end` のコメントで囲む。`workflow_install` の `force` は、囲みの中の行を削除する前に表示する |
| 起動者の検証 | fork・draft・許可していない bot の PR は、対象外にする。コメントでの起動は、`author_association` と、投稿した人の権限の `permission`（admin・write。maintain は write で返る）の両方を確認する |
| 許可するツール | `--allowedTools` に、使うツールだけを並べる。これは確認なしで使えるツールの一覧で、境界にはならない |
| 拒否するツール | 書き換えのツール・`Agent` を `--disallowedTools` に指定する。権限のモードは `default` にし、規則の無いコマンドを拒ませる。プラグインの hook が allow を返すコマンド（`git clone`）と、環境変数を読める `/proc` は、拒否の規則で塞ぐ |
| 上限 | ターンと時間の上限を、変数で変更できる既定値とする |
| 停止したとき | 後始末の step が `if: always()` で動き、止まったことを PR に 1 つだけ投稿する |
