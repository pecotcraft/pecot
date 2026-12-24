---
name: w-pr
description: |
  PRを作成しタイトル・説明を自動生成し、CIとレビューの指摘に対応します。
  Use when w-active has made the plan's scenario tests pass, or when the user wants to create a pull request for the current branch — auto-generates title/description from commits and diff, waits for CI, then addresses the review findings without asking which to adopt, replying with the reason on each one it declines. Triggers: "create PR", "submit for review", "address review comments".
  Do NOT use for reviewing a pull request (use w-review) or for starting a task (use w-active). It does not merge PRs itself — it waits for the user to merge on GitHub and runs the post-merge cleanup (session finish).
allowed-tools: mcp__plugin_pecot-w_pecot-workflow__pr_check mcp__plugin_pecot-w_pecot-workflow__pr_restack mcp__plugin_pecot-w_pecot-workflow__project_list mcp__plugin_pecot-w_pecot-workflow__session_show mcp__plugin_pecot-w_pecot-workflow__session_finish mcp__plugin_pecot-w_pecot-workflow__pr_wait mcp__plugin_pecot-w_pecot-workflow__pr_attachment_render mcp__plugin_pecot-w_pecot-workflow__pr_attachment_create Bash(git push:*) Bash(git checkout:*) Bash(git branch:*) Bash(git worktree list:*) Bash(git fetch:*) Bash(git pull:*) Bash(mkdir:*) Bash(touch:*) Bash(gh pr view:*) Bash(gh pr edit:*) Bash(git add:*) Bash(git commit:*) Bash(git status:*) Bash(git log:*) Bash(git diff:*)
when_to_use: "計画のテストがパスした、PR を作りたい、レビューに出したい、プルリクエストの説明文を作ってほしい、PR のレビュー指摘に対応したい"
---

# プルリクエストの作成とマージ後の片付け

**事前確認→変更内容の確認とコミット→PR作成→CI を待って直す→レビューの指摘に対応→マージを待ち受けて片付ける。**

w-active で計画のシナリオのテストがパスしたときと、利用者に PR の作成を依頼されたときに使う。
現在のブランチの PR を作成して CI とレビューの指摘に対応し、利用者のマージを待って、マージの後の片付けを終えたら終わる。

## 手順

引数が `resume` なら、決定のカードの答えの後の呼び直しなので、答えを受けた Step から続ける。
カードの答えで始まるターンでは、[利用者に聞く](references/ask-user.md) のとおり、Skill ツールでこのスキルを引数 `resume` で呼び直す。

### Step 1: 事前確認

引数: $ARGUMENTS

