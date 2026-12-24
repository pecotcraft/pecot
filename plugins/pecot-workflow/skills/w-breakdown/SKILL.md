---
name: w-breakdown
description: |
  Epicをspeckitフローでサブタスクに分解します。
  Use when the user has an Epic and wants to break it down via the speckit workflow (specify → clarify → plan → tasks). Files a breakdown task under the Epic, works on its linked branch, and runs the speckit workflow (specify → clarify → plan → tasks), committing and pushing each approved step.
  Do NOT use for simple subtask creation (use w-ready), batch conversion (use w-issueize), or new Epics (use w-backlog).
when_to_use: "Epic をサブタスクに分解したい、speckit で計画を立てたい"
allowed-tools: mcp__plugin_pecot-w_pecot-workflow__session_finish
---

# Epic の分解（spec の一式）

**ボード確認→作成先の決定→Epic の特定→分解タスクの作成→工程の準備→specify 実行→clarify と plan の実行→tasks 実行→前提条件の確認→PR と Issue 化。**

Epic を speckit の工程（specify → clarify → plan → tasks）で分解するときに使い、分解の PR と Issue 化を利用者に案内したら終わる。分解の作業は Epic の下のタスクとして起票し、そのタスクに紐づいたブランチで main が逐次実行する。

## 手順

引数が `resume` なら、決定のカードの答えの後の呼び直しなので、答えを受けた Step から続ける。
カードの答えで始まるターンでは、[利用者に聞く](references/ask-user.md) のとおり、Skill ツールでこのスキルを引数 `resume` で呼び直す。

### Step 1: ボード確認

pecot-workflow の MCP ツール `project_get` を `key` なしで呼び、プロジェクトの設定（集約リポ・プロジェクトに登録したリポの開発ブランチ）を確かめる。

### Step 2: 作成先の決定

[作成先のリポジトリの判定](references/output-repo.md) のとおりに、speckit の成果物（`specs/` 配下のファイル）を作るリポジトリを決める。
決定のカードの出し方は、この Step から後のどの Step でも [利用者に聞く](references/ask-user.md) のとおりにする。

### Step 3: Epic の特定

依頼に Epic の番号か題があれば、その Epic を対象にする。無ければ、Backlog 内の Epic を決定のカードで選んでもらう。
公式の MCP の `issue_read`（`get`・`get_sub_issues`）で、その Epic と sub-issue を読む。

### Step 4: 分解タスクの作成

OPEN の sub-issue から、分解のタスクを次の順で探す。

1. 題に「speckit で分解する:」を含むもの
2. 紐づいたブランチの名前が `feat/breakdown-` で始まるもの

紐づいたブランチは、公式の MCP の `list_branches` で読み、名前の末尾の `/<Issue 番号>` で見分ける。

| 探した結果 | すること |
|---|---|
| タスクとブランチがある | そのブランチを checkout し、Step 5 で再開として扱う |
| タスクだけがある | そのタスクで作業を始める |
| どちらも無い | 起票し、作業を始める |

#### 起票

[GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「Issue を作る」の 2 から後の手順で作る。テンプレートは写さず、値を次のとおりにする。

- 種類: `kind: task`
- `parent_owner`・`parent_repo`・`parent_issue_number`: Step 3 で読んだ Epic
- `owner`・`repo`: Step 2 で決めたリポ
- `body`: 1 行目を `speckit で分解する: <Epic の題>` にする。2 行目からは分解する範囲を 1〜2 行で書く
  - 利用者が依頼か、`CLAUDE.md` や `.claude/rules/` の決まりで GitHub のテンプレートの使用を指定したときは、[利用者の Issue のテンプレート](references/user-templates.md) のとおりに作成する
- `title`: `[Task] #<Epic の番号>-<番号>:` の後ろに、`speckit で分解する: <Epic の題>` を続ける。番号は `issue_check` が直した題で返す

#### 作業の開始

[GitHub に公式の MCP と github-ops で書く](references/github-write.md) の「作業を始める」の手順で始める。ブランチの名前は `feat/breakdown-<英語の短い名前>/<タスクの番号>` にする。セッションの git の決まりが push 先を決めているときは、push 先の名前 + `/<タスクの番号>` にする。
チェックやツールが止まったら、エラーの案内を利用者に示して止まる。

checkout の前に、次の 2 つを行う。

- `session_start` の結果に `leftovers` があれば、PR ごとに [マージされた後の片付け](references/after-merge.md) の「片付け」の節を行う
- `git status --porcelain` が空でなければ、commit・stash・破棄のどれにするかを決定のカードで聞く

`git fetch origin` の後に、作ったブランチを checkout する。

### Step 5: 工程の準備

#### 工程の承認

specify・clarify・plan・tasks の工程ごとに、終わったら決定のカードで承認を取る。推奨は「次に進む」にする。

| 選択肢の名前 | 動作 |
|------|------|
| 次に進む | `specs/<NNN-名前>/` を commit し、タスクのブランチへ push してから、次の工程へ進む |
| 修正を指示する | 直す点をスレッドに書いてもらい、その文を受けてから、工程を再実行する |
| やり直す | 工程を最初からやり直す |

commit は利用者のリポの commit の規約に従い、メッセージに工程の名前（specify・clarify・plan・tasks）を含める。
規約が無ければ、`docs: #<タスクの番号> <工程の名前> の成果物` にする。再開ではこのメッセージで済んだ工程を見分ける。

#### 再開

Step 4 で既存のタスクを使ったときだけ、[分解の作業の再開](references/resume.md) の順に、再開する工程を求めて、その工程から続ける。
開発ブランチが設定に無いときは、先に [設定ファイルへの設定の追加](references/config-edit.md) に従って設定する。

### Step 6: specify 実行

main が `/speckit.specify` を実行する。引数には、Epic の番号（`#NNN`）・目的・スコープ・要件と、親 Epic や関連の Issue から読んだ背景を整理して渡す。

speckit の git 拡張は `before_specify` の hook でブランチを作る。今のブランチのまま作業を進めるため、次の指示を足す。

- 足す条件: `.specify/extensions.yml` の `hooks.before_specify` に `speckit.git.feature` の項目がある。その `enabled` は `false` でない
- 足す場所: `/speckit.specify` の引数の末尾
- `<ブランチ名>` は、`git branch --show-current` の値に置き換える

```text
次の指示は hook の動かし方で、機能の説明ではない。spec には書かない。before_specify の hook（speckit.git.feature）では、新しいブランチを作らない。GIT_BRANCH_NAME に <ブランチ名> を渡し、--allow-existing-branch を付けて create-new-feature-branch.sh --json を打つ。bash の例: GIT_BRANCH_NAME="<ブランチ名>" .specify/extensions/git/scripts/bash/create-new-feature-branch.sh --json --allow-existing-branch --short-name "<短い名前>" "<機能の説明>"。PowerShell では $env:GIT_BRANCH_NAME と -AllowExistingBranch を使う。
```

### Step 7: clarify と plan の実行

main が `/speckit.clarify` → `/speckit.plan` の順に実行する。承認は、それぞれの工程の後に取る。

### Step 8: tasks 実行

main が `/speckit.tasks` を実行する。引数には次のコードブロックの中身をそのまま貼る。

```text
tasks.md の `## Dependencies & Execution Order` の下にある `### Phase Dependencies` に、フェーズの前提を次の 4 列の表で書く。

| Phase | 前提 | 種類 | 理由 |
|---|---|---|---|
| 2 | 1 | スタック可 | Phase 2 の処理が、Phase 1 で足す設定のキーを読む |
| 3 | 2 | スタック不可 | Phase 3 の確認に、既定のブランチから配られる action を使う |

上の 2 行は書き方の例なので、tasks.md には写さず、この機能のフェーズの前提を書く。

書き方の決まり:
- 1 行に、フェーズと前提の 1 組を書く。前提が 2 つあるフェーズは 2 行になる
- 前提の無いフェーズは、表に書かない
- `Phase` と `前提` には、フェーズの番号だけを書く
- `種類` には「スタック可」か「スタック不可」のどちらかを書く
- `理由` は、すべての行に書く。「スタック不可」の行には、開発ブランチに入っていないと進められない訳を書く
- 前提にするのは、フェーズ全体の着手を止める依存だけにする。一部のタスクだけが待つ依存は、タスクの行に注記で書く
- 直接の前提だけを書く。Phase 3 が 2 を待ち、2 が 1 を待つとき、Phase 3 の行に 1 は書かない

開発ブランチは、フェーズの PR のマージ先のブランチを指す。共有のテスト環境は、開発ブランチに入れる前の変更を動かせる、ローカルの外のテスト環境を指す。プロジェクトの文書に、その場所で動かす手順があるときだけ使う。無いときは、手元のブランチだけで判断する。

種類は、次の 2 つの問いで決める:
- 前提の変更を手元のブランチか共有のテスト環境で動かして、このフェーズの実装と確認ができる。このときは「スタック可」
- 前提の変更が開発ブランチに入っていないと、手元のブランチと共有のテスト環境のどちらでも、このフェーズの実装か確認ができない。このときは「スタック不可」

「スタック不可」になる例:
- 既定のブランチから配られるものを使う（action・公開したパッケージ）
- リリースの後の実物で確かめる
- 開発ブランチの CI やリリースのワークフローが、前提の変更を使う

ほかの決まり:
- テンプレートにある `### Phase Dependencies` の箇条書きは残さない。この表に置き換える
- `### Phase Dependencies` の見出しが無ければ、`## Dependencies & Execution Order` の下に作る
- 最後のフェーズにも番号を振る。「Final Phase」や `Phase N` のままにしない
- 前提を持つフェーズが 1 つも無いときは、見出しの行と区切りの行だけの表を書く
```

### Step 9: 前提条件の確認

tasks.md の `### Phase Dependencies` を読み、次の 4 つを確かめる。

1. `| Phase | 前提 | 種類 | 理由 |` の 4 列の表がある
2. `Phase` と `前提` が数字だけで、どれも tasks.md のフェーズの見出し（`## Phase <番号>:`）にある
3. `種類` の値がどの行も「スタック可」か「スタック不可」
4. すべての行に `理由` がある

見出しの行と区切りの行だけの表は、前提を持つフェーズが無い表として通す。

| 外れた確かめ | 扱い |
|---|---|
| 1〜3、「スタック可」の行の理由が空 | Step 8 のコードブロックの後ろに、外れた確かめと箇所を 1 行足し、`/speckit.tasks` を 1 回だけやり直す。それでも外れたら、外れた箇所を返信に書き、進め方を決定のカードで聞く。選択肢は「言葉で答える」と「止める」にする |
| 「スタック不可」の行の理由が空 | 開発ブランチに入っていないと進められない訳を決定のカードで聞く。選択肢は「言葉で答える」と「スタック可にする」にする。利用者が答えた文を、その行の `理由` のセルにそのまま書く。やり直しの回数には数えない |

「言葉で答える」の説明には、選んだ後に答えをスレッドに書いてもらう旨を書く。

確認が通ったら、Step 5 の「工程の承認」のとおりに承認を取る。「修正を指示する」「やり直す」で `/speckit.tasks` をもう一度実行するときも、Step 8 のコードブロックをそのまま貼る。直す点はその後ろに足す。実行した後は、この Step の確認からやり直す。

成果物の確認・検証が要るときは、読み取り専用工程の analyze（`/speckit.analyze`）を実行する。

### Step 10: PR と Issue 化

w-breakdown はここで終える。利用者に、次の 2 つを順に案内する。

1. `/pecot-w:w-pr` で、分解のタスクを閉じる PR を出す。PR が `specs/<NNN-名前>/` を開発ブランチに追加する
2. PR のマージの後に、`/pecot-w:w-issueize` で各フェーズを Issue として一括登録する。フェーズの Issue の実装で w-active が tasks.md に `[x]` を付けるには、spec の一式が開発ブランチに要る

PR を出すかどうかは利用者が決める。
