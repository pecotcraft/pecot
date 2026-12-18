---
name: w-pr
description: |
  PRを作成しタイトル・説明を自動生成し、CIとレビューの指摘に対応します。
  Use when w-active or w-quick has made the plan's scenario tests pass, or when the user wants to create a pull request for the current branch — auto-generates title/description from commits and diff, waits for CI, then addresses the review findings without asking which to adopt, replying with the reason on each one it declines. Triggers: "create PR", "submit for review", "address review comments".
  Does not merge PRs itself — it then waits for the user to merge on GitHub and runs the post-merge cleanup (session finish).
allowed-tools: mcp__plugin_pecot-w_pecot-workflow__pr_check mcp__plugin_pecot-w_pecot-workflow__pr_restack mcp__plugin_pecot-w_pecot-workflow__board_check mcp__plugin_pecot-w_pecot-workflow__project_list mcp__plugin_pecot-w_pecot-workflow__issue_comment_check mcp__plugin_pecot-w_pecot-workflow__session_show mcp__plugin_pecot-w_pecot-workflow__session_finish Bash(node ${CLAUDE_SKILL_DIR}/scripts/wait-pr.cjs *) Bash(node ${CLAUDE_SKILL_DIR}/scripts/push-ops-files.cjs *) Bash(node ${CLAUDE_SKILL_DIR}/scripts/fetch-render.cjs *) Bash(git push:*) Bash(git checkout:*) Bash(git branch:*) Bash(git worktree list:*) Bash(git fetch:*) Bash(git pull:*) Bash(mkdir:*) Bash(touch:*) Bash(gh pr view:*) Bash(gh pr edit:*) Bash(git add:*) Bash(git commit:*) Bash(git status:*) Bash(git log:*) Bash(git diff:*)
when_to_use: "w-active・w-quick で計画のシナリオのテストがパスした、PR を作りたい、レビューに出したい、プルリクエストの説明文を作ってほしい、PR のレビュー指摘に対応したい"
---

# プルリクエストの作成とマージ後の片付け

**事前確認→変更内容の確認とコミット→PR作成→CI を待って直す→レビューの指摘に対応→マージを待ち受けて片付ける。**

w-active か w-quick で計画のシナリオのテストがパスしたときと、利用者に PR の作成を依頼されたときに使う。
現在のブランチの PR を作成し、CI とレビューの指摘に対応して、利用者のマージを待つ。PR がマージされた後の片付けを終えたら終わる。

## 手順

引数が `resume` なら、決定のカードの答えの後の呼び直しなので、答えを受けた Step から続ける。
カードの答えで始まるターンでは、[利用者に聞く](references/ask-user.md) のとおり、Skill ツールでこのスキルを引数 `resume` で呼び直す。

### Step 1: 事前確認

引数: $ARGUMENTS

引数が `resume` のときは、background の待ちか、Step 2 の決定のカードの答えの後の呼び直しなので、その続きから進める。