引数が `resume` で、`pr_wait` の待ちが終わった後なら、`mode: ci` は [Step 4](#step-4-ci-を待って直す) の表から、`mode: merge` は [Step 6](#step-6-マージを待ち受けて片付ける) の表から続ける。

公式の MCP の `list_pull_requests`（`head` に `<owner>:<今のブランチ>`、`state: open`）で、ブランチの PR を読む。PR がもうあれば [Step 4](#step-4-ci-を待って直す) へ進む。
無ければ、pecot-workflow の MCP ツール `session_show` で、作業中の Issue と、比べる先のブランチ（`baseBranch`）を読む。

### Step 2: 変更内容の確認とコミット

次のコマンドを 1 つずつ実行し、変更内容を読む。`cd`・`;`・`&&` でつなぐと、allowed-tools の形に合わず、許可の確認で止まる。

- `git status --short`
- `git log --oneline <baseBranch>..HEAD`
- `git diff --stat <baseBranch>...HEAD`

コミットしていない変更は、確認を挟まずに、リポのコミットの規約に沿ってコミットする。意図の分からない変更があれば、どう扱うかを決定のカードで聞く。出し方は [利用者に聞く](references/ask-user.md) のとおりにする。

### Step 3: PR作成

1. pecot-workflow の MCP サーバの resource `pecot-template://pr/create` を読み、`.pecot/tmp/output/` にテンプレートの写しを作成する
2. 変更が画像の対象かを、[PR に添付するログとスクリーンショット](references/pr-attachments.md) の「スクリーンショット」で判定する。対象なら、結果の画像を撮り、Summary から参照する
3. テンプレートのガイドコメントに従って、frontmatter と本文を書く。Verified は、次の項の材料から書く
   - 計画: 公式の MCP の `issue_read`（`get_comments`）で、作業中の Issue のコメントを読む。`## Story` と `## Rules` の見出しがある最も新しいコメントを使う。無ければ、出力を保存したテストごとに `###` の節を立てる
   - 出力: w-active が `.pecot/work/<Issue番号>/` に保存したファイルを Read ツールで読む。載せ方は [シナリオの実行方法](references/scenario-run.md) の「evidence の残し方」に従う
4. [GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「PR の作成と更新」の手順で、`pr_check` に通してから PR を作成する
5. 本文に収まらないログと 2 の画像を、[PR に添付するログとスクリーンショット](references/pr-attachments.md) の手順で載せる

利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで GitHub のテンプレートの使用を指定したときは、3 の書き方を使わない。本文は [利用者の PR のテンプレート](references/user-templates.md) のとおりに作成する。

作成した PR を利用者に伝える。スタックに入ったときは、その旨も伝える。`stack-register` が失敗したら、実行の URL と `error` を伝え、PR はそのままにする。

### Step 4: CI を待って直す

pecot-workflow の MCP ツール `pr_wait` を呼び出す。`pr_ref` は PR の URL、`mode` は `ci` にする。CI の結果・base とのコンフリクト・merge queue からの外れを待つ。

待ちが長いと、Claude Code は呼び出しを background に移し、終わったときに通知で結果を渡す。通知で始まるターンでは allowed-tools の許可が切れているので、結果を読む前に、Skill ツールで `pecot-w:w-pr` を引数 `resume` で呼び直す。

| `outcome` | 次の手順 |
|---|---|
| `CI_PASSED` | Step 5 へ進む |
| `CI_FAILED` | 公式の MCP の `pull_request_read`（`get_check_runs`）で失敗した check を、`get_job_logs` でそのログを読む。PR の変更が原因のものだけ修正して push し、待ち直す。関係ない失敗は利用者に伝えて止まる |
| `NO_CHECKS` | CI の無いリポとみなし、その旨を伝えて Step 5 へ進む |
| `CONFLICTING` | 別のブランチの上にスタックしたブランチでは `pr_restack` でスタックし直し、ほかのブランチでは base の新しい先頭へ rebase して push し、待ち直す |
| `DEQUEUED`・`MERGED`・`CLOSED` | Step 6 の表の同じ行に従う |
| `TIMEOUT`・結果が無いままの中断 | 同じ入力で待ち直す |
| 呼び出しの失敗 | 失敗の文を利用者に伝えて止まる。`cannot keep waiting` は、セッションにつないでいないリポの PR で返る |

CI の失敗を修正するのは 3 回までにする。超えたら状況を利用者に伝えて止まる。コンフリクトの修正はこの回数に数えない。

### Step 5: レビューの指摘に対応

公式の MCP の `pull_request_read` で、PR のスレッド（`get_review_comments`）とコメント（`get_comments`）を読む。対応する指摘は次の 2 つにする。無ければ、その旨を伝えて Step 6 へ進む。

- 未解決のスレッドのうち、先頭が `^\*\*F-\d+` に一致するもの
- 後ろに `review-resolution` の無い `review-findings`

最新の `review-findings` の `### 前回の指摘` の節で「修正済み」とされた F-NN は、採否を決めない。スレッドを resolve し、`review-resolution` の Applied に書く。

ほかの指摘は、[レビューの指摘への対応](references/review-response.md) の順に対応する。採否を決めて修正し、スレッドを resolve して `review-resolution` を投稿する。
修正がシナリオの対象に触れるときは、[シナリオの実行方法](references/scenario-run.md) も開く。Verified のログを載せ直すときは、[PR に添付するログとスクリーンショット](references/pr-attachments.md) も開く。

修正を push したら、`session_show` で子 PR を確かめる。子 PR があれば、その作業ディレクトリで `pr_restack` が要る旨を利用者に伝える。続けて Step 4 に戻る。push する修正が無ければ、Step 6 へ進む。

### Step 6: マージを待ち受けて片付ける

マージは、利用者が GitHub の画面で実施する。`pr_wait` に、`pr_ref` に PR の URL、`mode` に `merge` を渡して待つ。通知で結果を受け取ったら、Step 4 と同じく `resume` で呼び直す。

| `outcome` | 次の手順 |
|---|---|
| `MERGED` | [マージされた後の片付け](references/after-merge.md) に従って片付ける |
| `CLOSED` | PR がマージされずに閉じられた旨を利用者に伝えて止まる |
| `CONFLICTING`・`CI_FAILED` | Step 4 の表の同じ行に従って修正し、CI とレビューの指摘に対応してから、ここで待ち直す |
| `DEQUEUED` | merge queue のチェックの失敗かコンフリクト、または親 PR の先のマージで、queue から外された。原因を修正し、Step 4 からやり直す。修正する箇所が無ければ、もう一度マージのボタンを押すよう利用者に伝えて待ち直す |
| `TIMEOUT`・結果が無いままの中断 | 同じ入力で待ち直す |
| 呼び出しの失敗 | 失敗の文を利用者に伝えて止まる |
