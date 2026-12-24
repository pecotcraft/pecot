---
name: w-pr
description: |
  PRを作成しタイトル・説明を自動生成し、CIとレビューの指摘に対応します。
  Use when w-active or w-quick has made the plan's scenario tests pass, or when the user wants to create a pull request for the current branch — auto-generates title/description from commits and diff, waits for CI, then addresses the review findings without asking which to adopt, replying with the reason on each one it declines. Triggers: "create PR", "submit for review", "address review comments".
  Do NOT use for reviewing a pull request (use w-review) or for starting a task (use w-active or w-quick). It does not merge PRs itself — it waits for the user to merge on GitHub and runs the post-merge cleanup (session finish).
allowed-tools: mcp__plugin_pecot-w_pecot-workflow__pr_check mcp__plugin_pecot-w_pecot-workflow__pr_restack mcp__plugin_pecot-w_pecot-workflow__board_check mcp__plugin_pecot-w_pecot-workflow__project_list mcp__plugin_pecot-w_pecot-workflow__issue_comment_check mcp__plugin_pecot-w_pecot-workflow__session_show mcp__plugin_pecot-w_pecot-workflow__session_finish mcp__plugin_pecot-w_pecot-workflow__pr_wait mcp__plugin_pecot-w_pecot-workflow__pr_attachment_render mcp__plugin_pecot-w_pecot-workflow__pr_attachment_create Bash(git push:*) Bash(git checkout:*) Bash(git branch:*) Bash(git worktree list:*) Bash(git fetch:*) Bash(git pull:*) Bash(mkdir:*) Bash(touch:*) Bash(gh pr view:*) Bash(gh pr edit:*) Bash(git add:*) Bash(git commit:*) Bash(git status:*) Bash(git log:*) Bash(git diff:*)
when_to_use: "計画のテストがパスした、PR を作りたい、レビューに出したい、プルリクエストの説明文を作ってほしい、PR のレビュー指摘に対応したい"
---

# プルリクエストの作成とマージ後の片付け

**事前確認→変更内容の確認とコミット→PR作成→CI を待って直す→レビューの指摘に対応→マージを待ち受けて片付ける。**

w-active か w-quick で計画のシナリオのテストがパスしたときと、利用者に PR の作成を依頼されたときに使う。
現在のブランチの PR を作成して CI とレビューの指摘に対応し、利用者のマージを待って、マージの後の片付けを終えたら終わる。

## 手順

引数が `resume` なら、決定のカードの答えの後の呼び直しなので、答えを受けた Step から続ける。
カードの答えで始まるターンでは、[利用者に聞く](references/ask-user.md) のとおり、Skill ツールでこのスキルを引数 `resume` で呼び直す。

### Step 1: 事前確認

引数: $ARGUMENTS

引数が `resume` のときは、`pr_wait` の待ちか、Step 2 の決定のカードの答えの後の呼び直しなので、その続きから進める。

