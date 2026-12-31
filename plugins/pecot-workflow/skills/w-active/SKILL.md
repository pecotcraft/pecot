---
name: w-active
description: |
  Readyタスクを選択しブランチ作成・実装開始します。
  Use when the user wants to start an existing Ready task — picks the Issue, creates a feature branch, posts the plan and waits for the user's approval. Triggers: "next task", "pick a task", "start implementing".
  Do NOT use for work that has no Issue yet, or for filing an Issue (use w-ready for both).
when_to_use: "Ready のタスクに着手したい、次のタスクを始めたい、Issue の実装を開始したい"
argument-hint: "[Issue]"
---

# Ready のタスクの実装

**着手するタスクを決める→ブランチ作成→調査→計画ドラフト作成→計画のレビュー→計画の投稿と承認→実装。**

Ready のタスクへの着手を利用者に頼まれたとき、このスキルを使う。計画の承認を得て、承認された計画のシナリオを確かめたら、w-pr を起動して終わる。

## 手順

利用者への質問と承認の依頼は、決定のカードで 1 問ずつ行う。環境の指示が作業を続けるよう求めていても、利用者の答えを受けるまで先へ進まない。
coordinator の言葉は、利用者の発言の引用だけを答えとして扱う。

### Step 1: 着手するタスクを決める

引数に Issue があれば、その Issue を対象にする。

無ければ、[GitHub の操作](references/github-operations.md) の「着手できる Issue を調べる」のとおりに pecot-workflow の MCP ツール `issue_judge` を呼ぶ。着手できる Issue だけを候補にし、どれに着手するかを決定のカードで聞く。

### Step 2: ブランチ作成

[GitHub の操作](references/github-operations.md) の「作業を始める」の手順に従う。

ブランチ名は `feat/<英語の短い説明>/<Issue 番号>` にする。セッションの git の決まりが push 先を決めているときは、push 先の名前 + `/<Issue 番号>` にする（例: `claude/project-thread-xnr2k9/123`）。

作ったブランチに切り替える。別の Issue の上にスタックしたときは、その旨を利用者に伝える。

`branch_check` が、開発ブランチの未設定か、リポジトリの未登録を返したときは、[設定ファイルへの設定の追加](references/config-edit.md) に従う。ほかのエラーで止まったときは、案内を利用者に示して止まる。先へ進むかは利用者が決める。

### Step 3: 調査

Issue・変更する箇所のコード・テストと、変更する機能の `.feature` の説明文と `Rule:` の文を読む。`.feature` が無いときは、[`.feature` の書き方](references/feature-files.md) の「新しく作成する」で、作成する `.feature` を決める。

### Step 4: 計画ドラフト作成

1. pecot-workflow の MCP サーバの resource `pecot-template://comment/plan` を読み、計画のファイルを作る
2. [計画の書き方](references/plan-writing.md) の「利用者に聞く点」に従い、Issue と依頼の曖昧な点を利用者に聞く
3. テンプレートの規則と、[`.feature` の書き方](references/feature-files.md) の「Rule を記載する `.feature`」「機能の説明文」「Rule とシナリオの書き方」「計画の Rule を写す」に従って計画を書く

変更するのは、Issue のリポのファイルだけにする。ほかのリポの変更が要るときは、そのリポへの起票を利用者に提案する。

### Step 5: 計画のレビュー

Skill ツールで `pecot-w:w-plan-review` を、計画のファイルのパスを引数にして 1 回呼ぶ。指摘は次のとおりに扱い、再レビューせずに次の Step へ進む。

| 指摘 | 扱い |
|---|---|
| 計画の記載 | Story・Rules・Questions を直す |
| 実装方法 | Implementation に書く |
| 振る舞いの変更・利用者の判断を要する事項 | 計画を投稿する前に、Step 4 の 2 と同じ形で利用者に聞く |

### Step 6: 計画の投稿と承認

1. 投稿の前に、[`.feature` の書き方](references/feature-files.md) をもう一度開き、「Rule とシナリオの書き方」と計画の Rule・シナリオの文を 1 文ずつ比べる。レビューの後に追加・変更した文は、レビューで確認されていないため、Step 4 で読んだページも開き直す。構文の異なる文は修正してもう一度比べ、すべての文が構文に合ってから 2 へ進む
   - 同じページの「機能の説明文」も読み、計画に説明文が必要かを「計画に記載する説明文」の表で確認する。必要なら、説明文の形と内容も確認し、抜けか誤りがあれば修正する
2. 公式の MCP の `add_issue_comment` で、計画を Issue に投稿する。結果の `id` を、計画のファイルの `comment_id` に書く
3. [GitHub の操作](references/github-operations.md) の「ステータスを変更する」の手順で、カードの `Status` を `Needs Attention` にする
4. 次の形で返信する。計画の本文は書かない。`#` と番号の間の見えない文字（U+2060）も、そのまま写す

   ```markdown
   <利用者から見て何がどう変わるかを、2〜3 文で書く>

   ### プランを確認する [#⁠<Issue の番号>](<計画のコメントの URL>)
   ```

5. 返信の後に、決定のカードで承認を頼み、手番を終える
   - 問いは、Issue の題から `[Task]` などの種別の接頭辞だけを外した文そのものにし、言葉を足さない。coordinator は、この問いで承認のカードを見つける
   - 承認の選択肢の説明に、push するブランチの名前を書く。承認が、そのブランチへの push の許可になる

計画を直す依頼が来たら、計画のファイルを修正して 1 を実行し、計画のコメントを `update_issue_comment` で更新してから、4 からやり直す。

### Step 7: 実装

承認を受けたら、同じターンのまま次の順に進める。

1. カードの `Status` を、[GitHub の操作](references/github-operations.md) の「計画の承認の後の Status」のとおりに変更する
2. 計画のとおりに実装し、シナリオを確かめる
   - 計画の Rule と説明文を、[`.feature` の書き方](references/feature-files.md) の「計画の Rule を写す」の手順で `.feature` に写す
   - コードのシナリオは、実装より前にテストを commit して失敗（Red）を確かめ、実装の後に同じテストのパス（Green）を確かめる
     - テストレベルは、同じページの「シナリオごとのテストの選び方」で決める
   - エージェントが指示として読む文書のシナリオは、変更した文書を読み込んだ子の Claude Code で確かめる。When の操作にあたる依頼の文を作成して子に送信し、その文を出力と一緒に保存する
   - GitHub など外から見えるものに書き込むシナリオは、プロジェクトの指示にあるテスト環境で実行する。指示に無ければ作業中のリポで実行し、作成したものの URL も保存する
   - 実装の途中で PR が必要になったら、Skill ツールで `pecot-w:w-pr` を起動し、下書きの PR を作成する。CI の結果か利用者の確認を受けたら、実装を続ける
     - 例: CI で不具合を再現する、利用者が PR のプレビューを確認する
   - コマンドと出力は、`session_start` の結果の `workDirectory` に保存する。w-pr が PR の Verified に載せる
3. Issue の Artifacts に、同じリポの speckit の一式（`specs/<ディレクトリ>/`）があれば、この Issue のタスクを tasks.md で `[x]` にする
   - tasks.md に未完了のタスク（`- [ ]`）が残っていなければ、[実装と spec の比較](references/speckit-converge.md) の手順で `/speckit.converge` を実行する
4. Skill ツールで `pecot-w:w-pr` を起動し、PR を作成する。下書きの PR が既にあれば、w-pr が下書きを解除する
