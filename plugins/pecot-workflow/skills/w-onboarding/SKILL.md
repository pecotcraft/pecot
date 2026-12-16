---
name: w-onboarding
description: |
  新規プロジェクトをセットアップします。
  Use when the user is setting up a brand-new project for pecot from scratch — creates a GitHub Projects board, registers repositories, configures the project for pecot workflow management.
when_to_use: "pecot を新しいプロジェクトで使い始めたい、ボードを作って初期設定したい"
---

# 新規プロジェクトのセットアップ

**既存設定を探す→プロジェクト新規作成→Epic 集約リポジトリの設定（任意）→リポジトリの登録と動作確認→自動レビューを導入する（任意）→古いテンプレートを置き換える→次ステップ案内。**

新しいプロジェクトへ pecot を導入する場面で使う。ボードと設定ファイルを用意し、現在のリポジトリを登録したら終わる。別のリポを足すときは、足すリポでこのスキルを実行する。

前提: GitHub の公式の MCP サーバが書き込みのできる形でつながっている。つなぎ方は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「公式の MCP をつなぐ」にある。

利用者に聞く・承認を頼む・返事を待つ手順は、決定のカードで聞く。出し方は [利用者に聞く](references/ask-user.md) のとおりにする。

## 手順

### Step 1: 既存設定を探す

次の優先順位で既存設定を確認し、ケースが一致した時点で、そのケースの手順で対処する。探し方と有効にする手順は、[既存設定検出の詳細](references/existing-config-detection.md) のとおりにする。

1. 現在のリポジトリに設定あり → その設定を有効にする → Step 3 へ
2. 兄弟リポに同一プロジェクトの設定あり → コピーして有効にする → Step 3 へ
3. GitHub 上に pecot の欄を持つボードあり → そのボードを有効にする → Step 3 へ
4. どれもない → Step 2 へ

最初のチェックには pecot-workflow の MCP ツール `project_list` を使う。
有効にしたら、[既存設定検出の詳細](references/existing-config-detection.md) の「ボードのレーンの確認」を行ってから Step 3 へ進む。

### Step 2: プロジェクト新規作成

決定のカードでプロジェクト名を聞く。推奨の名前と「言葉で答える」を選択肢にする。

続けて、決定のカードで、ボードのレーンで作業を分類する領域（`lanes` の値）を決める。推奨の値と「言葉で答える」を選択肢にする。

- 値は作業を分類したい単位（プラグイン・チーム・サービスなど）にする
- 候補は現在のリポジトリのディレクトリの分け方（`plugins/` `packages/` `services/` などの下の名前）から挙げる
- GitHub の画面に出るので、英語の名前にする

#### ボードを作る

1. owner と、その種類（組織または個人。`owner_type`）を決める。現在のリポジトリの owner を既定にする
2. `projects_list`（`list_projects`）で、同じ owner のボードを全ページ読む
3. pecot-workflow の MCP ツール `project_check` に、読んだボード（`reads.projects`）を渡す。`method: "create"`・`owner`・`owner_type`・`title`（プロジェクト名）も渡す。`problems` が返ったら、問題を報告し、決定のカードで名前を聞き直す。推奨の名前と「言葉で答える」を選択肢にする
4. `projects_write`（`create_project`）で、同じ `owner`・`owner_type`・`title` のボードを作成する。結果の `number` を控える

#### フィールドとビューの作成

欄とビューは、github-ops の `project-fields`・`project-view` で設定する。手順は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「github-ops で書く」。