- CI 待ちの `wait-pr.cjs ci` なら、[Step 4](#step-4-ci-を待って直す) の出力を読むところから続ける
- マージ待ちの `wait-pr.cjs merge` なら、[Step 6](#step-6-マージを待ち受けて片付ける) の出力の表から続ける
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
   - Markdown の描画では、github-ops の操作を [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「github-ops で書く」のとおりに起動し、結果を読む
3. できたファイルを編集する
   - 冒頭の <!-- 読者: / 書き方: / フィールド: --> ガイドコメントに従って YAML フロントマターと本文を記述する
   - Verified の節は、作業中の Issue の計画のコメントの Rules から立てる。公式の MCP の `issue_read`（`get_comments`）で Issue のコメントを読み、`## Story` と `## Rules` の 2 つの見出しがあるコメントを計画とする。複数あれば、新しい方を使う
   - 計画のコメントが無ければ、作業ディレクトリに出力を保存したテストごとに `###` の節を Verified に立てる
   - Verified のシナリオごとの節には、w-active・w-quick が作業ディレクトリ（`.pecot/work/<Issue番号>/`）に保存した出力を、テンプレートの書き方のとおりに載せる。出力のファイルは Read ツールで読む。載せ方は [CUJ の実行方法](references/cuj-run.md) の「evidence の残し方」に従う
   - 2 で撮った画像は Summary から参照する
   - 本文に収まらないログと 2 で撮った画像は、PR を作成してから [PR に添付するログとスクリーンショット](references/pr-attachments.md) の手順で載せる。画像の添付でも、github-ops の操作を [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「github-ops で書く」のとおりに起動する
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

次のコマンドで待ち、CI が終わるか PR の状態が変わったときに 1 語だけ出力する。Bash の background 実行で起動する。

クラウドのプロキシは、セッションにつないだリポの API だけを通すので、つないでいないリポの PR では、`ERROR: cannot keep waiting:` で止まる。

```bash
node <このスキルの base directory>/scripts/wait-pr.cjs ci <PR の URL>
```

間隔と上限は [Step 6](#step-6-マージを待ち受けて片付ける) と同じで、3 つ目と 4 つ目の引数に秒で渡せる。

allowed-tools の許可はスキルを起動したターンの間だけ続き、通知で始まるターンでは切れている。そのため、待ちが終わった通知を受け取ったら、出力を読む前に、Skill ツールで `pecot-w:w-pr` を引数 `resume` で呼び直す。

| 出力 | 次の手順 |
|---|---|
| `CI_PASSED` | Step 5 へ進む |
| `CI_FAILED` | 公式の MCP の `pull_request_read`（`get_check_runs`）で失敗した check を、`get_job_logs` でそのログを読む。PR の変更が原因のものだけ修正して push し、待ち直す。関係ない失敗は利用者に伝えて止まる |
| `NO_CHECKS` | CI の無いリポとみなし、その旨を伝えて Step 5 へ進む |
| `CONFLICTING` | base とコンフリクトした。別のブランチの上にスタックしたブランチでは `pr_restack` でスタックし直し、ほかのブランチでは base の新しい先頭へ rebase して push し、待ち直す |
| `DEQUEUED`・`MERGED`・`CLOSED` | Step 6 の表の同じ行に従う |
| `TIMEOUT` | 同じコマンドで待ち直す |
| `ERROR:` で始まる | 文を利用者に伝えて止まる |

CI の失敗を修正するのは 3 回までにする。超えたら状況を利用者に伝えて止まる。コンフリクトの修正はこの回数に数えない。

### Step 5: レビューの指摘に対応

CI が成功したら、PR に付いたレビューの指摘に対応する。自動レビューのワークフローがあるリポでは、その job も Step 4 の checks の 1 つとして待ち終えている。

対応する指摘は次の 2 つから読む。

- PR の未解決のスレッドのうち、先頭が `^\*\*F-\d+` に一致するもの
- 後ろに `review-resolution` の無い `review-findings`

公式の MCP の `pull_request_read` で、PR のスレッドとコメントを読む。スレッドは `get_review_comments`、`review-findings` などのコメントは `get_comments` で読む。
指摘が無ければ、その旨を伝えて [Step 6](#step-6-マージを待ち受けて片付ける) へ進む。

最新の `review-findings` の Disposition で「直った」とされた F-NN は採否を決める対象から外す。この F-NN はスレッドを resolve する対象にし、`review-resolution` の Applied に書く。

#### F-NN とスレッド ID の対応表

`get_review_comments` の結果から、先頭コメントが `**F-NN**` で始まるスレッドを拾い、F-NN ごとに次の 3 つを控える。結果が複数ページに分かれるときは、`after` に前のページの `endCursor` を渡して全ページを読む。

| 取得する項目 | 取得する値 |
|---|---|
| スレッドの ID | スレッドの `id`（`PRRT_` で始まる） |
| 解決済みか | スレッドの `is_resolved` |
| 先頭コメントの番号 | 先頭コメントの `html_url` の末尾の `#discussion_r<番号>` の番号 |

#### 対応の可否の決定

採否は、main が F-NN ごとに「対応」か「対応不要」かを決め、対応を終えてから利用者に報告する。

- 既定は「対応」にする。指摘が挙げる箇所と仕様を読んで確かめてから修正する
- 「対応不要」にするのは、次のどれかに該当するときだけにする
  - 指摘が事実と違う
  - 修正すると、承認された計画や Issue の決めた仕様・挙動と食い違う
  - `review-findings` の Disposition が「対応不要」で、その理由に同意する
- 「対応不要」の理由には確かめた根拠（読んだコード・仕様の文・計画）を添える。理由はスレッドの返信と Declined に書く
- 指摘は「対応」か「対応不要」のどちらかに決める

指摘が 0 件の `review-findings` なら、`review-resolution` を 0 件の文言で投稿し、この後の修正と resolve を飛ばして Step 6 へ進む。

#### 採用分を直し、main がコミット

まず、次の 2 つを実施する。

1. resource `pecot-template://comment/review-resolution` を読み、PR 宛てのテンプレートのファイルを作成する。frontmatter の `owner`・`repo`・`issue_number` には PR を指定する。Decision 節と Declined 節を埋める。

2. 対応不要の F-NN のスレッドに、理由を返信する。公式の MCP の `add_reply_to_pull_request_comment` に、対応表の先頭コメントの番号を `commentId` で渡す。`pullNumber` と `body` も渡す

「対応」の F-NN が無ければ、ここで「スレッドを一括 resolve」へ進む。採用分があれば、main が採用分を修正することを基本にする。

委譲するかは [サブエージェントの使い方](references/subagent-usage.md) の「実装と修正を委譲する条件」で決める。該当しなければ main が修正する。

条件に該当して、実装者へ作業を委譲するときは、次のとおりにする。

- 複数 w-implementer の並列起動を既定とする。実装者を直列にする場合のみ、理由を `w-implementer-1` の Goal 末尾に括弧書きで添える（例: `(直列の理由: ...)`）
- 採用した F-NN をファイル群に分類し、1 群に 1 体を割り当てる。1 つのファイルは 1 体だけに渡す。ファイルに紐づかない F-NN は main が修正する
- 群ごとに実装者のモデル（`sonnet` / `opus`）を選び、`Agent` の `model` に渡す。基準は [サブエージェントの使い方](references/subagent-usage.md) の「エージェントのモデル」
- spawn の前に、割り当て表（実装者名 / モデル / 担当 F-NN / 担当ファイル群）をチャットに出力する
- 実装者を並列にするため、1 メッセージ内の複数 `Agent` 呼び出しで spawn する
- 全員の結果がそろったら、main が 1 コミットにまとめる

コミットメッセージには対応した F-NN を記載する。

採用した指摘はこの PR の中で直しきる。

#### シナリオのテストの再実行

修正が、計画の Rules のシナリオのテストの対象に触れるなら、main が計画の Rules のシナリオのテストを再実行する。シナリオのテストは [CUJ の実行方法](references/cuj-run.md) に従って実行する。テストの再実行は main だけが実施する。結果が失敗なら修正に戻る。
修正が、エージェントが指示として読む文書のシナリオの対象に触れるなら、同じ参照の「エージェントの指示を変更したシナリオの実行」のとおりに、子の Claude Code をもう一度起動する。
再実行した結果で、Verified の Green と実行の項目を書き直す。コメントに分割したログは [PR に添付するログとスクリーンショット](references/pr-attachments.md) の「ログ」の手順で新しいコメントに載せ、Verified のリンクを差し替える。

#### スレッドを一括 resolve

`get_review_comments` を読み直し、次をすべて満たすスレッドを、採用分・対応不要分とも resolve する。

- 先頭コメントが `^\*\*F-\d+` に一致する
- `is_resolved` が false
- 今回の対応表に載っている

スレッドごとに、公式の MCP の `pull_request_review_write` を `method: resolve_thread` で実行し、スレッドの ID を `threadId` で渡す。
すべて実行したら `get_review_comments` を読み直し、対象のスレッドがすべて `is_resolved` になったことを確かめる。残ったスレッドだけを resolve し直す。

#### `review-resolution` を投稿

書き始めたファイルを、テンプレートのガイドに従って仕上げて投稿する。本文はコミットの sha とコミットメッセージにある対応内容を除いた内容にする。投稿は pecot-workflow の MCP ツール `issue_comment_check` に通してから、公式の MCP の `add_issue_comment` で実施する。

対応を終えたら、チャットに `review-resolution` の本文をそのまま提示して報告する。

修正を push したら、Step 4 に戻って CI を待つ。push する修正が無ければ、Step 6 へ進む。

修正を push したあと、pecot-workflow の MCP ツール `session_show` を使って、子 PR があるかを確かめる。あれば、その PR の作業ディレクトリで `pr_restack` が要る旨を、チャットの報告に記載する。作業は今の PR のディレクトリで続ける。

### Step 6: マージを待ち受けて片付ける

マージは、利用者が GitHub の画面で実施する。PR がマージされるか閉じられるまで待ち、マージされたらその場で片付ける。

次のコマンドで待ち、PR の状態が変わったときに 1 語だけ出力する。Step 4 と同じく、Bash の background 実行で起動する。

```bash
node <このスキルの base directory>/scripts/wait-pr.cjs merge <PR の URL>
```

待ち方と URL だけを渡すと、60 秒おきに PR を読み、25 分で切り上げる。間隔と上限は、3 つ目と 4 つ目の引数に秒で渡せる。

待ちが終わった通知を受け取ったら、Step 4 と同じく Skill ツールで `pecot-w:w-pr` を引数 `resume` で呼び直してから出力に合う行を実行する。マージを待ち直したときも、待ちが終わるたびに呼び直す。

| 出力 | 次の手順 |
|---|---|
| `MERGED` | [マージされた後の片付け](references/after-merge.md) に従って片付ける |
| `CLOSED` | PR がマージされずに閉じられた旨を利用者に伝えて止まる |
| `CONFLICTING` | base とコンフリクトした。Step 4 に戻り、スタックし直すか base へ rebase してから CI とレビューの指摘に対応し、ここで待ち直す |
| `CI_FAILED` | CI が成功した後で、再実行や push により失敗した。Step 4 に戻り、失敗した check を修正してから CI とレビューの指摘に対応し、ここで待ち直す |
| `DEQUEUED` | merge queue のチェックが失敗したか、コンフリクトで queue から外された。スタックの子 PR では、親 PR が先にマージされて外れることもある。Step 4 に戻り、原因を修正してから待ち直す。修正する箇所が無ければ、もう一度マージのボタンを押すよう利用者に伝えて待ち直す |
| `TIMEOUT` | 同じコマンドで待ち直す |
| `ERROR:` で始まる | 文を利用者に伝えて止まる |

待ちのコマンドが上限で中断されて何も出力せずに終わったときも、同じコマンドで待ち直す。