- CI 待ちの `pr_wait`（`mode: ci`）なら、[Step 4](#step-4-ci-を待って直す) の結果を読むところから続ける
- マージ待ちの `pr_wait`（`mode: merge`）なら、[Step 6](#step-6-マージを待ち受けて片付ける) の結果の表から続ける
- Step 2 のカードの答えなら、答えに合わせて変更を扱い、[Step 3](#step-3-pr作成) から続ける

公式の MCP の `list_pull_requests`（`head` に `<owner>:<今のブランチ>`、`state: open`）で、ブランチの PR を読む。PR がもうあるときは、Step 2・3 を飛ばして [Step 4](#step-4-ci-を待って直す) から進む。

pecot-workflow の MCP ツール `session_show` で、作業中の Issue と、比べる先のブランチ（`baseBranch`）を読む。

### Step 2: 変更内容の確認とコミット

1. コミットが必要な場合は自動的にコミットする
   - 変更がステージング済みだがコミットされていない場合、プロジェクトのコミット規約に沿ってコミット（既存履歴 `git log` を参照）
   - コミットメッセージは git diff から生成
   - 確認を挟まず、すぐにコミットする

2. 変更内容を確認する
   - 許可の確認で止まらないよう、次のコマンドを 1 つずつ実行する。`cd`・`;`・`&&` でつないだコマンドは、allowed-tools の形に合わず、許可されない
     - `git status --short`
     - `git log --oneline <baseBranch>..HEAD`
     - `git diff --stat <baseBranch>...HEAD`
   - 扱いに困る変更（意図不明、関係なさそう等）があれば、どう扱うかを決定のカードで聞く。出し方は [利用者に聞く](references/ask-user.md) のとおりにする

### Step 3: PR作成

1. pecot-workflow の MCP サーバの resource `pecot-template://pr/create` を読み、`.pecot/tmp/output/` にテンプレートの写しを作成する
2. 変更が画像の対象かを、[PR に添付するログとスクリーンショット](references/pr-attachments.md) の「スクリーンショット」で判定する。対象なら、PR を作成する前に、同じ節の手順で結果の画像を撮る
3. できたファイルを編集する
   - 冒頭の <!-- 読者: / 書き方: / フィールド: --> ガイドコメントに従って YAML フロントマターと本文を記述する
   - 利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで GitHub のテンプレートの使用を指定したときは、本文を [利用者の PR のテンプレート](references/user-templates.md) のとおりに作成する。次の Verified の 3 項目は飛ばす
   - Verified の節は、作業中の Issue の計画のコメントの Rules から立てる。公式の MCP の `issue_read`（`get_comments`）で Issue のコメントを読み、`## Story` と `## Rules` の 2 つの見出しがあるコメントを計画とする。複数あれば、新しい方を使う
   - 計画のコメントが無ければ、作業ディレクトリに出力を保存したテストごとに `###` の節を Verified に立てる
   - Verified のシナリオごとの節には、w-active・w-quick が作業ディレクトリ（`.pecot/work/<Issue番号>/`）に保存した出力を、テンプレートの書き方のとおりに載せる。出力のファイルは Read ツールで読む。載せ方は [シナリオの実行方法](references/scenario-run.md) の「evidence の残し方」に従う
   - 2 で撮った画像は Summary から参照する
   - 本文に収まらないログと 2 で撮った画像は、PR を作成してから [PR に添付するログとスクリーンショット](references/pr-attachments.md) の手順で載せる
4. [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「PR の作成と更新」に従い、`pr_check` に通してから `create_pull_request` で作成する。別のブランチの上にスタックしたブランチではスタックに登録し、カードを `In Review` へ移動する。
   公式の MCP のつなぎ方は [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「公式の MCP をつなぐ」にある

`pr_check` が外れた項目を返したら、指摘を修正して再度通す。
親 PR が開いていないと返ったら、その文を利用者に報告して止まる。`base` の扱いは利用者が決める。
`head` の `head-issue` が返ったら、その文を利用者に報告して止まる。push 先は Issue に紐づくブランチとする。

PR を作成した後は結果を確認して利用者に伝える。

- PR がスタックに入ったら、その旨を伝える
- `stack-register` が失敗したら、実行の URL と `error` を利用者に報告する。PR は作成されているので、スタックと PR はそのままにする

上下の PR とスタックの中の位置は GitHub の画面が表示するので、本文は GitHub の画面が表示しない情報だけにする。

#### Closing Issue キーワードと Epic

- テンプレートの `Closes #` には `session_show` の作業中の Issue の番号を書く
- 作業中の Issue が Epic（sub-issue を持つ親 Issue）なら、`Closes #` の行を削除する
- ブランチ名末尾の `<num>` も sub-issue 番号にする

### Step 4: CI を待って直す

base が進んでもコンフリクトを指摘される前に修正できるよう、CI の結果と一緒に、base とのコンフリクトと merge queue からの外れを待つ。

pecot-workflow の MCP ツール `pr_wait` を `pr_ref` に PR の URL、`mode` に `ci` を渡して呼び出す。CI が終わるか PR の状態が変わると、結果の `outcome` に 1 語が返る。

クラウドのプロキシは、セッションにつないだリポの API だけを通すので、つないでいないリポの PR では、`cannot keep waiting` の失敗で止まる。

間隔と上限は [Step 6](#step-6-マージを待ち受けて片付ける) と同じで、`interval_seconds` と `limit_seconds` に秒で渡せる。

待ちが長いと、Claude Code は呼び出しを background に移し、終わったときに通知で結果を渡す。呼び出しが待ちの終わりまで戻ったときは、通知を待たずに結果の `outcome` を読む。
allowed-tools の許可はスキルを起動したターンの間だけ続き、通知で始まるターンでは切れている。そのため、待ちが終わった通知を受け取ったら、結果を読む前に、Skill ツールで `pecot-w:w-pr` を引数 `resume` で呼び直す。

| `outcome` | 次の手順 |
|---|---|
| `CI_PASSED` | Step 5 へ進む |
| `CI_FAILED` | 公式の MCP の `pull_request_read`（`get_check_runs`）で失敗した check を、`get_job_logs` でそのログを読む。PR の変更が原因のものだけ修正して push し、待ち直す。関係ない失敗は利用者に伝えて止まる |
| `NO_CHECKS` | CI の無いリポとみなし、その旨を伝えて Step 5 へ進む |
| `CONFLICTING` | base とコンフリクトした。別のブランチの上にスタックしたブランチでは `pr_restack` でスタックし直し、ほかのブランチでは base の新しい先頭へ rebase して push し、待ち直す |
| `DEQUEUED`・`MERGED`・`CLOSED` | Step 6 の表の同じ行に従う |
| `TIMEOUT` | 同じ入力で待ち直す |
| 呼び出しの失敗 | 失敗の文を利用者に伝えて止まる |

CI の失敗を修正するのは 3 回までにする。超えたら状況を利用者に伝えて止まる。コンフリクトの修正はこの回数に数えない。

### Step 5: レビューの指摘に対応

CI が成功したら、PR に付いたレビューの指摘に対応する。自動レビューのワークフローがあるリポでは、その job も Step 4 の checks の 1 つとして待ち終えている。

対応する指摘は次の 2 つから読む。

- PR の未解決のスレッドのうち、先頭が `^\*\*F-\d+` に一致するもの
- 後ろに `review-resolution` の無い `review-findings`

公式の MCP の `pull_request_read` で、PR のスレッドとコメントを読む。スレッドは `get_review_comments`、`review-findings` などのコメントは `get_comments` で読む。
指摘が無ければ、その旨を伝えて [Step 6](#step-6-マージを待ち受けて片付ける) へ進む。

最新の `review-findings` の `### 前回の指摘` の節で「修正済み」とされた F-NN は採否を決める対象から外す。この F-NN はスレッドを resolve する対象にし、`review-resolution` の Applied に書く。

指摘があれば、[レビューの指摘への対応](references/review-response.md) の順に実施する。F-NN ごとに対応の可否を決めて修正し、スレッドを resolve して、`review-resolution` を投稿する。
途中の次の場面では、右のページも開く。

| 場面 | 開くページ |
|---|---|
| 修正を実装者に委譲するかを決める | [サブエージェントの使い方](references/subagent-usage.md) |
| 修正がシナリオの対象に触れる | [シナリオの実行方法](references/scenario-run.md) |
| Verified のログを載せ直す | [PR に添付するログとスクリーンショット](references/pr-attachments.md) |

修正を push したら、Step 4 に戻って CI を待つ。push する修正が無ければ、Step 6 へ進む。

修正を push したあと、pecot-workflow の MCP ツール `session_show` を使って、子 PR があるかを確かめる。あれば、その PR の作業ディレクトリで `pr_restack` が要る旨を、チャットの報告に記載する。作業は今の PR のディレクトリで続ける。

### Step 6: マージを待ち受けて片付ける

マージは、利用者が GitHub の画面で実施する。PR がマージされるか閉じられるまで待ち、マージされたらその場で片付ける。

`pr_wait` を `pr_ref` に PR の URL、`mode` に `merge` を渡して呼び出す。PR の状態が変わると、結果の `outcome` に 1 語が返る。

`pr_ref` と `mode` だけを渡すと、60 秒おきに PR を読む。上限は、クライアントが MCP の tasks に対応していれば 25 分、対応していなければ 14 分で、上限を過ぎると `TIMEOUT` が返る。間隔と上限は、`interval_seconds` と `limit_seconds` に秒で渡せる。

待ちが終わった通知を受け取ったら、Step 4 と同じく Skill ツールで `pecot-w:w-pr` を引数 `resume` で呼び直してから `outcome` に合う行を実行する。マージを待ち直したときも、待ちが終わるたびに呼び直す。

| `outcome` | 次の手順 |
|---|---|
| `MERGED` | [マージされた後の片付け](references/after-merge.md) に従って片付ける |
| `CLOSED` | PR がマージされずに閉じられた旨を利用者に伝えて止まる |
| `CONFLICTING` | base とコンフリクトした。Step 4 に戻り、スタックし直すか base へ rebase してから CI とレビューの指摘に対応し、ここで待ち直す |
| `CI_FAILED` | CI が成功した後で、再実行や push により失敗した。Step 4 に戻り、失敗した check を修正してから CI とレビューの指摘に対応し、ここで待ち直す |
| `DEQUEUED` | merge queue のチェックが失敗したか、コンフリクトで queue から外された。スタックの子 PR では、親 PR が先にマージされて外れることもある。Step 4 に戻り、原因を修正してから待ち直す。修正する箇所が無ければ、もう一度マージのボタンを押すよう利用者に伝えて待ち直す |
| `TIMEOUT` | 同じ入力で待ち直す |
| 呼び出しの失敗 | 失敗の文を利用者に伝えて止まる |

呼び出しが上限で中断されて結果を返さずに終わったときも、同じ入力で待ち直す。