1. 現在のリポに `pecot-github-ops.yml` があるかを、pecot-workflow の MCP ツール `workflow_doctor`（`name: "github-ops"`）で確認する
   - 無ければ、`workflow_install`（`name: "github-ops"`）で配置する。App の variable と secret の登録と、既定のブランチへの取り込みを利用者に頼む
     - 登録と取り込みを頼んだ後、決定のカードで終えたかを聞いて待つ（選択肢例: 終えた・後で実施する）
     - 要るものはテンプレートの先頭のコメントと [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「github-ops で書く」にある
   - github-ops が扱うのは、リポと同じ組織のボードだけになる。個人のアカウントのボードは、3 の `problems` に挙がった欄と選択肢を、利用者に GitHub の画面で足してもらう
2. `projects_list`（`list_project_fields`）で、ボードの欄を読む
3. `project_check` に、`method: "fields"`・`owner`・`project`（ボードの番号）・`lanes` と、読んだ欄（`reads.fields`）を渡す
   - `problems` に挙がった欄と選択肢を、github-ops の `project-fields` の `changes` の形で組み立て、`changes` に追加して再度通す。`problems` が空になるまで繰り返す
   - `deletable` の欄は決定のカードで削除するかを聞き、削除すると決まったときだけ `changes` に追加する。削除すると、その欄の値がすべてのカードから消える
4. github-ops の `project-fields` を、`params` に `project` と、通した `changes` を指定して起動する
5. `lanes` を決めたときは github-ops の `project-view` を、`params` を次の形にして起動する。結果の `url` を Step 4 で提示する

   ```text
   {"project": <ボードの番号>, "name": "Lanes", "column": "pecot-status", "row": "pecot-lane"}
   ```

6. `project_activate` に、`project`（ボードの番号）・`owner`・`owner_type`・`host` と、読み直したボード・欄・ビュー（`reads`）を渡して、設定ファイルを作成する

### Step 3: Epic 集約リポジトリの設定（任意）

マルチリポ運用では Epic を 1 つの集約リポジトリに集約する。集約リポジトリを設定すると、w-backlog が Epic をそのリポに作成する。pecot-workflow の MCP ツール `issue_check` は、Epic を集約リポジトリの外に作成しようとすると警告する。
未設定のときは、Epic の作成のたびに作成先のリポを決める。既存 Epic の移送を避けるため、このスキルで設定する。

次の順に進める。

1. 現状確認: pecot-workflow の MCP ツール `project_get`（`key: "aggregation_repo"`）
2. 決定のカードの Q1 で方針を選択: 既存のリポ / 使わない / 新規作成する / 今のまま（既設定時のみ）。推奨は既存のリポ
3. 選択に応じて集約リポジトリを設定（既存リポ指定 / 新規リポ作成 / スキップ）
4. `project_get`（`key: "aggregation_repo"`）で設定値を再確認

決定のカードの Q1/Q2a/Q2b の仕様・新規リポ作成の手順・`yes: true` 上書きの使い方は、[Epic 集約リポ設定の詳細](references/aggregation-repo.md) のとおりにする。

### Step 4: リポジトリの登録と動作確認

#### 現在のリポジトリの登録

pecot-workflow の MCP ツール `project_get` を `key` を省いて実行し、`repositories` に現在のリポジトリがあるかを確認する。あれば、登録を飛ばして「動作を確かめる」へ進む。

無ければ、次の順に登録する。

1. 開発ブランチ（PR のマージ先）を決める。リポの既定のブランチを既定にし、利用者の希望がそれと違うときだけ決定のカードで聞く。推奨の値と「言葉で答える」を選択肢にする
2. pecot-workflow の MCP ツール `project_link` を、`repo`（`<owner/repo>`）と `develop_branch` で実行する。設定ファイルにリポが入る
3. github-ops の `project-link` を、`params` に `project` と `repo`（`<owner/repo>`）を指定して起動する。手順は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「github-ops で書く」
   - `project` はボードの番号で、`project_link` の結果の `projectNumber` を指定する
   - 結果の `status` が `linked` か `already_linked` なら、リポがボードにつながっている
4. `project_get` を呼び直し、`repositories` に現在のリポジトリが入ったことを確かめる

別のリポを足すときは、そのリポを作業ディレクトリにして、このスキルを実行する。Step 1 が今の設定を検出し、この節がそのリポを登録する。

#### 動作を確かめる

`projects_list`（`list_project_fields`）でボードの欄を読み直し、`project_check`（`method: "fields"`）に渡す。`problems` が空なら、ボードに pecot の欄がそろっている。

設定ファイルからボード URL を取得してユーザーに提示し、ブックマークを促す。
URL はこのスキルの base directory にある `scripts/board-url.cjs` を、現在のリポジトリで実行して得る。出力の 1 行が URL。

```bash
node <このスキルの base directory>/scripts/board-url.cjs
```

Step 2 で `Lanes` のビューを作成したときは、`project-view` の結果の `url` を提示し、領域ごとのレーンでボードを閲覧できることを伝える。

head ブランチの削除は GitHub の「head ブランチを自動で消す」の設定に任せる。

1. github-ops の `repo-settings` を起動し、結果の `delete_branch_on_merge` を読む。読むのは、現在のリポジトリの設定だけになる
2. `false` なら、利用者に設定を頼む。手順は次のとおり
   1. `https://<host>/<owner/repo>/settings` を開く
   2. 「General」の「Pull Requests」の節で、「Automatically delete head branches」に印を付ける
3. 開発ブランチとリリースブランチが別のリポでは、開発ブランチの削除を、ブランチの保護か ruleset で禁止するよう添える。リリース PR の head は開発ブランチ自体なので、禁止しないとマージで消える

### Step 5: 自動レビューを導入する（任意）

PR を作成すると GitHub Actions の上で w-review のレビューを回すワークフローを、現在のリポジトリに導入するかを決める。

1. pecot-workflow の MCP ツール `workflow_doctor`（`name: "review"`）を使い、テンプレートが配置されているかを確認する
   - 確認するのは、`items` のうち `name` が `.github/workflows/pecot-review.yml` の項目
   - テンプレートが配置されているかを読めずに止まったら（カレントが git のリポでない、GitHub に届かないなど）、止まった理由を報告して Step 6 へ進む
   - そのときは、後から `workflow_install`・`workflow_doctor` で自動レビューを導入できることと、[自動レビューのワークフロー](references/review-workflow.md) を案内する
2. その `state` が `missing` でなければ、聞かずに `items` を提示して Step 6 へ進む
   - `workflow template review` の項目が `outdated` なら、`workflow_install` の `force: true` でテンプレートを更新できることを添える
3. `missing` なら、決定のカードで「現在のリポジトリ `<owner/repo>` に自動レビューを導入するか」を聞く（選択肢例: 導入する・導入しない）。導入しないなら、何もせずに Step 6 へ進む
4. 導入するなら、pecot-workflow の MCP ツール `workflow_install`（`name: "review"`）でテンプレートを配置する
5. 利用者が画面で実施する設定を、次の順に提示する
   1. Claude の GitHub App をリポにインストールする
   2. モデルの認証の secret `CLAUDE_CODE_OAUTH_TOKEN` を GitHub に登録する（`claude setup-token` で作成し、1 行で貼る）
   3. テンプレートをコミットし、既定のブランチへマージする

   詳しい手順と運用は、[自動レビューのワークフロー](references/review-workflow.md) にあることを案内する。テンプレートが読む secret と変数の名前は、[認証](references/auth-config.md) の「エージェント用の認証」にある

   同じ認証で、引き継ぎのワークフローも `workflow_install`（`name: "handoff"`）で導入できることを 1 行で添える。PR をマージした結果を Epic に投稿するもので、[引き継ぎのワークフロー](references/handoff-workflow.md) を案内する。
   引き継ぎのワークフローが読む設定の JSON の置き方は [ボードを自動で修正するワークフロー](references/board-sync-workflow.md) にある
6. 設定の順を提示したら、決定のカードで設定を終えたかを聞き、手番を終えて答えを待つ（選択肢例: 設定した・後で実施する）。答えを受け取ってから Step 6 へ進む
7. 後で実施すると答えたら、`workflow_doctor` を実行せずに、後から `workflow_doctor`（`name: "review"`）で設定を確かめられることを添えて Step 6 へ進む
8. 設定したと答えたら、`workflow_doctor` で確かめる。`items` のうち `state` が `missing` か `outdated` の項目の `name` を提示する。`skipped` は足りないと数えない
9. 足りないものが無ければ、テンプレートが既定のブランチへマージされるまで動作しないことを添えて、Step 6 へ進む

### Step 6: 古いテンプレートを置き換える

前に現在のリポジトリへ配置したテンプレートが古ければ、新しいテンプレートへ置き換える PR を作成する。古いテンプレートは `@pecot/workflow-mcp` を npx で実行しており、新しいテンプレートは pecot の action を使う。

現在のリポジトリに `.github/workflows/pecot-auto.yml` が残っていれば、同じ PR で削除する。ラベル起動の自動処理は無くなり、このテンプレートは起動ラベルを付けると失敗する。

1. テンプレートの一覧の `board-sync`・`review`・`handoff`・`github-ops` ごとに、pecot-workflow の MCP ツール `workflow_doctor` を使う
   - ファイルの項目が `missing` のテンプレートは飛ばす
   - 止まったら、止まった理由を報告して Step 7 へ進む
2. 次の項目のどちらかが `outdated` のテンプレートを集める。無ければ Step 7 へ進む
   - `workflow template <名前>`
   - `<置き先> calls the pecot actions, not npx @pecot/workflow-mcp`
3. 既定のブランチの最新から作業ブランチ `chore/update-pecot-workflows` を作成してチェックアウトする
   - Issue の作業の記録（`session_start` が記録し、`session_finish` が削除する）が無い作業ツリーで作成する。記録があると、`pr_check` が `head-issue` で拒否する
4. 集めたテンプレートごとに、pecot-workflow の MCP ツール `workflow_install` を `force: true` で使い、置き直す
   - 結果に `removedLines` があれば、利用者が足していた行として報告する
   - `github-not-found` で止まったら、pecot の action のリリースがまだ無いので、その旨を報告して Step 7 へ進む
5. リポに置き直したファイルをコミットして push し、PR を作成する
   - Step 2 で作成した設定ファイル（`.pecot/config/projects/` の下）がまだコミットされていなければ、同じ PR に含める
   - [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「PR の作成と更新」の手順で、`pr_check` に通してから `create_pull_request` で作成する
   - 紐づく Issue は無いので、本文の末尾の `Closes #` の行を削除する
   - 本文には現在のリポジトリに置き直したテンプレートの名前と、npx の行が pecot の action の呼び出しに替わったことを記載する

6. PR の URL を提示し、GitHub の画面でマージするとワークフローが新しいテンプレートで動作することを添えて、Step 7 へ進む

### Step 7: 次ステップ案内

集約リポジトリの設定状況に応じて案内を分岐する。設定は pecot-workflow の MCP ツール `project_get` で確かめる。

- 集約リポジトリが設定済みのとき

  ```text
  プロジェクト作成が完了しました。
  次のステップ:
    - 任意: 列を自動で直すワークフロー（`workflow_install` の `board-sync`）を置く

  Epic は集約リポジトリ <owner/repo> に自動作成される。
  ```

- 集約リポジトリが未設定のとき

  ```text
  プロジェクト作成が完了しました。
  次のステップ:
    - 任意: 列を自動で直すワークフロー（`workflow_install` の `board-sync`）を置く

  Epic 作成時は repo: "<owner/repo>" で作成先を明示する。
  後から /pecot-w:w-onboarding を再実行するか、project_set（`key: "aggregation_repo"`）で設定できる。
  ```
